<template>
  <div class="game-root">
    <canvas
      ref="canvasRef"
      class="game-canvas"
    ></canvas>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { Game } from './game/engine/Game.js'
import { GAME_WIDTH, GAME_HEIGHT } from './game/constants.js'
import platform from './platform/index.js'
import { registerPlatform, selectPlatform } from './platform/index.js'
import * as webPlatform from './platform/web.js'

// 阶段 3A: 缩放与竖屏旋转已迁移到 Canvas 层 (platform/web.js 的 ViewTransform),
// 本组件只负责"浏览器画布宿主 + resize 触发", 不再做任何 CSS scale/rotate,
// 避免与 Canvas 变换形成双重缩放。
const canvasRef = ref(null)
let game = null
let resizeDisposer = null
let showDisposer = null
let hideDisposer = null

registerPlatform('web', webPlatform)
selectPlatform('web')

onMounted(() => {
  const surface = platform.createCanvas(GAME_WIDTH, GAME_HEIGHT, canvasRef.value)
  game = new Game(surface)
  const query = platform.getQuery()
  game.start()
  // 调试: ?level=1..10 跳关, ?god=1 无敌, ?touch=1 强制显示 Canvas 虚拟按键
  //       ?p2=1 切换 2P 配色 (蓝色头带, 默认 1P 红色)
  const lv = parseInt(query.get('level'))
  if (lv >= 1 && lv <= game.totalLevels) game.startAtLevel(lv)
  if (query.get('god') === '1') game.godMode = true
  if (query.get('p2') === '1') game.setPlayerVariant('blue')
  // 调试入口: 仅开发模式或 ?debug=1 时暴露
  // 主名 __stickAssault; 保留 __contra 作为只读别名 (兼容旧调试脚本)
  if (import.meta.env.DEV || query.get('debug') === '1') {
    window.__stickAssault = game
    try {
      Object.defineProperty(window, '__contra', {
        get: () => game,
        configurable: true
      })
    } catch (e) {
      window.__contra = game
    }
  }

  // 尺寸变化只需重算视图变换, 下一帧 beginFrame 会应用
  resizeDisposer = platform.onResize(() => {})
  // 生命周期: 切后台暂停 (停 raf + 释放按键), 回前台恢复并复位计时器
  showDisposer = platform.onShow(() => { if (game) game.resume() })
  hideDisposer = platform.onHide(() => { if (game) game.pause() })
})

onBeforeUnmount(() => {
  if (resizeDisposer) resizeDisposer()
  if (showDisposer) showDisposer()
  if (hideDisposer) hideDisposer()
  if (game) game.stop()
})
</script>

<style scoped>
.game-root {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background: #000;
  overflow: hidden;
  touch-action: none;
}

/* 画布 CSS 尺寸铺满容器; 实际的 cover 缩放与竖屏旋转由 Canvas 变换实现 */
.game-canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}
</style>
