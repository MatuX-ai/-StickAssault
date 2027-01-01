import { TILE } from '../constants.js'
import { buildLevel, populateEnemies } from './buildLevel.js'

// 第七关 - 雪山要塞 Wall: 依次击破 3 个能量核; 唯一一枚稀有 Falcon 清屏道具
const COLS = 176
export const LEVEL7 = buildLevel({
  cols: COLS,
  theme: 'snowmountain',
  pits: [[28, 3], [74, 3], [118, 3]],
  highGrounds: [[44, 50, 12], [96, 102, 12], [148, 154, 12]],
  platforms: [[18, 22], [56, 62], [88, 92], [128, 132], [154, 162]],
  enemies: populateEnemies(COLS, 'desert', 4),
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
