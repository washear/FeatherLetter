// 羽书 FeatherLetter 第一版前端（静态站）
// 链：Base Sepolia 测试网（config.js 可改）；钱包：小狐狸 MetaMask
const CFG = window.FL_CONFIG;
const FL_ABI = [
  "function registerIdentity(string[] identifiers) returns (uint256)",
  "function claimIdentifier(string identifier)",
  "function yushuIdOf(address) view returns (uint256)",
  "function resolveIdentifier(string) view returns (address)",
  "function sendLetterToAddress(address recipient, uint256 amount, string contentCid, bytes32 contentHash, string sealedKeyRef) payable returns (uint256)",
  "function sendLetterToIdentifier(string identifier, uint256 amount, string contentCid, bytes32 contentHash, string sealedKeyRef) payable returns (uint256)",
  "function claimLetter(uint256 letterId)",
  "function readDigest(uint256 letterId) view returns (bytes32)",
  "function markRead(uint256 letterId, bytes signature)",
  "function accept(uint256 letterId)",
  "function donate(uint256 letterId)",
  "function getLetter(uint256 letterId) view returns (address sender, address recipient, string identifier, uint256 amount, uint256 commission, uint256 feeDeposit, string contentCid, string sealedKeyRef, uint8 status, bool read, uint256 createdAt)",
  "function sentBy(address) view returns (uint256[])",
  "function receivedBy(address) view returns (uint256[])",
  "function pendingLetterIds() view returns (uint256[])",
];
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256) returns (bool)",
  "function decimals() view returns (uint8)",
];
const STATUS_TEXT = ["未读", "已读、没收钱", "已读、已收钱", "已读、已捐赠"];
const NOTIFY_TEXT = "有人付钱给您寄了信，您收信阅读之后，可以决定收钱或者捐赠，请登录羽书收信";

let provider, signer, me, fl, token;

const $ = (id) => document.getElementById(id);
function log(msg) { $("log").textContent += msg + "\n"; }
function fmt(n) { return ethers.formatUnits(n, 6); }

// ---------- AES-256-GCM（与 Node 端同格式：base64(iv||ct||tag)） ----------
async function encryptText(text) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const keyRaw = new Uint8Array(await crypto.subtle.exportKey("raw", key));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text)));
  const ct = out.slice(0, out.length - 16), tag = out.slice(out.length - 16);
  const blob = new Uint8Array([...iv, ...ct, ...tag]);
  return { blob, keyRaw };
}
async function decryptBlob(blob, keyRaw) {
  const iv = blob.slice(0, 12), tag = blob.slice(blob.length - 16), ct = blob.slice(12, blob.length - 16);
  const joined = new Uint8Array([...ct, ...tag]);
  const key = await crypto.subtle.importKey("raw", keyRaw, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, joined);
  return new TextDecoder().decode(plain);
}
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ---------- IPFS / 封存服务 ----------
async function ipfsAdd(blob) {
  const fd = new FormData();
  fd.append("file", new Blob([blob]));
  const r = await fetch(`${CFG.ipfsApi}/api/v0/add`, { method: "POST", body: fd });
  return (await r.json()).Hash;
}
async function ipfsGet(cid) {
  const r = await fetch(`${CFG.ipfsGateway}${cid}`);
  return new Uint8Array(await r.arrayBuffer());
}
async function sealKey(keyRaw) {
  const r = await fetch(`${CFG.sealApi}/seal`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ keyB64: b64(keyRaw) }) });
  return (await r.json()).ref;
}
async function releaseKey(ref, letterId) {
  const signature = await signer.signMessage(`FeatherLetter:Release:${letterId}:${ref}`);
  const r = await fetch(`${CFG.sealApi}/release`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ref, letterId: String(letterId), contractAddress: CFG.contractAddress, signature, rpcUrl: CFG.rpcUrl }),
  });
  const out = await r.json();
  if (!out.keyB64) throw new Error("取钥失败：" + (out.error || "未知"));
  return unb64(out.keyB64);
}

// ---------- 钱包 ----------
async function connect() {
  if (!window.ethereum) { alert("请先安装小狐狸 MetaMask"); return; }
  provider = new ethers.BrowserProvider(window.ethereum);
  const net = await provider.getNetwork();
  if (Number(net.chainId) !== CFG.chainId) {
    try {
      await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x" + CFG.chainId.toString(16) }] });
      provider = new ethers.BrowserProvider(window.ethereum);
    } catch (e) { alert("请在小狐狸中切换到 Base Sepolia 测试网（chainId 84532）"); return; }
  }
  signer = await provider.getSigner();
  me = await signer.getAddress();
  fl = new ethers.Contract(CFG.contractAddress, FL_ABI, signer);
  token = new ethers.Contract(CFG.tokenAddress, ERC20_ABI, signer);
  const yid = await fl.yushuIdOf(me);
  const bal = await token.balanceOf(me);
  $("who").textContent = `${me.slice(0, 6)}…${me.slice(-4)}${yid > 0 ? " · 羽书号 " + yid : " · 未注册"} · ${fmt(bal)} tUSDC`;
  log("已连接：" + me);
  refreshIdentity();
}
$("connectBtn").onclick = connect;

