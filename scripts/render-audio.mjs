#!/usr/bin/env node
// 音频资源离线预渲染 (阶段 3B)
//
// 目的: 小游戏端没有 Web Audio, 无法实时合成音效。��把 Audio.js 使用的同一份
//       音频定义 (src/game/engine/AudioDefs.js) 离线渲染成 16-bit PCM WAV,
//       放进小游戏包资源目录, 由 platform/wechat.js / douyin.js 播放。
//
// 关键点:
//   1. 参数与浏览器端完全同源 (AudioDefs.js), 不会两边音色漂移;
//   2. 采样率 22050Hz (小游戏端足够, 体积减半), 单声道;
//   3. BGM 渲染为"整段循环"单文件 (32 步 x 0.16s = 5.12s), 平台层用 loop=true 循环;
//   4. 增益包络与 Audio.js 的 Web Audio 行为对齐 (0.0001 -> vol -> 0.0001);
//
// 用法:
//   node scripts/render-audio.mjs            # 渲染到 minigame/assets/audio/
//   node scripts/render-audio.mjs --check    # 只校验资源是否齐全, 不写文件

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SFX_DEFS, MUSIC_DEF, MIX, SFX_NAMES, SFX_BOOST, SFX_BOOST_BY_NAME } from '../src/game/engine/AudioDefs.js'
import { VEHICLE_ENGINES, VEHICLE_ENGINE_BY_TYPE, chopGain, softLimit } from '../src/game/engine/VehicleEngine.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.resolve(ROOT, 'minigame/assets/audio')

const SAMPLE_RATE = 22050
const EPS = 0.0001

// 载具声浪源级增益: 引擎体/啸叫/噪声的源电平较温和, 需要统一提升到与枪声
// 可比的响度区间; 该值同时用于 Web 端 (见 Audio.js VEHICLE_GAIN), 两端一致。
const VEHICLE_GAIN = 2.6

// ---------------------------------------------------------------- 波形生成
// 确定性噪声源 (供"脏"振荡器使用; 用固定种子保证每次渲染结果一致)
let dirtySeed = 987654321
function dirtyRnd() {
  dirtySeed = (dirtySeed * 1664525 + 1013904223) % 4294967296
  return dirtySeed / 4294967296 * 2 - 1
}
function wave(type, phase) {
  const t = phase % 1
  switch (type) {
    case 'square': return t < 0.5 ? 1 : -1
    case 'sawtooth': return 2 * t - 1
    case 'triangle': return t < 0.5 ? 4 * t - 1 : 3 - 4 * t
    case 'sine': return Math.sin(2 * Math.PI * t)
    default: return 0
  }
}

// 振荡器: 频率随时间指数变化 (与 Web Audio exponentialRampToValueAtTime 一致)
function renderOsc(buf, startSample, durSec, type, freqFrom, freqTo, vol, whenSec = 0, sustain = false, chop = null, vibrato = null, dirty = 0) {
  const start = Math.round(whenSec * SAMPLE_RATE)
  const n = Math.round(durSec * SAMPLE_RATE)
  let phase = 0
  for (let i = 0; i < n; i++) {
    const idx = start + i
    if (idx < 0 || idx >= buf.length) continue
    const t = i / SAMPLE_RATE
    // 频率指数插值
    let f = freqTo * Math.pow(freqFrom / freqTo, 1 - Math.min(1, t / durSec))
    // 频率抖动 (vibrato): 真实机械的音高总在轻微波动。
    // 静态纯音叠合会产生"锁定"的蜂鸣感, 抖动打破锁定 => 粗糙有颗粒感。
    if (vibrato) {
      const rate = vibrato.rate || 6
      const depth = vibrato.depth || 0.01
      f *= 1 + Math.sin(2 * Math.PI * rate * t) * depth
    }
    phase += f / SAMPLE_RATE
  let env
  if (sustain) {
    // 循环声资源: 持续满幅。**不做首尾淡入淡出** —— 淡出会让循环接缝产生
    // 明显断点 (每 1 秒"咯噔"一下)。接缝连续性由节律整周期保证:
    // 每个节律周期的起点都是拍击峰值, 首尾自然衔接。
    env = 1
  } else {
    const amp = Math.min(1, t / Math.min(0.004, durSec * 0.25))
    const hold = durSec * 0.38
    env = t < hold ? amp : Math.max(0, 1 - (t - hold) / Math.max(1e-5, durSec - hold))
  }
  // 机械节律调制 (拍击包络): 与 Web 端 WaveShaper 同一数学定义
  if (chop) env *= chopGain(t * chop.rate, chop.depth)
  // "脏"振荡器: 叠加少量白噪, 让纯音带毛刺。
  // 关键: 任何纯振荡器都是极窄带源 (实测 Q≈57~149dB), 叠加后仍是尖锐单音高
  // -> 听感"嗡嗡"。混入噪声后峰被填宽, 才有真实机械的粗糙感。
  let s = wave(type, phase) * vol * env
  if (dirty > 0) s += dirtyRnd() * dirty * vol * env
  buf[idx] += s
  }
}

