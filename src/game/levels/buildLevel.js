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

// 重型载具配置 (需 10 弹击毁): 直升机 / 坦克 / 雪地车 / 潜艇
// groundY 为脚底基准 (标准地面为 13*TILE+4 = 212); 飞行/水下单位按各自高度放置
export function makeHeavyVehicle(type, c, groundY = 13 * TILE + 4) {
  if (type === 'heli') {
    // 低空悬停 (机身略高于地面, 站立射击即可命中)
    return {
      x: c * TILE,
      y: groundY - 12,
      type: 'heli',
      opts: { dir: -1, range: 110, speed: 1.1, fireInterval: 88, fireDelay: 22, hp: 10 }
    }
  }
  if (type === 'tank') {
    return {
      x: c * TILE,
      y: groundY,
      type: 'tank',
      opts: { dir: -1, range: 60, speed: 0.55, fireInterval: 96, fireDelay: 26, hp: 10 }
    }
  }
  if (type === 'snowmobile') {
    return {
      x: c * TILE,
      y: groundY,
      type: 'snowmobile',
      opts: { dir: -1, range: 85, speed: 0.9, fireInterval: 84, fireDelay: 18, hp: 10 }
    }
  }
  if (type === 'submarine') {
    return {
      x: c * TILE,
      y: 200,
      type: 'submarine',
      opts: { dir: -1, range: 100, speed: 0.9, fireInterval: 92, fireDelay: 22, hp: 10 }
    }
  }
  return null
}

