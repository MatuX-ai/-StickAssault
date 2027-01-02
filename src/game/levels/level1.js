import { TILE, GAME_HEIGHT } from '../constants.js'
import { makeHeavyVehicle, addExtraFootSoldiers } from './buildLevel.js'

// 关卡 - 瓦片地图 + 实体生成配置
// 瓦片类型: 0 空, 1 草地地面, 2 泥土, 3 岩石, 4 草丛平台, 5 水(致命坑), 6 木板
// 布局: 18 行 x 160 列 (2560px 宽)
// 行高 16px: 行 0-9 空中, 行 10 浮空平台, 行 11-12 空气, 行 13 草地, 行 14-17 泥土

const ROWS = GAME_HEIGHT / TILE // 18
const COLS = 160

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
  emptyRow(), // 10 (浮空平台层, 后面填)
  emptyRow(), // 11
  emptyRow(), // 12 (高地顶部层)
  'g'.repeat(COLS), // 13 草地地面
  'd'.repeat(COLS), // 14 泥土
  'd'.repeat(COLS), // 15
  'd'.repeat(COLS), // 16
  'd'.repeat(COLS)  // 17
]

function buildTiles() {
  const grid = []
  for (let r = 0; r < ROWS; r++) {
    const row = new Array(COLS).fill(0)
    for (let c = 0; c < COLS; c++) {
      const ch = (layout[r] && layout[r][c]) || ' '
      switch (ch) {
        case 'g': row[c] = 1; break
        case 'd': row[c] = 2; break
        case 'r': row[c] = 3; break
        case 'p': row[c] = 4; break
        case 'w': row[c] = 5; break
        case 'b': row[c] = 6; break
        default: row[c] = 0; break
      }
    }
    grid.push(row)
  }

  const set = (c, r, t) => { if (grid[r] && c >= 0 && c < COLS) grid[r][c] = t }

  // === 坑 (水, 致命) - 3格宽, 可跳跃跨越 ===
  const pits = [[28, 30], [70, 72], [115, 117]]
  for (const [a, b] of pits) {
    for (let c = a; c <= b; c++) {
      for (let r = 13; r < ROWS; r++) set(c, r, 5) // 水
    }
  }

  // === 高地 (岩石, 高2格, 可跳上) ===
  // 高地1: cols 44-49
  for (let c = 44; c <= 49; c++) { set(c, 12, 3); set(c, 13, 3) }
  for (let c = 44; c <= 49; c++) set(c, 12, 1) // 顶部草地
  // 高地2: cols 90-96
  for (let c = 90; c <= 96; c++) { set(c, 12, 3); set(c, 13, 3) }
  for (let c = 90; c <= 96; c++) set(c, 12, 1)
  // 高地3 (终点): cols 148-159
  for (let c = 148; c <= 159; c++) { set(c, 12, 3); set(c, 13, 3) }
  for (let c = 148; c <= 159; c++) set(c, 12, 1)

  // === 浮空平台 (行 10, 高处, 可跳跃到达) ===
  const platforms = [[20, 23], [56, 59], [102, 105], [130, 133]]
  for (const [a, b] of platforms) {
    for (let c = a; c <= b; c++) set(c, 10, 4)
  }

  return grid
}

