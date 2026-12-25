// 关卡构建：把字符地图解析成碰撞网格 + 合并后的地形网格 + 各种可交互物体 + 主题背景
import * as THREE from "three";
import { MAP_H } from "./data.js";
import { G, toon, addOutline, outlineMat, roundBox, makeBone, makeStar, makeHeart, makeFlag, makeSpring } from "./models.js";

export const T = { EMPTY: 0, SOLID: 1, ONEWAY: 2, BRICK: 3, BOX: 4, SPIKE: 5, USED: 6 };

function rngOf(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// 合并几何体（只保留位置和法线），一种材质一次绘制
function mergeGeos(items) {
  let nv = 0, ni = 0;
  for (const it of items) { nv += it.g.attributes.position.count; ni += it.g.index ? it.g.index.count : it.g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let ov = 0, oi = 0;
  for (const { g, m } of items) {
    const p = g.attributes.position, n = g.attributes.normal;
    nm.getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); pos[(ov + i) * 3] = v.x; pos[(ov + i) * 3 + 1] = v.y; pos[(ov + i) * 3 + 2] = v.z;
      v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); nor[(ov + i) * 3] = v.x; nor[(ov + i) * 3 + 1] = v.y; nor[(ov + i) * 3 + 2] = v.z;
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[oi + i] = g.index.getX(i) + ov;
    else for (let i = 0; i < p.count; i++) idx[oi + i] = i + ov;
    ov += p.count; oi += g.index ? g.index.count : p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}
class Batch {
  constructor() { this.groups = new Map(); this.o = new THREE.Object3D(); }
  add(geo, color, x, y, z, sx = 1, sy = sx, sz = sx, line = 1, ry = 0, rz = 0) {
    const key = color + "|" + line;
    let l = this.groups.get(key); if (!l) this.groups.set(key, (l = []));
    const o = this.o; o.position.set(x, y, z); o.rotation.set(0, ry, rz); o.scale.set(sx, sy, sz); o.updateMatrix();
    l.push({ g: typeof geo === "string" ? G[geo] : geo, m: o.matrix.clone() });
  }
  build(parent) {
    for (const [key, list] of this.groups) {
      const [color, line] = key.split("|");
      for (let i = 0; i < list.length; i += 400) {
        const geo = mergeGeos(list.slice(i, i + 400));
        const m = new THREE.Mesh(geo, toon(+color));
        if (+line) { const o = new THREE.Mesh(geo, outlineMat(+line)); o.userData.isOutline = true; m.add(o); }
        parent.add(m);
      }
    }
  }
}
const rbCache = new Map();
const rb = (w, h, d, r = 0.2) => { const k = [w, h, d, r].map((v) => v.toFixed(2)).join("|"); let g = rbCache.get(k); if (!g) rbCache.set(k, (g = roundBox(w, h, d, Math.min(r, w * 0.4, h * 0.4), 2))); return g; };

// 道具箱正面的「?」
let qTex = null;
function questionTex() {
  if (qTex) return qTex;
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.font = "900 104px 'Arial Black', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.lineWidth = 14; g.strokeStyle = "#5a3a10"; g.strokeText("?", 64, 70); g.fillStyle = "#fff8e0"; g.fillText("?", 64, 70);
  qTex = new THREE.CanvasTexture(c); qTex.colorSpace = THREE.SRGBColorSpace;
  return qTex;
}

const THEME = {
  land: { body: 0xc98a52, body2: 0xb37442, cap: 0x7ad85a, plank: 0xe8b070, spike: 0xe6e8f4 },
  sea:  { body: 0xb87a46, body2: 0x9a6236, cap: 0xe8b878, plank: 0xe8b878, spike: 0xdfe6f4 },
  sky:  { body: 0xf6f2ff, body2: 0xe8e0ff, cap: 0xffffff, plank: 0xffffff, spike: 0xfff0a0 },
  deep: { body: 0xd9b878, body2: 0xc9a868, cap: 0xf6e0a8, plank: 0xff8aa8, spike: 0x9a6ad8 },
};

export function buildLevel(level) {
  const rows = level.map, W = rows[0].length, H = MAP_H;
  const grid = new Uint8Array(W * H);
  const theme = { land: "land", sea: "sea", sky: "sky", deep: "deep" }[level.id] || "land";
  const C = THEME[theme];
  const rnd = rngOf(level.id.length * 7919 + W);
  const out = { W, H, grid, theme, start: { x: 2, y: 2 }, pickups: [], bricks: new Map(), springs: [], movers: [], checkpoints: [], spawns: [], arena: null, goal: null, group: new THREE.Group() };
  const at = (i, j) => (i < 0 || i >= W || j < 0 || j >= H ? 0 : grid[j * W + i]);
  let starN = 0;
  // 解析
  for (let r = 0; r < H; r++) for (let i = 0; i < W; i++) {
    const ch = rows[r][i], j = H - 1 - r, k = j * W + i;
    switch (ch) {
      case "#": grid[k] = T.SOLID; break;
      case "=": grid[k] = T.ONEWAY; break;
      case "B": grid[k] = T.BRICK; break;
      case "?": grid[k] = T.BOX; break;
      case "^": grid[k] = T.SPIKE; break;
      case "P": out.start = { x: i + 0.5, y: j }; break;
      case "o": out.pickups.push({ kind: "bone", x: i + 0.5, y: j + 0.5 }); break;
      case "*": out.pickups.push({ kind: "star", x: i + 0.5, y: j + 0.5, id: `${level.id}-${++starN}` }); break;
      case "h": out.pickups.push({ kind: "heart", x: i + 0.5, y: j + 0.5 }); break;
      case "C": out.checkpoints.push({ x: i + 0.5, y: j, on: false }); break;
      case "S": out.springs.push({ x: i + 0.5, y: j, t: 0 }); break;
      case "M": out.movers.push({ kind: "h", x0: i + 0.5, y0: j + 1, w: 2.6, range: 3, ph: rnd() * 6 }); break;
      case "V": out.movers.push({ kind: "v", x0: i + 0.5, y0: j + 1, w: 2.6, range: 2.5, ph: rnd() * 6 }); break;
      case "F": out.movers.push({ kind: "f", x0: i + 0.5, y0: j + 1, w: 1.8 }); break;
      case "e": case "f": case "s": case "j": out.spawns.push({ type: level.enemies[ch], x: i + 0.5, y: j }); break;
      case "K": out.arena = { x0: i, x1: i + 28, y: j }; break;
      case "G": out.goal = { x: i + 0.5, y: j }; break;
    }
  }
  const g = out.group, B = new Batch();
  const D = 3; // 地形厚度（z 方向）
  // ---------- 实心地形：贪心合并成矩形 ----------
  const used = new Uint8Array(W * H);
  const isS = (i, j) => at(i, j) === T.SOLID;
  for (let j = H - 1; j >= 0; j--) for (let i = 0; i < W; i++) {
    if (!isS(i, j) || used[j * W + i]) continue;
    let i1 = i; while (i1 + 1 < W && isS(i1 + 1, j) && !used[j * W + i1 + 1]) i1++;
    let j0 = j; while (j0 - 1 >= 0) { let ok = true; for (let x = i; x <= i1; x++) if (!isS(x, j0 - 1) || used[(j0 - 1) * W + x]) { ok = false; break; } if (!ok) break; j0--; }
    for (let y = j0; y <= j; y++) for (let x = i; x <= i1; x++) used[y * W + x] = 1;
    const w = i1 - i + 1, h = j - j0 + 1;
    const bottomOpen = j0 === 0 ? 1.5 : 0; // 最下面一层往下多画一点，避免看到地图底边
    B.add(rb(w, h + bottomOpen, D, 0.22), (i + j) % 2 ? C.body : C.body2, i + w / 2, j0 + h / 2 - bottomOpen / 2, 0, 1, 1, 1, 1.1);
    if (theme === "sea") for (let x = i + 0.5; x < i1 + 1; x += 3) B.add("cyl", 0x7a5232, x, j0 - 1.2, D / 2 - 0.2, 0.36, 3, 0.36, 0.8); // 木桩
  }
  // 顶面：草皮 / 木板 / 云朵
  for (let j = 0; j < H; j++) {
    let i = 0;
    while (i < W) {
      if (!(isS(i, j) && !isS(i, j + 1) && at(i, j + 1) !== T.SPIKE)) { i++; continue; }
      let i1 = i; while (i1 + 1 < W && isS(i1 + 1, j) && !isS(i1 + 1, j + 1) && at(i1 + 1, j + 1) !== T.SPIKE) i1++;
      const w = i1 - i + 1;
      if (theme === "sky") {
        for (let x = i + 0.4; x < i1 + 1; x += 0.8) B.add("sph", C.cap, x, j + 0.92, rnd() * 0.6 - 0.3, 0.9 + rnd() * 0.3, 0.55, 3.2, 0);
        for (let x = i + 0.6; x < i1 + 1; x += 1.3) B.add("sph", C.cap, x, j + 0.9, D / 2, 0.9, 0.7, 0.8, 1); // 正面的云朵边
      } else {
        B.add(rb(w + 0.16, 0.34, D + 0.16, 0.14), C.cap, i + w / 2, j + 0.9, 0, 1, 1, 1, 1);
        if (theme === "land") for (let x = i + 0.3; x < i1 + 1; x += 0.7 + rnd() * 0.6) B.add("cone", 0x5ec24a, x, j + 1.12, D / 2 + 0.02 - rnd() * 0.3, 0.16, 0.3, 0.16, 0); // 小草
        if (theme === "sea") for (let x = i + 1; x < i1 + 1; x += 1) B.add(rb(0.05, 0.36, D + 0.18, 0.02), 0xb07a46, x, j + 0.9, 0, 1, 1, 1, 0); // 木板缝
        // 海底：沙地上的小珊瑚、海草、贝壳
        if (theme === "deep") for (let x = i + 0.4; x < i1 + 1; x += 0.9 + rnd() * 1.2) {
          const r = rnd();
          if (r < 0.35) B.add("sph", [0xff7aa8, 0xffb03a, 0xb08aff][(rnd() * 3) | 0], x, j + 1.12, D / 2 - 0.2 - rnd() * 0.5, 0.26, 0.26, 0.26, 0.6);
          else if (r < 0.6) B.add("cone", 0x5ac88a, x, j + 1.25, D / 2 - 0.3 - rnd() * 0.8, 0.14, 0.5, 0.14, 0.6);
          else if (r < 0.75) B.add("sph", 0xfff6e6, x, j + 1.05, D / 2 - 0.1, 0.3, 0.1, 0.24, 0.6);
        }
      }
      i = i1 + 1;
    }
  }
  // 单向平台
  for (let j = 0; j < H; j++) {
    let i = 0;
    while (i < W) {
      if (at(i, j) !== T.ONEWAY) { i++; continue; }
      let i1 = i; while (i1 + 1 < W && at(i1 + 1, j) === T.ONEWAY) i1++;
      const w = i1 - i + 1;
      if (theme === "sky") for (let x = i + 0.35; x < i1 + 1; x += 0.65) B.add("sph", 0xffffff, x, j + 0.82, 0, 0.85, 0.42, 1.6, 1);
      else { B.add(rb(w, 0.32, 1.8, 0.12), C.plank, i + w / 2, j + 0.84, 0, 1, 1, 1, 1); B.add("cyl", 0x9a6a3e, i + 0.4, j + 0.4, 0.6, 0.1, 0.8, 0.1, 0); B.add("cyl", 0x9a6a3e, i1 + 0.6, j + 0.4, 0.6, 0.1, 0.8, 0.1, 0); }
      i = i1 + 1;
    }
  }
  // 尖刺
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (at(i, j) === T.SPIKE) {
    for (const dx of [0.2, 0.5, 0.8]) B.add("cone", C.spike, i + dx, j + 0.28, 0.4 - dx * 0.6, 0.26, 0.56, 0.26, 0.7);
    B.add(rb(1, 0.15, 1.6, 0.05), 0x8a8aa0, i + 0.5, j + 0.06, 0, 1, 1, 1, 0);
  }
  B.build(g);
  // ---------- 砖块 / 道具箱（会变，单独做网格） ----------
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const v = at(i, j);
    if (v !== T.BRICK && v !== T.BOX) continue;
    const m = new THREE.Mesh(rb(0.96, 0.96, 0.96, 0.14), toon(v === T.BRICK ? 0xe8763a : 0xffc93a));
    addOutline(m, 1);
    m.position.set(i + 0.5, j + 0.5, 0);
    if (v === T.BRICK) for (const [y, w] of [[0.16, 0.98], [-0.16, 0.98]]) { const l = new THREE.Mesh(G.box, toon(0xb8562a)); l.scale.set(w, 0.05, 0.02); l.position.set(0, y, 0.49); m.add(l); }
    else { const q = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), new THREE.MeshBasicMaterial({ map: questionTex(), transparent: true })); q.position.z = 0.5; m.add(q); m.userData.q = q; }
    g.add(m);
    out.bricks.set(j * W + i, { mesh: m, i, j, kind: v, bump: 0 });
  }
  // ---------- 可交互物体的模型 ----------
  for (const p of out.pickups) {
    p.mesh = p.kind === "bone" ? makeBone(0.9) : p.kind === "star" ? makeStar() : makeHeart();
    p.mesh.position.set(p.x, p.y, 0);
    g.add(p.mesh);
  }
  for (const c of out.checkpoints) { c.mesh = makeFlag(0x9a9ab8); c.mesh.position.set(c.x, c.y, -0.6); g.add(c.mesh); }
  for (const s of out.springs) { s.mesh = makeSpring(); s.mesh.position.set(s.x, s.y, 0); g.add(s.mesh); }
  for (const m of out.movers) {
    let mesh;
    if (theme === "sky" || m.kind === "f") {
      mesh = new THREE.Group();
      const col = m.kind === "f" ? 0xffe0f0 : 0xffffff;
      for (let x = -m.w / 2 + 0.35; x <= m.w / 2 - 0.3; x += 0.55) { const s = new THREE.Mesh(G.sph, toon(col)); s.scale.set(0.8, 0.5, 1.4); s.position.set(x, -0.2, 0); addOutline(s, 1); mesh.add(s); }
    } else {
      mesh = new THREE.Mesh(rb(m.w, 0.4, 1.8, 0.14), toon(theme === "sea" ? 0xd8a060 : theme === "deep" ? 0xff8aa8 : 0x8ad0ff));
      addOutline(mesh, 1);
      mesh.position.y = 0;
      const inner = new THREE.Group(); inner.add(mesh); mesh.position.y = -0.2; mesh = inner;
      if (theme === "sea") for (const x of [-0.9, 0, 0.9]) { const b = new THREE.Mesh(G.cyl, toon(0xff7a5a)); b.scale.set(0.3, 0.3, 0.3); b.rotation.x = Math.PI / 2; b.position.set(x, -0.45, 0.6); addOutline(b, 0.6); inner.add(b); }
    }
    m.mesh = mesh; m.x = m.x0; m.y = m.y0; m.vx = 0; m.vy = 0; m.state = 0; m.t = 0;
    mesh.position.set(m.x, m.y, 0);
    g.add(mesh);
  }
  if (out.arena) out.checkpoints.push({ x: out.arena.x0 + 1.5, y: out.arena.y, on: false, hidden: true });
  buildBackdrop(out, level, rnd);
  return out;
}

