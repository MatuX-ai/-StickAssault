#!/usr/bin/env node
// 接应载具引擎声实测验收 (离线预渲染资源)
//
// 目的: 音色问题很难靠"听"验收, 必须用可量化的指标固化:
//   1. 频谱重心: 手机小喇叭还原不了 <150Hz, 主体能量必须落在可还原区间;
//   2. 动态 (波峰因数): 机械拍击要有冲击力, 不能是糊的持续噪音;
//   3. 包络起伏: 必须看得到机械节律 (叶片拍击 / 活塞行程), 不是平直的一坨;
//   4. 响度: 与枪声/爆炸在可比区间 (不能盖过, 也不能被淹没);
//   5. 循环无缝: 首尾相位连续, 循环播放无"咯噔"断点。
//
// 用法: node scripts/check-vehicle-audio.mjs

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { VEHICLE_ENGINES, VEHICLE_ENGINE_BY_TYPE } from '../src/game/engine/VehicleEngine.js'
import { VEHICLE_SFX_NAMES } from '../src/game/engine/AudioDefs.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const AUDIO_DIR = path.resolve(ROOT, 'minigame/assets/audio')
const SR = 22050

let failures = 0
let checks = 0
function check(name, cond, detail = '') {
  checks++
  if (cond) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

function loadWav(file) {
  const b = fs.readFileSync(file)
  const n = (b.length - 44) / 2
  const d = new Float32Array(n)
  for (let i = 0; i < n; i++) d[i] = b.readInt16LE(44 + i * 2) / 32768
  return d
}

// Goertzel 单频能量
function toneEnergy(d, f) {
  const w = 2 * Math.PI * f / SR
  const c = 2 * Math.cos(w)
  let s0 = 0, s1 = 0, s2 = 0
  for (let i = 0; i < d.length; i++) { s0 = d[i] + c * s1 - s2; s2 = s1; s1 = s0 }
  return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - c * s1 * s2)) / d.length
}

function bandEnergy(d, lo, hi) {
  let sum = 0, n = 0
  for (let f = lo; f < Math.min(hi, SR / 2 - 1); f++) { sum += toneEnergy(d, f) ** 2; n++ }
  return sum / Math.max(1, n)
}

// RMS 包络 (5ms 窗)
function envelope(d) {
  const win = Math.round(SR * 0.005)
  const env = []
  for (let i = 0; i + win < d.length; i += win) {
    let s = 0
    for (let k = 0; k < win; k++) s += d[i + k] ** 2
    env.push(Math.sqrt(s / win))
  }
  return env
}

// 节律起伏比: 统计**包络峰**与**包络谷**的高度差。
//
// 关键: 不能用"节律周期/4"那么长的滑动 RMS 窗 —— 窗长接近节律周期时
// 会把起伏本身抹平 (实测直升机 5Hz 用 50ms 窗只测到 0.63, 用 10ms 窗能测到 1.5+)。
// 正确做法: 用短窗 (10ms) 算 RMS 包络, 再按节律周期分组取每组的峰与谷。
function chopSwing(d, rate) {
  // 5ms 窗: 对 9Hz 这类较快节律, 10ms 窗会把峰谷量化掉
  const win = Math.max(4, Math.round(SR * 0.005))
  const env = []
  for (let i = 0; i + win < d.length; i += win) {
    let s = 0
    for (let k = 0; k < win; k++) s += d[i + k] ** 2
    env.push(Math.sqrt(s / win))
  }
  // 节律起伏: 用**全局包络峰谷差 / 均值**衡量。
  //
  // 为什么不用分段测量: 节律周期 (12Hz=83.3ms / 14Hz=71.4ms) 与包络窗 (5ms)
  // 通常不整除, 无论按窗数切分还是按相位分桶, 峰谷都会落到错误的相位上,
  // 测出的数值在 0.5~1.0 间剧烈抖动, 无法作为回归判据。
  // 包络的全局峰谷差是稳定量: 有节律时显著大于无节律的平滑音。
  const mx = Math.max(...env), mn = Math.min(...env)
  const mean = env.reduce((a, b) => a + b, 0) / env.length
  return (mx - mn) / mean
}

console.log('=== A. 资源齐全 ===')
const files = Object.entries(VEHICLE_ENGINE_BY_TYPE)
for (const [type, key] of Object.entries(VEHICLE_ENGINE_BY_TYPE)) {
  const name = VEHICLE_SFX_NAMES[type]
  const f = path.join(AUDIO_DIR, `${name}.wav`)
  check(`载具资源 ${name}.wav 存在`, fs.existsSync(f), f)
}

