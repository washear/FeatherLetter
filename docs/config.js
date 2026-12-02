// 羽书前端配置
// 当前指向本地联调部署（Hardhat 本地链 + 本地 IPFS 节点 + 本地封存服务雏形），开箱可跑。
// Base Sepolia 部署完成后：chainId 改 84532、rpcUrl 改 https://sepolia.base.org、
// 合约与代币地址填 deployments/baseSepolia.json 的值，即切换到测试网。
window.FL_CONFIG = {
  chainId: 31337,
  rpcUrl: "http://127.0.0.1:8545",
  contractAddress: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  tokenAddress: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  ipfsApi: "http://127.0.0.1:5001",
  ipfsGateway: "http://127.0.0.1:8080/ipfs/",
  sealApi: "http://127.0.0.1:8787",
  claimBaseUrl: "http://127.0.0.1:8000/",
};
