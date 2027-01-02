import { TILE } from '../constants.js'
import { buildLevel, populateEnemies, populateReinforcements, addExtraFootSoldiers } from './buildLevel.js'

// 第六关 - 喀斯特要塞: 兜鬼巨神兵格鲁蒂亚: HP = 64 + 8*GUN, 需绕背击打背心
const COLS = 180
const PITS = [[32, 3], [84, 3], [130, 3]]
const HIGH_GROUNDS = [[48, 54, 12], [100, 106, 12]]
// 跑图段截止列: Boss 激活列约 136
const COMBAT_END = 134
// 密度逐关递增 + 重型载具 (每 4 槽 1 台, 10 弹击毁) + 步兵再 +50%
const ENEMY_OPTIONS = { pits: PITS, highGrounds: HIGH_GROUNDS, endCol: COMBAT_END, stepMin: 4, stepSpan: 4, squadChance: 8, squadMin: 3, squadMax: 4, squadGap: 2, waves: 6, waveSize: 5, lastWaveSize: 5, heavyEvery: 4, vehicles: ['heli', 'tank', 'tank', 'tank'] }
const ENEMIES = populateEnemies(COLS, 'jungle', 3, ENEMY_OPTIONS)
const REINFORCEMENTS = addExtraFootSoldiers(
  ENEMIES,
  populateReinforcements(COLS, 'jungle', 3, ENEMY_OPTIONS),
  COLS, 'jungle', 3, { ...ENEMY_OPTIONS, targetFoot: 110 }
)
export const LEVEL6 = buildLevel({
  cols: COLS,
  theme: 'karst',
  pits: PITS,
  highGrounds: HIGH_GROUNDS,
  platforms: [[22, 26], [60, 66], [94, 98], [124, 128], [148, 168]],
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  powerUps: [
    { x: 24 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 62 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 96 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 126 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 150 * TILE, y: 9 * TILE, letter: 'S' }
  ],
  checkpoints: [{ x: 66 * TILE, y: 11 * TILE }, { x: 126 * TILE, y: 11 * TILE }],
  bosses: [{ stageId: 6 }],
  goalX: 176 * TILE
})