// 步兵基础配置 + 重型载具 (10 弹击毁) + 步兵再 +50% 的增援波
const SOLDIER_ENEMIES = [
    // 开场 (cols 18-27): 单兵 + 双人组 (安全区仍留 cols 0-17)
    { x: 19 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 50, speed: 0.72, fireInterval: 125, fireDelay: 40 } },
    { x: 22 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 55, speed: 0.78, fireInterval: 120, fireDelay: 28 } },
    { x: 24 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 45, speed: 0.76, fireInterval: 118, fireDelay: 36 } },
    // 坑1 (28-30) 后: 双人组 (左侧到坑边 48px, range 控制在 42 内)
    { x: 34 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, speed: 0.75, fireInterval: 115, fireDelay: 20 } },
    { x: 37 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 42, speed: 0.80, fireInterval: 110, fireDelay: 30 } },
    // 高地1 (44-49) 前后: 三人组 (后排 range 70 主动推进)
    { x: 42 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.85, fireInterval: 110, fireDelay: 10 } },
    { x: 45 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.82, fireInterval: 105, fireDelay: 24 } },
    { x: 47 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 55, speed: 0.80, fireInterval: 105, fireDelay: 36 } },
    { x: 52 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.80, fireInterval: 110, fireDelay: 16 } },
    { x: 55 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 105, fireDelay: 34 } },
    { x: 58 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 75, speed: 0.84, fireInterval: 108, fireDelay: 14 } },
    { x: 60 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 85, speed: 0.90, fireInterval: 102, fireDelay: 30 } },
    { x: 62 * TILE, y: 212, type: 'turret', opts: { fireInterval: 100, fireDelay: 30 } },
    { x: 64 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.85, fireInterval: 105, fireDelay: 12 } },
    { x: 66 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 90, speed: 0.90, fireInterval: 100, fireDelay: 26 } },
    { x: 68 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.86, fireInterval: 104, fireDelay: 38 } },
    // 坑2 (70-72) 后
    { x: 76 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 40, speed: 0.76, fireInterval: 115, fireDelay: 16 } },
    { x: 79 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.82, fireInterval: 110, fireDelay: 28 } },
    { x: 84 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 70, speed: 0.85, fireInterval: 105, fireDelay: 8 } },
    { x: 87 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 105, fireDelay: 22 } },
    // 高地2 (90-96)
    { x: 89 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 75, speed: 0.86, fireInterval: 106, fireDelay: 34 } },
    { x: 92 * TILE, y: 196, type: 'soldier', opts: { dir: -1, range: 55, speed: 0.82, fireInterval: 110, fireDelay: 12 } },
    { x: 99 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 100, fireDelay: 10 } },
    { x: 102 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.80, fireInterval: 105, fireDelay: 26 } },
    { x: 105 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 85, speed: 0.88, fireInterval: 102, fireDelay: 18 } },
    { x: 108 * TILE, y: 212, type: 'turret', opts: { fireInterval: 90, fireDelay: 0 } },
    // 关底 Boss 前最后双人组 (坑3 115-117 之前)
    { x: 111 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 60, speed: 0.85, fireInterval: 100, fireDelay: 20 } },
    { x: 113 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 50, speed: 0.85, fireInterval: 100, fireDelay: 34 } }
]
const HEAVIES = [
  // 重型坦克 (10 弹击毁): 坑1 后路面，巡逻范围压到坑边安全距离
  Object.assign(makeHeavyVehicle('tank', 31), { opts: { dir: -1, range: 20, speed: 0.5, fireInterval: 98, fireDelay: 28, hp: 10 } }),
  // 武装直升机 (10 弹击毁): 中段低空悬停
  makeHeavyVehicle('heli', 81)
]
const ENEMIES = [...SOLDIER_ENEMIES, ...HEAVIES]
const BASE_REINFORCEMENTS = [
    { triggerX: 32 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 95, speed: 0.90, fireInterval: 110, fireDelay: 18 }, delay: 0 },
    { triggerX: 32 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 125, speed: 0.96, fireInterval: 105, fireDelay: 30 }, delay: 16 },
    { triggerX: 32 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 105, speed: 0.86, fireInterval: 108, fireDelay: 40 }, delay: 28 },
    { triggerX: 62 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 100, speed: 0.90, fireInterval: 105, fireDelay: 18 }, delay: 0 },
    { triggerX: 62 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 130, speed: 0.96, fireInterval: 100, fireDelay: 28 }, delay: 16 },
    { triggerX: 62 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 110, speed: 0.86, fireInterval: 106, fireDelay: 38 }, delay: 28 },
    { triggerX: 92 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 90, speed: 0.90, fireInterval: 100, fireDelay: 16 }, delay: 0 },
    { triggerX: 92 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 120, speed: 0.96, fireInterval: 96, fireDelay: 26 }, delay: 14 },
    { triggerX: 92 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 80, speed: 0.86, fireInterval: 100, fireDelay: 36 }, delay: 28 },
    { triggerX: 92 * TILE, y: 212, type: 'soldier', opts: { dir: -1, range: 100, speed: 0.88, fireInterval: 102, fireDelay: 44 }, delay: 42 }
]
const REINFORCEMENTS = addExtraFootSoldiers(ENEMIES, BASE_REINFORCEMENTS, COLS, "grassland", 1, { endCol: 113, targetFoot: 54 })

export const LEVEL1 = {
  tiles: buildTiles(),
  cols: COLS,
  rows: ROWS,
  get width() { return this.cols * TILE },
  get height() { return this.rows * TILE },
  // 敌人配置 (重新规划: 以步兵班组为主, 一路保持接敌; y 为脚底, 高地 cols44-49/90-96 顶部 192 用 196)
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  // 道具 (拾取替换当前武器; 无手动切枪)
  powerUps: [
    // 首个武器箱贴地放置 (y=198 = 地面线 208 - 箱高 10), 新手一路向右即可拿到 M 机枪
    { x: 21 * TILE, y: 198, letter: 'M' },
    { x: 57 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 103 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 131 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 88 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 52 * TILE, y: 9 * TILE, letter: 'N' }
  ],
  // 屏幕内增援: 3 波步兵小队从屏幕右外冲入, 同波用 delay 错开 (共 10 名)
  // 检查点 (死亡/续关从最近通过的检查点重开)
  checkpoints: [
    { x: 60 * TILE, y: 11 * TILE },
    { x: 118 * TILE, y: 11 * TILE }
  ],
  // 关底 Boss: 激震炮破坏者 (先顶兵再炮最后门)
  bosses: [{ stageId: 1, x: 137 * TILE, y: 6 * TILE }],
  // 玩家出生点 (地面行13上方)
  playerStart: { x: 2 * TILE, y: 11 * TILE },
  // 终点
  goalX: 156 * TILE,
  // 关卡主题: 草原
  theme: 'grassland'
}
