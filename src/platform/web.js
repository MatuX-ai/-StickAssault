// 浏览器平台适配器 (阶段 3A)
// 所有 DOM / Web Audio / 定时器 / 存储等浏览器 API 集中在此文件。
//
// 视图变换归属: 本文件持有唯一的 ViewTransform 实例。
//   - 画布后备存储 = 屏幕尺寸 * dpr, 渲染时由 beginFrame() 施加 cover 缩放 + 竖屏旋转;
//   - 指针坐标通过同一个 ViewTransform 反向映射回 512x288 逻辑坐标。
// App.vue 不再做任何 CSS 缩放 / rotate, 避免双重缩放。

import { ViewTransform } from './ViewTransform.js'
import { createQuery } from './Query.js'

let audioBackend = null
let activeCanvas = null
let activeCtx = null
let viewTransform = null
let logicalSize = { width: 512, height: 288 }
let inputDisposer = null

function ensureTransform() {
  if (!viewTransform) {
    viewTransform = new ViewTransform({
      logicalWidth: logicalSize.width,
      logicalHeight: logicalSize.height,
      width: window.innerWidth,
      height: window.innerHeight,
      dpr: window.devicePixelRatio || 1
    })
  }
  return viewTransform
}

export function createCanvas(width, height, existingCanvas = null) {
  const canvas = existingCanvas || document.createElement('canvas')
  logicalSize = { width: width || logicalSize.width, height: height || logicalSize.height }
  const transform = ensureTransform()
  transform.setLogicalSize(logicalSize.width, logicalSize.height)
  syncCanvasSize(canvas, transform)
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = false
  canvas.style.touchAction = 'none'
  activeCanvas = canvas
  activeCtx = ctx
  return { canvas, ctx }
}

// 把画布后备存储调整为设备像素尺寸, CSS 尺寸保持铺满容器 (由样式表负责)
// 注意: 仅在尺寸真正变化时写入, 避免每帧重置 ctx 状态 (会清空画布并产生多余的绘制指令)
function syncCanvasSize(canvas, transform) {
  const { width, height } = transform.getBackingSize()
  let resized = false
  if (canvas.width !== width) { canvas.width = width; resized = true }
  if (canvas.height !== height) { canvas.height = height; resized = true }
  if (resized && activeCtx) activeCtx.imageSmoothingEnabled = false
}

export function raf(cb) {
  return requestAnimationFrame(cb)
}

export function cancelRaf(id) {
  if (id != null) cancelAnimationFrame(id)
}

export function now() {
  return performance.now()
}

// --- 视图变换 -------------------------------------------------------------

export function getViewTransform() {
  return ensureTransform()
}

// 每帧渲染前调用: 重算变换并写入 ctx, 之后所有绘制按逻辑坐标书写
export function beginFrame() {
  const transform = ensureTransform()
  if (!activeCanvas || !activeCtx) return transform
  const rect = activeCanvas.getBoundingClientRect()
  const cssWidth = rect.width || window.innerWidth
  const cssHeight = rect.height || window.innerHeight
  transform.update({
    width: cssWidth,
    height: cssHeight,
    dpr: window.devicePixelRatio || 1
  })
  syncCanvasSize(activeCanvas, transform)
  // contain 缩放的黑边: 在 setTransform 之前用**设备像素**坐标填满整块画布,
  // 否则黑边区域会残留上一帧像素 (画面只清逻辑 512x288 范围)。
  const bar = transform.getLetterbox()
  if (bar) {
    const ctx = activeCtx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, activeCanvas.width, activeCanvas.height)
  }
  // setTransform 覆盖整帧基准变换, 之后的 save/restore 都在此基准之上叠加
  transform.applyToContext(activeCtx)
  return transform
}

// --- 输入 -----------------------------------------------------------------

// 屏幕 CSS 坐标 -> 逻辑坐标 (与 beginFrame 使用的同一个 ViewTransform)
function toLogical(clientX, clientY) {
  const transform = ensureTransform()
  const rect = activeCanvas.getBoundingClientRect()
  const x = clientX - rect.left
  const y = clientY - rect.top
  return transform.toLogical(x, y)
}

function pointerInfo(e) {
  const { x, y } = toLogical(e.clientX, e.clientY)
  return { x, y, id: e.pointerId, button: e.button, pointerType: e.pointerType || 'mouse' }
}

export function onInput(handler) {
  const onKeyDown = (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
      e.preventDefault()
    }
    handler('keydown', e)
  }
  const onKeyUp = (e) => handler('keyup', e)
  const onPointerDown = (e) => {
    if (!activeCanvas || e.button !== 0 && e.pointerType === 'mouse') return
    e.preventDefault()
    if (e.pointerType === 'touch') handler('touch', e)
    handler('pointerdown', pointerInfo(e))
  }
  const onPointerUp = (e) => {
    if (!activeCanvas) return
    handler('pointerup', pointerInfo(e))
  }
  const onPointerMove = (e) => {
    if (!activeCanvas) return
    handler('pointermove', pointerInfo(e))
  }
  const onPointerCancel = (e) => {
    if (!activeCanvas) return
    handler('pointercancel', pointerInfo(e))
  }
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  if (activeCanvas) {
    activeCanvas.addEventListener('pointerdown', onPointerDown)
    activeCanvas.addEventListener('pointermove', onPointerMove)
  }
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerCancel)
  const disposer = () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    if (activeCanvas) {
      activeCanvas.removeEventListener('pointerdown', onPointerDown)
      activeCanvas.removeEventListener('pointermove', onPointerMove)
    }
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerCancel)
  }
  inputDisposer = disposer
  return disposer
}

