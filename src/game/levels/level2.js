import { TILE, GAME_HEIGHT } from '../constants.js'

// 第二关 - 沙漠场景
// 瓦片类型: 0 空, 7 沙土地面, 8 沙丘(高地), 9 地雷(危险物, 踩到即爆炸), 10 弹药箱(障碍, 占 2x2 格),
//          11 金属平台(浮空), 12 流沙坑(致命)
// 布局: 18 行 x 180 列 (2880px 宽, 比第一关更长)
// 行高 16px: 行 0-9 空中, 行 10 浮空平台, 行 11-12 空气, 行 13 沙地, 行 14-17 沙土

const ROWS = GAME_HEIGHT / TILE // 18
const COLS = 180

function emptyRow() { return ' '.repeat(COLS) }

const layout = [
  emptyRow(), // 0
  emptyRow(), // 1
  emptyRow(), // 2
  emptyRow(), // 3
  emptyRow(), // 4
  emptyRow(), // 5
  emptyRow(), // 6
  emptyRow(), // 7
  emptyRow(), // 8
  emptyRow(), // 9
  emptyRow(), // 10 (浮空金属平台层, 后面填)
  emptyRow(), // 11
  emptyRow(), // 12 (沙丘顶部层)
  's'.repeat(COLS), // 13 沙土地面
  's'.repeat(COLS), // 14 沙土
  's'.repeat(COLS), // 15
  's'.repeat(COLS), // 16
  's'.repeat(COLS)  // 17
]

function buildTiles() {
  const grid = []
  for (let r = 0; r < ROWS; r++) {
    const row = new Array(COLS).fill(0)
    for (let c = 0; c < COLS; c++) {
      const ch = (layout[r] && layout[r][c]) || ' '
      switch (ch) {
        case 's': row[c] = 7; break // 沙土
        default: row[c] = 0; break
      }
    }
    grid.push(row)
  }

  const set = (c, r, t) => { if (grid[r] && c >= 0 && c < COLS) grid[r][c] = t }

  // === 流沙坑 (致命, 可跳跃跨越) ===
  const pits = [[25, 27], [58, 60], [95, 97], [130, 132]]
  for (const [a, b] of pits) {
    for (let c = a; c <= b; c++) {
      for (let r = 13; r < ROWS; r++) set(c, r, 12) // 流沙
    }
  }

  // === 沙丘高地 (高2格, 可跳上) ===
  // 沙丘1: cols 38-44
  for (let c = 38; c <= 44; c++) { set(c, 12, 8); set(c, 13, 8) }
  for (let c = 38; c <= 44; c++) set(c, 12, 7) // 顶部沙土
  // 沙丘2: cols 72-80
  for (let c = 72; c <= 80; c++) { set(c, 12, 8); set(c, 13, 8) }
  for (let c = 72; c <= 80; c++) set(c, 12, 7)
  // 沙丘3: cols 110-118
  for (let c = 110; c <= 118; c++) { set(c, 12, 8); set(c, 13, 8) }
  for (let c = 110; c <= 118; c++) set(c, 12, 7)
  // 沙丘4 (终点前): cols 150-159
  for (let c = 150; c <= 159; c++) { set(c, 12, 8); set(c, 13, 8) }
  for (let c = 150; c <= 159; c++) set(c, 12, 7)

  // === 浮空金属平台 (行 10, 可跳跃到达) ===
  const platforms = [[16, 19], [48, 51], [88, 91], [122, 125], [140, 143]]
  for (const [a, b] of platforms) {
    for (let c = a; c <= b; c++) set(c, 10, 11)
  }

  // === 地雷 (危险物, 踩到即爆炸扣血) ===
  // 原为仙人掌: 绿色造型与背景剪影太像, 玩家分不清哪个要避开; 改为地雷后
  // 深色雷体 + 闪烁红灯, 一眼可辨。
  //
  // 布局约束 (每颗雷都必须能被"绕过"或"跳过", 不能形成死局):
  //   1) 与流沙坑至少隔 4 格: 跳 3 格宽的坑需要 ~65px 跳距, 起跳点必须
  //      在坑前留出缓冲; 若地雷就贴在坑边, 起跳瞬间踩雷 -> 跳不过也躲不开。
  //      (原 col128 的雷紧挨 col130-132 的坑, 只有 2 格, 是必死的死局)
  //   2) **不得落在沙丘上**: 沙丘顶 (row12) 是高地, 地雷占用该格会把它替换成
  //      非实体瓦片, 使该列地面从 row12 掉回 row13 —— 地形凭空多出一级台阶,
  //      炮台贴地时也会因此算错高度 (旧布局 col78/col112 的雷正压在沙丘上)。
  //   3) 不得落在弹药箱上 (箱体占 row11-12, 雷会被箱体遮住看不见)。
  //   4) 彼此至少隔 6 格: 避免连续地雷把玩家夹在中间无处落脚。
  //   5) 不在坑的"起跳区"(坑前 2 格)与"落地区"(坑后 2 格)。
  //   6) 每段 (坑之间) 至少 1 颗, 保持关卡节奏。
  const mines = [12, 46, 82, 108, 161]
  for (const c of mines) set(c, 12, 9)

  // === 弹药箱障碍 (占 2x2 格 = 32x32px, 实体可站顶, 顶面行 11) ===
  // 高度 32px = 主角视觉高 44px 的 73%, 底边正好贴地面线 (行13 顶 = 208);
  // 宽度也是 2 格 -> 正方形箱体, 横向有分量, 读作"箱子"而非"门框"。
  const ammoCrates = [22, 52, 90, 124, 148]
  for (const c of ammoCrates) {
    for (const dc of [0, 1]) {
      set(c + dc, 11, 10)
      set(c + dc, 12, 10)
    }
  }

  return grid
}

