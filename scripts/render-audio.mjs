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

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.resolve(ROOT, 'minigame/assets/audio')

const SAMPLE_RATE = 22050
const EPS = 0.0001

// ---------------------------------------------------------------- 波形生成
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
function renderOsc(buf, startSample, durSec, type, freqFrom, freqTo, vol, whenSec = 0, sustain = false) {
  const start = Math.round(whenSec * SAMPLE_RATE)
  const n = Math.round(durSec * SAMPLE_RATE)
  let phase = 0
  for (let i = 0; i < n; i++) {
    const idx = start + i
    if (idx < 0 || idx >= buf.length) continue
    const t = i / SAMPLE_RATE
    // 频率指数插值
    const f = freqTo * Math.pow(freqFrom / freqTo, 1 - Math.min(1, t / durSec))
    phase += f / SAMPLE_RATE
  let env
  if (sustain) {
    // 循环声资源: 持续满幅 (仅首尾 12ms 淡入淡出防爆音), 避免每秒掉音量的脉冲感
    const fade = Math.min(0.012, durSec * 0.1)
    env = t < fade ? t / fade : (t > durSec - fade ? Math.max(0, (durSec - t) / fade) : 1)
  } else {
    const amp = Math.min(1, t / Math.min(0.004, durSec * 0.25))
    const hold = durSec * 0.38
    env = t < hold ? amp : Math.max(0, 1 - (t - hold) / Math.max(1e-5, durSec - hold))
  }
  buf[idx] += wave(type, phase) * vol * env
  }
}

// 噪声: 白噪 → 二阶滤波 (RBJ lowpass/highpass/bandpass, 对齐 Web Audio BiquadFilter)
// 包络与 Audio.js noise() 一致: 快速起音 → 保持 25% → 线性衰减
function renderNoise(buf, durSec, vol, filterFreq, whenSec = 0, seed = 12345, filterType = 'lowpass', q = 1, sustain = false) {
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
      const fade = Math.min(0.012, durSec * 0.1)
      env = t < fade ? t / fade : (t > durSec - fade ? Math.max(0, (durSec - t) / fade) : 1)
    } else {
      const amp = Math.min(1, t / Math.max(1e-5, attack))
      env = t < hold ? amp : Math.max(0, 1 - (t - hold) / Math.max(1e-5, durSec - hold))
    }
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
        renderOsc(buf, 0, s.dur, s.type, s.from, s.to, s.vol, s.when || 0, !!s.sustain)
        break
      case 'tone':
        renderOsc(buf, 0, s.dur, s.type, s.freq, s.freq, s.vol, s.when || 0)
        break
      case 'sparkle':
        renderOsc(buf, 0, s.dur, 'triangle', s.freq, s.freq, s.vol, s.when || 0)
        break
      case 'noise':
        renderNoise(buf, s.dur, s.vol, s.filter, s.when || 0, 12345, s.filterType || 'lowpass', s.q || 1, !!s.sustain)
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

  for (const name of SFX_NAMES) {
    const samples = renderPlan(SFX_DEFS[name])
    // 与 Web 端音效总线对齐: 3x 推动 + tanh 软饱和 (爆炸按 AudioDefs 的 per-name 系数额外提升)
    const isVehicle = ['vehicleHelicopter', 'vehicleSubmarine', 'vehicleWalker'].includes(name)
    const drive = SFX_BOOST * (SFX_BOOST_BY_NAME[name] || 1) * (isVehicle ? 1.25 : 1)
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i] * drive
      samples[i] = Math.tanh(x * 1.6) / Math.tanh(1.6)
    }
    normalize(samples, 0.95)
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
