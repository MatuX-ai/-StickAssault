import { TILE } from '../constants.js'
import { buildLevel, populateEnemies } from './buildLevel.js'

// 第四关 - 森林遗迹: 分幻鬼格德姆加 (幻影合并时打核心开关)
const COLS = 172
export const LEVEL4 = buildLevel({
  cols: COLS,
  theme: 'forest',
  pits: [[30, 3], [78, 3], [126, 3]],
  highGrounds: [[46, 51, 12], [96, 102, 12]],
  platforms: [[20, 24], [56, 60], [88, 92], [118, 122], [146, 152]],
  enemies: populateEnemies(COLS, 'jungle', 1),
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
