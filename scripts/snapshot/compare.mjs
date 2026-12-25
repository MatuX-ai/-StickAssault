#!/usr/bin/env node
// 改造前 vs 改造后 对比工具
//
// 原理: 游戏逻辑层 (Game / Player / Enemy / ...) 完全不依赖平台实现细节,
//       因此用"同一份 src/game 代码 + 两套 platform 实现"跑同一输入脚本,
//       逐帧比对:
//         1. 游戏状态快照 (玩家/敌人/子弹/分数/摄像机...)
//         2. 逻辑坐标系下的绘制指令摘要 (排除变换类指令)
//
//   - legacy 平台层: scripts/snapshot/legacy/platform  (阶段 2E 原样复刻, CSS 缩放/旋转)
//   - current 平台层: src/platform                     (阶段 3A, Canvas 层视图变换)
//
// 用法: node scripts/snapshot/compare.mjs [--frames 240]

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')

const FRAMES_DEFAULT = 240

// ---------------------------------------------------------------- mock 环境
function makeCtx() {
  const ops = []
  let depth = 0, maxDepth = 0, underflow = 0
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  const stack = []
  const styles = {
    fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, globalAlpha: 1,
    font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic',
    lineCap: 'butt', lineJoin: 'miter', imageSmoothingEnabled: false
  }
  const ctx = {
    canvas: null,
    save() { depth++; if (depth > maxDepth) maxDepth = depth; stack.push({ ...m }); ops.push({ op: 'save' }) },
    restore() { depth--; if (depth < 0) underflow++; const p = stack.pop(); if (p) m = p; ops.push({ op: 'restore' }) },
    setTransform(a, b, c, d, e, f) { m = { a, b, c, d, e, f }; ops.push({ op: 'setTransform', a: [a, b, c, d, e, f] }) },
    translate(x, y) { m.e += m.a * x + m.c * y; m.f += m.b * x + m.d * y; ops.push({ op: 'translate', a: [x, y] }) },
    scale(x, y) { m.a *= x; m.b *= x; m.c *= y; m.d *= y; ops.push({ op: 'scale', a: [x, y] }) },
    rotate(angle) {
      const cos = Math.cos(angle), sin = Math.sin(angle)
      const { a, b, c, d, e, f } = m
      m.a = a * cos + c * sin; m.b = b * cos + d * sin
      m.c = c * cos - a * sin; m.d = d * cos - b * sin
      m.e = e; m.f = f
      ops.push({ op: 'rotate', a: [angle] })
    },
    transform(a, b, c, d, e, f) {
      m = {
        a: m.a * a + m.c * b, b: m.b * a + m.d * b,
        c: m.a * c + m.c * d, d: m.b * c + m.d * d,
        e: m.a * e + m.c * f + m.e, f: m.b * e + m.d * f + m.f
      }
      ops.push({ op: 'transform', a: [a, b, c, d, e, f] })
    },
    resetTransform() { m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; ops.push({ op: 'resetTransform' }) },
    beginPath() { ops.push({ op: 'beginPath' }) },
    closePath() { ops.push({ op: 'closePath' }) },
    moveTo(...a) { ops.push({ op: 'moveTo', a }) },
    lineTo(...a) { ops.push({ op: 'lineTo', a }) },
    quadraticCurveTo(...a) { ops.push({ op: 'quadraticCurveTo', a }) },
    bezierCurveTo(...a) { ops.push({ op: 'bezierCurveTo', a }) },
    rect(...a) { ops.push({ op: 'rect', a }) },
    arc(...a) { ops.push({ op: 'arc', a }) },
    arcTo(...a) { ops.push({ op: 'arcTo', a }) },
    fill() { ops.push({ op: 'fill' }) },
    stroke() { ops.push({ op: 'stroke' }) },
    clip() { ops.push({ op: 'clip' }) },
    fillRect(...a) { ops.push({ op: 'fillRect', a }) },
    strokeRect(...a) { ops.push({ op: 'strokeRect', a }) },
    clearRect(...a) { ops.push({ op: 'clearRect', a }) },
    fillText(...a) { ops.push({ op: 'fillText', a }) },
    strokeText(...a) { ops.push({ op: 'strokeText', a }) },
    drawImage(...a) { ops.push({ op: 'drawImage', a }) },
    createLinearGradient(...a) { ops.push({ op: 'createLinearGradient', a }); return { addColorStop() {} } },
    createRadialGradient(...a) { ops.push({ op: 'createRadialGradient', a }); return { addColorStop() {} } },
    measureText(t) { return { width: String(t).length * 6 } }
  }
  for (const key of Object.keys(styles)) {
    let value = styles[key]
    Object.defineProperty(ctx, key, {
      enumerable: true,
      get() { return value },
      set(v) { value = v; ops.push({ op: 'style', key, v: String(v) }) }
    })
  }
  return {
    ctx, ops,
    stats: () => ({ depth, maxDepth, underflow }),
    matrix: () => ({ ...m })
  }
}