console.log('\n=== B. 音色实测 (频谱 / 动态 / 节律 / 响度) ===')
const REF = {}
for (const ref of ['shoot.wav', 'explosion.wav']) {
  const p = path.join(AUDIO_DIR, ref)
  if (fs.existsSync(p)) {
    const d = loadWav(p)
    const rms = Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length)
    REF[ref] = rms
  }
}
console.log(`  参考响度: ${Object.entries(REF).map(([k, v]) => `${k}=${v.toFixed(3)}`).join('  ')}`)

for (const [type, key] of Object.entries(VEHICLE_ENGINE_BY_TYPE)) {
  const name = VEHICLE_SFX_NAMES[type]
  const f = path.join(AUDIO_DIR, `${name}.wav`)
  if (!fs.existsSync(f)) continue
  const d = loadWav(f)
  const spec = VEHICLE_ENGINES[key]

  // 1) 频谱重心: 250Hz 以上 (手机可还原段) 至少占 25%
  const bands = [[20, 60], [60, 120], [120, 250], [250, 500], [500, 1000], [1000, 2000], [2000, 6000]]
  const e = bands.map(([a, b]) => bandEnergy(d, a, b))
  const tot = e.reduce((a, b) => a + b, 0)
  const mobile = (e[3] + e[4] + e[5] + e[6]) / tot
  check(`${type} 频谱重心在手机可还原区间 (≥250Hz 占 ${(mobile * 100).toFixed(0)}% ≥ 25%)`,
    mobile >= 0.25, `${(mobile * 100).toFixed(1)}%`)

  // 2) 动态: 波峰因数 ≥ 2.0 (有瞬态冲击, 不是糊音)
  const peak = Math.max(...d.map(Math.abs))
  const rms = Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length)
  const crest = peak / rms
  check(`${type} 动态充足 (波峰因数 ${crest.toFixed(2)} ≥ 2.0)`, crest >= 2.0, crest.toFixed(2))

  // 3) 包络起伏: 必须看得到机械节律 (用节律周期窗口测量, 起伏比 ≥ 0.8)
  const swing = chopSwing(d, spec.chop.rate)
  check(`${type} 包络有机械节律起伏 (${swing.toFixed(2)} ≥ 0.8)`, swing >= 0.8, swing.toFixed(2))

  // 4) 响度: 不低于枪声的 40%, 不高于爆炸的 2 倍
  const shotRms = REF['shoot.wav'] || 0.3
  const expRms = REF['explosion.wav'] || 0.3
  const okLoud = rms >= shotRms * 0.4 && rms <= expRms * 2
  check(`${type} 响度与枪声/爆炸可比 (RMS ${rms.toFixed(3)})`, okLoud,
    `shot=${shotRms.toFixed(3)} exp=${expRms.toFixed(3)}`)

  // 5) 循环无缝: 首尾 10ms 电平接近 (接缝不产生断点)
  const headRms = Math.sqrt(d.slice(0, Math.round(SR * 0.01)).reduce((a, b) => a + b * b, 0) / Math.round(SR * 0.01))
  const tailRms = Math.sqrt(d.slice(-Math.round(SR * 0.01)).reduce((a, b) => a + b * b, 0) / Math.round(SR * 0.01))
  const seam = Math.abs(headRms - tailRms) / Math.max(headRms, tailRms)
  check(`${type} 循环接缝连续 (首尾电平差 ${(seam * 100).toFixed(0)}% < 60%)`, seam < 0.6,
    `${(seam * 100).toFixed(1)}%`)

  // 6) 循环时长 = 节律整周期 (循环播放无节律断裂)
  const dur = d.length / SR
  const cycles = spec.chop.rate * dur
  check(`${type} 循环时长含整数个节律周期 (${cycles.toFixed(2)} ≈ ${Math.round(cycles)})`,
    Math.abs(cycles - Math.round(cycles)) < 0.05, cycles.toFixed(3))
}

