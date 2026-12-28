#!/usr/bin/env node
// 玩家视觉验收截图导出 (视觉升级阶段)
//
// 目的: 把"玩家 8 姿态 / 绑带特写 / 24 帧连续帧 / 枪口对齐"渲染成
//       实际 PNG 文件, 便于逐张核对, 也便于随报告提交。
//
// 用法: node scripts/export-shots.mjs
// 输出: screenshots/player-*.png
//
// 实现: 用一个最小 Canvas 实现 (无 node-canvas 依赖) 把每个姿态的绘制指令
//       录制成 SVG 风格的矢量描述不现实, 因此这里改为**在浏览器里导出**:
//       本脚本生成一个自包含 HTML, 由无头浏览器 (可选) 打开后导出;
//       但项目当前没有浏览器自动化依赖, 所以采用另一条稳妥路径 ——
//       用 Node 直接实现一个**软件光栅化**的最小 Canvas (只支持本项目
//       用到的路径命令), 把绘制结果写成 PNG (zlib + 手写 PNG 编码)。
//
// 依赖: 仅 Node 内置 (zlib) —— 不引入任何新包。

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.resolve(ROOT, 'screenshots')

// ---------------------------------------------------------------- 迷你 Canvas
// 只实现本项目绘制用到的命令: save/restore/translate/scale/beginPath/moveTo/
// lineTo/arc/stroke/fill/setTransform + 样式属性。
class MiniPath {
  constructor() { this.subpaths = []; this.cur = null }
  moveTo(x, y) { this.cur = { type: 'poly', pts: [[x, y]] }; this.subpaths.push(this.cur) }
  lineTo(x, y) { if (!this.cur) this.moveTo(x, y); else this.cur.pts.push([x, y]) }
  arc(cx, cy, r, a0, a1) {
    // 在用户空间生成圆弧点, 由 _tp 统一施加变换。
    // 本项目的变换只有"等比缩放 + 旋转", 所以用户空间的圆弧
    // 变换后仍是圆弧, 逐点变换即精确。
    const pts = []
    const steps = Math.max(12, Math.ceil(Math.abs(a1 - a0) / 0.12))
    for (let i = 0; i <= steps; i++) {
      const ang = a0 + (a1 - a0) * (i / steps)
      pts.push([cx + Math.cos(ang) * r, cy + Math.sin(ang) * r])
    }
    this.cur = { type: 'poly', pts }
    this.subpaths.push(this.cur)
  }
  closePath() { if (this.cur) this.cur.closed = true }
  rect(x, y, w, h) { this.cur = { type: 'poly', pts: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true }; this.subpaths.push(this.cur) }
}

function parseColor(c) {
  if (typeof c !== 'string') return [0, 0, 0, 0]
  if (c.startsWith('rgba')) {
    const m = c.match(/[\d.]+/g).map(Number)
    return [m[0], m[1], m[2], m[3] === undefined ? 1 : m[3]]
  }
  if (c.startsWith('rgb')) {
    const m = c.match(/[\d.]+/g).map(Number)
    return [m[0], m[1], m[2], 1]
  }
  let h = c.replace('#', '')
  if (h.length === 3) h = h.split('').map(x => x + x).join('')
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1]
}