function makeCanvas(width = 1024, height = 768) {
  const { ctx, ops, stats, matrix } = makeCtx()
  const listeners = new Map()
  const canvas = {
    width, height, style: {},
    _ops: ops, _stats: stats, _matrix: matrix,
    getContext() { return ctx },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type)
      if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1) }
    },
    dispatch(type, evt) { for (const fn of listeners.get(type) || []) fn(evt) },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: width, bottom: height, width, height }
    }
  }
  ctx.canvas = canvas
  return canvas
}

// 浏览器全局 mock (两套平台层共用)
const winListeners = new Map()
globalThis.window = {
  innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1,
  location: { search: '?touch=1' },
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, [])
    winListeners.get(type).push(fn)
  },
  removeEventListener(type, fn) {
    const arr = winListeners.get(type)
    if (arr) { const i = arr.indexOf(fn); if (i >= 0) arr.splice(i, 1) }
  },
  dispatch(type, evt) { for (const fn of winListeners.get(type) || []) fn(evt) }
}
globalThis.document = {
  hidden: false,
  addEventListener() {}, removeEventListener() {},
  createElement: () => makeCanvas()
}
globalThis.performance = {
  now: () => fakeClock
}
globalThis.requestAnimationFrame = () => 1
globalThis.cancelAnimationFrame = () => {}

// 确定性时钟: 激光/喷火闪烁使用 platform.now() (Sprites.js:678/704/729),
// 这是与真实时钟绑定的既有视觉抖动。若不固定, 两轮运行的墙钟时刻不同会导致
// alpha 数值不同, 掩盖真正的逻辑差异。此处提供可注入的确定性时钟。
let fakeClock = 0
globalThis.__setFakeClock = (v) => { fakeClock = v }
globalThis.__advanceClock = (v) => { fakeClock += v }

// 固定随机种子
let seed = 20240601
Math.random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

// ---------------------------------------------------------------- 输入脚本
const INPUT_SCRIPT = [
  [1, 'Enter', true], [2, 'Enter', false],
  [10, 'ArrowRight', true],
  [30, 'x', true], [33, 'x', false],
  [40, 'z', true], [41, 'z', false],
  [60, 'ArrowRight', false],
  [70, 'ArrowUp', true],
  [80, 'x', true], [84, 'x', false],
  [100, 'ArrowUp', false],
  [110, 'ArrowRight', true],
  [130, 'c', true], [133, 'c', false],
  [140, 'ArrowRight', false],
  [150, 'ArrowLeft', true],
  [165, 'ArrowLeft', false],
  [170, 'ArrowDown', true],
  [175, 'ArrowDown', false],
  [180, 'z', true], [181, 'z', false],
  [200, 'x', true], [230, 'x', false]
]

function applyInput(frame) {
  for (const [f, key, down] of INPUT_SCRIPT) {
    if (f !== frame) continue
    globalThis.window.dispatch(down ? 'keydown' : 'keyup', { key, preventDefault() {} })
  }
}

