// 矩形边框锚点注入（路线图 6.2）。
// 在验证码弹框外注入高对比度彩色边框，供 Moni 代截（6.3）在屏幕上匹配定位。
// 注入到 ISOLATED world；Shadow DOM 防页面 CSS 干扰；边框不拦截鼠标事件。
(() => {
  "use strict";

  if (window.__moniAnchor) return;

  // 锚点边框颜色：高饱和绿 (#00FF66)，在截图中容易被像素匹配识别。
  const BORDER_COLOR = "#00FF66";
  const BORDER_WIDTH = 3;
  // 边框外扩像素（锚点框比目标元素略大，确保弹框内容完全在框内）。
  const EXPAND_PX = 4;

  const state = {
    active: false,
    host: null,
    shadow: null,
    box: null,
    targetSelector: "",
    requestId: "",
  };
  window.__moniAnchor = state;

  function ensureOverlay() {
    if (state.host && state.host.isConnected) return;
    const host = document.createElement("moni-anchor-overlay");
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = [
      ":host{all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block}",
      ".anchor-border{position:fixed;left:0;top:0;width:0;height:0;",
      `border:${BORDER_WIDTH}px solid ${BORDER_COLOR};`,
      "border-radius:3px;box-sizing:content-box;display:none;",
      "box-shadow:0 0 0 1px rgba(0,255,102,.3),0 0 12px rgba(0,255,102,.25)",
      "}",
    ].join("");
    shadow.appendChild(style);
    const box = document.createElement("div");
    box.className = "anchor-border";
    shadow.appendChild(box);
    (document.body || document.documentElement).appendChild(host);
    state.host = host;
    state.shadow = shadow;
    state.box = box;
  }

  function findTarget(selector) {
    if (!selector) return null;
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }

  function updateBorder() {
    if (!state.active || !state.box) return;
    const target = findTarget(state.targetSelector);
    if (!target) {
      state.box.style.display = "none";
      return;
    }
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      state.box.style.display = "none";
      return;
    }
    // 边框外扩 EXPAND_PX，content-box 模式下 border 在外侧。
    state.box.style.display = "block";
    state.box.style.left = `${Math.round(rect.left) - EXPAND_PX}px`;
    state.box.style.top = `${Math.round(rect.top) - EXPAND_PX}px`;
    state.box.style.width = `${Math.round(rect.width) + EXPAND_PX * 2}px`;
    state.box.style.height = `${Math.round(rect.height) + EXPAND_PX * 2}px`;
  }

  // 响应 Moni 的锚点注入请求。
  // message: { type: "moni.anchor.inject", requestId, params: { selector } }
  function inject(message) {
    state.targetSelector = (message.params && message.params.selector) || "";
    state.requestId = message.requestId || "";
    if (!state.targetSelector) {
      return { ok: false, error: "missing selector" };
    }
    ensureOverlay();
    state.active = true;
    updateBorder();
    // 监听滚动/resize/resizeobserver 保持边框对齐。
    window.addEventListener("scroll", updateBorder, true);
    window.addEventListener("resize", updateBorder);
    // 动态内容（弹框可能异步出现）：MutationObserver 检测目标出现。
    if (!state._observer) {
      state._observer = new MutationObserver(() => {
        if (state.active) updateBorder();
      });
      state._observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["style", "class", "hidden"],
      });
    }
    return { ok: true };
  }

  function remove() {
    state.active = false;
    state.targetSelector = "";
    if (state.box) state.box.style.display = "none";
    window.removeEventListener("scroll", updateBorder, true);
    window.removeEventListener("resize", updateBorder);
    if (state._observer) {
      state._observer.disconnect();
      state._observer = null;
    }
    return { ok: true };
  }

  // 查询锚点状态：返回当前边框位置（供 Moni 匹配）。
  function query() {
    if (!state.active || !state.box || state.box.style.display === "none") {
      return { ok: true, visible: false };
    }
    const target = findTarget(state.targetSelector);
    if (!target) return { ok: true, visible: false };
    const rect = target.getBoundingClientRect();
    return {
      ok: true,
      visible: true,
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
      },
      border: BORDER_COLOR,
    };
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== "object") return;
    switch (message.type) {
      case "moni.anchor.inject":
        sendResponse(inject(message));
        return;
      case "moni.anchor.remove":
        sendResponse(remove());
        return;
      case "moni.anchor.query":
        sendResponse(query());
        return;
    }
  });
})();
