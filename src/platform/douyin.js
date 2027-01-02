// 抖音小游戏平台适配器空壳 (阶段 3A)
//
// 本轮**不实现** tt.* 具体逻辑 (阶段 3C 验证)。
// 行为约定: 与 wechat.js 同构的接口集合, 但不调用任何 tt.* API;
// 调用不会抛错, 而是走"空实现"路径 —— 真实适配前, 该平台不可用于真机运行。
//
// 说明: 为保持与 web.js / wechat.js 的接口形状一致, 这里采用安全的空实现,
// 而不是 2E 的 notImplemented 抛错写法 —— 这样小游戏包在未适配抖音时
// 也能安全构建/启动, 而不会在运行时中断。

import { ViewTransform } from './ViewTransform.js'
import { createQuery } from './Query.js'

let activeCanvas = null
let activeCtx = null
let viewTransform = null
let logicalSize = { width: 512, height: 288 }
let audioBackend = null
let inputDisposer = null

function getGlobal() {
  if (typeof globalThis !== 'undefined') return globalThis
  if (typeof global !== 'undefined') return global
  if (typeof self !== 'undefined') return self
  return {}
}

function getTt() {
  const g = getGlobal()
  return g.tt || null
}

// --- 画布 (未适配: 返回空壳画布, 尺寸按逻辑分辨率) -----------------------

export function createCanvas(width, height, existingCanvas = null) {
  logicalSize = { width: width || logicalSize.width, height: height || logicalSize.height }
  const canvas = existingCanvas || { width: 0, height: 0, getContext: () => null }
  canvas.width = logicalSize.width
  canvas.height = logicalSize.height
  const ctx = canvas.getContext ? canvas.getContext('2d') : null
  viewTransform = new ViewTransform({
    logicalWidth: logicalSize.width,
    logicalHeight: logicalSize.height,
    width: logicalSize.width,
    height: logicalSize.height,
    dpr: 1
  })
  activeCanvas = canvas
  activeCtx = ctx
  return { canvas, ctx }
}

export function getViewTransform() {
  if (!viewTransform) {
    viewTransform = new ViewTransform({
      logicalWidth: logicalSize.width,
      logicalHeight: logicalSize.height,
      width: logicalSize.width,
      height: logicalSize.height,
      dpr: 1
    })
  }
  return viewTransform
}

export function beginFrame() {
  const transform = getViewTransform()
  if (activeCtx && typeof activeCtx.setTransform === 'function') {
    transform.applyToContext(activeCtx)
  }
  return transform
}

// --- 定时器 ---------------------------------------------------------------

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

// --- 输入 (未适配: 空实现) ------------------------------------------------

export function onInput(handler) {
  inputDisposer = () => {}
  return inputDisposer
}

export function offInput(disposer) {
  if (disposer) disposer()
}

// --- 生命周期 (阶段 3B: 与 wechat.js 同构) -------------------------------
//
// ⚠️ 未真机验证: tt.onShow / tt.onHide 的实际名称与行为需按抖音文档确认。
// 注册失败或 API 缺失时静默降级 (返回空 disposer), 不影响主流程。

let showCallbacks = []
let hideCallbacks = []

export function onShow(cb) {
  showCallbacks.push(cb)
  const tt = getTt()
  if (tt && typeof tt.onShow === 'function') {
    try {
      tt.onShow(() => {
        for (const fn of showCallbacks) fn()
      })
    } catch (e) { /* 静默降级 */ }
  }
  return () => {
    const i = showCallbacks.indexOf(cb)
    if (i >= 0) showCallbacks.splice(i, 1)
  }
}

export function onHide(cb) {
  hideCallbacks.push(cb)
  const tt = getTt()
  if (tt && typeof tt.onHide === 'function') {
    try {
      tt.onHide(() => {
        for (const fn of hideCallbacks) fn()
      })
    } catch (e) { /* 静默降级 */ }
  }
  return () => {
    const i = hideCallbacks.indexOf(cb)
    if (i >= 0) hideCallbacks.splice(i, 1)
  }
}

export function getScreenInfo() {
  return { width: logicalSize.width, height: logicalSize.height, dpr: 1, orientation: 'landscape' }
}

export function onResize(cb) {
  return () => {}
}

// --- 存储 (未适配: 空实现) ------------------------------------------------

export function getStorage(key) {
  return null
}

export function setStorage(key, value) {}

