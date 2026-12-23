// 输入：键盘、触屏按钮、手柄统一成一份状态
export const input = { x: 0, jump: false, down: false, mode: "kb", edges: new Set() };
let enabled = false;
export const setEnabled = (on) => { enabled = on; if (!on) { keys.clear(); touch.l = touch.r = touch.j = touch.d = false; input.edges.clear(); document.querySelectorAll(".tbtn.on").forEach((b) => b.classList.remove("on")); } };
export const consume = (k) => input.edges.delete(k);
const press = (k) => { if (enabled) input.edges.add(k); };
let modeCb = null;
export const onMode = (fn) => (modeCb = fn);
const setMode = (m) => { if (input.mode !== m) { input.mode = m; modeCb?.(m); } };

const keys = new Set();
const JUMP = ["Space", "KeyW", "ArrowUp", "KeyK", "KeyZ"], BARK = ["KeyJ", "KeyX", "KeyF", "ShiftLeft", "ShiftRight"];
addEventListener("keydown", (e) => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  setMode("kb");
  if (e.code === "Escape" || e.code === "KeyP") { if (!e.repeat) press("pause"); return; }
  if (!enabled) return;
  if (!e.repeat) { if (JUMP.includes(e.code)) press("jump"); if (BARK.includes(e.code)) press("bark"); }
  keys.add(e.code);
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());

/* ---------- 触屏：左下 ← →，右下 跳 / 汪 ---------- */
const touch = { l: false, r: false, j: false, d: false };
export function bindTouch(buttons) {
  for (const b of buttons) {
    const act = b.dataset.act;
    const down = (e) => {
      e.preventDefault(); setMode("touch");
      if (!enabled) return;
      b.classList.add("on");
      if (act === "left") touch.l = true; else if (act === "right") touch.r = true;
      else if (act === "jump") { touch.j = true; press("jump"); } else if (act === "bark") press("bark");
      try { b.setPointerCapture(e.pointerId); } catch {}
    };
    const up = () => { b.classList.remove("on"); if (act === "left") touch.l = false; else if (act === "right") touch.r = false; else if (act === "jump") touch.j = false; };
    b.addEventListener("pointerdown", down, { passive: false });
    b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("lostpointercapture", up);
  }
  // 左右键之间滑动也能切换方向
  const pad = buttons.find((b) => b.dataset.act === "left")?.parentElement;
  pad?.addEventListener("pointermove", (e) => {
    if (!(touch.l || touch.r)) return;
    const r = pad.getBoundingClientRect(), left = e.clientX < r.left + r.width / 2;
    touch.l = left; touch.r = !left;
    pad.querySelector('[data-act="left"]').classList.toggle("on", left);
    pad.querySelector('[data-act="right"]').classList.toggle("on", !left);
  });
}

/* ---------- 手柄 ---------- */
let prev = [];
function pollPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const p = [...pads].find((x) => x && x.connected);
  if (!p) return null;
  const b = p.buttons.map((x) => x.pressed);
  if (b.some(Boolean) || Math.abs(p.axes[0] || 0) > 0.4) setMode("pad");
  const edge = (i) => b[i] && !prev[i];
  if (edge(0) || edge(1)) press("jump");
  if (edge(2) || edge(3) || edge(5) || edge(7)) press("bark");
  if (edge(9)) { input.edges.add("pause"); }
  prev = b;
  const ax = p.axes[0] || 0;
  return { x: (Math.abs(ax) > 0.25 ? ax : 0) + (b[15] ? 1 : 0) - (b[14] ? 1 : 0), jump: !!(b[0] || b[1]), down: !!b[13] || (p.axes[1] || 0) > 0.6 };
}

export function poll() {
  const pad = pollPad();
  let x = 0;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) x -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) x += 1;
  if (touch.l) x -= 1;
  if (touch.r) x += 1;
  let jump = JUMP.some((k) => keys.has(k)) || touch.j;
  let down = keys.has("KeyS") || keys.has("ArrowDown");
  if (pad) { x += pad.x; jump = jump || pad.jump; down = down || pad.down; }
  input.x = Math.max(-1, Math.min(1, x));
  input.jump = jump; input.down = down;
  return input;
}
