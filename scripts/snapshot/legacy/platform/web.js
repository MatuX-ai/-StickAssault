// [对照用] 阶段 2E 的浏览器平台层 —— 原样复刻, 仅用于"改造前 vs 改造后"确定性对比。
// 该文件不使用 ViewTransform, 缩放/旋转完全由 App.vue 的 CSS 承担。

let audioBackend = null
let activeCanvas = null

export function createCanvas(width, height, existingCanvas = null) {
  const canvas = existingCanvas || document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = false
  canvas.style.touchAction = 'none'
  activeCanvas = canvas
  return { canvas, ctx }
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

function pointerInfo(e) {
  const rect = activeCanvas.getBoundingClientRect()
  const cw = activeCanvas.width
  const ch = activeCanvas.height
  const ratio = rect.width / (rect.height || 1)
  // 竖屏时 .game-stage 旋转 90deg，屏幕坐标系需反向映射回逻辑画布
  const rotated = Math.abs(ratio - cw / ch) > Math.abs(ratio - ch / cw)
  const x = rotated
    ? (e.clientY - rect.top) * cw / (rect.height || 1)
    : (e.clientX - rect.left) * cw / (rect.width || 1)
  const y = rotated
    ? (rect.right - e.clientX) * ch / (rect.width || 1)
    : (e.clientY - rect.top) * ch / (rect.height || 1)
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
    activeCanvas.addEventListener('pointermove', onPointerDown)
  }
  window.addEventListener('pointerup', onPointerUp)
  window.addEventListener('pointercancel', onPointerCancel)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    if (activeCanvas) {
      activeCanvas.removeEventListener('pointerdown', onPointerDown)
      activeCanvas.removeEventListener('pointermove', onPointerMove)
    }
    window.removeEventListener('pointerup', onPointerUp)
    window.removeEventListener('pointercancel', onPointerUp)
  }
}

export function offInput(disposer) {
  if (disposer) disposer()
}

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
    orientation: window.innerWidth > window.innerHeight ? 'landscape' : 'portrait'
  }
}

export function onResize(cb) {
  const onChanged = () => cb(getScreenInfo())
  window.addEventListener('resize', onChanged)
  window.addEventListener('orientationchange', onChanged)
  return () => {
    window.removeEventListener('resize', onChanged)
    window.removeEventListener('orientationchange', onChanged)
  }
}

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

export function createAudio() {
  let ctx = null
  let master = null
  return {
    init() {
      if (ctx) return
      const Ctx = window.AudioContext || window.webkitAudioContext
      ctx = new Ctx()
      master = ctx.createGain()
      master.gain.value = 0.35
      master.connect(ctx.destination)
    },
    get ctx() { return ctx },
    get master() { return master },
    resume() {
      if (ctx && ctx.state === 'suspended') ctx.resume()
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
  return new URLSearchParams(window.location.search)
}
