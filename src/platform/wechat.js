// 微信小游戏平台适配器 (阶段 3A)
//
// 本文件是**唯一**允许出现 wx.* 调用的小游戏平台文件。
// 约束:
//   - 不出现 document / window / localStorage / navigator 等浏览器 API;
//   - 音频相关接口本轮只做"安全静默占位": 调用不抛错、无实际发声,
//     真实音频资源与播放逻辑留到阶段 3B;
//   - 视图变换复用 platform/ViewTransform.js, 与浏览器端同一套坐标语义。

import { ViewTransform } from './ViewTransform.js'
import { createQuery } from './Query.js'

// 小游戏全局对象 (由运行时注入, 不在 ESM 顶层解构, 便于 mock 测试)
function getGlobal() {
  if (typeof globalThis !== 'undefined') return globalThis
  if (typeof global !== 'undefined') return global
  if (typeof self !== 'undefined') return self
  return {}
}

function getWx() {
  const g = getGlobal()
  return g.wx || null
}

let activeCanvas = null
let activeCtx = null
let viewTransform = null
let logicalSize = { width: 512, height: 288 }
let inputDisposer = null
let audioBackend = null
let hideCallbacks = []
let showCallbacks = []
let touchPointers = new Map() // identifier -> { x, y } (屏幕 CSS 像素)

// --- 屏幕信息 -------------------------------------------------------------

function readWindowInfo() {
  const wx = getWx()
  if (!wx) return { width: logicalSize.width, height: logicalSize.height, dpr: 1 }
  let info = null
  if (typeof wx.getWindowInfo === 'function') {
    info = wx.getWindowInfo()
  } else if (typeof wx.getSystemInfoSync === 'function') {
    info = wx.getSystemInfoSync()
  }
  if (!info) return { width: logicalSize.width, height: logicalSize.height, dpr: 1 }
  const width = info.windowWidth || info.screenWidth || logicalSize.width
  const height = info.windowHeight || info.screenHeight || logicalSize.height
  const dpr = info.pixelRatio || 1
  return { width, height, dpr }
}

// --- 画布 -----------------------------------------------------------------

export function createCanvas(width, height, existingCanvas = null) {
  const wx = getWx()
  logicalSize = { width: width || logicalSize.width, height: height || logicalSize.height }
  let canvas = existingCanvas
  if (!canvas) {
    if (wx && typeof wx.createCanvas === 'function') {
      canvas = wx.createCanvas()
    } else {
      throw new Error('[platform:wechat] createCanvas: 缺少 wx.createCanvas()')
    }
  }
  const info = readWindowInfo()
  viewTransform = new ViewTransform({
    logicalWidth: logicalSize.width,
    logicalHeight: logicalSize.height,
    width: info.width,
    height: info.height,
    dpr: info.dpr
  })
  syncCanvasSize(canvas, viewTransform)
  const ctx = canvas.getContext('2d')
  if (ctx && 'imageSmoothingEnabled' in ctx) ctx.imageSmoothingEnabled = false
  activeCanvas = canvas
  activeCtx = ctx
  return { canvas, ctx }
}

function syncCanvasSize(canvas, transform) {
  const { width, height } = transform.getBackingSize()
  let resized = false
  if (canvas.width !== width) { canvas.width = width; resized = true }
  if (canvas.height !== height) { canvas.height = height; resized = true }
  if (resized && activeCtx && 'imageSmoothingEnabled' in activeCtx) {
    activeCtx.imageSmoothingEnabled = false
  }
}

// --- 视图变换 -------------------------------------------------------------

export function getViewTransform() {
  if (!viewTransform) {
    const info = readWindowInfo()
    viewTransform = new ViewTransform({
      logicalWidth: logicalSize.width,
      logicalHeight: logicalSize.height,
      width: info.width,
      height: info.height,
      dpr: info.dpr
    })
  }
  return viewTransform
}