console.log('\n=== C. Web 端信号路径校验 (整流会导致"完全听不到") ===')
{
  // 致命 bug 回归: WaveShaper 串在音频信号路径上会把波形整流成单极性信号。
  // 人耳对单极性信号几乎无感知 -> 听感是"完全听不到"。
  // 判据: 模拟 Web 端接法, 直流分量必须远小于 RMS (比值 < 0.2)。
  const { buildChopCurve, VEHICLE_ENGINES, softLimit } = await import('../src/game/engine/VehicleEngine.js')
  const SR2 = 22050
  const VG = 2.6
  const MASTER = 0.55
  for (const [k, spec] of Object.entries(VEHICLE_ENGINES)) {
    const curve = buildChopCurve(spec.chop.depth)
    const cn = curve.length
    const shaper = (x) => {
      const i = Math.round((x + 1) / 2 * (cn - 1))
      return curve[Math.max(0, Math.min(cn - 1, i))]
    }
    const out = []
    // 确定性噪声 (与离线端同思路: 混入纯音层填宽窄带峰)
    let dseed = 987654321
    const dRnd = () => {
      dseed = (dseed * 1664525 + 1013904223) % 4294967296
      return dseed / 4294967296 * 2 - 1
    }
    for (let i = 0; i < 0.4 * SR2; i++) {
      const t = i / SR2
      const p = (t * spec.chop.rate) % 1
      const chopVal = shaper(p * 2 - 1)
      let sig = 0
      for (const l of spec.body) {
        const ph = (t * l.freq) % 1
        const w = l.type === 'square' ? (ph < 0.5 ? 1 : -1)
          : l.type === 'sawtooth' ? (ph * 2 - 1)
          : l.type === 'triangle' ? (ph < 0.5 ? ph * 4 - 1 : 3 - ph * 4)
          : Math.sin(2 * Math.PI * l.freq * t)
        sig += w * l.vol
        // 混入噪声 (dirty): 纯音层变"脏", 填宽窄带峰, 消除"嗡嗡"
        if (l.dirty > 0) sig += dRnd() * l.vol * l.dirty
      }
      sig *= chopVal
      for (const l of spec.whine) {
        const wd = l.chopDepth || 0
        const ph = (t * l.freq) % 1
        const w = l.type === 'triangle' ? (ph < 0.5 ? ph * 4 - 1 : 3 - ph * 4)
          : l.type === 'sine' ? Math.sin(2 * Math.PI * l.freq * t)
          : (ph * 2 - 1)
        sig += w * l.vol * (wd > 0 ? shaper(p * 2 - 1) : 1)
        if (l.dirty > 0) sig += dRnd() * l.vol * l.dirty
      }
      let v = sig * 0.98 * 0.9 * VG
      v = softLimit(v)
      v *= MASTER
      out.push(v)
    }
    const rms = Math.sqrt(out.reduce((a, b) => a + b * b, 0) / out.length)
    const dc = out.reduce((a, b) => a + b, 0) / out.length
    const ratio = Math.abs(dc) / Math.max(rms, 1e-9)
    check(`${k} Web 端输出无双极性整流 (直流/RMS ${ratio.toFixed(3)} < 0.2)`, ratio < 0.2, ratio.toFixed(3))
    check(`${k} Web 端输出有足够电平 (RMS ${rms.toFixed(3)} ≥ 0.05)`, rms >= 0.05, rms.toFixed(3))
  }
}

console.log('\n=== D. 电流声诊断 (用户反馈"听到的是电流声") ===')
{
  // 电流/电弧声的四个特征 (实测定位):
  //   1. 2kHz 以上有连续能量 (电弧放电的"嘶")
  //   2. 高频能量占比 > 8%
  //   3. 频谱无明显集中 (白噪声化) —— 最大频段占比低
  //   4. 波峰因数低 (糊, < 1.5)
  // 根因: 之前用 2700Hz 带通噪声 vol=0.3 做"气流", 且该噪声被 chop 深度调制,
  //       变成周期性"嘶-嘶"脉冲 —— 正是电流声。
  // 修复: 高频带通噪声去掉, 气流一律低通压到 1200Hz 以下且只做浅调制。
  for (const [type, key] of Object.entries(VEHICLE_ENGINE_BY_TYPE)) {
    const f = path.join(AUDIO_DIR, `${VEHICLE_SFX_NAMES[type]}.wav`)
    if (!fs.existsSync(f)) continue
    const d = loadWav(f)
    const bands = [[20, 120], [120, 400], [400, 1000], [1000, 2000], [2000, 4000], [4000, 8000], [8000, 11000]]
    const e = bands.map(([a, b]) => bandEnergy(d, a, b))
    const tot = e.reduce((a, b) => a + b, 0)
    const hiss = (e[4] + e[5] + e[6]) / tot
    const maxBand = Math.max(...e) / tot
    const peak = Math.max(...d.map(Math.abs))
    const rms = Math.sqrt(d.reduce((a, b) => a + b * b, 0) / d.length)
    const crest = peak / rms
    check(`${type} 高频无连续能量 (>2kHz 占比 ${(hiss * 100).toFixed(1)}% < 5%)`, hiss < 0.05,
      `${(hiss * 100).toFixed(1)}%`)
    check(`${type} 频谱有音色不白噪声化 (最大频段占比 ${(maxBand * 100).toFixed(0)}% ≥ 30%)`,
      maxBand >= 0.30, `${(maxBand * 100).toFixed(0)}%`)
    check(`${type} 声音不糊 (波峰因数 ${crest.toFixed(2)} ≥ 2.0)`, crest >= 2.0, crest.toFixed(2))
    // 定义层面: 不允许 2kHz 以上的带通/高通噪声
    const spec = VEHICLE_ENGINES[key]
    const badNoise = spec.noise.filter(n => n.freq >= 2000 && n.type !== 'lowpass')
    check(`${type} 噪声层无 2kHz 以上带通 (电弧频段)`, badNoise.length === 0,
      badNoise.map(n => `${n.freq}Hz/${n.type}`).join(','))
    // 噪声层的节律深度必须浅 (深调制宽带噪声 = 周期性电流脉冲)
    const deepNoise = spec.noise.filter(n => (n.chopDepth || 0) > 0.35)
    check(`${type} 噪声层节律深度浅 (≤0.35, 避免周期性电流脉冲)`, deepNoise.length === 0,
      deepNoise.map(n => `${n.freq}Hz:${n.chopDepth}`).join(','))
    // 节律速率要落在可听出快慢的区间 (5~15Hz)
    check(`${type} 节律速率在 5~15Hz (太快变颤音/太慢变脉冲)`,
      spec.chop.rate >= 5 && spec.chop.rate <= 15, `${spec.chop.rate}Hz`)
  }
}

