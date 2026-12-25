#!/usr/bin/env node
// 确定性快照工具
//
// 目的: 在不依赖浏览器/小游戏的 Node 环境下跑通完整游戏逻辑, 用固定输入脚本 +
// 固定随机种子产出可复现的状态/绘制摘要, 用于证明"视图变换改造前后游戏逻辑一致"。
//
// 用法:
//   node scripts/snapshot.mjs --write            生成/覆盖基线 (scripts/snapshot/baseline.json)
//   node scripts/snapshot.mjs --check            与基线比对, 不一致时 exit 1
//   node scripts/snapshot.mjs --write <file>     指定基线文件
//   node scripts/snapshot.mjs --check <file>     指定基线文件
//   node scripts/snapshot.mjs --frames 240       覆盖帧数 (默认 240)

import fs from 'node:fs'
import path from 'node:path'
import cryptoMod from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

const FRAMES_DEFAULT = 240

// ---------------------------------------------------------------- mock 环境
function makeCtx() {
  const ops = []
  // 运行时 save/restore 配平跟踪: 用于证明视图变换写入 ctx 后变换栈没有被破坏
  let depth = 0
  let maxDepth = 0
  let underflow = 0
  // 变换矩阵跟踪 (a,b,c,d,e,f): 用于校验视图变换确实生效且整帧保持
  let m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
  const stack = []
  const styles = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    imageSmoothingEnabled: false
  }
  const ctx = {
    canvas: null,
    // 变换类操作单独记录, 不参与摘要 (视图变换改造会改变它们)
    save() {
      depth++; if (depth > maxDepth) maxDepth = depth
      stack.push({ ...m })
      ops.push({ op: 'save' })
    },
    restore() {
      depth--; if (depth < 0) underflow++
      const prev = stack.pop()
      if (prev) m = prev
      ops.push({ op: 'restore' })
    },
    setTransform(a, b, c, d, e, f) {
      m = { a, b, c, d, e, f }
      ops.push({ op: 'setTransform', a: [a, b, c, d, e, f] })
    },
    translate(x, y) {
      m.e += m.a * x + m.c * y
      m.f += m.b * x + m.d * y
      ops.push({ op: 'translate', a: [x, y] })
    },
    scale(x, y) {
      m.a *= x; m.b *= x; m.c *= y; m.d *= y
      ops.push({ op: 'scale', a: [x, y] })
    },
    rotate(angle) {
      const cos = Math.cos(angle), sin = Math.sin(angle)
      const { a, b, c, d, e, f } = m
      m.a = a * cos + c * sin
      m.b = b * cos + d * sin
      m.c = c * cos - a * sin
      m.d = d * cos - b * sin
      m.e = e; m.f = f
      ops.push({ op: 'rotate', a: [angle] })
    },
    transform(a, b, c, d, e, f) {
      m = {
        a: m.a * a + m.c * b,
        b: m.b * a + m.d * b,
        c: m.a * c + m.c * d,
        d: m.b * c + m.d * d,
        e: m.a * e + m.c * f + m.e,
        f: m.b * e + m.d * f + m.f
      }
      ops.push({ op: 'transform', a: [a, b, c, d, e, f] })
    },
    resetTransform() {
      m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
      ops.push({ op: 'resetTransform' })
    },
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
    ctx,
    ops,
    stats: () => ({ depth, maxDepth, underflow }),
    matrix: () => ({ ...m })
  }
}

function makeCanvas(width = 1024, height = 768) {
  const { ctx, ops, stats, matrix } = makeCtx()
  const listeners = new Map()
  const canvas = {
    width,
    height,
    style: {},
    _ops: ops,
    _stats: stats,
    _matrix: matrix,
    getContext() { return ctx },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    removeEventListener(type, fn) {
      const arr = listeners.get(type)
      if (arr) {
        const i = arr.indexOf(fn)
        if (i >= 0) arr.splice(i, 1)
      }
    },
    dispatch(type, evt) {
      for (const fn of listeners.get(type) || []) fn(evt)
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, right: width, bottom: height, width, height }
    }
  }
  ctx.canvas = canvas
  return canvas
}

