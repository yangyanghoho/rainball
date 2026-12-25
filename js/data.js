// 游戏数据：难度、关卡地图、敌人、Boss。调平衡、改地图只需要动这个文件
//
// 地图图例（一格 = 1 米，地图固定 14 行高，最下面一行是 y=0）
//   #  实心地面          =  单向平台（可以从下面跳上去）   B  砖块（顶 / 汪汪波能打碎）
//   ?  道具箱（顶出骨头或爱心）  ^  尖刺          S  弹簧
//   M  左右移动的平台    V  上下移动的平台    F  踩上去会掉的平台
//   o  骨头   *  星星（每关 3 颗）   h  爱心   C  存档点   P  起点
//   e  地面小怪（可以踩）  f  飞行小怪（可以踩）  s  刺刺怪（不能踩，只能汪汪波）  j  跳跳怪
//   K  Boss 战场起点（之后 28 格是战场）   G  终点（打败 Boss 后出现）

/* ============ 难度 ============ */
// hearts 生命数；inv 受伤无敌秒数；espd 敌人速度；bhp / bspd Boss 血量 / 速度；
// pit 掉坑：safe = 扣 1 心回到刚才站的地方，check = 回到存档点；bossKeep 阵亡后 Boss 是否保留已受的伤害
export const DIFFS = {
  story:  { name: "入门", hearts: 6, inv: 1.8, espd: 0.72, bhp: 0.5, bspd: 0.78, pit: "safe", bossKeep: true, desc: "掉坑不会失败，只扣 1 颗心；Boss 血量减半、动作更慢，阵亡后保留伤害" },
  easy:   { name: "轻松", hearts: 5, inv: 1.5, espd: 0.85, bhp: 0.72, bspd: 0.88, pit: "safe", bossKeep: true, desc: "掉坑只扣 1 颗心；Boss 更弱，阵亡后保留伤害" },
  normal: { name: "标准", hearts: 4, inv: 1.2, espd: 1, bhp: 1, bspd: 1, pit: "safe", bossKeep: false, desc: "标准体验：掉坑扣 1 颗心" },
  hard:   { name: "困难", hearts: 3, inv: 1.0, espd: 1.15, bhp: 1.3, bspd: 1.15, pit: "check", bossKeep: false, desc: "3 颗心，掉坑直接回存档点，Boss 更凶" },
};
export const DIFF_ORDER = ["story", "easy", "normal", "hard"];
export const RANK = { story: 1, easy: 2, normal: 3, hard: 4 };

/* ============ 地图拼接 ============ */
export const MAP_H = 14;
// 一段地图：去掉首尾空行，底部对齐补到 14 行，右侧补空格
function chunk(s) {
  let rows = s.split("\n");
  while (rows.length && !rows[0].trim()) rows.shift();
  while (rows.length && !rows[rows.length - 1].trim()) rows.pop();
  const w = Math.max(...rows.map((r) => r.length));
  rows = rows.map((r) => r.padEnd(w, " "));
  while (rows.length < MAP_H) rows.unshift(" ".repeat(w));
  return rows;
}
const join = (...cs) => Array.from({ length: MAP_H }, (_, i) => cs.map((c) => c[i]).join(""));

/* ---------- 第 1 关：阳光草原（陆地） ---------- */
const L1 = join(chunk(`
            o o o
          =======
   P
##########################
##########################`), chunk(`
               o o
              #####
             #######
       o    #########    e
############################
############################`), chunk(`
        ?B?B?
                     o o o
                    =====
    e
############    ##############
############    ##############`), chunk(`
               *
             =====

        ====        ====

   ====
                         o o
######^^^^^^^^^^^^^^^^^^######
##############################`), chunk(`
         f          f

               o o o
              =======
  C       e            e
#############################
#############################`), chunk(`
                  h

                 ###


          ##
        ####
      ######  S  s    ####
##############################
##############################`), chunk(`
                *

         o   o   o   o

        M          M
   e
######                  #######
######                  #######`), chunk(`
      ?   ?   ?

   j        e       j
###########################
###########################`), chunk(`
   *
  ===

      ===

          ===

              ===

                    C
#############################
#############################`), chunk(`
      ====              ====


 K                              G
#####################################
#####################################`));