// 噪声: 白噪 → 二阶滤波 (RBJ lowpass/highpass/bandpass, 对齐 Web Audio BiquadFilter)
// 包络与 Audio.js noise() 一致: 快速起音 → 保持 25% → 线性衰减
function renderNoise(buf, durSec, vol, filterFreq, whenSec = 0, seed = 12345, filterType = 'lowpass', q = 1, sustain = false, chop = null) {
  const start = Math.round(whenSec * SAMPLE_RATE)
  const n = Math.round(durSec * SAMPLE_RATE)
  // 确定性伪随机 (避免每次渲染结果不同)
  let s = seed
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296 * 2 - 1
  }
  // RBJ biquad 系数
  const w0 = 2 * Math.PI * Math.min(filterFreq, SAMPLE_RATE * 0.45) / SAMPLE_RATE
  const cos = Math.cos(w0)
  const sin = Math.sin(w0)
  const alpha = sin / (2 * Math.max(0.1, q))
  let b0, b1, b2
  if (filterType === 'highpass') {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2
  } else if (filterType === 'bandpass') {
    b0 = alpha; b1 = 0; b2 = -alpha
  } else {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2
  }
  const a0 = 1 + alpha
  const a1 = -2 * cos
  const a2 = 1 - alpha
  const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b2 / a0
  const na1 = a1 / a0, na2 = a2 / a0
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  const attack = Math.min(0.0015, durSec * 0.25)
  const hold = durSec * 0.25
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE
    const x = rand()
    const y = nb0 * x + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2
    x2 = x1; x1 = x
    y2 = y1; y1 = y
    const idx = start + i
    if (idx < 0 || idx >= buf.length) continue
    let env
    if (sustain) {
      // 同上: 循环资源不做首尾淡入淡出, 接缝由节律整周期保证连续
      env = 1
    } else {
      const amp = Math.min(1, t / Math.max(1e-5, attack))
      env = t < hold ? amp : Math.max(0, 1 - (t - hold) / Math.max(1e-5, durSec - hold))
    }
    if (chop) env *= chopGain(t * chop.rate, chop.depth)
    buf[idx] += y * vol * env
  }
}

