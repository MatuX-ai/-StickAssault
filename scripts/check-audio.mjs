#!/usr/bin/env node
// 音效差异化验证 (阶段 3A 后续)
//
// 目的: 验证"不同子弹有不同音效"确实成立, 且 BGM 与音效使用独立总线。
// 做法: 用 mock Web Audio 记录每次音效实际合成的波形参数
//       (振荡器类型 / 频率 / 音量 / 时长 / 输出总线), 再做两两比对。
//
// 检查项:
//   A. 六个武器音效 (shoot/machineGun/spread/laser/fireball/flash) 的合成签名两两不同
//   B. 每个武器音效的波形特征符合设计意图 (音色/音高走向)
//   C. 音效走 sfxBus, BGM 走 musicBus (两条总线互不干扰)
//   D. 各音效音量处于可听范围, 且音效总线音量高于音乐总线
//
// 用法: node scripts/check-audio.mjs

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

// ---------------------------------------------------------------- mock Web Audio
function createMockCtx() {
  const log = []
  const nodes = { gain: [], filter: [], buffer: [], shaper: null, shapers: [] }
  let currentTime = 0

  const mkParam = (initial) => {
    const events = []
    return {
      value: initial,
      events,
      setValueAtTime(v, t) { events.push({ type: 'set', v, t }); return this },
      exponentialRampToValueAtTime(v, t) { events.push({ type: 'exp', v, t }); return this },
      linearRampToValueAtTime(v, t) { events.push({ type: 'lin', v, t }); return this }
    }
  }

  const ctx = {
    get currentTime() { return currentTime },
    get sampleRate() { return 48000 },
    get state() { return 'running' },
    get destination() { return { id: 'destination' } },
    resume() { return Promise.resolve() },
    createOscillator() {
      const rec = { kind: 'osc', type: null, freqParam: null, start: null, stop: null, out: null, gainRec: null }
      const freq = mkParam(440)
      rec.freqParam = freq
      const osc = {
        get type() { return rec.type },
        set type(v) { rec.type = v },
        frequency: freq,
        connect(dst) {
          rec.out = dst
          // 记录该振荡器直连的增益节点 (用于统计峰值音量)
          if (dst && dst.__gainRec) rec.gainRec = dst.__gainRec
          return dst
        },
        start(t) { rec.start = t; log.push(rec) },
        stop(t) { rec.stop = t }
      }
      return osc
    },
    createGain() {
      const rec = { kind: 'gain', value: 1, events: [], out: null }
      const g = {
        __gainRec: rec,
        gain: {
          get value() { return rec.value },
          set value(v) { rec.value = v },
          setValueAtTime(v, t) { rec.events.push({ v, t }); return this },
          linearRampToValueAtTime(v, t) { rec.events.push({ v, t }); return this },
          exponentialRampToValueAtTime(v, t) { rec.events.push({ v, t }); return this }
        },
        connect(dst) { rec.out = dst; return dst }
      }
      nodes.gain.push(rec)
      return g
    },
    createBuffer(ch, len, rate) {
      const rec = { kind: 'buffer', len, rate, out: null }
      const b = {
        getChannelData: () => new Float32Array(len),
        connect(dst) { rec.out = dst; return dst }
      }
      nodes.buffer.push(rec)
      return b
    },
    createBufferSource() {
      const rec = { kind: 'src', out: null, start: null, stop: null }
      const s = {
        buffer: null,
        connect(dst) { rec.out = dst; return dst },
        start(t) { rec.start = t; log.push(rec) },
        stop(t) { rec.stop = t }
      }
      return s
    },
    createWaveShaper() {
      const rec = { kind: 'shaper', curve: null, out: null }
      const w = {
        __shaperRec: rec,
        get curve() { return rec.curve },
        set curve(v) { rec.curve = v },
        oversample: 'none',
        connect(dst) { rec.out = dst; return dst }
      }
      nodes.shaper = rec
      nodes.shapers.push(rec)
      return w
    },
    createBiquadFilter() {
      const rec = { kind: 'filter', type: null, freq: null, out: null }
      const f = {
        get type() { return rec.type },
        set type(v) { rec.type = v },
        frequency: {
          get value() { return rec.freq },
          set value(v) { rec.freq = v },
          setValueAtTime() {}, linearRampToValueAtTime() {}
        },
        Q: { value: 1 },
        connect(dst) { rec.out = dst; return dst }
      }
      nodes.filter.push(rec)
      return f
    }
  }
  return { ctx, log, nodes }
}

