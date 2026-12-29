import { TILE, GAME_HEIGHT } from '../constants.js'

// 关卡 4-8 的共用瓦片生成器 (保证 3 格坑 / 浮空平台 / 高地 / 检查点可达)
const ROWS = GAME_HEIGHT / TILE // 18

const THEME_TILES = {
  jungle: { ground: 1, fill: 2, pit: 5, platform: 4, high: 3, highTop: 1 },
  desert: { ground: 7, fill: 7, pit: 12, platform: 11, high: 8, highTop: 7 },
  underwater: { ground: 13, fill: 13, pit: 17, platform: 15, high: 14, highTop: 13 }
}

export function buildLevel(cfg) {
  const cols = cfg.cols || 170
  const t = THEME_TILES[cfg.theme] || THEME_TILES.jungle
  const grid = Array.from({ length: ROWS }, () => new Array(cols).fill(0))
  const set = (c, r, v) => { if (grid[r] && c >= 0 && c < cols) grid[r][c] = v }
  for (let r = 13; r < ROWS; r++) {
    for (let c = 0; c < cols; c++) set(c, r, r === 13 ? t.ground : t.fill)
  }
  // 致命坑 (最多 3 格, 32 帧滞空可跨)
  for (const [a, w] of (cfg.pits || [])) {
    for (let c = a; c < a + w; c++) {
      for (let r = 13; r < ROWS; r++) set(c, r, t.pit)
    }
  }
  // 高地
  for (const [a, b, topRow] of (cfg.highGrounds || [])) {
    for (let c = a; c <= b; c++) {
      for (let r = topRow; r < 13; r++) set(c, r, t.high)
      set(c, topRow, t.highTop)
    }
  }
  // 浮空平台 (行 10, 可下穿)
  for (const [a, b] of (cfg.platforms || [])) {
    for (let c = a; c <= b; c++) set(c, 10, t.platform)
  }
  // 额外地形覆盖
  for (const [c, r, v] of (cfg.extraTiles || [])) set(c, r, v)

  const goalX = cfg.goalX || (cols - 4) * TILE
  // Boss 位置: 使锁场线落在终点前
  const bosses = cfg.bosses.map(b => ({ x: b.x != null ? b.x : (goalX - 300 - (b.offset || 0)), y: b.y != null ? b.y : 6 * TILE, stageId: b.stageId }))
  const checkpoints = cfg.checkpoints || [
    { x: Math.floor(cols * 0.35) * TILE, y: 11 * TILE },
    { x: Math.floor(cols * 0.68) * TILE, y: 11 * TILE }
  ]
  return {
    tiles: grid,
    cols,
    rows: ROWS,
    get width() { return this.cols * TILE },
    get height() { return this.rows * TILE },
    theme: cfg.theme || 'jungle',
    enemies: cfg.enemies || [],
    reinforcements: cfg.reinforcements || [],
    powerUps: cfg.powerUps || [],
    checkpoints,
    bosses,
    waterZones: cfg.waterZones || [],
    playerStart: cfg.playerStart || { x: 2 * TILE, y: 11 * TILE },
    goalX
  }
}

// 通用敌人布点生成器 (按主题选择普通兵种, 均匀分布在跑图段)
export function populateEnemies(cols, theme, seed = 0) {
  const types = theme === 'underwater'
    ? ['frogman', 'mine', 'jellyfish', 'octopus', 'torpedo']
    : theme === 'desert'
      ? ['soldier', 'turret', 'mech']
      : ['soldier', 'soldier', 'turret', 'mech']
  const out = []
  for (let c = 22; c < cols - 24; c += 12 + ((c + seed) % 5)) {
    const type = types[(Math.floor(c / 12) + seed) % types.length]
    // y 为**脚底位置** (敌人从脚下往上长): 地面 13*TILE, 高台 12*TILE 顶面
    const y = type === 'turret' ? 12 * TILE : 13 * TILE
    out.push({
      x: c * TILE, y, type,
      opts: { dir: -1, range: 40, fireInterval: 105, fireDelay: (c % 60), speed: 0.6 }
    })
  }
  return out
}
