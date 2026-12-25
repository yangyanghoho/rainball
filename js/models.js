// 动漫风格模型：三阶卡通光照（MeshToonMaterial）+ 描边（法线外扩的背面）+ 大眼睛高光
// 所有角色面朝 +Z 建模，游戏里转到 ±X 并微微朝向镜头
import * as THREE from "three";

/* ---------- 卡通光照 ---------- */
const GRAD = (() => {
  const t = new THREE.DataTexture(new Uint8Array([105, 185, 255]), 3, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
})();
const MATS = new Map();
export function toon(color, opts) {
  const key = color + (opts ? JSON.stringify(opts) : "");
  let m = MATS.get(key);
  if (!m) {
    if (opts && opts.basic) { const { basic, ...o } = opts; m = new THREE.MeshBasicMaterial({ color, ...o }); }
    else m = new THREE.MeshToonMaterial({ color, gradientMap: GRAD, ...(opts || {}) });
    m.userData.cached = true;
    MATS.set(key, m);
  }
  return m;
}
// 描边：沿视空间法线外扩，宽度随距离放大，屏幕上粗细基本一致
const OUTS = new Map();
export const OUTLINE = 0x2a2140;
export function outlineMat(w = 1, color = OUTLINE) {
  const key = w + "|" + color;
  let m = OUTS.get(key);
  if (!m) {
    m = new THREE.ShaderMaterial({
      uniforms: { uW: { value: 0.0042 * w }, uC: { value: new THREE.Color(color) } },
      side: THREE.BackSide,
      vertexShader: [
        "uniform float uW;",
        "void main() {",
        "  vec4 p = vec4(position, 1.0); vec3 n = normal;",
        "  #ifdef USE_INSTANCING",
        "  p = instanceMatrix * p; n = mat3(instanceMatrix) * n;",
        "  #endif",
        "  vec4 mv = modelViewMatrix * p;",
        "  vec3 vn = normalize(normalMatrix * n);",
        "  mv.xyz += vn * uW * max(2.0, -mv.z);",
        "  gl_Position = projectionMatrix * mv;",
        "}",
      ].join("\n"),
      fragmentShader: "uniform vec3 uC;\nvoid main() { gl_FragColor = vec4(uC, 1.0);\n#include <colorspace_fragment>\n}",
    });
    m.userData.outline = true;
    OUTS.set(key, m);
  }
  return m;
}
export function addOutline(mesh, w = 1) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat(w));
  o.userData.isOutline = true;
  mesh.add(o);
  return o;
}

/* ---------- 圆滑几何体 ---------- */
export function roundBox(w, h, d, r, k = 2) {
  const s = 2 * k + 1;
  const g = new THREE.BoxGeometry(1, 1, 1, s, s, s);
  const p = g.attributes.position, n = g.attributes.normal;
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const rr = Math.max(0, Math.min(r, hx * 0.98, hy * 0.98, hz * 0.98));
  const map = (u, hh) => {
    const j = Math.round((u + 0.5) * s);
    if (j <= k) return -(hh - rr) - rr * Math.cos((j / k) * Math.PI / 2);
    return hh - rr + rr * Math.cos(((s - j) / k) * Math.PI / 2);
  };
  for (let i = 0; i < p.count; i++) {
    const x = map(p.getX(i), hx), y = map(p.getY(i), hy), z = map(p.getZ(i), hz);
    const cx = Math.max(-(hx - rr), Math.min(hx - rr, x)), cy = Math.max(-(hy - rr), Math.min(hy - rr, y)), cz = Math.max(-(hz - rr), Math.min(hz - rr, z));
    let dx = x - cx, dy = y - cy, dz = z - cz;
    const l = Math.hypot(dx, dy, dz);
    if (l > 1e-6 && rr > 0) { dx /= l; dy /= l; dz /= l; p.setXYZ(i, cx + dx * rr, cy + dy * rr, cz + dz * rr); n.setXYZ(i, dx, dy, dz); }
    else p.setXYZ(i, x, y, z);
  }
  // 合并重复顶点，法线才连续（描边不会在棱角处裂开）
  g.deleteAttribute("uv");
  return mergeVerts(g);
}
function mergeVerts(g) {
  const p = g.attributes.position, n = g.attributes.normal, idx = g.index;
  const map = new Map(), pos = [], nor = [], remap = new Int32Array(p.count);
  for (let i = 0; i < p.count; i++) {
    const key = Math.round(p.getX(i) * 1e4) + "," + Math.round(p.getY(i) * 1e4) + "," + Math.round(p.getZ(i) * 1e4);
    let j = map.get(key);
    if (j === undefined) { j = pos.length / 3; map.set(key, j); pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    remap[i] = j;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  const ix = []; for (let i = 0; i < idx.count; i++) ix.push(remap[idx.getX(i)]);
  out.setIndex(ix);
  return out;
}
function lathe(pts, seg) { return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg); }
function arcPts(out, cx, cy, r, a0, a1, n = 4) { for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } }
function softCone(seg) { const pts = [[0.0001, -0.5]]; arcPts(pts, 0.42, -0.42, 0.08, -Math.PI / 2, 0, 3); arcPts(pts, 0.05, 0.42, 0.06, -0.2, Math.PI / 2, 3); pts.push([0.0001, 0.48]); return lathe(pts, seg); }
function roundCyl(seg, cr = 0.12) { const pts = [[0.0001, -0.5]]; arcPts(pts, 0.5 - cr, -0.5 + cr, cr, -Math.PI / 2, 0); arcPts(pts, 0.5 - cr, 0.5 - cr, cr, 0, Math.PI / 2); pts.push([0.0001, 0.5]); return lathe(pts, seg); }
function starGeo(r1 = 0.5, r2 = 0.24, depth = 0.22) {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? r2 : r1; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 3, curveSegments: 4 });
  g.translate(0, 0, -depth / 2); g.computeVertexNormals();
  return g;
}
function heartGeo() {
  const s = new THREE.Shape();
  s.moveTo(0, -0.42); s.bezierCurveTo(-0.6, 0.02, -0.38, 0.5, 0, 0.22); s.bezierCurveTo(0.38, 0.5, 0.6, 0.02, 0, -0.42);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -0.08); g.computeVertexNormals();
  return g;
}
export const G = {
  sph: new THREE.SphereGeometry(0.5, 24, 16),
  ball: new THREE.SphereGeometry(0.5, 14, 10),
  box: roundBox(1, 1, 1, 0.22),
  cyl: roundCyl(20),
  cone: softCone(16),
  cap: new THREE.CapsuleGeometry(0.5, 1, 6, 16),
  torus: new THREE.TorusGeometry(0.5, 0.12, 10, 28),
  star: starGeo(),
  heart: heartGeo(),
};