// ---------------------------------------------------------------- 计划解释
function renderPlan(plan) {
  // 计算总时长
  let total = 0
  for (const s of plan) {
    let d = 0
    if (s.op === 'sweep') d = (s.when || 0) + s.dur
    else if (s.op === 'tone' || s.op === 'sparkle') d = (s.when || 0) + s.dur
    else if (s.op === 'noise') d = (s.when || 0) + s.dur
    else if (s.op === 'notes') {
      s.notes.forEach((f, i) => { d = Math.max(d, (s.when || 0) + i * s.step + s.dur) })
    }
    total = Math.max(total, d)
  }
  const buf = new Float32Array(Math.max(1, Math.ceil((total + 0.05) * SAMPLE_RATE)))
  for (const s of plan) {
    switch (s.op) {
      case 'sweep':
        renderOsc(buf, 0, s.dur, s.type, s.from, s.to, s.vol, s.when || 0, !!s.sustain, s.chop || null)
        break
      case 'tone':
        renderOsc(buf, 0, s.dur, s.type, s.freq, s.freq, s.vol, s.when || 0, false, s.chop || null)
        break
      case 'sparkle':
        renderOsc(buf, 0, s.dur, 'triangle', s.freq, s.freq, s.vol, s.when || 0)
        break
      case 'noise':
        renderNoise(buf, s.dur, s.vol, s.filter, s.when || 0, 12345, s.filterType || 'lowpass', s.q || 1, !!s.sustain, s.chop || null)
        break
      case 'notes':
        s.notes.forEach((f, i) => {
          renderOsc(buf, 0, s.dur, s.type, f, f, s.vol, (s.when || 0) + i * s.step)
        })
        break
      default: break
    }
  }
  return buf
}

// ---------------------------------------------------------------- WAV 编码
function encodeWav(samples) {
  const dataLen = samples.length * 2
  const buf = Buffer.alloc(44 + dataLen)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataLen, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)          // fmt chunk size
  buf.writeUInt16LE(1, 20)           // PCM
  buf.writeUInt16LE(1, 22)           // mono
  buf.writeUInt32LE(SAMPLE_RATE, 24)
  buf.writeUInt32LE(SAMPLE_RATE * 2, 28) // byte rate
  buf.writeUInt16LE(2, 32)           // block align
  buf.writeUInt16LE(16, 34)          // bits per sample
  buf.write('data', 36)
  buf.writeUInt32LE(dataLen, 40)
  for (let i = 0; i < samples.length; i++) {
    // 限幅 + 量化
    let v = samples[i]
    if (v > 1) v = 1
    if (v < -1) v = -1
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2)
  }
  return buf
}

// 归一化到峰值 (避免不同音效响度差异过大); peak <= 0 时跳过
function normalize(samples, target = 0.85) {
  let peak = 0
  for (const v of samples) peak = Math.max(peak, Math.abs(v))
  if (peak < 1e-6) return samples
  const k = target / peak
  for (let i = 0; i < samples.length; i++) samples[i] *= k
  return samples
}

// 应用总线增益 (master * bus)
function applyGain(samples, gain) {
  for (let i = 0; i < samples.length; i++) samples[i] *= gain
  return samples
}

// ---------------------------------------------------------------- BGM 渲染
function renderMusic() {
  const M = MUSIC_DEF
  const { melody, bass, stepDur } = M
  const totalSteps = melody.length
  const totalDur = totalSteps * stepDur
  const buf = new Float32Array(Math.ceil((totalDur + 0.05) * SAMPLE_RATE))

  for (let s = 0; s < totalSteps; s++) {
    const at = s * stepDur
    // 主旋律: 锯齿波短促连打
    renderOsc(buf, 0, stepDur * M.melodyDurFactor, M.melodyType,
      melody[s], melody[s], M.melodyVol, at)
    renderOsc(buf, 0, stepDur * M.melodyDurFactor, M.harmonyType,
      melody[s] / M.harmonyDiv, melody[s] / M.harmonyDiv, M.harmonyVol, at)
    // 八分低音
    if (s % M.bassEvery === M.bassOffset) {
      const b = bass[Math.floor(s / M.bassEvery) % bass.length]
      renderOsc(buf, 0, stepDur * M.bassDurFactor, M.bassType,
        b, b, M.bassVol, at)


    }
    // 持续低频底噪
    if (s % M.droneEvery === M.droneOffset) {
      const d = M.droneNotes[Math.floor(s / M.droneEvery) % M.droneNotes.length]
      renderOsc(buf, 0, stepDur * M.droneDurFactor, M.droneType, d, d, M.droneVol, at)
      renderOsc(buf, 0, stepDur * M.droneDurFactor, M.droneLayerType, d, d, M.droneLayerVol, at)
    }
    // 底鼓: 低频扫频 (150 -> 48 Hz)
    if (s % M.kickEvery === 0) {
      renderOsc(buf, 0, M.kickDur, M.kickType, M.kickFrom, M.kickTo, M.kickVol, at)
    }
    // 军鼓: 中频噪声反拍
    if (s % M.snareEvery === M.snareOffset) {
      renderNoise(buf, M.snareDur, M.snareVol, M.snareFilter, at, 1000 + s)
    }
    // 踩镲: 高频短噪声
    if (s % M.hatEvery === M.hatOffset) {
      renderNoise(buf, M.hatDur, M.hatVol, M.hatFilter, at, 2000 + s)
    }
  }
  return buf
}

