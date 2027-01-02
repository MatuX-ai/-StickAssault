// 游戏启动引导 (阶段 3A)
// 浏览器入口与小游戏入口共用这一份逻辑, 保证两端行为一致:
//   - 创建画布 -> 实例化 Game -> 启动循环 -> 解析调试参数 -> 接入输入/生命周期
// 本模块不引用 Vue, 也不直接访问 document/window。

import { GAME_WIDTH, GAME_HEIGHT } from './constants.js'
import { Game } from './engine/Game.js'
import platform from '../platform/index.js'

export function bootstrap(options = {}) {
  const {
    canvas = null,          // 传入已有画布 (浏览器 DOM canvas); 小游戏传 null
    debugGlobal = null,     // 挂载调试句柄的对象 (浏览器传 window, 小游戏传 globalThis)
    debugKey = '__stickAssault',
    enableDebug = false
  } = options

  const surface = platform.createCanvas(GAME_WIDTH, GAME_HEIGHT, canvas)
  const game = new Game(surface)

  // 先启动循环 (initSprites / input.attach / audio.init), 再应用调试参数。
  // 顺序不可颠倒: startAtLevel -> loadLevel -> audio.startMusic 需要 AudioContext 已存在。
  game.start()

  // 调试参数: ?level=1..10 跳关, ?god=1 无敌, ?touch=1 强制虚拟按键
  //           ?p2=1 切换 2P 配色 (蓝色头带, 默认 1P 红色)
  const query = platform.getQuery()
  const lv = parseInt(query.get('level'))
  if (lv >= 1 && lv <= game.totalLevels) game.startAtLevel(lv)
  if (query.get('god') === '1') game.godMode = true
  if (query.get('p2') === '1') game.setPlayerVariant('blue')
  if (enableDebug && debugGlobal) {
    debugGlobal[debugKey] = game
    // 保留旧调试名作为只读别名 (兼容历史脚本)
    try {
      Object.defineProperty(debugGlobal, '__contra', {
        get: () => game,
        configurable: true
      })
    } catch (e) {
      debugGlobal.__contra = game
    }
  }

  // 生命周期: 切后台暂停 (停 raf + 释放按键 + 停 BGM), 回前台恢复并复位计时器
  const showDisposer = platform.onShow(() => game.resume())
  const hideDisposer = platform.onHide(() => game.pause())
  // 尺寸变化: 视图变换在下一帧 beginFrame 自动重算, 这里无需额外处理
  const resizeDisposer = platform.onResize(() => {})

  return {
    game,
    surface,
    dispose() {
      if (resizeDisposer) resizeDisposer()
      if (showDisposer) showDisposer()
      if (hideDisposer) hideDisposer()
      game.stop()
    }
  }
}