export function offInput(disposer) {
  if (disposer) disposer()
  if (disposer && disposer === inputDisposer) inputDisposer = null
}

// --- 生命周期 -------------------------------------------------------------

export function onShow(cb) {
  const onVisibility = () => { if (!document.hidden) cb() }
  document.addEventListener('visibilitychange', onVisibility)
  return () => document.removeEventListener('visibilitychange', onVisibility)
}

export function onHide(cb) {
  const onVisibility = () => { if (document.hidden) cb() }
  document.addEventListener('visibilitychange', onVisibility)
  return () => document.removeEventListener('visibilitychange', onVisibility)
}

export function getScreenInfo() {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: window.devicePixelRatio || 1,
    orientation: window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'
  }
}

export function onResize(cb) {
  const onChanged = () => {
    const transform = ensureTransform()
    const info = getScreenInfo()
    transform.update(info)
    if (activeCanvas) syncCanvasSize(activeCanvas, transform)
    cb(info)
  }
  window.addEventListener('resize', onChanged)
  window.addEventListener('orientationchange', onChanged)
  return () => {
    window.removeEventListener('resize', onChanged)
    window.removeEventListener('orientationchange', onChanged)
  }
}

// --- 存储 -----------------------------------------------------------------

export function getStorage(key) {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? null : JSON.parse(raw)
  } catch (e) {
    return null
  }
}

export function setStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (e) {
    // 隐私模式或配额不足时忽略
  }
}

// === 音频后端原语：由 Audio.js 注入合成器，平台侧只负责上下文/恢复/定时器 ===
export function createAudio() {
  let ctx = null
  let master = null

  // 浏览器自动播放策略: AudioContext 初始为 suspended, 必须由用户手势激活。
  // 这里监听首次任意用户交互, 一旦发生就尝试恢复, 避免"点了开始却没声音"。
  // 恢复后通知 AudioSystem: 若有待播的菜单/战斗 BGM 立即起播。
  const unlock = () => {
    if (ctx && ctx.state === 'running' && audioBackend &&
        typeof audioBackend.onAudioUnlocked === 'function') {
      audioBackend.onAudioUnlocked()
    }
  }
  const kick = () => {
    if (!ctx) return
    if (ctx.state === 'suspended') {
      const p = ctx.resume()
      if (p && typeof p.then === 'function') p.then(unlock).catch(() => {})
      else unlock()
    } else {
      unlock()
    }
  }
  const gestureEvents = ['pointerdown', 'keydown', 'touchstart']
  const attachGesture = () => {
    for (const ev of gestureEvents) {
      window.addEventListener(ev, kick, { passive: true })
    }
  }
  const detachGesture = () => {
    for (const ev of gestureEvents) {
      window.removeEventListener(ev, kick)
    }
  }

  return {
    init() {
      if (ctx) return
      const Ctx = window.AudioContext || window.webkitAudioContext
      ctx = new Ctx()
      master = ctx.createGain()
      master.gain.value = 0.55
      master.connect(ctx.destination)
      attachGesture()
    },
    get ctx() { return ctx },
    get master() { return master },
    resume() {
      if (ctx && ctx.state === 'suspended') {
        const p = ctx.resume()
        // resume() 返回 Promise: 失败时静默, 不影响游戏逻辑
        if (p && typeof p.then === 'function') p.then(unlock).catch(() => {})
        else unlock()
      } else {
        unlock()
      }
    },
    dispose() {
      detachGesture()
    },
    setTimer(fn, ms) { return setTimeout(fn, ms) },
    clearTimer(id) { clearTimeout(id) }
  }
}

export function registerAudioBackend(backend) {
  audioBackend = backend
}

export function playSound(name) {
  const fn = audioBackend && audioBackend[name]
  if (typeof fn === 'function') fn.call(audioBackend)
}

export function startMusic() {
  if (audioBackend) audioBackend.startMusic()
}

export function stopMusic() {
  if (audioBackend) audioBackend.stopMusic()
}

// 浏览器端 BGM 由 Web Audio 的定时器音序驱动, 无需暂停/恢复接口
// (后台时页面会自行节流, 生命周期由 Game.pause/resume 处理)
export function pauseMusic() {}

export function resumeMusic() {}

export function toggleSound() {
  return audioBackend ? audioBackend.toggleSound() : true
}

export function toggleMusic() {
  return audioBackend ? audioBackend.toggleMusic() : true
}

export function loadImage(keyOrUrl) {
  const img = new Image()
  img.src = keyOrUrl
  return img
}

export function getQuery() {
  return createQuery(window.location.search)
}