// ---------------------------------------------------------------- 接应载具引擎声
//
// 专用渲染 (不走通用 SFX_DEFS 计划): 需要机械节律包络 + 拍击瞬态 + 声呐提示,
// 且要与 Web 端 VehicleEngine.js 的定义严格一致。
// 关键: 循环时长 = 节律周期的整数倍, 接缝处相位连续, 循环播放无"咯噔"断点。
function renderVehicleEngine(key) {
  const spec = VEHICLE_ENGINES[key]
  // 循环时长取"节律整周期", 保证: (1) 循环播放时节律不���裂; (2) 首尾相位连续。
  const cycles = Math.max(1, Math.round(spec.chop.rate * spec.dur))
  const rate = spec.chop.rate
  const dur = cycles / rate
  const chop = { rate, depth: spec.chop.depth }
  // 缓冲区长度精确等于循环时长 (不多留尾巴): 否则尾部静音会与下一轮
  // 的开头形成断点, 循环播放时每秒"咯噔"一下。
  const n = Math.round(dur * SAMPLE_RATE)
  const buf = new Float32Array(n)

  // 引擎体: 每层可用 chopDepth 指定自己的节律深度
  // (chopDepth 未给 = 跟随全局 chop; 0 = 完全不调制)
  for (const layer of spec.body) {
    const lChop = layer.chopDepth === undefined ? chop
      : (layer.chopDepth > 0 ? { rate, depth: layer.chopDepth } : null)
    const lVib = layer.vibrato ? { rate: layer.vibrato, depth: layer.vibratoDepth || 0.01 } : null
    renderOsc(buf, 0, dur, layer.type, layer.freq, layer.freq, layer.vol, 0, true, lChop, lVib, layer.dirty || 0)
  }
  // 涡轮啸叫 / 空化声: 以较浅深度参与节律 (保留持续感, 但不掩盖机械拍击)
  for (const layer of spec.whine) {
    const wd = layer.chopDepth || 0
    const wchop = wd > 0 ? { rate, depth: wd } : null
    renderOsc(buf, 0, dur, layer.type, layer.freq, layer.freq, layer.vol, 0, true, wchop, null, layer.dirty || 0)
  }
  // 循环气流/水流噪声
  // **默认不做节律调制**: 被斩波调制的宽带噪声会变成"周期性嘶-嘶脉冲",
  // 听感是电流/电弧而不是气流。需要参与调制时由 spec 显式声明 chop: true。
  let seed = 9000
  for (const nl of spec.noise) {
    seed += 137
    const nlChop = nl.chopDepth === undefined ? (nl.chop === true ? chop : null)
      : (nl.chopDepth > 0 ? { rate, depth: nl.chopDepth } : null)
    renderNoise(buf, dur, nl.vol, nl.freq, 0, seed, nl.type || 'lowpass', nl.q || 1, true, nlChop)
  }
  // 叶片拍击瞬态: 每个节律周期开头叠一记短促带通噪声
  if (spec.slap) {
    const slapLen = Math.min(dur, spec.slap.decay * 6)
    for (let c = 0; c < cycles; c++) {
      const at = c / rate
      if (at >= dur) break
      renderNoise(buf, slapLen, spec.slap.vol, spec.slap.freq, at, 4200 + c, 'bandpass', spec.slap.q, false, null)
    }
  }
  // 声呐 ping (潜艇识别度): 每次循环中段一记
  if (spec.ping) {
    renderOsc(buf, 0, spec.ping.decay * 3, 'sine', spec.ping.freq, spec.ping.freq * 0.82,
      spec.ping.vol, spec.ping.at, false, null)
  }
  return buf
}

