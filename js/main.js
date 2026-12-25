// 入口：渲染器、天空、主页、HUD、设置、同步、主循环
import * as THREE from "three";
import { store, save, addStat, Sync, exportData, importData, resetAll } from "./store.js";
import { DIFFS, DIFF_ORDER, RANK, LEVELS, BOSSES, levelById } from "./data.js";
import { createGame } from "./game.js";
import { createFx } from "./fx.js";
import { makeDog, animDog, makeBone, toon, addOutline, G } from "./models.js";
import { input, setEnabled, consume, bindTouch, onMode } from "./input.js";
import * as Audio from "./audio.js";

const VERSION = "1.1.0";
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const S = store.set;
const DEBUG = new URLSearchParams(location.search).has("debug");
const isTouch = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0;
if (isTouch) input.mode = "touch";

/* ============ 渲染器 ============ */
const qualityOf = (q) => { if (q === "auto") q = isTouch ? "medium" : "high"; return { id: q, pr: q === "low" ? 1 : q === "medium" ? 1.5 : 2, aa: q !== "low" }; };
const Q = qualityOf(S.quality);
const canvas = $("#gl");
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, alpha: true, powerPreference: "high-performance" }); }
catch (e) { $("#loadText").textContent = "这台设备不支持 WebGL，没法运行 3D 游戏"; throw e; }
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, Q.pr));
// 画面尺寸：以画布实际显示的大小为准（iPhone 主屏幕应用里 innerHeight 不准，转屏后还会延迟更新）
const view = { w: innerWidth, h: innerHeight };
function measure() { const r = canvas.getBoundingClientRect(); view.w = Math.max(1, Math.round(r.width) || innerWidth); view.h = Math.max(1, Math.round(r.height) || innerHeight); }
measure();
renderer.setSize(view.w, view.h, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(38, view.w / view.h, 0.5, 400);
const hemi = new THREE.HemisphereLight(0xffffff, 0xb8a8d8, 1.3);
const sun = new THREE.DirectionalLight(0xfff4e0, 2.2);
sun.position.set(-6, 14, 10);
scene.add(hemi, sun);
// 渐变天空：跟着镜头走的大球，地平线附近一圈柔光，夜晚有星星
const skyU = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, night: { value: 0 } };
const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform vec3 top, mid, hor; uniform float night; varying vec3 vD;
    float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453); }
    void main(){
      float y = vD.y;
      vec3 c = y > 0.12 ? mix(mid, top, smoothstep(0.12, 0.6, y)) : mix(hor, mid, smoothstep(-0.1, 0.12, y));
      if (night > 0.5) { vec3 q = floor(vD * 220.0); c += vec3(step(0.995, h(q)) * smoothstep(0.05, 0.3, y)) * 0.9; }
      gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
}));
sky.frustumCulled = false; sky.renderOrder = -10;
scene.add(sky);
scene.fog = new THREE.Fog(0xd8efff, 60, 160);

