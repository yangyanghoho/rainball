// 合成音效和音乐：全部用 WebAudio 实时生成，不需要音频文件
let ctx = null, master, sfxBus, musBus, noiseBuf, verb;
let vol = { sfx: 0.8, music: 0.5 };
const last = {};

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    musBus = ctx.createGain(); musBus.connect(master);
    // 简单的回声，让音乐更有空间感
    verb = ctx.createDelay(0.5); verb.delayTime.value = 0.22;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    musBus.connect(verb); verb.connect(fb).connect(verb); verb.connect(wet).connect(master);
    setVol(vol.sfx, vol.music);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  resumeMusic();
}
export function suspend(on) { if (ctx) (on ? ctx.suspend() : ctx.resume()).catch(() => {}); }
export function setVol(s, m) {
  vol = { sfx: s, music: m };
  if (!ctx) return;
  sfxBus.gain.value = s * 0.9;
  musBus.gain.value = m * 0.5;
}

function env(g, t, a, peak, dec) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function tone({ type = "sine", f0 = 440, f1 = f0, dur = 0.15, peak = 0.3, a = 0.004, t = 0, bus = sfxBus, filt, q = 1200, detune = 0 }) {
  const now = ctx.currentTime + t;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.detune.value = detune;
  o.frequency.setValueAtTime(f0, now);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
  env(g, now, a, peak, dur);
  let node = o;
  if (filt) { const f = ctx.createBiquadFilter(); f.type = filt; f.frequency.value = q; node.connect(f); node = f; }
  node.connect(g).connect(bus);
  o.start(now); o.stop(now + a + dur + 0.05);
}
function noise({ dur = 0.2, peak = 0.3, type = "lowpass", f0 = 2000, f1 = f0, q = 0.8, a = 0.002, t = 0, bus = sfxBus }) {
  const now = ctx.currentTime + t;
  const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, now);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), now + dur);
  const g = ctx.createGain(); env(g, now, a, peak, dur);
  s.connect(f).connect(g).connect(bus);
  s.start(now, Math.random() * 0.5); s.stop(now + a + dur + 0.05);
}
const arp = (notes, type = "triangle", gap = 0.06, dur = 0.12, peak = 0.13) => notes.forEach((f, i) => tone({ type, f0: f, dur, peak, t: i * gap }));