/* ---------- 背景：中景装饰 + 远景 + 天空 ---------- */
function buildBackdrop(out, level, rnd) {
  const g = out.group, W = out.W, theme = out.theme, B = new Batch(), Far = new Batch();
  const groundTop = (x) => { const i = Math.floor(x); for (let j = out.H - 1; j >= 0; j--) if (out.grid[j * W + i] === T.SOLID) return j + 1; return null; };
  out.animated = [];
  if (theme === "land") {
    for (let x = -10; x < W + 20; x += 2.2 + rnd() * 2.5) {
      const z = -3 - rnd() * 5, y = groundTop(Math.max(0, Math.min(W - 1, x))) ?? 2, s = 0.8 + rnd() * 0.7;
      const r = rnd();
      if (r < 0.45) { B.add("cyl", 0x9a6232, x, y + 1.0 * s, z, 0.36 * s, 2 * s, 0.36 * s, 1); B.add("sph", rnd() < 0.5 ? 0x5ec24a : 0x7ad85a, x, y + 2.4 * s, z, 2.2 * s, 1.9 * s, 2.2 * s, 1.2); B.add("sph", 0x8ae46a, x + 0.4 * s, y + 3.0 * s, z + 0.3, 1.2 * s, 1.0 * s, 1.2 * s, 0); }
      else if (r < 0.75) B.add("sph", 0x5ec24a, x, y + 0.35, z, 1.6 * s, 0.9 * s, 1.2 * s, 1);
      else { for (let k = 0; k < 4; k++) B.add("sph", [0xff7ab0, 0xffd23a, 0xffffff, 0xb08aff][k], x + k * 0.3, y + 0.25, z + 1 + rnd(), 0.28, 0.28, 0.28, 0.6); }
    }
    // 风车
    for (let x = 20; x < W; x += 55) {
      const z = -9, y = groundTop(x) ?? 2;
      B.add("cyl", 0xfff2e0, x, y + 3, z, 1.4, 6, 1.4, 1.2); B.add("cone", 0xff6a5a, x, y + 6.7, z, 1.9, 1.6, 1.9, 1.2);
      const blades = new THREE.Group(); blades.position.set(x, y + 5.6, z + 0.9);
      for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(rb(0.5, 3.2, 0.1, 0.08), toon(0xffffff)); b.position.y = 1.6; const p = new THREE.Group(); p.rotation.z = (k * Math.PI) / 2; p.add(b); addOutline(b, 0.8); blades.add(p); }
      g.add(blades); out.animated.push({ obj: blades, spin: 0.8 });
    }
    for (let i = 0; i < 26; i++) { const x = -40 + i * (W + 80) / 26 + rnd() * 6, s = 14 + rnd() * 16; Far.add("sph", i % 2 ? 0x8fdc7a : 0x7acf6a, x, -s * 0.25, -45 - rnd() * 20, s * 1.6, s, s, 0); }
    for (let i = 0; i < 10; i++) { const x = -40 + i * (W + 80) / 10, s = 22 + rnd() * 18; Far.add("cone", 0x9ab8e8, x, s * 0.4, -95, s * 1.4, s * 1.2, s, 0); Far.add("cone", 0xffffff, x, s * 0.82, -94, s * 0.5, s * 0.38, s * 0.36, 0); }
  } else if (theme === "deep") {
    // 海面在头顶：从下往上看的一层亮光
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(W + 200, 160), new THREE.MeshBasicMaterial({ color: 0x9af0ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    surf.rotation.x = Math.PI / 2; surf.position.set(W / 2, 17, -40); g.add(surf);
    // 斜着照下来的光柱
    for (let x = -10; x < W + 20; x += 9 + rnd() * 8) {
      const ray = new THREE.Mesh(new THREE.PlaneGeometry(2 + rnd() * 3, 40), new THREE.MeshBasicMaterial({ color: 0xcffaff, transparent: true, opacity: 0.08 + rnd() * 0.06, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      ray.position.set(x, 4, -6 - rnd() * 14); ray.rotation.z = 0.35; g.add(ray);
    }
    // 中景：海带（会摆）、珊瑚、礁石、海葵
    for (let x = -10; x < W + 20; x += 2 + rnd() * 3) {
      const z = -3 - rnd() * 6, y = groundTop(Math.max(0, Math.min(W - 1, x))) ?? 0, s = 0.8 + rnd() * 0.7, r = rnd();
      if (r < 0.3) {
        const kelp = new THREE.Group(); kelp.position.set(x, y, z);
        const n = 4 + ((rnd() * 4) | 0);
        for (let k = 0; k < n; k++) { const m = new THREE.Mesh(G.cap, toon(k % 2 ? 0x3ab87a : 0x4ad08a)); m.scale.set(0.22 * s, 0.4 * s, 0.1); m.position.set(Math.sin(k) * 0.1, (k + 0.5) * 0.8 * s, 0); m.rotation.z = Math.sin(k * 1.7) * 0.3; addOutline(m, 0.6); kelp.add(m); }
        g.add(kelp); out.animated.push({ obj: kelp, sway: 0.12, f: 1 + rnd(), ph: rnd() * 6 });
      } else if (r < 0.6) {
        const col = [0xff7aa8, 0xffa84a, 0xb08aff, 0xff6a6a][(rnd() * 4) | 0];
        for (let k = 0; k < 4; k++) B.add("cap", col, x + (k - 1.5) * 0.35 * s, y + 0.6 * s + (k % 2) * 0.3, z, 0.18 * s, (0.4 + (k % 3) * 0.2) * s, 0.18 * s, 1, 0, (k - 1.5) * 0.35);
      } else if (r < 0.8) B.add("sph", 0x6a7aa8, x, y + 0.3, z, 1.6 * s, 1.0 * s, 1.3 * s, 1);
      else { B.add("sph", 0xff9ad8, x, y + 0.2, z, 0.6 * s, 0.4 * s, 0.6 * s, 0.8); B.add("cone", 0xffe0f0, x, y + 0.55, z, 0.2, 0.4, 0.2, 0.6); }
    }
    // 远景：沉船、礁石山
    for (let x = 40; x < W; x += 90) { Far.add(rb(18, 5, 6, 1.2), 0x6a5a7a, x, -1, -45, 1, 1, 1, 0, 0, -0.12); Far.add("cyl", 0x5a4a6a, x - 2, 6, -45, 0.6, 12, 0.6, 0, 0, 0.3); Far.add(rb(8, 3, 5, 0.8), 0x7a6a8a, x + 5, 3.5, -45, 1, 1, 1, 0, 0, -0.12); }
    for (let i = 0; i < 16; i++) { const x = -40 + i * (W + 80) / 16 + rnd() * 10, s = 10 + rnd() * 12; Far.add("sph", i % 2 ? 0x2a6a9a : 0x3a7aaa, x, -s * 0.3, -70 - rnd() * 20, s * 1.6, s, s, 0); }
    // 鱼群：来回游
    for (let k = 0; k < 6; k++) {
      const school = new THREE.Group(), col = [0xffd23a, 0xff8a5a, 0x8ae8ff][k % 3];
      for (let n = 0; n < 7; n++) { const f = new THREE.Mesh(G.sph, toon(col)); f.scale.set(0.5, 0.24, 0.16); f.position.set((n % 4) * 0.7 + rnd() * 0.3, Math.floor(n / 4) * 0.5 + rnd() * 0.3, rnd()); addOutline(f, 0.5); school.add(f); }
      school.position.set(rnd() * W, 5 + rnd() * 7, -5 - rnd() * 8);
      g.add(school); out.animated.push({ obj: school, swim: 0.8 + rnd() * 0.8, x0: school.position.x, ph: rnd() * 6 });
    }
  } else if (theme === "sea") {
    // 水面
    const wGeo = new THREE.PlaneGeometry(W + 200, 140, 120, 40); wGeo.rotateX(-Math.PI / 2);
    const wm = new THREE.MeshToonMaterial({ color: 0x3ab0ff, gradientMap: toon(0).gradientMap, transparent: true, opacity: 0.94 });
    const wu = { value: 0 };
    wm.onBeforeCompile = (sh) => { sh.uniforms.uT = wu; sh.vertexShader = "uniform float uT;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed.y += sin(position.x * 0.6 + uT * 1.6) * 0.12 + cos(position.z * 0.5 + uT * 1.2) * 0.08;"); };
    const water = new THREE.Mesh(wGeo, wm); water.position.set(W / 2, 0.35, -50); g.add(water);
    out.water = { mesh: water, u: wu };
    // 白色浪花条
    for (let x = 0; x < W; x += 1.6) B.add("sph", 0xffffff, x + rnd(), 0.42, 1.8 + rnd() * 0.4, 0.8, 0.06, 0.18, 0);
    for (let x = -10; x < W + 20; x += 6 + rnd() * 6) {
      const z = -6 - rnd() * 6, r = rnd();
      if (r < 0.5) { // 椰子树小岛
        B.add("sph", 0xffe2a0, x, 0.2, z, 4, 1.2, 2.6, 1);
        B.add("cyl", 0xb8844a, x + 0.3, 2.2, z, 0.3, 4, 0.3, 1, 0, 0.12);
        for (let k = 0; k < 5; k++) B.add("sph", 0x4ac85a, x + 0.55 + Math.cos(k * 1.25) * 0.9, 4.2 + Math.sin(k * 1.25) * 0.2, z + Math.sin(k * 1.25) * 0.9, 1.8, 0.24, 0.7, 1, k * 1.25);
      } else if (r < 0.7) { // 小船
        B.add(rb(3, 0.9, 1.4, 0.3), rnd() < 0.5 ? 0xff6a5a : 0xffffff, x, 0.5, z, 1, 1, 1, 1); B.add("cyl", 0xf4f0e8, x, 2.2, z, 0.12, 3, 0.12, 0.8); B.add("cone", 0xffffff, x + 0.6, 2.4, z, 1.2, 2.2, 0.08, 0.8);
      } else B.add("sph", 0x9aa0b0, x, 0.3, z, 1.4, 0.8, 1.2, 1);
    }
    // 灯塔
    for (let x = 30; x < W; x += 70) { const z = -14; B.add("sph", 0xb8b0a0, x, 0, z, 6, 2, 4, 1); B.add("cyl", 0xffffff, x, 4, z, 1.6, 8, 1.6, 1.2); for (let k = 0; k < 3; k++) B.add("cyl", 0xff5a5a, x, 1.6 + k * 2.4, z, 1.65, 0.6, 1.65, 0); B.add("cyl", 0xffe86a, x, 8.4, z, 1.1, 0.8, 1.1, 1); B.add("cone", 0xff5a5a, x, 9.4, z, 1.6, 1.2, 1.6, 1); }
    for (let i = 0; i < 14; i++) { const x = -40 + i * (W + 80) / 14 + rnd() * 10, s = 8 + rnd() * 10; Far.add("sph", 0x7ac8a0, x, -s * 0.2, -80 - rnd() * 20, s * 2, s * 0.7, s, 0); }
  } else {
    // 云海
    for (let x = -30; x < W + 40; x += 5) Far.add("sph", rnd() < 0.5 ? 0xffffff : 0xfff0fa, x + rnd() * 3, -5 - rnd() * 1.5, -4 - rnd() * 20, 10 + rnd() * 6, 3.5, 8, 0);
    for (let x = -10; x < W + 20; x += 7 + rnd() * 6) {
      const z = -8 - rnd() * 8, y = 3 + rnd() * 8, s = 0.8 + rnd() * 0.8;
      if (rnd() < 0.5) { // 漂浮小岛
        B.add("sph", 0x8ae46a, x, y, z, 3.6 * s, 0.8 * s, 2.6 * s, 1); B.add("cone", 0xb08a6a, x, y - 1.4 * s, z, 3 * s, 2.6 * s, 2.2 * s, 1, 0, Math.PI);
        B.add("cyl", 0x9a6232, x + 0.4, y + 0.9 * s, z, 0.2 * s, 1.4 * s, 0.2 * s, 0.8); B.add("sph", 0xff9ac8, x + 0.4, y + 1.9 * s, z, 1.3 * s, 1.1 * s, 1.3 * s, 1);
      } else { // 白色石柱
        B.add("cyl", 0xffffff, x, y, z, 0.8 * s, 3.5 * s, 0.8 * s, 1); B.add(rb(1.4 * s, 0.3, 1.4 * s), 0xe8e0ff, x, y + 1.85 * s, z, 1, 1, 1, 1);
      }
    }
    // 彩虹
    for (let x = 40; x < W; x += 80) for (let k = 0; k < 6; k++) { const t = new THREE.Mesh(new THREE.TorusGeometry(14 - k * 0.7, 0.36, 8, 48, Math.PI), toon([0xff6a8a, 0xffa84a, 0xffe85a, 0x7ae87a, 0x6ab8ff, 0xb08aff][k], { transparent: true, opacity: 0.8 })); t.position.set(x, -2, -40); g.add(t); }
    for (let i = 0; i < 8; i++) { const x = -30 + i * (W + 60) / 8, s = 6 + rnd() * 5; Far.add("cyl", 0xfff6ff, x, 6 + s, -90, s * 0.6, s * 3, s * 0.6, 0); Far.add("cone", 0xff9ac8, x, 6 + s * 2.8, -90, s * 0.9, s * 1.2, s * 0.9, 0); }
  }
  B.build(g); Far.build(g);
  // 天上的卡通云（慢慢飘）
  const clouds = new THREE.Group();
  for (let i = 0; i < 18; i++) {
    const c = new THREE.Group(), s = 1.5 + rnd() * 2;
    for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(G.sph, toon(0xffffff, { basic: true, transparent: true, opacity: 0.95 })); m.scale.set(s * (1.4 - k * 0.15), s * 0.9, s); m.position.set((k - 1.5) * s * 0.8, k % 2 ? s * 0.35 : 0, 0); c.add(m); }
    c.position.set(-20 + rnd() * (W + 60), 10 + rnd() * 9, -30 - rnd() * 30);
    c.userData.drift = 0.3 + rnd() * 0.5;
    clouds.add(c);
  }
  g.add(clouds);
  out.clouds = clouds;
}

export function updateLevel(lv, t, dt) {
  if (lv.water) lv.water.u.value = t;
  for (const a of lv.animated) {
    if (a.spin) a.obj.rotation.z += a.spin * dt;
    else if (a.sway) a.obj.rotation.z = Math.sin(t * a.f + a.ph) * a.sway;
    else if (a.swim) { const k = t * 0.15 * a.swim + a.ph; a.obj.position.x = a.x0 + Math.sin(k) * 25; a.obj.rotation.y = Math.cos(k) > 0 ? 0 : Math.PI; }
  }
  for (const c of lv.clouds.children) { c.position.x += c.userData.drift * dt; if (c.position.x > lv.W + 40) c.position.x = -30; }
}
export function disposeLevel(lv) {
  const keep = new Set([...Object.values(G), ...rbCache.values()]);
  lv.group.traverse((o) => { if (o.isMesh && !keep.has(o.geometry)) o.geometry.dispose(); });
  lv.group.parent?.remove(lv.group);
}
