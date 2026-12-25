// [对照用] 阶段 2E 的平台层入口 —— 原样复刻, 仅用于"改造前 vs 改造后"的确定性对比。
// 与当前 src/platform/index.js 的唯一差别: 静态引入 web 且默认选中 web。
import * as web from './web.js'

const adapters = { web }
let current = adapters.web

export function selectPlatform(name = 'web') {
  const adapter = adapters[name]
  if (!adapter) throw new Error(`[platform] 未注册的平台实现: ${name}`)
  current = adapter
}

export const createCanvas = (...args) => current.createCanvas(...args)
export const raf = (...args) => current.raf(...args)
export const cancelRaf = (...args) => current.cancelRaf(...args)
export const now = (...args) => current.now(...args)
export const onInput = (...args) => current.onInput(...args)
export const offInput = (...args) => current.offInput(...args)
export const onShow = (...args) => current.onShow(...args)
export const onHide = (...args) => current.onHide(...args)
export const getScreenInfo = (...args) => current.getScreenInfo(...args)
export const onResize = (...args) => current.onResize(...args)
export const getStorage = (...args) => current.getStorage(...args)
export const setStorage = (...args) => current.setStorage(...args)
export const createAudio = (...args) => current.createAudio(...args)
export const registerAudioBackend = (...args) => current.registerAudioBackend(...args)
export const playSound = (...args) => current.playSound(...args)
export const startMusic = (...args) => current.startMusic(...args)
export const stopMusic = (...args) => current.stopMusic(...args)
export const toggleSound = (...args) => current.toggleSound(...args)
export const toggleMusic = (...args) => current.toggleMusic(...args)
export const loadImage = (...args) => current.loadImage(...args)
export const getQuery = (...args) => current.getQuery(...args)

export default {
  createCanvas, raf, cancelRaf, now,
  onInput, offInput, onShow, onHide,
  getScreenInfo, onResize, getStorage, setStorage,
  createAudio, registerAudioBackend, playSound, startMusic, stopMusic, toggleSound, toggleMusic,
  loadImage, getQuery
}
