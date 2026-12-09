// 開発用(4-9): ブラウザの画面に入れて、状態の四角・接続の表示・吹き出しの変化を、時刻つきで window.__tl に記録する。
// 使い方: ページの JavaScript として、そのまま実行する。window.__tl.slice(-n) で読む。
(() => {
  if (window.__rec) clearInterval(window.__rec);
  window.__tl = [];
  window.__t0 = Date.now();
  let last = "";
  const snap = () => {
    const chips = [...document.querySelectorAll(".chip-text")].map((e) => e.textContent).join("/");
    const link = document.querySelector(".link")?.textContent ?? "";
    const bubbles = [...document.querySelectorAll(".bubble")].map((b) => `${b.dataset.from === "me" ? "自" : "嬢"}(${b.dataset.status}):${b.textContent.trim().slice(0, 24)}`);
    return { chips, link, bubbles };
  };
  window.__snap = snap;
  window.__rec = setInterval(() => {
    const s = snap();
    const key = JSON.stringify(s);
    if (key !== last) { last = key; window.__tl.push([((Date.now() - window.__t0) / 1000).toFixed(1), s.chips, s.link.replace("コア: ", ""), s.bubbles.slice(-2).join(" | ")]); }
  }, 200);
  // 入力欄へ、実際のキー入力と同じ形で文字を流す(React の onChange が動く)
  window.__type = (v) => {
    const ta = document.querySelector("textarea");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, v);
    ta.dispatchEvent(new Event("input", { bubbles: true }));
  };
  window.__enter = () => document.querySelector("textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  window.__sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  return "recorder ready";
})();