const SFX = {
  jump: () => tone({ type: "square", f0: 320, f1: 720, dur: 0.12, peak: 0.1, filt: "lowpass", q: 2600 }),
  jump2: () => { tone({ type: "square", f0: 520, f1: 1180, dur: 0.12, peak: 0.09, filt: "lowpass", q: 3200 }); tone({ type: "sine", f0: 1400, f1: 2000, dur: 0.1, peak: 0.06, t: 0.05 }); },
  land: () => noise({ dur: 0.06, peak: 0.08, type: "lowpass", f0: 600 }),
  bark: () => { tone({ type: "sawtooth", f0: 620, f1: 300, dur: 0.11, peak: 0.2, filt: "bandpass", q: 1100 }); tone({ type: "square", f0: 760, f1: 420, dur: 0.07, peak: 0.06, filt: "lowpass", q: 2000 }); },
  stomp: () => { tone({ type: "square", f0: 180, f1: 520, dur: 0.1, peak: 0.16 }); noise({ dur: 0.08, peak: 0.12, f0: 2400, f1: 500 }); },
  pop: () => { tone({ type: "sine", f0: 300, f1: 900, dur: 0.1, peak: 0.16 }); noise({ dur: 0.08, peak: 0.08, type: "bandpass", f0: 1800 }); },
  bone: () => { tone({ type: "square", f0: 988, dur: 0.05, peak: 0.07, filt: "lowpass", q: 4000 }); tone({ type: "square", f0: 1319, dur: 0.12, peak: 0.07, t: 0.05, filt: "lowpass", q: 4000 }); },
  star: () => arp([784, 988, 1175, 1568, 1976], "triangle", 0.06, 0.18, 0.14),
  heart: () => arp([523, 659, 784, 1047], "sine", 0.07, 0.16, 0.14),
  hurt: () => { tone({ type: "sawtooth", f0: 420, f1: 120, dur: 0.25, peak: 0.18, filt: "lowpass", q: 1400 }); },
  brick: () => { noise({ dur: 0.18, peak: 0.25, type: "bandpass", f0: 900, f1: 300, q: 1.2 }); tone({ type: "square", f0: 160, f1: 70, dur: 0.12, peak: 0.12 }); },
  bump: () => tone({ type: "square", f0: 220, f1: 160, dur: 0.06, peak: 0.1 }),
  spring: () => tone({ type: "sine", f0: 200, f1: 1200, dur: 0.25, peak: 0.18 }),
  check: () => arp([660, 880, 1320], "square", 0.08, 0.12, 0.08),
  fall: () => tone({ type: "triangle", f0: 900, f1: 120, dur: 0.6, peak: 0.16 }),
  boom: () => { noise({ dur: 0.5, peak: 0.45, f0: 1600, f1: 60 }); tone({ type: "sine", f0: 110, f1: 35, dur: 0.45, peak: 0.45 }); },
  warn: () => { tone({ type: "square", f0: 880, dur: 0.08, peak: 0.07, filt: "lowpass", q: 2400 }); tone({ type: "square", f0: 880, dur: 0.08, peak: 0.07, t: 0.12, filt: "lowpass", q: 2400 }); },
  bossHit: () => { tone({ type: "square", f0: 260, f1: 120, dur: 0.12, peak: 0.15 }); noise({ dur: 0.1, peak: 0.16, f0: 3000, f1: 600 }); },
  shoot: () => tone({ type: "triangle", f0: 700, f1: 340, dur: 0.1, peak: 0.08 }),
  honk: () => { tone({ type: "sawtooth", f0: 340, f1: 290, dur: 0.38, peak: 0.24, filt: "bandpass", q: 700 }); tone({ type: "square", f0: 345, f1: 295, dur: 0.38, peak: 0.07, filt: "lowpass", q: 1500 }); },
  meow: () => { tone({ type: "sawtooth", f0: 500, f1: 900, dur: 0.18, peak: 0.16, filt: "bandpass", q: 1400 }); tone({ type: "sawtooth", f0: 900, f1: 420, dur: 0.3, peak: 0.16, t: 0.16, filt: "bandpass", q: 1300 }); },
  caw: () => { tone({ type: "sawtooth", f0: 700, f1: 420, dur: 0.16, peak: 0.2, filt: "bandpass", q: 1000 }); tone({ type: "sawtooth", f0: 680, f1: 400, dur: 0.16, peak: 0.18, t: 0.2, filt: "bandpass", q: 1000 }); },
  snap: () => { noise({ dur: 0.06, peak: 0.4, type: "highpass", f0: 2500 }); tone({ type: "square", f0: 1800, f1: 400, dur: 0.06, peak: 0.12 }); tone({ type: "sine", f0: 160, f1: 60, dur: 0.2, peak: 0.25, t: 0.02 }); },
  bubble: () => { const f = 500 + Math.random() * 400; tone({ type: "sine", f0: f, f1: f * 2.4, dur: 0.09, peak: 0.12 }); tone({ type: "sine", f0: f * 1.5, f1: f * 3, dur: 0.06, peak: 0.06, t: 0.05 }); },
  dash: () => noise({ dur: 0.3, peak: 0.2, type: "bandpass", f0: 400, f1: 2400, q: 1.4 }),
  win: () => { arp([523, 659, 784, 1047, 784, 1047, 1319], "square", 0.11, 0.22, 0.1); tone({ type: "triangle", f0: 262, dur: 1.2, peak: 0.14, t: 0.1 }); },
  lose: () => arp([523, 466, 392, 330, 262], "triangle", 0.14, 0.28, 0.13),
  click: () => tone({ type: "sine", f0: 880, dur: 0.04, peak: 0.08 }),
  go: () => arp([392, 523, 784], "square", 0.09, 0.16, 0.1),
};
const GAP = { bone: 0.04, stomp: 0.03, bossHit: 0.05, shoot: 0.04, land: 0.08, pop: 0.03 };
export function play(name) {
  if (!ctx || ctx.state !== "running" || vol.sfx <= 0) return;
  const t = ctx.currentTime, g = GAP[name] ?? 0.02;
  if (last[name] && t - last[name] < g) return;
  last[name] = t;
  try { SFX[name]?.(); } catch {}
}