// ---------------------------------------------------------------- 摘要
function round(n) { return Math.round(n * 1000) / 1000 }

function snapshotState(game) {
  const p = game.player
  return {
    frame: game.frame, state: game.state, score: game.score, level: game.currentLevel,
    cameraX: round(game.camera ? game.camera.x : 0), shake: game.shake, flash: game.flash,
    player: p ? {
      x: round(p.x), y: round(p.y), w: p.w, h: p.h, vx: round(p.vx), vy: round(p.vy),
      alive: p.alive, dir: p.dir, aim: p.aim, weapon: p.weapon, lives: p.lives,
      swimming: !!p.swimming, invuln: p.invuln, deathTimer: p.deathTimer
    } : null,
    enemies: game.enemies.map(e => ({ t: e.type, x: round(e.x), y: round(e.y), alive: e.alive, hp: e.hp })),
    bullets: game.bullets.map(b => ({ t: b.type, x: round(b.x), y: round(b.y), dead: b.dead, from: !!b.fromPlayer })),
    powerUps: game.powerUps.map(x => ({ x: round(x.x), y: round(x.y), dead: x.dead, letter: x.letter })),
    explosions: game.explosions.map(e => ({ dead: e.dead, frame: e.frame })),
    bubbles: game.bubbles.length
  }
}