// 主页场景：小草地圆台 + 雪球 + 漂浮骨头
const menu = { scene: new THREE.Scene(), cam: new THREE.PerspectiveCamera(30, 1, 0.1, 100), dog: makeDog(), bones: [] };
{
  const m = menu.scene;
  m.add(new THREE.HemisphereLight(0xffffff, 0xc8b8e8, 1.4));
  const d = new THREE.DirectionalLight(0xfff4e0, 2.0); d.position.set(-3, 6, 5); m.add(d);
  const add = (geo, color, p, s, line = 1) => { const o = new THREE.Mesh(G[geo], toon(color)); o.position.set(...p); o.scale.set(...s); if (line) addOutline(o, line); m.add(o); return o; };
  add("cyl", 0x7ad85a, [0, -0.15, 0], [4.6, 0.3, 4.6], 1.2);
  add("cone", 0xc98a52, [0, -1.0, 0], [4.4, 1.5, 4.4], 1.2).rotation.x = Math.PI;
  for (let i = 0; i < 10; i++) { const a = i * 0.63 + 0.2, r = 1.6 + (i % 3) * 0.25; add("sph", [0xff7ab0, 0xffd23a, 0xffffff, 0xb08aff][i % 4], [Math.cos(a) * r, 0.1, Math.sin(a) * r], [0.2, 0.2, 0.2], 0.6); }
  add("cyl", 0x9a6232, [-1.5, 0.6, -1.2], [0.2, 1.3, 0.2]); add("sph", 0x7ad85a, [-1.5, 1.5, -1.2], [1.2, 1.0, 1.2], 1.2);
  menu.dog.scale.setScalar(1.7); m.add(menu.dog);
  for (let i = 0; i < 3; i++) { const b = makeBone(0.6); b.position.set(1.2 + i * 0.3, 1.3 + i * 0.35, -0.5 + i * 0.4); m.add(b); menu.bones.push(b); }
}
function layoutMenuCam() {
  const w = view.w, h = view.h, c = menu.cam;
  c.aspect = w / h;
  if (w > h * 1.05) { const k = Math.min(1.45, Math.max(1, 1 + (c.aspect - 1.6) * 0.7)); c.position.set(0, 2.2 * k, 7.6 * k); c.setViewOffset(w, h, w * 0.2, -h * 0.05, w, h); }
  else { const k = Math.min(2.6, 1.35 / c.aspect); c.position.set(0, 2.4 * k, 7.6 * k); c.setViewOffset(w, h, 0, h * 0.2, w, h); }
  c.lookAt(0, 0.8, 0);
  c.updateProjectionMatrix();
}

/* ============ 主题 ============ */
const themeNow = () => (S.theme === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : S.theme);
let curLevel = levelById(S.level);
function applyTheme() {
  const t = themeNow(), night = t === "dark", L = curLevel;
  document.documentElement.dataset.theme = t;
  const c = night ? L.dark : L.sky;
  skyU.top.value.set(c[0]); skyU.mid.value.set(c[1]); skyU.hor.value.set(c[2]); skyU.night.value = night ? 1 : 0;
  scene.fog.color.set(night ? L.fogN : L.fog);
  scene.fog.near = L.fogNear || 60; scene.fog.far = L.fogFar || 160;
  hemi.color.set(night ? 0xa8b0ff : 0xffffff); hemi.groundColor.set(night ? 0x3a2a5a : 0xb8a8d8); hemi.intensity = night ? 0.85 : 1.3;
  sun.color.set(night ? 0xb8c0ff : 0xfff4e0); sun.intensity = night ? 1.1 : 2.2;
  $('meta[name="theme-color"]').setAttribute("content", night ? "#1a1640" : "#bfe6ff");
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => S.theme === "auto" && applyTheme());

/* ============ HUD ============ */
let toastT = 0, bannerT = 0;
const toast = (msg) => { const el = $("#toast"); el.textContent = msg; el.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), 2200); };
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.2 0 3.6 1.3 5.2 3.2 1.6-1.9 3-3.2 5.2-3.2 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z"/></svg>';
const STAR = '<svg viewBox="0 0 24 24"><path d="m12 2.5 2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z"/></svg>';
const ui = {
  start(st) {
    $("#bossBar").hidden = true;
    this.stats(st);
  },
  stats(st) {
    const p = st.p;
    $("#hHearts").innerHTML = Array.from({ length: p.max }, (_, i) => `<i class="${i < p.hp ? "on" : ""}">${HEART}</i>`).join("");
    $("#hBones").textContent = st.bones;
    const ids = [1, 2, 3].map((n) => `${st.L.id}-${n}`);
    $("#hStars").innerHTML = ids.map((id) => `<i class="${st.stars.has(id) ? "on" : store.stars.includes(id) ? "old" : ""}">${STAR}</i>`).join("");
  },
  banner(t, sub = "") {
    const el = $("#banner"); el.querySelector("b").textContent = t; el.querySelector("small").textContent = sub;
    el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    clearTimeout(bannerT); bannerT = setTimeout(() => el.classList.remove("show"), 2400);
  },
  toast,
  boss(b) {
    $("#bossBar").hidden = !b;
    if (b) { $("#bossName").textContent = b.def.name; $("#bossFill").style.width = Math.max(0, (b.hp / b.maxHp) * 100) + "%"; }
  },
  cutin(def) {
    const el = $("#cutin");
    $("#cutTitle").textContent = def.title; $("#cutName").textContent = def.name;
    el.hidden = false; el.classList.remove("show"); void el.offsetWidth; el.classList.add("show");
    setTimeout(() => (el.hidden = true), 1800);
  },
  frame() {},
};

