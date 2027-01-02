import { TILE } from '../constants.js'
import { buildLevel, populateEnemies, populateReinforcements, addExtraFootSoldiers } from './buildLevel.js'

// 第九关 - 太空基地: 轨道要塞首领 星环主机 (先击破左右护盾发生器, 再打核心)
const COLS = 196
const PITS = [[32, 3], [82, 3], [136, 3]]
const HIGH_GROUNDS = [[52, 58, 12], [106, 112, 12], [156, 162, 12]]
// 跑图段截止列: Boss 激活列约 152
const COMBAT_END = 150
// 密度逐关递增 + 重型载具 (每 4 槽 1 台, 10 弹击毁) + 步兵再 +50%
const ENEMY_OPTIONS = { pits: PITS, highGrounds: HIGH_GROUNDS, endCol: COMBAT_END, stepMin: 4, stepSpan: 2, squadChance: 8, squadMin: 3, squadMax: 4, squadGap: 1, waves: 7, waveSize: 4, lastWaveSize: 5, heavyEvery: 4, vehicles: ['tank', 'tank', 'tank', 'tank', 'heli', 'heli'] }
const ENEMIES = populateEnemies(COLS, 'desert', 6, ENEMY_OPTIONS)
const REINFORCEMENTS = addExtraFootSoldiers(
  ENEMIES,
  populateReinforcements(COLS, 'desert', 6, ENEMY_OPTIONS),
  COLS, 'desert', 6, { ...ENEMY_OPTIONS, targetFoot: 143 }
)
export const LEVEL9 = buildLevel({
  cols: COLS,
  theme: 'spacebase',
  pits: PITS,
  highGrounds: HIGH_GROUNDS,
  platforms: [[20, 26], [64, 70], [96, 102], [124, 130], [170, 182]],
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  powerUps: [
    { x: 24 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 66 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 98 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 126 * TILE, y: 9 * TILE, letter: 'F' },
    { x: 172 * TILE, y: 9 * TILE, letter: 'S' }
  ],
  checkpoints: [
    { x: 68 * TILE, y: 11 * TILE },
    { x: 130 * TILE, y: 11 * TILE },
    { x: 172 * TILE, y: 11 * TILE }
  ],
  bosses: [{ stageId: 9 }],
  goalX: 192 * TILE
})
