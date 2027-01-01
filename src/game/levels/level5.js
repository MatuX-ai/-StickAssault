import { TILE } from '../constants.js'
import { buildLevel, populateEnemies } from './buildLevel.js'

// 第五关 - 西伯利亚冻土基地: 重装甲扫讨车 + 高速反重力飞碟格鲁塔夫
const COLS = 176
export const LEVEL5 = buildLevel({
  cols: COLS,
  theme: 'siberia',
  pits: [[36, 3], [92, 3], [138, 3]],
  highGrounds: [[52, 58, 12], [110, 116, 12]],
  platforms: [[24, 28], [64, 68], [100, 104], [132, 136], [154, 160]],
  enemies: populateEnemies(COLS, 'desert', 2),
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