/* ============ 游戏 ============ */
const fx = createFx(scene, { max: Q.id === "low" ? 260 : 500, textEl: $("#ftxt") });
const game = createGame({ scene, camera, fx, ui, set: S });
bindTouch($$("#touch .tbtn"));
onMode(() => syncTouchUI());
let state = "loading";
function syncTouchUI() {
  const t = input.mode === "touch";
  document.body.classList.toggle("touch", t);
  $("#touch").hidden = !(t && state === "play");
  document.documentElement.style.setProperty("--btn", S.btn);
}
const show = (id, on = true) => ($("#" + id).hidden = !on);
const screens = ["loading", "home", "pause", "result", "settings", "help"];
const unlocked = (i) => DEBUG || i === 0 || (store.cleared[LEVELS[i - 1].id] || 0) > 0;
const fmtTime = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
if (DEBUG) window.__xq = { game, store, input, renderer, Sync };

let persistAsked = false;
function startRun(levelId = S.level) {
  Audio.unlock();
  if (!persistAsked) { persistAsked = true; Sync.requestPersist(); }
  const i = LEVELS.findIndex((l) => l.id === levelId);
  if (i < 0 || !unlocked(i)) levelId = "land";
  S.level = levelId; save();
  curLevel = levelById(levelId); applyTheme();
  screens.forEach((s) => show(s, false));
  show("loading"); $("#loadText").textContent = `正在前往${curLevel.name}…`;
  setTimeout(() => {
    addStat("runs"); save();
    game.start({ levelId, diff: { id: S.diff, ...(DIFFS[S.diff] || DIFFS.easy) }, onEnd: onRunEnd, onStar: () => {} });
    show("loading", false); show("hud");
    state = "play"; setEnabled(true); syncTouchUI();
  }, 40);
}
function pauseGame() {
  if (state !== "play") return;
  state = "paused"; setEnabled(false);
  const st = game.state;
  if (st) $("#pauseInfo").textContent = `${st.L.name} · ${DIFFS[S.diff].name} · 骨头 ${st.bones} / ${st.bonesTotal} · 星星 ${st.stars.size} / 3 · ${fmtTime(st.t)}`;
  show("pause"); syncTouchUI();
  Audio.suspend(true);
}
function resumeGame() {
  if (state !== "paused") return;
  show("pause", false); show("settings", false); show("help", false);
  state = "play"; setEnabled(true); syncTouchUI();
  Audio.suspend(false);
}
function onRunEnd(res) {
  setEnabled(false); show("hud", false);
  state = "result"; syncTouchUI();
  const L = levelById(res.level), i = LEVELS.indexOf(L);
  const wasLocked = LEVELS[i + 1] && !unlocked(i + 1);
  const rank = RANK[res.diff.id] || 1;
  store.cleared[res.level] = Math.max(store.cleared[res.level] || 0, rank);
  const newStars = res.stars.filter((s) => !store.stars.includes(s));
  store.stars.push(...newStars);
  const pct = res.bonesTotal ? res.bones / res.bonesTotal : 1;
  const score = Math.max(0, Math.round(res.bones * 10 + res.stars.length * 500 + Math.max(0, 3000 - res.time * 6) - res.deaths * 150));
  const newBest = score > (store.best[res.level] || 0);
  if (newBest) store.best[res.level] = score;
  addStat("clears"); addStat("deaths", res.deaths); addStat("bones", res.bones);
  save();
  const grade = res.deaths === 0 && pct >= 0.8 ? "S" : res.deaths <= 2 && pct >= 0.5 ? "A" : res.deaths <= 5 ? "B" : "C";
  $("#rRank").textContent = grade; $("#rRank").className = "rank r" + grade;
  $("#rTitle").textContent = `${L.name} 通关！`;
  $("#rSub").textContent = `难度：${res.diff.name}${newBest ? " · 新纪录！" : ""}`;
  $("#rStats").innerHTML = [["得分", score], ["用时", fmtTime(res.time)], ["骨头", `${res.bones} / ${res.bonesTotal}`], ["星星", `${res.stars.length} / 3${newStars.length ? `（新 ${newStars.length}）` : ""}`], ["失误", res.deaths]]
    .map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
  $("#rUnlock").textContent = wasLocked ? `解锁新关卡：${LEVELS[i + 1].name}` : i === LEVELS.length - 1 ? "全部关卡通关！你是最棒的小狗！" : "";
  $("#nextBtn").hidden = !LEVELS[i + 1];
  $("#nextBtn").onclick = () => startRun(LEVELS[i + 1].id);
  show("result");
  Audio.music(Audio.TRACK.menu);
}
function goHome() {
  game.stop();
  screens.forEach((s) => show(s, false)); show("hud", false);
  show("home"); state = "home"; setEnabled(false); syncTouchUI();
  curLevel = levelById(S.level); applyTheme();
  refreshHome();
  Audio.music(Audio.TRACK.menu);
}
function refreshHome() {
  $("#levelList").innerHTML = LEVELS.map((L, i) => {
    const ok = unlocked(i), c = store.cleared[L.id] || 0, got = [1, 2, 3].filter((n) => store.stars.includes(`${L.id}-${n}`)).length;
    return `<button type="button" class="lv lv-${L.id}${ok ? "" : " locked"}" data-id="${L.id}" aria-pressed="${S.level === L.id}">
      <i class="art"></i><b>${i + 1}. ${esc(L.name)}</b><small>${esc(L.tag)} · Boss：${esc(BOSSES[L.boss].name)}</small>
      <em>${ok ? `${[1, 2, 3].map((n) => (n <= got ? "★" : "☆")).join("")}${c ? ` · 已通关（${DIFFS[DIFF_ORDER[c - 1]].name}）` : ""}${store.best[L.id] ? ` · 最高 ${store.best[L.id]}` : ""}` : `通关「${esc(LEVELS[i - 1].name)}」解锁`}</em></button>`;
  }).join("");
  $$("#levelList .lv").forEach((b) => b.addEventListener("click", () => {
    if (b.classList.contains("locked")) { toast("先通关上一关"); Audio.play("bump"); return; }
    S.level = b.dataset.id; save(); Audio.play("click"); curLevel = levelById(S.level); applyTheme(); refreshHome();
  }));
  $("#diffSeg").innerHTML = DIFF_ORDER.map((k) => `<button type="button" data-d="${k}" aria-pressed="${S.diff === k}">${DIFFS[k].name}</button>`).join("");
  $$("#diffSeg button").forEach((b) => b.addEventListener("click", () => { S.diff = b.dataset.d; save(); Audio.play("click"); refreshHome(); }));
  $("#diffDesc").textContent = (DIFFS[S.diff] || DIFFS.easy).desc;
  $("#playSub").textContent = `${levelById(S.level).name} · ${(DIFFS[S.diff] || DIFFS.easy).name}`;
  const st = store.stats, n = (k) => st[k] || 0;
  $("#statsTxt").textContent = `星星 ${store.stars.length} / ${LEVELS.length * 3} · 通关 ${n("clears")} 次 · 累计骨头 ${n("bones")}`;
}
$("#playBtn").addEventListener("click", () => startRun());
$("#againBtn").addEventListener("click", () => startRun(S.level));
$("#rHomeBtn").addEventListener("click", goHome);
$("#pauseBtn").addEventListener("click", pauseGame);
$("#resumeBtn").addEventListener("click", resumeGame);
$("#restartBtn").addEventListener("click", () => { Audio.suspend(false); startRun(S.level); });
$("#quitBtn").addEventListener("click", () => { Audio.suspend(false); goHome(); });
const openHelp = () => show("help");
$("#helpBtn").addEventListener("click", openHelp);
$("#helpClose").addEventListener("click", () => { show("help", false); if (!store.seenHelp) { store.seenHelp = true; save(); } });
$("#themeBtn").addEventListener("click", () => { S.theme = themeNow() === "dark" ? "light" : "dark"; save(); applyTheme(); });

