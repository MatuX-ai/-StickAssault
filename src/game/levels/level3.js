import { TILE, GAME_HEIGHT } from '../constants.js'
import { makeHeavyVehicle, addExtraFootSoldiers } from './buildLevel.js'

// 第三关 - 水下场景
// 瓦片类型: 0 空, 13 珊瑚礁地面, 14 锈蚀金属(高地), 15 海藻平台(浮空),
//          16 石柱(遗迹障碍), 17 深海沟(致命)
// 混合移动机制: 地面区域为平台跳跃, 深水区(waterZones)切换为游泳模式
// 布局: 18 行 x 200 列 (3200px 宽)
// 行高 16px: 行 0-9 空中/水中, 行 10 浮空平台, 行 11-12 空气/浅水,
//           行 13 珊瑚地面(平台区) / 空(深水区), 行 14-17 珊瑚/深海沟

const ROWS = GAME_HEIGHT / TILE // 18
const COLS = 200

function emptyRow() { return ' '.repeat(COLS) }

// 基础布局: 平台区有地面(row13-17), 深水区无地面(后fill)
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
  emptyRow(), // 10 (浮空海藻平台层)
  emptyRow(), // 11
  emptyRow(), // 12
  'c'.repeat(COLS), // 13 珊瑚地面 (平台区, 深水区后清除)
  'c'.repeat(COLS), // 14
  'c'.repeat(COLS), // 15
  'c'.repeat(COLS), // 16
  'c'.repeat(COLS)  // 17
]

function buildTiles() {
  const grid = []
  for (let r = 0; r < ROWS; r++) {
    const row = new Array(COLS).fill(0)
    for (let c = 0; c < COLS; c++) {
      const ch = (layout[r] && layout[r][c]) || ' '
      switch (ch) {
        case 'c': row[c] = 13; break // 珊瑚礁
        default: row[c] = 0; break
      }
    }
    grid.push(row)
  }

  const set = (c, r, t) => { if (grid[r] && c >= 0 && c < COLS) grid[r][c] = t }
  const clear = (c, r) => { if (grid[r] && c >= 0 && c < COLS) grid[r][c] = 0 }

  // === 深水区: 清除 row 13-14 的地面, 保留 row 15-17 作为海底 (更低地面) ===
  // 深水区1: cols 30-44 (15列)
  for (let c = 30; c <= 44; c++) {
    clear(c, 13); clear(c, 14)
  }
  // 深水区2: cols 75-94 (20列)
  for (let c = 75; c <= 94; c++) {
    clear(c, 13); clear(c, 14)
  }
  // 深水区3: cols 125-144 (20列, 最长游泳段)
  for (let c = 125; c <= 144; c++) {
    clear(c, 13); clear(c, 14)
  }

  // === 深海沟 (致命坑, 在平台区地面挖坑) ===
  const trenches = [[24, 26], [64, 66], [115, 117], [168, 170]]
  for (const [a, b] of trenches) {
    for (let c = a; c <= b; c++) {
      for (let r = 13; r < ROWS; r++) set(c, r, 17) // 深海沟
    }
  }

  // === 锈蚀金属高地 (高2格, 可跳上) ===
  // 高地1: cols 8-10
  for (let c = 8; c <= 10; c++) { set(c, 11, 14); set(c, 12, 14) }
  // 高地2: cols 52-55
  for (let c = 52; c <= 55; c++) { set(c, 11, 14); set(c, 12, 14) }
  // 高地3: cols 105-108
  for (let c = 105; c <= 108; c++) { set(c, 11, 14); set(c, 12, 14) }
  // 高地4: cols 155-158
  for (let c = 155; c <= 158; c++) { set(c, 11, 14); set(c, 12, 14) }

  // === 浮空海藻平台 (行 10, 可跳跃到达) ===
  const platforms = [[16, 19], [33, 35], [57, 60], [85, 87], [100, 103], [133, 135], [150, 153], [160, 163]]
  for (const [a, b] of platforms) {
    for (let c = a; c <= b; c++) set(c, 10, 15)
  }
  // 深水区中层平台 (行 7, 游泳途中歇脚/障碍)
  const midPlatforms = [[37, 39], [89, 91], [139, 141]]
  for (const [a, b] of midPlatforms) {
    for (let c = a; c <= b; c++) set(c, 7, 15)
  }

  // === 石柱 (古代遗迹, 实体障碍, 行 10-12) ===
  const columns = [20, 48, 82, 112, 148, 165]
  for (const c of columns) {
    set(c, 10, 16); set(c, 11, 16); set(c, 12, 16)
  }

  return grid
}

