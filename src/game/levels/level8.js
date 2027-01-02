import { TILE } from '../constants.js'
import { buildLevel, populateEnemies, populateReinforcements, addExtraFootSoldiers } from './buildLevel.js'

// 第八关 - 北极圈天王鬼城: 中 Boss 天王鬼龙神加瓦 (开墙) + 关底 天王创魔心格美拉莫斯王
// HP 公式: 本体 55+16*FINISHED+16*GUN, 嘴部 4+2*FINISHED+GUN, 荚舱 24+2*FINISHED+2*GUN
const COLS = 208
const PITS = [[30, 3], [78, 3], [124, 3], [166, 3]]
const HIGH_GROUNDS = [[48, 54, 12], [96, 102, 12], [142, 148, 12]]
// 跑图段截止列: 中 Boss 8a 激活列约 144
const COMBAT_END = 142
// 密度逐关递增 + 重型载具 (每 4 槽 1 台, 10 弹击毁) + 步兵再 +50%
const ENEMY_OPTIONS = { pits: PITS, highGrounds: HIGH_GROUNDS, endCol: COMBAT_END, stepMin: 4, stepSpan: 2, squadChance: 8, squadMin: 2, squadMax: 4, squadGap: 1, waves: 5, waveSize: 5, lastWaveSize: 6, heavyEvery: 4, vehicles: ['snowmobile', 'snowmobile', 'snowmobile', 'snowmobile', 'heli', 'heli'] }
const ENEMIES = populateEnemies(COLS, 'desert', 5, ENEMY_OPTIONS)
const REINFORCEMENTS = addExtraFootSoldiers(
  ENEMIES,
  populateReinforcements(COLS, 'desert', 5, ENEMY_OPTIONS),
  COLS, 'desert', 5, { ...ENEMY_OPTIONS, targetFoot: 132 }
)
export const LEVEL8 = buildLevel({
  cols: COLS,
  theme: 'arctic',
  pits: PITS,
  highGrounds: HIGH_GROUNDS,
  platforms: [[22, 26], [60, 64], [90, 94], [132, 136], [176, 192]],
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  powerUps: [
    { x: 24 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 62 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 92 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 134 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 178 * TILE, y: 9 * TILE, letter: 'S' }
  ],
  checkpoints: [
    { x: 64 * TILE, y: 11 * TILE },
    { x: 130 * TILE, y: 11 * TILE },
    { x: 174 * TILE, y: 11 * TILE }
  ],
  bosses: [
    { stageId: '8a', offset: 320 },
    { stageId: '8b', offset: 0 }
  ],
  goalX: 204 * TILE
})