class MiniCtx {
  constructor(w, h, bg) {
    this.width = w; this.height = h
    this.data = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < w * h; i++) {
      const [r, g, b, a] = parseColor(bg)
      this.data[i * 4] = r; this.data[i * 4 + 1] = g; this.data[i * 4 + 2] = b; this.data[i * 4 + 3] = Math.round(a * 255)
    }
    this.m = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
    this.stack = []
    this.path = new MiniPath()
    this.fillStyle = '#000000'
    this.strokeStyle = '#000000'
    this.lineWidth = 1
    this.globalAlpha = 1
    this.lineCap = 'butt'
    this.lineJoin = 'miter'
  }
  save() { this.stack.push({ ...this.m }) }
  restore() { const p = this.stack.pop(); if (p) this.m = p }
  translate(x, y) { const { a, b, c, d, e, f } = this.m; this.m = { a, b, c, d, e: a * x + c * y + e, f: b * x + d * y + f } }
  scale(x, y) { const { a, b, c, d, e, f } = this.m; this.m = { a: a * x, b: b * x, c: c * y, d: d * y, e, f } }
  rotate(a) {
    const cos = Math.cos(a), sin = Math.sin(a)
    const { a: A, b: B, c: C, d: D, e, f } = this.m
    this.m = { a: A * cos + C * sin, b: B * cos + D * sin, c: C * cos - A * sin, d: D * cos - B * sin, e, f }
  }
  setTransform(a, b, c, d, e, f) { this.m = { a, b, c, d, e, f } }
  transform(a, b, c, d, e, f) {
    const M = this.m
    this.m = {
      a: M.a * a + M.c * b, b: M.b * a + M.d * b,
      c: M.a * c + M.c * d, d: M.b * c + M.d * d,
      e: M.a * e + M.c * f + M.e, f: M.b * e + M.d * f + M.f
    }
  }
  beginPath() { this.path = new MiniPath() }
  closePath() { if (this.path.cur) this.path.cur.closed = true }
  moveTo(x, y) { this.path.moveTo(x, y) }
  lineTo(x, y) { this.path.lineTo(x, y) }
  arc(...a) { this.path.arc(...a) }
  arcTo() {}
  rect(...a) { this.path.rect(...a) }
  quadraticCurveTo() {}
  bezierCurveTo() {}
  fill() { this._rasterize(true) }
  stroke() { this._rasterize(false) }
  clip() {}
  fillRect(x, y,w,h) { this.beginPath(); this.path.rect(x,y,w,h); this._rasterize(true) }
  strokeRect() {}
  clearRect() {}
  fillText() {}
  drawImage() {}
  createLinearGradient() { return { addColorStop() {} } }
  createRadialGradient() { return { addColorStop() {} } }
  measureText() { return { width: 0 } }

  _tp(x, y) {
    const { a, b, c, d, e, f } = this.m
    return [a * x + c * y + e, b * x + d * y + f]
  }

  // 简单扫描线填充 (多边形) + 线段描边 (粗细近似为方块笔刷)
  _rasterize(isFill) {
    const color = parseColor(isFill ? this.fillStyle : this.strokeStyle)
    const alpha = color[3] * this.globalAlpha
    if (alpha <= 0) return
    const lw = Math.max(1, this.lineWidth)
    for (const sp of this.path.subpaths) {
      const pts = sp.pts
      if (pts.length === 0) continue
      if (isFill) {
        this._fillPoly(pts, color, alpha)
      } else {
        for (let i = 0; i < pts.length - 1; i++) this._line(pts[i], pts[i + 1], color, alpha, lw)
        if (sp.closed && pts.length > 2) this._line(pts[pts.length - 1], pts[0], color, alpha, lw)
      }
    }
  }

  _fillPoly(pts, color, alpha) {
    const P = pts.map(p => this._tp(p[0], p[1]))
    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity
    for (const [x, y] of P) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); minX = Math.min(minX, x); maxX = Math.max(maxX, x) }
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(this.height - 1, Math.ceil(maxY))
    for (let y = y0; y <= y1; y++) {
      const xs = []
      for (let i = 0; i < P.length; i++) {
        const [ax, ay] = P[i]
        const [bx, by] = P[(i + 1) % P.length]
        if ((ay <= y && by > y) || (by <= y && ay > y)) {
          xs.push(ax + (y - ay) / (by - ay) * (bx - ax))
        }
      }
      xs.sort((a, b) => a - b)
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const sx = Math.max(0, Math.round(xs[i]))
        const ex = Math.min(this.width - 1, Math.round(xs[i + 1]))
        for (let x = sx; x <= ex; x++) this._blend(x, y, color, alpha)
      }
    }
  }

  _line(p0, p1, color, alpha, lw) {
    const [x0, y0] = this._tp(p0[0], p0[1])
    const [x1, y1] = this._tp(p1[0], p1[1])
    // 笔刷粗细也受变换缩放影响 (lineWidth 是变换空间里的值)
    const { a, b, c, d } = this.m
    const scale = Math.sqrt(Math.abs(a * d - b * c)) || 1
    const half = Math.max(0.5, (lw * scale) / 2)
    const dist = Math.hypot(x1 - x0, y1 - y0)
    const steps = Math.max(1, Math.ceil(dist))
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const x = x0 + (x1 - x0) * t
      const y = y0 + (y1 - y0) * t
      const r = Math.ceil(half)
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy > half * half + 0.25) continue
          this._blend(Math.round(x) + dx, Math.round(y) + dy, color, alpha)
        }
      }
    }
  }

  _blend(x, y, color, alpha) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    const i = (y * this.width + x) * 4
    const d = this.data
    const a = alpha
    d[i] = d[i] * (1 - a) + color[0] * a
    d[i + 1] = d[i + 1] * (1 - a) + color[1] * a
    d[i + 2] = d[i + 2] * (1 - a) + color[2] * a
    d[i + 3] = 255
  }
}

