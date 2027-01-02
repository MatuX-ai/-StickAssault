#!/usr/bin/env node
// 抖音小游戏平台适配器 mock 冒烟测试 (阶段 3B)
//
// ⚠️ 本测试只验证"接口形状与降级行为", 不代表真机可用。
//    tt.* 的实际 API 名称需按抖音文档确认后, 再补真机用例。
//
// 覆盖:
//   1. 音频资源播放 (tt.createInnerAudioContext) / 实例池复用 / BGM 循环
//   2. 无音频设备时的静默降级
//   3. 生命周期 (tt.onShow / tt.onHide) 注册与触发
//   4. AudioSystem 资源模式: 全部音效 + BGM 全部不抛错
//   5. 接口形状与 wechat.js 对齐
//
// 用法: node scripts/mock-douyin.mjs

import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

// ---------------------------------------------------------------- mock tt
function createMockTt(options = {}) {
  const calls = []
  const listeners = new Map()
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

  const tt = {
    __calls: calls,
    __listeners: listeners,
    __audioContexts: audioContexts,
    __emit: emit,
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
    getLaunchOptionsSync() {
      calls.push('getLaunchOptionsSync')
      return { query: options.query || {} }
    },
    createInnerAudioContext() {
      calls.push('createInnerAudioContext')
      const ctx = {
        _src: '', loop: false, volume: 1,
        _playing: false, _paused: false,
        srcHistory: [],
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
  return tt
}

// ---------------------------------------------------------------- 主流程
async function main() {
  console.log('=== 1. 音频资源播放 / 实例池 / BGM 循环 ===')
  {
    const tt = createMockTt({})
    globalThis.tt = tt
    const platform = await import('../src/platform/douyin.js')

    const manifest = platform.getAudioResourceManifest()
    check(`资源清单含 ${manifest.sfx.length} 个音效`, manifest.sfx.length === 19, String(manifest.sfx.length))
    check('资源清单含 BGM', manifest.music === 'bgm_loop.wav', manifest.music)

    const backend = platform.createAudio()
    backend.init()
    check('调用了 tt.createInnerAudioContext', tt.__calls.includes('createInnerAudioContext'))
    check('实例池大小 = 8', backend.poolSize === 8, String(backend.poolSize))

    const before = tt.__audioContexts.length
    for (let i = 0; i < 100; i++) backend.playSfx('shoot')
    check('连续 100 次播放后上下文数量不变', tt.__audioContexts.length === before,
      `${before} -> ${tt.__audioContexts.length}`)

    backend.playMusic()
    const musicCtx = tt.__audioContexts.find(c => c.loop === true)
    check('BGM 使用 loop=true 独立上下文', !!musicCtx)
    check('BGM src = assets/audio/bgm_loop.wav', musicCtx && musicCtx.src === 'assets/audio/bgm_loop.wav',
      musicCtx && musicCtx.src)
    backend.pauseMusic()
    check('pauseMusic 暂停 BGM', musicCtx && musicCtx._paused === true)
    backend.resumeMusic()
    check('resumeMusic 恢复 BGM', musicCtx && musicCtx._playing === true)
    backend.stopMusic()
    check('stopMusic 停止 BGM', musicCtx && musicCtx._playing === false)
  }

  console.log('\n=== 2. 无音频设备时静默降级 ===')
  {
    const tt = createMockTt({})
    globalThis.tt = tt
    delete tt.createInnerAudioContext
    const platform = await import('../src/platform/douyin.js')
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
    check('supported=false', backend && backend.supported === false)
    check('实例池为空', backend && backend.poolSize === 0)
  }

  console.log('\n=== 3. 生命周期 onShow / onHide ===')
  {
    const tt = createMockTt({})
    globalThis.tt = tt
    const platform = await import('../src/platform/douyin.js')
    let shown = 0, hidden = 0
    platform.onShow(() => { shown++ })
    platform.onHide(() => { hidden++ })
    check('注册了 tt.onShow', tt.__calls.includes('onShow'))
    check('注册了 tt.onHide', tt.__calls.includes('onHide'))
    tt.__emit('onShow', {})
    tt.__emit('onHide', {})
    check('onShow 回调被触发', shown === 1, String(shown))
    check('onHide 回调被触发', hidden === 1, String(hidden))
  }

  console.log('\n=== 4. AudioSystem 资源模式 ===')
  {
    const tt = createMockTt({})
    globalThis.tt = tt
    const platformRegistry = (await import('../src/platform/index.js')).default
    const douyin = await import('../src/platform/douyin.js')
    platformRegistry.registerPlatform('douyin', douyin)
    platformRegistry.selectPlatform('douyin')

    const { AudioSystem } = await import('../src/game/engine/Audio.js')
    const audio = new AudioSystem()
    audio.init()
    check('ctx 为 null', audio.ctx === null)

    const names = ['shoot', 'machineGun', 'spread', 'laser', 'fireball', 'flash',
      'jump', 'splash', 'hit', 'explosion', 'powerUp', 'swapWeapon', 'playerDie', 'enemyDie',
      'throwGrenade']
    let threw = null
    try {
      for (const n of names) audio[n]()
      audio.startMusic()
      audio.pauseMusic()
      audio.resumeMusic()
      audio.stopMusic()
      audio.toggleSound()
      audio.toggleMusic()
    } catch (e) {
      threw = e
    }
    check('全部音频调用不抛错', threw === null, threw ? threw.message : '')

    const used = new Set()
    for (const c of tt.__audioContexts) for (const s of c.srcHistory) used.add(s)
    check('覆盖全部音效资源', names.every(n => used.has(`assets/audio/${n}.wav`)),
      JSON.stringify([...used].filter(s => !names.some(n => s === `assets/audio/${n}.wav`))))
    check('BGM 资源被使用', used.has('assets/audio/bgm_loop.wav'))
  }

  console.log('\n=== 5. 接口形状与 wechat.js 对齐 ===')
  {
    const wechat = await import('../src/platform/wechat.js')
    const douyin = await import('../src/platform/douyin.js')
    const required = [
      'createCanvas', 'raf', 'cancelRaf', 'now', 'onInput', 'offInput',
      'onShow', 'onHide', 'getScreenInfo', 'onResize', 'getStorage', 'setStorage',
      'createAudio', 'registerAudioBackend', 'playSound', 'startMusic', 'stopMusic',
      'pauseMusic', 'resumeMusic', 'toggleSound', 'toggleMusic', 'loadImage', 'getQuery'
    ]
    for (const fn of required) {
      check(`douyin 导出 ${fn}`, typeof douyin[fn] === 'function')
      check(`wechat 导出 ${fn}`, typeof wechat[fn] === 'function')
    }
  }

  console.log('\n=== 6. 资源清单与预渲染产物一致 ===')
  {
    const fs = await import('node:fs')
    const { SFX_NAMES } = await import('../src/game/engine/AudioDefs.js')
    const dir = path.resolve(ROOT, 'minigame/assets/audio')
    check('资源目录存在', fs.existsSync(dir))
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.wav')) : []
    check(`磁盘上有 ${SFX_NAMES.length} 个音效 + 1 个 BGM`, files.length === SFX_NAMES.length + 1,
      String(files.length))
    const wechat = await import('../src/platform/wechat.js')
    const m = wechat.getAudioResourceManifest()
    // 按**集合**比对 (不依赖顺序): 平台层的资源清单是手写的,
    // AudioDefs.SFX_NAMES 是对象键顺序, 两者顺序可能不同但内容必须一致。
    const want = SFX_NAMES.map(n => `${n}.wav`).sort()
    const got = m.sfx.slice().sort()
    check('wechat 清单与 AudioDefs 一致',
      got.length === want.length && got.every((f, i) => f === want[i]),
      JSON.stringify(m.sfx))
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[mock-douyin] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[mock-douyin] 全部通过 (⚠️ 未真机验证)')
}

main().catch((e) => { console.error(e); process.exit(1) })