// ---------- 标签页 ----------
document.querySelectorAll("#tabs button").forEach((b) => {
  b.onclick = () => {
    document.querySelectorAll("#tabs button").forEach((x) => x.classList.remove("active"));
    b.classList.add("active");
    for (const t of ["claim", "send", "inbox", "sent", "pending"]) $("tab-" + t).hidden = t !== b.dataset.tab;
    if (b.dataset.tab === "inbox") refreshInbox();
    if (b.dataset.tab === "sent") refreshSent();
    if (b.dataset.tab === "pending") refreshPending();
  };
});

// ---------- 注册认领 ----------
async function refreshIdentity() {
  if (!fl) return;
  const yid = await fl.yushuIdOf(me);
  $("myIdentity").innerHTML = yid > 0 ? `你的羽书号：<b>${yid}</b>` : "你还没有羽书号，认领任意标识后自动分配。";
  // 我名下可领的未认领信
  const ids = await fl.pendingLetterIds();
  const mine = [];
  for (const id of ids) {
    const l = await fl.getLetter(id);
    const owner = await fl.resolveIdentifier(l.identifier);
    if (owner.toLowerCase() === me.toLowerCase()) mine.push({ id, identifier: l.identifier, amount: l.amount });
  }
  $("claimable").innerHTML = mine.length
    ? "<h4>挂在你标识下的待领信</h4>" + mine.map((m) => `<div class="card">标识 ${m.identifier} · ${fmt(m.amount)} USDC <button class="btn" onclick="claimLetter(${m.id})">领信</button></div>`).join("")
    : "";
}
window.claimLetter = async (id) => {
  const tx = await fl.claimLetter(id);
  await tx.wait();
  log(`已领信 #${id}，交易 ${tx.hash}`);
  refreshIdentity(); refreshInbox();
};
$("claimBtn").onclick = async () => {
  const ids = $("claimIds").value.split("\n").map((s) => s.trim()).filter(Boolean);
  if (!ids.length) return alert("请填至少一个标识");
  const tx = await fl.registerIdentity(ids);
  await tx.wait();
  log(`认领完成，交易 ${tx.hash}`);
  connect();
};
// 通知链接 #claim=标识 预填
if (location.hash.startsWith("#claim=")) {
  $("claimIds").value = decodeURIComponent(location.hash.slice(7));
}

// ---------- 写信 ----------
function calc() {
  const amt = parseFloat($("sendAmount").value || "0");
  const commission = amt * 0.01;
  $("sendCalc").textContent = amt > 0 ? `本次合计锁定：信款 ${amt} + 提成 ${commission.toFixed(6)} USDC，另附费用金 ${$("sendFee").value} ETH` : "";
}
$("sendAmount").oninput = calc; $("sendFee").oninput = calc; calc();
$("sendMode").onchange = () => {
  $("targetLabel").textContent = $("sendMode").value === "identifier" ? "收信人标识（如 twitter:@expert、姓名加单位、手机号）" : "收信人钱包地址";
  $("sendTarget").placeholder = $("sendMode").value === "identifier" ? "twitter:@expert" : "0x…";
};
$("sendBtn").onclick = async () => {
  try {
    $("sendBtn").disabled = true;
    const target = $("sendTarget").value.trim();
    const body = $("sendBody").value;
    const amount = ethers.parseUnits($("sendAmount").value, 6);
    if (!target || !body) throw new Error("收信人和正文不能为空");
    if (amount < 1000000n) throw new Error("信款下限 1 USDC");
    const { blob, keyRaw } = await encryptText(body);
    const cid = await ipfsAdd(blob);
    const contentHash = ethers.keccak256(blob);
    const ref = await sealKey(keyRaw);
    const total = amount + amount / 100n;
    const allowance = await token.allowance(me, CFG.contractAddress);
    if (allowance < total) { const t = await token.approve(CFG.contractAddress, total); await t.wait(); }
    const value = ethers.parseEther($("sendFee").value || "0");
    let tx;
    if ($("sendMode").value === "identifier") tx = await fl.sendLetterToIdentifier(target, amount, cid, contentHash, ref, { value });
    else tx = await fl.sendLetterToAddress(target, amount, cid, contentHash, ref, { value });
    const rcpt = await tx.wait();
    log(`发信成功，交易 ${tx.hash}，密文 CID ${cid}`);
    if ($("sendMode").value === "identifier") {
      const owner = await fl.resolveIdentifier(target);
      if (owner === ethers.ZeroAddress) {
        const link = `${CFG.claimBaseUrl}#claim=${encodeURIComponent(target)}`;
        const post = `${NOTIFY_TEXT} ${link}`;
        $("notifyBox").innerHTML = `<div class="note"><b>对方尚未认领。</b>把下面这条发到你自己的社交媒体，点名对方：<br><br><span id="notifyText">${post}</span><br>
          <div class="row"><button class="btn secondary" onclick="navigator.clipboard.writeText(document.getElementById('notifyText').textContent)">复制通知帖</button>
          <a class="btn secondary" style="text-decoration:none" target="_blank" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(post)}">发到 X / 推特</a>
          <a class="btn secondary" style="text-decoration:none" target="_blank" href="https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(post)}">发到 Facebook</a></div></div>`;
      }
    }
  } catch (e) { alert(e.message || e); log("发信失败：" + (e.message || e)); }
  $("sendBtn").disabled = false;
};

