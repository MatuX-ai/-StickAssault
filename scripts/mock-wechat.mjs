#!/usr/bin/env node
// 微信小游戏平台适配器 mock 冒烟测试
//
// 在 Node 中构造一个最小 wx 运行时 (记录调用序列), 验证 src/platform/wechat.js:
//   1. createCanvas  -> wx.createCanvas + wx.getWindowInfo
//   2. onInput       -> wx.onTouchStart/Move/End/Cancel, 触摸坐标反向映射回逻辑坐标
//   3. onShow/onHide -> wx.onShow / wx.onHide 注册与触发
//   4. getStorage/setStorage -> wx.getStorageSync / setStorageSync
//   5. getQuery      -> wx.getLaunchOptionsSync().query
//   6. 音频占位      -> createAudio/playSound/startMusic/... 全部不抛错
//   7. 竖屏/横屏     -> 视图变换的坐标映射 (旋转时触摸与画面方向一致)
//
// 用法: node scripts/mock-wechat.mjs

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

let failures = 0
let checks = 0

function check(name, condition, detail = '') {
  checks++
  if (condition) {
    console.log(`  [PASS] ${name}`)
  } else {
    failures++
    console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`)
  }
}

function approx(a, b, eps = 0.001) {
  return Math.abs(a - b) < eps
}

// ---------------------------------------------------------------- mock wx
function createMockWx(options = {}) {
  const calls = []
  const listeners = new Map()
  const storage = new Map()
  const audioContexts = []

  const on = (name) => (fn) => {
    calls.push(name)
    if (!listeners.has(name)) listeners.set(name, [])
    listeners.get(name).push(fn)
  }
  const off = (name) => (fn) => {
    const arr = listeners.get(name) || []
    const i = arr.indexOf(fn)
    if (i >= 0) arr.splice(i, 1)
  }
  const emit = (name, e) => {
    for (const fn of listeners.get(name) || []) fn(e)
  }

  const canvas = {
    width: 0,
    height: 0,
    _ctx: null,
    getContext() {
      if (!this._ctx) {
        this._ctx = {
          imageSmoothingEnabled: true,
          setTransform() {},
          save() {}, restore() {}, translate() {}, scale() {}, rotate() {},
          fillRect() {}, strokeRect() {}, clearRect() {}, beginPath() {}, closePath() {},
          moveTo() {}, lineTo() {}, quadraticCurveTo() {}, bezierCurveTo() {},
          rect() {}, arc() {}, arcTo() {}, fill() {}, stroke() {}, clip() {},
          fillText() {}, strokeText() {}, drawImage() {},
          measureText() { return { width: 0 } },
          createLinearGradient() { return { addColorStop() {} } },
          createRadialGradient() { return { addColorStop() {} } }
        }
      }
      return this._ctx
    }
  }

  const wx = {
    __calls: calls,
    __listeners: listeners,
    __storage: storage,
    __canvas: canvas,
    __emit: emit,
    createCanvas() {
      calls.push('createCanvas')
      return canvas
    },
    getWindowInfo() {
      calls.push('getWindowInfo')
      return {
        windowWidth: options.width || 812,
        windowHeight: options.height || 375,
        pixelRatio: options.dpr || 2,
        screenWidth: options.width || 812,
        screenHeight: options.height || 375
      }
    },
    getSystemInfoSync() {
      calls.push('getSystemInfoSync')
      return wx.getWindowInfo()
    },
    onTouchStart: on('onTouchStart'),
    onTouchMove: on('onTouchMove'),
    onTouchEnd: on('onTouchEnd'),
    onTouchCancel: on('onTouchCancel'),
    offTouchStart: off('onTouchStart'),
    offTouchMove: off('onTouchMove'),
    offTouchEnd: off('onTouchEnd'),
    offTouchCancel: off('onTouchCancel'),
    onShow: on('onShow'),
    onHide: on('onHide'),
    onWindowResize: on('onWindowResize'),
    offWindowResize: off('onWindowResize'),
    getStorageSync(key) {
      calls.push('getStorageSync')
      return storage.has(key) ? storage.get(key) : ''
    },
    setStorageSync(key, value) {
      calls.push('setStorageSync')
      storage.set(key, value)
    },
    getLaunchOptionsSync() {
      calls.push('getLaunchOptionsSync')
      return { query: options.query || {} }
    },
    createImage() {
      calls.push('createImage')
      return { src: '' }
    },
    createInnerAudioContext() {
      calls.push('createInnerAudioContext')
      const ctx = {
        src: '', loop: false, volume: 1,
        _playing: false, _paused: false,
        // 记录 src 变更历史 (实例池会复用上下文, src 会被覆盖)
        srcHistory: [],
        _src: '',
        get src() { return this._src },
        set src(v) { this._src = v; this.srcHistory.push(v) },
        play() { calls.push('audio.play'); ctx._playing = true; ctx._paused = false },
        stop() { calls.push('audio.stop'); ctx._playing = false; ctx._paused = false },
        pause() { calls.push('audio.pause'); ctx._playing = false; ctx._paused = true },
        seek() {}, destroy() {}
      }
      audioContexts.push(ctx)
      return ctx
    }
  }
  wx.__audioContexts = audioContexts
  return wx
}

function touch(id, x, y) {
  return { identifier: id, clientX: x, clientY: y, pageX: x, pageY: y }
}

// ---------------------------------------------------------------- 主流程
async function main() {
  console.log('=== 1. 横屏: createCanvas / getWindowInfo / onInput 坐标映射 ===')
  {
    const wx = createMockWx({ width: 812, height: 375, dpr: 2, query: { level: '2', god: '1' } })
    globalThis.wx = wx

    const platform = await import('../src/platform/wechat.js')
    const surface = platform.createCanvas(512, 288)
    check('createCanvas 调用了 wx.createCanvas', wx.__calls.includes('createCanvas'))
    check('createCanvas 调用了 wx.getWindowInfo', wx.__calls.includes('getWindowInfo'))
    check('返回了 canvas 与 ctx', !!surface.canvas && !!surface.ctx)
    check('后备存储 = 屏幕尺寸 * dpr',
      surface.canvas.width === 812 * 2 && surface.canvas.height === 375 * 2,
      `${surface.canvas.width}x${surface.canvas.height}`)

    const info = platform.getScreenInfo()
    check('getScreenInfo 返回横屏', info.orientation === 'landscape', info.orientation)
    check('getScreenInfo 尺寸正确', info.width === 812 && info.height === 375, JSON.stringify(info))

    // 指针反向映射: 逻辑 (0,0) -> 屏幕; 逻辑 (512,288) -> 屏幕
    const events = []
    platform.onInput((type, e) => { events.push({ type, e }) })

    const t = platform.getViewTransform()
    // cover 缩放: 逻辑(0,0) 映射到画面左上角 (居中偏移由 transform 内部计算)
    const s00 = t.toScreen(0, 0)
    const sEnd = t.toScreen(512, 288)
    check('逻辑(0,0) 映射到画面左上角', approx(s00.x, t.offsetX, 0.5) && approx(s00.y, t.offsetY, 0.5), JSON.stringify(s00))
    check('逻辑宽高映射到画面宽高 (cover 铺满)',
      approx(sEnd.x - s00.x, 512 * t.scale, 0.5) && approx(sEnd.y - s00.y, 288 * t.scale, 0.5),
      JSON.stringify({ s00, sEnd, scale: t.scale }))

    // 触摸事件: 用逻辑坐标反推出的屏幕坐标去按, 应映射回同一逻辑坐标
    const logicalPoint = { x: 256, y: 170 } // 菜单"开始"按钮中心
    const screenPoint = t.toScreen(logicalPoint.x, logicalPoint.y)
    wx.__emit('onTouchStart', { touches: [touch(7, screenPoint.x, screenPoint.y)], changedTouches: [touch(7, screenPoint.x, screenPoint.y)] })
    const down = events.find(e => e.type === 'pointerdown')
    check('onTouchStart 注册成功', wx.__calls.includes('onTouchStart'))
    check('pointerdown 事件已派发', !!down)
    if (down) {
      check('触摸坐标反向映射回逻辑坐标',
        approx(down.e.x, logicalPoint.x, 0.5) && approx(down.e.y, logicalPoint.y, 0.5),
        `got(${down.e.x}, ${down.e.y}) expect(${logicalPoint.x}, ${logicalPoint.y})`)
      check('pointerId 使用 touch.identifier', down.e.id === 7, String(down.e.id))
      check('pointerType 为 touch', down.e.pointerType === 'touch', down.e.pointerType)
    }
    check('同时派发 touch 事件用于触摸模式检测', events.some(e => e.type === 'touch'))

    // 多指: 两根手指同时按下, id 必须不同
    wx.__emit('onTouchStart', { touches: [touch(7, screenPoint.x, screenPoint.y), touch(9, 10, 10)], changedTouches: [touch(9, 10, 10)] })
    const ids = events.filter(e => e.type === 'pointerdown').map(e => e.e.id)
    check('支持多指 (pointerId 互不相同)', new Set(ids).size === ids.length, JSON.stringify(ids))

    // 抬起
    wx.__emit('onTouchEnd', { touches: [], changedTouches: [touch(7, screenPoint.x, screenPoint.y)] })
    check('onTouchEnd 派发 pointerup', events.some(e => e.type === 'pointerup'))
    wx.__emit('onTouchCancel', { touches: [], changedTouches: [touch(9, 10, 10)] })
    check('onTouchCancel 派发 pointercancel', events.some(e => e.type === 'pointercancel'))

    // 释放
    const disposer = platform.offInput
    platform.offInput(() => {})
    check('offInput 存在且可调用', typeof disposer === 'function')
  }

  console.log('\n=== 2. 竖屏: 旋转后触摸方向与画面一致 ===')
  {
    const wx = createMockWx({ width: 375, height: 812, dpr: 2 })
    globalThis.wx = wx
    const platform = await import('../src/platform/wechat.js')
    platform.createCanvas(512, 288)

    const info = platform.getScreenInfo()
    check('getScreenInfo 返回竖屏', info.orientation === 'portrait', info.orientation)

    const t = platform.getViewTransform()
    check('视图变换标记为旋转', t.rotated === true)

    // 竖屏时: 逻辑 x 增大 -> 屏幕 y 增大 (顺时针旋转 90 度)
    const a = t.toScreen(0, 0)
    const b = t.toScreen(100, 0)
    check('逻辑 +x 映射到屏幕 +y (顺时针旋转)', b.y > a.y, JSON.stringify({ a, b }))
    // 逻辑 y 增大 -> 屏幕 x 减小
    const c = t.toScreen(0, 100)
    check('逻辑 +y 映射到屏幕 -x', c.x < a.x, JSON.stringify({ a, c }))

    // 往返一致性: 逻辑 -> 屏幕 -> 逻辑
    const p = { x: 123.4, y: 56.7 }
    const s = t.toScreen(p.x, p.y)
    const back = t.toLogical(s.x, s.y)
    check('竖屏往返映射一致 (逻辑->屏幕->逻辑)',
      approx(back.x, p.x, 0.01) && approx(back.y, p.y, 0.01),
      JSON.stringify(back))
  }

  console.log('\n=== 3. onShow / onHide ===')
  {
    const wx = createMockWx({})
    globalThis.wx = wx
    const platform = await import('../src/platform/wechat.js')
    platform.createCanvas(512, 288)

    let shown = 0, hidden = 0
    platform.onShow(() => { shown++ })
    platform.onHide(() => { hidden++ })
    check('注册了 wx.onShow', wx.__calls.includes('onShow'))
    check('注册了 wx.onHide', wx.__calls.includes('onHide'))

    wx.__emit('onShow', {})
    wx.__emit('onHide', {})
    check('onShow 回调被触发', shown === 1, String(shown))
    check('onHide 回调被触发', hidden === 1, String(hidden))
  }

  console.log('\n=== 4. 存储 / 查询 / resize ===')
  {
    const wx = createMockWx({ query: { level: '3', god: '1', touch: '1' } })
    globalThis.wx = wx
    const platform = await import('../src/platform/wechat.js')
    platform.createCanvas(512, 288)

    platform.setStorage('hi', { score: 100, name: '测试' })
    check('setStorage 调用了 wx.setStorageSync', wx.__calls.includes('setStorageSync'))
    const got = platform.getStorage('hi')
    check('getStorage 往返一致',
      got && got.score === 100 && got.name === '测试', JSON.stringify(got))
    check('getStorage 未命中返回 null', platform.getStorage('missing') === null)

    const q = platform.getQuery()
    check('getQuery 调用了 wx.getLaunchOptionsSync', wx.__calls.includes('getLaunchOptionsSync'))
    check('getQuery 解析出 level=3', q.get('level') === '3', String(q.get('level')))
    check('getQuery 解析出 god=1', q.get('god') === '1', String(q.get('god')))
    check('getQuery 解析出 touch=1', q.get('touch') === '1', String(q.get('touch')))
    check('getQuery 未命中返回 null', q.get('nope') === null)

    let resized = 0
    platform.onResize(() => { resized++ })
    check('注册了 wx.onWindowResize', wx.__calls.includes('onWindowResize'))
    wx.__emit('onWindowResize', { windowWidth: 800, windowHeight: 400 })
    check('onResize 回调被触发', resized === 1, String(resized))
  }

  console.log('\n=== 5. 音频 (阶段 3B): 资源播放 / 实例池 / 生命周期 ===')
  {
    const wx = createMockWx({})
    globalThis.wx = wx
    const platform = await import('../src/platform/wechat.js')

    // 资源清单
    const manifest = platform.getAudioResourceManifest()
    check(`资源清单含 ${manifest.sfx.length} 个音效`, manifest.sfx.length === 19, String(manifest.sfx.length))
    check('资源清单含 BGM', manifest.music === 'bgm_loop.wav', manifest.music)
    check('资源路径为 assets/audio/', manifest.basePath === 'assets/audio/', manifest.basePath)

    const backend = platform.createAudio()
    backend.init()
    check('createInnerAudioContext 被调用', wx.__calls.includes('createInnerAudioContext'))
    check('实例池大小 = 8', backend.poolSize === 8, String(backend.poolSize))
    check('设备支持音频', backend.supported === true)

    // 播放音效: 走实例池轮转, 不新增上下文
    const ctxCountBefore = wx.__audioContexts.length
    for (const n of ['shoot', 'machineGun', 'spread', 'laser', 'fireball']) {
      backend.playSfx(n)
    }
    check('播放音效未创建新上下文 (实例池复用)',
      wx.__audioContexts.length === ctxCountBefore,
      `${ctxCountBefore} -> ${wx.__audioContexts.length}`)
    check('音效触发了 play', wx.__calls.includes('audio.play'))
    const sfxSrcs = wx.__audioContexts.filter(c => c.src.startsWith('assets/audio/')).map(c => c.src)
    check('音效 src 指向预渲染资源', sfxSrcs.length > 0 && sfxSrcs.every(s => s.endsWith('.wav')),
      JSON.stringify(sfxSrcs.slice(0, 3)))

    // 高频调用不增长上下文
    const before = wx.__audioContexts.length
    for (let i = 0; i < 200; i++) backend.playSfx('shoot')
    check('连续 200 次播放后上下文数量不变',
      wx.__audioContexts.length === before, `${before} -> ${wx.__audioContexts.length}`)

    // BGM
    backend.playMusic()
    const musicCtx = wx.__audioContexts.find(c => c.loop === true)
    check('BGM 使用 loop=true 的独立上下文', !!musicCtx)
    check('BGM src 指向 bgm_loop.wav', musicCtx && musicCtx.src === 'assets/audio/bgm_loop.wav', musicCtx && musicCtx.src)
    check('BGM 处于播放态', backend.musicPlaying === true)

    backend.pauseMusic()
    check('pauseMusic 后 BGM 处于暂停态', musicCtx && musicCtx._paused === true && musicCtx._playing === false)
    check('pauseMusic 不清除"应播"状态', backend.musicPlaying === true)

    backend.resumeMusic()
    check('resumeMusic 后 BGM 恢复播放', musicCtx && musicCtx._playing === true)

    backend.stopMusic()
    check('stopMusic 后 BGM 停止', musicCtx && musicCtx._playing === false && musicCtx._paused === false)
    check('stopMusic 清除"应播"状态', backend.musicPlaying === false)

    // 接应载具循环声: 独立循环上下文 + 实时音量 (过关接送 大声接近→小声怠机→大声离开)
    backend.startVehicleLoop('vehicleHelicopter')
    const vehicleCtx = wx.__audioContexts.find(c => c.loop === true && c.src.startsWith('assets/audio/vehicle'))
    check('接应载具使用独立 loop 上下文并指向预渲染资源',
      !!vehicleCtx && vehicleCtx.src === 'assets/audio/vehicleHelicopter.wav',
      vehicleCtx && vehicleCtx.src)
    backend.setVehicleVolume(0.95)
    check('载具循环声可实时调节音量 (大声接近 0.95)', Math.abs(vehicleCtx.volume - 0.95) < 1e-6, String(vehicleCtx.volume))
    backend.setVehicleVolume(0.28)
    check('载具循环声可实时降到怠机小声 (0.28)', Math.abs(vehicleCtx.volume - 0.28) < 1e-6, String(vehicleCtx.volume))
    backend.setVehicleVolume(1.0)
    check('载具循环声可再次拉大到离开音量 (1.0)', Math.abs(vehicleCtx.volume - 1.0) < 1e-6, String(vehicleCtx.volume))
    backend.stopVehicleLoop()
    check('载具循环声可停止', vehicleCtx._playing === false)

    // 开关
    backend.setSoundEnabled(false)
    const playsBefore = wx.__calls.filter(c => c === 'audio.play').length
    backend.playSfx('shoot')
    check('音效关闭时不播放', wx.__calls.filter(c => c === 'audio.play').length === playsBefore)
    backend.setSoundEnabled(true)

    // 全部接口不抛错
    let threw = null
    try {
      platform.registerAudioBackend({
        shoot() {}, startMusic() {}, stopMusic() {}, pauseMusic() {}, resumeMusic() {},
        toggleSound() { return true }, toggleMusic() { return true }
      })
      platform.playSound('shoot')
      platform.startMusic()
      platform.stopMusic()
      platform.pauseMusic()
      platform.resumeMusic()
      platform.toggleSound()
      platform.toggleMusic()
    } catch (e) {
      threw = e
    }
    check('音频接口调用全程未抛错', threw === null, threw ? threw.message : '')
  }

  console.log('\n=== 5b. 音频降级: 无 createInnerAudioContext 时静默 ===')
  {
    const wx = createMockWx({})
    globalThis.wx = wx
    delete wx.createInnerAudioContext
    const platform = await import('../src/platform/wechat.js')
    let threw = null
    let backend = null
    try {
      backend = platform.createAudio()
      backend.init()
      backend.playSfx('shoot')
      backend.playMusic()
      backend.pauseMusic()
      backend.resumeMusic()
      backend.stopMusic()
    } catch (e) {
      threw = e
    }
    check('不支持音频时不抛错', threw === null, threw ? threw.message : '')
    check('不支持时 supported=false', backend && backend.supported === false)
    check('不支持时实例池为空', backend && backend.poolSize === 0, String(backend && backend.poolSize))
  }

  console.log('\n=== 5c. AudioSystem 资源模式 (ctx=null 时走资源播放) ===')
  {
    const wx = createMockWx({})
    globalThis.wx = wx
    const platformRegistry = (await import('../src/platform/index.js')).default
    const wechat = await import('../src/platform/wechat.js')
    platformRegistry.registerPlatform('wechat', wechat)
    platformRegistry.selectPlatform('wechat')

    const { AudioSystem } = await import('../src/game/engine/Audio.js')
    const audio = new AudioSystem()
    audio.init()
    check('小游戏端 ctx 为 null (无 Web Audio)', audio.ctx === null)
    check('小游戏端 master 为 null', audio.master === null)

    // 所有音效调用不抛错, 且确实触发了资源播放
    const names = ['shoot', 'machineGun', 'spread', 'laser', 'fireball', 'flash',
      'jump', 'splash', 'hit', 'explosion', 'powerUp', 'swapWeapon', 'playerDie', 'enemyDie',
      'throwGrenade']
    let threw = null
    try {
      for (const n of names) audio[n]()
    } catch (e) {
      threw = e
    }
    check(`${names.length} 个音效调用均不抛错`, threw === null, threw ? threw.message : '')
    const played = wx.__audioContexts.filter(c => c.srcHistory.some(s => s.startsWith('assets/audio/')))
    check('音效确实走了资源播放', played.length > 0, String(played.length))
    const usedFiles = new Set()
    for (const c of wx.__audioContexts) {
      for (const s of c.srcHistory) if (s.startsWith('assets/audio/')) usedFiles.add(s)
    }
    check('覆盖全部音效资源', names.every(n => usedFiles.has(`assets/audio/${n}.wav`)),
      JSON.stringify([...usedFiles].filter(s => !names.some(n => s === `assets/audio/${n}.wav`))))

    // BGM: 走资源, 不使用 setTimeout 音序链
    const timersBefore = wx.__calls.filter(c => c === 'audio.play').length
    audio.startMusic()
    const musicCtx = wx.__audioContexts.find(c => c.loop === true)
    check('BGM 走循环资源上下文', !!musicCtx && musicCtx.src === 'assets/audio/bgm_loop.wav')
    check('BGM 不创建额外定时器音序', audio.musicTimer === null, String(audio.musicTimer))

    // 生命周期: 暂停 -> 恢复
    audio.pauseMusic()
    check('pauseMusic 后 BGM 暂停', musicCtx._paused === true)
    audio.resumeMusic()
    check('resumeMusic 后 BGM 恢复', musicCtx._playing === true)

    // 开关
    check('toggleSound 切换音效开关', audio.toggleSound() === false)
    check('toggleMusic 切换音乐开关', audio.toggleMusic() === false)
    check('音效关闭时 toggleSound 返回 true', audio.toggleSound() === true)
    check('音乐关闭时 toggleMusic 返回 true', audio.toggleMusic() === true)

    // 无音频设备时也不抛错
    const wx2 = createMockWx({})
    globalThis.wx = wx2
    delete wx2.createInnerAudioContext
    let threw2 = null
    try {
      const a2 = new AudioSystem()
      a2.init()
      for (const n of names) a2[n]()
      a2.startMusic()
      a2.stopMusic()
      a2.toggleSound()
      a2.toggleMusic()
    } catch (e) {
      threw2 = e
    }
    check('无音频设备时全部调用不抛错', threw2 === null, threw2 ? threw2.message : '')
  }

  console.log('\n=== 6. 帧循环 / 计时器 ===')
  {
    const wx = createMockWx({})
    globalThis.wx = wx
    const platform = await import('../src/platform/wechat.js')
    platform.createCanvas(512, 288)

    let ticked = 0
    const id = platform.raf(() => { ticked++ })
    check('raf 返回句柄', id != null)
    platform.cancelRaf(id)
    check('cancelRaf 调用未抛错', true)
    check('now 返回数值', typeof platform.now() === 'number')
  }

  console.log('\n=== 7. loadImage ===')
  {
    const wx = createMockWx({})
    globalThis.wx = wx
    const platform = await import('../src/platform/wechat.js')
    platform.createCanvas(512, 288)
    const img = platform.loadImage('x.png')
    check('loadImage 调用了 wx.createImage', wx.__calls.includes('createImage'))
    check('loadImage 返回可设置 src 的对象', !!img && 'src' in img)
  }

  console.log('\n=== 8. 端到端: 用 platform/wechat.js 跑真实 Game (无 DOM) ===')
  {
    const wx = createMockWx({ width: 812, height: 375, dpr: 2, query: { level: '1', god: '1' } })
    globalThis.wx = wx

    const platformRegistry = (await import('../src/platform/index.js')).default
    const wechat = await import('../src/platform/wechat.js')
    platformRegistry.registerPlatform('wechat', wechat)
    platformRegistry.selectPlatform('wechat')

    const { bootstrap } = await import('../src/game/bootstrap.js')
    const app = bootstrap({ canvas: null, debugGlobal: globalThis, enableDebug: true })
    check('bootstrap 创建了 Game 实例', !!app.game)
    check('?level=1 生效 (进入 playing)', app.game.state === 'playing', app.game.state)
    check('?god=1 生效 (无敌模式)', app.game.godMode === true)
    check('调试句柄已挂载', globalThis.__contra === app.game)

    // 手动驱动若干帧 (raf 在 Node 下走 setTimeout, 这里直接调用 update/render)
    for (let i = 0; i < 60; i++) {
      app.game.update()
      app.game.render()
    }
    check('60 帧后游戏仍在运行', app.game.running === true)
    check('玩家状态正常 (未崩溃)', !!app.game.player && app.game.player.alive === true)

    // 生命周期: hide -> pause, show -> resume
    app.game.pause()
    check('pause 后停止 raf', app.game.running === false && app.game.rafId === null)
    app.game.resume()
    check('resume 后恢复 raf', app.game.running === true && app.game.rafId != null)

    app.dispose()
    check('dispose 后游戏停止', app.game.running === false)
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[mock-wechat] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[mock-wechat] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
