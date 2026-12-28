// 平台适配层统一入口 (阶段 3A)
//
// 重要: 本文件不得静态 import web.js —— 否则小游戏包会打进浏览器实现 (document/window)。
// 浏览器入口 (src/main.js) 显式调用 registerPlatform('web', webAdapter);
// 小游戏入口 (src/main.minigame.js) 显式调用 registerPlatform('wechat', wechatAdapter)。

const adapters = new Map()
let currentName = null
let current = null

// 注册一个平台实现
export function registerPlatform(name, adapter) {
  adapters.set(name, adapter)
  return adapter
}

// 选择当前平台 (未注册则抛错, 便于尽早暴露打包配置错误)
export function selectPlatform(name = 'web') {
  const adapter = adapters.get(name)
  if (!adapter) throw new Error(`[platform] 未注册的平台实现: ${name}`)
  currentName = name
  current = adapter
  return adapter
}

// 当前平台名 (供调试/断言)
export function currentPlatformName() {
  return currentName
}

function requireCurrent() {
  if (!current) {
    throw new Error('[platform] 尚未选择平台实现, 请先调用 selectPlatform()')
  }
  return current
}

export const createCanvas = (...args) => requireCurrent().createCanvas(...args)
export const raf = (...args) => requireCurrent().raf(...args)
export const cancelRaf = (...args) => requireCurrent().cancelRaf(...args)
export const now = (...args) => requireCurrent().now(...args)
export const onInput = (...args) => requireCurrent().onInput(...args)
export const offInput = (...args) => requireCurrent().offInput(...args)
export const onShow = (...args) => requireCurrent().onShow(...args)
export const onHide = (...args) => requireCurrent().onHide(...args)
export const getScreenInfo = (...args) => requireCurrent().getScreenInfo(...args)
export const onResize = (...args) => requireCurrent().onResize(...args)
export const getStorage = (...args) => requireCurrent().getStorage(...args)
export const setStorage = (...args) => requireCurrent().setStorage(...args)
export const createAudio = (...args) => requireCurrent().createAudio(...args)
export const registerAudioBackend = (...args) => requireCurrent().registerAudioBackend(...args)
export const playSound = (...args) => requireCurrent().playSound(...args)
export const startMusic = (...args) => requireCurrent().startMusic(...args)
export const stopMusic = (...args) => requireCurrent().stopMusic(...args)
export const pauseMusic = (...args) => {
  const fn = current && current.pauseMusic
  if (typeof fn === 'function') fn(...args)
}
export const resumeMusic = (...args) => {
  const fn = current && current.resumeMusic
  if (typeof fn === 'function') fn(...args)
}
export const toggleSound = (...args) => requireCurrent().toggleSound(...args)
export const toggleMusic = (...args) => requireCurrent().toggleMusic(...args)
export const loadImage = (...args) => requireCurrent().loadImage(...args)
export const getQuery = (...args) => requireCurrent().getQuery(...args)

// 视图变换 (阶段 3A): 逻辑 512x288 <-> 屏幕
// 说明: 适配器可以不实现这两个接口 (例如阶段 2E 的对照实现), 此时安全降级为无操作。
export function getViewTransform(...args) {
  const fn = current && current.getViewTransform
  return typeof fn === 'function' ? fn(...args) : null
}

export function beginFrame(...args) {
  const fn = current && current.beginFrame
  if (typeof fn === 'function') fn(...args)
  return null
}

export default {
  registerPlatform, selectPlatform, currentPlatformName,
  createCanvas, raf, cancelRaf, now,
  onInput, offInput, onShow, onHide,
  getScreenInfo, onResize, getStorage, setStorage,
  createAudio, registerAudioBackend, playSound, startMusic, stopMusic, pauseMusic, resumeMusic,
  toggleSound, toggleMusic,
  loadImage, getQuery,
  getViewTransform, beginFrame
}
