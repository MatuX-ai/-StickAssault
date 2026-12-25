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

// --- 生命周期 (未适配: 空实现) --------------------------------------------

export function onShow(cb) {
  return () => {}
}

export function onHide(cb) {
  return () => {}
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

// --- 音频 (阶段 3A 占位, 真实实现见 3B/3C) --------------------------------

export function createAudio() {
  return {
    init() {},
    get ctx() { return null },
    get master() { return null },
    resume() {},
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
