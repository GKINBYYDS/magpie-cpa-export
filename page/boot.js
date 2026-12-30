(() => {
  const btn = document.getElementById("open");
  const msg = document.getElementById("msg");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  btn.onclick = async () => {
    const magpie = window.magpie;
    let options = {};
    try { options = (await Promise.race([magpie?.options?.get?.(), wait(1500).then(() => ({}))])) || {}; } catch {}
    const port = Number(options.port) > 0 ? Number(options.port) : 3499;
    const service = typeof magpie?.service === "string" ? magpie.service : "";
    msg.textContent = "service=" + (service || "(空)") + " | page=" + location.href;
    const candidates = [];
    if (service) {
      try {
        const u = new URL(service, location.href);
        if (!u.pathname.endsWith("/")) u.pathname += "/";
        candidates.push(u.href);
        if (u.hostname === "127.0.0.1" || u.hostname === "localhost") {
          const ext = new URL(u.pathname + u.search, location.origin);
          candidates.push(ext.href);
        }
      } catch {}
    }
    candidates.push(`http://127.0.0.1:${port}/`);
    for (const url of [...new Set(candidates)]) {
      try {
        if (magpie?.open) { await magpie.open(url); msg.textContent += " | 已打开 " + url; return; }
        throw new Error("no magpie.open");
      } catch (e) {
        msg.textContent += " | " + url + " 失败:" + e.message;
      }
    }
    // 最后兜底：iframe 内跳转到服务地址（标准启动器方式）
    if (service) setTimeout(() => { location.href = service; }, 2500);
  };
})();