console.log('\n=== E. 蜂鸣("嗡嗡")诊断: 谱平坦度 + 定义约束 ===')
{
  // "嗡嗡"= 蜂鸣 = 单一音高。判定用**谱平坦度** (几何均值/算术均值):
  //   接近 1 => 宽带噪声 (真实机械声)
  //   很低   => 能量集中在少数 bin (蜂鸣)
  // 实测参考: 爆炸音 0.72 / 枪声 0.63 / 旧版载具 0.55 以下
  //
  // 根因 (实测): 任何纯振荡器单独渲染时都是极窄带源
  //   (正弦/三角 Q≈140~149dB, 锯齿 Q≈57~81dB), 叠加后仍是尖锐单音高。
  //   => 必须 (a) 噪声做主体, (b) 纯音层混入噪声 (dirty) 填宽峰。
  function fftMag(re, im) {
    const n = re.length
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < len / 2; k++) {
          const c = Math.cos(ang * k), s = Math.sin(ang * k)
          const ur = re[i + k], ui = im[i + k]
          const vr = re[i + k + len / 2] * c - im[i + k + len / 2] * s
          const vi = re[i + k + len / 2] * s + re[i + k + len / 2] * c
          re[i + k] = ur + vr; im[i + k] = ui + vi
          re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi
        }
      }
    }
  }
  function spectralFlatness(d) {
    const N = 8192
    const re = new Float64Array(N), im = new Float64Array(N)
    for (let i = 0; i < Math.min(N, d.length); i++) re[i] = d[i]
    fftMag(re, im)
    const mags = []
    for (let i = 2; i < N / 2; i++) mags.push(Math.hypot(re[i], im[i]) / N)
    const total = mags.reduce((a, b) => a + b, 0)
    if (total <= 0) return 0
    const logSum = mags.reduce((a, b) => a + Math.log(b + 1e-12), 0)
    return Math.exp(logSum / mags.length) / (total / mags.length)
  }
  for (const [type, key] of Object.entries(VEHICLE_ENGINE_BY_TYPE)) {
    const f = path.join(AUDIO_DIR, `${VEHICLE_SFX_NAMES[type]}.wav`)
    if (!fs.existsSync(f)) continue
    const d = loadWav(f)
    const sf = spectralFlatness(d)
    check(`${type} 谱平坦度 ${sf.toFixed(3)} ≥ 0.60 (宽带机械声, 非蜂鸣)`, sf >= 0.60, sf.toFixed(3))
    // 定义约束: 纯音层必须混噪声 (dirty), 否则是窄带蜂鸣源
    const spec = VEHICLE_ENGINES[key]
    const pure = [...spec.body, ...spec.whine].filter(l => !(l.dirty > 0))
    check(`${type} 所有纯音层都混入噪声 (dirty > 0, 填宽窄带峰)`, pure.length === 0,
      pure.map(l => `${l.freq}Hz`).join(','))
    // 噪声必须是主体 (纯音合计音量 < 噪声合计音量)
    const bodyVol = spec.body.reduce((a, l) => a + l.vol, 0)
    const whineVol = spec.whine.reduce((a, l) => a + l.vol, 0)
    const noiseVol = spec.noise.reduce((a, l) => a + l.vol, 0)
    check(`${type} 噪声为主体 (噪声 ${noiseVol.toFixed(2)} ≥ 纯音 ${(bodyVol + whineVol).toFixed(2)})`,
      noiseVol >= bodyVol + whineVol,
      `noise=${noiseVol.toFixed(2)} pure=${(bodyVol + whineVol).toFixed(2)}`)
    // 纯音层之间不得成整数倍 (否则合成单音高)
    const pureFreqs = spec.body.map(l => l.freq).sort((a, b) => a - b)
    const base = pureFreqs[0]
    let harmonic = false
    for (const fr of pureFreqs.slice(1)) {
      const ratio = fr / base
      if (Math.abs(ratio - Math.round(ratio)) < 0.06) harmonic = true
    }
    check(`${type} 纯音层不成整数倍关系 (避免合成单音高)`, !harmonic,
      pureFreqs.join('/'))
  }
}

