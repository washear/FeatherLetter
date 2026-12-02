# 羽书端到端验证记录（localhost）
时间：2026-12-02T10:10:44.512Z
合约：0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512  代币：0x5FbDB2315678afecb367f032d93F642f64180aa3（自建测试代币）
发信人 A：0xb9681Ee59464d86742DF51A6B13d36179A6057b3  收信人 B：0x4E8dD283d28570aA499DbdD1A9ae4B1F2510484c  提成地址：0x5De787deDd9657713ae7B085b75E7c9d4BaCBb6b

## 流程一：A 写信给未认领标识 twitter:@expert_demo
密文 IPFS CID：QmWaAubkUtkXLbmeKfPic75zucsLpJa4igTjQjG2G7bxqx  密文哈希：0x117fb0b928f626f272f16668ca5cf0e68281794bed12afd8fb85d2e2b1f83a63  封存钥匙引用：seal:70c0d70b82e699e32ff48ede14ffb978
发信交易：0xbba033cab37f1e799ec3d895c41111916c8866636930b6ac6457e47d57e843a4
待认领名单含本信：true（pending=0）
信件状态：recipient=0x0000000000000000000000000000000000000000 amount=5.0 commission=0.05
B 认领标识交易：0xd66137f8b9c787938c69bd4983a2a47d68e2f0ad374e235ebabe81b9061e3de1  B 的羽书号：1
B 领信交易：0x9f40f63a1ed63a76bfbb595ee2a6a88538106b976ff0b4b01ba7078e19c2379c
B 取钥解密成功，明文一致：true
签名已读交易（A 代提交）：0x3b0169048ad74ea1222a59f507bed3cd624e788ae70eb9fcf193b4c7d86c5a87  状态=1（1=已读没收钱） read=true
B 收下放款交易：0x38d44f5d2ce20a5944d739d4f5bca8526b3094f5b9125720290201de827714b8
分账核对：B 到账信款=5.0（应为 5 全额）
分账核对：提成地址到账=0.05（应为 0.05）
费用金核对：结算后 feeDeposit=0（应为 0，报销 0.0002 给 B、余 0.0008 退 A） 状态=2（2=已收钱）

## 流程二：A 直达写信给 B（2 tUSDC）
发信交易：0x987d6c1330603916f9747f94e2a5f8a433d146987c1bf5406de870dda211f990  CID：QmUTiejChuzRRmMgYHmc6ZkRqgHLopi52Stvm2Bo3HnDZT
签名已读交易：0x9ac17748a9c06122b7c4410e6cb14cb715edc1a9161350086b089b8b53455f4f
捐赠交易：0x2aa1c6d9fd4baf3d202a7897aeb34359eb163a6c369ca361bdf212d0f2414b56
捐赠核对：两家公益合计到账=2.0（应为 2 全额，随机一家）
捐赠核对：提成地址新增=0.02（应为 0.02） 状态=3（3=已捐赠）

结论：主线全流程走通，分账与定版一致。
