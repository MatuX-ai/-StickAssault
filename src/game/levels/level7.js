import { TILE } from '../constants.js'
import { buildLevel, populateEnemies, populateReinforcements, addExtraFootSoldiers } from './buildLevel.js'

// 第七关 - 雪山要塞 Wall: 依次击破 3 个能量核; 唯一一枚稀有 Falcon 清屏道具
const COLS = 176
const PITS = [[28, 3], [74, 3], [118, 3]]
const HIGH_GROUNDS = [[44, 50, 12], [96, 102, 12], [148, 154, 12]]
// 跑图段截止列: Boss 激活列约 132
const COMBAT_END = 130
// 密度逐关递增 + 重型载具 (每 4 槽 1 台, 10 弹击毁) + 步兵再 +50%
const ENEMY_OPTIONS = { pits: PITS, highGrounds: HIGH_GROUNDS, endCol: COMBAT_END, stepMin: 4, stepSpan: 2, squadChance: 7, squadMin: 3, squadMax: 4, squadGap: 1, waves: 5, waveSize: 5, lastWaveSize: 6, heavyEvery: 4, vehicles: ['snowmobile', 'snowmobile', 'snowmobile', 'heli', 'snowmobile'] }
const ENEMIES = populateEnemies(COLS, 'desert', 4, ENEMY_OPTIONS)
const REINFORCEMENTS = addExtraFootSoldiers(
  ENEMIES,
  populateReinforcements(COLS, 'desert', 4, ENEMY_OPTIONS),
  COLS, 'desert', 4, { ...ENEMY_OPTIONS, targetFoot: 117 }
)
export const LEVEL7 = buildLevel({
  cols: COLS,
  theme: 'snowmountain',
  pits: PITS,
  highGrounds: HIGH_GROUNDS,
  platforms: [[18, 22], [56, 62], [88, 92], [128, 132], [154, 162]],
  enemies: ENEMIES,
  reinforcements: REINFORCEMENTS,
  powerUps: [
    { x: 20 * TILE, y: 9 * TILE, letter: 'M' },
    { x: 58 * TILE, y: 9 * TILE, letter: 'S' },
    { x: 90 * TILE, y: 9 * TILE, letter: 'X' }, // 极稀有 Falcon (对机械低伤)
    { x: 130 * TILE, y: 9 * TILE, letter: 'L' },
    { x: 156 * TILE, y: 9 * TILE, letter: 'S' }
  ],
  checkpoints: [{ x: 62 * TILE, y: 11 * TILE }, { x: 124 * TILE, y: 11 * TILE }],
  bosses: [{ stageId: 7 }],
  goalX: 172 * TILE
})
