#!/usr/bin/env node
{ const w = process.stderr.write; process.stderr.write = (chunk, ...args) => typeof chunk === 'string' && chunk.includes('DeprecationWarning') ? true : w.apply(process.stderr, [chunk, ...args]); }


// ========= Sing-box TUIC/Naive + Xray xHTTP 直连/Argo 固定隧道 变量设置 =========


const TUIC_PORT = process.env.TUIC_PORT || "";                                        // TUIC 直连 UDP 端口（留空=不部署 TUIC，SERVER_PORT 不会再自动启用 TUIC；填写后实际监听端口仍按原逻辑优先使用面板 SERVER_PORT）

// ---- xHTTP 直连（H2=TCP，H3=UDP/QUIC；端口留空=不部署对应协议）----
const XHTTP_H2_PORT = process.env.XHTTP_H2_PORT || "";                                // xHTTP-H2 直连 TCP 端口（须填翼龙面板已分配的端口）
const XHTTP_H3_PORT = process.env.XHTTP_H3_PORT || "25806";                                // xHTTP-H3 直连 UDP 端口（须填翼龙面板已分配的端口）
const XHTTP_SELF_SIGNED = process.env.XHTTP_SELF_SIGNED || "false";                   // xHTTP 自签确认：true=确认使用自签证书（allowInsecure=1）；false=不使用自签
const XHTTP_DOMAIN = process.env.XHTTP_DOMAIN || "";                                  // xHTTP 直连域名（与 XHTTP_API 同时填写时走域名证书模式，优先于自签）
const XHTTP_API = process.env.XHTTP_API || "";                                        // Cloudflare API Token（DNS-01 申请证书；需该域名所在 Zone 的 DNS 编辑 + Zone 读取权限）

// ---- NaiveProxy 直连（只有域名证书 + API 模式；H2=TCP，H3=UDP/QUIC）----
const NAIVE_H2_PORT = process.env.NAIVE_H2_PORT || "26236";                                // Naive-H2 直连 TCP 端口（留空=不部署）
const NAIVE_H3_PORT = process.env.NAIVE_H3_PORT || "26236";                                // Naive-H3 直连 UDP 端口（留空=不部署）
const NAIVE_DOMAIN = process.env.NAIVE_DOMAIN || "";                                  // Naive 直连域名（部署 Naive 时必填，A/AAAA 记录需指向本机）
const NAIVE_API = process.env.NAIVE_API || "";                                        // Cloudflare API Token（DNS-01 申请证书；权限要求同 XHTTP_API）
const NAIVE_USERNAME = process.env.NAIVE_USERNAME || "";                              // Naive 用户名（留空=自动生成并持久化，与密码相同，同参考 sh 逻辑）
const NAIVE_PASSWORD = process.env.NAIVE_PASSWORD || "";                              // Naive 密码（留空=自动生成并持久化；只填其一时另一项与之相同）

// ---- Argo 固定隧道（原有逻辑不变）----
const ARGO_PORT = process.env.ARGO_PORT || "8001";                                    // 固定隧道回源端口（与服务URL端口一致 http://127.0.0.1:8001）

const ARGO_DOMAIN = process.env.ARGO_DOMAIN || "";                                    // 固定隧道域名（必须与 PORT/AUTH 同时具备才部署）

const ARGO_AUTH = process.env.ARGO_AUTH || "";                                        // 固定隧道 Token（必须与 PORT/DOMAIN 同时具备才部署）

const ARGO_PROTOCOL = process.env.ARGO_PROTOCOL || "quic";                            // http2或quic（http2=稳定+低占用；quic=响应快+占用略高）

const ARGO_CONNECTIONS = process.env.ARGO_CONNECTIONS || "1";                         // 隧道连接数量 建议http2≤4，quic=1

const CFIP = process.env.CFIP || "www.teamviewer.com";                                // 优选域名（备选 www.visa.com.hk  usa.visa.com  www.wto.org  www.shopify.com )

const PUBLIC_IP = process.env.PUBLIC_IP || "";                                        // 直连节点公网 IP（留空=自动查询；自动查询不到时手动填写，勿填 0.0.0.0/内网 IP；域名证书模式节点不依赖此项）


// ============================ 变量设置完成 ===============================
// 说明：
// 1. 同一数字端口可同时给 TCP 与 UDP 协议使用（例如 TUIC-UDP 与 xHTTP-H2-TCP 同号），
//    但同为 TCP 或同为 UDP 的两个协议不能同号，冲突时后者会被跳过并在日志中提示。
// 2. xHTTP 证书优先级：XHTTP_DOMAIN+XHTTP_API 域名证书 > XHTTP_SELF_SIGNED=true 自签证书。
//    域名证书申请失败时，只有 XHTTP_SELF_SIGNED=true 才会回退自签，否则跳过 xHTTP 直连。
// 3. Naive 没有自签模式：NAIVE_DOMAIN/NAIVE_API 缺失或证书申请失败时，只跳过 Naive，不影响其他节点。
// 4. 域名证书通过 Cloudflare DNS-01（Let's Encrypt）申请并缓存到 FILE_PATH/certs/<域名>/，
//    有效期剩余 30 天以上时重启直接复用，不会每次重启都重新申请；运行期间每天检查一次续期。

const DIRECT_PORT = process.env.DIRECT_PORT || process.env.SERVER_PORT || TUIC_PORT;
// TUIC 开关只看置顶变量 TUIC_PORT 是否填写：
// 翼龙面板会注入 SERVER_PORT，部分面板/Egg 还会注入 DIRECT_PORT，
// 这些注入值只决定 TUIC 启用后的实际监听端口，绝不能单独把 TUIC 打开，
// 否则 TUIC 会抢占 xHTTP-H3 的 UDP 端口，导致 xHTTP 只剩 H2 节点。
// DIRECT_PORT=0 仍可作为显式关闭 TUIC 的覆盖开关。
const TUIC_EXPLICITLY_ENABLED = (() => {
  if (String(process.env.DIRECT_PORT || "").trim() === "0") return false;
  const raw = String(TUIC_PORT || "").trim();
  return raw !== "" && raw !== "0";
})();
const CFPORT = process.env.CFPORT || 443;
const FILE_PATH = process.env.FILE_PATH || ".tmp";
const URL_FILE_PATH = process.env.URL_FILE_PATH || "sub.txt";

const http = require("http");
const https = require("https");
const dns = require("dns");
const net = require("net");
const os = require("os");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const readline = require("readline");
const { spawn, execSync, execFile, execFileSync } = require("child_process");

const log = (msg) => process.stdout.write(msg + "\n");

const iataMap = {
  HKG: "香港", TPE: "台湾", NRT: "日本", HND: "日本", KIX: "日本",
  ICN: "韩国", SIN: "新加坡", BKK: "泰国", MNL: "菲律宾", SGN: "越南",
  LAX: "美国", DFW: "美国", SJC: "美国", SEA: "美国", JFK: "美国", ORD: "美国",
  LHR: "英国", FRA: "德国", CDG: "法国", AMS: "荷兰", HEL: "芬兰"
};

const totalMemMB = Math.round(os.totalmem() / 1024 / 1024);
let singboxMemLimit, xrayMemLimit, cloudflaredMemLimit, dynamicGOGC, dynamicProcs;

if (totalMemMB <= 160) {
  singboxMemLimit = "20MiB";
  xrayMemLimit = "20MiB";
  cloudflaredMemLimit = "45MiB";
  dynamicGOGC = "400";
  dynamicProcs = "1";
} else if (totalMemMB < 256) {
  singboxMemLimit = "40MiB";
  xrayMemLimit = "40MiB";
  cloudflaredMemLimit = "90MiB";
  dynamicGOGC = "250";
  dynamicProcs = "1";
} else if (totalMemMB < 352) {
  singboxMemLimit = "65MiB";
  xrayMemLimit = "65MiB";
  cloudflaredMemLimit = "130MiB";
  dynamicGOGC = "300";
  dynamicProcs = "1";
} else if (totalMemMB < 448) {
  singboxMemLimit = "65MiB";
  xrayMemLimit = "65MiB";
  cloudflaredMemLimit = "140MiB";
  dynamicGOGC = "220";
  dynamicProcs = "1";
} else if (totalMemMB < 576) {
  singboxMemLimit = "80MiB";
  xrayMemLimit = "80MiB";
  cloudflaredMemLimit = "160MiB";
  dynamicGOGC = "200";
  dynamicProcs = "1";
} else {
  singboxMemLimit = "200MiB";
  xrayMemLimit = "200MiB";
  cloudflaredMemLimit = "350MiB";
  dynamicGOGC = "200";
  dynamicProcs = process.env.GOMAXPROCS || "2";
}

