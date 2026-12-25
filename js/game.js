// 游戏逻辑：雪球的移动 / 跳跃 / 汪汪波，小怪，三个 Boss，道具，存档点，镜头
import * as THREE from "three";
import { ENEMIES, BOSSES, levelById } from "./data.js";
import { buildLevel, updateLevel, disposeLevel, T } from "./world.js";
import { makeDog, animDog, makeEnemy, animEnemy, flash, makeBone, makeTrophy, makeHeart, toon, addOutline, G } from "./models.js";
import { makeBlob } from "./fx.js";
import { input, poll, consume } from "./input.js";
import * as Audio from "./audio.js";

const RUN = 6.6, ACC_G = 70, ACC_A = 40, GRAV = 36, JUMP_V = 13.2, JUMP2_V = 13.8, MAXFALL = 19, COYOTE = 0.1, BUFFER = 0.13;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const C_STAR = [0xffd23a, 0xffffff, 0xff9ac8], C_DUST = [0xffffff, 0xf4eeff], C_BUB = [0xe8fbff, 0xbff0ff];
// 每关的物理参数（海底关卡重力小、可以连续划水）；在 start() 里按关卡设置
let PH = { g: GRAV, jv: JUMP_V, j2v: JUMP2_V, jumps: 2, fall: MAXFALL, run: RUN, bk: 1, water: false };
const CRY = { goose: "honk", cat: "meow", crow: "caw", shrimp: "snap" };