/* ---------- 搭积木的小工具 ---------- */
// P(父, 几何, 颜色, 位置, 缩放, 旋转, { line: 描边粗细（0 = 不描边）, basic: 不受光 })
function P(parent, geo, color, pos, scl, rot, o = {}) {
  const { line = 1, ...mo } = o;
  const m = new THREE.Mesh(typeof geo === "string" ? G[geo] : geo, toon(color, Object.keys(mo).length ? mo : undefined));
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (scl) m.scale.set(scl[0], scl[1] ?? scl[0], scl[2] ?? scl[0]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (line) addOutline(m, line);
  parent.add(m);
  return m;
}
const grp = (parent, pos) => { const g = new THREE.Group(); if (pos) g.position.set(pos[0], pos[1], pos[2]); parent.add(g); return g; };
export const FLASH = new THREE.MeshBasicMaterial({ color: 0xffffff });
function finish(root) {
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !o.userData.isOutline) { meshes.push(o); o.userData.mat = o.material; } });
  root.userData.meshes = meshes;
  return root;
}
export function flash(root, on) { for (const m of root.userData.meshes || []) m.material = on ? FLASH : m.userData.mat; }

// 动漫大眼睛：深色眼眶 + 彩色虹膜 + 两个高光；返回 group，scale.y 可以做眨眼
const EYE_D = 0x2a1838, WHITE = 0xffffff;
function animeEye(parent, pos, s, iris = 0x6a4a9a, angry = 0, side = 1) {
  const g = grp(parent, pos);
  P(g, "sph", EYE_D, [0, 0, 0], [s * 0.9, s * 1.25, s * 0.5], null, { line: 0 });
  P(g, "sph", iris, [0, -s * 0.18, s * 0.08], [s * 0.62, s * 0.78, s * 0.42], null, { line: 0 });
  P(g, "sph", WHITE, [-s * 0.18, s * 0.3, s * 0.22], [s * 0.38, s * 0.38, s * 0.2], null, { basic: true, line: 0 });
  P(g, "sph", WHITE, [s * 0.16, -s * 0.28, s * 0.22], [s * 0.16, s * 0.16, s * 0.12], null, { basic: true, line: 0 });
  if (angry) P(g, "box", EYE_D, [0, s * 0.78, s * 0.1], [s * 1.1, s * 0.18, s * 0.2], [0, 0, -side * 0.45 * angry], { line: 0 });
  return g;
}
function blush(parent, pos, s) { P(parent, "sph", 0xff8fb0, pos, [s, s * 0.45, s * 0.3], null, { line: 0, transparent: true, opacity: 0.75 }); }

