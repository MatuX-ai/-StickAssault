import { TILE } from '../constants.js'
import { buildLevel, populateEnemies, populateReinforcements, addExtraFootSoldiers } from './buildLevel.js'

// 第四关 - 森林遗迹: 分幻鬼格德姆加 (幻影合并时打核心开关)
const COLS = 172
const PITS = [[30, 3], [78, 3], [126, 3]]
const HIGH_GROUNDS = [[46, 51, 12], [96, 102, 12]]
// 跑图段截止列: Boss 激活列约 128 (128 之后留给 Boss 竞技场)
const COMBAT_END = 125
// 密度逐关递增 + 重型载具 (每 4 槽 1 台, 10 弹击毁) + 步兵再 +50%
const ENEMY_OPTIONS = { pits: PITS, highGrounds: HIGH_GROUNDS, endCol: COMBAT_END, stepMin: 4, stepSpan: 3, squadChance: 6, squadMin: 3, squadMax: 4, squadGap: 2, waves: 4, waveSize: 4, lastWaveSize: 5, heavyEvery: 4, vehicles: ['heli', 'tank'] }
const ENEMIES = populateEnemies(COLS, 'jungle', 1, ENEMY_OPTIONS)
const REINFORCEMENTS = addExtraFootSoldiers(
  ENEMIES,
  populateReinforcements(COLS, 'jungle', 1, ENEMY_OPTIONS),
  COLS, 'jungle', 1, { ...ENEMY_OPTIONS, targetFoot: 81 }
)
export const LEVEL4 = buildLevel({
  cols: COLS,
  theme: 'forest',
  pits: PITS,
  highGrounds: HIGH_GROUNDS,
  platforms: [[20, 24], [56, 60], [88, 92], [118, 122], [146, 152]],
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  powerUps: [
    { x: 22 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 58 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 90 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 120 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 148 * TILE, y: 9 * TILE, letter: 'S' }
  ],
  checkpoints: [{ x: 60 * TILE, y: 11 * TILE }, { x: 120 * TILE, y: 11 * TILE }],
  bosses: [{ stageId: 4 }],
  goalX: 168 * TILE
})