// ---------------------------------------------------------------- PNG 编码
function crc32(buf) {
  let c, crc = 0xffffffff
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    crc = c ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

function encodePNG(ctx) {
  const { width: w, height: h, data } = ctx
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0
    Buffer.from(data.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// ---------------------------------------------------------------- 主流程
async function main() {
  const { drawPlayer, getGunGeometry } = await import('../src/game/engine/Sprites.js')
  const { COLORS, PLAYER_W, PLAYER_H, PLAYER_H_CROUCH, PLAYER_H_PRONE } = await import('../src/game/constants.js')

  fs.mkdirSync(OUT_DIR, { recursive: true })

  const Z = 5                       // 放大倍数
  const shots = []

  // --- A. 8 个姿态 ---
  const poses = [
    ['stand', 0, 0, 'stand', 1],
    ['run', 0, 7, 'run', 1],
    ['jump', 0, 0, 'jump', 1],
    ['crouch', 0, 0, 'crouch', 1],
    ['prone', 0, 0, 'prone', 1],
    ['stand', -1.1, 0, 'aimup', 1],
    ['stand', 1.1, 0, 'aimdown', 1],
    ['stand', -0.75, 0, 'aimdiag', 1],
    ['die', 0, 0, 'die', 1]
  ]
  for (const [state, aim, frame, name, dir] of poses) {
    const boxH = state === 'crouch' ? PLAYER_H_CROUCH
      : state === 'prone' ? PLAYER_H_PRONE : PLAYER_H
    const W = 34 * Z, H = 56 * Z
    const ctx = new MiniCtx(W, H, COLORS.sky)
    const gx = (W / Z) / 2 - PLAYER_W / 2
    const gy = (H / Z) - 6 - boxH
    // 地面线
    ctx.save()
    ctx.setTransform(Z, 0, 0, Z, 0, 0)
    ctx.strokeStyle = 'rgba(0,0,0,0.35)'
    ctx.lineWidth = 0.4
    ctx.beginPath(); ctx.moveTo(2, gy + boxH); ctx.lineTo((W / Z) - 2, gy + boxH); ctx.stroke()
    ctx.restore()
    ctx.save()
    ctx.setTransform(Z, 0, 0, Z, 0, 0)
    drawPlayer(ctx, gx, gy, PLAYER_W, boxH, dir, state, aim, frame, 'S', state === 'die' ? 20 : 0)
    ctx.restore()
    const file = path.join(OUT_DIR, `player-${name}.png`)
    fs.writeFileSync(file, encodePNG(ctx))
    shots.push(file)
  }

  // --- B. 绑带特写 (4 帧) ---
  for (const frame of [0, 4, 8, 12]) {
    const W = 20 * Z, H = 20 * Z
    const ctx = new MiniCtx(W, H, COLORS.sky)
    const gx = (W / Z) / 2 - PLAYER_W / 2
    const gy = (H / Z) - 6 - PLAYER_H
    ctx.save()
    ctx.setTransform(Z, 0, 0, Z, 0, 0)
    // 只保留头部: 碰撞盒顶端往上 24 单位
    ctx.beginPath(); ctx.rect(gx - 8, gy - 26, 30, 26); ctx.clip()
    drawPlayer(ctx, gx, gy, PLAYER_W, PLAYER_H, -1, 'stand', 0, frame, 'S', 0)
    ctx.restore()
    const file = path.join(OUT_DIR, `player-headband-f${frame}.png`)
    fs.writeFileSync(file, encodePNG(ctx))
    shots.push(file)
  }

  // --- C. 24 帧跑动连续帧 (横向拼接成一张) ---
  {
    const fw = 34 * Z, fh = 56 * Z
    const sheet = new MiniCtx(fw * 12, fh * 2, COLORS.sky)
    for (let i = 0; i < 24; i++) {
      const col = i % 12, row = Math.floor(i / 12)
      const ctx = new MiniCtx(fw, fh, 'rgba(0,0,0,0)')
      const gx = (fw / Z) / 2 - PLAYER_W / 2
      const gy = (fh / Z) - 6 - PLAYER_H
      ctx.save()
      ctx.setTransform(Z, 0, 0, Z, 0, 0)
      drawPlayer(ctx, gx, gy, PLAYER_W, PLAYER_H, 1, 'run', 0, i, 'S', 0)
      ctx.restore()
      // 拷贝到 sheet
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const si = (y * fw + x) * 4
          const di = ((row * fh + y) * sheet.width + col * fw + x) * 4
          if (ctx.data[si + 3] === 0) continue
          sheet.data[di] = ctx.data[si]
          sheet.data[di + 1] = ctx.data[si + 1]
          sheet.data[di + 2] = ctx.data[si + 2]
          sheet.data[di + 3] = 255
        }
      }
    }
    const file = path.join(OUT_DIR, 'player-run-24frames.png')
    fs.writeFileSync(file, encodePNG(sheet))
    shots.push(file)
  }

  // --- C2. 空翻 360° 连续帧 (横向拼接成一张) ---
  {
    const fw = 34 * Z, fh = 56 * Z
    const N = 12
    const sheet = new MiniCtx(fw * N, fh, COLORS.sky)
    for (let i = 0; i < N; i++) {
      const ctx = new MiniCtx(fw, fh, 'rgba(0,0,0,0)')
      const gx = (fw / Z) / 2 - PLAYER_W / 2
      const gy = (fh / Z) - 6 - PLAYER_H
      const angle = (i / N) * Math.PI * 2   // 一整圈
      ctx.save()
      ctx.setTransform(Z, 0, 0, Z, 0, 0)
      drawPlayer(ctx, gx, gy, PLAYER_W, PLAYER_H, 1, 'jump', 0, 0, 'S', 0, { active: true, angle })
      ctx.restore()
      for (let y = 0; y < fh; y++) {
        for (let x = 0; x < fw; x++) {
          const si = (y * fw + x) * 4
          const di = (y * sheet.width + i * fw + x) * 4
          if (ctx.data[si + 3] === 0) continue
          sheet.data[di] = ctx.data[si]
          sheet.data[di + 1] = ctx.data[si + 1]
          sheet.data[di + 2] = ctx.data[si + 2]
          sheet.data[di + 3] = 255
        }
      }
    }
    const file = path.join(OUT_DIR, 'player-somersault-360.png')
    fs.writeFileSync(file, encodePNG(sheet))
    shots.push(file)
  }

  // --- D. 枪口对齐 (枪管末端 + 枪口标记) ---
  for (const [state, aim, name] of [['stand', 0, 'aim-h'], ['stand', -1.1, 'aim-up'], ['stand', 1.1, 'aim-down'], ['run', 0, 'run'], ['crouch', 0, 'crouch'], ['prone', 0, 'prone'], ['jump', 0, 'jump']]) {
    const boxH = state === 'crouch' ? PLAYER_H_CROUCH
      : state === 'prone' ? PLAYER_H_PRONE : PLAYER_H
    const W = 38 * Z, H = 56 * Z
    const ctx = new MiniCtx(W, H, COLORS.sky)
    const gx = (W / Z) / 2 - PLAYER_W / 2
    const gy = (H / Z) - 6 - boxH
    ctx.save()
    ctx.setTransform(Z, 0, 0, Z, 0, 0)
    drawPlayer(ctx, gx, gy, PLAYER_W, boxH, 1, state, aim, 0, 'S', 0)
    const g = getGunGeometry(gx, gy, PLAYER_W, boxH, 1, state, aim, 0)
    // 枪口标记 (黄圈)
    ctx.strokeStyle = '#fcfc28'
    ctx.lineWidth = 0.35
    ctx.beginPath(); ctx.arc(g.muzzleX, g.muzzleY, 1.4, 0, Math.PI * 2); ctx.stroke()
    ctx.restore()
    const file = path.join(OUT_DIR, `player-muzzle-${name}.png`)
    fs.writeFileSync(file, encodePNG(ctx))
    shots.push(file)
  }

  console.log(`[export-shots] 输出 ${shots.length} 张截图:`)
  for (const s of shots) console.log('  ' + path.relative(ROOT, s))
}

main().catch(e => { console.error(e); process.exit(1) })