/* ============ 主角：白色博美「雪球」 ============ */
export function makeDog() {
  const root = new THREE.Group();
  const rig = grp(root);
  const FUR = 0xfdfbff, FUR2 = 0xf0eaf6, PINK = 0xffb6c8;
  const body = grp(rig, [0, 0.42, 0]);
  P(body, "sph", FUR, [0, 0, -0.04], [0.62, 0.54, 0.66], null, { line: 1.2 });
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2; P(body, "sph", FUR, [Math.cos(a) * 0.22, 0.08 + Math.sin(a) * 0.18, 0.22], [0.26, 0.26, 0.22], null, { line: 0 }); } // 蓬蓬的胸毛
  P(body, "torus", 0xff5a6e, [0, 0.12, 0.2], [0.5, 0.5, 0.9], [Math.PI / 2 - 0.4, 0, 0], { line: 0.8 });   // 红围巾
  P(body, "cone", 0xff5a6e, [0.16, -0.02, 0.32], [0.16, 0.26, 0.08], [0.3, 0, -0.6], { line: 0.8 });
  // 头（大一点，Q 版比例）
  const head = grp(body, [0, 0.42, 0.2]);
  P(head, "sph", FUR, [0, 0, 0], [0.74, 0.66, 0.66], null, { line: 1.3 });
  for (const [x, y] of [[0.3, 0.14], [-0.3, 0.14], [0.32, -0.1], [-0.32, -0.1], [0, 0.32], [0.18, 0.3], [-0.18, 0.3]]) P(head, "sph", FUR, [x, y, -0.06], [0.24, 0.24, 0.24], null, { line: 0 });
  P(head, "sph", FUR2, [0, -0.12, 0.24], [0.32, 0.2, 0.26], null, { line: 0.8 });                 // 嘴筒
  P(head, "sph", 0x2a1838, [0, -0.06, 0.37], [0.1, 0.075, 0.07], null, { line: 0 });              // 鼻子
  P(head, "sph", WHITE, [-0.02, -0.04, 0.4], [0.035, 0.025, 0.02], null, { basic: true, line: 0 });
  const mouth = P(head, "sph", 0xd9405a, [0, -0.2, 0.31], [0.1, 0.06, 0.06], null, { line: 0 });  // 张嘴（汪汪时变大）
  mouth.scale.set(0.1, 0.01, 0.06);
  const eyes = [animeEye(head, [0.15, 0.06, 0.29], 0.15, 0x6b4a2a), animeEye(head, [-0.15, 0.06, 0.29], 0.15, 0x6b4a2a)];
  blush(head, [0.25, -0.1, 0.25], 0.11); blush(head, [-0.25, -0.1, 0.25], 0.11);
  const ears = [];
  for (const s of [1, -1]) {
    const e = grp(head, [s * 0.2, 0.3, -0.04]);
    P(e, "cone", FUR, [0, 0.08, 0], [0.18, 0.22, 0.12], [0, 0, -s * 0.3], { line: 1 });
    P(e, "cone", PINK, [0, 0.07, 0.03], [0.09, 0.14, 0.04], [0, 0, -s * 0.3], { line: 0 });
    ears.push(e);
  }
  // 大毛尾巴翻在背上
  const tail = grp(body, [0, 0.16, -0.3]);
  P(tail, "sph", FUR, [0, 0.14, 0.04], [0.42, 0.34, 0.4], null, { line: 1 });
  P(tail, "sph", FUR, [0, 0.26, 0.14], [0.24, 0.22, 0.24], null, { line: 0 });
  // 腿
  const legs = [];
  for (const [x, z] of [[0.16, 0.17], [-0.16, 0.17], [0.16, -0.18], [-0.16, -0.18]]) {
    const pv = grp(rig, [x, 0.24, z]);
    P(pv, "cap", FUR, [0, -0.1, 0], [0.13, 0.08, 0.13], null, { line: 0.9 });
    P(pv, "sph", PINK, [0, -0.21, 0.03], [0.1, 0.05, 0.1], null, { line: 0 });
    legs.push(pv);
  }
  const dog = finish(root);
  dog.userData.parts = { rig, body, head, tail, legs, eyes, ears, mouth };
  return dog;
}
// 主角动画：run 0..1；air：-1 下落 .. 1 上升；flip 二段跳翻转进度；bark 0..1；t 时间
export function animDog(dog, { t, run = 0, air = 0, ground = true, flip = 0, bark = 0, squash = 0 }) {
  const { rig, body, head, tail, legs, eyes, ears, mouth } = dog.userData.parts;
  const f = t * 18;
  if (ground) {
    const sw = Math.sin(f) * 0.9 * run;
    legs[0].rotation.x = sw; legs[3].rotation.x = sw; legs[1].rotation.x = -sw; legs[2].rotation.x = -sw;
    rig.position.y = Math.abs(Math.sin(f)) * 0.08 * run;
    body.rotation.x = 0.1 * run;
  } else {
    // 空中：前腿向前伸，后腿向后蹬
    const k = air > 0 ? 0.9 : -0.4;
    legs[0].rotation.x = legs[1].rotation.x = -k; legs[2].rotation.x = legs[3].rotation.x = k * 0.8;
    rig.position.y = 0;
    body.rotation.x = -air * 0.25;
  }
  rig.rotation.x = flip > 0 ? -flip * Math.PI * 2 : 0;
  // 落地压扁 / 起跳拉长
  const sy = 1 - squash * 0.28 + (ground ? 0 : Math.max(0, air) * 0.08);
  rig.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
  tail.rotation.z = Math.sin(t * (run > 0.2 ? 20 : 10)) * 0.5;
  ears.forEach((e, i) => (e.rotation.z = Math.sin(t * 8 + i) * 0.08 * (1 + run)));
  head.rotation.x = -bark * 0.35 + Math.sin(t * 2.5) * 0.04;
  mouth.scale.set(0.12, 0.01 + bark * 0.09, 0.07);
  // 眨眼：每 3.5 秒一次
  const bl = (t % 3.5) < 0.12 ? 0.12 : 1;
  eyes.forEach((e) => (e.scale.y = bl));
}