/* ============ 设置 ============ */
const SET_ROWS = [
  ["theme", "外观", "seg", [["auto", "跟随系统"], ["light", "白天"], ["dark", "夜晚"]], "夜晚模式下关卡也会变成夜景"],
  ["quality", "画质", "seg", [["auto", "自动"], ["low", "省电"], ["medium", "中"], ["high", "高"]], "手机发热可以调低"],
  ["btn", "触屏按钮大小", "seg", [["0.85", "小"], ["1", "中"], ["1.2", "大"]], ""],
  ["shake", "画面震动", "switch", null, "踩怪、Boss 落地时镜头震动（手机上同时会振动）"],
  ["sfx", "音效", "range", [0, 1, 0.05], ""],
  ["music", "音乐", "range", [0, 1, 0.05], ""],
];
function renderSettings() {
  $("#setList").innerHTML = SET_ROWS.map(([k, label, type, opt, desc]) => {
    let ctl = "";
    if (type === "seg") ctl = `<div class="seg">${opt.map(([v, l]) => `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${String(S[k]) === v}">${l}</button>`).join("")}</div>`;
    else if (type === "range") ctl = `<input type="range" data-k="${k}" min="${opt[0]}" max="${opt[1]}" step="${opt[2]}" value="${S[k]}" aria-label="${label}"><output>${Math.round(S[k] * 100)}</output>`;
    else ctl = `<button type="button" class="switch" role="switch" data-k="${k}" aria-checked="${!!S[k]}" aria-label="${label}"></button>`;
    return `<div class="set-row"><div class="lbl"><b>${label}</b>${desc ? `<span>${desc}</span>` : ""}</div>${ctl}</div>`;
  }).join("") + `<h3 class="sec">数据</h3>` + syncPanelHTML() + `
    <div class="set-row"><div class="lbl"><b>持久化存储</b><span id="persistState">检查中…</span></div><button class="btn sm" type="button" id="persistBtn" hidden>申请</button></div>
    <div class="set-row"><div class="lbl"><b>存档备份</b><span>导出成文件保存；换设备或清理浏览器前记得导出</span></div>
      <div class="row"><button class="btn sm" type="button" id="expBtn">导出</button><button class="btn sm" type="button" id="impBtn">导入</button><button class="btn sm danger" type="button" id="rstBtn">清除</button></div></div>
    <input type="file" id="impFile" accept="application/json,.json" hidden>
    <p class="hint">雪球大冒险 v${VERSION} · 存档保存在这台设备的浏览器里，不需要登录</p>`;
  $$("#setList [data-k]").forEach((el) => {
    const k = el.dataset.k;
    if (el.tagName === "INPUT") el.addEventListener("input", () => { S[k] = +el.value; el.nextElementSibling.textContent = Math.round(S[k] * 100); Audio.setVol(S.sfx, S.music); save(); });
    else if (el.classList.contains("switch")) el.addEventListener("click", () => { S[k] = !S[k]; el.setAttribute("aria-checked", S[k]); save(); });
    else el.addEventListener("click", () => {
      S[k] = k === "btn" ? +el.dataset.v : el.dataset.v; save();
      $$(`#setList [data-k="${k}"]`).forEach((b) => b.setAttribute("aria-pressed", b === el));
      if (k === "theme") applyTheme();
      if (k === "btn") syncTouchUI();
      if (k === "quality") resize(true);
    });
  });
  const drawPersist = (on) => {
    const el = $("#persistState"), btn = $("#persistBtn");
    if (!el) return;
    if (on === null) { el.textContent = "这个浏览器不支持"; btn.hidden = true; return; }
    el.textContent = on ? "已开启，存档不会被浏览器自动清除" : "未开启，浏览器空间紧张时可能清掉存档"; btn.hidden = !!on;
  };
  Sync.persisted().then(drawPersist);
  $("#persistBtn").onclick = async () => { const ok = await Sync.requestPersist(); drawPersist(ok); if (!ok) toast("浏览器暂未批准，常玩一段时间或装到桌面后更容易获批"); };
  $("#expBtn").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([exportData()], { type: "application/json" })); a.download = `xueqiu-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const syncWarn = () => (Sync.account() ? "\n已开启同步，其他设备上的存档也会受影响。" : "");
  $("#impBtn").onclick = () => $("#impFile").click();
  $("#impFile").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    try {
      const text = await f.text();
      if (!confirm("导入会替换现在的通关记录、星星和最高分。确定导入？" + syncWarn())) return;
      importData(text); applyTheme(); toast("存档已导入"); renderSettings(); refreshHome();
    } catch (err) { toast(err.message || "导入失败：文件格式不对"); }
  };
  $("#rstBtn").onclick = () => { if (!confirm("清除全部通关记录、星星和最高分？设置会保留。" + syncWarn())) return; resetAll(); toast("存档已清除"); renderSettings(); refreshHome(); };
  bindSync();
}
function syncPanelHTML() {
  const a = Sync.account();
  if (!a) return `<div class="set-row col"><div class="lbl"><b>多设备同步（WebDAV）</b><span>填上你自己的 WebDAV，手机、平板、电脑之间同步通关记录、星星和最高分。每台设备填一次，账号只存在这台设备上。</span></div>
    <form id="syncForm" class="sync-form">
      <label class="wide">WebDAV 文件夹地址<input class="input" id="dUrl" type="url" inputmode="url" autocomplete="url" autocapitalize="off" spellcheck="false" placeholder="https://dav.example.com/xueqiu/" required></label>
      <label>用户名<input class="input" id="dUser" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
      <label>密码<input class="input" id="dPass" type="password" autocomplete="current-password" required></label>
      <div class="wide"><button class="btn sm" id="dLogin">连接并同步</button></div>
    </form></div>`;
  return `<div class="set-row"><div class="lbl"><b>多设备同步（WebDAV）</b><span>${esc(a.user)} · ${esc(a.url)}</span><span class="sync-state" id="syncState"></span></div>
    <div class="row"><button class="btn sm" type="button" id="dNow">立即同步</button><button class="btn sm" type="button" id="dOut">退出</button></div></div>`;
}
function syncStateText() {
  const st = Sync.status(), a = Sync.account();
  if (st.state === "syncing") return ["", "同步中…"];
  if (st.state === "error") return ["error", st.msg || "同步失败"];
  if (st.state === "offline") return ["offline", st.msg || "离线"];
  if (!a || !a.lastSync) return ["", "还没有同步过"];
  const d = new Date(a.lastSync);
  return ["ok", `上次同步 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}${a.dirty ? "，有改动等待上传" : ""}`];
}
function drawSyncState() {
  const a = Sync.account(), st = Sync.status(), btn = $("#syncBtn");
  btn.hidden = !a;
  btn.classList.toggle("spin", st.state === "syncing");
  btn.dataset.state = st.state === "error" ? "error" : st.state === "offline" ? "offline" : a && a.lastSync ? "ok" : "";
  const el = $("#syncState");
  if (el) { const [cls, t] = syncStateText(); el.className = "sync-state " + cls; el.textContent = t; }
}
function bindSync() {
  $("#syncForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("#dLogin"); btn.disabled = true; btn.textContent = "连接中…";
    try { await Sync.login($("#dUrl").value.trim(), $("#dUser").value.trim(), $("#dPass").value); toast("已连接，存档同步完成"); renderSettings(); refreshHome(); }
    catch (err) { toast(err.message || "连接失败"); btn.disabled = false; btn.textContent = "连接并同步"; }
  });
  $("#dNow")?.addEventListener("click", () => Sync.syncNow().then(() => { toast("同步完成"); refreshHome(); }).catch((err) => toast(err.message)));
  $("#dOut")?.addEventListener("click", () => { if (!confirm("退出后这台设备不再同步，本机存档保留。确定退出？")) return; Sync.logout(); toast("已退出同步"); renderSettings(); });
  drawSyncState();
}
Sync.on("status", drawSyncState);
Sync.on("applied", () => {
  if (state === "home") refreshHome();
  if (!$("#settings").hidden && !document.activeElement?.closest?.("#syncForm")) renderSettings();
});
$("#syncBtn").addEventListener("click", () => {
  if (Sync.status().state === "error") { renderSettings(); show("settings"); return; }
  Sync.syncNow().then(() => { toast("同步完成"); refreshHome(); }).catch((err) => toast(err.message));
});
const openSettings = () => { renderSettings(); show("settings"); };
$("#setBtn").addEventListener("click", openSettings);
$("#pSetBtn").addEventListener("click", openSettings);
$("#setClose").addEventListener("click", () => show("settings", false));

/* ============ 安装 / 尺寸 / 前后台 ============ */
let installEvt = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; $("#installBtn").hidden = false; });
$("#installBtn").addEventListener("click", async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; $("#installBtn").hidden = true; });
let lastSize = "";
function resize(force) {
  measure();
  const key = view.w + "x" + view.h + "@" + devicePixelRatio;
  if (!force && key === lastSize) return;
  lastSize = key;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, qualityOf(S.quality).pr));
  renderer.setSize(view.w, view.h, false);
  camera.aspect = view.w / view.h; camera.updateProjectionMatrix();
  layoutMenuCam();
}
// 转屏时 iOS 的尺寸会分几次才更新到位：立刻量一次，之后再补量几次；画布尺寸一变也重新量
addEventListener("resize", () => resize());
addEventListener("orientationchange", () => [0, 120, 300, 600, 1000].forEach((ms) => setTimeout(() => resize(), ms)));
window.visualViewport?.addEventListener("resize", () => resize());
if (window.ResizeObserver) new ResizeObserver(() => resize()).observe(canvas);
document.addEventListener("visibilitychange", () => { if (document.hidden) { pauseGame(); Audio.suspend(true); } else if (state !== "paused") Audio.suspend(false); });
addEventListener("pointerdown", () => Audio.unlock(), { passive: true });
addEventListener("keydown", () => Audio.unlock(), { passive: true });
Audio.setVol(S.sfx, S.music);

/* ============ 主循环 ============ */
let last = performance.now(), mt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (state === "play") {
    if (consume("pause")) pauseGame();
    else game.update(dt);
    sky.position.copy(camera.position);
    if (game.running) renderer.render(scene, camera);
  } else if (state === "paused") {
    if (consume("pause")) resumeGame();
    renderer.render(scene, camera);
  } else if (state === "home" || state === "result" || (state === "loading" && !game.running)) {
    mt += dt;
    menu.dog.rotation.y = Math.sin(mt * 0.6) * 0.5 + 0.4;
    const hop = Math.max(0, Math.sin(mt * 2.2));
    menu.dog.position.y = hop * hop * 0.35;
    animDog(menu.dog, { t: mt, ground: hop < 0.05, air: Math.cos(mt * 2.2), bark: Math.max(0, Math.sin(mt * 1.1) - 0.9) * 10 });
    menu.bones.forEach((b, i) => { b.rotation.y += dt * 2; b.position.y = 1.3 + i * 0.35 + Math.sin(mt * 2 + i) * 0.1; });
    renderer.setClearColor(themeNow() === "dark" ? 0x1a1640 : 0xbfe6ff, 0);
    renderer.setClearAlpha(0);
    renderer.render(menu.scene, menu.cam);
  }
}

/* ============ 启动 ============ */
renderer.setClearColor(0x000000, 0);
applyTheme();
layoutMenuCam();
resize();
Sync.init();
Sync.requestPersist();
drawSyncState();
requestAnimationFrame(frame);
setTimeout(() => {
  if (state !== "loading" || game.running) return;
  goHome();
  if (!store.seenHelp) show("help");
}, 60);
if ("serviceWorker" in navigator && location.protocol !== "file:") addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
