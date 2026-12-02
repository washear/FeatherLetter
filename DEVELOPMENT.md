# 羽书 FeatherLetter 开发说明（第一版）

第一版范围：网页版主线闭环八件——注册认领、写信、托管合约、送达（直达与未认领加密上链暂存）、签名已读、收下或捐赠处置、待认领名单、一键通知帖。只在测试链开发，不动主网真钱。

## 目录

- `contracts/FeatherLetter.sol`：托管合约（认领登记、写信锁款、签名已读、放款分账、捐赠随机、未认领登记与领信）
- `contracts/MockUSDC.sol`：测试代币（6 位小数，公开铸造）。注意：这是自建测试代币，不是真 USDC；Base Sepolia 上另有 Circle 官方测试 USDC，正式联调可替换合约的 token 地址重新部署。
- `test/`：合约自动化测试（11 项）
- `scripts/deploy.js`：部署（提成地址写定为项目 Safe，不可变参数）
- `scripts/e2e.js`：端到端验证（双钱包走通未认领与捐赠两条流程，含 IPFS 加解密与封存取钥）
- `scripts/seal-service.js`：条件封存服务雏形（见下）
- `docs/`：静态前端（GitHub Pages 从仓库根目录发布时，页面在 `/docs/` 路径下）
- `verification/`：本地链端到端验证记录与部署记录（交易哈希可查本地链）

## 本地跑通

```bash
npm install
cp .env.example .env   # 填测试钱包私钥（仅本地，勿提交）
npx hardhat test       # 合约测试
npx hardhat node       # 本地链（终端一）
node scripts/seal-service.js   # 封存服务（终端二，127.0.0.1:8787）
# IPFS 本地节点：kubo daemon，API 5001 / 网关 8080（终端三）
npx hardhat run scripts/deploy.js --network localhost
npx hardhat run scripts/e2e.js --network localhost
cd docs && python3 -m http.server 8000   # 前端预览 http://127.0.0.1:8000/
```

## Base Sepolia 部署

测试钱包需要少量 Base Sepolia ETH（水龙头领取）后：

```bash
npx hardhat run scripts/deploy.js --network baseSepolia
npx hardhat run scripts/e2e.js --network baseSepolia
```

部署记录写入 `deployments/baseSepolia.json`；再把 `docs/config.js` 按其中地址切换到 84532。

## 雏形与占位（如实标注）

一、条件封存：定版要求接去中心化条件解密（门限）网络。本版 `seal-service` 用单个本地托管人密钥对模拟同一接口（seal 时公钥加密保存，release 时查链上认领状态并验签放行）。接口形状可直接替换为门限网络，内部实现是单点信任，这是已知差距。
二、费用金代付：定版为收信人零成本。本版实现为：费用金（ETH）随信锁定，收信人每次动作后合约按固定额（0.0002 ETH）报销到其钱包，结算时余款退回发信人。主网应按各步实际 gas 计报销，并考虑 paymaster 方案。
三、捐赠随机：合约内用区块熵选公益地址（可预测性高于 VRF），公益清单为占位测试地址，非真实机构；主网应换真实清单并接 VRF。
四、签名已读：收信人对 readDigest 做 personal_sign、任何人可提交上链登记。此项在定版中属助手建议、待用户正式确认。
五、前端默认配置指向本地联调环境；GitHub Pages 上可打开界面，但完整功能需本地链、IPFS 节点与封存服务在运行，或切换到测试网部署后使用。
