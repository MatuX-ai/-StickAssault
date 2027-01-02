#!/usr/bin/env node
// 跳跃空翻流程验证 (阶段 3A 后续)
// 在 Node 中用 mock 环境跑真实 Player/Game, 验证:
//   1. 起跳 -> 蜷身旋转 -> 落地复位 的完整生命周期
//   2. 空翻期间子弹沿旋转后的枪口方向射出
//   3. 落地后空翻状态被正确清除 (不残留)
//
// 用法: node scripts/check-flip.mjs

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

// --- mock 浏览器环境 (供 platform/web.js 使用) ---
globalThis.window = {
  innerWidth: 1024, innerHeight: 768, devicePixelRatio: 1,
  location: { search: '' },
  addEventListener() {}, removeEventListener() {}
}
globalThis.document = {
  hidden: false, addEventListener() {}, removeEventListener() {},
  createElement: () => ({ getContext: () => null, style: {} })
}
globalThis.requestAnimationFrame = () => 1
globalThis.cancelAnimationFrame = () => {}
globalThis.performance = { now: () => fakeClock }
let fakeClock = 0

function makeCtx() {
  const noop = () => {}
  return {
    canvas: null, save: noop, restore: noop, translate: noop, scale: noop, rotate: noop,
    setTransform: noop, transform: noop, resetTransform: noop, beginPath: noop,
    closePath: noop, moveTo: noop, lineTo: noop, quadraticCurveTo: noop,
    bezierCurveTo: noop, arc: noop, arcTo: noop, fill: noop, stroke: noop,
    clip: noop, fillRect: noop, strokeRect: noop, clearRect: noop,
    fillText: noop, strokeText: noop, drawImage: noop,
    fillStyle: '', strokeStyle: '', lineWidth: 0, globalAlpha: 1, font: '',
    textAlign: '', textBaseline: '', lineCap: '', lineJoin: '',
    imageSmoothingEnabled: false,
    measureText: () => ({ width: 0 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop })
  }
}

const NOOP_AUDIO = new Proxy({}, { get: () => () => {} })

