import { TILE } from '../constants.js'
import { buildLevel, populateEnemies } from './buildLevel.js'

// 第六关 - 喀斯特要塞: 兜鬼巨神兵格鲁蒂亚: HP = 64 + 8*GUN, 需绕背击打背心
const COLS = 180
export const LEVEL6 = buildLevel({
  cols: COLS,
  theme: 'karst',
  pits: [[32, 3], [84, 3], [130, 3]],
  highGrounds: [[48, 54, 12], [100, 106, 12]],
  platforms: [[22, 26], [60, 66], [94, 98], [124, 128], [148, 168]],
  enemies: populateEnemies(COLS, 'jungle', 3),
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
