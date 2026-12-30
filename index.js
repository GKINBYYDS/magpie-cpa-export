// Magpie 页面插件：把 API 密钥型供应商导出为 CPA 配置，并下载加密备份。
// 服务只监听 127.0.0.1，由 Magpie 的插件代理对外（云端经平台门户鉴权）。
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const PRESETS = JSON.parse(fs.readFileSync(path.join(here, "presets.json"), "utf8"));

function magpieDir(value) {
  if (value) return path.resolve(String(value));
  if (process.env.MAGPIE_CONFIG_DIR) return path.resolve(process.env.MAGPIE_CONFIG_DIR);
  try {
    const cwd = process.cwd();
    if (["providers.json", "plugins.json"].some((f) => fs.existsSync(path.join(cwd, f)))) return cwd;
  } catch {}
  const xdg = process.env.XDG_CONFIG_HOME;
  if (xdg && path.isAbsolute(xdg)) return path.join(xdg, "magpie");
  return path.join(os.homedir(), ".config", "magpie");
}

function loadProviders(options) {
  const candidates = [
    path.join(magpieDir(options?.magpieDir), "providers.json"),
    path.join(os.homedir(), ".config", "magpie", "providers.json"),
    path.join(process.cwd(), "providers.json"),
  ];
  for (const file of [...new Set(candidates)]) {
    try {
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      const list = Array.isArray(data) ? data : data.providers;
      if (Array.isArray(list)) return { providers: list, file };
    } catch {}
  }
  throw new Error("找不到 providers.json，试过：" + candidates.join("、"));
}

const q = (s) => JSON.stringify(String(s));
const cleanUrl = (u) => String(u || "").trim().replace(/\/+$/, "");

export function convert(providers) {
  const openai = [], claude = [], gemini = [], rows = [], skipped = [], warnings = [];
  for (const p of providers) {
    const preset = PRESETS[p.preset || p.id] || {};
    const chat = cleanUrl(p.chat || preset.chat || preset.responses || "");
    const anth = cleanUrl(p.anthropic || preset.anthropic || "");
    const gem = cleanUrl(p.gemini || preset.gemini || "");
    const allKeys = [];
    if (p.key) allKeys.push({ key: p.key, protocol: p.keyProtocol || "", off: false });
    for (const k of p.keys || []) if (k.key) allKeys.push({ key: k.key, protocol: k.protocol || "", off: !!k.off });
    const onKeys = allKeys.filter((k) => !k.off);
    const useKeys = onKeys.length ? onKeys : allKeys;
    if (!useKeys.length) {
      skipped.push(p.name || p.id);
      rows.push([p.name || p.id, "登录/套餐型", "跳过，需在 CPA 重新登录", "-"]);
      continue;
    }
    if (!chat && !anth && !gem) {
      warnings.push(`${p.name || p.id}：找不到 Base URL，已跳过`);
      rows.push([p.name || p.id, "API 密钥型", "跳过：无 Base URL", "-"]);
      continue;
    }
    const models = (p.models || []).filter(Boolean);
    const headers = p.headers && Object.keys(p.headers).length ? p.headers : null;
    const proxy = p.proxy && /^(https?|socks5):\/\//.test(p.proxy) ? p.proxy : null;
    if (p.proxy && !proxy) warnings.push(`${p.name || p.id}：代理设置 ${p.proxy} 不是直填地址，未迁移`);
    const anthKeys = useKeys.filter((k) => k.protocol === "anthropic");
    const chatKeys = useKeys.filter((k) => k.protocol !== "anthropic");
    const made = [];
    if (chat && (chatKeys.length || !anth)) {
      const ks = chatKeys.length ? chatKeys : useKeys;
      openai.push({ name: p.id, disabled: !!p.off, prefix: p.id, base: chat, keys: ks.map((k) => k.key), models, headers, proxy });
      made.push("OpenAI 兼容");
    }
    if (anth && (anthKeys.length || !chat)) {
      const ks = anthKeys.length ? anthKeys : useKeys;
      for (const k of ks) claude.push({ disabled: !!p.off, prefix: p.id, base: anth, key: k.key, models, headers, proxy });
      made.push("Anthropic 兼容");
    }
    if (!chat && !anth && gem) {
      for (const k of useKeys) gemini.push({ disabled: !!p.off, prefix: p.id, base: gem, key: k.key, models, headers, proxy });
      made.push("Gemini");
    }
    if (!models.length) warnings.push(`${p.name || p.id}：没有模型列表，CPA 里需手动补模型`);
    rows.push([p.name || p.id, made.join(" + ") + (p.off ? "（关闭）" : ""), "已生成", useKeys.map((k) => "…" + k.key.slice(-4)).join(", ")]);
  }
  let y = "# 由 Magpie 导出，含完整 API Key，请勿外传\n";
  if (openai.length) {
    y += "\nopenai-compatibility:\n";
    for (const e of openai) {
      y += `  - name: ${q(e.name)}\n    disabled: ${e.disabled}\n    prefix: ${q(e.prefix)}\n    base-url: ${q(e.base)}\n`;
      if (e.headers) { y += "    headers:\n"; for (const [k, v] of Object.entries(e.headers)) y += `      ${q(k)}: ${q(v)}\n`; }
      y += "    api-key-entries:\n";
      for (const k of e.keys) { y += `      - api-key: ${q(k)}\n`; if (e.proxy) y += `        proxy-url: ${q(e.proxy)}\n`; }
      if (e.models.length) { y += "    models:\n"; for (const m of e.models) y += `      - name: ${q(m)}\n        alias: ${q(m)}\n`; }
    }
  }
  const section = (title, list) => {
    if (!list.length) return "";
    let s = `\n${title}:\n`;
    for (const e of list) {
      s += `  - api-key: ${q(e.key)}\n    prefix: ${q(e.prefix)}\n    disabled: ${e.disabled}\n    base-url: ${q(e.base)}\n`;
      if (e.headers) { s += "    headers:\n"; for (const [k, v] of Object.entries(e.headers)) s += `      ${q(k)}: ${q(v)}\n`; }
      if (e.proxy) s += `    proxy-url: ${q(e.proxy)}\n`;
      if (e.models.length) { s += "    models:\n"; for (const m of e.models) s += `      - name: ${q(m)}\n        alias: ${q(m)}\n`; }
    }
    return s;
  };
  y += section("claude-api-key", claude);
  y += section("gemini-api-key", gemini);
  return { yaml: y, rows, skipped, warnings, counts: { openai: openai.length, claude: claude.length, gemini: gemini.length, total: providers.length } };
}

