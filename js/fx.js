// 特效：粒子（实例化小球）、冲击环、漫画风飘字（DOM）
import * as THREE from "three";
import { toon, addOutline, G } from "./models.js";

export function createFx(scene, { max = 500, textEl }) {
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), max);
  mesh.frustumCulled = false; mesh.count = 0; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color()); scene.add(mesh);
  const o = new THREE.Object3D(), col = new THREE.Color(), parts = [];
  function burst(x, y, color, n = 10, spd = 4, size = 0.16, life = 0.5, grav = 10, z = 0) {
    for (let i = 0; i < n; i++) {
      if (parts.length >= max) parts.shift();
      const a = Math.random() * Math.PI * 2, u = 0.3 + Math.random() * 0.7;
      parts.push({ x, y, z: z + (Math.random() - 0.5) * 0.6, vx: Math.cos(a) * spd * u, vy: Math.sin(a) * spd * u + spd * 0.3, vz: (Math.random() - 0.5) * spd * 0.4, life, max: life, s: size * (0.6 + Math.random() * 0.8), c: Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color, g: grav });
    }
  }
  // 冲击环 / 汪汪声波：描边小圆环，放大后消失
  const rings = [];
  function ring(x, y, color = 0xffffff, r0 = 0.3, r1 = 1.6, dur = 0.3, rotY = 0) {
    const m = new THREE.Mesh(G.torus, toon(color, { basic: true, transparent: true, opacity: 0.95, depthWrite: false }).clone());
    m.position.set(x, y, 0.2); m.rotation.y = rotY;
    scene.add(m);
    rings.push({ m, r0, r1, t: 0, dur });
  }
  // 飘字：漫画字体，带描边，比如「汪!」「POW!」「+1」
  const texts = [];
  const v3 = new THREE.Vector3();
  function text(x, y, str, cls = "") {
    if (!textEl) return;
    let n = texts.find((q) => q.life <= 0);
    if (!n) { if (texts.length > 30) return; const el = document.createElement("div"); textEl.appendChild(el); n = { el, life: 0 }; texts.push(n); }
    n.el.className = "ftxt " + cls; n.el.textContent = str;
    n.x = x; n.y = y; n.life = n.max = cls.includes("big") ? 1.0 : 0.65; n.rot = (Math.random() - 0.5) * 16;
    n.el.style.display = "block";
  }
  function update(dt, camera) {
    let k = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      p.vy -= p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      o.position.set(p.x, p.y, p.z); o.scale.setScalar(p.s * Math.min(1, (p.life / p.max) * 2)); o.updateMatrix();
      mesh.setMatrixAt(k, o.matrix); mesh.setColorAt(k, col.set(p.c)); k++;
    }
    mesh.count = k; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i]; r.t += dt;
      const q = Math.min(1, r.t / r.dur), s = r.r0 + (r.r1 - r.r0) * (1 - (1 - q) ** 2);
      r.m.scale.set(s, s, s * 0.4); r.m.material.opacity = 0.95 * (1 - q);
      if (q >= 1) { scene.remove(r.m); r.m.material.dispose(); rings.splice(i, 1); }
    }
    // 飘字层和画布一样大（iPhone 主屏幕应用里不能用 innerHeight）
    const vw = (textEl && textEl.clientWidth) || innerWidth, vh = (textEl && textEl.clientHeight) || innerHeight;
    for (const n of texts) {
      if (n.life <= 0) continue;
      n.life -= dt; n.y += dt * 1.4;
      if (n.life <= 0) { n.el.style.display = "none"; continue; }
      v3.set(n.x, n.y, 0).project(camera);
      const sx = (v3.x * 0.5 + 0.5) * vw, sy = (-v3.y * 0.5 + 0.5) * vh;
      const age = n.max - n.life, pop = age < 0.12 ? 0.6 + (age / 0.12) * 0.7 : 1.3 - Math.min(0.3, (age - 0.12) * 1.5);
      n.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) rotate(${n.rot}deg) scale(${pop})`;
      n.el.style.opacity = Math.min(1, n.life * 4);
    }
  }
  function clear() {
    parts.length = 0; mesh.count = 0;
    for (const r of rings) { scene.remove(r.m); r.m.material.dispose(); } rings.length = 0;
    for (const n of texts) { n.life = 0; n.el.style.display = "none"; }
  }
  return { burst, ring, text, update, clear };
}
// 圆形影子（比实时阴影便宜，也更有卡通感）
export function makeBlob() {
  const m = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ color: 0x2a2140, transparent: true, opacity: 0.28, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}
export { addOutline };