/* ============ 小怪 ============ */
const B = {};
function legsPair(r, col, y, spread = 0.18, len = 0.16) {
  const out = [];
  for (const x of [spread, -spread]) { const pv = grp(r, [x, y, 0.04]); P(pv, "cap", col, [0, -len / 2, 0], [0.12, len / 2, 0.14], null, { line: 0.8 }); out.push(pv); }
  return out;
}
B.squirrel = (r) => {
  const c = 0xd9843a, l = 0xffe2bc;
  const body = grp(r, [0, 0.42, 0]);
  P(body, "sph", c, [0, 0, 0], [0.56, 0.6, 0.52], null, { line: 1.1 });
  P(body, "sph", l, [0, -0.05, 0.16], [0.36, 0.42, 0.3], null, { line: 0 });
  const head = grp(body, [0, 0.36, 0.06]);
  P(head, "sph", c, [0, 0, 0], [0.5, 0.44, 0.44], null, { line: 1.1 });
  P(head, "sph", l, [0, -0.08, 0.16], [0.26, 0.18, 0.18], null, { line: 0 });
  for (const s of [1, -1]) P(head, "cone", c, [s * 0.15, 0.24, 0], [0.12, 0.18, 0.1], null, { line: 0.8 });
  animeEye(head, [0.11, 0.04, 0.18], 0.1, 0x3a2a1a, 1, 1); animeEye(head, [-0.11, 0.04, 0.18], 0.1, 0x3a2a1a, 1, -1);
  const tail = grp(body, [0, 0, -0.26]);
  P(tail, "sph", 0xe8964a, [0, 0.3, -0.1], [0.36, 0.62, 0.3], [-0.3, 0, 0], { line: 1 });
  return { body, head, tail, legs: legsPair(r, 0xb86a2a, 0.18) };
};
B.crab = (r) => {
  const c = 0xff5a4a;
  const body = grp(r, [0, 0.36, 0]);
  P(body, "sph", c, [0, 0, 0], [1.0, 0.5, 0.7], null, { line: 1.1 });
  const head = grp(body, [0, 0.18, 0.2]);
  for (const s of [1, -1]) { P(head, "cyl", c, [s * 0.14, 0.12, 0], [0.05, 0.22, 0.05], null, { line: 0 }); animeEye(head, [s * 0.14, 0.26, 0.02], 0.1, 0x3a2a5a, 1, s); }
  const claws = [];
  for (const s of [1, -1]) { const pv = grp(body, [s * 0.5, 0.05, 0.22]); P(pv, "sph", 0xff7a5a, [s * 0.08, 0.04, 0.12], [0.3, 0.24, 0.22], null, { line: 1 }); claws.push(pv); }
  const legs = [];
  for (const s of [1, -1]) for (let i = 0; i < 2; i++) { const pv = grp(r, [s * 0.4, 0.3, -0.1 + i * 0.18]); P(pv, "cap", 0xd9402f, [s * 0.08, -0.12, 0], [0.05, 0.12, 0.05], [0, 0, s * 0.5], { line: 0 }); legs.push(pv); }
  return { body, head, claws, legs };
};
B.sheep = (r) => {
  const body = grp(r, [0, 0.5, 0]);
  P(body, "sph", 0xffffff, [0, 0, 0], [0.9, 0.7, 0.8], null, { line: 1.1 });
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; P(body, "sph", 0xf6f2ff, [Math.cos(a) * 0.32, 0.18 + Math.sin(a) * 0.06, Math.sin(a) * 0.28], [0.34, 0.3, 0.34], null, { line: 0 }); }
  const head = grp(body, [0, 0.08, 0.38]);
  P(head, "sph", 0x5a4a6a, [0, 0, 0], [0.36, 0.34, 0.3], null, { line: 1 });
  for (const s of [1, -1]) P(head, "sph", 0x5a4a6a, [s * 0.2, 0.04, -0.04], [0.14, 0.08, 0.1], [0, 0, s * 0.5], { line: 0 });
  animeEye(head, [0.08, 0.03, 0.13], 0.08, 0xffd23a, 1, 1); animeEye(head, [-0.08, 0.03, 0.13], 0.08, 0xffd23a, 1, -1);
  return { body, head, legs: legsPair(r, 0x5a4a6a, 0.2, 0.22, 0.2) };
};
function bird(r, col, belly, beak = 0xffa83a, iris = 0x3a2a5a) {
  const body = grp(r, [0, 0.3, 0]);
  P(body, "sph", col, [0, 0, 0], [0.6, 0.52, 0.62], null, { line: 1.1 });
  P(body, "sph", belly, [0, -0.06, 0.16], [0.4, 0.34, 0.34], null, { line: 0 });
  const head = grp(body, [0, 0.12, 0.18]);
  P(head, "cone", beak, [0, -0.02, 0.24], [0.12, 0.18, 0.12], [Math.PI / 2, 0, 0], { line: 0.8 });
  animeEye(head, [0.12, 0.06, 0.12], 0.08, iris, 1, 1); animeEye(head, [-0.12, 0.06, 0.12], 0.08, iris, 1, -1);
  const wings = [];
  for (const s of [1, -1]) { const pv = grp(body, [s * 0.26, 0.06, -0.02]); P(pv, "sph", col, [s * 0.22, 0, 0], [0.48, 0.08, 0.32], null, { line: 0.9 }); wings.push(pv); }
  P(body, "cone", col, [0, 0.02, -0.34], [0.2, 0.22, 0.08], [-Math.PI / 2, 0, 0], { line: 0.8 });
  return { body, head, wings, fly: true };
}
B.sparrow = (r) => bird(r, 0xc9885a, 0xfff0dc);
B.gull = (r) => bird(r, 0xffffff, 0xeef4ff, 0xffc23a, 0x2a4a7a);
B.crowling = (r) => bird(r, 0x3a3550, 0x5a5478, 0xffc23a, 0xff3a5a);
function spiky(r, col, spikeCol, face = true) {
  const body = grp(r, [0, 0.4, 0]);
  P(body, "sph", col, [0, 0, 0], [0.78, 0.66, 0.72], null, { line: 1.1 });
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, b = Math.acos(1 - ((i + 0.5) / 16) * 1.5);
    const x = Math.cos(a) * Math.sin(b) * 0.36, y = Math.cos(b) * 0.32, z = Math.sin(a) * Math.sin(b) * 0.34 - 0.06;
    const m = P(body, "cone", spikeCol, [x, y, z], [0.1, 0.24, 0.1], null, { line: 0.6 });
    m.lookAt(x * 4, y * 4, z * 4); m.rotateX(Math.PI / 2);
  }
  const head = grp(body, [0, -0.02, 0.3]);
  if (face) { animeEye(head, [0.12, 0.04, 0.02], 0.09, 0x2a1838, 1, 1); animeEye(head, [-0.12, 0.04, 0.02], 0.09, 0x2a1838, 1, -1); }
  return { body, head };
}
B.hedgehog = (r) => { const p = spiky(r, 0xe8c49a, 0x7a5a42); p.legs = legsPair(r, 0x9a7a5a, 0.12, 0.2, 0.1); return p; };
B.urchin = (r) => spiky(r, 0x8a5ac9, 0x5a3a9a);
B.thunder = (r) => {
  const body = grp(r, [0, 0.5, 0]);
  for (const [x, y, s] of [[0, 0, 0.7], [0.3, -0.05, 0.5], [-0.32, -0.05, 0.5], [0.12, 0.18, 0.5]]) P(body, "sph", 0x6a6a8a, [x, y, 0], [s, s * 0.85, s * 0.8], null, { line: x === 0 ? 1.1 : 0 });
  const bolts = [];
  for (const x of [-0.2, 0.2]) bolts.push(P(body, "cone", 0xffe23a, [x, -0.42, 0.05], [0.12, 0.34, 0.08], [Math.PI, 0, 0.3], { line: 0.6, emissive: 0x806000 }));
  const head = grp(body, [0, 0, 0.3]);
  animeEye(head, [0.13, 0.02, 0], 0.09, 0xffe23a, 1, 1); animeEye(head, [-0.13, 0.02, 0], 0.09, 0xffe23a, 1, -1);
  return { body, head, bolts };
};
function frog(r, col, belly) {
  const body = grp(r, [0, 0.3, 0]);
  P(body, "sph", col, [0, 0, 0], [0.74, 0.5, 0.66], null, { line: 1.1 });
  P(body, "sph", belly, [0, -0.08, 0.16], [0.52, 0.3, 0.4], null, { line: 0 });
  const head = grp(body, [0, 0.2, 0.12]);
  for (const s of [1, -1]) { P(head, "sph", col, [s * 0.16, 0.06, 0], [0.24, 0.22, 0.22], null, { line: 0.9 }); animeEye(head, [s * 0.16, 0.08, 0.1], 0.09, 0x2a5a2a, 0, s); }
  P(head, "torus", 0xd9405a, [0, -0.08, 0.24], [0.18, 0.06, 0.1], null, { line: 0 });
  const legs = [];
  for (const s of [1, -1]) { const pv = grp(r, [s * 0.28, 0.16, -0.1]); P(pv, "sph", col, [0, -0.04, 0.06], [0.24, 0.14, 0.34], null, { line: 0.8 }); legs.push(pv); }
  return { body, head, legs };
}
B.frog = (r) => frog(r, 0x6fd25a, 0xeaffc8);
B.cloudfrog = (r) => frog(r, 0xc8b4ff, 0xffffff);
B.fish = (r) => {
  const body = grp(r, [0, 0.3, 0]);
  P(body, "sph", 0x4ab8ff, [0, 0, 0], [0.5, 0.48, 0.8], null, { line: 1.1 });
  P(body, "sph", 0xffffff, [0, -0.1, 0.06], [0.38, 0.24, 0.6], null, { line: 0 });
  P(body, "cone", 0x2a8ae0, [0, 0, -0.48], [0.4, 0.3, 0.1], [-Math.PI / 2, 0, 0], { line: 0.9 });
  const wings = [];
  for (const s of [1, -1]) { const pv = grp(body, [s * 0.22, 0.06, 0.05]); P(pv, "sph", 0x8ad8ff, [s * 0.24, 0, 0], [0.5, 0.05, 0.3], null, { line: 0.8, transparent: true, opacity: 0.85 }); wings.push(pv); }
  const head = grp(body, [0, 0.06, 0.3]);
  animeEye(head, [0.14, 0.02, 0.04], 0.08, 0x2a2a6a, 1, 1); animeEye(head, [-0.14, 0.02, 0.04], 0.08, 0x2a2a6a, 1, -1);
  return { body, head, wings };
};