// 步兵基础配置 + 重型载具 (10 弹击毁) + 步兵再 +50% 的增援波
const SOLDIER_ENEMIES = [
    // === 段1 (cols 0-23, 平台区) — 开场蛙兵班组 ===
    { x: 9 * TILE, y: 180, type: 'frogman', opts: { dir: -1, range: 55, speed: 0.82, fireInterval: 106, fireDelay: 20 } },
    { x: 11 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 60, speed: 0.75, fireInterval: 120, fireDelay: 30 } },
    { x: 14 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 80, speed: 0.84, fireInterval: 115, fireDelay: 15 } },
    { x: 16 * TILE, y: 9 * TILE, type: 'octopus', opts: { fireInterval: 110, fireDelay: 60 } },
    { x: 17 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 65, speed: 0.80, fireInterval: 110, fireDelay: 28 } },
    { x: 19 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 60, speed: 0.82, fireInterval: 108, fireDelay: 36 } },
    { x: 22 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 70, speed: 0.85, fireInterval: 105, fireDelay: 12 } },

    // === 段2 (cols 30-44, 深水区) ===
    { x: 33 * TILE, y: 5 * TILE, type: 'jellyfish', opts: {} },
    { x: 37 * TILE, y: 10 * TILE, type: 'mine', opts: {} },
    { x: 39 * TILE, y: 4 * TILE, type: 'jellyfish', opts: {} },
    { x: 41 * TILE, y: 8 * TILE, type: 'torpedo', opts: { dir: -1, speed: 4.0 } },

    // === 段3 (cols 45-63, 平台区) ===
    { x: 45 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 65, speed: 0.82, fireInterval: 108, fireDelay: 24 } },
    { x: 46 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 65, speed: 0.80, fireInterval: 110, fireDelay: 18 } },
    { x: 50 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 80, speed: 0.86, fireInterval: 105, fireDelay: 26 } },
    { x: 53 * TILE, y: 180, type: 'frogman', opts: { dir: -1, range: 45, speed: 0.82, fireInterval: 106, fireDelay: 32 } },
    { x: 57 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 70, speed: 0.85, fireInterval: 104, fireDelay: 18 } },
    { x: 58 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 75, speed: 0.86, fireInterval: 102, fireDelay: 30 } },
    { x: 57 * TILE, y: 9 * TILE, type: 'octopus', opts: { fireInterval: 100, fireDelay: 40 } },
    { x: 60 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 85, speed: 0.88, fireInterval: 100, fireDelay: 12 } },
    { x: 62 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 60, speed: 0.84, fireInterval: 104, fireDelay: 34 } },

    // === 段4 (cols 67-74, 平台区) ===
    { x: 67 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 20, speed: 0.80, fireInterval: 110, fireDelay: 24 } },
    { x: 69 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 24, speed: 0.78, fireInterval: 110, fireDelay: 16 } },
    { x: 72 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 70, speed: 0.86, fireInterval: 105, fireDelay: 28 } },

    // === 段5 (cols 75-94, 深水区, 最长) ===
    { x: 80 * TILE, y: 8 * TILE, type: 'torpedo', opts: { dir: -1, speed: 4.0 } },
    { x: 87 * TILE, y: 3 * TILE, type: 'jellyfish', opts: {} },
    { x: 91 * TILE, y: 5 * TILE, type: 'jellyfish', opts: {} },

    // === 段6 (cols 95-114, 平台区) ===
    { x: 96 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 70, speed: 0.82, fireInterval: 105, fireDelay: 18 } },
    { x: 99 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 100, fireDelay: 28 } },
    { x: 101 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 55, speed: 0.84, fireInterval: 104, fireDelay: 20 } },
    { x: 103 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 60, speed: 0.84, fireInterval: 105, fireDelay: 10 } },
    { x: 107 * TILE, y: 180, type: 'frogman', opts: { dir: -1, range: 40, speed: 0.82, fireInterval: 106, fireDelay: 22 } },
    { x: 105 * TILE, y: 9 * TILE, type: 'octopus', opts: { fireInterval: 95, fireDelay: 30 } },
    { x: 110 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 65, speed: 0.85, fireInterval: 100, fireDelay: 22 } },

    // === 段7 (cols 125-144, 深水区, 最难) ===
    { x: 127 * TILE, y: 4 * TILE, type: 'jellyfish', opts: {} },
    { x: 139 * TILE, y: 5 * TILE, type: 'jellyfish', opts: {} },
    { x: 143 * TILE, y: 8 * TILE, type: 'torpedo', opts: { dir: 1, speed: 4.5 } },

    // === 段8 (cols 145-154, 平台区, 精英, Boss 激活列 155.8 之前) ===
    { x: 146 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 60, speed: 0.85, fireInterval: 95, fireDelay: 20 } },
    { x: 150 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 75, speed: 0.90, fireInterval: 90, fireDelay: 8 } },
    { x: 152 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 50, speed: 0.86, fireInterval: 92, fireDelay: 30 } },
    { x: 155 * TILE, y: 180, type: 'frogman', opts: { dir: -1, range: 40, speed: 0.84, fireInterval: 94, fireDelay: 16 } }
]
const HEAVIES = [
  // 敌方潜艇 ×4 (10 弹击毁): 三段深水区水下巡弋
  makeHeavyVehicle('submarine', 32),
  makeHeavyVehicle('submarine', 79),
  makeHeavyVehicle('submarine', 128),
  makeHeavyVehicle('submarine', 140)
]
const ENEMIES = [...SOLDIER_ENEMIES, ...HEAVIES]
const BASE_REINFORCEMENTS = [
    { triggerX: 40 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 85, speed: 0.90, fireInterval: 100, fireDelay: 18 }, delay: 0 },
    { triggerX: 40 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 110, speed: 0.96, fireInterval: 95, fireDelay: 28 }, delay: 16 },
    { triggerX: 40 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 95, speed: 0.86, fireInterval: 98, fireDelay: 36 }, delay: 28 },
    { triggerX: 70 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 90, speed: 0.90, fireInterval: 98, fireDelay: 18 }, delay: 0 },
    { triggerX: 70 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 115, speed: 0.96, fireInterval: 92, fireDelay: 28 }, delay: 16 },
    { triggerX: 70 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 100, speed: 0.86, fireInterval: 96, fireDelay: 36 }, delay: 28 },
    { triggerX: 100 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 90, speed: 0.90, fireInterval: 96, fireDelay: 16 }, delay: 0 },
    { triggerX: 100 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 115, speed: 0.96, fireInterval: 92, fireDelay: 26 }, delay: 14 },
    { triggerX: 100 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 80, speed: 0.86, fireInterval: 98, fireDelay: 36 }, delay: 28 },
    { triggerX: 100 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 100, speed: 0.88, fireInterval: 94, fireDelay: 44 }, delay: 42 },
    { triggerX: 136 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 85, speed: 0.90, fireInterval: 92, fireDelay: 16 }, delay: 0 },
    { triggerX: 136 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 110, speed: 0.96, fireInterval: 88, fireDelay: 26 }, delay: 14 },
    { triggerX: 136 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 95, speed: 0.86, fireInterval: 90, fireDelay: 36 }, delay: 28 },
    { triggerX: 136 * TILE, y: 212, type: 'frogman', opts: { dir: -1, range: 80, speed: 0.88, fireInterval: 92, fireDelay: 44 }, delay: 42 }
]
const REINFORCEMENTS = addExtraFootSoldiers(ENEMIES, BASE_REINFORCEMENTS, COLS, "underwater", 3, { endCol: 152, targetFoot: 62 })