async function main() {
  // mock 浏览器全局 (platform/web.js 依赖 window)
  const { ctx, log, nodes } = createMockCtx()
  globalThis.window = {
    innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1,
    location: { search: '' },
    addEventListener() {}, removeEventListener() {},
    AudioContext: function () { return ctx },
    webkitAudioContext: function () { return ctx }
  }
  globalThis.document = {
    hidden: false, addEventListener() {}, removeEventListener() {},
    createElement: () => ({ getContext: () => null, style: {} })
  }
  globalThis.localStorage = {
    _m: new Map(),
    getItem(k) { return this._m.has(k) ? this._m.get(k) : null },
    setItem(k, v) { this._m.set(k, v) }
  }

  const platform = (await import('../src/platform/index.js')).default
  const webAdapter = await import('../src/platform/web.js')
  platform.registerPlatform('web', webAdapter)
  platform.selectPlatform('web')

  const { AudioSystem } = await import('../src/game/engine/Audio.js')
  const audio = new AudioSystem()
  audio.init()

  console.log('=== A. 总线结构 ===')
  check('已创建音效总线 sfxBus', !!audio.sfxBus)
  check('已创建音乐总线 musicBus', !!audio.musicBus)
  check('sfxBus 与 musicBus 是不同节点', audio.sfxBus !== audio.musicBus)
  check('音效总线音量 = 1.0', audio.sfxBus && audio.sfxBus.gain.value === 1.0,
    String(audio.sfxBus && audio.sfxBus.gain.value))
  // BGM 与音效同总线音量 (原 musicBus=0.55 使 BGM 总输出比枪声还轻 2 倍, 听不见),
  // 改由各声部 vol 自行平衡, 这里断言"BGM 峰值不盖过枪声"。
  check('音乐总线音量 = 1.0 (BGM 提升到可听)',
    audio.musicBus.gain.value === 1.0,
    String(audio.musicBus && audio.musicBus.gain.value))
  {
    const { MUSIC_DEF, MIX } = await import('../src/game/engine/AudioDefs.js')
    const musicGain = MIX.master * MIX.musicBus
    const musicPeak = Math.max(
      MUSIC_DEF.melodyVol, MUSIC_DEF.bassVol,
      MUSIC_DEF.kickVol, MUSIC_DEF.snareVol, MUSIC_DEF.hatVol
    ) * musicGain
    const sfxPeak = 0.26 * MIX.master * MIX.sfxBus // shoot 的峰值
    check(`BGM 峰值 ${musicPeak.toFixed(3)} 与枪声 ${sfxPeak.toFixed(3)} 同量级 (0.5x~2x)`,
      musicPeak > sfxPeak * 0.5 && musicPeak < sfxPeak * 2,
      `${musicPeak.toFixed(4)} vs ${sfxPeak.toFixed(4)}`)
  }

  console.log('\n=== B. 各武器音效的合成签名 ===')
  const WEAPON_SFX = ['shoot', 'machineGun', 'spread', 'laser', 'fireball', 'flash']
  const signatures = {}
  for (const name of WEAPON_SFX) {
    log.length = 0
    nodes.gain.length = 0
    audio[name]()
    // 签名: 每个振荡器的 (类型, 起始频率, 时长) + 是否有噪声
    const oscs = log.filter(r => r.kind === 'osc').map(r => {
      const f0 = r.freqParam.events.find(e => e.type === 'set')
      const fEnd = r.freqParam.events.find(e => e.type === 'exp')
      const peak = r.gainRec ? Math.max(...r.gainRec.events.map(e => e.v)) : 0
      const dur = fEnd && f0 ? +(fEnd.t - f0.t).toFixed(3) : 0
      return { type: r.type, f0: f0 ? Math.round(f0.v) : null, fEnd: fEnd ? Math.round(fEnd.v) : null, dur, peak: +peak.toFixed(3) }
    })
    const hasNoise = nodes.buffer.length > 0
    signatures[name] = { oscs, hasNoise }
    console.log(`  ${name.padEnd(11)}: ${JSON.stringify(oscs)}${hasNoise ? ' +噪声' : ''}`)
  }

  console.log('\n=== C. 两两签名互不相同 ===')
  const names = Object.keys(signatures)
  let dupPairs = []
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = JSON.stringify(signatures[names[i]])
      const b = JSON.stringify(signatures[names[j]])
      if (a === b) dupPairs.push(`${names[i]} == ${names[j]}`)
    }
  }
  check('六个武器音效签名两两不同', dupPairs.length === 0, dupPairs.join('; '))

  console.log('\n=== D. 音色特征符合设计意图 ===')
  const hasType = (name, type) => signatures[name].oscs.some(o => o.type === type)
  const maxFreq = (name) => Math.max(...signatures[name].oscs.map(o => o.f0 || 0))
  const minFreq = (name) => Math.min(...signatures[name].oscs.map(o => o.f0 || 99999))

  check('普通弹 shoot: 方波', hasType('shoot', 'square'))
  check('机关枪 machineGun: 方波', hasType('machineGun', 'square'))
  check('散弹 spread: 方波', hasType('spread', 'square'))
  check('激光 laser: 锯齿波', hasType('laser', 'sawtooth'))
  check('喷火 fireball: 三角波', hasType('fireball', 'triangle'))
  check('闪光弹 flash: 正弦波', hasType('flash', 'sine'))

  check('激光起始频率 > 散弹 (更尖锐)', maxFreq('laser') > maxFreq('spread'),
    `laser=${maxFreq('laser')} spread=${maxFreq('spread')}`)
  check('喷火起始频率最低 (低沉轰鸣)', minFreq('fireball') < minFreq('shoot'),
    `fireball=${minFreq('fireball')} shoot=${minFreq('shoot')}`)
  check('闪光弹含高频正弦 (>2000Hz)', signatures.flash.oscs.some(o => o.type === 'sine' && o.f0 >= 2000),
    JSON.stringify(signatures.flash.oscs))
  check('喷火含噪声气流声', signatures.fireball.hasNoise === true)
  check('激光为下行扫频 (fEnd < f0)', signatures.laser.oscs.some(o => o.fEnd !== null && o.fEnd < o.f0),
    JSON.stringify(signatures.laser.oscs))
  check('散弹为上行扫频 (fEnd > f0)', signatures.spread.oscs.some(o => o.fEnd !== null && o.fEnd > o.f0),
    JSON.stringify(signatures.spread.oscs))

  console.log('\n=== E. 音量可听范围 ===')
  for (const name of WEAPON_SFX) {
    const peak = Math.max(...signatures[name].oscs.map(o => o.peak))
    check(`${name} 峰值音量 >= 0.15`, peak >= 0.15, String(peak))
  }

  console.log('\n=== E2. 爆炸音效加强 ===')
  {
    const { SFX_DEFS, SFX_BOOST, SFX_BOOST_BY_NAME } = await import('../src/game/engine/AudioDefs.js')
    const boost = SFX_BOOST_BY_NAME.explosion || 1
    check('爆炸有独立增益提升 (>= 1.5x)', boost >= 1.5, String(boost))
    const plan = SFX_DEFS.explosion
    const peakStep = plan.reduce((m, s) => Math.max(m, (s.vol || 0) * boost), 0)
    const shootPeak = SFX_DEFS.shoot.reduce((m, s) => Math.max(m, (s.vol || 0) * (SFX_BOOST_BY_NAME.shoot || 1)), 0)
    check('爆炸有效电平显著高于枪声 (>= 3x)', peakStep >= shootPeak * 3,
      `${(peakStep * SFX_BOOST).toFixed(2)} vs ${(shootPeak * SFX_BOOST).toFixed(2)}`)
    check('爆炸含低频冲击波 (正弦下潜 <= 50Hz)',
      plan.some(s => s.op === 'sweep' && s.type === 'sine' && s.to <= 50), JSON.stringify(plan.map(s => s.to || s.type)))
    check('爆炸总时长 >= 0.9s (有轰鸣余震)', plan.some(s => ((s.when || 0) + s.dur) >= 0.9))
  }

  console.log('\n=== F. 音效与 BGM 走不同总线 ===')
  {
    // 播放音效: 增益节点最终应连到 sfxBus
    log.length = 0; nodes.gain.length = 0
    audio.shoot()
    const sfxGains = nodes.gain.filter(g => g.out === audio.sfxBus)
    check('音效的增益节点连到 sfxBus', sfxGains.length > 0, `${sfxGains.length} 个`)

    // 播放 BGM: 增益节点应连到 musicBus
    log.length = 0; nodes.gain.length = 0
    audio.startMusic()
    const musicGains = nodes.gain.filter(g => g.out === audio.musicBus)
    check('BGM 的增益节点连到 musicBus', musicGains.length > 0, `${musicGains.length} 个`)
    check('BGM 含三角波低音 (脉冲旋律 + 三角低音 + 噪声鼓)', log.some(r => r.kind === 'osc' && r.type === 'triangle'))
    audio.stopMusic()
  }

  console.log('\n=== G. 主角台词 (共振峰合成) ===')
  {
    const { VOICE_DEFS } = await import('../src/game/engine/AudioDefs.js')
    const names = Object.keys(VOICE_DEFS)
    check(`台词定义齐全 (${names.length} 句)`,
      names.length === 4 && names.every(n => Array.isArray(VOICE_DEFS[n]) && VOICE_DEFS[n].length > 0))
    for (const n of names) {
      const plan = VOICE_DEFS[n]
      const dur = plan.reduce((a, s) => a + s.dur, 0)
      check(`${n} 音节结构合法 (${plan.length} 音节 / ${dur.toFixed(2)}s)`,
        dur > 0.1 && dur < 1.2 && plan.every(s =>
          s.dur > 0 && s.f0.length >= 2 && Array.isArray(s.formants) && s.formants.length === 3 &&
          s.formants.every(t => t.length >= 2 && t.every(p => p.length === 2))))
      log.length = 0; nodes.gain.length = 0; nodes.filter.length = 0
      audio.voice(n)
      const saws = log.filter(r => r.kind === 'osc' && r.type === 'sawtooth')
      const bps = nodes.filter.filter(f => f.type === 'bandpass')
      const expectedBp = plan.reduce((a, s) => a + 3 + (s.burst ? 1 : 0), 0)
      check(`${n} 使用锯齿声源 + 三条共振峰/音节`,
        saws.length === plan.length && bps.length === expectedBp,
        `saws=${saws.length} bps=${bps.length}`)
      check(`${n} 走 sfxBus`, nodes.gain.some(g => g.out === audio.sfxBus))
    }
    log.length = 0
    audio.voice('unknown')
    check('未知台词名安全忽略', log.length === 0)
  }

  console.log('\n=== G. 战斗 BGM 结构设计 ===')
  {
    const { MUSIC_DEF } = await import('../src/game/engine/AudioDefs.js')
    const M = MUSIC_DEF
    check(`节奏提速 stepDur=${M.stepDur}s ≤ 0.11 (原 0.13)`, M.stepDur <= 0.11)
    check('主旋律为锯齿波 + 低八度方波叠层', M.melodyType === 'sawtooth' && M.harmonyType === 'square')
    check('贝斯落在 140-200Hz 厚实甜区 (方波)',
      M.bassType === 'square' && M.bass.every(f => f >= 140 && f <= 200))
    check('次低频三角波底噪托底 (60-100Hz) 且持续近似不断气',
      M.droneType === 'triangle' && M.droneNotes.every(f => f >= 60 && f <= 100) &&
      M.droneDurFactor >= 7.5 && M.bassDurFactor >= 1.9)
    check('E 弗里几亚半音冲突 (同时含 E4=330 与 F4=349)',
      M.melody.includes(330) && M.melody.includes(349))
    check('八分低音每 2 步一次且与底鼓错拍', M.bassEvery === 2 && M.bassOffset === 1)
    check('三层战鼓: 底鼓 / 军鼓 / 踩镲齐备',
      M.kickEvery === 4 && M.snareEvery === 4 && M.snareOffset === 2 &&
      M.hatEvery === 2 && M.hatOffset === 1)
    check('持续低频底噪支撑紧张感', M.droneEvery === 8 && M.droneNotes.length === 4)
    // 实测一步实际合成的声部数 (旋律 + 叠层 + 低音/底鼓/军鼓/踩镲/底噪)
    log.length = 0; nodes.gain.length = 0; nodes.filter.length = 0
    audio.startMusic()
    // 跑 3 步 (0.105s x 3 ≈ 0.32s), 覆盖第 1 步踩镲与第 2 步军鼓
    await new Promise(resolve => setTimeout(resolve, 360))
    const musicOscs = log.filter(r => r.kind === 'osc' && r.gainRec && r.gainRec.out === audio.musicBus)
    // noise 链: bufferSource -> filter -> gain -> musicBus
    const musicNoise = nodes.filter.filter(f => f.out && f.out.__gainRec && f.out.__gainRec.out === audio.musicBus)
    check('BGM 含锯齿主音 + 方波叠层 + 三角低音',
      musicOscs.some(r => r.type === 'sawtooth') &&
      musicOscs.some(r => r.type === 'square') &&
      musicOscs.some(r => r.type === 'triangle'))
    check('BGM 底鼓为低频扫频 (150 -> 58 Hz)',
      musicOscs.some(r => r.type === 'triangle' && r.freqParam.events.some(e => e.type === 'exp' && e.v <= 60)))
    check('BGM 军鼓/踩镲滤波器走 musicBus (1800 / 6500 Hz)',
      musicNoise.some(f => Math.round(f.freq) === 1800) &&
      musicNoise.some(f => Math.round(f.freq) === 6500))
    audio.stopMusic()
  }

  console.log('\n=== H. 过关庆祝音效与接应载具循环声 ===')
  {
    const { SFX_DEFS, VEHICLE_SFX_NAMES, SFX_NAMES } = await import('../src/game/engine/AudioDefs.js')
    const lc = SFX_DEFS.levelClear
    check('存在过关庆祝音效 levelClear', Array.isArray(lc) && lc.length >= 4)
    check('庆祝音效含号角旋律 (notes)', lc.some(s => s.op === 'notes' && s.notes.length >= 4))
    check('庆祝音效含欢呼噪声 (bandpass)', lc.some(s => s.op === 'noise' && s.filterType === 'bandpass'))
    for (const [type, name] of Object.entries(VEHICLE_SFX_NAMES)) {
      check(`载具循环声 ${type} → ${name} 已定义`, Array.isArray(SFX_DEFS[name]) && SFX_DEFS[name].length > 0)
    }
    check('SFX_NAMES 含新增 4 个资源',
      ['levelClear', 'vehicleHelicopter', 'vehicleSubmarine', 'vehicleWalker'].every(n => SFX_NAMES.includes(n)))

    // 方法齐全
    check('AudioSystem 提供 levelClear / startVehicle / setVehicleLevel / stopVehicle',
      ['levelClear', 'startVehicle', 'setVehicleLevel', 'stopVehicle'].every(m => typeof audio[m] === 'function'))

    // Web 端: 载具循环声图 + 增益斜坡 (大声 → 小声 → 大声)
    nodes.gain.length = 0
    log.length = 0
    nodes.filter.length = 0
    audio.startVehicle('helicopter')
    check('startVehicle 建立循环声图 (基频+啸叫+斩波噪声)', !!audio.vehicle && audio.vehicle.key === 'helicopter')
    audio.setVehicleLevel(0.95)
    check('大声档写入高增益斜坡 (≈0.86)',
      nodes.gain.some(g => g.events && g.events.some(e => e.v > 0.8)))
    audio.setVehicleLevel(0.28)
    check('怠机档记录低音量 (0.28)', audio.vehicle && Math.abs(audio.vehicle.level - 0.28) < 1e-6,
      String(audio.vehicle && audio.vehicle.level))
    audio.setVehicleLevel(0.98)
    check('离开档可再次拉高音量 (0.98)', audio.vehicle && Math.abs(audio.vehicle.level - 0.98) < 1e-6)
    const oscCount = log.filter(r => r.kind === 'osc').length
    check('循环声图含振荡声源与噪声源', oscCount >= 3 && nodes.buffer.length >= 1,
      `osc=${oscCount} buf=${nodes.buffer.length}`)
    // 声浪强度: 多层谐波 (手机小喇叭可听的中频) + 双层噪声 + 直连 master 保留动态
    const vehOscs = log.filter(r => r.kind === 'osc')
    const vehFreqs = vehOscs.map(r => Math.round(r.freqParam.value || 0))
    check('载具声浪为多层谐波合成 (≥5 振荡器, 含 ≥2 层 90Hz 以上中频)',
      vehOscs.length >= 5 && vehFreqs.filter(f => f >= 90).length >= 2, vehFreqs.join(','))
    check('载具声浪含双层滤波噪声 (低频轰鸣 + 气流/水声)', nodes.filter.length >= 2,
      `filters=${nodes.filter.length}`)
    // 音色约束: 频谱重心必须在手机可还原区间, 节律必须是机械拍击而非平滑正弦
    {
      const { VEHICLE_ENGINES, chopGain, buildChopCurve } = await import('../src/game/engine/VehicleEngine.js')
      const keys = Object.keys(VEHICLE_ENGINES)
      check('三种载具音色定义齐全 (直升机/潜艇/步行战车)', keys.length === 3, keys.join(','))
      let okMobile = true
      let okChop = true
      const detail = []
      for (const k of keys) {
        const spec = VEHICLE_ENGINES[k]
        // 主体频谱重心: 引擎体与啸叫的中位频率 >= 150Hz (低频只作少量重量感)
        const freqs = [...spec.body, ...spec.whine].map(l => l.freq).sort((a, b) => a - b)
        const median = freqs[Math.floor(freqs.length / 2)]
        if (median < 150) { okMobile = false; detail.push(`${k} median=${median}`) }
        // 节律深度必须够大 (>=0.5) 才有打击感, 且速率在 5~15Hz
        // (真实叶片/活塞通过率; >18Hz 变颤音, <4Hz 变脉冲)
        if (spec.chop.depth < 0.5 || spec.chop.rate < 5 || spec.chop.rate > 15) {
          okChop = false; detail.push(`${k} chop=${spec.chop.rate}Hz/${spec.chop.depth}`)
        }
        // 拍击包络: 峰值 1.0, 谷值 = 1-depth, 且必须单调衰减
        const g0 = chopGain(0, spec.chop.depth)
        const g1 = chopGain(0.999, spec.chop.depth)
        if (Math.abs(g0 - 1) > 1e-6 || g1 >= g0) { okChop = false; detail.push(`${k} env=${g0}/${g1}`) }
        // Web 端 WaveShaper 曲线方向必须与离线端 chopGain 一致
        const curve = buildChopCurve(spec.chop.depth)
        const at = (x) => curve[Math.round((x + 1) / 2 * (curve.length - 1))]
        if (Math.abs(at(1) - 1) > 1e-4 || Math.abs(at(-1) - g1) > 1e-4) {
          okChop = false; detail.push(`${k} curve=${at(1)}/${at(-1)}`)
        }
      }
      check('载具音色频谱重心在手机可还原区间 (主体中位频率 ≥ 150Hz)', okMobile, detail.join(' '))
      check('载具节律为机械拍击 (深度 ≥0.5, 速率 5~15Hz, 包络与 Web 曲线同向)', okChop, detail.join(' '))
      // 三种载具节律速率必须互相区分 (听感上不能是一个声音)
      const rates = keys.map(k => VEHICLE_ENGINES[k].chop.rate)
      check('三种载具节律速率互相区分', new Set(rates).size === 3, rates.join(','))
    }
    // 载具链路: gain → srcGain → 软限幅(WaveShaper) → master
    // 软限幅器在 mock 里不是 gain 节点, 所以直接查"连到 master 的 shaper"
    const reachesMaster = nodes.shapers.some(sh => sh.out === audio.master) ||
      nodes.gain.some(g => g.out === audio.master)
    check('载具声浪最终连到 master (绕过 sfxBus 保留大声/怠机动态)',
      reachesMaster, '未找到通往 master 的链路')
    // === 致命 bug 回归: WaveShaper 不能串在音频信号路径上 ===
    // 旧实现: 音频信号 → WaveShaper → gain, WaveShaper 会把波形整流成
    // 0.17~0.29 的近似直流, 引擎声被压成一层听不见的嗡 (用户反馈"完全听不到")。
    // 正确实现: LFO → WaveShaper → chop.gain, WaveShaper 只输出"增益调制值"。
    {
      const { buildChopCurve, VEHICLE_ENGINES } = await import('../src/game/engine/VehicleEngine.js')
      const shapers = nodes.shapers || []
      check('载具声图使用 WaveShaper (拍击包络 + 软限幅)', shapers.length >= 2, `shapers=${shapers.length}`)
      // 关键区分: 两类 WaveShaper
      //   调制型: LFO → shaper → chop.gain (输出是 gain 节点) —— 正确
      //   限幅型: srcGain → shaper → master (输出是 master)   —— 正确
      // 若出现"振荡器 → shaper"这种把音频信号直接送进 shaper 的接法,
      // WaveShaper 会把波形整流成近似直流, 引擎声变成听不见的嗡。
      const modShapers = shapers.filter(sh => sh.out && sh.out.__gainRec !== undefined)
      const limitShapers = shapers.filter(sh => sh.out === audio.master)
      check('拍击包络 WaveShaper 接在增益节点上 (调制路径)',
        modShapers.length >= 1, `mod=${modShapers.length}`)
      check('软限幅 WaveShaper 接在 master 之前 (末端保护)',
        limitShapers.length >= 1, `limit=${limitShapers.length}`)
      // 振荡器/噪声源的输出链上不得出现 WaveShaper
      const srcOuts = log.filter(r => r.kind === 'osc' || r.kind === 'src').map(r => r.out)
      const srcHitsShaper = srcOuts.filter(o => o && o.__shaperRec !== undefined).length
      check('振荡器与噪声源未直接串入 WaveShaper (不会被整流成直流)',
        srcHitsShaper === 0, `srcHitsShaper=${srcHitsShaper}`)
      // 拍击包络曲线必须单调递增 (谷在 x=-1 端, 峰值在 x=+1 端), 否则节律方向反了
      const spec = VEHICLE_ENGINES.helicopter
      const curve = buildChopCurve(spec.chop.depth)
      let mono = true
      for (let i = 1; i < curve.length; i++) if (curve[i] < curve[i - 1] - 1e-9) mono = false
      check('拍击包络曲线单调递增且峰值在 +1 端 (节律方向正确)',
        mono && Math.abs(curve[curve.length - 1] - 1) < 1e-4,
        `mono=${mono} peak=${curve[curve.length - 1]}`)
    }
    // 载具主增益必须真正被写入 (旧实现只排期不写 .value, 增益停在 0 → 全程静音)
    check('setVehicleLevel 实际写入载具主增益 (非仅排期)',
      Math.abs(audio.vehicle.gain.gain.value - 0.882) < 1e-6,
      String(audio.vehicle.gain.gain.value))
    audio.stopVehicle()
    check('stopVehicle 释放循环声图', audio.vehicle === null)
    check('stopVehicle 停止全部声源 (振荡器 + 噪声)',
      log.filter(r => (r.kind === 'osc' || r.kind === 'src') && r.stop === null).length === 0,
      `未停止=${log.filter(r => (r.kind === 'osc' || r.kind === 'src') && r.stop === null).length}`)
    for (const t of ['helicopter', 'submarine', 'walker']) {
      let err = null
      try {
        audio.startVehicle(t)
        audio.setVehicleLevel(0.5)
        audio.stopVehicle()
      } catch (e) { err = e.message }
      check(`载具类型 ${t} 实时合成无异常`, err === null, String(err))
    }

    // 资源模式 (小游戏无 Web Audio): 委托平台后端循环播放 + 实时音量
    const { AudioSystem } = await import('../src/game/engine/Audio.js')
    const resAudio = new AudioSystem()
    const resCalls = { start: [], volumes: [], stops: 0 }
    resAudio.backend = {
      startVehicleLoop: (n) => resCalls.start.push(n),
      setVehicleVolume: (v) => resCalls.volumes.push(v),
      stopVehicleLoop: () => { resCalls.stops++ }
    }
    resAudio.startVehicle('submarine')
    resAudio.setVehicleLevel(0.95)
    resAudio.setVehicleLevel(0.28)
    resAudio.setVehicleLevel(1.0)
    resAudio.stopVehicle()
    check('无 Web Audio 时改走平台循环资源 (vehicleSubmarine)',
      resCalls.start.length === 1 && resCalls.start[0] === 'vehicleSubmarine', JSON.stringify(resCalls.start))
    check('资源模式音量可逐帧变化 (0.95 → 0.28 → 1.0)',
      resCalls.volumes.length === 3 && Math.abs(resCalls.volumes[0] - 0.95) < 1e-6 &&
      Math.abs(resCalls.volumes[1] - 0.28) < 1e-6 && Math.abs(resCalls.volumes[2] - 1.0) < 1e-6,
      JSON.stringify(resCalls.volumes))
    check('资源模式可停止循环播放', resCalls.stops >= 1, String(resCalls.stops))
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-audio] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-audio] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