/* ============ Boss ============ */
function crown(parent, pos, s) {
  const c = grp(parent, pos);
  P(c, "cyl", 0xffc93a, [0, 0, 0], [s, s * 0.32, s], null, { line: 1, emissive: 0x3a2a00 });
  for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; P(c, "cone", 0xffc93a, [Math.cos(a) * s * 0.4, s * 0.3, Math.sin(a) * s * 0.4], [s * 0.2, s * 0.36, s * 0.2], null, { line: 0.6 }); }
  P(c, "sph", 0xff4a7a, [0, 0, s * 0.5], [s * 0.2], null, { line: 0, emissive: 0x501020 });
  return c;
}
B.goose = (r) => {
  const body = grp(r, [0, 1.0, 0]);
  P(body, "sph", 0xffffff, [0, 0, 0], [1.6, 1.3, 1.9], null, { line: 1.6 });
  P(body, "sph", 0xf0f2fa, [0, 0.3, -0.8], [0.9, 0.6, 0.7], [-0.5, 0, 0], { line: 0 });
  const wings = [];
  for (const s of [1, -1]) { const pv = grp(body, [s * 0.72, 0.2, -0.05]); P(pv, "sph", 0xf6f7fc, [s * 0.12, 0, 0], [0.36, 0.8, 1.4], null, { line: 1.2 }); wings.push(pv); }
  const neck = grp(body, [0, 0.36, 0.7]);
  P(neck, "cap", 0xffffff, [0, 0.55, 0.06], [0.36, 0.42, 0.36], [0.2, 0, 0], { line: 1.4 });
  const head = grp(neck, [0, 1.15, 0.2]);
  P(head, "sph", 0xffffff, [0, 0, 0], [0.66, 0.6, 0.7], null, { line: 1.4 });
  P(head, "cone", 0xff8a1f, [0, -0.06, 0.5], [0.3, 0.5, 0.24], [Math.PI / 2, 0, 0], { line: 1 });
  animeEye(head, [0.17, 0.08, 0.28], 0.14, 0x3a6aff, 1.2, 1); animeEye(head, [-0.17, 0.08, 0.28], 0.14, 0x3a6aff, 1.2, -1);
  crown(head, [0, 0.36, -0.02], 0.38);
  const legs = [];
  for (const x of [0.36, -0.36]) { const pv = grp(r, [x, 0.45, 0.1]); P(pv, "cap", 0xff8a1f, [0, -0.2, 0], [0.1, 0.2, 0.1], null, { line: 1 }); P(pv, "sph", 0xff8a1f, [0, -0.42, 0.14], [0.4, 0.08, 0.5], null, { line: 1 }); legs.push(pv); }
  return { body, head, neck, wings, legs };
};
B.cat = (r) => {
  const C = 0xff9a3c, L = 0xfff0dc, S = 0xe8762a;
  const body = grp(r, [0, 1.0, 0]);
  P(body, "sph", C, [0, 0, 0], [2.0, 1.8, 1.7], null, { line: 1.6 });
  P(body, "sph", L, [0, -0.15, 0.4], [1.3, 1.2, 1.0], null, { line: 0 });
  for (let i = 0; i < 3; i++) P(body, "sph", S, [0, 0.55 - i * 0.28, -0.6], [1.5 - i * 0.2, 0.12, 0.6], null, { line: 0 });
  const head = grp(body, [0, 1.05, 0.25]);
  P(head, "sph", C, [0, 0, 0], [1.3, 1.05, 1.05], null, { line: 1.5 });
  P(head, "sph", L, [0, -0.2, 0.36], [0.6, 0.38, 0.36], null, { line: 0 });
  P(head, "sph", 0xff7a9a, [0, -0.08, 0.53], [0.12, 0.08, 0.06], null, { line: 0 });
  for (const s of [1, -1]) {
    P(head, "cone", C, [s * 0.38, 0.5, -0.05], [0.36, 0.4, 0.2], [0, 0, -s * 0.25], { line: 1.2 });
    P(head, "cone", 0xffb6c8, [s * 0.38, 0.48, 0.02], [0.18, 0.24, 0.06], [0, 0, -s * 0.25], { line: 0 });
    for (const dy of [-0.12, -0.2]) P(head, "box", 0x5a3a2a, [s * 0.5, dy, 0.38], [0.4, 0.02, 0.02], [0, 0, s * (dy + 0.1) * 1.5], { line: 0 });
  }
  animeEye(head, [0.24, 0.1, 0.42], 0.17, 0x3abf5a, 1.1, 1); animeEye(head, [-0.24, 0.1, 0.42], 0.17, 0x3abf5a, 1.1, -1);
  // 船长帽
  const hat = grp(head, [0, 0.5, -0.05]);
  P(hat, "cyl", 0x1f2a5a, [0, 0, 0], [1.2, 0.14, 1.0], null, { line: 1.1 });
  P(hat, "cyl", 0x1f2a5a, [0, 0.2, -0.05], [0.9, 0.36, 0.8], null, { line: 1.1 });
  P(hat, "sph", 0xffc93a, [0, 0.22, 0.36], [0.2, 0.16, 0.06], null, { line: 0, emissive: 0x3a2a00 });
  const arms = [];
  for (const s of [1, -1]) { const pv = grp(body, [s * 0.95, 0.15, 0.3]); P(pv, "sph", C, [0, -0.2, 0.1], [0.4, 0.55, 0.4], null, { line: 1.2 }); arms.push(pv); }
  const tail = grp(body, [0, -0.3, -0.85]);
  P(tail, "cap", C, [0, 0.4, -0.1], [0.16, 0.4, 0.16], [-0.5, 0, 0], { line: 1 });
  return { body, head, arms, tail, legs: legsPair(r, C, 0.3, 0.5, 0.3) };
};
B.crow = (r) => {
  const p = bird(r, 0x3a3550, 0x5a5478, 0xffc23a, 0xff3a5a);
  p.body.scale.setScalar(3.2); p.body.position.y = 1.0;
  crown(p.head, [0, 0.2, -0.04], 0.16);
  // 披风
  P(p.body, "sph", 0xc0304a, [0, 0.1, -0.22], [0.66, 0.5, 0.2], null, { line: 0.6 });
  return p;
};

