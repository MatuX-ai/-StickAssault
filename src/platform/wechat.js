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

// --- 音频 (阶段 3B: 资源播放) ----------------------------------------------
//
// 小游戏没有 Web Audio, 无法实时合成音效。本文件的做法是:
//   - 音效与 BGM 由 scripts/render-audio.mjs 离线预渲染为 WAV, 放在
//     minigame/assets/audio/ (随包发布);
//   - 这里用 wx.createInnerAudioContext() 播放这些资源;
//   - 音效走"实例池 + 轮转复用", 避免高频开火反复创建上下文耗尽;
//   - BGM 用独立上下文 loop=true 循环播放, 不依赖 setTimeout 音序链;
//   - 首次用户手势后恢复音频 (部分机型要求);
//   - 设备不支持 / 播放出错时静默降级, 绝不抛错打断游戏。
//
// 约束: 全部 wx.* 调用收敛在本文件 (小游戏音频只允许出现在 wechat.js / douyin.js)。
//
// 注意: 资源清单 AUDIO_SFX_FILES 必须与 src/game/engine/AudioDefs.js 的 SFX_NAMES
//       保持一致 (由 scripts/check-audio.mjs 校验), 否则小游戏端会缺音效。

const AUDIO_SFX_POOL_SIZE = 8
const AUDIO_SFX_FILES = [
  'shoot.wav', 'machineGun.wav', 'spread.wav', 'laser.wav', 'fireball.wav',
  'flash.wav', 'jump.wav', 'splash.wav', 'hit.wav', 'explosion.wav',
  'powerUp.wav', 'swapWeapon.wav', 'playerDie.wav', 'enemyDie.wav',
  'throwGrenade.wav', 'levelClear.wav',
  'vehicleHelicopter.wav', 'vehicleSubmarine.wav', 'vehicleWalker.wav'
]
const AUDIO_MUSIC_FILE = 'bgm_loop.wav'
const AUDIO_BASE_PATH = 'assets/audio/'

// 资源清单 (供测试校验与平台层自检)
export function getAudioResourceManifest() {
  return {
    sfx: AUDIO_SFX_FILES.slice(),
    music: AUDIO_MUSIC_FILE,
    basePath: AUDIO_BASE_PATH,
    poolSize: AUDIO_SFX_POOL_SIZE
  }
}

export function createAudio() {
  const wx = getWx()
  let inited = false
  let supported = false
  const pool = []
  let cursor = 0
  let musicCtx = null
  let musicShouldPlay = false
  let soundEnabled = true
  let musicEnabled = true
  let gestureSeen = false

  function ensurePool() {
    if (!wx || typeof wx.createInnerAudioContext !== 'function') return
    for (let i = 0; i < AUDIO_SFX_POOL_SIZE; i++) {
      try {
        const c = wx.createInnerAudioContext()
        if (!c) break
        c.volume = 1
        pool.push(c)
      } catch (e) {
        break // 设备不支持时直接降级为无声
      }
    }
    supported = pool.length > 0
  }

  // 首次用户手势后标记 (小游戏音频策略)
  function bindGesture() {
    if (!wx || typeof wx.onTouchStart !== 'function') return
    try {
      wx.onTouchStart(() => {
        gestureSeen = true
        resume()
      })
    } catch (e) {
      // 忽略: 手势绑定失败不影响主流程
    }
  }

  function playSfx(name) {
    if (!supported || !soundEnabled) return
    const file = `${AUDIO_BASE_PATH}${name}.wav`
    const ctx = pool[cursor % pool.length]
    cursor++
    try {
      ctx.stop()
      ctx.src = file
      ctx.play()
    } catch (e) {
      // 静默失败: 单个音效播放失败不应影响游戏
    }
  }

  function ensureMusic() {
    if (!supported) return null
    if (musicCtx) return musicCtx
    try {
      musicCtx = wx.createInnerAudioContext()
      musicCtx.loop = true
      musicCtx.volume = 1
    } catch (e) {
      musicCtx = null
    }
    return musicCtx
  }

  function playMusic() {
    if (!musicEnabled) return
    const ctx = ensureMusic()
    if (!ctx) return
    musicShouldPlay = true
    try {
      ctx.stop()
      ctx.src = `${AUDIO_BASE_PATH}${AUDIO_MUSIC_FILE}`
      ctx.play()
    } catch (e) {
      // 静默失败
    }
  }

  function stopMusic() {
    musicShouldPlay = false
    if (!musicCtx) return
    try {
      musicCtx.stop()
    } catch (e) { /* 静默 */ }
  }

  function pauseMusic() {
    if (!musicCtx || !musicShouldPlay) return
    try {
      musicCtx.pause()
    } catch (e) { /* 静默 */ }
  }

  function resumeMusic() {
    if (!musicCtx || !musicShouldPlay) return
    try {
      musicCtx.play()
    } catch (e) { /* 静默 */ }
  }

  // === 接应载具循环声 (过关接送): 独立循环上下文 + 实时改 volume ===
  // 音量变化 (大声接近 → 小声怠机 → 大声离开) 由 Audio.setVehicleLevel 逐帧写入
  let vehicleCtx = null
  function ensureVehicle() {
    if (!supported || !soundEnabled) return null
    if (vehicleCtx) return vehicleCtx
    try {
      vehicleCtx = wx.createInnerAudioContext()
      vehicleCtx.loop = true
      vehicleCtx.volume = 0
    } catch (e) {
      vehicleCtx = null
    }
    return vehicleCtx
  }
  function startVehicleLoop(name) {
    const cv = ensureVehicle()
    if (!cv) return
    try {
      cv.stop()
      cv.src = `${AUDIO_BASE_PATH}${name}.wav`
      cv.volume = 0
      cv.play()
    } catch (e) { /* 静默 */ }
  }
  function setVehicleVolume(v) {
    if (!vehicleCtx) return
    try {
      vehicleCtx.volume = Math.max(0, Math.min(1, v))
    } catch (e) { /* 静默 */ }
  }
  function stopVehicleLoop() {
    if (!vehicleCtx) return
    try {
      vehicleCtx.stop()
    } catch (e) { /* 静默 */ }
  }

  return {
    init() {
      if (inited) return
      inited = true
      ensurePool()
      bindGesture()
    },
    // 小游戏没有 Web Audio 上下文: 保持 null, AudioSystem 会走资源播放分支
    get ctx() { return null },
    get master() { return null },
    resume() {
      // 手势后恢复: 若 BGM 处于应播状态则重新播放
      if (gestureSeen && musicShouldPlay) resumeMusic()
    },
    setTimer(fn, ms) { return setTimeout(fn, ms) },
    clearTimer(id) { clearTimeout(id) },
    // --- 资源播放接口 (浏览器端没有这些方法, Audio.js 会做能力检测) ---
    playSfx,
    playMusic,
    stopMusic,
    pauseMusic,
    resumeMusic,
    startVehicleLoop,
    setVehicleVolume,
    stopVehicleLoop,
    setSoundEnabled(on) { soundEnabled = !!on },
    setMusicEnabled(on) { musicEnabled = !!on },
    // 供测试/调试观察内部状态
    get poolSize() { return pool.length },
    get supported() { return supported },
    get musicPlaying() { return musicShouldPlay }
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

export function pauseMusic() {
  if (audioBackend && typeof audioBackend.pauseMusic === 'function') audioBackend.pauseMusic()
}

export function resumeMusic() {
  if (audioBackend && typeof audioBackend.resumeMusic === 'function') audioBackend.resumeMusic()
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