const winListeners = new Map()
globalThis.window = {
  innerWidth: 1024,
  innerHeight: 768,
  devicePixelRatio: 1,
  location: { search: '?touch=1' },
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, [])
    winListeners.get(type).push(fn)
  },
  removeEventListener(type, fn) {
    const arr = winListeners.get(type)
    if (arr) {
      const i = arr.indexOf(fn)
      if (i >= 0) arr.splice(i, 1)
    }
  },
  dispatch(type, evt) {
    for (const fn of winListeners.get(type) || []) fn(evt)
  }
}
globalThis.document = {
  hidden: false,
  addEventListener() {},
  removeEventListener() {},
  createElement: () => makeCanvas()
}
globalThis.requestAnimationFrame = () => 1
globalThis.cancelAnimationFrame = () => {}

// 确定性时钟: 激光/喷火闪烁使用 platform.now() (Sprites.js), 与真实墙钟绑定。
// 快照必须可复现, 因此固定时钟 (每逻辑帧推进 1/60 秒)。
let fakeClock = 0
globalThis.performance = { now: () => fakeClock }

// 固定随机种子 (LCG), 保证气泡粒子/震屏等 Math.random 分支可复现
let seed = 20240601
const realRandom = Math.random
Math.random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

// ---------------------------------------------------------------- 输入脚本
// [frame, key, isDown]  (frame 从 1 开始)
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
    globalThis.window.dispatch(down ? 'keydown' : 'keyup', {
      key,
      preventDefault() {}
    })
  }
}

// ---------------------------------------------------------------- 状态摘要
function round(n) {
  return Math.round(n * 1000) / 1000
}

function snapshotState(game) {
  const p = game.player
  return {
    frame: game.frame,
    state: game.state,
    score: game.score,
    level: game.currentLevel,
    cameraX: round(game.camera ? game.camera.x : 0),
    shake: game.shake,
    flash: game.flash,
    player: p ? {
      x: round(p.x), y: round(p.y), w: p.w, h: p.h,
      vx: round(p.vx), vy: round(p.vy),
      alive: p.alive, dir: p.dir, aim: p.aim,
      weapon: p.weapon, lives: p.lives,
      swimming: !!p.swimming, invuln: p.invuln,
      deathTimer: p.deathTimer
    } : null,
    enemies: game.enemies.map(e => ({
      t: e.type, x: round(e.x), y: round(e.y), alive: e.alive, hp: e.hp
    })),
    bullets: game.bullets.map(b => ({
      t: b.type, x: round(b.x), y: round(b.y), dead: b.dead, from: !!b.fromPlayer
    })),
    powerUps: game.powerUps.map(p2 => ({ x: round(p2.x), y: round(p2.y), dead: p2.dead, letter: p2.letter })),
    explosions: game.explosions.map(e => ({ dead: e.dead, frame: e.frame })),
    bubbles: game.bubbles.length
  }
}

