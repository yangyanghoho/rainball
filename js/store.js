// 本地存档 + 可选 WebDAV 多设备同步
// js/sync.js 和 js/docsync.js 是普通脚本（各应用共用），在 index.html 里先于本模块加载
const KEY = "xueqiu.v1";
export const DEF_SET = { theme: "auto", quality: "auto", sfx: 0.8, music: 0.5, shake: true, btn: 1, diff: "easy", level: "land" };
const isObj = (o) => o && typeof o === "object" && !Array.isArray(o);
function normalize(d) {
  d = isObj(d) ? d : {};
  return {
    set: { ...DEF_SET, ...(isObj(d.set) ? d.set : {}) },
    cleared: isObj(d.cleared) ? d.cleared : {},     // { 关卡: 通关过的最高难度等级 1-4 }
    best: isObj(d.best) ? d.best : {},               // { 关卡: 最高分 }
    stars: Array.isArray(d.stars) ? d.stars : [],    // 收集到的星星 id
    stats: { runs: 0, clears: 0, deaths: 0, bones: 0, ...(isObj(d.stats) ? d.stats : {}) },
    seenHelp: !!d.seenHelp,
  };
}
export const store = (() => { try { return normalize(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { return normalize({}); } })();
export const addStat = (k, n = 1) => { store.stats[k] = (store.stats[k] || 0) + n; };
const writeRaw = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch {} };
// 同步规则：通关难度和最高分取最大；星星取并集；累计数据按设备分开记再相加；只同步难度
export const SYNC = window.createDocAdapter({
  store, metaKey: "xueqiu.syncmeta", deviceKey: "xueqiu.device",
  fields: { cleared: "maxmap", best: "maxmap", stars: "set", stats: "counter" },
  settings: ["diff"], settingsKey: "set", write: writeRaw,
});
export const save = () => { const c = SYNC.track(); writeRaw(); if (c) dispatchEvent(new Event("xueqiu:changed")); };
export const Sync = window.createSync({ app: "xueqiu", file: "xueqiu.json", accountKey: "xueqiu.sync", changeEvent: "xueqiu:changed", ...SYNC.adapter });

export function exportData() {
  const { seenHelp, ...rest } = store;
  return JSON.stringify({ app: "xueqiu", v: 1, at: new Date().toISOString(), ...rest }, null, 2);
}
function replaceAll(n) {
  const keep = store.set;
  for (const k of Object.keys(store)) delete store[k];
  Object.assign(store, n, { seenHelp: true });
  store.set = Object.assign(keep, n.set);
}
export function importData(text) {
  const d = JSON.parse(text);
  if (!d || d.app !== "xueqiu") throw new Error("这不是雪球大冒险的存档文件");
  SYNC.reset(); replaceAll(normalize(d)); save();
}
export function resetAll() { SYNC.reset(); replaceAll(normalize({ set: store.set })); save(); }
