#!/usr/bin/env node
// 枪口一致性检查 (阶段 3A 后续修正)
//
// 目的: 验证"子弹生成点"与"角色绘制出的枪口位置"是否一致。
//   - 枪口: 由 Sprites.drawPlayer 实际绘制的枪管末端 (从录制的绘制指令中提取)
//   - 子弹: 由 Player.fire() 传给 spawnBullet 的坐标
// 同时校验 getMuzzlePos() 的计算结果与实际绘制的枪管末端完全吻合 (防止两处公式漂移)。
//
// 用法: node scripts/check-muzzle.mjs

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

// ---------------------------------------------------------------- mock ctx
// 记录绘制指令, 用于提取"实际画出来的枪管末端"
function makeCtx() {
  const ops = []
  const styles = {
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, globalAlpha: 1,
    font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic',
    lineCap: 'butt', lineJoin: 'miter', imageSmoothingEnabled: false
  }
  const ctx = {
    save() { ops.push({ op: 'save' }) },
    restore() { ops.push({ op: 'restore' }) },
    translate(...a) { ops.push({ op: 'translate', a }) },
    scale(...a) { ops.push({ op: 'scale', a }) },
    rotate(...a) { ops.push({ op: 'rotate', a }) },
    setTransform(...a) { ops.push({ op: 'setTransform', a }) },
    transform(...a) { ops.push({ op: 'transform', a }) },
    resetTransform() { ops.push({ op: 'resetTransform' }) },
    beginPath() { ops.push({ op: 'beginPath' }) },
    closePath() { ops.push({ op: 'closePath' }) },
    moveTo(...a) { ops.push({ op: 'moveTo', a }) },
    lineTo(...a) { ops.push({ op: 'lineTo', a }) },
    quadraticCurveTo(...a) { ops.push({ op: 'quadraticCurveTo', a }) },
    bezierCurveTo(...a) { ops.push({ op: 'bezierCurveTo', a }) },
    arc(...a) { ops.push({ op: 'arc', a }) },
    arcTo(...a) { ops.push({ op: 'arcTo', a }) },
    rect(...a) { ops.push({ op: 'rect', a }) },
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
  return { ctx, ops }
}

// 从录制的指令中提取"实际绘制的枪管末端"(本地坐标, 未做镜像)
// 枪管绘制特征: strokeStyle = COLORS.playerHair (深色枪管, 与亮红实心主体区分),
// 随后 moveTo/lineTo/stroke; 枪管是最后一段同色描边 —— 取最后一段最稳妥。
function extractDrawnMuzzle(ops, playerColor) {
  const styleIdx = ops.findIndex(o => o.op === 'style' && o.key === 'strokeStyle' && o.v === playerColor)
  if (styleIdx < 0) return null
  let found = null
  for (let i = styleIdx + 1; i < ops.length; i++) {
    if (ops[i].op === 'moveTo') {
      const lt = ops[i + 1]
      if (lt && lt.op === 'lineTo') found = { x: lt.a[0], y: lt.a[1] }
    }
  }
  return found
}

const NOOP_AUDIO = new Proxy({}, { get: () => () => {} })

async function main() {
  const { drawPlayer, getMuzzlePos } = await import('../src/game/engine/Sprites.js')
  const { Player } = await import('../src/game/entities/Player.js')
  const { COLORS, PLAYER_W, PLAYER_H, PLAYER_H_CROUCH, PLAYER_H_PRONE } = await import('../src/game/constants.js')

  // getMuzzlePos 若尚未实现, 退回 2E 的枪口公式 (mx,my), 用于量化偏差
  const muzzleFn = getMuzzlePos || ((x, y, w, h, dir, state, aim) => {
    const cx = x + w / 2
    const footY = y + h
    const vh = h * 2
    const crouch = state === 'crouch'
    const verticalAim = aim === -1.1 || aim === 1.1
    const boxCy = y + (crouch ? 6 : 9)
    let mx, my
    if (aim === -1.1) { mx = cx - 1; my = y - 2 }
    else if (aim === 1.1) { mx = cx - 1; my = y + h }
    else if (aim === -0.75) { mx = dir > 0 ? x + w : x - 6; my = y + 2 }
    else if (aim === 0.75) { mx = dir > 0 ? x + w : x - 6; my = y + h - 4 }
    else { mx = dir > 0 ? x + w : x - 6; my = boxCy }
    return { x: mx, y: my }
  })

  const CASES = []
  for (const state of ['stand', 'run', 'jump', 'crouch', 'prone']) {
    for (const aim of [0, -1.1, 1.1, -0.75, 0.75]) {
      for (const dir of [1, -1]) {
        CASES.push({ state, aim, dir })
      }
    }
  }

  console.log('=== A. getMuzzlePos() 与实际绘制的枪管末端是否一致 ===')
  {
    let worst = 0
    let worstCase = null
    for (const c of CASES) {
      const x = 100
      const y = 180
      const h = c.state === 'crouch' ? PLAYER_H_CROUCH : c.state === 'prone' ? PLAYER_H_PRONE : PLAYER_H
      const { ctx, ops } = makeCtx()
      drawPlayer(ctx, x, y, PLAYER_W, h, c.dir, c.state, c.aim, 0, 'S', 0)
      const drawn = extractDrawnMuzzle(ops, COLORS.playerHair)
      if (!drawn) { console.error(`  [SKIP] ${c.state}/${c.aim}/${c.dir}: 未找到枪管绘制指令`); continue }
      const cx = x + PLAYER_W / 2
      // 绘制层做了左右镜像: 录到的坐标是"镜像前"的绘制局部坐标,
      // 需换算回世界坐标再比较。
      // getGunGeometry 返回的 muzzleX 已是世界坐标, 这里用同样的换算校验它。
      const worldDrawn = c.dir < 0 ? { x: 2 * cx - drawn.x, y: drawn.y } : drawn
      const m = muzzleFn(x, y, PLAYER_W, h, c.dir, c.state, c.aim)
      const err = Math.max(Math.abs(m.x - worldDrawn.x), Math.abs(m.y - worldDrawn.y))
      if (err > worst) { worst = err; worstCase = { c, worldDrawn, m } }
    }
    check('getMuzzlePos 与绘制枪管完全吻合', worst < 0.01, `最大误差 ${worst.toFixed(4)} ${JSON.stringify(worstCase)}`)
  }

  console.log('\n=== B. 子弹生成点是否在枪口 ===')
  {
    const rows = []
    for (const c of CASES) {
      const x = 100, y = 180
      const h = c.state === 'crouch' ? PLAYER_H_CROUCH : c.state === 'prone' ? PLAYER_H_PRONE : PLAYER_H
      const p = new Player(x, y)
      p.h = h
      p.state = c.state
      p.dir = c.dir
      p.aim = c.aim
      p.crouch = c.state === 'crouch'
      p.weapon = 'S'
      let spawned = null
      p.fire(null, NOOP_AUDIO, (bx, by, bvx, bvy, color, type) => {
        if (!spawned) spawned = { x: bx, y: by, vx: bvx, vy: bvy }
      })
      if (!spawned) continue
      const m = muzzleFn(x, y, PLAYER_W, h, c.dir, c.state, c.aim)
      // 子弹盒尺寸: normal 5x3
      const bw = 5, bh = 3
      const bulletCenter = { x: spawned.x + bw / 2, y: spawned.y + bh / 2 }
      const gap = Math.hypot(bulletCenter.x - m.x, bulletCenter.y - m.y)
      rows.push({ ...c, spawned, muzzle: m, gap })
    }
    console.log('  状态/瞄准/朝向 | 子弹生成点 | 枪口 | 偏差')
    for (const r of rows) {
      const flag = r.gap > 4 ? '  <== 偏差' : ''
      console.log(
        `  ${r.state.padEnd(6)} aim=${String(r.aim).padEnd(5)} dir=${r.dir > 0 ? '右' : '左'} | ` +
        `(${r.spawned.x.toFixed(1)}, ${r.spawned.y.toFixed(1)}) | ` +
        `(${r.muzzle.x.toFixed(1)}, ${r.muzzle.y.toFixed(1)}) | ${r.gap.toFixed(1)}px${flag}`
      )
    }
    const maxGap = Math.max(...rows.map(r => r.gap))
    check(`所有瞄准方向子弹均从枪口发出 (最大偏差 ${maxGap.toFixed(1)}px)`, maxGap <= 4)
  }

  console.log('\n=== C. 空翻: 身体旋转仅作视觉, 枪口与子弹方向由 aim 决定 ===')
  {
    const { getGunGeometry } = await import('../src/game/engine/Sprites.js')
    const rows = []
    let worstMuzzleErr = 0
    for (const dir of [1, -1]) {
      for (const deg of [0, 30, 60, 90, 135, 180, 225, 270, 315]) {
        const angle = (deg * Math.PI) / 180
        const x = 200, y = 160
        const flip = { active: true, angle }
        // 1) 枪口几何自洽: 绘制的枪管末端 vs 瞄准枪口 (不受空翻旋转影响)
        const { ctx, ops } = makeCtx()
        drawPlayer(ctx, x, y, PLAYER_W, PLAYER_H, dir, 'jump', 0, 0, 'S', 0, flip)
        const drawn = extractDrawnMuzzle(ops, COLORS.playerHair)
        const g = getGunGeometry(x, y, PLAYER_W, PLAYER_H, dir, 'jump', 0, 0, null)
        if (drawn) {
          const cx = x + PLAYER_W / 2
          const worldDrawn = dir < 0 ? { x: 2 * cx - drawn.x, y: drawn.y } : drawn
          const err = Math.max(Math.abs(worldDrawn.x - g.muzzleX), Math.abs(worldDrawn.y - g.muzzleY))
          if (err > worstMuzzleErr) worstMuzzleErr = err
        }
        // 2) 子弹方向 = 瞄准枪口方向 (与空翻角度无关)
        const p = new Player(x, y)
        p.somersaulting = true
        p.flipAngle = angle
        p.state = 'jump'
        p.dir = dir
        p.aim = 0
        p.pickWeapon('B') // 单发武器 (闪光弹), 排除散弹 spread 的影响
        p.flashCharges = 1
        p.flashCooldown = 0
        let spawn = null
        p.fire(null, NOOP_AUDIO, (bx, by, bvx, bvy) => { if (!spawn) spawn = { x: bx, y: by, vx: bvx, vy: bvy } })
        const muzzleAngle = Math.atan2(g.aimDy, g.aimDx)
        const bulletAngle = Math.atan2(spawn.vy, spawn.vx)
        let angDiff = Math.abs(muzzleAngle - bulletAngle)
        if (angDiff > Math.PI) angDiff = Math.abs(angDiff - Math.PI * 2)
        rows.push({ dir, deg, muzzleAngle, bulletAngle, angDiff })
      }
    }
    console.log('  朝向 | 旋转角 | 枪口方向 | 子弹方向 | 角度差')
    for (const r of rows) {
      const deg = (r.muzzleAngle * 180 / Math.PI).toFixed(0)
      const bdeg = (r.bulletAngle * 180 / Math.PI).toFixed(0)
      const flag = r.angDiff > 0.01 ? '  <== 不一致' : ''
      console.log(`  ${r.dir > 0 ? '右' : '左'}    | ${String(r.deg).padStart(3)}° | ${String(deg).padStart(4)}° | ${String(bdeg).padStart(4)}° | ${r.angDiff.toFixed(5)}${flag}`)
    }
    check('空翻时绘制枪口 = 瞄准枪口', worstMuzzleErr < 0.01, `最大误差 ${worstMuzzleErr.toFixed(4)}`)
    const maxAng = Math.max(...rows.map(r => r.angDiff))
    check(`空翻时子弹方向 = 瞄准枪口方向 (最大角度差 ${(maxAng * 180 / Math.PI).toFixed(4)}°)`, maxAng < 0.01)

    // 3) 散弹 (S, 3发) 的中间发应与瞄准枪口同向 (两侧为 spread 偏移)
    {
      const p = new Player(200, 160)
      p.somersaulting = true
      p.flipAngle = 40 * Math.PI / 180
      p.state = 'jump'
      p.dir = 1
      p.aim = 0
      p.weapon = 'S'
      const spawns = []
      p.fire(null, NOOP_AUDIO, (bx, by, bvx, bvy) => spawns.push({ x: bx, y: by, vx: bvx, vy: bvy }))
      const g = getGunGeometry(200, 160, PLAYER_W, PLAYER_H, 1, 'jump', 0, 0, null)
      const muzzleAngle = Math.atan2(g.aimDy, g.aimDx)
      const angles = spawns.map(s => Math.atan2(s.vy, s.vx))
      const mid = angles[1]
      let d = Math.abs(mid - muzzleAngle)
      if (d > Math.PI) d = Math.abs(d - Math.PI * 2)
      check(`空翻时散弹中间发与瞄准枪口同向 (差 ${(d * 180 / Math.PI).toFixed(4)}°)`, d < 0.01)
      check('空翻时散弹仍是 3 发', spawns.length === 3, String(spawns.length))
    }
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-muzzle] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-muzzle] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
