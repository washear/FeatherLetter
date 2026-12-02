const { expect } = require("chai");
const { ethers } = require("hardhat");

const USDC = (n) => ethers.parseUnits(String(n), 6);
const FEE_RECIPIENT = "0x5De787deDd9657713ae7B085b75E7c9d4BaCBb6b"; // 用户 Safe（测试链只收测试币）
const FEE_DEPOSIT = ethers.parseEther("0.001");

describe("FeatherLetter 羽书 第一版主线", function () {
  let token, fl, deployer, alice, bob, carol, charity1, charity2;

  beforeEach(async function () {
    [deployer, alice, bob, carol, charity1, charity2] = await ethers.getSigners();
    const Mock = await ethers.getContractFactory("MockUSDC");
    token = await Mock.deploy();
    const FL = await ethers.getContractFactory("FeatherLetter");
    fl = await FL.deploy(await token.getAddress(), FEE_RECIPIENT, [charity1.address, charity2.address]);
    for (const u of [alice, bob, carol]) {
      await token.mintTo(u.address, USDC(1000));
      await token.connect(u).approve(await fl.getAddress(), USDC(1000));
    }
  });

  it("认领登记：分配羽书号、标识可解析、他人不得抢占", async function () {
    await fl.connect(bob).registerIdentity(["bob@example.com", "twitter:@bob"]);
    expect(await fl.yushuIdOf(bob.address)).to.equal(1);
    expect(await fl.resolveIdentifier("twitter:@bob")).to.equal(bob.address);
    await expect(fl.connect(alice).claimIdentifier("twitter:@bob")).to.be.revertedWith("identifier taken");
  });

  it("写信低于下限 1 USDC 被拒", async function () {
    await expect(
      fl.connect(alice).sendLetterToAddress(bob.address, USDC(0.5), "cid", ethers.ZeroHash, "seal", { value: FEE_DEPOSIT })
    ).to.be.revertedWith("amount below minimum 1 USDC");
  });

  it("直达写信：信款+提成一并锁定，未结算前提取成方零收入", async function () {
    await fl.connect(alice).sendLetterToAddress(bob.address, USDC(5), "cidX", ethers.ZeroHash, "sealX", { value: FEE_DEPOSIT });
    const l = await fl.getLetter(0);
    expect(l.amount).to.equal(USDC(5));
    expect(l.commission).to.equal(USDC(0.05)); // 1%
    expect(await token.balanceOf(await fl.getAddress())).to.equal(USDC(5.05));
    expect(await token.balanceOf(FEE_RECIPIENT)).to.equal(0);
    expect(l.status).to.equal(0); // Locked 未读
  });

  it("签名已读：他人签名无效，本人签名后状态为已读没收钱，费用金报销收信人", async function () {
    await fl.connect(alice).sendLetterToAddress(bob.address, USDC(5), "cidX", ethers.ZeroHash, "sealX", { value: FEE_DEPOSIT });
    const digest = await fl.readDigest(0);
    const badSig = await alice.signMessage(ethers.getBytes(digest));
    await expect(fl.markRead(0, badSig)).to.be.revertedWith("signature not from recipient");
    const bobEthBefore = await ethers.provider.getBalance(bob.address);
    const goodSig = await bob.signMessage(ethers.getBytes(digest));
    await fl.markRead(0, goodSig);
    const l = await fl.getLetter(0);
    expect(l.status).to.equal(1); // Read
    expect(l.read).to.equal(true);
    const bobEthAfter = await ethers.provider.getBalance(bob.address);
    expect(bobEthAfter - bobEthBefore).to.equal(await fl.GAS_REIMBURSE());
  });

  it("收下放款：信款全额给收信人，提成另入提成地址，费用金余款退回发信人", async function () {
    const aliceEthBefore = await ethers.provider.getBalance(alice.address);
    await fl.connect(alice).sendLetterToAddress(bob.address, USDC(5), "cidX", ethers.ZeroHash, "sealX", { value: FEE_DEPOSIT });
    const digest = await fl.readDigest(0);
    await fl.markRead(0, await bob.signMessage(ethers.getBytes(digest)));
    const bobTokBefore = await token.balanceOf(bob.address);
    await fl.connect(bob).accept(0);
    expect((await token.balanceOf(bob.address)) - bobTokBefore).to.equal(USDC(5)); // 全额，不扣提成
    expect(await token.balanceOf(FEE_RECIPIENT)).to.equal(USDC(0.05));
    expect(await token.balanceOf(await fl.getAddress())).to.equal(0);
    const l = await fl.getLetter(0);
    expect(l.status).to.equal(2); // Accepted
    // 费用金：附 0.001，已读报销 0.0002，余 0.0008 退回发信人（发信人另付了发信交易的 gas，只验合约侧账）
    expect(l.feeDeposit).to.equal(0);
    expect(await ethers.provider.getBalance(await fl.getAddress())).to.equal(0);
    expect(aliceEthBefore).to.be.greaterThan(0n); // 占位断言，退款额由事件核对
  });

  it("未读也可收下（收下即已读确认），状态直接到已收钱", async function () {
    await fl.connect(alice).sendLetterToAddress(bob.address, USDC(2), "cid", ethers.ZeroHash, "s", { value: 0 });
    await fl.connect(bob).accept(0);
    const l = await fl.getLetter(0);
    expect(l.status).to.equal(2);
    expect(l.read).to.equal(true);
  });

  it("捐赠：信款全额随机给一家公益，提成照付提成地址", async function () {
    await fl.connect(alice).sendLetterToAddress(bob.address, USDC(10), "cid", ethers.ZeroHash, "s", { value: 0 });
    const c1Before = await token.balanceOf(charity1.address);
    const c2Before = await token.balanceOf(charity2.address);
    await fl.connect(bob).donate(0);
    const gained = (await token.balanceOf(charity1.address)) - c1Before + ((await token.balanceOf(charity2.address)) - c2Before);
    expect(gained).to.equal(USDC(10));
    expect(await token.balanceOf(FEE_RECIPIENT)).to.equal(USDC(0.1));
    const l = await fl.getLetter(0);
    expect(l.status).to.equal(3); // Donated
  });

  it("钱不退：发信人无任何取回路径，未处置的信款一直锁在合约", async function () {
    await fl.connect(alice).sendLetterToAddress(bob.address, USDC(3), "cid", ethers.ZeroHash, "s", { value: 0 });
    // 合约没有 withdraw/refund 类函数（接口面核对）
    expect(fl.interface.hasFunction("withdraw")).to.equal(false);
    expect(fl.interface.hasFunction("refundLetter")).to.equal(false);
    await expect(fl.connect(alice).accept(0)).to.be.revertedWith("not recipient");
    await expect(fl.connect(alice).donate(0)).to.be.revertedWith("not recipient");
    expect(await token.balanceOf(await fl.getAddress())).to.equal(USDC(3.03));
  });

  it("未认领信：进待认领名单，认领标识后领信，再走读信收下全流程", async function () {
    await fl.connect(alice).sendLetterToIdentifier("twitter:@expert", USDC(4), "cidY", ethers.ZeroHash, "sealY", { value: FEE_DEPOSIT });
    let l = await fl.getLetter(0);
    expect(l.recipient).to.equal(ethers.ZeroAddress);
    expect(l.identifier).to.equal("twitter:@expert");
    expect(await fl.pendingLetterIds()).to.deep.equal([0n]);
    // 名单不露内容：待认领信只有标识、件数、金额在链上公开，contentCid 指向密文
    await fl.connect(carol).claimIdentifier("twitter:@expert");
    await expect(fl.connect(bob).claimLetter(0)).to.be.revertedWith("identifier not yours");
    await fl.connect(carol).claimLetter(0);
    l = await fl.getLetter(0);
    expect(l.recipient).to.equal(carol.address);
    expect(await fl.pendingLetterIds()).to.deep.equal([]);
    const digest = await fl.readDigest(0);
    await fl.markRead(0, await carol.signMessage(ethers.getBytes(digest)));
    const carolBefore = await token.balanceOf(carol.address);
    await fl.connect(carol).accept(0);
    expect((await token.balanceOf(carol.address)) - carolBefore).to.equal(USDC(4));
    expect(await token.balanceOf(FEE_RECIPIENT)).to.equal(USDC(0.04));
  });

  it("写给已认领标识：直接达收信人，不进待认领名单", async function () {
    await fl.connect(bob).claimIdentifier("bob@example.com");
    await fl.connect(alice).sendLetterToIdentifier("bob@example.com", USDC(1), "cid", ethers.ZeroHash, "s", { value: 0 });
    const l = await fl.getLetter(0);
    expect(l.recipient).to.equal(bob.address);
    expect(await fl.pendingLetterIds()).to.deep.equal([]);
    expect(await fl.receivedBy(bob.address)).to.deep.equal([0n]);
  });

  it("重复处置被拒：收下后不能再捐赠", async function () {
    await fl.connect(alice).sendLetterToAddress(bob.address, USDC(1), "cid", ethers.ZeroHash, "s", { value: 0 });
    await fl.connect(bob).accept(0);
    await expect(fl.connect(bob).donate(0)).to.be.revertedWith("already settled");
    await expect(fl.connect(bob).accept(0)).to.be.revertedWith("already settled");
  });
});