// 通用敌人布点生成器 (以步兵班组为主体, 一路都有交火对象)
//
// 规划原则:
//   1. 每 stepMin~(stepMin+stepSpan-1) 列一个"战斗槽", 以步兵班组为主, 步兵占绝大多数
//   2. 班组后排士兵给更大的巡逻范围 (range 70-115) 与更快速度 (0.75-0.95), 主动向玩家推进
//   3. 按 pits/highGrounds 计算落点与安全巡逻范围: 不生成在坑上, 不走进坑里
//   4. endCol 截止在 Boss 激活列之前, 不把杂兵塞进 Boss 竞技场
//   5. 各关通过 stepMin/stepSpan/squadChance/squadMin/squadMax/squadGap 调密度, 逐关递增
//   6. heavyEvery > 0 时每 N 个槽位改放 1 台重型载具 (10 弹击毁), vehicles 指定型号轮换
export function populateEnemies(cols, theme, seed = 0, options = {}) {
  const pits = options.pits || []
  const highGrounds = options.highGrounds || []
  const startCol = options.startCol != null ? options.startCol : 18
  const endCol = options.endCol != null ? options.endCol : (cols - 24)
  const stepMin = options.stepMin || 6 // 战斗槽最小间距 (列)
  const stepSpan = options.stepSpan || 4 // 间距随机跨度
  const squadChance = options.squadChance != null ? options.squadChance : 6 // roll 0-9 小于该值出步兵班组
  const squadMin = options.squadMin != null ? options.squadMin : 2
  const squadMax = options.squadMax != null ? options.squadMax : 3
  const squadGap = options.squadGap || 2 // 班组成员间距 (列)
  const warmupSlots = options.warmupSlots != null ? options.warmupSlots : 2 // 开场热身单兵槽数
  const heavyEvery = options.heavyEvery || 0 // 每 N 槽放 1 台重型载具 (0 关闭)
  const vehicleTypes = options.vehicles || (theme === 'underwater' ? ['submarine'] : ['heli', 'tank'])
  const footType = theme === 'underwater' ? 'frogman' : 'soldier'
  const heavyType = theme === 'underwater' ? 'octopus' : 'mech'
  const staticType = theme === 'underwater' ? 'mine' : 'turret'
  const out = []

  const inPit = (c, margin = 0) => pits.some(([a, w]) => c >= a - margin && c < a + w + margin)
  const blocked = (c) => c < 6 || c > cols - 6 || inPit(c, 1)
  // 计算初始脚底 y (含高地); +4 与关卡原有配置一致, 首帧物理自动贴地
  const groundY = (c) => {
    let top = 13 * TILE
    for (const [a, b, topRow] of highGrounds) {
      if (c >= a && c <= b) top = Math.min(top, topRow * TILE)
    }
    return top + 4
  }
  // 炮台/机甲底座跨度大于 1 格, 避免跨在高地台阶边缘导致半埋
  const flatAt = (c) => {
    const h0 = groundY(c)
    const h1 = groundY(c + 1)
    return h1 === h0
  }
  // 重型地面载具 (宽 40px ≈ 3 列) 需要连续 3 列平地且不跨坑
  const flatSpan = (c0, span = 2) => {
    if (c0 > endCol - span) return false
    const h = groundY(c0)
    for (let k = 0; k <= span; k++) {
      const cc = c0 + k
      if (inPit(cc, 0)) return false
      if (groundY(cc) !== h) return false
    }
    return true
  }
  // 步兵向玩家推进 (默认向左) 时到最近深坑的安全距离
  const leftClearance = (c) => {
    let d = 9999
    for (const [a, w] of pits) {
      const pitRight = a + w
      if (pitRight <= c) d = Math.min(d, (c - pitRight) * TILE)
    }
    return d
  }
  const clampRange = (c, want) => Math.max(20, Math.min(want, leftClearance(c) - 8))

  const mkSoldier = (c, slot, role) => {
    // role: 0 前排普通兵 / 1 后排推进兵 / 2 侧翼兵
    const wantRange = role === 1 ? 95 + (slot % 3) * 10 : role === 2 ? 70 : 80
    const range = Math.round(clampRange(c, wantRange))
    const speed = role === 1 ? 0.95 : role === 2 ? 0.75 : 0.82
    return {
      x: c * TILE,
      y: groundY(c),
      type: footType,
      opts: {
        dir: -1,
        range,
        speed,
        fireInterval: 100 - (slot % 3) * 6,
        fireDelay: 12 + role * 14
      }
    }
  }

  let slot = 0
  let heavyCount = 0
  for (let c = startCol; c <= endCol;) {
    while (c <= endCol && blocked(c)) c++
    if (c > endCol) break
    // 重型载具槽位: 每 heavyEvery 槽替换 1 台 (10 弹击毁)
    const isHeavySlot = heavyEvery > 0 && slot >= warmupSlots && (slot % heavyEvery === heavyEvery - 1)
    if (isHeavySlot) {
      const vType = vehicleTypes[heavyCount % vehicleTypes.length]
      let placed = false
      if (vType === 'tank' || vType === 'snowmobile') {
        // 地面载具: 向右找连续 3 列平地, 并限制巡逻范围不走进左侧深坑
        for (let cc = c; cc <= c + 2 && cc <= endCol - 2; cc++) {
          if (!flatSpan(cc, 2)) continue
          const v = makeHeavyVehicle(vType, cc, groundY(cc))
          v.opts.range = Math.round(clampRange(cc, v.opts.range))
          out.push(v)
          placed = true
          break
        }
      } else {
        const v = makeHeavyVehicle(vType, c, groundY(c))
        if (v) { out.push(v); placed = true }
      }
      if (placed) {
        heavyCount++
        c += Math.max(stepMin + ((slot + seed) % stepSpan), 5)
        slot++
        continue
      }
    }
    const roll = (slot * 7 + seed * 3) % 10
    let step = stepMin + ((slot + seed) % stepSpan)
    if (roll < squadChance) {
      // 步兵班组: 开场前几槽减为单兵 (留出热身空间), 其余按 squadMin..squadMax 出人
      const size = slot < warmupSlots ? 1
        : Math.min(squadMax, squadMin + ((slot + seed + roll) % (squadMax - squadMin + 1)))
      for (let k = 0; k < size; k++) {
        const sc = c + k * squadGap
        if (sc > endCol) break
        if (k > 0 && blocked(sc)) continue
        out.push(mkSoldier(sc, slot, k === 0 ? 0 : (k % 2 === 1 ? 1 : 2)))
      }
      step = Math.max(step, (size - 1) * squadGap + 2)
    } else if (roll < squadChance + 2) {
      // 重甲 + 随行步兵
      if (!blocked(c) && flatAt(c)) {
        out.push({
          x: c * TILE,
          y: groundY(c),
          type: heavyType,
          opts: { dir: -1, range: 48, fireInterval: 88, fireDelay: 20, hp: 5, speed: 0.85 }
        })
      }
      const escortC = c + squadGap
      if (escortC <= endCol && !blocked(escortC)) out.push(mkSoldier(escortC, slot, 0))
      step = Math.max(step, squadGap + 2)
    } else {
      // 固定炮台 + 前出步兵
      if (!blocked(c) && flatAt(c) && !inPit(c + 1)) {
        out.push({
          x: c * TILE,
          y: groundY(c),
          type: staticType,
          opts: { fireInterval: 100, fireDelay: 20 }
        })
      }
      const escortC = c + squadGap
      if (escortC <= endCol && !blocked(escortC)) out.push(mkSoldier(escortC, slot, 2))
      step = Math.max(step, squadGap + 2)
    }
    c += step
    slot++
  }
  return out
}