function latestBackup() {
  const dirs = [os.homedir(), path.join(os.homedir(), "Downloads"), process.cwd()];
  let best = null;
  for (const dir of dirs) {
    try {
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith(".magpie-backup")) continue;
        const file = path.join(dir, name);
        const st = fs.statSync(file);
        if (!best || st.mtimeMs > best.mtimeMs) best = { file, name, mtimeMs: st.mtimeMs };
      }
    } catch {}
  }
  return best;
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

function page(options) {
  const { providers, file } = loadProviders(options);
  const r = convert(providers);
  const backup = latestBackup();
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>CPA 迁移导出</title>
<style>body{font-family:system-ui,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;line-height:1.6}
textarea{width:100%;height:340px;font-family:ui-monospace,monospace;font-size:12px}
table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #ddd;padding:6px 8px;text-align:left}
button,a.btn{padding:10px 16px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer;font-size:14px;text-decoration:none;display:inline-block;margin:6px 6px 0 0}
.warn{color:#b45309}.ok{color:#15803d}</style></head><body>
<h2>CPA 迁移导出</h2>
<p class="ok">共 ${r.counts.total} 个供应商：OpenAI 兼容 ${r.counts.openai} 个、Anthropic 兼容 ${r.counts.claude} 条、Gemini ${r.counts.gemini} 条。数据来源：${esc(file)}</p>
${r.skipped.length ? `<p class="warn">跳过 ${r.skipped.length} 个登录/套餐型（需在 CPA 重新登录）：${esc(r.skipped.join("、"))}</p>` : ""}
${r.warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
<table><tr><th>供应商</th><th>类型</th><th>结果</th><th>Key 尾号</th></tr>
${r.rows.map((row) => "<tr>" + row.map((c) => `<td>${esc(c)}</td>`).join("") + "</tr>").join("")}
</table>
<h3>CPA 配置</h3>
<p>模型调用名：供应商id/模型名。复制后粘贴到 CPA 面板配置编辑器合并进 config.yaml；已有同名段落时把条目并进去，不要重复段落名。</p>
<textarea id="yaml" readonly>${esc(r.yaml)}</textarea>
<button onclick="navigator.clipboard.writeText(document.getElementById('yaml').value).then(()=>this.textContent='已复制 ✓')">复制配置</button>
<a class="btn" href="cpa-providers.yaml" download>下载 cpa-providers.yaml</a>
${backup ? `<a class="btn" href="backup" download="${esc(backup.name)}">下载加密备份 ${esc(backup.name)}</a>` : "<p class='warn'>没找到 .magpie-backup 备份文件</p>"}
<p>用完请在 Magpie 插件页卸载本插件。</p>
</body></html>`;
}

function startService(port, options) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, "http://127.0.0.1");
        if (url.pathname.endsWith("/cpa-providers.yaml")) {
          const { providers } = loadProviders(options);
          res.writeHead(200, { "content-type": "text/yaml; charset=utf-8", "content-disposition": 'attachment; filename="cpa-providers.yaml"' });
          res.end(convert(providers).yaml);
        } else if (url.pathname.endsWith("/backup")) {
          const backup = latestBackup();
          if (!backup) { res.writeHead(404); res.end("no backup"); return; }
          res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${backup.name}"` });
          fs.createReadStream(backup.file).pipe(res);
        } else {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          res.end(page(options));
        }
      } catch (err) {
        res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
        res.end("出错：" + err.message);
      }
    });
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve({
      port,
      close: () => new Promise((r) => server.close(r)),
    }));
  });
}

let current = null;
export default {
  id: "cpa-export",
  server: async (_input = {}, options = {}) => {
    const value = Number(options.port);
    const port = Number.isInteger(value) && value > 0 && value < 65536 ? value : 3499;
    if (!current) current = await startService(port, options);
    return { ok: true, port: current.port, close: async () => { await current?.close(); current = null; } };
  },
};