const GO_BASE_ENV = {
  ...process.env,
  GODEBUG: "madvdontneed=1,netdns=go,cgocheck=0",
  GOMAXPROCS: String(dynamicProcs),
  GOGC: String(dynamicGOGC)
};

if (!fs.existsSync(FILE_PATH)) fs.mkdirSync(FILE_PATH, { recursive: true });

const uuidFilePath = path.join(FILE_PATH, "uuid.txt");
const tuicPwdFilePath = path.join(FILE_PATH, "tuic_password.txt");
const naiveUuidFilePath = path.join(FILE_PATH, "naive_uuid.txt");
const seed = process.env.MACHINE_SEED || os.hostname() || "fixed-seed";

const genPwd = (s) => crypto.createHash("sha256").update(s + "-tuic").digest("hex").slice(0, 32);
const genUUID = (s) => {
  const h = crypto.createHash("md5").update(s + "-uuid").digest("hex");
  return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-${(parseInt(h.slice(16,18), 16) & 0x3f | 0x80).toString(16)}${h.slice(18,20)}-${h.slice(20,32)}`;
};

let TUIC_PASSWORD = process.env.TUIC_PASSWORD;
if (!TUIC_PASSWORD) {
  if (fs.existsSync(tuicPwdFilePath)) {
    TUIC_PASSWORD = fs.readFileSync(tuicPwdFilePath, "utf-8").trim();
  } else {
    TUIC_PASSWORD = genPwd(seed);
    try {
      fs.writeFileSync(tuicPwdFilePath, TUIC_PASSWORD, "utf-8");
    } catch (e) {}
  }
}

let UUID = process.env.UUID;
if (!UUID) {
  if (fs.existsSync(uuidFilePath)) {
    UUID = fs.readFileSync(uuidFilePath, "utf-8").trim();
  } else {
    UUID = genUUID(seed);
    try {
      fs.writeFileSync(uuidFilePath, UUID, "utf-8");
    } catch (e) {}
  }
}
UUID = UUID.toLowerCase();

const XHTTP_PATH = `/${UUID}-xhttp`;          // Argo 回源路径（保持不变，旧 Argo 链接继续可用）
const XHTTP_H2_PATH = `/${UUID}-xh2`;         // xHTTP-H2 直连路径（同参考 sh 的 uuid-xh2）
const XHTTP_H3_PATH = `/${UUID}-xh3`;         // xHTTP-H3 直连路径（同参考 sh 的 uuid-xh3）

// Naive 凭据：同参考 sh，用户名=密码=16 位十六进制并持久化；也可用 NAIVE_USERNAME/NAIVE_PASSWORD 覆盖
function getNaiveCredential() {
  const user = String(NAIVE_USERNAME || "").trim();
  const pass = String(NAIVE_PASSWORD || "").trim();
  if (user || pass) {
    return { username: user || pass, password: pass || user };
  }
  let naiveUuid = "";
  if (fs.existsSync(naiveUuidFilePath)) {
    naiveUuid = fs.readFileSync(naiveUuidFilePath, "utf-8").trim();
  }
  if (!naiveUuid) {
    naiveUuid = crypto.createHash("sha256").update(seed + "-naive").digest("hex").slice(0, 16);
    try { fs.writeFileSync(naiveUuidFilePath, naiveUuid, "utf-8"); } catch (e) {}
  }
  return { username: naiveUuid, password: naiveUuid };
}

function parsePort(value, label) {
  const raw = String(value === undefined || value === null ? "" : value).trim();
  if (raw === "" || raw === "0") return null;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    log(`[警告] ${label}="${raw}" 不是有效端口（1-65535），已跳过该协议。`);
    return null;
  }
  return port;
}

function parseBool(value) {
  return ["true", "1", "yes", "on"].includes(String(value || "").trim().toLowerCase());
}

function normalizeDomain(value) {
  let domain = String(value || "").trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, "").split("/")[0].split(":")[0].replace(/\.$/, "");
  if (!domain) return "";
  if (domain.startsWith("*.")) return "";
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) return "";
  return domain;
}

function cleanSecret(value) {
  return String(value || "").trim().replace(/^["']|["']$/g, "").trim();
}

function formatHostForLink(host) {
  const h = String(host || "").trim();
  return h.includes(":") && !h.startsWith("[") ? `[${h}]` : h;
}

// ==================== 公网 IP 查询 ====================
// 旧逻辑的问题：翼龙面板注入的 SERVER_IP 经常是分配地址 0.0.0.0（或内网 IP），
// 旧代码不校验就直接把它写进节点链接，于是节点地址变成 0.0.0.0；
// 且只查两个 IP 回显服务，面板网络拦截其中域名时就查不到。
// 新逻辑：手动 PUBLIC_IP > 面板 SERVER_IP（仅当它是公网 IP 时）> 多个回显服务并行查询
//（结果必须通过公网 IP 校验）> 本机网卡公网 IP > 已配置的直连域名 > 127.0.0.1 占位并警告。
function isPublicIP(ip) {
  const value = String(ip || "").trim();
  const version = net.isIP(value);
  if (version === 4) {
    const p = value.split(".").map(Number);
    if (p[0] === 0 || p[0] === 10 || p[0] === 127) return false;
    if (p[0] === 169 && p[1] === 254) return false;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return false;
    if (p[0] === 192 && p[1] === 168) return false;
    if (p[0] === 192 && p[1] === 0) return false;
    if (p[0] === 198 && (p[1] === 18 || p[1] === 19)) return false;
    if (p[0] >= 224) return false;
    return true;
  }
  if (version === 6) {
    const lower = value.toLowerCase();
    if (lower === "::" || lower === "::1") return false;
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) return false;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return false;
    if (lower.startsWith("2001:db8")) return false;
    return true;
  }
  return false;
}

function parseIpEchoResponse(body) {
  const text = String(body || "").trim();
  const traceMatch = text.match(/^ip=([^\s]+)$/m);
  const candidate = (traceMatch ? traceMatch[1] : text.split(/\s+/)[0] || "").trim();
  return isPublicIP(candidate) ? candidate : null;
}

let publicIpResolvePromise = null;
function resolvePublicIP() {
  if (publicIpResolvePromise) return publicIpResolvePromise;
  publicIpResolvePromise = (async () => {
    // 1. 手动填写的 PUBLIC_IP：接受公网 IP 或域名，拒绝 0.0.0.0/内网 IP 这类明显错误值
    const manual = String(PUBLIC_IP || "").trim();
    if (manual) {
      if (isPublicIP(manual)) return { host: manual, source: "PUBLIC_IP 手动设置" };
      const manualDomain = normalizeDomain(manual);
      if (manualDomain) return { host: manualDomain, source: "PUBLIC_IP 手动设置（域名）" };
      log(`[警告] PUBLIC_IP="${manual}" 不是有效的公网 IP/域名，已忽略并改为自动查询。`);
    }

    // 2. 面板注入的 SERVER_IP：只有确实是公网 IP 时才采用，0.0.0.0/内网 IP 直接忽略
    const serverIp = String(process.env.SERVER_IP || "").trim();
    if (serverIp && isPublicIP(serverIp)) {
      return { host: serverIp, source: "面板 SERVER_IP" };
    }

    // 3. 多个 IP 回显服务并行查询，第一个返回合法公网 IP 的胜出
    const echoUrls = [
      "https://api.ipify.org",
      "https://ipv4.icanhazip.com",
      "https://checkip.amazonaws.com",
      "https://ipinfo.io/ip",
      "https://ifconfig.me/ip",
      "https://www.cloudflare.com/cdn-cgi/trace"
    ];
    const fetchOne = (url) => new Promise((resolve, reject) => {
      const req = https.get(url, { timeout: 4000, headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
        let data = "";
        res.on("data", (c) => data += c);
        res.on("end", () => {
          const ip = res.statusCode === 200 ? parseIpEchoResponse(data) : null;
          ip ? resolve(ip) : reject(new Error(`Invalid response from ${url}`));
        });
      });
      req.on("error", reject);
      req.on("timeout", () => { req.destroy(); reject(new Error(`Timeout ${url}`)); });
    });
    try {
      const ip = await Promise.any(echoUrls.map(fetchOne));
      return { host: ip, source: "自动查询" };
    } catch (e) {}

    // 4. 本机网卡上的公网 IP（无 NAT 的面板可能直接把公网 IP 分配到容器网卡）
    try {
      for (const addrs of Object.values(os.networkInterfaces())) {
        for (const addr of addrs || []) {
          if (!addr.internal && isPublicIP(addr.address)) {
            return { host: addr.address, source: "本机网卡" };
          }
        }
      }
    } catch (e) {}

    return null;
  })();
  return publicIpResolvePromise;
}

// 直连节点主机地址：查不到公网 IP 时回退到已配置的直连域名（其 A 记录本就指向本机），
// 再不行才用 127.0.0.1 占位并明确警告，绝不生成 0.0.0.0 地址。
async function getDirectHost() {
  const resolved = await resolvePublicIP();
  if (resolved) {
    log(`[网络] 直连节点地址: ${resolved.host}（来源: ${resolved.source}）`);
    return resolved.host;
  }
  const fallbackDomain = normalizeDomain(XHTTP_DOMAIN) || normalizeDomain(NAIVE_DOMAIN);
  if (fallbackDomain) {
    log(`[警告] 公网 IP 自动查询失败，节点地址回退使用直连域名 ${fallbackDomain}。`);
    return fallbackDomain;
  }
  log("[警告] 公网 IP 自动查询失败且未配置直连域名，节点地址暂用 127.0.0.1 占位，请在置顶变量 PUBLIC_IP 手动填写服务器公网 IP 后重启。");
  return "127.0.0.1";
}

function generateCertificates(keyPath, certPath) {
  if (fs.existsSync(keyPath) && fs.existsSync(certPath)) return;
  try {
    execSync(`openssl ecparam -genkey -name prime256v1 -out "${keyPath}" 2>/dev/null && openssl req -new -x509 -days 3650 -key "${keyPath}" -out "${certPath}" -subj "/CN=bing.com" 2>/dev/null`);
    fs.chmodSync(keyPath, 0o600);
  } catch (e) {}
}

const singboxPath = path.join(FILE_PATH, "singbox");
const webPath = path.join(FILE_PATH, "web");
const botPath = path.join(FILE_PATH, "bot");

const singboxConfigPath = path.join(FILE_PATH, "singbox_config.json");
const xrayConfigPath = path.join(FILE_PATH, "xray_config.json");
const certPath = path.join(FILE_PATH, "cert.pem");
const keyPath = path.join(FILE_PATH, "private.key");
const certsDir = path.join(FILE_PATH, "certs");
const acmeAccountKeyPath = path.join(FILE_PATH, "acme_account.key");
const singboxVersionFilePath = path.join(FILE_PATH, "singbox.version");

const isArm = ["arm", "arm64", "aarch64"].includes(os.arch());
const XRAY_VER = "25.1.30";
// Naive 的 quic_congestion_control 需要 sing-box 1.13+（同参考 sh），故由 1.11.4 升级并固定版本；
// 下方 DNS 配置已同步迁移到 1.12+ 新格式（1.14 已移除旧格式）。
const SINGBOX_VER = "1.14.4";

const singboxUrl = `https://github.com/SagerNet/sing-box/releases/download/v${SINGBOX_VER}/sing-box-${SINGBOX_VER}-linux-${isArm ? "arm64" : "amd64"}.tar.gz`;
const xrayZipUrl = `https://github.com/XTLS/Xray-core/releases/download/v${XRAY_VER}/Xray-linux-${isArm ? "arm64-v8a" : "64"}.zip`;
const cloudflaredUrl = `https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${isArm ? "arm64" : "amd64"}`;

let singboxProc = null;
let webProc = null;
let botProc = null;
let isExiting = false;

function downloadFile(urlStr, targetPath) {
  return new Promise((resolve, reject) => {
    const client = urlStr.startsWith("https") ? https : http;
    const req = client.get(urlStr, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
      if ([301, 302, 307, 308].includes(res.statusCode)) {
        req.destroy();
        return downloadFile(res.headers.location, targetPath).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        req.destroy();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      const file = fs.createWriteStream(targetPath);
      res.pipe(file);
      file.on("finish", () => { file.close(() => { req.destroy(); resolve(); }); });
    });
    req.on("error", (err) => { req.destroy(); try { fs.unlinkSync(targetPath); } catch (e) {} reject(err); });
  });
}

// ==================== 域名证书：Cloudflare DNS-01 + Let's Encrypt ====================
// 参考 sh 使用 acme.sh --issue --dns dns_cf；翼龙面板无 root/cron/systemd，
// 这里用 Node 内置 https/crypto 实现同一条 DNS-01 流程（不依赖 curl/acme.sh），
// 证书缓存到 FILE_PATH/certs/<域名>/，xHTTP 与 Naive 填同一域名时自动共用同一张证书。

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function httpsRequestText(urlStr, options = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const req = https.request({
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname + url.search,
      method: options.method || "GET",
      headers: Object.assign({ "User-Agent": "easyshare-node-panel" }, options.headers || {}),
      timeout: options.timeout || 30000
    }, (res) => {
      let data = "";
      res.setEncoding("utf-8");
      res.on("data", (c) => data += c);
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error(`请求超时: ${url.hostname}`)); });
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function cloudflareApi(apiToken, method, apiPath, body) {
  const res = await httpsRequestText(`https://api.cloudflare.com/client/v4${apiPath}`, {
    method,
    timeout: 15000,
    headers: {
      "Authorization": `Bearer ${apiToken}`,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = JSON.parse(res.body); } catch (e) {}
  if (!json || json.success !== true) {
    const detail = json && Array.isArray(json.errors) && json.errors.length
      ? json.errors.map((e) => `${e.code || ""} ${e.message || ""}`.trim()).join("; ")
      : `HTTP ${res.status}`;
    const err = new Error(`Cloudflare API 失败: ${detail}`);
    err.cfErrors = json && json.errors ? json.errors : [];
    throw err;
  }
  return json.result;
}

async function findCloudflareZoneId(apiToken, domain) {
  const labels = domain.split(".");
  for (let i = 0; i <= labels.length - 2; i++) {
    const candidate = labels.slice(i).join(".");
    const zones = await cloudflareApi(apiToken, "GET", `/zones?name=${encodeURIComponent(candidate)}&status=active&per_page=1`);
    if (Array.isArray(zones) && zones.length > 0 && zones[0].id) return zones[0].id;
  }
  throw new Error(`Cloudflare 账号下未找到域名 ${domain} 所在的 Zone，请检查域名与 API Token 权限`);
}

async function waitTxtPropagation(recordName, expectedValue) {
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    try {
      const res = await httpsRequestText(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(recordName)}&type=TXT`,
        { headers: { "Accept": "application/dns-json" }, timeout: 10000 }
      );
      const json = JSON.parse(res.body);
      const answers = Array.isArray(json.Answer) ? json.Answer : [];
      const found = answers.some((a) => String(a.data || "").replace(/"/g, "").trim() === expectedValue);
      if (found) return true;
    } catch (e) {}
    try {
      const resolver = new dns.promises.Resolver();
      resolver.setServers(["1.1.1.1", "8.8.8.8"]);
      const records = await resolver.resolveTxt(recordName);
      if (records.some((parts) => parts.join("") === expectedValue)) return true;
    } catch (e) {}
    await sleep(5000);
  }
  log(`[证书] TXT 记录 ${recordName} 在 180 秒内未确认传播，仍尝试提交验证...`);
  return false;
}

function loadOrCreateAcmeAccountKey() {
  if (fs.existsSync(acmeAccountKeyPath)) {
    const existing = fs.readFileSync(acmeAccountKeyPath, "utf-8");
    return crypto.createPrivateKey(existing);
  }
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  fs.writeFileSync(acmeAccountKeyPath, pem, { encoding: "utf-8", mode: 0o600 });
  try { fs.chmodSync(acmeAccountKeyPath, 0o600); } catch (e) {}
  return privateKey;
}

async function issueDomainCertViaDns01(domain, apiToken, destCertPath, destKeyPath) {
  // 先校验 Cloudflare Token 与 Zone，失败时不创建无意义的 ACME 订单
  const zoneId = await findCloudflareZoneId(apiToken, domain);
  const accountKey = loadOrCreateAcmeAccountKey();
  const accountJwk = crypto.createPublicKey(accountKey).export({ format: "jwk" });
  const thumbprint = b64url(crypto.createHash("sha256")
    .update(JSON.stringify({ crv: accountJwk.crv, kty: accountJwk.kty, x: accountJwk.x, y: accountJwk.y }))
    .digest());

  const directoryRes = await httpsRequestText("https://acme-v02.api.letsencrypt.org/directory");
  if (directoryRes.status !== 200) throw new Error(`获取 Let's Encrypt 目录失败: HTTP ${directoryRes.status}`);
  const directory = JSON.parse(directoryRes.body);

  let nonce = null;
  const refreshNonce = async () => {
    const res = await httpsRequestText(directory.newNonce, { method: "HEAD" });
    nonce = res.headers["replay-nonce"];
    if (!nonce) throw new Error("Let's Encrypt 未返回 Replay-Nonce");
  };
  await refreshNonce();

  let accountUrl = null;
  const acmePost = async (url, payload, useJwk) => {
    for (let attempt = 0; attempt < 3; attempt++) {
      const protectedHeader = { alg: "ES256", nonce, url };
      if (useJwk) protectedHeader.jwk = accountJwk;
      else protectedHeader.kid = accountUrl;
      const protectedB64 = b64url(Buffer.from(JSON.stringify(protectedHeader), "utf-8"));
      const payloadB64 = payload === "" ? "" : b64url(Buffer.from(JSON.stringify(payload), "utf-8"));
      const signingInput = `${protectedB64}.${payloadB64}`;
      const signature = crypto.sign("sha256", Buffer.from(signingInput, "ascii"), {
        key: accountKey,
        dsaEncoding: "ieee-p1363"
      });
      const res = await httpsRequestText(url, {
        method: "POST",
        headers: { "Content-Type": "application/jose+json" },
        body: JSON.stringify({ protected: protectedB64, payload: payloadB64, signature: b64url(signature) })
      });
      if (res.headers["replay-nonce"]) nonce = res.headers["replay-nonce"];
      let json = null;
      try { json = JSON.parse(res.body); } catch (e) {}
      if (res.status >= 200 && res.status < 300) return { res, json };
      const problemType = json && json.type ? String(json.type) : "";
      if (problemType.includes("badNonce") && attempt < 2) {
        await refreshNonce();
        continue;
      }
      const detail = json && json.detail ? json.detail : res.body.slice(0, 200);
      throw new Error(`ACME 请求失败 (${res.status} ${problemType}): ${detail}`);
    }
    throw new Error("ACME 请求失败: nonce 重试次数已用完");
  };

  const account = await acmePost(directory.newAccount, {
    termsOfServiceAgreed: true,
    contact: [`mailto:admin@${domain}`]
  }, true);
  accountUrl = account.res.headers.location;
  if (!accountUrl) throw new Error("Let's Encrypt 未返回账号地址");

  const order = await acmePost(directory.newOrder, {
    identifiers: [{ type: "dns", value: domain }]
  }, false);
  const orderUrl = order.res.headers.location;
  let orderObj = order.json;
  if (!orderUrl || !orderObj || !Array.isArray(orderObj.authorizations) || orderObj.authorizations.length === 0) {
    throw new Error("Let's Encrypt 订单创建异常");
  }

  const authzUrl = orderObj.authorizations[0];
  const authz = (await acmePost(authzUrl, "", false)).json;
  const challenge = (authz.challenges || []).find((c) => c.type === "dns-01");
  if (!challenge) throw new Error("Let's Encrypt 未提供 dns-01 验证方式");

  const txtValue = b64url(crypto.createHash("sha256")
    .update(`${challenge.token}.${thumbprint}`, "ascii").digest());
  const recordName = `_acme-challenge.${domain}`;

  let txtRecordId = null;
  const destDir = path.dirname(destCertPath);
  const tmpDir = path.join(destDir, `.acme-tmp-${process.pid}-${Date.now()}`);

  try {
    try {
      const created = await cloudflareApi(apiToken, "POST", `/zones/${zoneId}/dns_records`, {
        type: "TXT",
        name: recordName,
        content: txtValue,
        ttl: 60
      });
      txtRecordId = created && created.id ? created.id : null;
    } catch (e) {
      // 同名同值 TXT 已存在（例如上次异常退出残留）时复用现有记录
      const existing = await cloudflareApi(apiToken, "GET",
        `/zones/${zoneId}/dns_records?type=TXT&name=${encodeURIComponent(recordName)}&per_page=100`);
      const match = (Array.isArray(existing) ? existing : []).find((r) => String(r.content || "").replace(/"/g, "") === txtValue);
      if (!match) throw e;
      txtRecordId = match.id;
    }
    log(`[证书] 已在 Cloudflare 添加 TXT 记录 ${recordName}，等待传播...`);
    await waitTxtPropagation(recordName, txtValue);

    await acmePost(challenge.url, {}, false);

    let authzStatus = authz.status;
    const authzDeadline = Date.now() + 180000;
    while (authzStatus === "pending" || authzStatus === "processing") {
      if (Date.now() > authzDeadline) throw new Error("域名验证超时");
      await sleep(3000);
      authzStatus = (await acmePost(authzUrl, "", false)).json.status;
    }
    if (authzStatus !== "valid") throw new Error(`域名验证未通过，状态: ${authzStatus}`);

    const orderDeadline = Date.now() + 120000;
    while (orderObj.status === "pending" || orderObj.status === "processing") {
      if (Date.now() > orderDeadline) throw new Error("等待订单就绪超时");
      await sleep(3000);
      orderObj = (await acmePost(orderUrl, "", false)).json;
    }
    if (orderObj.status !== "ready" && orderObj.status !== "valid") {
      throw new Error(`订单状态异常: ${orderObj.status}`);
    }

    fs.mkdirSync(tmpDir, { recursive: true });
    const tmpKeyPath = path.join(tmpDir, "private.key");
    const tmpCsrPath = path.join(tmpDir, "request.csr");
    execFileSync("openssl", ["ecparam", "-genkey", "-name", "prime256v1", "-out", tmpKeyPath], { stdio: "ignore" });
    try {
      execFileSync("openssl", ["req", "-new", "-key", tmpKeyPath, "-out", tmpCsrPath,
        "-subj", `/CN=${domain}`, "-addext", `subjectAltName=DNS:${domain}`], { stdio: "ignore" });
    } catch (e) {
      const cnfPath = path.join(tmpDir, "csr.cnf");
      fs.writeFileSync(cnfPath, [
        "[req]",
        "distinguished_name = dn",
        "req_extensions = ext",
        "prompt = no",
        "[dn]",
        `CN = ${domain}`,
        "[ext]",
        `subjectAltName = DNS:${domain}`,
        ""
      ].join("\n"), "utf-8");
      execFileSync("openssl", ["req", "-new", "-key", tmpKeyPath, "-out", tmpCsrPath, "-config", cnfPath], { stdio: "ignore" });
    }
    const csrDer = execFileSync("openssl", ["req", "-in", tmpCsrPath, "-outform", "DER"]);

    orderObj = (await acmePost(orderObj.finalize, { csr: b64url(csrDer) }, false)).json;
    const finalizeDeadline = Date.now() + 120000;
    while (orderObj.status === "processing" || orderObj.status === "pending") {
      if (Date.now() > finalizeDeadline) throw new Error("证书签发超时");
      await sleep(3000);
      orderObj = (await acmePost(orderUrl, "", false)).json;
    }
    if (orderObj.status !== "valid" || !orderObj.certificate) {
      throw new Error(`证书签发未完成，订单状态: ${orderObj.status}`);
    }

    const certRes = await acmePost(orderObj.certificate, "", false);
    const fullchain = certRes.res.body;
    if (!fullchain.includes("BEGIN CERTIFICATE")) throw new Error("下载到的证书内容异常");

    const tmpCertPath = path.join(tmpDir, "fullchain.cer");
    fs.writeFileSync(tmpCertPath, fullchain, "utf-8");
    fs.mkdirSync(destDir, { recursive: true });
    fs.renameSync(tmpKeyPath, destKeyPath);
    try { fs.chmodSync(destKeyPath, 0o600); } catch (e) {}
    fs.renameSync(tmpCertPath, destCertPath);
  } finally {
    if (txtRecordId) {
      try { await cloudflareApi(apiToken, "DELETE", `/zones/${zoneId}/dns_records/${txtRecordId}`); } catch (e) {}
    }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) {}
  }
}

function inspectDomainCert(domain, certFile, keyFile) {
  try {
    if (!fs.existsSync(certFile) || !fs.existsSync(keyFile)) return null;
    const cert = new crypto.X509Certificate(fs.readFileSync(certFile));
    const san = String(cert.subjectAltName || "");
    const sanDomains = san.split(",").map((s) => s.trim().replace(/^DNS:/i, "").toLowerCase());
    if (!sanDomains.includes(domain)) return null;
    const privateKey = crypto.createPrivateKey(fs.readFileSync(keyFile, "utf-8"));
    if (!cert.checkPrivateKey(privateKey)) return null;
    return { validFrom: new Date(cert.validFrom), validTo: new Date(cert.validTo) };
  } catch (e) {
    return null;
  }
}

// 已启用域名证书登记表：domain -> { apiToken, certPath, keyPath, services:Set<"singbox"|"xray"> }
const domainCertRegistry = new Map();

async function ensureDomainCert(domain, apiToken, service) {
  const certDir = path.join(certsDir, domain);
  const domainCertPath = path.join(certDir, "fullchain.cer");
  const domainKeyPath = path.join(certDir, "private.key");

  let entry = domainCertRegistry.get(domain);
  if (!entry) {
    entry = { apiToken, certPath: domainCertPath, keyPath: domainKeyPath, services: new Set() };
    domainCertRegistry.set(domain, entry);
  }
  if (apiToken) entry.apiToken = apiToken;
  if (service) entry.services.add(service);

  const existing = inspectDomainCert(domain, domainCertPath, domainKeyPath);
  const now = Date.now();
  if (existing && existing.validTo.getTime() - now > 30 * 24 * 3600 * 1000) {
    log(`[证书] 复用域名 ${domain} 的现有证书（到期 ${existing.validTo.toISOString().slice(0, 10)}）。`);
    return { certPath: domainCertPath, keyPath: domainKeyPath, issued: false };
  }

  log(`[证书] 正在为域名 ${domain} 通过 Cloudflare DNS-01 申请/续期证书，首次可能需要 1-2 分钟...`);
  try {
    await issueDomainCertViaDns01(domain, entry.apiToken, domainCertPath, domainKeyPath);
  } catch (e) {
    if (existing && existing.validTo.getTime() > now) {
      log(`[证书] ${domain} 续期失败（${e.message}），继续使用现有证书（到期 ${existing.validTo.toISOString().slice(0, 10)}）。`);
      return { certPath: domainCertPath, keyPath: domainKeyPath, issued: false };
    }
    throw e;
  }

  const issued = inspectDomainCert(domain, domainCertPath, domainKeyPath);
  if (!issued) throw new Error(`域名 ${domain} 证书已下载但校验失败`);
  log(`[证书] 域名 ${domain} 证书申请成功（到期 ${issued.validTo.toISOString().slice(0, 10)}）。`);
  return { certPath: domainCertPath, keyPath: domainKeyPath, issued: true };
}

let certRenewalRunning = false;
function startCertRenewalTimer() {
  if (domainCertRegistry.size === 0) return;
  const timer = setInterval(async () => {
    if (isExiting || certRenewalRunning) return;
    certRenewalRunning = true;
    try {
      for (const [domain, entry] of domainCertRegistry.entries()) {
        try {
          const result = await ensureDomainCert(domain, entry.apiToken, null);
          if (result.issued) {
            // 证书文件已更新，重启使用它的进程以加载新证书（退出处理会自动拉起）
            if (entry.services.has("singbox") && singboxProc) {
              log("[证书] 重启 Sing-box 以加载新证书...");
              try { singboxProc.kill("SIGKILL"); } catch (e) {}
            }
            if (entry.services.has("xray") && webProc) {
              log("[证书] 重启 Xray 以加载新证书...");
              try { webProc.kill("SIGKILL"); } catch (e) {}
            }
          }
        } catch (e) {
          log(`[证书] ${domain} 自动续期检查失败: ${e.message}`);
        }
      }
    } finally {
      certRenewalRunning = false;
    }
  }, 24 * 3600 * 1000);
  if (timer.unref) timer.unref();
}

// 启动前先做一次配置检查，失败原因直接打到面板日志，避免进程静默退出只剩 exit code
function validateCoreConfig(binary, args, label) {
  return new Promise((resolve) => {
    execFile(binary, args, { timeout: 10000 }, (err, stdout, stderr) => {
      if (err) {
        const detail = String(stderr || stdout || err.message).trim().split("\n").filter(Boolean).slice(-5).join(" | ");
        log(`[警告] ${label} 配置检查未通过: ${detail}`);
      }
      resolve(!err);
    });
  });
}

// 转发核心进程 stderr 的前 20 行到面板日志，便于定位绑定失败/配置错误，之后丢弃避免刷屏
function forwardProcessStderr(proc, label) {
  if (!proc || !proc.stderr) return;
  let lines = 0;
  let buffer = "";
  proc.stderr.on("data", (chunk) => {
    buffer += chunk.toString();
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line && lines < 20) {
        log(`[${label}] ${line}`);
        lines++;
      }
    }
    if (buffer.length > 8192) buffer = "";
  });
}

async function startSingBox() {
  if (isExiting) return;
  try {
    // 版本标记：旧面板残留的 1.11.4 二进制不支持 Naive 的新字段与新 DNS 格式，
    // 标记缺失或版本不一致时自动重新下载固定版本，之后重启不再重复下载。
    let installedVersion = "";
    try { installedVersion = fs.readFileSync(singboxVersionFilePath, "utf-8").trim(); } catch (e) {}
    if (!fs.existsSync(singboxPath) || installedVersion !== SINGBOX_VER) {
      log(`正在下载 Sing-box v${SINGBOX_VER}...`);
      const tempTar = path.join(FILE_PATH, "singbox.tar.gz");
      await downloadFile(singboxUrl, tempTar);
      execSync(`tar -xzf "${tempTar}" -C "${FILE_PATH}" --wildcards "*/sing-box" --strip-components=1 || tar -xzf "${tempTar}" -C "${FILE_PATH}" sing-box`);
      const extractedPath = path.join(FILE_PATH, "sing-box");
      if (fs.existsSync(extractedPath) && extractedPath !== singboxPath) fs.renameSync(extractedPath, singboxPath);
      try { fs.unlinkSync(tempTar); } catch (e) {}
      try { fs.writeFileSync(singboxVersionFilePath, SINGBOX_VER, "utf-8"); } catch (e) {}
    }
    fs.chmodSync(singboxPath, 0o775);
    await validateCoreConfig(singboxPath, ["check", "-c", singboxConfigPath], "Sing-box");

    singboxProc = spawn(singboxPath, ["run", "-c", singboxConfigPath], {
      env: Object.assign({}, GO_BASE_ENV, { GOMEMLIMIT: singboxMemLimit }),
      stdio: ["ignore", "ignore", "pipe"],
      detached: true
    });
    forwardProcessStderr(singboxProc, "Sing-box");

    singboxProc.on("exit", (code) => {
      if (isExiting) return;
      log(`[警告] Sing-box 意外退出 (code: ${code})，3秒后自动拉起...`);
      setTimeout(() => { startSingBox().catch(e => log(`[保活错误] ${e.message}`)); }, 3000);
    });

  } catch (err) {
    log(`[错误] Sing-box 启动失败: ${err.message}，5秒后重试...`);
    if (!isExiting) setTimeout(startSingBox, 5000);
  }
}

async function startXray() {
  if (isExiting) return;
  try {
    if (!fs.existsSync(webPath)) {
      log("正在下载 Xray-core...");
      const tempZip = path.join(FILE_PATH, "xray.zip");
      await downloadFile(xrayZipUrl, tempZip);
      const extractScriptPath = path.join(FILE_PATH, "extract.py");
      const pyCode = `
import zipfile, sys
try:
    with zipfile.ZipFile(sys.argv[1], 'r') as z:
        z.extract('xray', sys.argv[2])
    print("SUCCESS")
except Exception as e:
    print(f"ERROR: {e}", file=sys.stderr)
    sys.exit(1)
`;
      fs.writeFileSync(extractScriptPath, pyCode, "utf-8");

      let extracted = false;
      for (const py of ["python3", "python"]) {
        try {
          execSync(`${py} "${extractScriptPath}" "${tempZip}" "${FILE_PATH}"`, { stdio: "ignore" });
          extracted = true;
          break;
        } catch (e) {}
      }
      try { fs.unlinkSync(extractScriptPath); } catch (e) {}

      if (!extracted) {
        throw new Error("当前环境既没有 unzip 命令，也没有可用的 python3/python 环境，无法解压 Xray！");
      }

      const extractedPath = path.join(FILE_PATH, "xray");
      if (fs.existsSync(extractedPath)) {
        if (fs.existsSync(webPath)) fs.unlinkSync(webPath);
        fs.renameSync(extractedPath, webPath);
      } else {
        throw new Error("Xray 解压执行完毕，但未在目录中找到目标二进制文件。");
      }

      try { fs.unlinkSync(tempZip); } catch (e) {}
    }
    fs.chmodSync(webPath, 0o775);
    await validateCoreConfig(webPath, ["run", "-test", "-c", xrayConfigPath], "Xray");

    webProc = spawn(webPath, ["run", "-c", xrayConfigPath], {
      env: Object.assign({}, GO_BASE_ENV, { GOMEMLIMIT: xrayMemLimit }),
      stdio: ["ignore", "ignore", "pipe"],
      detached: true
    });
    forwardProcessStderr(webProc, "Xray");

    webProc.on("exit", (code) => {
      if (isExiting) return;
      log(`[警告] Xray 意外退出 (code: ${code})，3秒后自动拉起...`);
      setTimeout(() => { startXray().catch(e => log(`[保活错误] ${e.message}`)); }, 3000);
    });

  } catch (err) {
    log(`[错误] Xray 启动失败: ${err.message}，5秒后重试...`);
    if (!isExiting) setTimeout(startXray, 5000);
  }
}

async function startCloudflared(argoArgs) {
  if (isExiting) return;
  try {
    if (!fs.existsSync(botPath)) {
      log("正在下载 Cloudflared...");
      await downloadFile(cloudflaredUrl, botPath);
    }
    fs.chmodSync(botPath, 0o775);

    log("[Argo] 检测到完整变量 (PORT+DOMAIN+AUTH)，启动固定隧道...");

    botProc = spawn(botPath, [...argoArgs], {
      env: Object.assign({}, GO_BASE_ENV, { GOMEMLIMIT: cloudflaredMemLimit }),
      stdio: ["ignore", "pipe", "pipe"], detached: true
    });

    const activeConnectionsMap = new Map();
    let rl = readline.createInterface({ input: botProc.stderr });

    const detachStream = () => {
      try {
        if (rl) {
          rl.removeListener("line", onLineHandler);
          rl.close();
          rl = null;
        }
        if (botProc && botProc.stderr) {
          botProc.stderr.removeAllListeners("data");
          botProc.stderr.resume();
        }
        activeConnectionsMap.clear();
      } catch (e) {}
    };

    const onLineHandler = (chunk) => {
      const cleanLine = chunk.replace(/\u001b\[[0-9;]*m/g, "");

      const connMatch = cleanLine.match(/connIndex=(\d+)/i) || cleanLine.match(/"connIndex":(\d+)/i);
      const locMatch = cleanLine.match(/(?:location|region)["=:\s]+([a-zA-Z0-9]{3,4})/i) ||
                       cleanLine.match(/Registered tunnel connection.*?\b([A-Z0-9]{3,4})\b/i);

      if (locMatch) {
        const rawCode = locMatch[1].toUpperCase();
        const iataCode = rawCode.replace(/[0-9]/g, "");
        const country = iataMap[iataCode] || iataCode;
        const connId = connMatch ? connMatch[1] : String(activeConnectionsMap.size);

        if (!activeConnectionsMap.has(connId)) {
          activeConnectionsMap.set(connId, rawCode);
          log(`[Cloudflare CDN] 已连接边缘节点：${rawCode}（${country}） | 协议：${ARGO_PROTOCOL.toLowerCase()}`);
        }
      }
    };

    rl.on("line", onLineHandler);
    setTimeout(detachStream, 60000);

    botProc.on("exit", (code, signal) => {
      if (isExiting) return;
      log(`[警告] cloudflared 进程意外退出 (code: ${code}, signal: ${signal})，3秒后自动重连...`);
      setTimeout(() => startCloudflared(argoArgs), 3000);
    });

  } catch (err) {
    log(`[错误] cloudflared 启动失败: ${err.message}，5秒后重试...`);
    if (!isExiting) setTimeout(() => startCloudflared(argoArgs), 5000);
  }
}

async function main() {

  const domainTrim = ARGO_DOMAIN.trim();
  const authTrim = ARGO_AUTH.trim();

  const tuicPort = TUIC_EXPLICITLY_ENABLED ? parsePort(DIRECT_PORT, "TUIC_PORT") : null;
  let xhttpH2Port = parsePort(XHTTP_H2_PORT, "XHTTP_H2_PORT");
  let xhttpH3Port = parsePort(XHTTP_H3_PORT, "XHTTP_H3_PORT");
  let naiveH2Port = parsePort(NAIVE_H2_PORT, "NAIVE_H2_PORT");
  let naiveH3Port = parsePort(NAIVE_H3_PORT, "NAIVE_H3_PORT");
  const argoPort = parsePort(ARGO_PORT, "ARGO_PORT");

  const enableTuic = Boolean(tuicPort);
  const enableArgoFixed = Boolean(
    argoPort &&
    domainTrim.length > 0 &&
    authTrim.length > 30
  );
  let enableXhttpDirect = Boolean(xhttpH2Port || xhttpH3Port);
  let enableNaive = Boolean(naiveH2Port || naiveH3Port);

  if (!enableTuic && !enableArgoFixed && !enableXhttpDirect && !enableNaive) {
    log("[退出] 缺失变量 TUIC_PORT / XHTTP_H2_PORT / XHTTP_H3_PORT / NAIVE_H2_PORT / NAIVE_H3_PORT + Argo 固定隧道 (PORT/DOMAIN/AUTH)。放弃所有部署。");
    process.exit(0);
  }

  // 端口冲突检查：TCP 与 UDP 可同号，同协议同号冲突时跳过后者（优先级 TUIC > Argo > xHTTP > Naive）
  const usedListeners = new Map();
  const claimListener = (port, protocol, label) => {
    if (!port) return null;
    const key = `${protocol}/${port}`;
    if (usedListeners.has(key)) {
      log(`[警告] ${label} 的 ${protocol.toUpperCase()} 端口 ${port} 与 ${usedListeners.get(key)} 冲突，已跳过 ${label}。`);
      return null;
    }
    usedListeners.set(key, label);
    return port;
  };

  if (enableTuic) claimListener(tuicPort, "udp", "TUIC");
  if (enableArgoFixed) claimListener(argoPort, "tcp", "Argo 回源");
  xhttpH2Port = claimListener(xhttpH2Port, "tcp", "xHTTP-H2 直连");
  xhttpH3Port = claimListener(xhttpH3Port, "udp", "xHTTP-H3 直连");
  naiveH2Port = claimListener(naiveH2Port, "tcp", "Naive-H2 直连");
  naiveH3Port = claimListener(naiveH3Port, "udp", "Naive-H3 直连");
  enableXhttpDirect = Boolean(xhttpH2Port || xhttpH3Port);
  enableNaive = Boolean(naiveH2Port || naiveH3Port);

  // 启动摘要：直接在日志里看清每个协议最终是否启用、监听哪个端口，便于排查"只生成 H2"类问题
  const fmtListener = (port, protocol) => port ? `${port}/${protocol}` : "off";
  log(`[变量] TUIC=${fmtListener(enableTuic ? tuicPort : null, "udp")} xHTTP-H2=${fmtListener(xhttpH2Port, "tcp")} xHTTP-H3=${fmtListener(xhttpH3Port, "udp")} Naive-H2=${fmtListener(naiveH2Port, "tcp")} Naive-H3=${fmtListener(naiveH3Port, "udp")} Argo=${enableArgoFixed ? `${argoPort}/tcp(回源)` : "off"}`);

  try { execSync("pkill -9 -f sing-box || pkill -9 -f xray || pkill -9 -f cloudflared", { stdio: "ignore" }); } catch (e) {}

  for (const key of usedListeners.keys()) {
    const [protocol, port] = key.split("/");
    try { execSync(`fuser -k -9 ${port}/${protocol}`, { stdio: "ignore" }); } catch (e) {}
  }

  // ---- xHTTP 直连证书决策：域名证书+API 优先，其次需显式确认的自签证书 ----
  let xhttpCert = null;
  if (enableXhttpDirect) {
    const xhttpDomain = normalizeDomain(XHTTP_DOMAIN);
    const xhttpApi = cleanSecret(XHTTP_API);
    const selfSignedConfirmed = parseBool(XHTTP_SELF_SIGNED);

    if ((XHTTP_DOMAIN.trim() || XHTTP_API.trim()) && !(xhttpDomain && xhttpApi)) {
      log("[警告] XHTTP_DOMAIN / XHTTP_API 未同时填写有效值，无法使用域名证书模式。");
    }

    if (xhttpDomain && xhttpApi) {
      try {
        const result = await ensureDomainCert(xhttpDomain, xhttpApi, "xray");
        xhttpCert = {
          certPath: result.certPath,
          keyPath: result.keyPath,
          sni: xhttpDomain,
          host: xhttpDomain,
          insecure: "0"
        };
      } catch (e) {
        log(`[错误] xHTTP 域名证书申请失败: ${e.message}`);
        if (!selfSignedConfirmed) {
          log("[初始化] XHTTP_SELF_SIGNED 未确认，不回退自签证书，已放弃部署 xHTTP 直连。");
          enableXhttpDirect = false;
        } else {
          log("[警告] XHTTP_SELF_SIGNED=true 已确认，回退使用自签证书部署 xHTTP 直连。");
        }
      }
    }

    if (enableXhttpDirect && !xhttpCert) {
      if (selfSignedConfirmed) {
        generateCertificates(keyPath, certPath);
        if (fs.existsSync(keyPath) && fs.existsSync(certPath)) {
          xhttpCert = {
            certPath,
            keyPath,
            sni: "bing.com",
            host: null,
            insecure: "1"
          };
          log("[初始化] xHTTP 直连使用自签证书（XHTTP_SELF_SIGNED=true，allowInsecure=1）。");
        } else {
          log("[错误] xHTTP 自签证书生成失败（请确认环境有 openssl），已放弃部署 xHTTP 直连。");
          enableXhttpDirect = false;
        }
      } else {
        log("[初始化] xHTTP 未配置域名证书且 XHTTP_SELF_SIGNED 未确认（需填 true），已放弃部署 xHTTP 直连。");
        enableXhttpDirect = false;
      }
    }
  }

  // ---- Naive 证书决策：只有域名证书+API 模式，失败只跳过 Naive ----
  let naiveCert = null;
  let naiveDomain = "";
  if (enableNaive) {
    naiveDomain = normalizeDomain(NAIVE_DOMAIN);
    const naiveApi = cleanSecret(NAIVE_API);
    if (!naiveDomain || !naiveApi) {
      log("[初始化] NaiveProxy 缺少有效的 NAIVE_DOMAIN / NAIVE_API（无自签模式），已放弃部署 Naive。");
      enableNaive = false;
    } else {
      try {
        const result = await ensureDomainCert(naiveDomain, naiveApi, "singbox");
        naiveCert = { certPath: result.certPath, keyPath: result.keyPath };
      } catch (e) {
        log(`[错误] Naive 域名证书申请失败，已放弃部署 Naive（不影响其他节点）: ${e.message}`);
        enableNaive = false;
      }
    }
  }

  if (!enableTuic && !enableArgoFixed && !enableXhttpDirect && !enableNaive) {
    log("[退出] 所有协议均未满足部署条件，放弃所有部署。");
    process.exit(0);
  }

  let globalLinks = [];

  // ---- Sing-box：TUIC 与 Naive 共用同一进程/配置（节省面板内存）----
  const singboxInbounds = [];

  if (enableTuic) {
    generateCertificates(keyPath, certPath);
    singboxInbounds.push({
      type: "tuic",
      tag: "tuic-in",
      listen: "::",
      listen_port: tuicPort,
      users: [{ uuid: UUID, password: TUIC_PASSWORD }],
      congestion_control: "bbr",
      tls: {
        enabled: true,
        alpn: ["h3"],
        certificate_path: certPath,
        key_path: keyPath
      }
    });
    log(`[初始化] 已加载 Sing-box TUIC 直连入站，监听 UDP 端口: ${tuicPort}`);
  } else {
    log("[初始化] 缺失变量 TUIC_PORT，已放弃部署 TUIC 直连。");
  }

  let naiveCredential = null;
  if (enableNaive && naiveCert) {
    naiveCredential = getNaiveCredential();
    if (naiveH2Port) {
      singboxInbounds.push({
        type: "naive",
        tag: "naive-h2-in",
        network: "tcp",
        listen: "::",
        listen_port: naiveH2Port,
        users: [{ username: naiveCredential.username, password: naiveCredential.password }],
        tls: {
          enabled: true,
          alpn: ["h2", "http/1.1"],
          certificate_path: naiveCert.certPath,
          key_path: naiveCert.keyPath
        }
      });
      log(`[初始化] 已加载 Sing-box Naive-H2 直连入站，监听 TCP 端口: ${naiveH2Port}（域名 ${naiveDomain}）`);
    }
    if (naiveH3Port) {
      singboxInbounds.push({
        type: "naive",
        tag: "naive-h3-in",
        network: "udp",
        listen: "::",
        listen_port: naiveH3Port,
        users: [{ username: naiveCredential.username, password: naiveCredential.password }],
        quic_congestion_control: "bbr",
        tls: {
          enabled: true,
          alpn: ["h3"],
          certificate_path: naiveCert.certPath,
          key_path: naiveCert.keyPath
        }
      });
      log(`[初始化] 已加载 Sing-box Naive-H3 直连入站，监听 UDP 端口: ${naiveH3Port}（域名 ${naiveDomain}）`);
    }
  }

  if (singboxInbounds.length > 0) {
    const singboxConfig = {
      log: { level: "panic" },
      dns: {
        servers: [
          {
            type: "local",
            tag: "local-sys-dns"
          }
        ],
        strategy: "prefer_ipv4",
        cache_capacity: 4096
      },
      inbounds: singboxInbounds,
      outbounds: [{ type: "direct", tag: "direct", udp_fragment: true }],
      route: {
        auto_detect_interface: true,
        default_domain_resolver: "local-sys-dns",
        final: "direct"
      }
    };

    fs.writeFileSync(singboxConfigPath, JSON.stringify(singboxConfig, null, 2));
    await startSingBox();
  }

  // ---- Xray：xHTTP 直连与 Argo 回源共用同一进程/配置（节省面板内存）----
  const xrayInbounds = [];

  if (enableXhttpDirect && xhttpCert) {
    const xhttpInbound = (tag, port, alpn, xhttpPath) => ({
      tag,
      listen: "::",
      port,
      protocol: "vless",
      settings: { clients: [{ id: UUID, flow: "" }], decryption: "none" },
      streamSettings: {
        network: "xhttp",
        security: "tls",
        xhttpSettings: { path: xhttpPath, mode: "auto", scMaxConcurrentStreams: 16 },
        tlsSettings: {
          alpn,
          certificates: [{ certificateFile: xhttpCert.certPath, keyFile: xhttpCert.keyPath }]
        }
      },
      sniffing: { enabled: true, destOverride: ["http", "tls", "quic"], metadataOnly: false }
    });

    if (xhttpH2Port) {
      xrayInbounds.push(xhttpInbound("xhttp-h2", xhttpH2Port, ["h2", "http/1.1"], XHTTP_H2_PATH));
      log(`[初始化] 已加载 Xray xHTTP-H2 直连入站，监听 TCP 端口: ${xhttpH2Port}（SNI ${xhttpCert.sni}）`);
    }
    if (xhttpH3Port) {
      xrayInbounds.push(xhttpInbound("xhttp-h3", xhttpH3Port, ["h3"], XHTTP_H3_PATH));
      log(`[初始化] 已加载 Xray xHTTP-H3 直连入站，监听 UDP 端口: ${xhttpH3Port}（SNI ${xhttpCert.sni}）`);
    }
  }

  if (enableArgoFixed) {
    xrayInbounds.push({
      port: argoPort,
      listen: "127.0.0.1",
      protocol: "vless",
      settings: { clients: [{ id: UUID }], decryption: "none" },
      streamSettings: {
        network: "xhttp",
        security: "none",
        xhttpSettings: { path: XHTTP_PATH, mode: "auto", scMaxConcurrentStreams: 16 }
      }
    });
    log(`[初始化] 已加载 Xray Argo xHTTP 回源入站，监听端口: ${argoPort}`);
  } else {
    log("[初始化] 缺失变量 (PORT/DOMAIN/AUTH)，已放弃部署 Argo 固定隧道。");
  }

  if (xrayInbounds.length > 0) {
    const xrayConfig = {
      log: { loglevel: "none" },
      inbounds: xrayInbounds,
      outbounds: [{ protocol: "freedom", tag: "direct" }]
    };

    fs.writeFileSync(xrayConfigPath, JSON.stringify(xrayConfig, null, 2));
    await startXray();
  }

  if (enableArgoFixed) {
    const argoArgs = [
      "tunnel",
      "--no-autoupdate",
      "--retries", "5",
      "--grace-period", "1s",
      "--protocol", ARGO_PROTOCOL.toLowerCase(),
      "--ha-connections", ARGO_CONNECTIONS,
      "run",
      "--token", authTrim
    ];

    await startCloudflared(argoArgs);
  }

  // ---- 节点链接（顺序：TUIC / xHTTP 直连 / Naive / Argo）----
  if (enableTuic) {
    const publicIp = formatHostForLink(await getDirectHost());
    const directTuic = `tuic://${UUID}:${TUIC_PASSWORD}@${publicIp}:${tuicPort}?sni=www.bing.com&alpn=h3&congestion_control=bbr&allowInsecure=1#TUIC_easyshare`;
    globalLinks.push(directTuic);
  }

  if (enableXhttpDirect && xhttpCert) {
    const xhttpHost = xhttpCert.host || formatHostForLink(await getDirectHost());
    if (xhttpH2Port) {
      globalLinks.push(`vless://${UUID}@${xhttpHost}:${xhttpH2Port}?encryption=none&security=tls&sni=${xhttpCert.sni}&alpn=h2&fp=chrome&type=xhttp&mode=auto&path=${encodeURIComponent(XHTTP_H2_PATH)}&allowInsecure=${xhttpCert.insecure}#XHTTP-H2_easyshare`);
    }
    if (xhttpH3Port) {
      globalLinks.push(`vless://${UUID}@${xhttpHost}:${xhttpH3Port}?encryption=none&security=tls&sni=${xhttpCert.sni}&alpn=h3&fp=chrome&type=xhttp&mode=auto&path=${encodeURIComponent(XHTTP_H3_PATH)}&allowInsecure=${xhttpCert.insecure}#XHTTP-H3_easyshare`);
    }
  }

  if (enableNaive && naiveCert && naiveCredential) {
    const naiveUser = encodeURIComponent(naiveCredential.username);
    const naivePass = encodeURIComponent(naiveCredential.password);
    if (naiveH2Port) {
      globalLinks.push(`naive+https://${naiveUser}:${naivePass}@${naiveDomain}:${naiveH2Port}?security=tls&sni=${naiveDomain}#Naive-H2_easyshare`);
    }
    if (naiveH3Port) {
      globalLinks.push(`naive+quic://${naiveUser}:${naivePass}@${naiveDomain}:${naiveH3Port}?congestion_control=bbr&security=tls&sni=${naiveDomain}#Naive-H3_easyshare`);
    }
  }

  if (enableArgoFixed) {
    const argoLinkH2 = `vless://${UUID}@${CFIP}:${CFPORT}?encryption=none&security=tls&alpn=h2&sni=${domainTrim}&fp=chrome&type=xhttp&mode=auto&host=${domainTrim}&path=${encodeURIComponent(XHTTP_PATH)}#h2_argo_easyshare`;
    const argoLinkH3 = `vless://${UUID}@${CFIP}:${CFPORT}?encryption=none&security=tls&alpn=h3&sni=${domainTrim}&fp=chrome&type=xhttp&mode=auto&host=${domainTrim}&path=${encodeURIComponent(XHTTP_PATH)}#h3_argo_easyshare`;
    globalLinks.push(argoLinkH2);
    globalLinks.push(argoLinkH3);
  }

  if (globalLinks.length > 0) {
    log(`[链接] 共生成 ${globalLinks.length} 个节点: ${globalLinks.map((l) => decodeURIComponent(l.split("#")[1] || "")).join(", ")}`);
    const base64Sub = Buffer.from(globalLinks.join("\r\n")).toString("base64");
    const consoleFormatted = `====================== Base64 订阅/链接 ======================\n${base64Sub}\n==============================================================`;

    log(`\n${consoleFormatted}`);
    try {
      fs.writeFileSync(URL_FILE_PATH, consoleFormatted, "utf-8");
      log(`[链接] Base64 已写入: ${URL_FILE_PATH}`);
    } catch (e) {}
  }

  startCertRenewalTimer();

  const cleanup = () => {
    isExiting = true;
    try { if (singboxProc) singboxProc.kill("SIGKILL"); } catch (e) {}
    try { if (webProc) webProc.kill("SIGKILL"); } catch (e) {}
    try { if (botProc) botProc.kill("SIGKILL"); } catch (e) {}
    process.exit(0);
  };
  process.on("SIGINT", cleanup);
  process.on("SIGTERM", cleanup);
  process.stdin.resume();
}

main().catch((err) => { log(`[错误] ${err.message}`); process.exit(1); });
