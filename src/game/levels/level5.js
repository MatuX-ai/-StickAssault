import { TILE } from '../constants.js'
import { buildLevel, populateEnemies, populateReinforcements, addExtraFootSoldiers } from './buildLevel.js'

// 第五关 - 西伯利亚冻土基地: 重装甲扫讨车 + 高速反重力飞碟格鲁塔夫
const COLS = 176
const PITS = [[36, 3], [92, 3], [138, 3]]
const HIGH_GROUNDS = [[52, 58, 12], [110, 116, 12]]
// 跑图段截止列: Boss 激活列约 132
const COMBAT_END = 130
// 密度逐关递增 + 重型载具 (每 4 槽 1 台, 10 弹击毁) + 步兵再 +50%
const ENEMY_OPTIONS = { pits: PITS, highGrounds: HIGH_GROUNDS, endCol: COMBAT_END, stepMin: 4, stepSpan: 3, squadChance: 6, squadMin: 3, squadMax: 4, squadGap: 2, waves: 4, waveSize: 5, lastWaveSize: 5, heavyEvery: 4, vehicles: ['snowmobile', 'snowmobile', 'snowmobile', 'heli', 'snowmobile'] }
const ENEMIES = populateEnemies(COLS, 'desert', 2, ENEMY_OPTIONS)
const REINFORCEMENTS = addExtraFootSoldiers(
  ENEMIES,
  populateReinforcements(COLS, 'desert', 2, ENEMY_OPTIONS),
  COLS, 'desert', 2, { ...ENEMY_OPTIONS, targetFoot: 92 }
)
export const LEVEL5 = buildLevel({
  cols: COLS,
  theme: 'siberia',
  pits: PITS,
  highGrounds: HIGH_GROUNDS,
  platforms: [[24, 28], [64, 68], [100, 104], [132, 136], [154, 160]],
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  powerUps: [
    { x: 26 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 66 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 102 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 134 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 156 * TILE, y: 9 * TILE, letter: 'S' }
  ],
  checkpoints: [{ x: 64 * TILE, y: 11 * TILE }, { x: 124 * TILE, y: 11 * TILE }],
  bosses: [{ stageId: 5 }],
  goalX: 172 * TILE
})