/* ---------- 海底小怪 ---------- */
B.hermit = (r) => {
  const body = grp(r, [0, 0.3, 0]);
  const shell = grp(body, [0, 0.22, -0.08]);
  P(shell, "sph", 0xffb0c8, [0, 0, 0], [0.8, 0.7, 0.8], null, { line: 1.1 });
  P(shell, "torus", 0xff7aa8, [0, 0.1, 0], [0.5, 0.5, 0.6], [Math.PI / 2, 0, 0.3], { line: 0 });
  P(shell, "cone", 0xffd0e0, [0, 0.42, -0.05], [0.3, 0.36, 0.3], [-0.4, 0, 0], { line: 0.9 });
  P(body, "sph", 0xff7a4a, [0, -0.05, 0.22], [0.5, 0.36, 0.36], null, { line: 1 });
  const head = grp(body, [0, 0.02, 0.36]);
  for (const s of [1, -1]) { P(head, "cyl", 0xff7a4a, [s * 0.1, 0.12, 0], [0.04, 0.2, 0.04], null, { line: 0 }); animeEye(head, [s * 0.1, 0.24, 0.02], 0.08, 0x2a2a6a, 1, s); }
  const claws = [];
  for (const s of [1, -1]) { const pv = grp(body, [s * 0.28, -0.05, 0.32]); P(pv, "sph", 0xff8a5a, [s * 0.05, 0, 0.1], [0.22, 0.18, 0.2], null, { line: 0.9 }); claws.push(pv); }
  return { body, head, claws, legs: legsPair(r, 0xe8603a, 0.16, 0.2, 0.12) };
};
B.jelly = (r) => {
  const body = grp(r, [0, 0.55, 0]);
  P(body, "sph", 0xff9ad8, [0, 0.1, 0], [0.8, 0.6, 0.8], null, { line: 1.1, transparent: true, opacity: 0.88 });
  P(body, "sph", 0xffd0f0, [0, 0.2, 0], [0.5, 0.36, 0.5], null, { line: 0, transparent: true, opacity: 0.7 });
  const head = grp(body, [0, 0.08, 0.3]);
  animeEye(head, [0.12, 0.02, 0.06], 0.08, 0x6a2a8a, 0, 1); animeEye(head, [-0.12, 0.02, 0.06], 0.08, 0x6a2a8a, 0, -1);
  blush(head, [0.22, -0.06, 0.04], 0.07); blush(head, [-0.22, -0.06, 0.04], 0.07);
  const tents = [];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, pv = grp(body, [Math.cos(a) * 0.24, -0.16, Math.sin(a) * 0.24]); P(pv, "cap", 0xffb6e6, [0, -0.25, 0], [0.05, 0.22, 0.05], null, { line: 0.6 }); tents.push(pv); }
  return { body, head, tents, fly: true };
};
B.puffer = (r) => { const p = spiky(r, 0xffd23a, 0xd9a020); p.body.position.y = 0.5; for (const s of [1, -1]) P(p.body, "cone", 0xffb03a, [s * 0.4, 0, -0.1], [0.18, 0.26, 0.06], [0, 0, -s * 1.3], { line: 0.7 }); p.fly = true; return p; };
B.clam = (r) => {
  const body = grp(r, [0, 0.12, 0]);
  P(body, "sph", 0x9a8ad8, [0, 0, 0], [0.9, 0.3, 0.8], null, { line: 1.1 });
  const lid = grp(body, [0, 0.04, -0.3]);
  P(lid, "sph", 0xb8a8f0, [0, 0.08, 0.3], [0.92, 0.36, 0.82], null, { line: 1.1 });
  for (let i = -2; i <= 2; i++) P(lid, "box", 0x8a7ac8, [i * 0.14, 0.22, 0.32], [0.04, 0.04, 0.6], [0, i * 0.25, 0], { line: 0 });
  P(body, "sph", 0xffffff, [0, 0.1, 0.12], [0.2], null, { line: 0.6, emissive: 0x404040 });
  const head = grp(lid, [0, 0.16, 0.62]);
  animeEye(head, [0.13, 0, 0], 0.08, 0x3a2a6a, 1, 1); animeEye(head, [-0.13, 0, 0], 0.08, 0x3a2a6a, 1, -1);
  return { body, head, lid };
};
/* ---------- 海底 Boss：大虾王 ---------- */
B.shrimp = (r) => {
  const C = 0xff6a4a, L = 0xffb08a;
  const body = grp(r, [0, 1.0, 0]);
  // 弯弯的分节身体（从头到尾越来越细）
  const segs = [];
  for (let i = 0; i < 6; i++) {
    const k = i / 5, z = 0.7 - i * 0.42, y = 0.1 + Math.sin(k * Math.PI * 0.9) * 0.5 - k * 0.5, s = 1.25 - k * 0.6;
    segs.push(P(body, "sph", i % 2 ? L : C, [0, y, z], [s * 1.1, s * 0.9, s * 0.62], [0.2 * k, 0, 0], { line: i ? 1.1 : 1.4 }));
  }
  const tail = grp(body, [0, -0.35, -1.75]);
  for (const s of [-1, 0, 1]) P(tail, "cone", C, [s * 0.28, 0, -0.2], [0.34, 0.6, 0.12], [-Math.PI / 2 - 0.3, s * 0.5, 0], { line: 1 });
  const head = grp(body, [0, 0.35, 1.1]);
  P(head, "sph", C, [0, 0, 0], [1.1, 0.9, 1.0], null, { line: 1.4 });
  P(head, "cone", L, [0, 0.36, 0.42], [0.18, 0.6, 0.18], [Math.PI / 2.6, 0, 0], { line: 1 }); // 额剑
  for (const s of [1, -1]) { P(head, "cyl", C, [s * 0.26, 0.42, 0.16], [0.08, 0.36, 0.08], [0, 0, -s * 0.3], { line: 0.8 }); animeEye(head, [s * 0.32, 0.62, 0.24], 0.16, 0x2a6aff, 1.2, s); }
  crown(head, [0, 0.62, -0.18], 0.3);
  const ants = [];
  for (const s of [1, -1]) { const pv = grp(head, [s * 0.18, 0.2, 0.42]); P(pv, "cyl", L, [0, 0, 0.9], [0.04, 1.8, 0.04], [Math.PI / 2 - 0.4, 0, 0], { line: 0.5 }); ants.push(pv); }
  // 螳螂虾一样的大拳头
  const claws = [];
  for (const s of [1, -1]) { const pv = grp(body, [s * 0.62, 0.05, 1.1]); P(pv, "cap", C, [0, -0.1, 0.18], [0.16, 0.22, 0.16], [0.8, 0, 0], { line: 1 }); P(pv, "sph", 0xffd23a, [0, -0.32, 0.46], [0.46, 0.42, 0.46], null, { line: 1.2 }); claws.push(pv); }
  const legs = [];
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const pv = grp(r, [s * 0.45, 0.5, 0.5 - i * 0.4]); P(pv, "cap", L, [s * 0.05, -0.2, 0], [0.07, 0.2, 0.07], [0, 0, s * 0.3], { line: 0.6 }); legs.push(pv); }
  return { body, head, claws, tail, ants, legs, segs };
};

