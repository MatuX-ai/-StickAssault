import { TILE, GAME_HEIGHT } from '../constants.js'
import { makeHeavyVehicle, addExtraFootSoldiers } from './buildLevel.js'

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

// 步兵基础配置 + 重型载具 (10 弹击毁) + 步兵再 +50% 的增援波
const SOLDIER_ENEMIES = [
    // 前段 (安全区 cols 0-17): 开场三人组
    { x: 16 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 50, speed: 0.74, fireInterval: 118, fireDelay: 38 } },
    { x: 18 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 50, speed: 0.72, fireInterval: 120, fireDelay: 30 } },
    { x: 20 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 55, speed: 0.78, fireInterval: 115, fireDelay: 18 } },
    // 坑1 (25-27) 后: 机甲 + 双人组 + 沙丘双人组
    { x: 30 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 24, speed: 0.78, fireInterval: 112, fireDelay: 24 } },
    { x: 33 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 90, fireDelay: 40, hp: 5, speed: 0.8 } },
    { x: 36 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 85, speed: 0.86, fireInterval: 108, fireDelay: 16 } },
    { x: 40 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.82, fireInterval: 110, fireDelay: 10 } },
    { x: 43 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 55, speed: 0.80, fireInterval: 110, fireDelay: 26 } },
    { x: 47 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 65, speed: 0.84, fireInterval: 106, fireDelay: 20 } },
    { x: 48 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.85, fireInterval: 108, fireDelay: 14 } },
    { x: 50 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 105, fireDelay: 28 } },
    { x: 54 * TILE, y: 212, type: 'turret', opts: { fireInterval: 100, fireDelay: 30 } },
    // 坑2 (58-60) 后: 双人组 + 机甲 + 推进兵
    { x: 64 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, speed: 0.80, fireInterval: 110, fireDelay: 14 } },
    { x: 66 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 85, fireDelay: 0, hp: 5, speed: 0.9 } },
    { x: 69 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 105, fireDelay: 24 } },
    { x: 71 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 45, speed: 0.82, fireInterval: 108, fireDelay: 34 } },
    // 沙丘2 (72-80)
    { x: 74 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.82, fireInterval: 110, fireDelay: 10 } },
    { x: 77 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 55, speed: 0.80, fireInterval: 110, fireDelay: 26 } },
    { x: 82 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.86, fireInterval: 104, fireDelay: 18 } },
    { x: 84 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.85, fireInterval: 105, fireDelay: 12 } },
    { x: 86 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 85, speed: 0.90, fireInterval: 100, fireDelay: 26 } },
    { x: 88 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 56, fireInterval: 80, fireDelay: 20, hp: 6, speed: 1.0 } },
    // 坑3 (95-97) 前后
    { x: 92 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.82, fireInterval: 108, fireDelay: 14 } },
    { x: 100 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 24, speed: 0.80, fireInterval: 110, fireDelay: 12 } },
    { x: 103 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.85, fireInterval: 105, fireDelay: 26 } },
    { x: 104 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 85, fireDelay: 50, hp: 5, speed: 0.9 } },
    // 沙丘3 (110-118): 固定炮台 (贴地测试点 col112) + 双人组
    { x: 112 * TILE, y: 212, type: 'turret', opts: { fireInterval: 90, fireDelay: 0 } },
    { x: 114 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.82, fireInterval: 110, fireDelay: 12 } },
    { x: 116 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 55, speed: 0.80, fireInterval: 110, fireDelay: 26 } },
    // 坑4 (130-132) 前: 最后一组 (均位于 Boss 激活列 135.8 之前)
    { x: 120 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.85, fireInterval: 105, fireDelay: 10 } },
    { x: 122 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 105, fireDelay: 24 } },
    { x: 126 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.86, fireInterval: 108, fireDelay: 14 } },
    { x: 128 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.84, fireInterval: 106, fireDelay: 32 } }
]
const HEAVIES = [
  // 重型坦克 ×2 (10 弹击毁): 坑2 后路面 + 沙丘3 前，避坑限制巡逻
  Object.assign(makeHeavyVehicle('tank', 61), { opts: { dir: -1, range: 20, speed: 0.5, fireInterval: 98, fireDelay: 28, hp: 10 } }),
  makeHeavyVehicle('tank', 107),
  // 武装直升机 (10 弹击毁): 坑3 上空低空悬停
  makeHeavyVehicle('heli', 97)
]
const ENEMIES = [...SOLDIER_ENEMIES, ...HEAVIES]
const BASE_REINFORCEMENTS = [
    { triggerX: 40 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 95, speed: 0.90, fireInterval: 108, fireDelay: 18 }, delay: 0 },
    { triggerX: 40 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 125, speed: 0.96, fireInterval: 102, fireDelay: 28 }, delay: 16 },
    { triggerX: 40 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 105, speed: 0.86, fireInterval: 106, fireDelay: 38 }, delay: 28 },
    { triggerX: 68 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 100, speed: 0.90, fireInterval: 104, fireDelay: 18 }, delay: 0 },
    { triggerX: 68 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 130, speed: 0.96, fireInterval: 98, fireDelay: 28 }, delay: 16 },
    { triggerX: 68 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 110, speed: 0.86, fireInterval: 102, fireDelay: 38 }, delay: 28 },
    { triggerX: 96 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 95, speed: 0.90, fireInterval: 102, fireDelay: 16 }, delay: 0 },
    { triggerX: 96 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 125, speed: 0.96, fireInterval: 98, fireDelay: 26 }, delay: 14 },
    { triggerX: 96 * TILE, y: 196, type: 'mech', opts: { dir: -1, range: 48, fireInterval: 90, fireDelay: 30, hp: 5, speed: 0.85 }, delay: 40 },
    { triggerX: 120 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 90, speed: 0.90, fireInterval: 100, fireDelay: 14 }, delay: 0 },
    { triggerX: 120 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 120, speed: 0.96, fireInterval: 96, fireDelay: 24 }, delay: 14 },
    { triggerX: 120 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.86, fireInterval: 102, fireDelay: 34 }, delay: 28 },
    { triggerX: 120 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 100, speed: 0.88, fireInterval: 98, fireDelay: 42 }, delay: 42 }
]
const REINFORCEMENTS = addExtraFootSoldiers(ENEMIES, BASE_REINFORCEMENTS, COLS, "desert", 2, { endCol: 132, targetFoot: 59 })

export const LEVEL2 = {
  tiles: buildTiles(),
  cols: COLS,
  rows: ROWS,
  get width() { return this.cols * TILE },
  get height() { return this.rows * TILE },
  // 敌人配置 (重新规划: 步兵班组为主 + 机甲/固定炮台; 炮台保持 col54/col112 两个精确贴地测试点)
  // 巡逻范围(range, 像素) 已避开流沙坑: [25-27][58-60][95-97][130-132]; 沙丘 cols38-44/72-80/110-118 顶部 192 用 y=196
  enemies: ENEMIES,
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
  // 屏幕内增援: 4 波冲入小队 (共 13 条, 最后一波 4 人 + 随行机甲)
  reinforcements: REINFORCEMENTS,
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