// ---------------------------------------------------------------- 主流程
function main() {
  const checkOnly = process.argv.includes('--check')

  const expected = [
    ...SFX_NAMES.map(n => `${n}.wav`),
    'bgm_loop.wav'
  ]

  if (checkOnly) {
    let missing = []
    for (const f of expected) {
      const p = path.join(OUT_DIR, f)
      if (!fs.existsSync(p)) missing.push(f)
    }
    if (missing.length) {
      console.error(`[render-audio] 缺少资源: ${missing.join(', ')}`)
      process.exit(1)
    }
    console.log(`[render-audio] 资源齐全 (${expected.length} 个)`)
    return
  }

  fs.mkdirSync(OUT_DIR, { recursive: true })
  const report = []

  const VEHICLE_RENDER = {
    vehicleHelicopter: 'helicopter',
    vehicleSubmarine: 'submarine',
    vehicleWalker: 'walker'
  }
  for (const name of SFX_NAMES) {
    const isVehicle = !!VEHICLE_RENDER[name]
    const samples = isVehicle
      ? renderVehicleEngine(VEHICLE_RENDER[name])
      : renderPlan(SFX_DEFS[name])
    // 与 Web 端音效总线对齐: 3x 推动 + 软饱和 (爆炸按 AudioDefs 的 per-name 系数额外提升)
    // 载具声浪不做 SFX_BOOST 推动: 3x 推动会把信号推过软限幅 knee,
    // 机械拍击的动态被压平 (且 Web 端没有这层推动, 两端会不一致)。
    // 载具音量改由 VEHICLE_GAIN 源级增益 + 总线增益决定, 保证两端表现完全相同。
    const drive = isVehicle ? VEHICLE_GAIN : SFX_BOOST * (SFX_BOOST_BY_NAME[name] || 1)
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i] * drive
      // 载具声浪用"低电平线性"的软限幅 (保住机械拍击的瞬态冲击),
      // 其余音效沿用 tanh 软饱和
      samples[i] = isVehicle ? softLimit(x) : Math.tanh(x * 1.6) / Math.tanh(1.6)
    }
    // 载具声浪不做归一化压顶: 保留拍击瞬态的冲击力 (归一化会把峰值压平)
    if (!isVehicle) normalize(samples, 0.95)
    applyGain(samples, MIX.master * MIX.sfxBus)
    const wav = encodeWav(samples)
    const file = path.join(OUT_DIR, `${name}.wav`)
    fs.writeFileSync(file, wav)
    report.push({ name: `${name}.wav`, bytes: wav.length, dur: +(samples.length / SAMPLE_RATE).toFixed(2) })
  }

  // BGM: 渲染整段循环 (峰值压到 0.42, 给枪声/爆炸留出明显响度差)
  const music = renderMusic()
  normalize(music, 0.42)
  applyGain(music, MIX.master * MIX.musicBus)
  const musicWav = encodeWav(music)
  fs.writeFileSync(path.join(OUT_DIR, 'bgm_loop.wav'), musicWav)
  report.push({ name: 'bgm_loop.wav', bytes: musicWav.length, dur: +(music.length / SAMPLE_RATE).toFixed(2) })

  const total = report.reduce((a, r) => a + r.bytes, 0)
  console.log('=== 预渲染资源 ===')
  console.log('  文件'.padEnd(22) + '体积'.padStart(10) + '时长'.padStart(8))
  for (const r of report) {
    console.log('  ' + r.name.padEnd(20) + (r.bytes + ' B').padStart(10) + (r.dur + 's').padStart(8))
  }
  console.log(`  合计: ${report.length} 个文件, ${(total / 1024).toFixed(1)} KB`)
  console.log(`  输出目录: ${path.relative(ROOT, OUT_DIR)}`)
}

main()