export function makeEnemy(model, scale = 1) {
  const root = new THREE.Group();
  const inner = grp(root);
  inner.scale.setScalar(scale);
  const parts = (B[model] || B.squirrel)(inner);
  parts.inner = inner;
  root.userData.parts = parts;
  return finish(root);
}
export function animEnemy(e, t, move, wind, ph) {
  const p = e.userData.parts, f = t * 12 + ph;
  if (p.legs) p.legs.forEach((l, i) => (l.rotation.x = Math.sin(f + (i % 2) * Math.PI) * 0.7 * move));
  if (p.wings) p.wings.forEach((w, i) => (w.rotation.z = Math.sin(t * (wind > 0 ? 28 : 16) + ph) * 0.7 * (i ? -1 : 1)));
  if (p.claws) p.claws.forEach((c, i) => (c.rotation.x = Math.sin(t * 6 + i) * 0.3 - wind * 0.4));
  if (p.arms) p.arms.forEach((a, i) => (a.rotation.x = -wind * 1.6 + Math.sin(t * 3 + i) * 0.1));
  if (p.tail) p.tail.rotation.z = Math.sin(t * 5 + ph) * 0.3;
  if (p.neck) p.neck.rotation.x = Math.sin(t * 3) * 0.1 + wind * 0.6;
  if (p.bolts) p.bolts.forEach((b, i) => (b.visible = Math.sin(t * 9 + i * 2) > -0.2));
  if (p.tents) p.tents.forEach((s, i) => (s.rotation.x = Math.sin(t * 4 + i) * 0.4, s.rotation.z = Math.cos(t * 3.4 + i) * 0.3));
  if (p.lid) p.lid.rotation.x = -0.15 - wind * 0.7 - Math.max(0, Math.sin(t * 2 + ph)) * 0.25;
  if (p.ants) p.ants.forEach((a, i) => (a.rotation.y = Math.sin(t * 2 + i * 2) * 0.3, a.rotation.x = Math.cos(t * 1.6 + i) * 0.15));
  if (p.claws && p.segs) p.claws.forEach((c) => (c.rotation.x = -wind * 1.8));
  const y0 = (p.body.userData.y0 ??= p.body.position.y);
  p.body.position.y = y0 + (p.fly ? Math.sin(t * 4 + ph) * 0.08 : Math.abs(Math.sin(f)) * 0.06 * move);
  if (p.tents && p.fly) { const pulse = Math.sin(t * 3 + ph); p.body.scale.set(1 + pulse * 0.08, 1 - pulse * 0.1, 1 + pulse * 0.08); }
  const s = p.inner.userData.s ??= p.inner.scale.x;
  const sq = 1 - wind * 0.12;
  p.inner.scale.set(s / Math.sqrt(sq), s * sq, s / Math.sqrt(sq));
}