// 每帧渲染前应用视图变换 (cover 缩放 + 竖屏旋转)
export function beginFrame() {
  const transform = getViewTransform()
  if (!activeCanvas || !activeCtx) return transform
  syncCanvasSize(activeCanvas, transform)
  transform.applyToContext(activeCtx)
  return transform
}

// --- 定时器 ----------------------------------------------------------------

export function raf(cb) {
  const g = getGlobal()
  if (typeof g.requestAnimationFrame === 'function') return g.requestAnimationFrame(cb)
  return setTimeout(() => cb(Date.now()), 1000 / 60)
}

export function cancelRaf(id) {
  if (id == null) return
  const g = getGlobal()
  if (typeof g.cancelAnimationFrame === 'function') {
    g.cancelAnimationFrame(id)
    return
  }
  clearTimeout(id)
}

export function now() {
  const g = getGlobal()
  if (typeof g.performance !== 'undefined' && typeof g.performance.now === 'function') {
    return g.performance.now()
  }
  return Date.now()
}

// --- 输入 -----------------------------------------------------------------

// 小游戏触摸坐标 (屏幕 CSS 像素) -> 逻辑坐标
function toLogical(clientX, clientY) {
  const transform = getViewTransform()
  return transform.toLogical(clientX, clientY)
}

function pointerIdOf(touch) {
  return touch.identifier != null ? touch.identifier : 0
}

// 小游戏触摸事件 -> 统一指针事件
function emitTouches(handler, type, e) {
  const touches = e && e.touches ? e.touches : []
  const changed = e && e.changedTouches ? e.changedTouches : []
  const list = type === 'pointerup' || type === 'pointercancel' ? changed : (changed.length ? changed : touches)
  for (const touch of list) {
    const id = pointerIdOf(touch)
    const clientX = touch.clientX != null ? touch.clientX : touch.pageX
    const clientY = touch.clientY != null ? touch.clientY : touch.pageY
    if (type === 'pointerdown') touchPointers.set(id, { clientX, clientY })
    if (type === 'pointerup' || type === 'pointercancel') touchPointers.delete(id)
    const { x, y } = toLogical(clientX, clientY)
    handler(type, {
      x, y, id,
      button: 0,
      pointerType: 'touch',
      clientX, clientY
    })
  }
  if (type === 'pointerdown') {
    // 触摸事件同时用于"触摸模式检测" (与浏览器端保持一致)
    handler('touch', { x: 0, y: 0, id: -1, pointerType: 'touch' })
  }
}