export function createGame({ scene, camera, fx, ui, set }) {
  let S = null, lv = null;
  const camT = new THREE.Vector3(), camL = new THREE.Vector3();
  let shake = 0, hitstop = 0, timeScale = 1;

  /* ============ 网格碰撞 ============ */
  const tile = (i, j) => (i < 0 || i >= lv.W ? T.SOLID : j < 0 || j >= lv.H ? T.EMPTY : lv.grid[j * lv.W + i]);
  const solid = (i, j) => { const t = tile(i, j); return t === T.SOLID || t === T.BRICK || t === T.BOX || t === T.USED; };
  function moveX(o, dt) {
    o.x += o.vx * dt;
    const j0 = Math.floor(o.y + 0.02), j1 = Math.floor(o.y + o.h - 0.02);
    if (o.vx > 0) { const i = Math.floor(o.x + o.w / 2); for (let j = j0; j <= j1; j++) if (solid(i, j)) { o.x = i - o.w / 2 - 0.001; return true; } }
    else if (o.vx < 0) { const i = Math.floor(o.x - o.w / 2); for (let j = j0; j <= j1; j++) if (solid(i, j)) { o.x = i + 1 + o.w / 2 + 0.001; return true; } }
    return false;
  }
  // 返回 { ground, ceil: [i, j] | null }
  function moveY(o, dt, oneway = true) {
    const prev = o.y;
    o.y += o.vy * dt;
    const i0 = Math.floor(o.x - o.w / 2 + 0.02), i1 = Math.floor(o.x + o.w / 2 - 0.02);
    let ground = false, ceil = null;
    if (o.vy <= 0) {
      const j = Math.floor(o.y);
      for (let i = i0; i <= i1; i++) {
        const t = tile(i, j);
        if (solid(i, j) || (oneway && t === T.ONEWAY && prev >= j + 1 - 0.05 && !o.drop)) { o.y = j + 1; o.vy = 0; ground = true; break; }
      }
    } else {
      const j = Math.floor(o.y + o.h);
      let best = null;
      for (let i = i0; i <= i1; i++) if (solid(i, j)) { const d = Math.abs(i + 0.5 - o.x); if (!best || d < best.d) best = { i, j, d }; }
      if (best) { o.y = j - o.h; o.vy = 0; ceil = [best.i, best.j]; }
    }
    return { ground, ceil, prev };
  }
  const groundBelow = (x, y) => {
    const i = Math.floor(x);
    for (let j = Math.min(lv.H - 1, Math.floor(y + 0.05)); j >= 0; j--) { const t = tile(i, j); if (solid(i, j) || t === T.ONEWAY) return j + 1; }
    return null;
  };
  const overlap = (a, b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && a.y < b.y + b.h && b.y < a.y + a.h;

  /* ============ 开局 ============ */
  function start({ levelId, diff, onEnd, onStar }) {
    stop();
    const L = levelById(levelId);
    const ph = L.phys;
    PH = ph ? { g: GRAV * ph.g, jv: JUMP_V * ph.jump, j2v: JUMP_V * ph.jump, jumps: ph.jumps, fall: MAXFALL * ph.fall, run: RUN * ph.run, bk: Math.sqrt(ph.g), water: true }
      : { g: GRAV, jv: JUMP_V, j2v: JUMP2_V, jumps: 2, fall: MAXFALL, run: RUN, bk: 1, water: false };
    lv = buildLevel(L);
    scene.add(lv.group);
    const dog = makeDog();
    scene.add(dog);
    const blob = makeBlob(); scene.add(blob);
    const p = { x: lv.start.x, y: lv.start.y, vx: 0, vy: 0, w: 0.62, h: 0.85, face: 1, model: dog, blob,
      ground: true, coyote: 0, buffer: 0, jumps: 0, flip: 0, cut: false, barkCd: 0, barkT: 0, inv: 0, hurtT: 0, squash: 0,
      hp: diff.hearts, max: diff.hearts, ride: null, safe: { x: lv.start.x, y: lv.start.y }, dead: 0, wind: 0 };
    S = {
      L, diff, p, t: 0, enemies: [], barks: [], shots: [], loot: [], bones: 0, bonesTotal: lv.pickups.filter((q) => q.kind === "bone").length,
      stars: new Set(), deaths: 0, check: { x: lv.start.x, y: lv.start.y }, boss: null, bossDone: false, arenaOn: false, intro: 0,
      trophy: null, ended: false, endT: 0, onEnd, onStar, hint: {},
    };
    for (const sp of lv.spawns) spawnEnemy(sp.type, sp.x, sp.y);
    camT.set(p.x, Math.max(p.y, 4) + 1.5, 0); camL.copy(camT);
    updateCamera(1, true);
    ui.start(S);
    Audio.music(L.music);
    ui.banner(L.name, "READY… GO!");
    Audio.play("go");
  }
  function stop() {
    if (!S) return;
    for (const e of S.enemies) scene.remove(e.model);
    for (const b of S.barks) scene.remove(b.mesh);
    for (const s of S.shots) scene.remove(s.mesh);
    for (const l of S.loot) scene.remove(l.mesh);
    if (S.boss) scene.remove(S.boss.model);
    if (S.trophy) scene.remove(S.trophy.mesh);
    scene.remove(S.p.model, S.p.blob);
    disposeLevel(lv);
    fx.clear();
    S = null; lv = null;
  }

  /* ============ 小怪 ============ */
  function spawnEnemy(type, x, y) {
    const def = ENEMIES[type], model = makeEnemy(type);
    scene.add(model);
    const e = { type, def, x, y: def.ai === "leap" ? -2 : y, y0: y, x0: x, vx: 0, vy: 0, w: def.w, h: def.h, dir: -1, t: rnd(0, 3), ph: rnd(0, 6), model, alive: true, ground: false, timer: rnd(0.5, 1.5), wind: 0, blob: null };
    if (def.ai !== "fly" && def.ai !== "leap" && def.ai !== "float") { e.blob = makeBlob(); scene.add(e.blob); model.add(e.blob); e.blob.position.y = 0.02; }
    S.enemies.push(e);
    return e;
  }
  function killEnemy(e, how) {
    e.alive = false;
    fx.burst(e.x, e.y + e.h / 2, C_STAR, 14, 5, 0.18, 0.5);
    fx.ring(e.x, e.y + e.h / 2, 0xffffff, 0.2, 1.4, 0.25);
    fx.text(e.x, e.y + e.h + 0.3, how === "stomp" ? "POW!" : "BAM!", "pow");
    Audio.play(how === "stomp" ? "stomp" : "pop");
    // 被打飞再消失
    e.dying = 0.5; e.vx = (e.x > S.p.x ? 1 : -1) * 5; e.vy = 8;
    if (Math.random() < 0.35) dropBone(e.x, e.y + 0.5);
  }
  function updateEnemy(e, dt) {
    const p = S.p, d = S.diff;
    e.t += dt;
    if (e.dying != null) {
      e.dying -= dt; e.vy -= GRAV * dt; e.x += e.vx * dt; e.y += e.vy * dt;
      e.model.position.set(e.x, e.y, 0.4); e.model.rotation.z += dt * 14; e.model.scale.setScalar(Math.max(0.01, e.dying * 2));
      if (e.dying <= 0) { scene.remove(e.model); e.dying = null; e.gone = true; }
      return;
    }
    if (Math.abs(e.x - p.x) > 22) return; // 远处的不动，省性能
    const ai = e.def.ai, spd = e.def.spd * d.espd;
    if (ai === "walk" || ai === "spike") {
      e.vx = e.dir * spd;
      e.vy = Math.max(-PH.fall, e.vy - PH.g * dt);
      if (moveX(e, dt)) e.dir *= -1;
      const r = moveY(e, dt); e.ground = r.ground;
      if (e.ground) { const fx2 = Math.floor(e.x + e.dir * (e.w / 2 + 0.05)); const below = tile(fx2, Math.floor(e.y) - 1); if (!(solid(fx2, Math.floor(e.y) - 1) || below === T.ONEWAY) || tile(fx2, Math.floor(e.y)) === T.SPIKE) e.dir *= -1; }
    } else if (ai === "fly") {
      e.x += e.dir * spd * dt;
      if (Math.abs(e.x - e.x0) > 3) e.dir = e.x > e.x0 ? -1 : 1;
      e.y = e.y0 + Math.sin(e.t * 2.2 + e.ph) * 1.1;
    } else if (ai === "float") {
      e.vx = 0; e.y = e.y0 + Math.sin(e.t * 1.3 + e.ph) * 1.5;
    } else if (ai === "hop") {
      e.vy = Math.max(-PH.fall, e.vy - PH.g * dt);
      moveX(e, dt);
      const r = moveY(e, dt);
      if (r.ground) {
        e.vx = 0; e.ground = true; e.timer -= dt; e.wind = e.timer < 0.3 ? 1 : 0;
        if (e.timer <= 0 && Math.abs(p.x - e.x) < 10) { e.dir = p.x < e.x ? -1 : 1; e.vy = 10.5 * PH.bk; e.vx = e.dir * spd; e.timer = 1.4 / d.espd; e.ground = false; }
      } else { e.ground = false; e.wind = 0; }
    } else if (ai === "leap") {
      if (e.y <= -2 && e.vy <= 0) {
        e.y = -2; e.vy = 0; e.timer -= dt;
        if (e.timer <= 0 && Math.abs(p.x - e.x) < 11) { e.vy = Math.sqrt(2 * GRAV * 0.6 * (e.y0 + 3 + 2)); e.timer = 2.2 / d.espd; e.dir = p.x < e.x ? -1 : 1; fx.burst(e.x, 0.4, [0xffffff, 0x8ad8ff], 10, 4, 0.14, 0.5); }
      } else { e.vy -= GRAV * 0.6 * dt; e.y += e.vy * dt; if (e.y < -2) e.y = -2; }
    }
    if (ai !== "leap" && e.y < -4) { e.alive = false; e.gone = true; scene.remove(e.model); return; }
    // 模型
    const face = ai === "leap" ? (e.vy > 0 ? 1 : -1) : e.dir;
    e.model.position.set(e.x, e.y, 0);
    e.model.rotation.y = face > 0 ? Math.PI / 2 - 0.5 : -Math.PI / 2 + 0.5;
    if (ai === "leap") { e.model.rotation.z = -Math.atan2(e.vy, 4) * 0.8 * (face > 0 ? 1 : -1); e.model.visible = e.y > -1.5; }
    animEnemy(e.model, e.t, ai === "fly" ? 0 : Math.min(1, Math.abs(e.vx) / 1.5), e.wind, e.ph);
    if (e.blob) { const gy = groundBelow(e.x, e.y); e.blob.visible = gy != null; if (gy != null) e.blob.position.y = gy - e.y + 0.02; e.blob.scale.setScalar(e.w * 1.2); }
    // 和雪球的接触
    if (!p.dead && e.alive && overlap(e, p)) {
      const stompable = ai !== "spike" && !e.def.spiky;
      if (stompable && p.vy < 0 && p.prevY >= e.y + e.h * 0.45) { killEnemy(e, "stomp"); bounce((input.jump ? 15 : 11) * PH.bk); hitstop = 0.05; }
      else hurt(e.x);
    }
  }

  /* ============ 道具 ============ */
  function dropBone(x, y) {
    const m = makeBone(0.9); m.position.set(x, y, 0); scene.add(m);
    S.loot.push({ kind: "bone", x, y, vx: rnd(-2, 2), vy: rnd(5, 8), mesh: m, t: 0 });
  }
  function popItem(i, j) {
    const p = S.p;
    if (p.hp < p.max && Math.random() < 0.6) {
      const m = makeHeart(); m.position.set(i + 0.5, j + 1.2, 0); scene.add(m);
      S.loot.push({ kind: "heart", x: i + 0.5, y: j + 1.2, vx: 0, vy: 6, mesh: m, t: 0 });
    } else for (let k = 0; k < 3; k++) dropBone(i + 0.5, j + 1.2);
  }
  function collect(kind, x, y, id) {
    const p = S.p;
    if (kind === "bone") { S.bones++; Audio.play("bone"); fx.burst(x, y, [0xffffff, 0xffe8a0], 5, 2.5, 0.1, 0.3, 2); }
    else if (kind === "heart") { p.hp = Math.min(p.max, p.hp + 1); Audio.play("heart"); fx.text(x, y + 0.4, "+1 ♥", "heal"); }
    else if (kind === "star") { S.stars.add(id); Audio.play("star"); fx.burst(x, y, C_STAR, 24, 6, 0.2, 0.8, 4); fx.text(x, y + 0.6, "★ 星星！", "big star"); S.onStar?.(id); }
    ui.stats(S);
  }
  function updatePickups(dt) {
    const p = S.p, px = p.x, py = p.y + p.h / 2;
    for (const q of lv.pickups) {
      if (q.got) continue;
      q.mesh.rotation.y += dt * (q.kind === "star" ? 2.5 : 3);
      q.mesh.position.y = q.y + Math.sin(S.t * 3 + q.x) * 0.08;
      if (Math.abs(q.x - px) < 0.7 && Math.abs(q.y - py) < 0.8) { q.got = true; q.mesh.visible = false; collect(q.kind, q.x, q.y, q.id); }
    }
    for (let k = S.loot.length - 1; k >= 0; k--) {
      const l = S.loot[k];
      l.t += dt;
      l.vy -= GRAV * 0.7 * dt; l.y += l.vy * dt; l.x += l.vx * dt;
      const gy = groundBelow(l.x, l.y + 0.3);
      if (gy != null && l.y < gy + 0.35 && l.vy < 0) { l.y = gy + 0.35; l.vy = 0; l.vx *= 0.85; }
      if (l.y < -3) { scene.remove(l.mesh); S.loot.splice(k, 1); continue; }
      l.mesh.position.set(l.x, l.y, 0); l.mesh.rotation.y += dt * 4;
      if (l.t > 0.3 && Math.abs(l.x - px) < 0.75 && Math.abs(l.y - py) < 0.85) { collect(l.kind, l.x, l.y); scene.remove(l.mesh); S.loot.splice(k, 1); }
    }
  }
  function hitBlock(i, j) {
    const k = j * lv.W + i, b = lv.bricks.get(k);
    if (!b) { Audio.play("bump"); return; }
    if (b.kind === T.BRICK) {
      lv.grid[k] = T.EMPTY; lv.bricks.delete(k); lv.group.remove(b.mesh);
      fx.burst(i + 0.5, j + 0.5, [0xe8763a, 0xb8562a, 0xffc093], 16, 6, 0.22, 0.6, 14);
      Audio.play("brick"); shake = Math.max(shake, 0.12);
    } else if (b.kind === T.BOX) {
      lv.grid[k] = T.USED; b.kind = T.USED; b.bump = 0.2;
      b.mesh.material = toon(0xb8865a); if (b.mesh.userData.q) b.mesh.userData.q.visible = false;
      popItem(i, j); Audio.play("bump");
    }
  }

  /* ============ 雪球 ============ */
  // 弹簧 / 踩怪的弹跳：不受「松开跳键截断」影响
  function bounce(v) { const p = S.p; p.vy = v; p.jumps = 1; p.ground = false; p.cut = true; }
  function hurt(sx) {
    const p = S.p;
    if (p.inv > 0 || p.dead || S.ended) return;
    p.hp--; p.inv = S.diff.inv; p.hurtT = 0.3;
    p.vx = (p.x < sx ? -1 : 1) * 7; p.vy = 8; p.ground = false; p.ride = null;
    shake = Math.max(shake, set.shake ? 0.3 : 0);
    Audio.play("hurt"); fx.burst(p.x, p.y + 0.5, [0xff6a8a, 0xffffff], 10, 4, 0.14, 0.4);
    if (navigator.vibrate && set.shake) try { navigator.vibrate(30); } catch {}
    ui.stats(S);
    if (p.hp <= 0) die();
  }
  function die() {
    const p = S.p;
    if (p.dead) return;
    p.dead = 1.4; p.vy = 12; p.vx = 0; S.deaths++;
    Audio.play("lose"); ui.toast("呜…再来一次！");
  }
  function respawn() {
    const p = S.p, c = S.check;
    Object.assign(p, { x: c.x, y: c.y + 0.1, vx: 0, vy: 0, hp: p.max, inv: 1.5, dead: 0, ride: null, jumps: 0, flip: 0, wind: 0 });
    p.safe = { x: c.x, y: c.y };
    p.model.rotation.set(0, 0, 0);
    S.shots.forEach((s) => scene.remove(s.mesh)); S.shots.length = 0;
    if (S.boss && !S.bossDone) {
      if (!S.diff.bossKeep) S.boss.hp = S.boss.maxHp;
      resetBoss();
    }
    ui.stats(S);
  }
  function pitFall() {
    const p = S.p;
    Audio.play("fall");
    if (S.diff.pit === "safe" && p.hp > 1) {
      p.hp--; S.hint.pit = (S.hint.pit || 0) + 1;
      Object.assign(p, { x: p.safe.x, y: p.safe.y + 0.1, vx: 0, vy: 0, inv: 1.2, ride: null, jumps: 0 });
      fx.burst(p.x, p.y + 0.5, C_DUST, 12, 3, 0.2, 0.5, 2);
      ui.stats(S);
    } else { p.hp = 0; ui.stats(S); die(); p.dead = 0.6; }
  }
  function updatePlayer(dt) {
    const p = S.p;
    poll();
    p.inv -= dt; p.barkCd -= dt; p.barkT -= dt; p.hurtT -= dt; p.squash = Math.max(0, p.squash - dt * 5); p.prevY = p.y;
    if (p.dead) {
      p.dead -= dt; p.vy -= GRAV * 0.8 * dt; p.y += p.vy * dt;
      p.model.position.set(p.x, p.y, 0.5); p.model.rotation.z += dt * 10; p.blob.visible = false;
      if (p.dead <= 0) respawn();
      return;
    }
    const intro = S.intro > 0;
    const ix = intro ? 0 : input.x;
    if (Math.abs(ix) > 0.1) p.face = ix > 0 ? 1 : -1;
    // 水平移动（受伤击退时减弱操控）
    const acc = p.ground ? ACC_G : ACC_A, target = ix * PH.run + p.wind;
    const k = p.hurtT > 0 ? 0.2 : 1;
    if (Math.abs(target - p.vx) < acc * dt) p.vx = target; else p.vx += Math.sign(target - p.vx) * acc * dt * k;
    // 跳跃：土狼时间 + 预输入 + 松键截断 + 二段跳
    p.coyote = p.ground ? COYOTE : p.coyote - dt;
    if (!intro && consume("jump")) p.buffer = BUFFER; else p.buffer -= dt;
    p.drop = input.down;
    if (p.buffer > 0) {
      if (p.coyote > 0) { p.vy = PH.jv; p.coyote = 0; p.buffer = 0; p.jumps = 1; p.ground = false; p.cut = false; p.jumpT = 0; p.ride = null; Audio.play("jump"); fx.burst(p.x, p.y, C_DUST, 6, 2, 0.14, 0.3, 2); p.squash = -0.6; }
      else if (p.jumps < PH.jumps) {
        // 陆地：二段跳（带翻转，总是跳满）；水下：每按一下划一次水，最多 PH.jumps 下
        p.vy = PH.water ? Math.max(p.vy, PH.j2v) : PH.j2v; p.buffer = 0; p.jumps++; p.flip = PH.water ? 0 : 1; p.cut = true; Audio.play(PH.water ? "bubble" : "jump2");
        if (PH.water) fx.burst(p.x, p.y + 0.3, C_BUB, 6, 1.5, 0.12, 0.8, -3); else fx.ring(p.x, p.y + 0.1, 0xb8e8ff, 0.2, 1.0, 0.25, Math.PI / 2);
      }
    }
    // 松开跳键：至少先升高 0.12 秒再截断，并且截得温和一些（手机上轻点也能跳到一定高度）
    p.jumpT = (p.jumpT || 0) + dt;
    if (!input.jump && p.vy > 4 && !p.cut && p.jumps > 0 && p.jumpT > 0.12) { p.vy *= 0.7; p.cut = true; }
    p.vy = Math.max(-PH.fall, p.vy - PH.g * dt);
    // 汪汪波
    if (!intro && consume("bark") && p.barkCd <= 0) bark();
    // 骑在移动平台上
    if (p.ride) { p.x += p.ride.dx; p.y += p.ride.dy; }
    moveX(p, dt);
    if (S.arenaOn) p.x = clamp(p.x, lv.arena.x0 + 0.4, lv.arena.x1 + 0.6);
    p.x = clamp(p.x, 0.4, lv.W - 0.4);
    const wasGround = p.ground, fallV = p.vy;
    const r = moveY(p, dt);
    p.ground = r.ground; p.ride = null;
    if (r.ceil) hitBlock(r.ceil[0], r.ceil[1]);
    // 移动平台：从上面落下来才算站上
    if (p.vy <= 0) for (const m of lv.movers) {
      if (m.state === 3) continue;
      const top = m.y;
      if (Math.abs(p.x - m.x) < m.w / 2 + p.w / 2 - 0.1 && r.prev >= top - 0.06 && p.y <= top + 0.02) {
        p.y = top; p.vy = 0; p.ground = true; p.ride = m;
        if (m.kind === "f" && m.state === 0) { m.state = 1; m.t = 0.45; }
      }
    }
    if (p.ground && !wasGround) { p.jumps = 0; p.flip = 0; if (fallV < -8) { p.squash = 1; Audio.play("land"); fx.burst(p.x, p.y, C_DUST, 6, 2.5, 0.16, 0.3, 2); } }
    // 记住最近一次安全落脚点（两只脚下都是实心地面）
    if (p.ground && !p.ride && solid(Math.floor(p.x - 0.3), Math.floor(p.y) - 1) && solid(Math.floor(p.x + 0.3), Math.floor(p.y) - 1) && tile(Math.floor(p.x), Math.floor(p.y)) !== T.SPIKE) p.safe = { x: p.x, y: p.y };
    // 弹簧
    for (const s of lv.springs) if (p.vy <= 0 && Math.abs(p.x - s.x) < 0.55 && p.y <= s.y + 0.7 && p.y >= s.y - 0.05) {
      p.y = s.y + 0.6; bounce(20 * PH.bk); p.flip = 0; s.t = 0.3; Audio.play("spring"); fx.burst(s.x, s.y + 0.6, C_STAR, 8, 4, 0.14, 0.4);
    }
    // 尖刺
    const si0 = Math.floor(p.x - p.w / 2 + 0.1), si1 = Math.floor(p.x + p.w / 2 - 0.1);
    for (let i = si0; i <= si1; i++) for (let j = Math.floor(p.y); j <= Math.floor(p.y + p.h); j++) if (tile(i, j) === T.SPIKE && p.y < j + 0.55) { hurt(p.x + (p.vx > 0 ? 1 : -1)); if (p.inv > 0) p.vy = 11; }
    if (p.y < -2.5) pitFall();
    // 存档点
    for (const c of lv.checkpoints) if (!c.on && !c.hidden && Math.abs(p.x - c.x) < 0.8 && Math.abs(p.y - c.y) < 2) {
      c.on = true; S.check = { x: c.x, y: c.y }; Audio.play("check"); fx.burst(c.x, c.y + 2.3, C_STAR, 16, 4, 0.16, 0.6, 3); fx.text(c.x, c.y + 3, "存档点！", "info");
      const cloth = c.mesh.userData.cloth; cloth.material = toon(0x5ad8ff);
    }
    // 模型
    if (p.flip > 0) p.flip = Math.max(0, p.flip - dt * 2.6);
    p.model.position.set(p.x, p.y, 0);
    const want = p.face > 0 ? Math.PI / 2 - 0.5 : -Math.PI / 2 + 0.5;
    p.model.rotation.y += (want - p.model.rotation.y) * Math.min(1, dt * 16);
    p.model.visible = !(p.inv > 0 && Math.floor(p.inv * 14) % 2 === 0) || p.inv > 50;
    if (p.hurtT > 0) flash(p.model, Math.floor(p.hurtT * 20) % 2 === 0); else flash(p.model, false);
    animDog(p.model, { t: S.t, run: p.ground ? Math.min(1, Math.abs(p.vx) / PH.run) : 0, air: clamp(p.vy / 12, -1, 1), ground: p.ground, flip: p.flip > 0 ? 1 - p.flip : 0, bark: p.barkT > 0 ? p.barkT / 0.2 : 0, squash: p.squash > 0 ? p.squash : 0 });
    const gy = groundBelow(p.x, p.y);
    p.blob.visible = gy != null && p.y - gy < 8;
    if (gy != null) { p.blob.position.set(p.x, gy + 0.03, 0); p.blob.scale.setScalar(Math.max(0.3, 0.9 - (p.y - gy) * 0.08)); }
  }
  function bark() {
    const p = S.p;
    p.barkCd = 0.3; p.barkT = 0.2;
    const m = new THREE.Mesh(G.torus, toon(0xbfeaff, { basic: true, transparent: true, opacity: 0.9 }).clone());
    addOutline(m, 0.6);
    m.rotation.y = Math.PI / 2;
    const b = { x: p.x + p.face * 0.55, y: p.y + 0.6, vx: p.face * 13 + p.vx * 0.3, life: 0.42, mesh: m, hit: new Set(), w: 0.6, h: 0.6 };
    m.position.set(b.x, b.y, 0);
    scene.add(m);
    S.barks.push(b);
    Audio.play("bark");
    fx.text(p.x + p.face * 0.6, p.y + 1.4, "汪!", "bark");
  }
  function updateBarks(dt) {
    for (let k = S.barks.length - 1; k >= 0; k--) {
      const b = S.barks[k];
      b.life -= dt; b.x += b.vx * dt;
      const s = 0.4 + (0.42 - b.life) * 1.6;
      b.mesh.position.set(b.x, b.y, 0); b.mesh.scale.set(s, s, s * 0.5); b.mesh.material.opacity = Math.min(0.9, b.life * 4);
      let dead = b.life <= 0;
      const i = Math.floor(b.x), j = Math.floor(b.y);
      if (!dead && solid(i, j)) { const t = tile(i, j); if (t === T.BRICK || t === T.BOX) hitBlock(i, j); dead = true; fx.burst(b.x, b.y, C_DUST, 5, 2, 0.12, 0.25); }
      const box = { x: b.x, y: b.y - 0.3, w: 0.7, h: 0.7 };
      if (!dead) for (const e of S.enemies) if (e.alive && !b.hit.has(e) && overlap(box, e)) { b.hit.add(e); killEnemy(e, "bark"); dead = true; break; }
      if (!dead && S.boss && !S.bossDone && S.intro <= 0 && overlap(box, S.boss)) { hitBoss(1); dead = true; }
      // 汪汪波能戳破泡泡（不会被挡下）
      for (const s of S.shots) if (s.kind === "bubble" && s.life > 0 && Math.abs(s.x - b.x) < 0.8 && Math.abs(s.y - b.y) < 0.8) { s.life = 0; fx.burst(s.x, s.y, C_BUB, 8, 2.5, 0.12, 0.4, -2); Audio.play("pop"); }
      if (dead) { scene.remove(b.mesh); b.mesh.material.dispose(); S.barks.splice(k, 1); }
    }
  }

  /* ============ 移动平台 ============ */
  function updateMovers(dt) {
    for (const m of lv.movers) {
      const ox = m.x, oy = m.y;
      if (m.kind === "h") m.x = m.x0 + Math.sin(S.t * 0.9 + m.ph) * m.range;
      else if (m.kind === "v") m.y = m.y0 + Math.sin(S.t * 0.9 + m.ph) * m.range;
      else {
        if (m.state === 1) { m.t -= dt; m.mesh.position.x = m.x + Math.sin(S.t * 60) * 0.05; if (m.t <= 0) { m.state = 2; m.vy = 0; } }
        else if (m.state === 2) { m.vy -= GRAV * 0.5 * dt; m.y += m.vy * dt; if (m.y < -4) { m.state = 3; m.t = 2.5; m.mesh.visible = false; } }
        else if (m.state === 3) { m.t -= dt; if (m.t <= 0) { m.state = 0; m.y = m.y0; m.mesh.visible = true; fx.burst(m.x, m.y, C_DUST, 8, 2, 0.2, 0.4, 0); } }
      }
      m.dx = m.x - ox; m.dy = m.y - oy;
      if (m.state !== 1) m.mesh.position.x = m.x;
      m.mesh.position.y = m.y;
    }
    for (const s of lv.springs) { s.t -= dt; const k = s.t > 0 ? 1.5 - s.t : 1; s.mesh.userData.coil.scale.y = Math.min(1.4, k); s.mesh.userData.top.position.y = 0.58 * Math.min(1.4, k); }
    for (const b of lv.bricks.values()) if (b.bump > 0) { b.bump -= dt; b.mesh.position.y = b.j + 0.5 + Math.sin((b.bump / 0.2) * Math.PI) * 0.2; }
    for (const c of lv.checkpoints) if (c.mesh) c.mesh.userData.cloth.rotation.y = Math.sin(S.t * 4 + c.x) * 0.2;
  }

  /* ============ Boss ============ */
  function makeBoss() {
    const key = S.L.boss, def = BOSSES[key], a = lv.arena;
    const model = makeEnemy(key);
    scene.add(model);
    const hp = Math.round(def.hp * S.diff.bhp);
    const b = { key, def, x: a.x1 - 4, y: key === "crow" ? a.y + 6 : a.y, vx: 0, vy: 0, w: def.w, h: def.h, hp, maxHp: hp, face: -1, state: "idle", t: 1.2, phase: 1, inv: 0, model, stun: 0, wind: 0, last: "" };
    b.blob = makeBlob(); scene.add(b.blob); b.blob.scale.setScalar(2.6);
    S.boss = b;
  }
  function resetBoss() {
    const b = S.boss, a = lv.arena;
    b.x = a.x1 - 4; b.y = b.key === "crow" ? a.y + 6 : a.y; b.vx = b.vy = 0; b.state = "idle"; b.t = 1.5; b.stun = 0; b.wind = 0;
    S.arenaOn = false; ui.boss(null);
  }
  function lockArena() {
    S.arenaOn = true;
    const hc = lv.checkpoints.find((c) => c.hidden);
    if (hc) S.check = { x: hc.x, y: hc.y };
    if (!S.boss) makeBoss();
    S.intro = 1.8;
    ui.boss(S.boss); ui.cutin(S.boss.def);
    Audio.music(Audio.TRACK.boss);
    Audio.play(CRY[S.boss.key]);
  }
  function hitBoss(dmg) {
    const b = S.boss;
    if (b.inv > 0 || S.bossDone) return;
    if (b.stun > 0) dmg *= 2;
    b.hp -= dmg; b.inv = dmg > 1 ? 0.5 : 0.08;
    flash(b.model, true); b.flashT = 0.08;
    Audio.play("bossHit");
    fx.burst(b.x, b.y + b.h * 0.6, C_STAR, dmg > 1 ? 18 : 6, dmg > 1 ? 6 : 3, 0.2, 0.4);
    if (dmg > 1) { fx.text(b.x, b.y + b.h + 0.4, "CRITICAL!", "pow big"); shake = Math.max(shake, 0.3); hitstop = 0.08; }
    if (b.phase === 1 && b.hp <= b.maxHp / 2) { b.phase = 2; fx.text(b.x, b.y + b.h + 1, "生气了！！", "pow big"); ui.toast(`${b.def.name}进入狂暴状态！`); }
    ui.boss(b);
    if (b.hp <= 0) bossDown();
  }
  function bossDown() {
    const b = S.boss;
    S.bossDone = true; S.arenaOn = false;
    timeScale = 0.25;
    for (let i = 0; i < 4; i++) setTimeout(() => S && fx.burst(b.x + rnd(-1, 1), b.y + rnd(0.5, 2), C_STAR, 30, 7, 0.26, 0.8), i * 160);
    Audio.play("boom"); Audio.play("win");
    S.shots.forEach((s) => scene.remove(s.mesh)); S.shots.length = 0;
    scene.remove(b.model, b.blob);
    for (let i = 0; i < 12; i++) dropBone(b.x, b.y + 1.5);
    ui.boss(null);
    ui.banner(`打败了${b.def.name}！`, "去拿终点的金骨头吧");
    Audio.music(S.L.music);
    const g = lv.goal || { x: lv.arena.x1 + 3, y: lv.arena.y };
    const m = makeTrophy(); m.position.set(g.x, g.y, 0); scene.add(m);
    S.trophy = { x: g.x, y: g.y, mesh: m, w: 1.4, h: 2 };
  }
  // 敌方子弹：r 半径；g 重力；kind wave 是贴地冲击波
  function shot(x, y, vx, vy, { r = 0.32, g = 0, color = 0xff6a8a, kind = "ball", life = 5, home = 1 } = {}) {
    let mesh;
    if (kind === "bubble") { mesh = new THREE.Mesh(G.sph, toon(0xbff0ff, { transparent: true, opacity: 0.65 })); mesh.scale.setScalar(r * 2); addOutline(mesh, 0.8); const hl = new THREE.Mesh(G.sph, toon(0xffffff, { basic: true })); hl.scale.setScalar(0.25); hl.position.set(-0.18, 0.2, 0.35); mesh.add(hl); }
    else if (kind === "wave") { mesh = new THREE.Mesh(G.torus, toon(0xffffff, { basic: true, transparent: true, opacity: 0.85 }).clone()); mesh.scale.set(0.9, 0.9, 0.6); mesh.rotation.y = Math.PI / 2; addOutline(mesh, 0.7); }
    else if (kind === "fish") { mesh = makeEnemy("fish", 0.8); }
    else if (kind === "feather") { mesh = new THREE.Mesh(G.cone, toon(0x3a3550)); mesh.scale.set(0.2, 0.7, 0.12); addOutline(mesh, 0.7); }
    else { mesh = new THREE.Mesh(G.sph, toon(color, { basic: true })); mesh.scale.setScalar(r * 2); addOutline(mesh, 1); }
    mesh.position.set(x, y, 0.2);
    scene.add(mesh);
    S.shots.push({ x, y, vx, vy, r, g, kind, life, mesh, home });
  }
  function warnMark(x, y, dur) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 24), new THREE.MeshBasicMaterial({ color: 0xff3a5a, transparent: true, opacity: 0.8, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, y + 0.05, 0.3); scene.add(m);
    S.shots.push({ x, y: -99, vx: 0, vy: 0, r: 0, g: 0, kind: "mark", life: dur, mesh: m });
  }
  function updateShots(dt) {
    const p = S.p;
    for (let k = S.shots.length - 1; k >= 0; k--) {
      const s = S.shots[k];
      s.life -= dt;
      if (s.kind !== "mark") {
        if (s.kind === "bubble") { // 泡泡：慢慢拐向雪球，上下晃
          if (s.home) { const dx = p.x - s.x, dy = p.y + 0.5 - s.y, l = Math.hypot(dx, dy) || 1; s.vx += (dx / l) * 2.2 * dt; s.vy += (dy / l) * 2.2 * dt; const sp = Math.hypot(s.vx, s.vy); if (sp > 3.6) { s.vx *= 3.6 / sp; s.vy *= 3.6 / sp; } }
          s.vy += Math.sin(S.t * 5 + s.x) * 0.6 * dt;
          if (s.life < 0.3) s.mesh.scale.setScalar(s.r * 2 * (1 + (0.3 - s.life) * 2));
        }
        s.vy -= s.g * dt; s.x += s.vx * dt; s.y += s.vy * dt;
        s.mesh.position.set(s.x, s.y, 0.2);
        if (s.kind === "fish" || s.kind === "feather") s.mesh.rotation.z = Math.atan2(s.vy, s.vx) - (s.kind === "feather" ? Math.PI / 2 : 0);
        if (s.kind === "fish") s.mesh.rotation.y = Math.PI / 2;
        if (s.kind === "wave") s.mesh.scale.set(0.9 + Math.sin(S.t * 20) * 0.1, 0.9, 0.6);
        const hit = s.kind === "wave" ? Math.abs(p.x - s.x) < 0.5 && p.y < s.y + 0.8 : Math.abs(p.x - s.x) < s.r + p.w / 2 - 0.05 && p.y < s.y + s.r && p.y + p.h > s.y - s.r;
        if (hit && !p.dead) hurt(s.x);
        const gy = s.kind === "wave" ? null : groundBelow(s.x, s.y + 0.3);
        if (s.kind !== "wave" && gy != null && s.y < gy + s.r * 0.5 && s.vy < 0) { s.life = 0; fx.burst(s.x, s.y, s.kind === "fish" ? [0x4ab8ff, 0xffffff] : [0xff6a8a, 0xffffff], 6, 3, 0.14, 0.3); }
        if (s.x < lv.arena.x0 - 1 || s.x > lv.arena.x1 + 2) s.life = 0;
      } else s.mesh.scale.setScalar(1 + Math.sin(S.t * 18) * 0.12);
      if (s.life <= 0 || s.y < -4) { scene.remove(s.mesh); S.shots.splice(k, 1); }
    }
  }
  function nextMove(b) {
    const ph2 = b.phase > 1;
    const list = b.key === "goose" ? ["charge", "honk", "leap"] : b.key === "cat" ? ["throw", "flop", ph2 ? "rain" : "throw"]
      : b.key === "shrimp" ? ["charge", "bubble", "leap", ph2 ? "whirl" : "bubble"] : ["feather", "dive", ph2 ? "summon" : "gust"];
    let m; do m = list[(Math.random() * list.length) | 0]; while (m === b.last && Math.random() < 0.7);
    b.last = m; b.state = m; b.t = 0; b.step = 0;
  }
  function updateBoss(dt) {
    const b = S.boss, p = S.p, a = lv.arena, sp = S.diff.bspd * (b.phase > 1 ? 1.2 : 1), floor = a.y;
    b.inv -= dt; b.stun -= dt;
    if (b.flashT > 0) { b.flashT -= dt; if (b.flashT <= 0) flash(b.model, false); }
    if (S.intro > 0) { S.intro -= dt; b.vx = 0; }
    else if (b.stun > 0) { b.vx = 0; if (Math.random() < 0.3) fx.burst(b.x, b.y + b.h + 0.2, [0xffd23a], 1, 1, 0.14, 0.4, -2); }
    else if (b.key === "crow") updateCrow(b, p, a, sp, dt, floor);
    else updateGround(b, p, a, sp, dt, floor);
    // 走地 Boss 的重力和地面
    if (b.key !== "crow") {
      b.vy -= GRAV * dt; b.y += b.vy * dt;
      if (b.y <= floor) { if (b.vy < -10) onBossLand(b, floor); b.y = floor; b.vy = 0; b.air = false; }
    }
    b.x += b.vx * dt;
    if (b.x < a.x0 + b.w / 2 + 0.3) { b.x = a.x0 + b.w / 2 + 0.3; if (b.state === "charge" && b.step === 1) bossWall(b); }
    if (b.x > a.x1 + 0.7 - b.w / 2) { b.x = a.x1 + 0.7 - b.w / 2; if (b.state === "charge" && b.step === 1) bossWall(b); }
    if (b.state !== "charge" || b.step !== 1) b.face = p.x < b.x ? -1 : 1;
    // 接触：从上面踩到是攻击，其他情况受伤
    if (!p.dead && S.intro <= 0 && overlap(p, { x: b.x, y: b.y, w: b.w * 0.85, h: b.h * 0.9 })) {
      if (p.vy < 0 && p.prevY >= b.y + b.h * 0.55) { hitBoss(3); bounce(14); fx.text(b.x, b.y + b.h + 0.3, "POW!", "pow"); }
      else hurt(b.x);
    }
    // 模型
    b.model.position.set(b.x, b.y, 0);
    const want = b.face > 0 ? Math.PI / 2 - 0.45 : -Math.PI / 2 + 0.45;
    b.model.rotation.y += (want - b.model.rotation.y) * Math.min(1, dt * 8);
    b.model.rotation.z = b.stun > 0 ? Math.sin(S.t * 8) * 0.12 : 0;
    animEnemy(b.model, S.t, Math.min(1, Math.abs(b.vx) / 3), b.wind, 0);
    b.blob.position.set(b.x, floor + 0.03, 0); b.blob.scale.setScalar(Math.max(1, 2.6 - (b.y - floor) * 0.2));
  }
  function bossWall(b) {
    b.vx = 0; b.stun = 1.6; b.state = "idle"; b.t = 1.6;
    shake = Math.max(shake, set.shake ? 0.4 : 0); Audio.play("boom");
    fx.burst(b.x + b.face * b.w / 2, b.y + 1, C_DUST, 16, 5, 0.25, 0.5);
    fx.text(b.x, b.y + b.h + 0.4, "撞晕了！快踩！", "info");
  }
  function onBossLand(b, floor) {
    shake = Math.max(shake, set.shake ? 0.35 : 0); Audio.play("boom");
    fx.burst(b.x, floor, C_DUST, 18, 5, 0.25, 0.5, 6);
    const sp = 5.5 * S.diff.bspd;
    shot(b.x - b.w / 2, floor, -sp, 0, { kind: "wave", life: 3 }); shot(b.x + b.w / 2, floor, sp, 0, { kind: "wave", life: 3 });
    if (b.state === "flop") { b.stun = 1.3; b.state = "idle"; b.t = 1.3; fx.text(b.x, b.y + b.h + 0.4, "趴住了！快踩！", "info"); }
  }
  function updateGround(b, p, a, sp, dt, floor) {
    b.t += dt; b.wind = 0;
    switch (b.state) {
      case "idle": {
        b.vx = (p.x < b.x ? -1 : 1) * 2.2 * sp;
        if (Math.abs(p.x - b.x) < 2) b.vx *= 0.3;
        if (b.t > 1.6 / sp) nextMove(b);
        break; }
      case "charge":
        if (b.step === 0) { b.vx = 0; b.wind = 1; if (b.t > 0.75 / Math.sqrt(sp)) { b.step = 1; Audio.play(CRY[b.key]); } else if (b.t < dt * 1.5) { fx.text(b.x, b.y + b.h + 0.5, "！", "warn"); Audio.play("warn"); } }
        else { b.vx = b.face * 11 * sp; if (Math.random() < 0.5) fx.burst(b.x - b.face, floor + 0.2, C_DUST, 1, 2, 0.2, 0.4, 2); }
        break;
      case "honk":
        b.vx = 0; b.wind = 1;
        if (b.step < (b.phase > 1 ? 2 : 1) && b.t > 0.55 + b.step * 0.7) { b.step++; Audio.play("honk"); fx.ring(b.x, b.y + b.h, 0xffffff, 0.5, 3, 0.4); const s = 6.5 * sp; shot(b.x - b.w / 2, floor, -s, 0, { kind: "wave", life: 4 }); shot(b.x + b.w / 2, floor, s, 0, { kind: "wave", life: 4 }); }
        if (b.t > 0.6 + (b.phase > 1 ? 2 : 1) * 0.7) { b.state = "idle"; b.t = 0; }
        break;
      case "leap":
        if (b.step === 0) { b.wind = 1; b.vx = 0; if (b.t > 0.45) { b.step = 1; const tAir = 1.0; b.vy = (GRAV * tAir) / 2; b.vx = clamp((p.x - b.x) / tAir, -12, 12); Audio.play("jump"); } }
        else if (b.vy === 0 && b.t > 0.6) { b.state = "idle"; b.t = 0; b.vx = 0; }
        break;
      case "throw":
        b.vx = 0; b.wind = 0.6;
        if (b.step < (b.phase > 1 ? 5 : 3) && b.t > 0.4 + b.step * 0.32) {
          b.step++; Audio.play("meow");
          const tx = p.x + rnd(-1.5, 1.5), tAir = 1.0 + Math.random() * 0.3, g = 18;
          shot(b.x, b.y + b.h, (tx - b.x) / tAir, (g * tAir) / 2 + (floor - (b.y + b.h)) / tAir, { kind: "fish", g, r: 0.4 });
        }
        if (b.t > 0.6 + (b.phase > 1 ? 5 : 3) * 0.32) { b.state = "idle"; b.t = 0; }
        break;
      case "flop":
        if (b.step === 0) { b.vx = 0; b.wind = 1; if (b.t > 0.4) { b.step = 1; b.vy = 21; b.vx = 0; b.tx = p.x; Audio.play("meow"); } }
        else if (b.step === 1) { b.vx = clamp((b.tx - b.x) * 3, -14, 14); if (b.vy < 0) { b.step = 2; b.hang = 0.35; warnMark(b.tx, floor, 0.6); b.vx = 0; } }
        else if (b.step === 2) { b.hang -= dt; b.vy = b.hang > 0 ? 0 : -26; }
        break;
      case "rain":
        b.vx = 0; b.wind = 1;
        if (b.step < 6 && b.t > 0.3 + b.step * 0.35) { b.step++; const x = clamp(p.x + rnd(-3, 3), a.x0 + 1, a.x1); warnMark(x, floor, 0.75); setTimeout(() => S && S.boss && !S.bossDone && shot(x, floor + 11, 0, -4, { kind: "fish", g: 14, r: 0.4 }), 200); }
        if (b.t > 2.6) { b.state = "idle"; b.t = 0; }
        break;
      case "bubble": { // 大虾王：吐出会慢慢追人的泡泡（汪汪波能戳破）
        b.vx = 0; b.wind = 0.8;
        const n = b.phase > 1 ? 6 : 4;
        if (b.step < n && b.t > 0.4 + b.step * 0.28) {
          b.step++; Audio.play("bubble");
          const an = Math.atan2(p.y + 0.5 - (b.y + 1.2), p.x - b.x) + rnd(-0.5, 0.5);
          shot(b.x + b.face * 1.2, b.y + 1.2, Math.cos(an) * 3.2 * sp, Math.sin(an) * 3.2 * sp, { kind: "bubble", r: 0.42, life: 5 });
        }
        if (b.t > 0.6 + n * 0.28) { b.state = "idle"; b.t = 0; }
        break; }
      case "whirl": // 狂暴后：原地转圈，泡泡向四周散开
        b.vx = 0; b.wind = 1; b.model.rotation.y += 0.5;
        if (b.step < 2 && b.t > 0.5 + b.step * 0.7) {
          b.step++; Audio.play("snap"); fx.ring(b.x, b.y + 1, 0xbff0ff, 0.5, 3.5, 0.4);
          for (let i = 0; i < 10; i++) { const an = (i / 10) * Math.PI * 2 + b.step * 0.3; shot(b.x, b.y + 1.1, Math.cos(an) * 3.6 * sp, Math.sin(an) * 3.6 * sp, { kind: "bubble", r: 0.38, life: 3.2, home: 0 }); }
        }
        if (b.t > 2.0) { b.state = "idle"; b.t = 0; }
        break;
    }
  }
  function updateCrow(b, p, a, sp, dt, floor) {
    b.t += dt; b.wind = 0;
    const hoverY = floor + 5.5 + Math.sin(S.t * 2) * 0.4;
    switch (b.state) {
      case "idle": {
        const tx = clamp(p.x + Math.sin(S.t * 0.7) * 4, a.x0 + 2, a.x1 - 1);
        b.vx = clamp((tx - b.x) * 1.5, -5 * sp, 5 * sp); b.y += (hoverY - b.y) * Math.min(1, dt * 3);
        if (b.t > 1.5 / sp) nextMove(b);
        break; }
      case "feather": {
        b.vx *= 0.9; b.wind = 1;
        const n = b.phase > 1 ? 7 : 5, waves = b.phase > 1 ? 2 : 1;
        if (b.step < waves && b.t > 0.5 + b.step * 0.6) {
          b.step++; Audio.play("caw");
          const base = Math.atan2(p.y + 0.5 - b.y, p.x - b.x);
          for (let i = 0; i < n; i++) { const an = base + (i / (n - 1) - 0.5) * 1.1; shot(b.x, b.y, Math.cos(an) * 7 * sp, Math.sin(an) * 7 * sp, { kind: "feather", r: 0.28 }); }
        }
        if (b.t > 0.8 + waves * 0.6) { b.state = "idle"; b.t = 0; }
        break; }
      case "dive":
        if (b.step === 0) { b.vx = 0; b.wind = 1; b.tx = p.x; if (b.t < dt * 1.5) { fx.text(b.x, b.y + b.h, "！", "warn"); Audio.play("warn"); warnMark(p.x, floor, 0.7); } if (b.t > 0.7 / Math.sqrt(sp)) { b.step = 1; Audio.play("caw"); const dx = b.tx - b.x, dy = floor - b.y, l = Math.hypot(dx, dy); b.dvx = (dx / l) * 15 * sp; b.dvy = (dy / l) * 15 * sp; } }
        else if (b.step === 1) { b.vx = b.dvx; b.y += b.dvy * dt; if (b.y <= floor) { b.y = floor; b.vx = 0; b.step = 2; b.stun = 1.6; shake = Math.max(shake, set.shake ? 0.4 : 0); Audio.play("boom"); fx.burst(b.x, floor, C_DUST, 20, 5, 0.25, 0.5); fx.text(b.x, b.y + b.h + 0.4, "卡住了！快踩！", "info"); } }
        else { b.vx = 0; b.y += (hoverY - b.y) * Math.min(1, dt * 2); if (b.y > hoverY - 0.5) { b.state = "idle"; b.t = 0; } }
        break;
      case "gust":
        b.vx = 0; b.wind = 1;
        p.wind = (p.x < b.x ? -1 : 1) * 4.5 * sp;
        if (Math.random() < 0.6) fx.burst(b.x + (p.x < b.x ? -1 : 1) * rnd(1, 8), floor + rnd(0.5, 4), [0xffffff, 0xe8e0ff], 1, 0.5, 0.16, 0.5, 0);
        if (b.t > 0.4 && b.step === 0) { b.step = 1; Audio.play("dash"); }
        if (b.t > 2.0) { p.wind = 0; b.state = "idle"; b.t = 0; }
        break;
      case "summon":
        b.vx = 0; b.wind = 1;
        if (b.step === 0 && b.t > 0.5) { b.step = 1; Audio.play("caw"); for (const dx of [-3, 3]) { const e = spawnEnemy("crowling", clamp(b.x + dx, a.x0 + 2, a.x1 - 1), floor + 3); e.x0 = e.x; } }
        if (b.t > 1.2) { b.state = "idle"; b.t = 0; }
        break;
    }
    if (b.state !== "gust") p.wind = 0;
  }

  /* ============ 镜头 ============ */
  function updateCamera(dt, snap) {
    const p = S.p, aspect = camera.aspect;
    let tx, ty, dist = aspect < 0.8 ? 20 : aspect < 1.2 ? 17 : 15;
    if (S.arenaOn || (S.boss && !S.bossDone && S.intro > 0)) { const a = lv.arena; tx = (a.x0 + a.x1 + 1) / 2; ty = a.y + 4.2; dist = Math.max(dist, aspect < 1 ? 30 : 19); }
    else { tx = p.x + p.face * 1.6; ty = Math.max(p.y, 3.2) + 1.2; }
    const half = Math.tan((camera.fov * Math.PI) / 360) * dist * aspect;
    tx = clamp(tx, half - 2, lv.W - half + 2);
    const k = snap ? 1 : Math.min(1, dt * 4);
    camT.x += (tx - camT.x) * k;
    const ky = snap ? 1 : Math.min(1, dt * (p.y > camT.y + 2 || p.y < camT.y - 4 ? 6 : 2.5));
    camT.y += (ty - camT.y) * ky;
    camL.z += (dist - camL.z) * (snap ? 1 : Math.min(1, dt * 2));
    shake = Math.max(0, shake - dt * 1.8);
    const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
    camera.position.set(camT.x + sx, camT.y + 1.6 + sy, camL.z || dist);
    camera.lookAt(camT.x + sx, camT.y + sy, 0);
  }

  /* ============ 每帧 ============ */
  function update(rdt) {
    if (!S) return;
    timeScale += (1 - timeScale) * Math.min(1, rdt * 1.5);
    if (hitstop > 0) { hitstop -= rdt; fx.update(rdt * 0.2, camera); return; }
    const dt = Math.min(0.033, rdt) * timeScale;
    S.t += dt;
    updateMovers(dt);
    updatePlayer(dt);
    for (const e of S.enemies) if (e.alive || e.dying != null) updateEnemy(e, dt);
    if (S.t % 3 < dt) S.enemies = S.enemies.filter((e) => !e.gone);
    updateBarks(dt);
    updatePickups(dt);
    // Boss 战
    if (lv.arena && !S.bossDone && !S.arenaOn && !S.p.dead && S.p.x > lv.arena.x0 + 3) lockArena();
    if (S.boss && !S.bossDone && (S.arenaOn || S.intro > 0)) updateBoss(dt);
    updateShots(dt);
    // 终点
    if (S.trophy && !S.ended) {
      S.trophy.mesh.userData.bone.rotation.y += dt * 2; S.trophy.mesh.userData.bone.position.y = 1.4 + Math.sin(S.t * 3) * 0.12;
      if (overlap(S.p, { x: S.trophy.x, y: S.trophy.y, w: 1.4, h: 2.4 })) {
        S.ended = true; S.endT = 2.2; Audio.play("win"); Audio.music(null);
        fx.burst(S.trophy.x, S.trophy.y + 1.5, C_STAR, 40, 8, 0.25, 1.0, 4);
        ui.banner("STAGE CLEAR!", `${S.L.name} 通关`);
        S.p.inv = 99;
      }
    }
    if (S.ended) { S.endT -= rdt; S.p.vx = 0; if (S.endT <= 0) return finish(); }
    updateLevel(lv, S.t, dt);
    // 海底：周围不停冒小气泡
    if (PH.water && Math.random() < dt * 10) fx.burst(camT.x + rnd(-14, 14), camT.y - rnd(4, 7), C_BUB, 1, 0.3, 0.1 + Math.random() * 0.08, 3.5, -1.2, rnd(-3, 1));
    fx.update(dt, camera);
    updateCamera(rdt, false);
    ui.frame(S);
  }
  function finish() {
    const res = { level: S.L.id, diff: S.diff, time: S.t, bones: S.bones, bonesTotal: S.bonesTotal, stars: [...S.stars], deaths: S.deaths };
    const cb = S.onEnd;
    stop();
    cb && cb(res);
  }
  return {
    start, stop, update,
    get running() { return !!S; },
    get state() { return S; },
    debug: () => ({ S, lv, hurt, hitBoss, lockArena }),
  };
}