export const LEVEL3 = {
  tiles: buildTiles(),
  cols: COLS,
  rows: ROWS,
  get width() { return this.cols * TILE },
  get height() { return this.rows * TILE },
  // 水域区域: 玩家中心进入此区域时切换为游泳模式
  // 深水区1: cols 30-44, 深水区2: cols 75-94, 深水区3: cols 125-144
  waterZones: [
    { x: 30 * TILE, y: 0, w: 15 * TILE, h: GAME_HEIGHT },
    { x: 75 * TILE, y: 0, w: 20 * TILE, h: GAME_HEIGHT },
    { x: 125 * TILE, y: 0, w: 20 * TILE, h: GAME_HEIGHT }
  ],
  // 敌人配置 (重新规划: 青蛙兵 = 水下步兵, 数量翻倍并覆盖每一段平台区; 深水区加鱼雷/水母/水雷)
  // 坑 (深海沟): [24-26][64-66][115-117][168-170]; 高地 8-10/52-55/105-108 顶部 176 用 y=180
  enemies: ENEMIES,
  // 屏幕内增援: 4 波青蛙兵小队 (共 14 条), 触发点均位于平台区/Boss 激活列之前
  reinforcements: REINFORCEMENTS,
  // 道具 (放在海藻平台上方)
  powerUps: [
    { x: 17 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 58 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 101 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 151 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 161 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 68 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 119 * TILE, y: 9 * TILE, letter: 'L' }
  ],
  // 玩家出生点 (地面行13上方)
  checkpoints: [
    { x: 72 * TILE, y: 11 * TILE },
    { x: 132 * TILE, y: 11 * TILE }
  ],
  // 关底 Boss: 阴兽魔神像格鲁梅迪斯 (先触手再嘴)
  bosses: [{ stageId: 3, x: 177 * TILE, y: 6 * TILE }],
  playerStart: { x: 2 * TILE, y: 11 * TILE },
  // 终点
  goalX: 196 * TILE,
  // 关卡主题
  theme: 'underwater'
}