/* ---------- 第 2 关：海风码头（水上） ---------- */
const L2 = join(chunk(`
           o o o
         =======
   P
##########################
##########################`), chunk(`
        o           o

   e       j    j       e
########   ##   ##   ##########
########   ##   ##   ##########`), chunk(`
                    *

       o  o  o        o  o  o

      M      V      M

####                        ######
####                        ######`), chunk(`
       *

      ?B?


   s        e        s
#############    ##############
#############    ##############`), chunk(`
            f        f

        ====      ====
     o o      o o      o o
  C
######      ######      ########
######      ######      ########`), chunk(`
                    *
                  =====



            V


                      o o o
   e
#########          #############
#########          #############`), chunk(`
      o o o         o o o

     ====    h     ====
   e    j               j     C
#####      ######       #########
#####      ######       #########`), chunk(`
      ====              ====


 K                              G
#####################################
#####################################`));

/* ---------- 第 3 关：云端王国（天空） ---------- */
const L3 = join(chunk(`
           o o o
         =======
   P
##########################
##########################`), chunk(`
          o  o  o  o  o

        F  F  F  F  F
   e
######                ##########
######                ##########`), chunk(`
                 *
               =====


          ###        ###



     S          s          S
#################################
#################################`), chunk(`
         f            f

      o o o       o o o

       M            M

####                          #####
####                          #####`), chunk(`
         *

       ?B?B?


  C     s       e      s
################################
################################`), chunk(`
      o   o   o   o   o   o

    F   F   F   F   F   F
                               j
###                          #######
###                          #######`), chunk(`
   *
  ===

      ===     f

          ===

              ===
                          h
                    C
#############################
#############################`), chunk(`
      ====              ====


 K                              G
#####################################
#####################################`));

/* ---------- 第 4 关：海底世界（水下，可以连续划水往上游） ---------- */
const L4 = join(chunk(`
           o o o
         =======
   P
##########################
##########################`), chunk(`
        o    o    o
       f    f    f

   e
#####              ###########
#####              ###########`), chunk(`
              *
          #########
          #
     o o  #   s       o o
   ====   #  ===   ====
######^^^^#^^^^^^^^^^^#######
#############################`), chunk(`
       ?B?B?


  C     j       e      j
################################
################################`), chunk(`
                 *
                ===

           f

      f

                     f
   e        o  o  o
########          ##############
########          ##############`), chunk(`
          o    o    o

        M     s     M

#####                    ######
#####                    ######`), chunk(`
                      *
                   #######
                   #
                   #  h
   C       e       #
##########################^^^^####
##################################`), chunk(`
      ====              ====


 K                              G
#####################################
#####################################`));