export const LEVEL2 = {
  tiles: buildTiles(),
  cols: COLS,
  rows: ROWS,
  get width() { return this.cols * TILE },
  get height() { return this.rows * TILE },
  // 敌人配置 - 主要为机甲兵 (w=24, h=32, 站在地面行13: y=208-32=176=11*TILE)
  // 巡逻范围(range, 像素) 已避开流沙坑: [25-27][58-60][95-97][130-132]
  enemies: [
    // 前段 (安全区 cols 0-24): 步兵
    { x: 14 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, fireInterval: 130, fireDelay: 30 } },
    // 安全区 cols 28-57: 机甲兵 + 步兵 + 炮台
    { x: 33 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 90, fireDelay: 40, hp: 5, speed: 0.8 } },
    { x: 48 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, fireInterval: 120, fireDelay: 20 } },
    { x: 54 * TILE, y: 212, type: 'turret', opts: { fireInterval: 100, fireDelay: 30 } },
    // 安全区 cols 61-94: 机甲兵 + 步兵
    { x: 66 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 85, fireDelay: 0, hp: 5, speed: 0.9 } },
    { x: 78 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, fireInterval: 110, fireDelay: 10 } },
    { x: 88 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 56, fireInterval: 80, fireDelay: 20, hp: 6, speed: 1.0 } },
    // 安全区 cols 98-129: 机甲兵 + 炮台 + 步兵
    { x: 104 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 85, fireDelay: 50, hp: 5, speed: 0.9 } },
    { x: 112 * TILE, y: 212, type: 'turret', opts: { fireInterval: 90, fireDelay: 0 } },
    { x: 122 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, fireInterval: 100, fireDelay: 30 } },
    // 安全区 cols 133-179: 精英机甲兵 (score 提升为精英档 800)
    { x: 140 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 56, fireInterval: 75, fireDelay: 0, hp: 7, speed: 1.1, score: 800 } },
    { x: 148 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, fireInterval: 90, fireDelay: 20 } },
    { x: 158 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 80, fireDelay: 40, hp: 6, speed: 1.0 } }
  ],
  // 道具 (放在金属平台上方)
  powerUps: [
    { x: 17 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 49 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 89 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 123 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 141 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 66 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 118 * TILE, y: 9 * TILE, letter: 'N' }
  ],
  // 屏幕内增援: 玩家推进到 triggerX 后, 在屏幕外刷出 (不改变关卡长度)
  reinforcements: [
    { triggerX: 50 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, fireInterval: 110, fireDelay: 10 } },
    { triggerX: 110 * TILE, y: 212, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 90, fireDelay: 20, hp: 5, speed: 0.9, score: 800 } },
    { triggerX: 150 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, fireInterval: 90, fireDelay: 0 } }
  ],
  // 检查点
  checkpoints: [
    { x: 64 * TILE, y: 11 * TILE },
    { x: 122 * TILE, y: 11 * TILE }
  ],
  // 关底 Boss: 独炎眼加尔玛奇尔玛 (先 4 能量核再独眼)
  bosses: [{ stageId: 2, x: 157 * TILE, y: 6 * TILE }],
  // 玩家出生点 (地面行13上方)
  playerStart: { x: 2 * TILE, y: 11 * TILE },
  // 终点
  goalX: 176 * TILE,
  // 关卡主题 (用于背景和天空色)
  theme: 'desert'
}