// ---------- 收信箱 ----------
async function letterCard(id, l, mine) {
  const el = document.createElement("div");
  el.className = "card";
  el.innerHTML = `<div>信 #${id} · <b>${fmt(l.amount)} USDC</b> · <span class="status">${STATUS_TEXT[Number(l.status)]}</span></div>
    <div class="meta">来自 ${l.sender}${l.identifier ? " · 标识 " + l.identifier : ""} · 提成 ${fmt(l.commission)} USDC · ${new Date(Number(l.createdAt) * 1000).toLocaleString()}</div>
    <div class="body" style="margin-top:8px"></div>`;
  if (mine) {
    const row = document.createElement("div"); row.className = "row";
    const bRead = document.createElement("button"); bRead.className = "btn secondary"; bRead.textContent = "读取信件";
    bRead.onclick = async () => {
      try {
        const keyRaw = await releaseKey(l.sealedKeyRef, id);
        const blob = await ipfsGet(l.contentCid);
        el.querySelector(".body").textContent = await decryptBlob(blob, keyRaw);
      } catch (e) { alert(e.message || e); }
    };
    const bSign = document.createElement("button"); bSign.className = "btn secondary"; bSign.textContent = "签名已读";
    bSign.onclick = async () => {
      const digest = await fl.readDigest(id);
      const sig = await signer.signMessage(ethers.getBytes(digest));
      const tx = await fl.markRead(id, sig); await tx.wait();
      log(`已登记已读 #${id}，交易 ${tx.hash}`); refreshInbox();
    };
    const bAcc = document.createElement("button"); bAcc.className = "btn"; bAcc.textContent = "收下";
    bAcc.onclick = async () => { const tx = await fl.accept(id); await tx.wait(); log(`已收下 #${id}，交易 ${tx.hash}`); refreshInbox(); };
    const bDon = document.createElement("button"); bDon.className = "btn"; bDon.textContent = "捐赠";
    bDon.onclick = async () => { const tx = await fl.donate(id); await tx.wait(); log(`已捐赠 #${id}，交易 ${tx.hash}`); refreshInbox(); };
    row.append(bRead, bSign, bAcc, bDon);
    el.appendChild(row);
  }
  return el;
}
async function refreshInbox() {
  if (!fl) return;
  const ids = await fl.receivedBy(me);
  const items = [];
  for (const id of ids) items.push({ id, l: await fl.getLetter(id) });
  items.sort((a, b) => (b.l.amount > a.l.amount ? 1 : -1)); // 按金额高到低
  const box = $("inboxList"); box.innerHTML = "";
  for (const { id, l } of items) box.appendChild(await letterCard(id, l, true));
  if (!items.length) box.textContent = "暂无信件。";
}
$("inboxRefresh").onclick = refreshInbox;

// ---------- 已发信 ----------
async function refreshSent() {
  if (!fl) return;
  const ids = await fl.sentBy(me);
  const box = $("sentList"); box.innerHTML = "";
  for (const id of ids) {
    const l = await fl.getLetter(id);
    const el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `<div>信 #${id} · <b>${fmt(l.amount)} USDC</b> · <span class="status">${STATUS_TEXT[Number(l.status)]}</span></div>
      <div class="meta">收信人 ${l.recipient === ethers.ZeroAddress ? "未认领（标识 " + l.identifier + "）" : l.recipient} · ${new Date(Number(l.createdAt) * 1000).toLocaleString()}</div>`;
    box.appendChild(el);
  }
  if (!ids.length) box.textContent = "暂无已发信。";
}
$("sentRefresh").onclick = refreshSent;

// ---------- 待认领名单 ----------
async function refreshPending() {
  if (!fl) return;
  const ids = await fl.pendingLetterIds();
  const agg = new Map();
  for (const id of ids) {
    const l = await fl.getLetter(id);
    const cur = agg.get(l.identifier) || { count: 0, total: 0n };
    cur.count++; cur.total += l.amount;
    agg.set(l.identifier, cur);
  }
  const box = $("pendingList"); box.innerHTML = "";
  for (const [identifier, v] of agg) {
    const el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `<b>${identifier}</b> · ${v.count} 封 · 共 ${fmt(v.total)} USDC <button class="btn secondary" onclick="document.querySelector('[data-tab=claim]').click();document.getElementById('claimIds').value='${identifier.replace(/'/g, "")}'">我来认领</button>`;
    box.appendChild(el);
  }
  if (!agg.size) box.textContent = "暂无待认领信件。";
}
$("pendingRefresh").onclick = refreshPending;
