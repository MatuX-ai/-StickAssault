import { TILE } from '../constants.js'
import { buildLevel, populateEnemies, populateReinforcements, addExtraFootSoldiers } from './buildLevel.js'

// 第十关 - 地下军事基地: 地底要塞首领 重装钻地机甲 (先打掉左右臂炮, 再打动力核心)
const COLS = 212
const PITS = [[34, 3], [86, 3], [140, 3], [174, 3]]
const HIGH_GROUNDS = [[54, 60, 12], [106, 112, 12], [154, 160, 12]]
// 跑图段截止列: Boss 激活列约 168
const COMBAT_END = 166
// 密度逐关递增 + 重型载具 (每 4 槽 1 台, 10 弹击毁) + 步兵再 +50%
const ENEMY_OPTIONS = { pits: PITS, highGrounds: HIGH_GROUNDS, endCol: COMBAT_END, stepMin: 4, stepSpan: 2, squadChance: 8, squadMin: 3, squadMax: 4, squadGap: 1, waves: 5, waveSize: 5, lastWaveSize: 6, heavyEvery: 4, vehicles: ['tank', 'tank', 'tank', 'tank', 'tank', 'heli', 'heli'] }
const ENEMIES = populateEnemies(COLS, 'jungle', 7, ENEMY_OPTIONS)
const REINFORCEMENTS = addExtraFootSoldiers(
  ENEMIES,
  populateReinforcements(COLS, 'jungle', 7, ENEMY_OPTIONS),
  COLS, 'jungle', 7, { ...ENEMY_OPTIONS, targetFoot: 155 }
)
export const LEVEL10 = buildLevel({
  cols: COLS,
  theme: 'underground',
  pits: PITS,
  highGrounds: HIGH_GROUNDS,
  platforms: [[22, 28], [64, 70], [96, 102], [128, 134], [182, 198]],
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  powerUps: [
    { x: 24 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 66 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 98 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 130 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 184 * TILE, y: 9 * TILE, letter: 'S' }
  ],
  checkpoints: [
    { x: 66 * TILE, y: 11 * TILE },
    { x: 132 * TILE, y: 11 * TILE },
    { x: 178 * TILE, y: 11 * TILE }
  ],
  bosses: [{ stageId: 10 }],
  goalX: 208 * TILE
})