export function onInput(handler) {
  const wx = getWx()
  if (!wx) {
    inputDisposer = () => {}
    return inputDisposer
  }

  const onTouchStart = (e) => emitTouches(handler, 'pointerdown', e)
  const onTouchMove = (e) => emitTouches(handler, 'pointermove', e)
  const onTouchEnd = (e) => emitTouches(handler, 'pointerup', e)
  const onTouchCancel = (e) => emitTouches(handler, 'pointercancel', e)

  if (typeof wx.onTouchStart === 'function') wx.onTouchStart(onTouchStart)
  if (typeof wx.onTouchMove === 'function') wx.onTouchMove(onTouchMove)
  if (typeof wx.onTouchEnd === 'function') wx.onTouchEnd(onTouchEnd)
  if (typeof wx.onTouchCancel === 'function') wx.onTouchCancel(onTouchCancel)

  const disposer = () => {
    if (typeof wx.offTouchStart === 'function') wx.offTouchStart(onTouchStart)
    if (typeof wx.offTouchMove === 'function') wx.offTouchMove(onTouchMove)
    if (typeof wx.offTouchEnd === 'function') wx.offTouchEnd(onTouchEnd)
    if (typeof wx.offTouchCancel === 'function') wx.offTouchCancel(onTouchCancel)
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
  showCallbacks.push(cb)
  const wx = getWx()
  if (wx && typeof wx.onShow === 'function') {
    wx.onShow(() => {
      for (const fn of showCallbacks) fn()
    })
  }
  return () => {
    const i = showCallbacks.indexOf(cb)
    if (i >= 0) showCallbacks.splice(i, 1)
  }
}

export function onHide(cb) {
  hideCallbacks.push(cb)
  const wx = getWx()
  if (wx && typeof wx.onHide === 'function') {
    wx.onHide(() => {
      for (const fn of hideCallbacks) fn()
    })
  }
  return () => {
    const i = hideCallbacks.indexOf(cb)
    if (i >= 0) hideCallbacks.splice(i, 1)
  }
}

export function getScreenInfo() {
  const info = readWindowInfo()
  return {
    width: info.width,
    height: info.height,
    dpr: info.dpr,
    orientation: info.width > info.height ? 'landscape' : 'portrait'
  }
}

export function onResize(cb) {
  const wx = getWx()
  const onChanged = () => {
    const info = getScreenInfo()
    const transform = getViewTransform()
    transform.update(info)
    if (activeCanvas) syncCanvasSize(activeCanvas, transform)
    cb(info)
  }
  if (wx && typeof wx.onWindowResize === 'function') {
    wx.onWindowResize(onChanged)
    return () => {
      if (typeof wx.offWindowResize === 'function') wx.offWindowResize(onChanged)
    }
  }
  return () => {}
}

// --- 存储 -----------------------------------------------------------------

export function getStorage(key) {
  const wx = getWx()
  if (!wx || typeof wx.getStorageSync !== 'function') return null
  try {
    const raw = wx.getStorageSync(key)
    if (raw == null || raw === '') return null
    return typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch (e) {
    return null
  }
}

export function setStorage(key, value) {
  const wx = getWx()
  if (!wx || typeof wx.setStorageSync !== 'function') return
  try {
    wx.setStorageSync(key, JSON.stringify(value))
  } catch (e) {
    // 配额不足等异常忽略
  }
}

// --- 音频 (阶段 3A: 安全静默占位, 真实实现见阶段 3B) ----------------------
//
// 说明: AudioSystem (game/engine/Audio.js) 依赖 Web Audio 的
//       ctx.createOscillator / createGain / createBufferSource / createBiquadFilter /
//       createBuffer / currentTime / destination / sampleRate 等接口。
//       小游戏没有 Web Audio, 本轮不实现真实音频, 因此 createAudio() 返回一个
//       "什么都不做" 的后端: init/resume 静默成功, ctx/master 为 null,
//       AudioSystem 内部因 ctx 为 null 而跳过所有发声调用 —— 不抛错, 无副作用。

export function createAudio() {
  let initialized = false
  return {
    init() { initialized = true },
    get ctx() { return null },
    get master() { return null },
    resume() {},
    setTimer(fn, ms) { return setTimeout(fn, ms) },
    clearTimer(id) { clearTimeout(id) },
    get initialized() { return initialized }
  }
}

export function registerAudioBackend(backend) {
  audioBackend = backend
}

// 阶段 3B 之前的静默占位: 不发声, 不抛错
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

export function toggleSound() {
  return audioBackend ? audioBackend.toggleSound() : true
}

export function toggleMusic() {
  return audioBackend ? audioBackend.toggleMusic() : true
}

// --- 图片 -----------------------------------------------------------------

export function loadImage(keyOrUrl) {
  const wx = getWx()
  if (wx && typeof wx.createImage === 'function') {
    const img = wx.createImage()
    img.src = keyOrUrl
    return img
  }
  // 兜底: 返回一个带 src 的普通对象, 不抛错 (当前无调用点)
  return { src: keyOrUrl }
}

// --- 查询参数 -------------------------------------------------------------

export function getQuery() {
  const wx = getWx()
  if (!wx) return createQuery({})
  let query = {}
  if (typeof wx.getLaunchOptionsSync === 'function') {
    const opts = wx.getLaunchOptionsSync()
    if (opts && opts.query) query = opts.query
  }
  return createQuery(query)
}