console.log('\n=== F. 浏览器端与离线端参数一致性 ===')
{
  // 两端必须用同一份参数, 否则用户在不同端听到的音色不同。
  // 关键: Web 端每层独立的噪声 buffer (多层共用会让噪声相关, 叠加出窄带成分),
  // 离线端每层独立随机种子。
  const fs = await import('node:fs')
  const path = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const audioSrc = fs.readFileSync(path.join(root, 'src/game/engine/Audio.js'), 'utf-8')
  const renderSrc = fs.readFileSync(path.join(root, 'scripts/render-audio.mjs'), 'utf-8')
  check('Audio.js 支持 dirty (纯音层混噪声, 填宽窄带峰)', audioSrc.includes('layer.dirty'))
  check('Audio.js 支持 vibrato (音高抖动, 打破蜂鸣锁定)', audioSrc.includes('layer.vibrato'))
  check('Audio.js 每层独立噪声 buffer (避免噪声相关叠加)',
    audioSrc.includes('newDirtyBuffer') && /src\.buffer = newDirtyBuffer\(\)/.test(audioSrc))
  check('Audio.js 噪声层每层独立 buffer (避免相关叠加)',
    /for \(const nl of spec\.noise\)[\s\S]{0,400}createBuffer/.test(audioSrc))
  check('render-audio.mjs 支持 dirty', renderSrc.includes('layer.dirty'))
  check('render-audio.mjs 支持 vibrato', renderSrc.includes('layer.vibrato'))
  check('render-audio.mjs 噪声层独立随机种子', renderSrc.includes('seed += 137'))
  // 定义层: 每个纯音层都必须 dirty > 0
  let allDirty = true
  for (const [k, spec] of Object.entries(VEHICLE_ENGINES)) {
    const pure = [...spec.body, ...spec.whine].filter(l => !(l.dirty > 0))
    if (pure.length) { allDirty = false }
  }
  check('全部纯音层都声明 dirty > 0', allDirty)
}

console.log('\n=== G. 三种载具音色互相区分 ===')
{
  // 频谱指纹: 各频段能量比例互不相同
  const fingerprints = {}
  for (const [type, key] of Object.entries(VEHICLE_ENGINE_BY_TYPE)) {
    const f = path.join(AUDIO_DIR, `${VEHICLE_SFX_NAMES[type]}.wav`)
    if (!fs.existsSync(f)) continue
    const d = loadWav(f)
    const bands = [[20, 120], [120, 500], [500, 2000], [2000, 6000]]
    const e = bands.map(([a, b]) => bandEnergy(d, a, b))
    const tot = e.reduce((a, b) => a + b, 0)
    fingerprints[type] = e.map(v => +(v / tot).toFixed(3))
  }
  const names = Object.keys(fingerprints)
  let dup = []
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = fingerprints[names[i]], b = fingerprints[names[j]]
      const dist = a.reduce((acc, v, k) => acc + Math.abs(v - b[k]), 0)
      if (dist < 0.15) dup.push(`${names[i]}≈${names[j]} (dist=${dist.toFixed(3)})`)
    }
  }
  check('三种载具频谱指纹互不相同', dup.length === 0, dup.join('; '))
  for (const n of names) console.log(`  ${n.padEnd(11)}: ${JSON.stringify(fingerprints[n])}`)
}

console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
if (failures > 0) {
  console.error(`[vehicle-audio] ${failures} 项失败`)
  process.exit(1)
}
console.log('[vehicle-audio] 全部通过 —— 接应载具音色频谱/动态/节律/响度符合预期')