/* ============ 道具 ============ */
export function makeBone(scale = 1) {
  const g = new THREE.Group();
  P(g, "cap", 0xfff6e6, [0, 0, 0], [0.12, 0.18, 0.12], [0, 0, Math.PI / 2], { line: 0.8 });
  for (const [x, y] of [[0.26, 0.08], [0.26, -0.08], [-0.26, 0.08], [-0.26, -0.08]]) P(g, "sph", 0xfff6e6, [x, y, 0], [0.18], null, { line: 0.8 });
  g.scale.setScalar(scale);
  return g;
}
export function makeStar() { const g = new THREE.Group(); P(g, G.star, 0xffd23a, [0, 0, 0], [1.2], null, { line: 1, emissive: 0x4a3400 }); return g; }
export function makeHeart() { const g = new THREE.Group(); P(g, G.heart, 0xff4a7a, [0, 0, 0], [1.1], null, { line: 1, emissive: 0x3a0010 }); return g; }
export function makeFlag(color = 0x5ad8ff) {
  const g = new THREE.Group();
  P(g, "cyl", 0xf4f0ff, [0, 1.3, 0], [0.1, 2.6, 0.1], null, { line: 0.8 });
  P(g, "sph", 0xffd23a, [0, 2.65, 0], [0.22], null, { line: 0.8 });
  const cloth = P(g, "box", color, [0.45, 2.25, 0], [0.8, 0.55, 0.06], null, { line: 0.8 });
  P(cloth, "sph", 0xffffff, [0, 0, 0.6], [0.3, 0.38, 0.3], null, { line: 0 }); // 爪印
  g.userData.cloth = cloth;
  return g;
}
export function makeSpring() {
  const g = new THREE.Group();
  P(g, "cyl", 0x7a7a9a, [0, 0.08, 0], [0.8, 0.16, 0.8], null, { line: 0.8 });
  const coil = grp(g);
  for (let i = 0; i < 3; i++) P(coil, "torus", 0xd0d4e8, [0, 0.2 + i * 0.12, 0], [0.5, 0.5, 0.5], [Math.PI / 2, 0, 0], { line: 0 });
  const top = P(g, "cyl", 0xff4a7a, [0, 0.58, 0], [0.86, 0.14, 0.86], null, { line: 0.8 });
  g.userData.top = top; g.userData.coil = coil;
  return g;
}
export function makeTrophy() {
  const g = new THREE.Group();
  P(g, "cyl", 0x7a5aff, [0, 0.25, 0], [1.2, 0.5, 1.2], null, { line: 1 });
  const b = makeBone(2.2); b.position.y = 1.4; b.rotation.z = 0.3;
  b.traverse((o) => { if (o.isMesh && !o.userData.isOutline) o.material = toon(0xffd23a, { emissive: 0x4a3400 }); });
  g.add(b); g.userData.bone = b;
  return g;
}
