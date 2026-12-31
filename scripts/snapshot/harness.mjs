#!/usr/bin/env node
// 确定性快照测试台 (共享 harness)
//
// 目的: 让 snapshot.mjs (视图变换回归) 与 check-collision-equivalence.mjs
//       (视觉改造的碰撞等价证明) 共用同一套 mock 环境与输入脚本,
//       避免两份 mock 漂移导致"假等价"。
//
// 关键点:
//   1. 固定随机种子 (LCG) + 固定时钟 (每逻辑帧 1/60 秒) -> 逐帧可复现
//   2. 输入脚本固定 -> 同一份输入脚本必然产生同一串游戏状态
//   3. 状态摘要与绘制摘要在此分离: 碰撞等价只看状态, 视觉改造允许绘制指令变化

import crypto from 'node:crypto'

// ---------------------------------------------------------------- mock 环境
export function makeCtx() {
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
      m.d = d * cos + b * sin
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
    ctx,
    ops,
    stats: () => ({ depth, maxDepth, underflow }),
    matrix: () => ({ ...m })
  }
}

export function makeCanvas(width = 1024, height = 768) {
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

export function installBrowserMock() {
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
  globalThis.__winListeners = winListeners
  return winListeners
}

// 固定随机种子 (LCG), 保证气泡粒子/震屏等 Math.random 分支可复现
export function installDeterministicRandom(seed = 20240601) {
  let s = seed
  Math.random = () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
  return () => s
}

// 确定性时钟: 激光/喷火闪烁使用 platform.now() (Sprites.js), 与真实墙钟绑定。
// 快照必须可复现, 因此固定时钟 (每逻辑帧推进 1/60 秒)。
export function installDeterministicClock() {
  let fakeClock = 0
  globalThis.performance = { now: () => fakeClock }
  return {
    advance: (ms = 1000 / 60) => { fakeClock += ms; return fakeClock },
    get: () => fakeClock
  }
}

// ---------------------------------------------------------------- 输入脚本
// [frame, key, isDown]  (frame 从 1 开始)
//
// 注意: 'c' 键现在是**投掷手雷** (新增功能), 因此第 130 帧改用 'v'
//       (另一个手雷键) —— 若沿用 'c', 每次快照都会多出一颗手雷实体,
//       状态摘要随功能变动而漂移, 就失去了"同一份输入 -> 同一份状态"的性质。
export const INPUT_SCRIPT = [
  [1, 'Enter', true], [2, 'Enter', false],
  [10, 'ArrowRight', true],
  [30, 'x', true], [33, 'x', false],
  [40, 'z', true], [41, 'z', false],
  [60, 'ArrowRight', false],
  [70, 'ArrowUp', true],
  [80, 'x', true], [84, 'x', false],
  [100, 'ArrowUp', false],
  [110, 'ArrowRight', true],
  [130, 'v', true], [133, 'v', false],
  [140, 'ArrowRight', false],
  [150, 'ArrowLeft', true],
  [165, 'ArrowLeft', false],
  [170, 'ArrowDown', true],
  [175, 'ArrowDown', false],
  [180, 'z', true], [181, 'z', false],
  [200, 'x', true], [230, 'x', false]
]

export function applyInput(frame) {
  for (const [f, key, down] of INPUT_SCRIPT) {
    if (f !== frame) continue
    globalThis.window.dispatch(down ? 'keydown' : 'keyup', {
      key,
      preventDefault() {}
    })
  }
}

// ---------------------------------------------------------------- 状态摘要
export function round(n) {
  return Math.round(n * 1000) / 1000
}

export function snapshotState(game) {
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
export const TRANSFORM_OPS = new Set(['save', 'restore', 'translate', 'scale', 'rotate', 'setTransform', 'transform', 'resetTransform'])

export function digestOps(ops) {
  const keep = ops.filter(o => !TRANSFORM_OPS.has(o.op))
  return { count: keep.length, hash: hashPayload(keep) }
}

export function hashPayload(payload) {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32)
}

// ---------------------------------------------------------------- 运行一轮
// 返回每一帧的状态摘要 + 绘制摘要 (供两类回归各自取用)
export async function runDeterministicRun(frames = 240) {
  const { Game } = await import('../../src/game/engine/Game.js')
  const platform = (await import('../../src/platform/index.js')).default
  const webAdapter = await import('../../src/platform/web.js')
  platform.registerPlatform('web', webAdapter)
  platform.selectPlatform('web')

  const clock = installDeterministicClock()
  installDeterministicRandom()

  const canvas = makeCanvas(1024, 768)
  const game = new Game(canvas)
  game.start()

  const framesOut = []
  for (let f = 1; f <= frames; f++) {
    clock.advance()
    applyInput(f)
    canvas._ops.length = 0
    game.update()
    game.render()
    framesOut.push({
      frame: f,
      state: snapshotState(game),
      ops: digestOps(canvas._ops)
    })
  }

  game.stop()
  if (globalThis.__winListeners) globalThis.__winListeners.clear()

  return {
    frames: framesOut,
    balance: canvas._stats(),
    finalMatrix: canvas._matrix(),
    stateHash: hashPayload(framesOut.map(x => x.state)),
    opsHash: hashPayload(framesOut.map(x => x.ops.hash))
  }
}
