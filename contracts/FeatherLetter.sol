// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title FeatherLetter 羽书 — 第一版托管合约（测试网）
/// @notice 规则照定版：信款下限 1 USDC；提成 1% 由发信人另外付、随信锁定，
///         放款时信款全额给收信人、提成另入提成地址，未放款不收提成；
///         钱不退——不收不捐永久锁；费用（gas）由发信人附费用金承担，
///         收信人各步由合约从费用金中报销，用不完在结算后退回发信人。
contract FeatherLetter is ReentrancyGuard {
    using ECDSA for bytes32;

    /// @notice 提成地址（用户 Safe 多签），部署时写定、不可变
    address public immutable feeRecipient;
    /// @notice 结算代币（主网为 Base 原生 USDC；测试网为测试代币，见部署记录）
    IERC20 public immutable token;

    uint256 public constant MIN_AMOUNT = 1_000_000; // 1 USDC（6 位小数）
    uint256 public constant COMMISSION_BPS = 100; // 1%
    /// @notice 收信人每步动作的 gas 报销额（雏形：固定额；主网实现需按实际 gas 计）
    uint256 public constant GAS_REIMBURSE = 0.0002 ether;

    address public owner;
    address[] public charities;

    // ---------------- 身份认领登记 ----------------
    uint256 public nextYushuId = 1;
    mapping(address => uint256) public yushuIdOf;
    mapping(bytes32 => address) public identifierOwner;
    mapping(address => bytes32[]) private _identifiersOf;

    // ---------------- 信件 ----------------
    enum LetterStatus {
        Locked, // 未读
        Read, // 已读、没收钱
        Accepted, // 已读、已收钱
        Donated // 已读、已捐赠
    }

    struct Letter {
        address sender;
        address recipient; // 未认领时为 address(0)
        bytes32 identifierHash; // 目标标识的哈希；直达地址时为 0
        string identifier; // 目标标识明文（待认领名单公示用；直达时为空）
        uint256 amount; // 信款
        uint256 commission; // 提成（发信人另付）
        uint256 feeDeposit; // 费用金余额（原生币），报销与退款都从此扣
        string contentCid; // 密文的 IPFS CID
        bytes32 contentHash; // 密文哈希
        string sealedKeyRef; // 条件封存的解密钥匙引用（雏形，见说明）
        LetterStatus status;
        bool read;
        uint256 createdAt;
    }

    Letter[] public letters;
    mapping(address => uint256[]) private _sentBy;
    mapping(address => uint256[]) private _receivedBy;

    event IdentityRegistered(address indexed user, uint256 yushuId);
    event IdentifierClaimed(address indexed user, bytes32 indexed identifierHash, string identifier);
    event LetterSent(uint256 indexed letterId, address indexed sender, address indexed recipient, bytes32 identifierHash, uint256 amount, uint256 commission);
    event LetterClaimed(uint256 indexed letterId, address indexed recipient);
    event LetterRead(uint256 indexed letterId, address indexed recipient);
    event LetterAccepted(uint256 indexed letterId, address indexed recipient, uint256 amount, uint256 commission);
    event LetterDonated(uint256 indexed letterId, address indexed recipient, address indexed charity, uint256 amount, uint256 commission);
    event GasReimbursed(uint256 indexed letterId, address indexed to, uint256 value);
    event FeeRefunded(uint256 indexed letterId, address indexed sender, uint256 value);

    constructor(address _token, address _feeRecipient, address[] memory _charities) {
        require(_token != address(0) && _feeRecipient != address(0), "zero address");
        token = IERC20(_token);
        feeRecipient = _feeRecipient;
        owner = msg.sender;
        charities = _charities;
    }

    // ---------------- 身份 ----------------

    function _claimOne(string calldata identifier) internal {
        bytes32 h = keccak256(bytes(identifier));
        address cur = identifierOwner[h];
        require(cur == address(0) || cur == msg.sender, "identifier taken");
        if (cur == address(0)) {
            identifierOwner[h] = msg.sender;
            _identifiersOf[msg.sender].push(h);
            emit IdentifierClaimed(msg.sender, h, identifier);
        }
    }

    /// @notice 注册并认领一批标识（邮箱、社交地址等）；首次注册分配羽书号
    function registerIdentity(string[] calldata identifiers) external returns (uint256 yushuId) {
        if (yushuIdOf[msg.sender] == 0) {
            yushuId = nextYushuId++;
            yushuIdOf[msg.sender] = yushuId;
            emit IdentityRegistered(msg.sender, yushuId);
        } else {
            yushuId = yushuIdOf[msg.sender];
        }
        for (uint256 i = 0; i < identifiers.length; i++) {
            _claimOne(identifiers[i]);
        }
    }

    /// @notice 认领单个标识（未注册者同时分配羽书号）
    function claimIdentifier(string calldata identifier) external {
        if (yushuIdOf[msg.sender] == 0) {
            uint256 yushuId = nextYushuId++;
            yushuIdOf[msg.sender] = yushuId;
            emit IdentityRegistered(msg.sender, yushuId);
        }
        _claimOne(identifier);
    }

    function resolveIdentifier(string calldata identifier) external view returns (address) {
        return identifierOwner[keccak256(bytes(identifier))];
    }

    function identifiersOf(address user) external view returns (bytes32[] memory) {
        return _identifiersOf[user];
    }

    // ---------------- 写信 ----------------

    function _sendLetter(
        address recipient,
        bytes32 identifierHash,
        string memory identifier,
        uint256 amount,
        string calldata contentCid,
        bytes32 contentHash,
        string calldata sealedKeyRef
    ) internal returns (uint256 letterId) {
        require(amount >= MIN_AMOUNT, "amount below minimum 1 USDC");
        uint256 commission = (amount * COMMISSION_BPS) / 10_000;
        require(token.transferFrom(msg.sender, address(this), amount + commission), "token transfer failed");
        letterId = letters.length;
        letters.push(
            Letter({
                sender: msg.sender,
                recipient: recipient,
                identifierHash: identifierHash,
                identifier: identifier,
                amount: amount,
                commission: commission,
                feeDeposit: msg.value,
                contentCid: contentCid,
                contentHash: contentHash,
                sealedKeyRef: sealedKeyRef,
                status: LetterStatus.Locked,
                read: false,
                createdAt: block.timestamp
            })
        );
        _sentBy[msg.sender].push(letterId);
        if (recipient != address(0)) {
            _receivedBy[recipient].push(letterId);
        }
        emit LetterSent(letterId, msg.sender, recipient, identifierHash, amount, commission);
    }

    /// @notice 写信给已认领的钱包地址
    function sendLetterToAddress(
        address recipient,
        uint256 amount,
        string calldata contentCid,
        bytes32 contentHash,
        string calldata sealedKeyRef
    ) external payable returns (uint256) {
        require(recipient != address(0), "zero recipient");
        return _sendLetter(recipient, bytes32(0), "", amount, contentCid, contentHash, sealedKeyRef);
    }

    /// @notice 写信给标识（已认领则直达，未认领则进待认领名单）
    function sendLetterToIdentifier(
        string calldata identifier,
        uint256 amount,
        string calldata contentCid,
        bytes32 contentHash,
        string calldata sealedKeyRef
    ) external payable returns (uint256) {
        bytes32 h = keccak256(bytes(identifier));
        address recipient = identifierOwner[h];
        return _sendLetter(recipient, h, identifier, amount, contentCid, contentHash, sealedKeyRef);
    }

    // ---------------- 认领信件 ----------------

    /// @notice 认领一封挂在自己标识下的未认领信
    function claimLetter(uint256 letterId) external {
        Letter storage l = letters[letterId];
        require(l.recipient == address(0), "already claimed");
        require(l.status == LetterStatus.Locked, "not claimable");
        require(identifierOwner[l.identifierHash] == msg.sender, "identifier not yours");
        l.recipient = msg.sender;
        _receivedBy[msg.sender].push(letterId);
        emit LetterClaimed(letterId, msg.sender);
    }

    // ---------------- 读信（签名已读） ----------------

    /// @notice 待签名的已读声明哈希（前端/钱包对它的字节做 personal_sign）
    function readDigest(uint256 letterId) public view returns (bytes32) {
        return keccak256(abi.encodePacked("FeatherLetter:Read:", letterId, ":", letters[letterId].recipient));
    }

    /// @notice 签名已读：收信人用钱包对 readDigest 签名，任何人可提交，签名验过即登记已读
    function markRead(uint256 letterId, bytes calldata signature) external nonReentrant {
        Letter storage l = letters[letterId];
        require(l.recipient != address(0), "unclaimed");
        require(l.status == LetterStatus.Locked, "already read or settled");
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(readDigest(letterId));
        address signer = digest.recover(signature);
        require(signer == l.recipient, "signature not from recipient");
        l.read = true;
        l.status = LetterStatus.Read;
        emit LetterRead(letterId, l.recipient);
        _reimburse(letterId, l.recipient);
    }

    // ---------------- 处置：收下 / 捐赠 ----------------

    function accept(uint256 letterId) external nonReentrant {
        Letter storage l = letters[letterId];
        require(l.recipient == msg.sender, "not recipient");
        require(l.status == LetterStatus.Locked || l.status == LetterStatus.Read, "already settled");
        l.read = true; // 收下即已读确认
        l.status = LetterStatus.Accepted;
        require(token.transfer(l.recipient, l.amount), "payout failed");
        require(token.transfer(feeRecipient, l.commission), "commission failed");
        emit LetterAccepted(letterId, l.recipient, l.amount, l.commission);
        _refundFee(letterId);
    }

    function donate(uint256 letterId) external nonReentrant {
        Letter storage l = letters[letterId];
        require(l.recipient == msg.sender, "not recipient");
        require(l.status == LetterStatus.Locked || l.status == LetterStatus.Read, "already settled");
        require(charities.length > 0, "no charities");
        // 雏形随机：主网应改用 VRF 等不可预测随机源，现用区块熵仅作占位
        uint256 idx = uint256(
            keccak256(abi.encodePacked(block.prevrandao, blockhash(block.number - 1), letterId, block.timestamp, msg.sender))
        ) % charities.length;
        address charity = charities[idx];
        l.read = true;
        l.status = LetterStatus.Donated;
        require(token.transfer(charity, l.amount), "donation failed");
        require(token.transfer(feeRecipient, l.commission), "commission failed");
        emit LetterDonated(letterId, l.recipient, charity, l.amount, l.commission);
        _refundFee(letterId);
    }

    // ---------------- 费用金 ----------------

    function _reimburse(uint256 letterId, address to) internal {
        Letter storage l = letters[letterId];
        if (l.feeDeposit == 0) return;
        uint256 pay = GAS_REIMBURSE < l.feeDeposit ? GAS_REIMBURSE : l.feeDeposit;
        l.feeDeposit -= pay;
        (bool ok, ) = payable(to).call{value: pay}("");
        if (ok) emit GasReimbursed(letterId, to, pay);
        else l.feeDeposit += pay; // 报销失败则留待结算退款
    }

    function _refundFee(uint256 letterId) internal {
        Letter storage l = letters[letterId];
        uint256 rest = l.feeDeposit;
        if (rest == 0) return;
        l.feeDeposit = 0;
        (bool ok, ) = payable(l.sender).call{value: rest}("");
        if (ok) emit FeeRefunded(letterId, l.sender, rest);
    }

    // ---------------- 治理（雏形） ----------------

    /// @notice 公益清单维护（雏形：部署者维护；主网治理方式待定）
    function setCharities(address[] calldata _charities) external {
        require(msg.sender == owner, "not owner");
        charities = _charities;
    }

    function charityCount() external view returns (uint256) {
        return charities.length;
    }

    function getCharity(uint256 i) external view returns (address) {
        return charities[i];
    }

    // ---------------- 查询 ----------------

    function letterCount() external view returns (uint256) {
        return letters.length;
    }

    function getLetter(uint256 letterId)
        external
        view
        returns (
            address sender,
            address recipient,
            string memory identifier,
            uint256 amount,
            uint256 commission,
            uint256 feeDeposit,
            string memory contentCid,
            string memory sealedKeyRef,
            LetterStatus status,
            bool read,
            uint256 createdAt
        )
    {
        Letter storage l = letters[letterId];
        return (
            l.sender,
            l.recipient,
            l.identifier,
            l.amount,
            l.commission,
            l.feeDeposit,
            l.contentCid,
            l.sealedKeyRef,
            l.status,
            l.read,
            l.createdAt
        );
    }

    function sentBy(address user) external view returns (uint256[] memory) {
        return _sentBy[user];
    }

    function receivedBy(address user) external view returns (uint256[] memory) {
        return _receivedBy[user];
    }

    /// @notice 全部未认领信件编号（待认领名单原始数据，前端按标识聚合）
    function pendingLetterIds() external view returns (uint256[] memory ids) {
        uint256 n = 0;
        for (uint256 i = 0; i < letters.length; i++) {
            if (letters[i].recipient == address(0) && letters[i].status == LetterStatus.Locked) n++;
        }
        ids = new uint256[](n);
        uint256 j = 0;
        for (uint256 i = 0; i < letters.length; i++) {
            if (letters[i].recipient == address(0) && letters[i].status == LetterStatus.Locked) ids[j++] = i;
        }
    }
}