// 增援补充波 (+50% 步兵): 在关内均匀布置触发点, 每波最多 7 人, delay 0/12/24… 帧错峰冲入
export function populateSurgeReinforcements(cols, theme, seed = 0, options = {}) {
  const count = options.count || 0
  if (count <= 0) return []
  const startCol = options.startCol != null ? options.startCol : 18
  const endCol = options.endCol != null ? options.endCol : (cols - 24)
  const footType = theme === 'underwater' ? 'frogman' : 'soldier'
  const span = Math.max(1, endCol - startCol)
  const perWave = 7
  const waveCount = Math.ceil(count / perWave)
  const waves = []
  let placed = 0
  for (let wi = 0; wi < waveCount; wi++) {
    const f = 0.12 + 0.76 * (wi / Math.max(1, waveCount - 1))
    const jitter = (((seed + wi) % 3) - 1) * 2
    const tc = Math.max(startCol, Math.min(endCol - 2, Math.round(startCol + span * f + jitter)))
    const n = Math.min(perWave, count - placed)
    for (let k = 0; k < n; k++) {
      waves.push({
        triggerX: tc * TILE,
        y: 13 * TILE + 4,
        type: footType,
        opts: {
          dir: -1,
          range: 88 + (k % 3) * 14 + (wi % 2) * 10,
          speed: 0.88 + (k % 2) * 0.08,
          fireInterval: 100 - (wi % 3) * 6,
          fireDelay: 14 + k * 6
        },
        delay: k * 12
      })
      placed++
    }
  }
  return waves
}

// 把 (预置 + 增援) 的步兵总数补到目标值 (默认再 +50%): 追加屏幕外冲入的步兵波次
// targetFoot 可显式指定 (按上一版步兵数 × 1.5 四舍五入)
export function addExtraFootSoldiers(enemies, reinforcements, cols, theme, seed = 0, options = {}) {
  const footTypes = ['soldier', 'frogman']
  const base = enemies.filter(e => footTypes.includes(e.type)).length +
    reinforcements.filter(r => footTypes.includes(r.type)).length
  const target = options.targetFoot != null ? options.targetFoot : Math.round(base * 1.5)
  const extra = Math.max(0, target - base)
  return [
    ...reinforcements,
    ...populateSurgeReinforcements(cols, theme, seed, { ...options, count: extra })
  ]
}

// 通用增援波次生成器 (所有关卡都配多波由屏幕外冲进来的步兵小队)
// 每条记录对应 1 个敌人, 同一 triggerX 下用 delay(帧) 错开刷出, 形成"先头 → 后续"的推进感。
// options.waves 波数 / waveSize 每波人数 / lastWaveSize 末波人数 / heavyWave 带重甲波的序号
export function populateReinforcements(cols, theme, seed = 0, options = {}) {
  const startCol = options.startCol != null ? options.startCol : 18
  const endCol = options.endCol != null ? options.endCol : (cols - 24)
  const footType = theme === 'underwater' ? 'frogman' : 'soldier'
  const heavyType = theme === 'underwater' ? 'octopus' : 'mech'
  const waveCount = options.waves || 5
  const waveSize = options.waveSize || 2
  const lastWaveSize = options.lastWaveSize != null ? options.lastWaveSize : waveSize + 1
  const heavyWave = options.heavyWave != null ? options.heavyWave : 2
  const stepDelay = options.stepDelay || 14
  const waves = []
  const span = Math.max(1, endCol - startCol)
  const fractions = []
  for (let wi = 0; wi < waveCount; wi++) {
    fractions.push(0.2 + 0.7 * (wi / Math.max(1, waveCount - 1)))
  }
  for (let wi = 0; wi < fractions.length; wi++) {
    const jitter = (((seed + wi) % 3) - 1) * 2
    const tc = Math.max(startCol, Math.min(endCol - 2, Math.round(startCol + span * fractions[wi] + jitter)))
    const n = wi === fractions.length - 1 ? lastWaveSize : waveSize
    for (let k = 0; k < n; k++) {
      waves.push({
        triggerX: tc * TILE,
        y: 13 * TILE + 4,
        type: footType,
        opts: {
          dir: -1,
          range: 90 + (wi % 2) * 20 + k * 18,
          speed: 0.88 + (k % 2) * 0.1,
          fireInterval: 98 - (wi % 3) * 6,
          fireDelay: 18 + k * 12
        },
        delay: k * stepDelay
      })
    }
    if (heavyWave >= 0 && wi === heavyWave && theme !== 'underwater') {
      waves.push({
        triggerX: tc * TILE,
        y: 13 * TILE + 4,
        type: heavyType,
        opts: { dir: -1, range: 48, fireInterval: 90, fireDelay: 30, hp: 5, speed: 0.85 },
        delay: n * stepDelay
      })
    }
  }
  return waves
}