// 绘制摘要: 只统计逻辑坐标系下的绘制指令 (变换类指令被排除)
const TRANSFORM_OPS = new Set(['save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'transform', 'resetTransform'])
function digestOps(ops) {
  const keep = ops.filter(o => !TRANSFORM_OPS.has(o.op))
  return { count: keep.length, hash: hashPayload(keep) }
}

// ---------------------------------------------------------------- 主流程
async function main() {
  const args = process.argv.slice(2)
  const mode = args.find(a => a === '--write' || a === '--check') || '--check'
  const fileArg = args.find(a => a.endsWith('.json'))
  const frameArgIndex = args.indexOf('--frames')
  const FRAMES = frameArgIndex >= 0 ? parseInt(args[frameArgIndex + 1], 10) : FRAMES_DEFAULT
  const baselineFile = fileArg
    ? path.resolve(ROOT, fileArg)
    : path.resolve(ROOT, 'scripts/snapshot/baseline.json')

  const { Game } = await import('../src/game/engine/Game.js')
  const platform = (await import('../src/platform/index.js')).default
  const webAdapter = await import('../src/platform/web.js')
  platform.registerPlatform('web', webAdapter)
  platform.selectPlatform('web')

  const canvas = makeCanvas(1024, 768)
  const game = new Game(canvas)
  game.start()

  const checkpoints = []
  let lastDigest = null
  for (let f = 1; f <= FRAMES; f++) {
    fakeClock += 1000 / 60
    applyInput(f)
    canvas._ops.length = 0
    game.update()
    game.render()
    const state = snapshotState(game)
    const digest = digestOps(canvas._ops)
    lastDigest = { state, ops: digest.count, opsHash: digest.hash }
    if (f % 30 === 0 || f === FRAMES) {
      checkpoints.push({ frame: f, state, ops: digest.count, opsHash: digest.hash })
    }
  }

  // 指针反向映射校验: 把"开始按钮"逻辑坐标换算成屏幕坐标再点回去, 应能开始游戏
  const canvas2 = makeCanvas(1024, 768)
  const game2 = new Game(canvas2)
  game2.start()
  const pointerCheck = runPointerCheck(game2, canvas2)
  const balance = canvas._stats()

  const payload = {
    meta: {
      frames: FRAMES,
      screen: { width: 1024, height: 768, dpr: 1 },
      seed: 20240601,
      inputScript: INPUT_SCRIPT.map(([f, k, d]) => `${f}:${k}:${d ? 1 : 0}`).join(',')
    },
    final: lastDigest.state,
    opsCount: lastDigest.ops,
    checkpoints,
    pointerCheck,
    // save/restore 配平: 视图变换写入 ctx 后, 每帧绘制结束栈深度必须回到 0
    balance,
    // 帧末变换矩阵: 若视图变换被绘制代码意外弹出/覆盖, 这里会暴露
    finalMatrix: canvas._matrix()
  }
  payload.hash = hashPayload(payload)

  if (mode === '--write') {
    fs.mkdirSync(path.dirname(baselineFile), { recursive: true })
    fs.writeFileSync(baselineFile, JSON.stringify(payload, null, 2) + '\n', 'utf8')
    console.log(`[snapshot] 基线已写入: ${path.relative(ROOT, baselineFile)}`)
    console.log(`[snapshot] hash=${payload.hash} ops=${payload.opsCount} frames=${FRAMES}`)
    return
  }

  if (!fs.existsSync(baselineFile)) {
    console.error(`[snapshot] 基线文件不存在: ${path.relative(ROOT, baselineFile)} (先执行 --write)`)
    process.exit(1)
  }
  const baseline = JSON.parse(fs.readFileSync(baselineFile, 'utf8'))
  const diffs = []
  if (baseline.hash !== payload.hash) {
    diffs.push(`hash 不一致: baseline=${baseline.hash} current=${payload.hash}`)
    const bs = baseline.checkpoints || []
    for (let i = 0; i < Math.max(bs.length, payload.checkpoints.length); i++) {
      const a = bs[i], b = payload.checkpoints[i]
      if (!a || !b) { diffs.push(`检查点数量不同: ${bs.length} vs ${payload.checkpoints.length}`); break }
      if (a.frame !== b.frame) { diffs.push(`检查点帧号不同: ${a.frame} vs ${b.frame}`); break }
      if (JSON.stringify(a.state) !== JSON.stringify(b.state)) {
        diffs.push(`帧 ${a.frame} 状态不一致`)
        diffs.push(`  baseline: ${JSON.stringify(a.state)}`)
        diffs.push(`  current : ${JSON.stringify(b.state)}`)
        break
      }
      if (a.ops !== b.ops) {
        diffs.push(`帧 ${a.frame} 绘制指令数不一致: ${a.ops} vs ${b.ops}`)
        break
      }
    }
  }
  if (diffs.length) {
    console.error('[snapshot] 校验失败:')
    for (const d of diffs) console.error('  ' + d)
    process.exit(1)
  }
  console.log(`[snapshot] 校验通过: hash=${payload.hash} ops=${payload.opsCount} frames=${FRAMES}`)
  console.log(`[snapshot] 指针映射: ${JSON.stringify(pointerCheck)}`)
  console.log(`[snapshot] save/restore 配平: ${JSON.stringify(balance)}`)
}

function runPointerCheck(game, canvas) {
  // 逻辑坐标 (256, 170) = 菜单"开始"按钮中心
  const logical = { x: 256, y: 170 }
  const rect = canvas.getBoundingClientRect()
  const ratio = rect.width / (rect.height || 1)
  const rotated = Math.abs(ratio - 512 / 288) > Math.abs(ratio - 288 / 512)
  const screen = rotated
    ? { x: rect.right - logical.y * (rect.width / 288), y: rect.top + logical.x * (rect.height / 512) }
    : { x: rect.left + logical.x * (rect.width / 512), y: rect.top + logical.y * (rect.height / 288) }
  canvas.dispatch('pointerdown', {
    clientX: screen.x, clientY: screen.y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}
  })
  canvas.dispatch('pointerup', {
    clientX: screen.x, clientY: screen.y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}
  })
  return {
    screenTarget: { x: Math.round(screen.x * 1000) / 1000, y: Math.round(screen.y * 1000) / 1000 },
    stateAfterClick: game.state,
    hitStart: game.state === 'playing'
  }
}

function hashPayload(payload) {
  return cryptoMod.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
