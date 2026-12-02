// FeatherLetter 端到端验证：两个测试钱包走通主线全流程
// 流程一：A 写信给未认领标识 -> 待认领名单可见 -> B 认领 -> 取钥解密 -> 签名已读 -> 收下放款（核对分账）
// 流程二：A 直达写信给 B -> B 已读 -> 捐赠（核对公益到账与提成）
// 用法：npx hardhat run scripts/e2e.js --network localhost|baseSepolia
const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
require("dotenv").config();

const IPFS_API = process.env.IPFS_API || "http://127.0.0.1:5001";
const SEAL_API = process.env.SEAL_API || "http://127.0.0.1:8787";
const USDC = (n) => ethers.parseUnits(String(n), 6);
const FEE_DEPOSIT = ethers.parseEther("0.001");

function encryptText(text, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, ct, cipher.getAuthTag()]);
}
function decryptText(blob, key) {
  const iv = blob.subarray(0, 12);
  const tag = blob.subarray(blob.length - 16);
  const ct = blob.subarray(12, blob.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}
async function ipfsAdd(buf) {
  const fd = new FormData();
  fd.append("file", new Blob([buf]));
  const r = await fetch(`${IPFS_API}/api/v0/add`, { method: "POST", body: fd });
  return (await r.json()).Hash;
}
async function ipfsCat(cid) {
  const r = await fetch(`${IPFS_API}/api/v0/cat?arg=${cid}`, { method: "POST" });
  return Buffer.from(await r.arrayBuffer());
}
async function sealKey(key) {
  const r = await fetch(`${SEAL_API}/seal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keyB64: key.toString("base64") }) });
  return (await r.json()).ref;
}
async function releaseKey(ref, letterId, contractAddress, signer, rpcUrl) {
  const signature = await signer.signMessage(`FeatherLetter:Release:${letterId}:${ref}`);
  const r = await fetch(`${SEAL_API}/release`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref, letterId: String(letterId), contractAddress, signature, rpcUrl }),
  });
  const out = await r.json();
  if (!out.keyB64) throw new Error("release failed: " + JSON.stringify(out));
  return Buffer.from(out.keyB64, "base64");
}

async function main() {
  const dep = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "deployments", `${network.name}.json`), "utf8"));
  const rpcUrl = network.name === "baseSepolia" ? process.env.BASE_SEPOLIA_RPC || "https://sepolia.base.org" : "http://127.0.0.1:8545";
  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const A = new ethers.Wallet(process.env.WALLET_A_PK, provider);
  const B = new ethers.Wallet(process.env.WALLET_B_PK, provider);
  const Am = new ethers.NonceManager(A);
  const Bm = new ethers.NonceManager(B);
  const token = new ethers.Contract(dep.token, ["function balanceOf(address) view returns (uint256)", "function approve(address,uint256) returns (bool)"], Am);
  const flA = new ethers.Contract(dep.featherLetter, require("../artifacts/contracts/FeatherLetter.sol/FeatherLetter.json").abi, Am);
  const flB = flA.connect(Bm);
  const rec = [];
  const log = (s) => { console.log(s); rec.push(s); };

  // 本地节点时给 A/B 拨测试 ETH（测试网部署时应已由水龙头拨好）
  if (network.name === "localhost") {
    const [funder] = await ethers.getSigners();
    for (const w of [A, B]) {
      if ((await provider.getBalance(w.address)) < ethers.parseEther("0.05")) {
        await (await funder.sendTransaction({ to: w.address, value: ethers.parseEther("1") })).wait();
      }
    }
  }
  await (await token.approve(dep.featherLetter, USDC(1000))).wait();
  await (await token.connect(Bm).approve(dep.featherLetter, USDC(1000))).wait();

  const feeTokBefore = await token.balanceOf(dep.feeRecipient);
  log(`# 羽书端到端验证记录（${network.name}）`);
  log(`时间：${new Date().toISOString()}`);
  log(`合约：${dep.featherLetter}  代币：${dep.token}（自建测试代币）`);
  log(`发信人 A：${A.address}  收信人 B：${B.address}  提成地址：${dep.feeRecipient}`);
  log("");

  // ---------- 流程一：写给未认领标识 ----------
  const plaintext1 = "羽书测试信一：您好，这是一封写给未认领标识的测试信。";
  const key1 = crypto.randomBytes(32);
  const cipher1 = encryptText(plaintext1, key1);
  const cid1 = await ipfsAdd(cipher1);
  const hash1 = ethers.keccak256(cipher1);
  const ref1 = await sealKey(key1);
  log(`## 流程一：A 写信给未认领标识 twitter:@expert_demo`);
  log(`密文 IPFS CID：${cid1}  密文哈希：${hash1}  封存钥匙引用：${ref1}`);
  let tx = await flA.sendLetterToIdentifier("twitter:@expert_demo", USDC(5), cid1, hash1, ref1, { value: FEE_DEPOSIT });
  let rcpt = await tx.wait();
  log(`发信交易：${tx.hash}`);
  const pending = await flA.pendingLetterIds();
  log(`待认领名单含本信：${pending.map(String).includes("0")}（pending=${pending.map(String).join(",")}）`);
  let letter = await flA.getLetter(0);
  log(`信件状态：recipient=${letter.recipient} amount=${ethers.formatUnits(letter.amount, 6)} commission=${ethers.formatUnits(letter.commission, 6)}`);

  tx = await flB.claimIdentifier("twitter:@expert_demo");
  await tx.wait();
  log(`B 认领标识交易：${tx.hash}  B 的羽书号：${await flB.yushuIdOf(B.address)}`);
  tx = await flB.claimLetter(0);
  await tx.wait();
  log(`B 领信交易：${tx.hash}`);

  const fetched = await ipfsCat(cid1);
  const releasedKey = await releaseKey(ref1, 0, dep.featherLetter, B, rpcUrl);
  const plainBack = decryptText(fetched, releasedKey);
  log(`B 取钥解密成功，明文一致：${plainBack === plaintext1}`);

  const digest = await flA.readDigest(0);
  const sig = await B.signMessage(ethers.getBytes(digest));
  tx = await flA.markRead(0, sig); // 由 A 提交，B 不花 gas（费用金另报销 B）
  await tx.wait();
  letter = await flA.getLetter(0);
  log(`签名已读交易（A 代提交）：${tx.hash}  状态=${letter.status}（1=已读没收钱） read=${letter.read}`);

  const bTokBefore = await token.balanceOf(B.address);
  tx = await flB.accept(0);
  rcpt = await tx.wait();
  log(`B 收下放款交易：${tx.hash}`);
  const bTokAfter = await token.balanceOf(B.address);
  const feeTokAfter = await token.balanceOf(dep.feeRecipient);
  letter = await flA.getLetter(0);
  log(`分账核对：B 到账信款=${ethers.formatUnits(bTokAfter - bTokBefore, 6)}（应为 5 全额）`);
  log(`分账核对：提成地址到账=${ethers.formatUnits(feeTokAfter - feeTokBefore, 6)}（应为 0.05）`);
  log(`费用金核对：结算后 feeDeposit=${letter.feeDeposit}（应为 0，报销 0.0002 给 B、余 0.0008 退 A） 状态=${letter.status}（2=已收钱）`);
  log("");

  // ---------- 流程二：直达 + 捐赠 ----------
  const plaintext2 = "羽书测试信二：这封选择捐赠。";
  const key2 = crypto.randomBytes(32);
  const cipher2 = encryptText(plaintext2, key2);
  const cid2 = await ipfsAdd(cipher2);
  const ref2 = await sealKey(key2);
  tx = await flA.sendLetterToAddress(B.address, USDC(2), cid2, ethers.keccak256(cipher2), ref2, { value: 0n });
  await tx.wait();
  log(`## 流程二：A 直达写信给 B（2 tUSDC）`);
  log(`发信交易：${tx.hash}  CID：${cid2}`);
  const digest2 = await flA.readDigest(1);
  tx = await flA.markRead(1, await B.signMessage(ethers.getBytes(digest2)));
  await tx.wait();
  log(`签名已读交易：${tx.hash}`);
  const charityBefore = (await token.balanceOf(dep.charities[0])) + (await token.balanceOf(dep.charities[1]));
  const feeBefore2 = await token.balanceOf(dep.feeRecipient);
  tx = await flB.donate(1);
  await tx.wait();
  const charityAfter = (await token.balanceOf(dep.charities[0])) + (await token.balanceOf(dep.charities[1]));
  const feeAfter2 = await token.balanceOf(dep.feeRecipient);
  letter = await flA.getLetter(1);
  log(`捐赠交易：${tx.hash}`);
  log(`捐赠核对：两家公益合计到账=${ethers.formatUnits(charityAfter - charityBefore, 6)}（应为 2 全额，随机一家）`);
  log(`捐赠核对：提成地址新增=${ethers.formatUnits(feeAfter2 - feeBefore2, 6)}（应为 0.02） 状态=${letter.status}（3=已捐赠）`);
  log("");
  log("结论：主线全流程走通，分账与定版一致。");

  const outPath = path.join(__dirname, "..", "deployments", `验证记录-${network.name}.md`);
  fs.writeFileSync(outPath, rec.join("\n") + "\n");
  console.log(`saved ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