const TRANSFORM_OPS = new Set(['save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'transform', 'resetTransform'])
function digestOps(ops) {
  const keep = ops.filter(o => !TRANSFORM_OPS.has(o.op))
  return { count: keep.length, hash: crypto.createHash('sha256').update(JSON.stringify(keep)).digest('hex').slice(0, 32) }
}

// ---------------------------------------------------------------- 运行一轮
// 关键: 两轮使用"同一份 src/game 代码"与"同一个平台注册表 (src/platform/index.js)",
//       只切换注册的适配器 —— 因此对比结果只反映平台层差异, 不受代码副本影响。
async function runVariant(label, adapterModule, frames) {
  const { Game } = await import('../../src/game/engine/Game.js')
  const platform = (await import('../../src/platform/index.js')).default
  platform.registerPlatform('web', adapterModule)
  platform.selectPlatform('web')

  // 每轮重置随机种子与时钟, 保证两轮面对完全相同的随机序列与时间序列
  seed = 20240601
  fakeClock = 0

  const canvas = makeCanvas(1024, 768)
  const game = new Game(canvas)
  game.start()

  const framesOut = []
  for (let f = 1; f <= frames; f++) {
    // 逻辑帧固定 1/60 秒, 与真实 raf 时序无关
    fakeClock += 1000 / 60
    applyInput(f)
    canvas._ops.length = 0
    game.update()
    game.render()
    const state = snapshotState(game)
    const digest = digestOps(canvas._ops)
    const keep = canvas._ops.filter(o => !TRANSFORM_OPS.has(o.op))
    framesOut.push({
      frame: f, state, ops: digest.count, opsHash: digest.hash,
      // 调试用: 保留原始指令序列 (仅 DEEP 模式), 便于定位首个差异指令
      raw: process.env.DEEP ? keep : null
    })
  }

  // 收尾: 释放输入监听 (避免两轮之间互相干扰), 并清空全局监听表
  game.stop()
  winListeners.clear()

  return {
    label,
    frames: framesOut,
    balance: canvas._stats(),
    finalMatrix: canvas._matrix(),
    stateHash: crypto.createHash('sha256').update(JSON.stringify(framesOut.map(x => x.state))).digest('hex').slice(0, 32),
    opsHash: crypto.createHash('sha256').update(JSON.stringify(framesOut.map(x => x.opsHash))).digest('hex').slice(0, 32)
  }
}

async function main() {
  const args = process.argv.slice(2)
  const frameArgIndex = args.indexOf('--frames')
  const FRAMES = frameArgIndex >= 0 ? parseInt(args[frameArgIndex + 1], 10) : FRAMES_DEFAULT

  const legacyAdapter = await import('./legacy/platform/web.js')
  const currentAdapter = await import('../../src/platform/web.js')

  const legacy = await runVariant('legacy-2E', legacyAdapter, FRAMES)
  const current = await runVariant('current-3A', currentAdapter, FRAMES)

  const diffs = []
  if (legacy.stateHash !== current.stateHash) {
    for (let i = 0; i < Math.max(legacy.frames.length, current.frames.length); i++) {
      const a = legacy.frames[i], b = current.frames[i]
      if (!a || !b) { diffs.push(`帧数不同: ${legacy.frames.length} vs ${current.frames.length}`); break }
      if (JSON.stringify(a.state) !== JSON.stringify(b.state)) {
        diffs.push(`帧 ${a.frame} 状态不同`)
        diffs.push(`  legacy : ${JSON.stringify(a.state)}`)
        diffs.push(`  current: ${JSON.stringify(b.state)}`)
        break
      }
    }
  }
  if (legacy.opsHash !== current.opsHash) {
    for (let i = 0; i < Math.max(legacy.frames.length, current.frames.length); i++) {
      const a = legacy.frames[i], b = current.frames[i]
      if (!a || !b) break
      if (a.ops !== b.ops) {
        diffs.push(`帧 ${a.frame} 绘制指令数不同: legacy=${a.ops} current=${b.ops}`)
        break
      }
      if (a.opsHash !== b.opsHash) {
        diffs.push(`帧 ${a.frame} 绘制指令内容不同 (指令数相同 ${a.ops})`)
        break
      }
    }
  }

  // 深度定位: 逐条指令比对第一处不同的帧
  if (process.env.DEEP) {
    for (let i = 0; i < legacy.frames.length; i++) {
      if (legacy.frames[i].opsHash === current.frames[i].opsHash) continue
      const a = legacy.frames[i].raw || []
      const b = current.frames[i].raw || []
      console.error(`\n[deep] 首差异帧 ${legacy.frames[i].frame} (legacy ${a.length} 条 / current ${b.length} 条)`)
      let shown = 0
      for (let k = 0; k < Math.max(a.length, b.length) && shown < 12; k++) {
        const sa = JSON.stringify(a[k])
        const sb = JSON.stringify(b[k])
        if (sa !== sb) {
          console.error(`  [${k}] legacy : ${sa}`)
          console.error(`  [${k}] current: ${sb}`)
          // 打印上下文, 用于识别是哪个绘制函数
          const from = Math.max(0, k - 6)
          console.error(`  --- legacy 上下文 [${from}..${k}] ---`)
          for (let j = from; j <= k; j++) console.error(`     [${j}] ${JSON.stringify(a[j])}`)
          console.error(`  --- current 上下文 [${from}..${k}] ---`)
          for (let j = from; j <= k; j++) console.error(`     [${j}] ${JSON.stringify(b[j])}`)
          shown++
        }
      }
      break
    }
  }

  console.log('=== 改造前 (2E) vs 改造后 (3A) ===')
  console.log(`frames           : ${FRAMES}`)
  console.log(`legacy stateHash : ${legacy.stateHash}`)
  console.log(`current stateHash: ${current.stateHash}`)
  console.log(`legacy opsHash   : ${legacy.opsHash}`)
  console.log(`current opsHash  : ${current.opsHash}`)
  console.log(`legacy balance   : ${JSON.stringify(legacy.balance)}`)
  console.log(`current balance  : ${JSON.stringify(current.balance)}`)
  console.log(`current matrix   : ${JSON.stringify(current.finalMatrix)}`)

  if (diffs.length) {
    console.error('\n[compare] 差异:')
    for (const d of diffs) console.error('  ' + d)
    process.exit(1)
  }
  console.log('\n[compare] 通过: 游戏逻辑与逻辑坐标绘制指令完全一致')
}

main().catch((e) => { console.error(e); process.exit(1) })