/* ============ 关卡 ============ */
// sky：天空渐变 [顶, 中, 地平线]；dark 是夜晚配色；enemies：图例字母对应的敌人
export const LEVELS = [
  { id: "land", name: "阳光草原", tag: "陆地", map: L1, boss: "goose", music: 1,
    desc: "风车、野花和松鼠帮。草原尽头住着脾气很差的大鹅。",
    enemies: { e: "squirrel", f: "sparrow", s: "hedgehog", j: "frog" },
    sky: ["#5ab8ff", "#a8e0ff", "#fff2d6"], dark: ["#0d1540", "#3b3f8f", "#ff9ec4"], fog: "#d8efff", fogN: "#3a3a7a" },
  { id: "sea", name: "海风码头", tag: "水上", map: L2, boss: "cat", music: 2,
    desc: "木栈桥连着小岛，螃蟹横着走，飞鱼会突然跳出水面。胖橘船长在最远的船上。",
    enemies: { e: "crab", f: "gull", s: "urchin", j: "fish" },
    sky: ["#3fa8ff", "#8fd8ff", "#e8fbff"], dark: ["#06183a", "#1b4a8a", "#ffb08a"], fog: "#cdeffb", fogN: "#1d3a6a" },
  { id: "sky", name: "云端王国", tag: "天空", map: L3, boss: "crow", music: 3,
    desc: "踩着云朵往上跳，小心会掉的云和雷云。乌鸦王在王座上等你。",
    enemies: { e: "sheep", f: "crowling", s: "thunder", j: "cloudfrog" },
    sky: ["#9b8cff", "#ffc2e6", "#fff0f6"], dark: ["#120a2e", "#4a2a7a", "#ff7ab8"], fog: "#ffe6f4", fogN: "#3a2460" },
  { id: "deep", name: "海底世界", tag: "海底", map: L4, boss: "shrimp", music: 5,
    desc: "在水里雪球可以连续划水往上游（最多 4 下），下沉也变慢了。小心水母和河豚，深海尽头是大虾王。",
    enemies: { e: "hermit", f: "jelly", s: "puffer", j: "clam" },
    // 水下物理：重力、起跳 / 划水速度、最多几下、最大下沉速度、跑速，都是相对陆地的倍率
    phys: { g: 0.55, jump: 0.74, jumps: 4, fall: 0.42, run: 0.85 },
    sky: ["#0a3a7a", "#1a7ac8", "#5ad0f0"], dark: ["#020a24", "#06306a", "#1a7aa8"], fog: "#2a8ac0", fogN: "#06204a", fogNear: 18, fogFar: 85 },
];
export const levelById = (id) => LEVELS.find((l) => l.id === id) || LEVELS[0];

/* ============ 敌人 ============ */
// ai：walk 来回走 / fly 左右飞 / float 原地上下漂 / spike 慢慢走且不能踩 / hop 原地跳 / leap 从水里跃出；spiky：不能踩
export const ENEMIES = {
  squirrel:  { ai: "walk", spd: 1.6, w: 0.8, h: 0.8 },
  sparrow:   { ai: "fly", spd: 1.4, w: 0.8, h: 0.6 },
  hedgehog:  { ai: "spike", spd: 0.8, w: 0.9, h: 0.7 },
  frog:      { ai: "hop", spd: 2.2, w: 0.8, h: 0.7 },
  crab:      { ai: "walk", spd: 1.4, w: 1.0, h: 0.7 },
  gull:      { ai: "fly", spd: 1.7, w: 0.9, h: 0.6 },
  urchin:    { ai: "spike", spd: 0.5, w: 0.8, h: 0.8 },
  fish:      { ai: "leap", spd: 0, w: 0.8, h: 0.6 },
  sheep:     { ai: "walk", spd: 1.3, w: 1.0, h: 0.9 },
  crowling:  { ai: "fly", spd: 2.0, w: 0.9, h: 0.6 },
  thunder:   { ai: "spike", spd: 0.9, w: 1.0, h: 0.8 },
  cloudfrog: { ai: "hop", spd: 2.6, w: 0.8, h: 0.7 },
  hermit:    { ai: "walk", spd: 1.2, w: 0.9, h: 0.8 },
  jelly:     { ai: "float", spd: 0, w: 0.8, h: 0.8 },
  puffer:    { ai: "float", spd: 0, w: 0.9, h: 0.9, spiky: true },
  clam:      { ai: "hop", spd: 2.0, w: 0.9, h: 0.6 },
};

/* ============ Boss ============ */
export const BOSSES = {
  goose: { name: "大鹅", title: "草原一霸", hp: 24, w: 2.2, h: 2.6, color: "#ffffff" },
  cat:   { name: "胖橘船长", title: "码头老大", hp: 30, w: 2.6, h: 2.4, color: "#ff9a3c" },
  crow:  { name: "乌鸦王", title: "云端之主", hp: 32, w: 2.4, h: 2.0, color: "#3a3550" },
  shrimp: { name: "大虾王", title: "深海霸主", hp: 34, w: 2.8, h: 2.2, color: "#ff6a4a" },
};