async function main() {
  const { Player } = await import('../src/game/entities/Player.js')
  const { Level } = await import('../src/game/engine/Level.js')
  const { getGunGeometry } = await import('../src/game/engine/Sprites.js')

  const level = Level.createLevel1()

  console.log('=== A. 跳跃空翻生命周期 ===')
  {
    const p = new Player(40, 150)
    // 先落地
    for (let i = 0; i < 60 && !p.onGround; i++) {
      p.update({ left: false, right: false, up: false, down: false, jump: false, shoot: false, start: false, swap: false }, level, NOOP_AUDIO, () => {})
    }
    check('角色先落到地面', p.onGround === true, `y=${p.y}`)

    // 按下跳跃 (第 1 帧 jumpPressed=true)
    const input = { left: false, right: false, up: false, down: false, jump: true, jumpPressed: true, shoot: false, start: false, swap: false }
    p.update(input, level, NOOP_AUDIO, () => {})
    check('起跳后进入空翻状态', p.somersaulting === true)
    check('起跳后离开地面', p.onGround === false, `vy=${p.vy.toFixed(2)}`)

    // 空中若干帧: 角度应持续增大, 且仍在空翻
    const angles = []
    let airborneFrames = 0
    for (let i = 0; i < 40; i++) {
      input.jumpPressed = false
      input.jump = false
      p.update(input, level, NOOP_AUDIO, () => {})
      if (!p.onGround) airborneFrames++
      angles.push(+p.flipAngle.toFixed(3))
      if (p.onGround && i > 2) break
    }
    check(`空中持续旋转 (${airborneFrames} 帧离地)`, airborneFrames >= 10, `${airborneFrames}`)
    const rising = angles.filter((a, i) => i > 0 && a > angles[i - 1]).length
    check('旋转角持续递增', rising >= angles.length - 2, `${rising}/${angles.length - 1} 帧递增`)
    console.log(`  旋转角序列: ${angles.slice(0, 12).join(', ')} ...`)
    check('落地后空翻状态复位', p.somersaulting === false, `somersaulting=${p.somersaulting}`)
    check('落地后旋转角归零', p.flipAngle === 0, `flipAngle=${p.flipAngle}`)
  }

  console.log('\n=== A2. 一次跳跃正好转满 360° ===')
  {
    const { FLIP_SPEED } = await import('../src/game/constants.js')
    const p = new Player(40, 150)
    for (let i = 0; i < 60 && !p.onGround; i++) {
      p.update({ left: false, right: false, up: false, down: false, jump: false, shoot: false }, level, NOOP_AUDIO, () => {})
    }
    const input = { left: false, right: false, up: false, down: false, jump: true, jumpPressed: true, shoot: false }
    p.update(input, level, NOOP_AUDIO, () => {})
    let maxAngle = 0
    let airFrames = 0
    for (let i = 0; i < 60; i++) {
      input.jumpPressed = false
      input.jump = false
      p.update(input, level, NOOP_AUDIO, () => {})
      if (!p.onGround) { airFrames++; maxAngle = Math.max(maxAngle, p.flipAngle) }
      if (p.onGround && i > 2) break
    }
    const turns = maxAngle / (Math.PI * 2)
    console.log(`  滞空 ${airFrames} 帧, 累计旋转 ${(turns * 360).toFixed(0)}°`)
    check(`一次跳跃转满 360° (实测 ${(turns * 360).toFixed(0)}°)`, turns >= 0.92 && turns <= 1.08,
      `${turns.toFixed(3)} 圈`)
    check(`角速度与 32 帧滞空匹配 (每帧 ${FLIP_SPEED.toFixed(4)} rad)`, FLIP_SPEED > 0.19 && FLIP_SPEED < 0.21,
      FLIP_SPEED.toFixed(4))
  }

  console.log('\n=== B. 空翻期间子弹方向由 aim 决定, 不随身体旋转 ===')
  {
    const p = new Player(100, 150)
    p.somersaulting = true
    p.flipStarted = true
    p.state = 'jump'
    p.pickWeapon('N') // 单发普通弹
    const samples = []
    for (const deg of [0, 45, 90, 180, 270]) {
      p.flipAngle = (deg * Math.PI) / 180
      p.pickWeapon('N')
      let sp = null
      p.fire(level, NOOP_AUDIO, (x, y, vx, vy) => { if (!sp) sp = { x, y, vx, vy } })
      const g = getGunGeometry(p.x, p.y, p.w, p.h, p.dir, 'jump', p.aim, p.frame, null)
      const gunAngle = Math.atan2(g.aimDy, g.aimDx)
      const bulletAngle = Math.atan2(sp.vy, sp.vx)
      let d = Math.abs(gunAngle - bulletAngle)
      if (d > Math.PI) d = Math.abs(d - Math.PI * 2)
      samples.push({ deg, gunAngle, bulletAngle, d, muzzle: { x: g.muzzleX, y: g.muzzleY }, b: sp })
    }
    console.log('  旋转角 | 枪口方向 | 子弹方向 | 角度差 | 枪口坐标 | 子弹起点')
    for (const s of samples) {
      const gd = (s.gunAngle * 180 / Math.PI).toFixed(1)
      const bd = (s.bulletAngle * 180 / Math.PI).toFixed(1)
      console.log(`  ${String(s.deg).padStart(5)}° | ${gd.padStart(6)}° | ${bd.padStart(6)}° | ${s.d.toFixed(5)} | (${s.muzzle.x.toFixed(2)}, ${s.muzzle.y.toFixed(2)}) | (${(s.b.x + 2.5).toFixed(2)}, ${(s.b.y + 1.5).toFixed(2)})`)
    }
    const maxD = Math.max(...samples.map(s => s.d))
    check(`子弹方向 = 瞄准枪口方向 (最大角度差 ${(maxD * 180 / Math.PI).toFixed(4)}°)`, maxD < 0.01)
    // 子弹盒中心必须与枪口重合 (视觉上从枪口出现)
    const maxPos = Math.max(...samples.map(s => Math.hypot(s.b.x + 2.5 - s.muzzle.x, s.b.y + 1.5 - s.muzzle.y)))
    check(`子弹中心 = 瞄准枪口位置 (最大偏差 ${maxPos.toFixed(4)}px)`, maxPos < 0.01)
  }

  console.log('\n=== C. 落地后不残留空翻状态 ===')
  {
    const p = new Player(40, 150)
    const input = { left: false, right: false, up: false, down: false, jump: true, jumpPressed: true, shoot: false, start: false, swap: false }
    for (let i = 0; i < 60 && !p.onGround; i++) p.update({ ...input, jump: false, jumpPressed: false }, level, NOOP_AUDIO, () => {})
    p.update(input, level, NOOP_AUDIO, () => {})
    check('起跳后 somersaulting=true', p.somersaulting === true)
    for (let i = 0; i < 60; i++) p.update({ ...input, jump: false, jumpPressed: false }, level, NOOP_AUDIO, () => {})
    check('落地并静止后 somersaulting=false', p.somersaulting === false)
    check('落地后 flipStarted=false', p.flipStarted === false)
    check('落地后 flipAngle=0', p.flipAngle === 0)
    // 落地后再射击: 应使用常规枪口 (非空翻)
    p.pickWeapon('N')
    let sp = null
    p.fire(level, NOOP_AUDIO, (x, y, vx, vy) => { sp = { x, y, vx, vy } })
    const g = getGunGeometry(p.x, p.y, p.w, p.h, p.dir, p.state, p.aim, p.frame, null)
    const posErr = Math.hypot(sp.x + 2.5 - g.muzzleX, sp.y + 1.5 - g.muzzleY)
    check(`落地后子弹回到常规枪口 (偏差 ${posErr.toFixed(4)}px)`, posErr < 0.01)
  }

  console.log('\n=== D. 全 10 关跨沟跳距 (3 格沟留 ≥ 1 格余量) ===')
  {
    const { PLAYER_W } = await import('../src/game/constants.js')
    const idle = { left: false, right: false, up: false, down: false, jump: false, jumpPressed: false, shoot: false, start: false, swap: false }
    let minDist = Infinity, minMargin = Infinity
    for (let n = 1; n <= 10; n++) {
      const lv = Level.createLevel(n)
      let gap = null
      for (let c = 0; c < lv.cols; c++) {
        const t = lv.tiles[13][c]
        if (!lv.isSolid(t) && t !== 0) {
          let w = 0
          while (c + w < lv.cols && !lv.isSolid(lv.tiles[13][c + w]) && lv.tiles[13][c + w] !== 0) w++
          gap = { start: c, width: w }
          break
        }
      }
      check(`L${n} 存在 3 格致命沟`, !!gap && gap.width === 3, gap && `${gap.width}`)
      if (!gap) continue
      const p = new Player(gap.start * 16 - PLAYER_W, 186)
      for (let i = 0; i < 20 && !p.onGround; i++) p.update(idle, lv, NOOP_AUDIO, () => {})
      const x0 = p.x
      p.update({ ...idle, right: true, jump: true, jumpPressed: true }, lv, NOOP_AUDIO, () => {})
      for (let i = 0; i < 60; i++) {
        p.update({ ...idle, right: true }, lv, NOOP_AUDIO, () => {})
        if (p.onGround || !p.alive) break
      }
      const dist = p.x - x0
      const margin = p.x + PLAYER_W - (gap.start + gap.width) * 16
      minDist = Math.min(minDist, dist)
      minMargin = Math.min(minMargin, margin)
      check(`L${n} 跑跳跨沟存活 (跳距 ${dist.toFixed(1)}px, 落地余量 ${margin.toFixed(1)}px)`,
        p.alive && p.onGround && dist >= 64 && margin >= 16, `${dist.toFixed(1)}/${margin.toFixed(1)} alive=${p.alive}`)
    }
    check(`全关最小跳距 ≥ 64px (4 格)`, minDist >= 64, `${minDist.toFixed(1)}`)
    check(`全关最小落地余量 ≥ 16px (1 格)`, minMargin >= 16, `${minMargin.toFixed(1)}`)
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-flip] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-flip] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
