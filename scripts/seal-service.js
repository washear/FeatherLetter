// FeatherLetter 条件封存服务（雏形）
// ---------------------------------------------------------------
// 定版设计：未认领信的解密钥匙以「认领验证通过」为条件封存，认领一通过
// 自动对收信人放行，正式实现接去中心化条件解密（门限）网络。
// 本雏形用一个本地托管人（custodian）密钥对模拟该接口：
//   POST /seal    { keyB64 } -> { ref }        钥匙被托管人公钥加密保存
//   POST /release { ref, letterId, contractAddress, signature }
//        服务端查链上该信状态：recipient 已认领 且 签名来自 recipient
//        才解密放行钥匙。接口形状与门限网络一致，内部实现是单点托管，
//        这是已知的雏形差距（单点信任），报告中已标注。
// ---------------------------------------------------------------
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { ethers } = require("ethers");
require("dotenv").config();

const DIR = path.join(__dirname, "..", "seal-data");
fs.mkdirSync(DIR, { recursive: true });
const CUSTODIAN_FILE = path.join(DIR, "custodian.json");

let custodian;
if (fs.existsSync(CUSTODIAN_FILE)) {
  custodian = JSON.parse(fs.readFileSync(CUSTODIAN_FILE, "utf8"));
} else {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  custodian = {
    publicKey: publicKey.export({ type: "spki", format: "pem" }),
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }),
  };
  fs.writeFileSync(CUSTODIAN_FILE, JSON.stringify(custodian), { mode: 0o600 });
}

const ABI = [
  "function getLetter(uint256) view returns (address sender, address recipient, string identifier, uint256 amount, uint256 commission, uint256 feeDeposit, string contentCid, string sealedKeyRef, uint8 status, bool read, uint256 createdAt)",
];

function send(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "POST" });
    return res.end();
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    try {
      const data = JSON.parse(body || "{}");
      if (req.url === "/seal") {
        const keyBuf = Buffer.from(data.keyB64 || "", "base64");
        if (keyBuf.length !== 32) return send(res, 400, { error: "key must be 32 bytes" });
        const enc = crypto.publicEncrypt(
          { key: custodian.publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
          keyBuf
        );
        const id = crypto.randomBytes(16).toString("hex");
        fs.writeFileSync(path.join(DIR, id + ".json"), JSON.stringify({ sealed: enc.toString("base64") }), { mode: 0o600 });
        return send(res, 200, { ref: "seal:" + id });
      }
      if (req.url === "/release") {
        const { ref, letterId, contractAddress, signature, rpcUrl } = data;
        if (!ref || !ref.startsWith("seal:")) return send(res, 400, { error: "bad ref" });
        const id = ref.slice(5);
        const file = path.join(DIR, id + ".json");
        if (!fs.existsSync(file)) return send(res, 404, { error: "sealed key not found" });
        const provider = new ethers.JsonRpcProvider(rpcUrl || process.env.BASE_SEPOLIA_RPC || "http://127.0.0.1:8545");
        const fl = new ethers.Contract(contractAddress, ABI, provider);
        const letter = await fl.getLetter(BigInt(letterId));
        const recipient = letter.recipient;
        if (recipient === ethers.ZeroAddress) return send(res, 403, { error: "letter not claimed yet" });
        const msg = `FeatherLetter:Release:${letterId}:${ref}`;
        const signer = ethers.verifyMessage(msg, signature);
        if (signer.toLowerCase() !== recipient.toLowerCase()) return send(res, 403, { error: "signature not from recipient" });
        const sealed = JSON.parse(fs.readFileSync(file, "utf8")).sealed;
        const keyBuf = crypto.privateDecrypt(
          { key: custodian.privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" },
          Buffer.from(sealed, "base64")
        );
        return send(res, 200, { keyB64: keyBuf.toString("base64") });
      }
      return send(res, 404, { error: "not found" });
    } catch (e) {
      return send(res, 500, { error: String(e.message || e) });
    }
  });
});

const PORT = process.env.SEAL_PORT || 8787;
server.listen(PORT, "127.0.0.1", () => console.log(`seal-service (prototype custodian) listening on 127.0.0.1:${PORT}`));
