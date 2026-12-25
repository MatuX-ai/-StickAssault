// 小游戏入口 (阶段 3A)
//
// 约束:
//   - 不引用 Vue, 不依赖 document / window / localStorage;
//   - 仅通过 platform 层访问宿主能力 (wx.* 全部收敛在 src/platform/wechat.js);
//   - 抖音小游戏本轮不实现 (douyin.js 仍为空壳), 若运行环境中不存在 wx 则选中抖音空壳。
//
// 注意: 这里不导入 platform/web.js —— 平台注册表已改为"显式注册",
//       因此浏览器实现不会进入小游戏包体。

import platform, { registerPlatform, selectPlatform } from './platform/index.js'
import * as wechatPlatform from './platform/wechat.js'
import * as douyinPlatform from './platform/douyin.js'
import { bootstrap } from './game/bootstrap.js'

// 取全局对象: 优先 globalThis, 回退到小游戏运行时常见的全局别名
function getGlobal() {
  if (typeof globalThis !== 'undefined') return globalThis
  if (typeof global !== 'undefined') return global
  if (typeof self !== 'undefined') return self
  return {}
}

function detectPlatform() {
  const g = getGlobal()
  if (g.wx) return 'wechat'
  if (g.tt) return 'douyin'
  return 'wechat'
}

export function startMinigame() {
  const name = detectPlatform()
  if (name === 'wechat') {
    registerPlatform('wechat', wechatPlatform)
    selectPlatform('wechat')
  } else {
    registerPlatform('douyin', douyinPlatform)
    selectPlatform('douyin')
  }

  return bootstrap({
    canvas: null, // 小游戏由 platform.createCanvas() 内部 wx.createCanvas() 创建
    debugGlobal: getGlobal(),
    enableDebug: true
  })
}

// 小游戏运行时自动启动
const globalScope = getGlobal()
if (globalScope.wx || globalScope.tt) {
  startMinigame()
}

export default startMinigame