/* ---------- 背景音乐：动漫流行风的步进音序器 ---------- */
// 每首：根音（MIDI）、速度、和弦进行（每小节一个，音阶级数）、主旋律（32 个八分音符，数字 = 音阶级数，. = 休止，- = 延长）
const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10];
const TRACKS = [
  { root: 60, bpm: 118, scale: MAJ, prog: [0, 5, 3, 4], lead: "4-5-4-2-0---2-4-5-7-5-4-2---1-2-", wave: "triangle" },       // 0 主页
  { root: 62, bpm: 150, scale: MAJ, prog: [0, 4, 5, 3], lead: "4.4.5.7-7.5.4.2-0.2.4.5.4.2.1---", wave: "square" },         // 1 草原
  { root: 65, bpm: 138, scale: MAJ, prog: [0, 3, 4, 0], lead: "7.5.4.5.7-9.7.5-4.2.4.5.4.2.0---", wave: "triangle" },       // 2 码头（马林巴感）
  { root: 64, bpm: 160, scale: MAJ, prog: [3, 4, 2, 5], lead: "9-7-5-4-5-7-9-b-a-9-7-5-4---2-4-", wave: "square" },         // 3 云端
  { root: 57, bpm: 170, scale: MIN, prog: [0, 5, 3, 4], lead: "0.0.3.4.5.4.3.0-7.7.5.4.3---4-5-", wave: "sawtooth" },       // 4 Boss
  { root: 62, bpm: 112, scale: [0, 2, 3, 5, 7, 9, 10], prog: [0, 3, 6, 4], lead: "4---5-7---9-7-5-4---2-4-5---4---", wave: "triangle" }, // 5 海底（多利亚调式，慢一点、梦幻一点）
];
const CH = [0, 2, 4];
let musTimer = 0, cur = null, step = 0, nextT = 0;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const deg = (tr, d, oct = 0) => { const s = tr.scale, n = s.length, o = Math.floor(d / n); return tr.root + s[((d % n) + n) % n] + 12 * (o + oct); };
const leadDeg = (c) => (c >= "0" && c <= "9" ? +c : c >= "a" && c <= "f" ? 10 + c.charCodeAt(0) - 97 : null);
function schedule() {
  if (!ctx || cur == null) return;
  const tr = TRACKS[cur];
  const spb = 60 / tr.bpm / 2;
  while (nextT < ctx.currentTime + 0.25) {
    const t = nextT - ctx.currentTime;
    const s32 = step % 32, bar = Math.floor(s32 / 8), s8 = s32 % 8;
    const r = tr.prog[bar];
    // 贝斯：根音八分音符跳动
    tone({ type: "triangle", f0: mtof(deg(tr, r, -2)), dur: spb * 0.8, peak: s8 % 2 ? 0.1 : 0.16, t, bus: musBus });
    // 琶音（十六分音符）
    for (let k = 0; k < 2; k++) {
      const n = CH[(s8 * 2 + k) % 3] + (((s8 * 2 + k) % 6) >= 3 ? 7 : 0);
      tone({ type: "square", f0: mtof(deg(tr, r + n, 0)), dur: spb * 0.35, peak: 0.018, t: t + (k * spb) / 2, bus: musBus, filt: "lowpass", q: 2400 });
    }
    // 和弦垫底
    if (s8 === 0) CH.forEach((c) => tone({ type: "sine", f0: mtof(deg(tr, r + c, 0)), dur: spb * 7.5, peak: 0.03, a: 0.06, t, bus: musBus }));
    // 主旋律
    const c = tr.lead[s32], d = leadDeg(c);
    if (d != null) {
      let len = 1; while (tr.lead[(s32 + len) % 32] === "-" && len < 8) len++;
      tone({ type: tr.wave, f0: mtof(deg(tr, d, 1)), dur: spb * len * 0.9, peak: tr.wave === "sawtooth" ? 0.03 : 0.045, a: 0.01, t, bus: musBus, filt: "lowpass", q: 3000, detune: 6 });
    }
    // 鼓：底鼓 1、3 拍，军鼓 2、4 拍，踩镲八分
    if (s8 % 4 === 0) tone({ type: "sine", f0: 140, f1: 45, dur: 0.14, peak: 0.32, t, bus: musBus });
    if (s8 % 4 === 2) noise({ dur: 0.12, peak: 0.11, type: "bandpass", f0: 1800, q: 0.9, t, bus: musBus });
    noise({ dur: 0.03, peak: s8 % 2 ? 0.03 : 0.05, type: "highpass", f0: 7500, t, bus: musBus });
    nextT += spb; step++;
  }
}
export function music(track) {
  if (track === cur && (musTimer || !ctx)) return;
  cur = track;
  clearInterval(musTimer); musTimer = 0;
  if (track == null || !ctx) return;
  step = 0; nextT = ctx.currentTime + 0.1;
  musTimer = setInterval(schedule, 90);
}
function resumeMusic() { if (cur != null && !musTimer) { const t = cur; cur = null; music(t); } }
export const TRACK = { menu: 0, boss: 4 };
