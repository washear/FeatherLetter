// 部署 FeatherLetter 到指定网络（--network baseSepolia / localhost / hardhat）
// 提成地址写定为用户 Safe；公益清单为占位测试地址（报告中注明）。
const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const FEE_RECIPIENT = "0x5De787deDd9657713ae7B085b75E7c9d4BaCBb6b";

async function main() {
  const [deployer] = await ethers.getSigners();
  const charity1 = process.env.CHARITY1_ADDR || "0xe5BC147A16679f97C9e19CDA41688b1207151ec3";
  const charity2 = process.env.CHARITY2_ADDR || "0xB259Afde0B6Ce72d6774e8d1EC893B45aB0ddd5e";
  console.log(`network=${network.name} deployer=${deployer.address}`);
  console.log(`deployer balance: ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} ETH`);

  const Mock = await ethers.getContractFactory("MockUSDC");
  const token = await Mock.deploy();
  await token.waitForDeployment();
  console.log(`MockUSDC (test token): ${await token.getAddress()} tx=${token.deploymentTransaction().hash}`);

  const FL = await ethers.getContractFactory("FeatherLetter");
  const fl = await FL.deploy(await token.getAddress(), FEE_RECIPIENT, [charity1, charity2]);
  await fl.waitForDeployment();
  console.log(`FeatherLetter: ${await fl.getAddress()} tx=${fl.deploymentTransaction().hash}`);
  console.log(`feeRecipient (immutable): ${await fl.feeRecipient()}`);

  // 给测试钱包 A/B 各铸 1000 tUSDC 便于联调
  for (const k of ["WALLET_A_ADDR", "WALLET_B_ADDR"]) {
    if (process.env[k]) {
      const tx = await token.mintTo(process.env[k], ethers.parseUnits("1000", 6));
      await tx.wait();
      console.log(`minted 1000 tUSDC to ${k}=${process.env[k]} tx=${tx.hash}`);
    }
  }

  const out = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    token: await token.getAddress(),
    tokenNote: "MockUSDC 自建测试代币（6 位小数），非真 USDC",
    featherLetter: await fl.getAddress(),
    feeRecipient: FEE_RECIPIENT,
    charities: [charity1, charity2],
    charitiesNote: "占位测试地址，非真实公益机构",
    deployer: deployer.address,
    deployTx: { token: token.deploymentTransaction().hash, featherLetter: fl.deploymentTransaction().hash },
    time: new Date().toISOString(),
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${network.name}.json`), JSON.stringify(out, null, 2));
  console.log(`saved deployments/${network.name}.json`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