// --- 音频 (阶段 3B: 资源播放, 与 wechat.js 同构) --------------------------
//
// ⚠️ 未真机验证: 抖音小游戏的音频 API 名称与微信并不完全一致, 这里按
//    tt.createInnerAudioContext (与微信同名) 实现, 并做了多名称兜底探测:
//      - 创建: tt.createInnerAudioContext
//      - 生命周期: tt.onShow / tt.onHide
//    若真机 API 名称不同, 需按抖音文档调整 (本文件是唯一允许出现 tt.* 的地方)。
//
// 音效/BGM 资源由 scripts/render-audio.mjs 离线预渲染, 放在 minigame/assets/audio/。
// 与 wechat.js 相同: 音效走实例池轮转复用, BGM 独立上下文 loop 播放,
// 不依赖 setTimeout 音序链, 设备不支持时静默降级不抛错。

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

export function getAudioResourceManifest() {
  return {
    sfx: AUDIO_SFX_FILES.slice(),
    music: AUDIO_MUSIC_FILE,
    basePath: AUDIO_BASE_PATH,
    poolSize: AUDIO_SFX_POOL_SIZE
  }
}

export function createAudio() {
  const tt = getTt()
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
    if (!tt || typeof tt.createInnerAudioContext !== 'function') return
    for (let i = 0; i < AUDIO_SFX_POOL_SIZE; i++) {
      try {
        const c = tt.createInnerAudioContext()
        if (!c) break
        c.volume = 1
        pool.push(c)
      } catch (e) {
        break
      }
    }
    supported = pool.length > 0
  }

  function bindGesture() {
    if (!tt || typeof tt.onTouchStart !== 'function') return
    try {
      tt.onTouchStart(() => {
        gestureSeen = true
        resume()
      })
    } catch (e) { /* 忽略 */ }
  }

  function playSfx(name) {
    if (!supported || !soundEnabled) return
    const ctx = pool[cursor % pool.length]
    cursor++
    try {
      ctx.stop()
      ctx.src = `${AUDIO_BASE_PATH}${name}.wav`
      ctx.play()
    } catch (e) { /* 静默 */ }
  }

  function ensureMusic() {
    if (!supported) return null
    if (musicCtx) return musicCtx
    try {
      musicCtx = tt.createInnerAudioContext()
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
    } catch (e) { /* 静默 */ }
  }

  function stopMusic() {
    musicShouldPlay = false
    if (!musicCtx) return
    try { musicCtx.stop() } catch (e) { /* 静默 */ }
  }

  function pauseMusic() {
    if (!musicCtx || !musicShouldPlay) return
    try { musicCtx.pause() } catch (e) { /* 静默 */ }
  }

  function resumeMusic() {
    if (!musicCtx || !musicShouldPlay) return
    try { musicCtx.play() } catch (e) { /* 静默 */ }
  }

  // 接应载具循环声 (过关接送): 独立循环上下文 + 实时 volume
  let vehicleCtx = null
  function ensureVehicle() {
    if (!supported || !soundEnabled) return null
    if (vehicleCtx) return vehicleCtx
    try {
      vehicleCtx = tt.createInnerAudioContext()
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
    try { vehicleCtx.volume = Math.max(0, Math.min(1, v)) } catch (e) { /* 静默 */ }
  }
  function stopVehicleLoop() {
    if (!vehicleCtx) return
    try { vehicleCtx.stop() } catch (e) { /* 静默 */ }
  }

  return {
    init() {
      if (inited) return
      inited = true
      ensurePool()
      bindGesture()
    },
    get ctx() { return null },
    get master() { return null },
    resume() {
      if (gestureSeen && musicShouldPlay) resumeMusic()
    },
    setTimer(fn, ms) { return setTimeout(fn, ms) },
    clearTimer(id) { clearTimeout(id) },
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
    get poolSize() { return pool.length },
    get supported() { return supported },
    get musicPlaying() { return musicShouldPlay }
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

// --- 图片 / 查询 ----------------------------------------------------------

export function loadImage(keyOrUrl) {
  return { src: keyOrUrl }
}

export function getQuery() {
  const tt = getTt()
  if (!tt) return createQuery({})
  let query = {}
  if (typeof tt.getLaunchOptionsSync === 'function') {
    const opts = tt.getLaunchOptionsSync()
    if (opts && opts.query) query = opts.query
  }
  return createQuery(query)
}
