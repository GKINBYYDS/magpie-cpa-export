(() => {
  const btn = document.getElementById("open");
  const msg = document.getElementById("msg");
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  async function target() {
    const magpie = window.magpie;
    let options = {};
    try { options = (await Promise.race([magpie?.options?.get?.(), wait(1500).then(() => ({}))])) || {}; } catch {}
    const port = Number(options.port) > 0 ? Number(options.port) : 3499;
    const service = typeof magpie?.service === "string" ? magpie.service : "";
    const base = service ? new URL(service, location.href) : new URL(`http://127.0.0.1:${port}/`);
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    return base.href;
  }
  btn.onclick = async () => {
    msg.textContent = "正在打开…";
    try {
      const url = await target();
      const magpie = window.magpie;
      if (magpie?.open) {
        await magpie.open(url);
        msg.textContent = "已在新标签页打开，没看到就检查弹窗拦截。";
        return;
      }
      const win = window.open(url, "_blank");
      if (!win) location.href = url;
    } catch (e) {
      msg.textContent = "打开失败：" + e.message;
    }
  };
})();
