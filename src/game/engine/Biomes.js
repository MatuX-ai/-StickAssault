// 场景主题库 (单一真源)
//
// 每个主题包含:
//   - label / skyColor: 中文名与天空兜底色 (Game.render 清屏 + 菜单/过渡使用)
//   - tiles: 结构瓦片 (类型 1-6) 的调色板, 由 TileArt.js 绘制
//   - draw(ctx, cameraX, levelWidth, frame): 多层视差背景 (渐变天空 + 天体 + 远景/中景/近景 + 氛围)
//   - weather: 瓦片之上的轻量天气/粒子层 (雪/萤火虫/花粉/飞叶/沙尘等), 低透明度不遮挡角色
//
// 约定:
//   - 只用 Canvas 2D 基础接口 (beginPath/moveTo/lineTo/quadraticCurveTo/arc/fillRect/渐变),
//     不使用 ellipse/roundRect/setLineDash, 兼容小游戏与 Node 快照 mock。
//   - 背景一律为柔和剪影/淡色层, 与前景实体 (亮红主角 / 深色敌人 / 实心瓦片) 保持明度与饱和度差。

export const VIEW_W = 512
export const VIEW_H = 288

// 确定性伪随机 (同一 seed 每帧结果一致, 避免闪烁)
function rnd(n) {
  const x = Math.sin(n * 12.9898 + 4.1414) * 43758.5453
  return x - Math.floor(x)
}

function skyGradient(ctx, stops) {
  const g = ctx.createLinearGradient(0, 0, 0, VIEW_H)
  for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1])
  ctx.fillStyle = g
  ctx.fillRect(0, 0, VIEW_W, VIEW_H)
}

// 径向柔光: rgb 形如 '255,240,180'
function glow(ctx, x, y, r, rgb, alpha) {
  const g = ctx.createRadialGradient(x, y, r * 0.12, x, y, r)
  g.addColorStop(0, `rgba(${rgb},${alpha})`)
  g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.35})`)
  g.addColorStop(1, `rgba(${rgb},0)`)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function sunDisk(ctx, x, y, r, core, rgb) {
  glow(ctx, x, y, r * 4, rgb, 0.42)
  ctx.fillStyle = core
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

function cloud(ctx, x, y, s, color, alpha) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(x, y, 9 * s, 0, Math.PI * 2)
  ctx.arc(x + 11 * s, y - 4 * s, 12 * s, 0, Math.PI * 2)
  ctx.arc(x + 24 * s, y, 9 * s, 0, Math.PI * 2)
  ctx.arc(x + 12 * s, y + 4 * s, 10 * s, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function birdFlock(ctx, cx, frame, color, alpha, baseY, factor = 0.2) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.strokeStyle = color
  ctx.lineWidth = 1.2
  ctx.lineCap = 'round'
  const span = VIEW_W + 160
  for (let i = 0; i < 7; i++) {
    const p = 84 + (i % 3) * 22
    let bx = ((i * p - cx * factor - frame * 0.22) % span + span) % span - 60
    const by = baseY + (i % 4) * 15 + Math.sin(frame * 0.04 + i) * 3
    if (bx < -20 || bx > VIEW_W + 20) continue
    const w = 4 + (i % 3)
    ctx.beginPath()
    ctx.moveTo(bx - w, by)
    ctx.quadraticCurveTo(bx - w * 0.5, by - w * 0.75, bx, by)
    ctx.quadraticCurveTo(bx + w * 0.5, by - w * 0.75, bx + w, by)
    ctx.stroke()
  }
  ctx.restore()
}

// 起伏山脊/丘陵填充层
function ridgeLayer(ctx, cx, factor, baseY, amp, color, alpha, seed) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(-4, VIEW_H)
  for (let x = -4; x <= VIEW_W + 4; x += 8) {
    const wx = x - cx * factor
    const y = baseY +
      Math.sin(wx * 0.011 + seed) * amp +
      Math.sin(wx * 0.027 + seed * 2.1) * amp * 0.42 +
      Math.sin(wx * 0.053 + seed * 0.7) * amp * 0.15
    ctx.lineTo(x, y)
  }
  ctx.lineTo(VIEW_W + 4, VIEW_H)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function spruce(ctx, x, baseY, h, color, alpha) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.fillRect(x - 0.8, baseY - h * 0.16, 1.6, h * 0.16)
  for (let k = 0; k < 3; k++) {
    const ty = baseY - h * 0.12 - k * h * 0.2
    const tw = h * (0.15 - k * 0.026)
    ctx.beginPath()
    ctx.moveTo(x, ty - h * 0.36)
    ctx.lineTo(x - tw, ty)
    ctx.lineTo(x + tw, ty)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

// 雪线山峰层: 每个索引一个三角峰 + 受光面 + 雪帽
function peakLayer(ctx, cx, factor, baseY, minH, maxH, period, seed, opt) {
  const off = -cx * factor
  ctx.save()
  const start = Math.floor(off / period) - 1
  const end = Math.ceil((VIEW_W - off) / period) + 1
  for (let i = start; i <= end; i++) {
    const x = i * period + off + (rnd(i * 3.1 + seed) - 0.5) * period * 0.4
    const h = minH + rnd(i * 7.7 + seed) * (maxH - minH)
    const hw = period * (0.56 + rnd(i * 5.3 + seed) * 0.24)
    const apex = { x: x + (rnd(i * 9.1 + seed) - 0.5) * period * 0.2, y: baseY - h }
    // 山体暗面
    ctx.globalAlpha = opt.alpha
    ctx.fillStyle = opt.body
    ctx.beginPath()
    ctx.moveTo(x - hw, baseY)
    ctx.lineTo(x - hw * 0.34, baseY - h * 0.52)
    ctx.lineTo(apex.x, apex.y)
    ctx.lineTo(x + hw * 0.38, baseY - h * 0.48)
    ctx.lineTo(x + hw, baseY)
    ctx.closePath()
    ctx.fill()
    // 受光面
    ctx.globalAlpha = opt.alpha * 0.7
    ctx.fillStyle = opt.light
    ctx.beginPath()
    ctx.moveTo(apex.x, apex.y)
    ctx.lineTo(x - hw * 0.34, baseY - h * 0.52)
    ctx.lineTo(x - hw, baseY)
    ctx.lineTo(x - hw * 0.18, baseY - h * 0.2)
    ctx.closePath()
    ctx.fill()
    // 雪帽 (锯齿下缘)
    if (opt.snow) {
      ctx.globalAlpha = opt.snowAlpha
      ctx.fillStyle = opt.snow
      const sy = baseY - h * opt.snowLine
      ctx.beginPath()
      ctx.moveTo(apex.x, apex.y)
      ctx.lineTo(x - hw * 0.34, baseY - h * 0.52)
      ctx.lineTo(x - hw * 0.16, baseY - h * 0.42)
      ctx.lineTo(x - hw * 0.08, sy - h * 0.04)
      ctx.lineTo(x, sy + h * 0.04)
      ctx.lineTo(x + hw * 0.09, sy - h * 0.02)
      ctx.lineTo(x + hw * 0.2, baseY - h * 0.44)
      ctx.lineTo(x + hw * 0.38, baseY - h * 0.48)
      ctx.closePath()
      ctx.fill()
    }
  }
  ctx.restore()
}

// 针叶林剪影带 (在 baseY 上按 period 撒树)
function treeLine(ctx, cx, factor, baseY, minH, maxH, period, color, alpha, seed, frame = 0) {
  const off = -cx * factor
  const start = Math.floor(off / period) - 1
  const end = Math.ceil((VIEW_W - off) / period) + 1
  for (let i = start; i <= end; i++) {
    const x = i * period + off + (rnd(i * 4.7 + seed) - 0.5) * period * 0.7
    const h = minH + rnd(i * 8.3 + seed) * (maxH - minH)
    spruce(ctx, x, baseY, h, color, alpha)
  }
}

// === 主题背景绘制 ===

// 丛林 (原有主题精细化): 渐变天空 / 日光 / 云 / 远山 / 雨林冠层 / 棕榈近景 / 垂藤 / 飞鸟
function drawJungle(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#2b78cc'], [0.5, '#67b0e8'], [1, '#c8ecf2']])
  sunDisk(ctx, 408, 52, 17, '#fffbe4', '255,244,190')
  for (let i = 0; i < 6; i++) {
    const span = 640
    const x = ((i * 118 + 24 - cx * 0.06 - frame * 0.04) % span + span) % span - 64
    cloud(ctx, x, 30 + (i % 3) * 24, 1 + (i % 3) * 0.32, '#ffffff', 0.85)
    cloud(ctx, x + 15, 34 + (i % 3) * 24, 0.75, '#cfe8f8', 0.45)
  }
  birdFlock(ctx, cx, frame, '#2f5c4c', 0.5, 66, 0.18)
  // 远山 (雾气蓝绿)
  peakLayer(ctx, cx, 0.13, 208, 62, 118, 150, 2.3, { body: '#5f9aa8', light: '#86bcc6', alpha: 0.45, snow: null })
  ridgeLayer(ctx, cx, 0.2, 182, 8, '#4a8e96', 0.55, 1.2)
  // 中景雨林冠层 (圆顶树冠团)
  ctx.save()
  ctx.globalAlpha = 0.8
  ctx.fillStyle = '#2c7050'
  const canopyOff = -cx * 0.3
  for (let i = Math.floor(canopyOff / 64) - 1; i < Math.floor((VIEW_W - canopyOff) / 64) + 2; i++) {
    const x = i * 64 + canopyOff
    const r = 18 + rnd(i * 2.3) * 10
    const y = 196 + rnd(i * 5.1) * 6
    ctx.beginPath()
    ctx.arc(x, y, r, Math.PI, Math.PI * 2)
    ctx.arc(x + r * 0.8, y + 2, r * 0.72, Math.PI, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillRect(0, 198, VIEW_W, 30)
  ctx.restore()
  // 薄雾带
  ctx.save()
  ctx.globalAlpha = 0.18
  ctx.fillStyle = '#e8f8f4'
  for (let i = 0; i < 3; i++) {
    const y = 176 + i * 11
    ctx.beginPath()
    ctx.moveTo(0, y)
    for (let x = 0; x <= VIEW_W; x += 32) {
      ctx.quadraticCurveTo(x + 16, y + Math.sin((x + cx * (0.1 + i * 0.05)) * 0.02 + frame * 0.02) * 3, x + 32, y)
    }
    ctx.lineTo(VIEW_W, y + 8)
    ctx.lineTo(0, y + 8)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 垂藤 (顶部) — 缓慢摆动
  ctx.save()
  ctx.strokeStyle = '#1e5a3a'
  ctx.lineCap = 'round'
  const vineOff = -cx * 0.42
  for (let i = Math.floor(vineOff / 90) - 1; i < Math.floor((VIEW_W - vineOff) / 90) + 2; i++) {
    const x = i * 90 + vineOff + 30
    const len = 46 + rnd(i * 3.7) * 54
    const sway = Math.sin(frame * 0.025 + i) * 5
    ctx.globalAlpha = 0.75
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.bezierCurveTo(x + 4, len * 0.4, x - 4 + sway, len * 0.72, x + sway, len)
    ctx.stroke()
    // 藤叶
    ctx.fillStyle = '#2f7a48'
    ctx.globalAlpha = 0.8
    for (let k = 1; k <= 3; k++) {
      const t = k / 3.2
      const lx = x + sway * t
      const ly = len * t
      ctx.beginPath()
      ctx.arc(lx + (k % 2 ? 4 : -4), ly, 3, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
  // 近景棕榈与阔叶
  const palmOff = -cx * 0.52
  for (let i = Math.floor(palmOff / 210) - 1; i < Math.floor((VIEW_W - palmOff) / 210) + 2; i++) {
    const x = i * 210 + palmOff + 80
    if (x < -70 || x > VIEW_W + 70) continue
    const baseY = 212
    const topX = x + 12
    const topY = 148 + rnd(i * 2.9) * 10
    ctx.save()
    ctx.strokeStyle = '#1c5636'
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.globalAlpha = 0.9
    ctx.beginPath()
    ctx.moveTo(x, baseY)
    ctx.quadraticCurveTo(x + 2, baseY - 34, topX, topY)
    ctx.stroke()
    ctx.fillStyle = '#1c5636'
    for (let k = -2; k <= 2; k++) {
      const ang = -Math.PI / 2 + k * 0.62
      const ex = topX + Math.cos(ang) * 40
      const ey = topY + Math.sin(ang) * 30 + Math.abs(k) * 4
      ctx.beginPath()
      ctx.moveTo(topX, topY)
      ctx.quadraticCurveTo(topX + Math.cos(ang) * 24, topY - 12 + Math.sin(ang) * 12, ex, ey)
      ctx.quadraticCurveTo(topX + Math.cos(ang) * 22, topY + 4 + Math.sin(ang) * 12, topX, topY + 2)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }
  // 底部阔叶丛 (前景剪影)
  ctx.save()
  ctx.globalAlpha = 0.9
  ctx.fillStyle = '#17492e'
  const leafOff = -cx * 0.62
  for (let i = Math.floor(leafOff / 100) - 1; i < Math.floor((VIEW_W - leafOff) / 100) + 2; i++) {
    const x = i * 100 + leafOff + 20
    ctx.beginPath()
    ctx.moveTo(x, 214)
    ctx.quadraticCurveTo(x + 10, 186, x + 30, 190)
    ctx.quadraticCurveTo(x + 16, 200, x + 12, 214)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(x + 22, 214)
    ctx.quadraticCurveTo(x + 34, 194, x + 50, 198)
    ctx.quadraticCurveTo(x + 36, 206, x + 32, 214)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

// 沙漠 (原有主题精细化): 暖色渐变天空 / 大太阳 / 薄云 / 台地与金字塔 / 明暗沙丘层次 / 仙人掌
function drawDesert(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#d87228'], [0.42, '#f0a144'], [0.78, '#f8d074'], [1, '#fce9b8']])
  sunDisk(ctx, 396, 76, 24, '#fff7d6', '255,236,160')
  // 薄云
  ctx.save()
  ctx.globalAlpha = 0.28
  ctx.fillStyle = '#fff0d0'
  for (let i = 0; i < 4; i++) {
    const span = 600
    const x = ((i * 150 + 40 - cx * 0.04 - frame * 0.03) % span + span) % span - 80
    const y = 46 + (i % 2) * 24
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.quadraticCurveTo(x + 30, y - 5, x + 62, y)
    ctx.quadraticCurveTo(x + 34, y + 4, x, y)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 远景台地与金字塔
  ctx.save()
  const farOff = -cx * 0.14
  for (let i = Math.floor(farOff / 300) - 1; i < Math.floor((VIEW_W - farOff) / 300) + 2; i++) {
    const x = i * 300 + farOff
    // 台地
    ctx.globalAlpha = 0.42
    ctx.fillStyle = '#d08c46'
    ctx.beginPath()
    ctx.moveTo(x, 208)
    ctx.lineTo(x + 16, 164)
    ctx.lineTo(x + 78, 158)
    ctx.lineTo(x + 96, 208)
    ctx.closePath()
    ctx.fill()
    // 金字塔 (明暗两面)
    const px = x + 150
    ctx.globalAlpha = 0.5
    ctx.fillStyle = '#d89a4e'
    ctx.beginPath()
    ctx.moveTo(px, 208)
    ctx.lineTo(px + 56, 122)
    ctx.lineTo(px + 70, 208)
    ctx.closePath()
    ctx.fill()
    ctx.globalAlpha = 0.38
    ctx.fillStyle = '#b47630'
    ctx.beginPath()
    ctx.moveTo(px + 56, 122)
    ctx.lineTo(px + 112, 208)
    ctx.lineTo(px + 70, 208)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 中景沙丘 (明暗双色带)
  ctx.save()
  const midOff = -cx * 0.3
  for (let i = Math.floor(midOff / 190) - 1; i < Math.floor((VIEW_W - midOff) / 190) + 2; i++) {
    const x = i * 190 + midOff
    ctx.globalAlpha = 0.82
    ctx.fillStyle = '#e2a24c'
    ctx.beginPath()
    ctx.moveTo(x, 212)
    ctx.quadraticCurveTo(x + 58, 166, x + 108, 194)
    ctx.quadraticCurveTo(x + 152, 174, x + 196, 212)
    ctx.closePath()
    ctx.fill()
    ctx.globalAlpha = 0.55
    ctx.strokeStyle = '#f8d27a'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x + 10, 204)
    ctx.quadraticCurveTo(x + 58, 170, x + 104, 195)
    ctx.stroke()
  }
  ctx.restore()
  // 近景沙丘 + 仙人掌
  ctx.save()
  const nearOff = -cx * 0.5
  for (let i = Math.floor(nearOff / 150) - 1; i < Math.floor((VIEW_W - nearOff) / 150) + 2; i++) {
    const x = i * 150 + nearOff
    ctx.globalAlpha = 0.88
    ctx.fillStyle = '#cf8f3c'
    ctx.beginPath()
    ctx.moveTo(x, 216)
    ctx.quadraticCurveTo(x + 38, 194, x + 76, 208)
    ctx.quadraticCurveTo(x + 114, 194, x + 152, 216)
    ctx.closePath()
    ctx.fill()
    // 沙纹
    ctx.strokeStyle = '#a86e2c'
    ctx.lineWidth = 1
    ctx.globalAlpha = 0.35
    ctx.beginPath()
    ctx.moveTo(x + 22, 210)
    ctx.quadraticCurveTo(x + 38, 205, x + 54, 210)
    ctx.moveTo(x + 86, 212)
    ctx.quadraticCurveTo(x + 100, 206, x + 116, 212)
    ctx.stroke()
  }
  ctx.restore()
  // 仙人掌剪影 (极淡, 避免与地雷混淆)
  ctx.save()
  ctx.globalAlpha = 0.3
  ctx.strokeStyle = '#4a6a1c'
  ctx.lineWidth = 2.4
  ctx.lineCap = 'round'
  const cacOff = -cx * 0.56
  for (let i = Math.floor(cacOff / 240) - 1; i < Math.floor((VIEW_W - cacOff) / 240) + 2; i++) {
    const x = i * 240 + cacOff + 110
    if (x < -20 || x > VIEW_W + 20) continue
    const h = 22 + rnd(i * 4.3) * 10
    ctx.beginPath()
    ctx.moveTo(x, 208)
    ctx.lineTo(x, 208 - h)
    ctx.moveTo(x, 208 - h * 0.5)
    ctx.lineTo(x - 6, 208 - h * 0.5)
    ctx.lineTo(x - 6, 208 - h * 0.82)
    ctx.moveTo(x, 208 - h * 0.62)
    ctx.lineTo(x + 6, 208 - h * 0.62)
    ctx.lineTo(x + 6, 208 - h * 0.9)
    ctx.stroke()
  }
  ctx.restore()
}

// 水下 (原有主题精细化): 深蓝渐变 / 光柱 / 海底山脊 / 遗迹柱廊 / 沉船 / 摇曳海藻 / 珊瑚 / 鱼群
function drawUnderwater(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#04193f'], [0.45, '#0a3370'], [1, '#145590']])
  // 顶部水面透光
  ctx.save()
  const sg = ctx.createLinearGradient(0, 0, 0, 90)
  sg.addColorStop(0, 'rgba(120,200,255,0.3)')
  sg.addColorStop(1, 'rgba(120,200,255,0)')
  ctx.fillStyle = sg
  ctx.fillRect(0, 0, VIEW_W, 90)
  // 光柱 (缓慢摆动)
  ctx.globalAlpha = 0.1
  ctx.fillStyle = '#bfe8ff'
  for (let i = 0; i < 5; i++) {
    const lx = ((i * 118 + 40 - cx * 0.1) % 620 + 620) % 620 - 60
    const sway = Math.sin(frame * 0.012 + i * 1.7) * 10
    ctx.beginPath()
    ctx.moveTo(lx, -6)
    ctx.lineTo(lx + 26, -6)
    ctx.lineTo(lx + 58 + sway, 230)
    ctx.lineTo(lx + 16 + sway, 230)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 远景海底山脊
  ridgeLayer(ctx, cx, 0.12, 232, 16, '#0f3f7a', 0.75, 0.8)
  // 沉船 (视差 0.22) — 船体/桅杆/破帆/舷窗
  ctx.save()
  const shipOff = -cx * 0.22
  for (let i = Math.floor(shipOff / 420) - 1; i < Math.floor((VIEW_W - shipOff) / 420) + 2; i++) {
    const sx = i * 420 + shipOff + 130
    if (sx < -140 || sx > VIEW_W + 40) continue
    ctx.globalAlpha = 0.5
    ctx.fillStyle = '#0c2e58'
    ctx.beginPath()
    ctx.moveTo(sx, 200)
    ctx.lineTo(sx + 22, 236)
    ctx.lineTo(sx + 122, 236)
    ctx.lineTo(sx + 144, 198)
    ctx.lineTo(sx + 96, 212)
    ctx.lineTo(sx + 48, 208)
    ctx.closePath()
    ctx.fill()
    ctx.fillRect(sx + 66, 126, 4, 80)
    ctx.fillRect(sx + 34, 142, 36, 3)
    ctx.beginPath()
    ctx.moveTo(sx + 68, 130)
    ctx.quadraticCurveTo(sx + 106, 148, sx + 96, 182)
    ctx.lineTo(sx + 68, 190)
    ctx.closePath()
    ctx.globalAlpha = 0.32
    ctx.fill()
    // 舷窗微光
    ctx.globalAlpha = 0.55
    ctx.fillStyle = '#f8d878'
    for (let k = 0; k < 3; k++) {
      ctx.beginPath()
      ctx.arc(sx + 46 + k * 24, 222, 2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
  // 水下遗迹柱廊 (视差 0.32)
  ctx.save()
  const colOff = -cx * 0.32
  for (let i = Math.floor(colOff / 260) - 1; i < Math.floor((VIEW_W - colOff) / 260) + 2; i++) {
    const x = i * 260 + colOff + 60
    if (x < -90 || x > VIEW_W + 50) continue
    ctx.globalAlpha = 0.62
    ctx.fillStyle = '#123f72'
    for (let k = 0; k < 3; k++) {
      const px = x + k * 30
      const ph = 54 + (k === 1 ? 14 : 0) + rnd(i * 3.1 + k) * 8
      ctx.fillRect(px, 232 - ph, 12, ph)
      ctx.fillRect(px - 3, 232 - ph, 18, 5)
      ctx.fillRect(px - 3, 227, 18, 5)
    }
    ctx.fillRect(x - 6, 196, 96, 6)
  }
  ctx.restore()
  // 海藻林 (视差 0.42, 摇曳)
  ctx.save()
  const kelpOff = -cx * 0.42
  for (let i = Math.floor(kelpOff / 64) - 1; i < Math.floor((VIEW_W - kelpOff) / 64) + 2; i++) {
    const x = i * 64 + kelpOff + 14
    if (x < -30 || x > VIEW_W + 30) continue
    const h = 44 + rnd(i * 5.7) * 64
    const sway = Math.sin(frame * 0.035 + i * 1.3) * 8
    ctx.strokeStyle = '#155a44'
    ctx.globalAlpha = 0.65
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x, 216)
    ctx.quadraticCurveTo(x + sway * 0.4, 216 - h * 0.5, x + sway, 216 - h)
    ctx.stroke()
    ctx.fillStyle = '#1b6a50'
    for (let k = 1; k <= 4; k++) {
      const t = k / 4.4
      const lx = x + sway * t * t
      const ly = 216 - h * t
      ctx.beginPath()
      ctx.arc(lx + (k % 2 ? 4 : -4), ly, 3.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
  // 鱼群
  ctx.save()
  ctx.fillStyle = '#7fb4e0'
  const fishSpan = 700
  for (let i = 0; i < 9; i++) {
    const bx = ((i * 46 + 60 - cx * 0.35 + frame * 0.2) % fishSpan + fishSpan) % fishSpan - 80
    const by = 122 + (i % 3) * 16 + Math.sin(frame * 0.05 + i * 1.3) * 4
    ctx.globalAlpha = 0.35
    ctx.beginPath()
    ctx.arc(bx, by, 2.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(bx + 2, by)
    ctx.lineTo(bx + 6, by - 2)
    ctx.lineTo(bx + 6, by + 2)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 近景珊瑚礁剪影
  ctx.save()
  ctx.globalAlpha = 0.75
  ctx.strokeStyle = '#1d4f5c'
  ctx.lineCap = 'round'
  const coralOff = -cx * 0.56
  for (let i = Math.floor(coralOff / 110) - 1; i < Math.floor((VIEW_W - coralOff) / 110) + 2; i++) {
    const x = i * 110 + coralOff + 24
    if (x < -30 || x > VIEW_W + 30) continue
    const h = 18 + rnd(i * 6.1) * 14
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(x, 214)
    ctx.lineTo(x, 214 - h)
    ctx.moveTo(x - 1, 214 - h * 0.5)
    ctx.quadraticCurveTo(x - 9, 214 - h * 0.7, x - 10, 214 - h)
    ctx.moveTo(x + 1, 214 - h * 0.62)
    ctx.quadraticCurveTo(x + 9, 214 - h * 0.8, x + 12, 214 - h * 1.05)
    ctx.stroke()
  }
  ctx.restore()
}

// 草原: 亮蓝天空 / 积云 / 远丘 / 蒙古包与风车 / 近景草甸野花
function drawGrassland(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#3b90d8'], [0.52, '#84c8ef'], [1, '#e6f4ee']])
  sunDisk(ctx, 412, 56, 19, '#fffce8', '255,246,200')
  for (let i = 0; i < 7; i++) {
    const span = 700
    const x = ((i * 118 + 20 - cx * 0.06 - frame * 0.05 * (0.6 + (i % 3) * 0.15)) % span + span) % span - 70
    const y = 34 + (i % 3) * 28
    cloud(ctx, x, y, 1 + (i % 3) * 0.34, '#ffffff', 0.92)
    cloud(ctx, x + 14, y + 5, 0.8 + (i % 2) * 0.3, '#cfe6f6', 0.5)
  }
  birdFlock(ctx, cx, frame, '#3a6a5a', 0.5, 82, 0.16)
  // 远山 (雾蓝)
  ridgeLayer(ctx, cx, 0.14, 168, 14, '#8cbccc', 0.55, 2.4)
  // 中景丘陵
  ridgeLayer(ctx, cx, 0.27, 186, 10, '#5fa862', 0.8, 0.7)
  // 蒙古包 + 风车 (中景)
  ctx.save()
  const midOff = -cx * 0.27
  for (let i = Math.floor(midOff / 260) - 1; i < Math.floor((VIEW_W - midOff) / 260) + 2; i++) {
    const x = i * 260 + midOff + 50
    if (x < -50 || x > VIEW_W + 50) continue
    // 蒙古包
    ctx.globalAlpha = 0.9
    ctx.fillStyle = '#f2efe2'
    ctx.beginPath()
    ctx.arc(x, 196, 12, Math.PI, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(x - 12, 196, 24, 7)
    ctx.fillStyle = '#c8b89a'
    ctx.fillRect(x - 12, 200, 24, 2)
    ctx.fillStyle = '#7a5a3a'
    ctx.fillRect(x - 3, 196, 6, 7)
    ctx.fillStyle = '#b8a888'
    ctx.beginPath()
    ctx.arc(x, 184, 3, Math.PI, Math.PI * 2)
    ctx.fill()
    // 风车
    const wx = x + 112
    ctx.globalAlpha = 0.8
    ctx.fillStyle = '#e8e4d8'
    ctx.beginPath()
    ctx.moveTo(wx - 4, 203)
    ctx.lineTo(wx - 1.5, 172)
    ctx.lineTo(wx + 1.5, 172)
    ctx.lineTo(wx + 4, 203)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = '#d8d4c8'
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    const ang = frame * 0.03
    for (let k = 0; k < 4; k++) {
      const a = ang + k * Math.PI / 2
      ctx.beginPath()
      ctx.moveTo(wx, 172)
      ctx.lineTo(wx + Math.cos(a) * 18, 172 + Math.sin(a) * 18)
      ctx.stroke()
    }
  }
  ctx.restore()
  // 近景草甸
  ctx.save()
  ctx.globalAlpha = 0.92
  ctx.fillStyle = '#3f8a44'
  ctx.beginPath()
  ctx.moveTo(0, 206)
  for (let x = 0; x <= VIEW_W; x += 32) {
    const wx = x - cx * 0.55
    ctx.quadraticCurveTo(x + 16, 202 + Math.sin(wx * 0.05) * 2, x + 32, 206 + Math.sin(wx * 0.03) * 2)
  }
  ctx.lineTo(VIEW_W, 232)
  ctx.lineTo(0, 232)
  ctx.closePath()
  ctx.fill()
  // 草叶与野花 (视差 0.62)
  const gOff = -cx * 0.62
  for (let i = Math.floor(gOff / 16) - 1; i < Math.floor((VIEW_W - gOff) / 16) + 2; i++) {
    const x = i * 16 + gOff
    const top = 240
    // 草簇
    ctx.strokeStyle = '#2f7038'
    ctx.lineWidth = 1.2
    ctx.globalAlpha = 0.8
    ctx.beginPath()
    ctx.moveTo(x, top)
    ctx.quadraticCurveTo(x - 2, top - 6, x - 4 - rnd(i) * 2, top - 11)
    ctx.moveTo(x + 3, top)
    ctx.quadraticCurveTo(x + 4, top - 7, x + 6 + rnd(i + 1) * 2, top - 12)
    ctx.stroke()
    // 野花点
    if (rnd(i * 3.1) > 0.45) {
      ctx.fillStyle = rnd(i * 7.3) > 0.5 ? '#fff6c8' : '#ffe0ec'
      ctx.globalAlpha = 0.9
      ctx.beginPath()
      ctx.arc(x + rnd(i * 5.3) * 12, top - 3 - rnd(i * 2.2) * 4, 1.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

// 森林: 深邃林冠 / 光柱 / 雾气 / 多层针叶与阔叶剪影 / 近景巨木 / 蕨类
function drawForest(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#122b27'], [0.45, '#2a5a45'], [0.8, '#6fa77e'], [1, '#a8d0a0']])
  // 林间光柱
  ctx.save()
  ctx.globalAlpha = 0.08
  ctx.fillStyle = '#eaffd8'
  for (let i = 0; i < 4; i++) {
    const lx = ((i * 140 + 80 - cx * 0.08) % 680 + 680) % 680 - 80
    const sway = Math.sin(frame * 0.01 + i * 2.1) * 8
    ctx.beginPath()
    ctx.moveTo(lx, -4)
    ctx.lineTo(lx + 30, -4)
    ctx.lineTo(lx + 92 + sway, 236)
    ctx.lineTo(lx + 34 + sway, 236)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 远景针叶林 (雾青)
  treeLine(ctx, cx, 0.12, 212, 46, 86, 34, '#2f6152', 0.5, 1.3)
  // 远雾
  ctx.save()
  ctx.globalAlpha = 0.22
  ctx.fillStyle = '#cfe8d4'
  ctx.fillRect(0, 150, VIEW_W, 26)
  ctx.restore()
  // 中景密林
  treeLine(ctx, cx, 0.26, 216, 66, 118, 46, '#1f4c3d', 0.78, 4.1)
  ctx.save()
  ctx.globalAlpha = 0.8
  ctx.fillStyle = '#1f4c3d'
  ctx.fillRect(0, 208, VIEW_W, 24)
  ctx.restore()
  // 漂浮薄雾带
  ctx.save()
  for (let i = 0; i < 4; i++) {
    const y = 152 + i * 14
    ctx.globalAlpha = 0.1 + i * 0.02
    ctx.fillStyle = '#e4f4e2'
    ctx.beginPath()
    ctx.moveTo(0, y)
    for (let x = 0; x <= VIEW_W; x += 48) {
      ctx.quadraticCurveTo(x + 24, y + Math.sin((x + cx * 0.15 + frame * 0.4) * 0.018 + i) * 4, x + 48, y)
    }
    ctx.lineTo(VIEW_W, y + 10)
    ctx.lineTo(0, y + 10)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 近景巨木与枝桠 (视差 0.55)
  ctx.save()
  const trunkOff = -cx * 0.55
  for (let i = Math.floor(trunkOff / 230) - 1; i < Math.floor((VIEW_W - trunkOff) / 230) + 2; i++) {
    const x = i * 230 + trunkOff + 40
    if (x < -80 || x > VIEW_W + 60) continue
    const tw = 14 + rnd(i * 3.3) * 8
    ctx.globalAlpha = 0.88
    ctx.fillStyle = '#173a30'
    ctx.beginPath()
    ctx.moveTo(x - tw / 2, 220)
    ctx.quadraticCurveTo(x - tw / 2 - 3, 120, x - tw * 0.36, 20)
    ctx.lineTo(x + tw * 0.36, 20)
    ctx.quadraticCurveTo(x + tw / 2 + 3, 120, x + tw / 2, 220)
    ctx.closePath()
    ctx.fill()
    // 树皮纹
    ctx.strokeStyle = '#0f2a22'
    ctx.lineWidth = 1.4
    ctx.globalAlpha = 0.6
    ctx.beginPath()
    ctx.moveTo(x - tw * 0.15, 208)
    ctx.quadraticCurveTo(x - tw * 0.2, 140, x - tw * 0.08, 64)
    ctx.moveTo(x + tw * 0.18, 200)
    ctx.quadraticCurveTo(x + tw * 0.22, 136, x + tw * 0.12, 86)
    ctx.stroke()
    // 枝桠
    ctx.fillStyle = '#173a30'
    ctx.globalAlpha = 0.85
    ctx.beginPath()
    ctx.moveTo(x + tw * 0.3, 96)
    ctx.quadraticCurveTo(x + 48, 82, x + 76, 92)
    ctx.quadraticCurveTo(x + 46, 92, x + tw * 0.34, 106)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(x - tw * 0.3, 66)
    ctx.quadraticCurveTo(x - 40, 56, x - 62, 66)
    ctx.quadraticCurveTo(x - 38, 66, x - tw * 0.32, 76)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 顶部林冠垂叶 (视差 0.6) 与底部蕨类
  ctx.save()
  ctx.globalAlpha = 0.9
  ctx.fillStyle = '#14352b'
  const canOff = -cx * 0.6
  for (let i = Math.floor(canOff / 52) - 1; i < Math.floor((VIEW_W - canOff) / 52) + 2; i++) {
    const x = i * 52 + canOff
    const r = 20 + rnd(i * 2.7) * 12
    ctx.beginPath()
    ctx.arc(x, -4, r, 0, Math.PI)
    ctx.fill()
    // 垂叶
    ctx.beginPath()
    ctx.moveTo(x + 8, 6)
    ctx.quadraticCurveTo(x + 12, 24, x + 4, 34)
    ctx.quadraticCurveTo(x + 4, 20, x, 8)
    ctx.closePath()
    ctx.fill()
  }
  // 底部蕨类剪影
  ctx.fillStyle = '#12352a'
  const fernOff = -cx * 0.68
  for (let i = Math.floor(fernOff / 34) - 1; i < Math.floor((VIEW_W - fernOff) / 34) + 2; i++) {
    const x = i * 34 + fernOff + 8
    ctx.beginPath()
    ctx.moveTo(x, 216)
    ctx.quadraticCurveTo(x - 6, 200, x - 16, 196)
    ctx.quadraticCurveTo(x - 6, 204, x - 2, 216)
    ctx.closePath()
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(x + 2, 216)
    ctx.quadraticCurveTo(x + 10, 202, x + 18, 198)
    ctx.quadraticCurveTo(x + 10, 206, x + 6, 216)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

// 喀斯特: 雾气淡青天空 / 多层峰林塔峰 / 山间雾带 / 竹丛 / 拱桥
function drawKarstTower(ctx, x, baseY, w, h, color, alpha, shade) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x - w / 2, baseY)
  ctx.quadraticCurveTo(x - w / 2 - 2, baseY - h * 0.48, x - w * 0.34, baseY - h * 0.82)
  ctx.quadraticCurveTo(x - w * 0.18, baseY - h * 1.02, x, baseY - h)
  ctx.quadraticCurveTo(x + w * 0.2, baseY - h * 1.0, x + w * 0.36, baseY - h * 0.78)
  ctx.quadraticCurveTo(x + w / 2 + 2, baseY - h * 0.4, x + w / 2, baseY)
  ctx.closePath()
  ctx.fill()
  if (shade) {
    // 背光侧暗面
    ctx.globalAlpha = alpha * 0.35
    ctx.fillStyle = '#2c4a44'
    ctx.beginPath()
    ctx.moveTo(x + w * 0.08, baseY - h * 0.99)
    ctx.quadraticCurveTo(x + w * 0.2, baseY - h * 0.98, x + w * 0.36, baseY - h * 0.78)
    ctx.quadraticCurveTo(x + w / 2 + 2, baseY - h * 0.4, x + w / 2, baseY)
    ctx.lineTo(x + w * 0.16, baseY)
    ctx.quadraticCurveTo(x + w * 0.2, baseY - h * 0.5, x + w * 0.08, baseY - h * 0.99)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}

function drawKarst(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#86bfcc'], [0.5, '#c6e3dd'], [1, '#eef5e6']])
  sunDisk(ctx, 348, 54, 15, '#fffef2', '255,252,224')
  // 飞鸟
  birdFlock(ctx, cx, frame, '#4a7a70', 0.45, 80, 0.14)
  // 远景峰林 (淡蓝灰)
  const layers = [
    { factor: 0.12, baseY: 206, minW: 44, maxW: 72, minH: 66, maxH: 116, period: 96, color: '#93b8b6', alpha: 0.5, shade: false, seed: 1.1 },
    { factor: 0.25, baseY: 212, minW: 50, maxW: 82, minH: 78, maxH: 132, period: 128, color: '#719f92', alpha: 0.72, shade: true, seed: 3.7 },
    { factor: 0.44, baseY: 218, minW: 42, maxW: 66, minH: 44, maxH: 76, period: 158, color: '#4a7c68', alpha: 0.9, shade: true, seed: 6.3 }
  ]
  for (let li = 0; li < layers.length; li++) {
    const L = layers[li]
    const off = -cx * L.factor
    for (let i = Math.floor(off / L.period) - 1; i < Math.floor((VIEW_W - off) / L.period) + 2; i++) {
      const x = i * L.period + off + (rnd(i * 5.7 + L.seed) - 0.5) * L.period * 0.5
      if (x < -70 || x > VIEW_W + 70) continue
      const w = L.minW + rnd(i * 2.9 + L.seed) * (L.maxW - L.minW)
      const h = L.minH + rnd(i * 8.1 + L.seed) * (L.maxH - L.minH)
      drawKarstTower(ctx, x, L.baseY, w, h, L.color, L.alpha, L.shade)
      // 近景塔峰加植被斑点
      if (li === 2) {
        ctx.save()
        ctx.globalAlpha = 0.45
        ctx.fillStyle = '#2f5c4c'
        for (let k = 0; k < 4; k++) {
          ctx.beginPath()
          ctx.arc(x - w * 0.28 + rnd(i * 3.1 + k) * w * 0.55, L.baseY - h * (0.5 + rnd(i * k + 1.7) * 0.42), 2.5 + rnd(i + k) * 2, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }
    }
    // 层间雾带
    if (li < 2) {
      ctx.save()
      ctx.globalAlpha = 0.24 - li * 0.06
      ctx.fillStyle = '#ffffff'
      const my = 164 + li * 24
      ctx.beginPath()
      ctx.moveTo(0, my)
      for (let x = 0; x <= VIEW_W; x += 40) {
        ctx.quadraticCurveTo(x + 20, my + Math.sin((x + cx * (0.12 + li * 0.1) + frame * 0.3) * 0.03) * 5, x + 40, my)
      }
      ctx.lineTo(VIEW_W, my + 18)
      ctx.lineTo(0, my + 18)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  }
  // 前景竹丛 (视差 0.6)
  ctx.save()
  const bambooOff = -cx * 0.6
  for (let i = Math.floor(bambooOff / 120) - 1; i < Math.floor((VIEW_W - bambooOff) / 120) + 2; i++) {
    const x = i * 120 + bambooOff + 40
    if (x < -50 || x > VIEW_W + 40) continue
    ctx.strokeStyle = '#2f5f48'
    ctx.fillStyle = '#356f50'
    ctx.lineCap = 'round'
    const sway = Math.sin(frame * 0.02 + i) * 4
    for (let k = 0; k < 3; k++) {
      const bx = x + k * 12
      const bh = 46 + rnd(i * 3.1 + k) * 26
      ctx.globalAlpha = 0.75
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(bx, 216)
      ctx.quadraticCurveTo(bx + sway * 0.4, 216 - bh * 0.5, bx + sway, 216 - bh)
      ctx.stroke()
      for (let n = 1; n <= 3; n++) {
        const ly = 216 - bh * (n / 4)
        const lx = bx + sway * (n / 4) * (n / 4)
        ctx.beginPath()
        ctx.moveTo(lx, ly)
        ctx.quadraticCurveTo(lx + 8, ly - 5, lx + 16, ly - 3)
        ctx.quadraticCurveTo(lx + 9, ly - 1, lx, ly)
        ctx.closePath()
        ctx.fill()
      }
    }
  }
  ctx.restore()
}

// 雪山: 冷蓝天空 / 雪峰三层 (带受光面与雪帽) / 冰河谷 / 雪松林线
function drawSnowmountain(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#1d559c'], [0.48, '#5f9fd2'], [1, '#cfe9f7']])
  sunDisk(ctx, 420, 50, 16, '#fffef4', '255,250,225')
  for (let i = 0; i < 4; i++) {
    const span = 700
    const x = ((i * 170 + 30 - cx * 0.05 - frame * 0.03) % span + span) % span - 80
    cloud(ctx, x, 38 + (i % 2) * 22, 1.1 + (i % 2) * 0.3, '#f4fbff', 0.5)
  }
  // 远峰
  peakLayer(ctx, cx, 0.1, 212, 88, 150, 138, 11.3, {
    body: '#9fbfdc', light: '#c8e0f2', alpha: 0.72, snow: '#f8fcff', snowAlpha: 0.8, snowLine: 0.6
  })
  // 中峰 (主体雪山)
  peakLayer(ctx, cx, 0.22, 214, 76, 140, 168, 3.7, {
    body: '#5f86ad', light: '#9cc0de', alpha: 0.95, snow: '#f8fcff', snowAlpha: 0.95, snowLine: 0.58
  })
  // 近处雪坡
  ridgeLayer(ctx, cx, 0.4, 200, 12, '#dfeef8', 0.9, 2.1)
  ridgeLayer(ctx, cx, 0.46, 208, 8, '#7fa2c0', 0.75, 4.6)
  // 雪松林线
  treeLine(ctx, cx, 0.52, 214, 18, 34, 22, '#24465a', 0.85, 8.1)
  // 近景雪松带
  treeLine(ctx, cx, 0.62, 218, 26, 44, 30, '#1a3648', 0.92, 12.4)
}

// 北极圈: 极夜星空 / 极光帷幕 / 月亮 / 冰川与浮冰 / 极地小屋
function auroraRibbon(ctx, cx, frame, baseY, amp, wavelength, phase, alpha, topRgb, midRgb) {
  const g = ctx.createLinearGradient(0, baseY - 120, 0, baseY + 34)
  g.addColorStop(0, `rgba(${topRgb},0)`)
  g.addColorStop(0.28, `rgba(${topRgb},${alpha})`)
  g.addColorStop(0.62, `rgba(${midRgb},${alpha * 0.72})`)
  g.addColorStop(1, `rgba(${midRgb},0)`)
  ctx.fillStyle = g
  ctx.beginPath()
  const pts = []
  for (let x = 0; x <= VIEW_W; x += 10) {
    const wx = x + cx * 0.04
    const yTop = baseY - 96 +
      Math.sin((wx + frame * 0.5) * wavelength + phase) * amp +
      Math.sin((wx - frame * 0.3) * wavelength * 2.3 + phase * 2) * amp * 0.35
    const len = 58 + Math.sin(wx * 0.011 + phase) * 18
    pts.push([x, yTop, yTop + len])
  }
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1])
  for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][2])
  ctx.closePath()
  ctx.fill()
}

function drawArctic(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#040b22'], [0.42, '#0a2145'], [0.76, '#144266'], [1, '#2b6d86']])
  // 星空 (视差 0.03)
  ctx.save()
  const starOff = -cx * 0.03
  for (let i = 0; i < 64; i++) {
    const sx = rnd(i * 3.7 + 1) * VIEW_W + starOff
    const wrapped = ((sx % VIEW_W) + VIEW_W) % VIEW_W
    const sy = rnd(i * 5.3 + 2) * 150
    const tw = 0.45 + 0.45 * Math.sin(frame * 0.05 + i * 1.7)
    ctx.globalAlpha = tw * 0.9
    ctx.fillStyle = i % 5 === 0 ? '#cfe8ff' : '#ffffff'
    const s = rnd(i * 7.1) > 0.82 ? 1.8 : 1
    ctx.fillRect(wrapped, sy, s, s)
  }
  ctx.restore()
  // 极光帷幕 (3 条, 缓慢波动)
  auroraRibbon(ctx, cx, frame, 150, 14, 0.012, 0.4, 0.5, '80,255,176', '96,168,255')
  auroraRibbon(ctx, cx, frame, 128, 11, 0.017, 2.2, 0.36, '120,255,214', '156,120,255')
  auroraRibbon(ctx, cx, frame, 166, 9, 0.021, 4.6, 0.24, '168,255,196', '72,200,240')
  // 月亮
  glow(ctx, 84, 44, 46, '200,225,255', 0.28)
  ctx.fillStyle = '#e8f2ff'
  ctx.beginPath()
  ctx.arc(84, 44, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#c8daee'
  ctx.beginPath()
  ctx.arc(80, 41, 2.6, 0, Math.PI * 2)
  ctx.arc(88, 49, 1.8, 0, Math.PI * 2)
  ctx.fill()
  // 远处冰川山
  peakLayer(ctx, cx, 0.12, 210, 46, 96, 140, 2.9, {
    body: '#1b4768', light: '#3a7296', alpha: 0.85, snow: '#bfe2f4', snowAlpha: 0.65, snowLine: 0.66
  })
  // 中景冰原台地
  ctx.save()
  const iceOff = -cx * 0.28
  for (let i = Math.floor(iceOff / 170) - 1; i < Math.floor((VIEW_W - iceOff) / 170) + 2; i++) {
    const x = i * 170 + iceOff
    const h = 26 + rnd(i * 3.3) * 26
    ctx.globalAlpha = 0.9
    ctx.fillStyle = '#2e6c8c'
    ctx.beginPath()
    ctx.moveTo(x - 30, 214)
    ctx.lineTo(x - 24, 214 - h)
    ctx.lineTo(x + 42, 212 - h * 0.92)
    ctx.lineTo(x + 56, 214)
    ctx.closePath()
    ctx.fill()
    // 冰面亮边
    ctx.globalAlpha = 0.65
    ctx.fillStyle = '#d8f4ff'
    ctx.beginPath()
    ctx.moveTo(x - 24, 214 - h)
    ctx.lineTo(x + 42, 212 - h * 0.92)
    ctx.lineTo(x + 46, 208 - h * 0.86)
    ctx.lineTo(x - 20, 208 - h * 0.9)
    ctx.closePath()
    ctx.fill()
    // 冰裂纹
    ctx.globalAlpha = 0.3
    ctx.strokeStyle = '#0f3a58'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x - 10, 214 - h * 0.5)
    ctx.lineTo(x + 4, 214 - h * 0.8)
    ctx.lineTo(x + 18, 214 - h * 0.4)
    ctx.moveTo(x + 22, 214 - h * 0.66)
    ctx.lineTo(x + 34, 214 - h * 0.3)
    ctx.stroke()
  }
  ctx.restore()
  // 浮冰海面 (近景)
  ctx.save()
  ctx.globalAlpha = 0.9
  ctx.fillStyle = '#1c4c6c'
  ctx.fillRect(0, 206, VIEW_W, 50)
  const floeOff = -cx * 0.46
  for (let i = Math.floor(floeOff / 96) - 1; i < Math.floor((VIEW_W - floeOff) / 96) + 2; i++) {
    const x = i * 96 + floeOff + (rnd(i * 2.3) - 0.5) * 40
    const y = 206 + rnd(i * 4.1) * 8
    const w = 26 + rnd(i * 6.7) * 30
    ctx.globalAlpha = 0.88
    ctx.fillStyle = '#cfeaf6'
    ctx.beginPath()
    ctx.moveTo(x - w / 2, y + 4)
    ctx.lineTo(x - w * 0.28, y)
    ctx.lineTo(x + w * 0.3, y + 0.8)
    ctx.lineTo(x + w / 2, y + 4)
    ctx.closePath()
    ctx.fill()
    ctx.globalAlpha = 0.5
    ctx.fillStyle = '#8fc2dc'
    ctx.fillRect(x - w * 0.42, y + 3.4, w * 0.84, 1.6)
  }
  // 极地小屋剪影 (中景冰原上)
  const igOff = -cx * 0.3
  const igx = ((igOff % 900) + 900) % 900 + 220
  if (igx > -40 && igx < VIEW_W + 40) {
    ctx.globalAlpha = 0.95
    ctx.fillStyle = '#e8f4fc'
    ctx.beginPath()
    ctx.arc(igx, 196, 15, Math.PI, Math.PI * 2)
    ctx.fill()
    ctx.fillRect(igx - 15, 196, 30, 6)
    ctx.fillStyle = '#9fc4dc'
    ctx.beginPath()
    ctx.arc(igx, 196, 15, Math.PI, Math.PI * 1.42)
    ctx.lineTo(igx - 4, 196)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#2c4a5e'
    ctx.beginPath()
    ctx.arc(igx + 1, 202, 5, Math.PI, Math.PI * 2)
    ctx.fill()
    // 冰屋烟囱暖光
    ctx.fillStyle = '#f8c870'
    ctx.fillRect(igx + 10, 183, 3, 4)
  }
  ctx.restore()
}

// 西伯利亚: 灰蓝阴郁黄昏天空 / 针叶林海 / 废弃木屋与输电铁塔 / 雪原与冻河
function drawSiberia(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#37475f'], [0.5, '#6e8195'], [0.78, '#b3b4ac'], [1, '#d9c9ae']])
  // 低垂惨白太阳
  glow(ctx, 396, 150, 110, '255,214,160', 0.3)
  ctx.fillStyle = 'rgba(255,236,205,0.85)'
  ctx.beginPath()
  ctx.arc(396, 150, 15, 0, Math.PI * 2)
  ctx.fill()
  // 远山/针叶林海 (视差 0.14)
  treeLine(ctx, cx, 0.12, 206, 34, 62, 26, '#5d7382', 0.5, 2.2)
  // 雾带
  ctx.save()
  ctx.globalAlpha = 0.25
  ctx.fillStyle = '#d8dee2'
  ctx.fillRect(0, 168, VIEW_W, 18)
  ctx.restore()
  // 中景针叶林
  treeLine(ctx, cx, 0.24, 212, 50, 88, 36, '#3d5560', 0.75, 5.6)
  // 废弃工业与木屋剪影 (视差 0.42)
  ctx.save()
  const indOff = -cx * 0.42
  for (let i = Math.floor(indOff / 420) - 1; i < Math.floor((VIEW_W - indOff) / 420) + 2; i++) {
    const x = i * 420 + indOff + 80
    if (x < -160 || x > VIEW_W + 40) continue
    ctx.globalAlpha = 0.85
    ctx.fillStyle = '#2c3f4a'
    // 输电铁塔
    const tx = x + 24
    ctx.strokeStyle = '#2c3f4a'
    ctx.lineWidth = 1.6
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(tx - 9, 208)
    ctx.lineTo(tx, 150)
    ctx.lineTo(tx + 9, 208)
    ctx.moveTo(tx - 6, 194)
    ctx.lineTo(tx + 6, 194)
    ctx.moveTo(tx - 4, 180)
    ctx.lineTo(tx + 4, 180)
    ctx.moveTo(tx - 7, 188)
    ctx.lineTo(tx + 7, 188)
    ctx.moveTo(tx - 14, 164)
    ctx.lineTo(tx + 14, 164)
    ctx.stroke()
    // 电线 (下垂弧线)
    ctx.globalAlpha = 0.4
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(tx + 14, 164)
    ctx.quadraticCurveTo(tx + 140, 186, tx + 250, 162)
    ctx.stroke()
    // 木屋
    ctx.globalAlpha = 0.88
    ctx.fillStyle = '#2a3c46'
    ctx.fillRect(x + 76, 186, 42, 22)
    ctx.beginPath()
    ctx.moveTo(x + 70, 186)
    ctx.lineTo(x + 97, 172)
    ctx.lineTo(x + 124, 186)
    ctx.closePath()
    ctx.fill()
    // 屋顶积雪
    ctx.fillStyle = '#dbe6ee'
    ctx.globalAlpha = 0.9
    ctx.beginPath()
    ctx.moveTo(x + 70, 186)
    ctx.lineTo(x + 97, 172)
    ctx.lineTo(x + 124, 186)
    ctx.lineTo(x + 120, 186)
    ctx.lineTo(x + 97, 176)
    ctx.lineTo(x + 74, 186)
    ctx.closePath()
    ctx.fill()
    // 烟囱与烟
    ctx.fillStyle = '#2a3c46'
    ctx.fillRect(x + 110, 170, 6, 12)
    for (let k = 0; k < 4; k++) {
      const sy = 168 - k * 11 - ((frame * 0.15) % 11)
      ctx.globalAlpha = 0.16 - k * 0.03
      ctx.fillStyle = '#e8eef2'
      ctx.beginPath()
      ctx.arc(x + 113 + Math.sin(frame * 0.02 + k) * 3 + k * 3, sy, 3 + k * 1.8, 0, Math.PI * 2)
      ctx.fill()
    }
    // 木屋暖光小窗
    ctx.globalAlpha = 0.85
    ctx.fillStyle = '#f0b860'
    ctx.fillRect(x + 84, 192, 5, 5)
  }
  ctx.restore()
  // 近景雪原带
  ctx.save()
  ctx.globalAlpha = 0.95
  ctx.fillStyle = '#dbe6ee'
  ctx.beginPath()
  ctx.moveTo(0, 206)
  for (let x = 0; x <= VIEW_W; x += 32) {
    const wx = x - cx * 0.56
    ctx.quadraticCurveTo(x + 16, 200 + Math.sin(wx * 0.03) * 4, x + 32, 206 + Math.sin(wx * 0.017) * 3)
  }
  ctx.lineTo(VIEW_W, 232)
  ctx.lineTo(0, 232)
  ctx.closePath()
  ctx.fill()
  // 雪原阴影
  ctx.globalAlpha = 0.45
  ctx.fillStyle = '#a8bfd0'
  ctx.beginPath()
  ctx.moveTo(0, 214)
  for (let x = 0; x <= VIEW_W; x += 32) {
    const wx = x - cx * 0.56
    ctx.quadraticCurveTo(x + 16, 210 + Math.sin(wx * 0.028 + 1.3) * 3, x + 32, 214 + Math.sin(wx * 0.015 + 0.7) * 2)
  }
  ctx.lineTo(VIEW_W, 232)
  ctx.lineTo(0, 232)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  // 近景雪松
  treeLine(ctx, cx, 0.64, 216, 22, 44, 52, '#1d2f3a', 0.92, 9.3)
}

// 太空基地: 深空星海 / 星云 / 行星与光环 / 轨道空间站与太阳能板 / 金属桁架
function drawSpacebase(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#040716'], [0.45, '#0a1530'], [0.8, '#13264c'], [1, '#1d3a68']])
  // 星云柔光
  glow(ctx, 140 - cx * 0.02, 70, 120, '90,120,255', 0.16)
  glow(ctx, 420 - cx * 0.03, 120, 100, '180,90,255', 0.12)
  // 星空 (视差 0.03, 闪烁)
  ctx.save()
  const span = 1200
  const starOff = -cx * 0.03
  for (let i = 0; i < 96; i++) {
    const wx = rnd(i * 3.1 + 0.7) * span
    const sx = ((wx + starOff) % span + span) % span - 120
    if (sx < -4 || sx > VIEW_W + 4) continue
    const sy = rnd(i * 5.7 + 1.3) * 178
    const tw = 0.4 + 0.55 * Math.sin(frame * 0.04 + i * 1.9)
    ctx.globalAlpha = Math.max(0.08, tw) * 0.95
    ctx.fillStyle = i % 7 === 0 ? '#bfe4ff' : i % 11 === 0 ? '#ffd8a8' : '#ffffff'
    const s = rnd(i * 7.3 + 2.1) > 0.85 ? 1.8 : 1
    ctx.fillRect(sx, sy, s, s)
  }
  ctx.restore()
  // 行星 (带大气辉光与横向云带)
  ctx.save()
  const px = 402 - cx * 0.05
  const py = 104
  const pr = 58
  glow(ctx, px, py, pr * 2.1, '120,190,255', 0.28)
  const pg = ctx.createRadialGradient(px - pr * 0.35, py - pr * 0.35, pr * 0.1, px, py, pr)
  pg.addColorStop(0, '#8fd0f0')
  pg.addColorStop(0.45, '#3c86c8')
  pg.addColorStop(1, '#123a6e')
  ctx.fillStyle = pg
  ctx.beginPath()
  ctx.arc(px, py, pr, 0, Math.PI * 2)
  ctx.fill()
  // 云带 (横向弧带)
  ctx.globalAlpha = 0.22
  ctx.fillStyle = '#e8f6ff'
  for (let k = -2; k <= 2; k++) {
    ctx.beginPath()
    ctx.arc(px, py + k * 14, pr * 0.88, Math.PI * 0.12, Math.PI * 0.88)
    ctx.lineTo(px + pr * 0.88, py + k * 14)
    ctx.closePath()
    ctx.fill()
  }
  // 背光暗面
  ctx.globalAlpha = 0.34
  ctx.fillStyle = '#061a34'
  ctx.beginPath()
  ctx.arc(px + pr * 0.32, py + pr * 0.22, pr * 0.82, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // 远景轨道空间站 (视差 0.18): 中枢舱 + 太阳能板 + 桁架 + 信号灯
  ctx.save()
  const stOff = -cx * 0.18
  for (let i = Math.floor(stOff / 520) - 1; i < Math.floor((VIEW_W - stOff) / 520) + 2; i++) {
    const x = i * 520 + stOff + 60
    if (x < -180 || x > VIEW_W + 120) continue
    const y = 74 + (i % 2) * 22
    ctx.globalAlpha = 0.72
    ctx.fillStyle = '#5c7694'
    ctx.fillRect(x, y, 70, 16)
    ctx.fillStyle = '#8aa6c2'
    ctx.fillRect(x + 6, y + 3, 58, 4)
    // 桁架
    ctx.strokeStyle = '#49627c'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(x + 70, y + 8)
    ctx.lineTo(x + 118, y + 8)
    ctx.moveTo(x + 70, y)
    ctx.lineTo(x + 118, y + 16)
    ctx.moveTo(x + 70, y + 16)
    ctx.lineTo(x + 118, y)
    ctx.stroke()
    // 太阳能板 (蓝色网格)
    ctx.fillStyle = '#1e4e8c'
    for (const bx of [x - 66, x + 122]) {
      ctx.fillRect(bx, y - 12, 62, 32)
      ctx.strokeStyle = '#5c9ae0'
      ctx.lineWidth = 0.8
      for (let gx = bx + 10; gx < bx + 62; gx += 10) {
        ctx.beginPath(); ctx.moveTo(gx, y - 12); ctx.lineTo(gx, y + 20); ctx.stroke()
      }
      ctx.beginPath()
      ctx.moveTo(bx, y + 4); ctx.lineTo(bx + 62, y + 4)
      ctx.stroke()
      ctx.fillStyle = '#2a5ea8'
      ctx.fillRect(bx, y - 12, 62, 32)
      ctx.fillStyle = '#1e4e8c'
      ctx.fillRect(bx + 1, y - 11, 60, 30)
    }
    // 信号灯 (闪烁)
    ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(frame * 0.06 + i))
    ctx.fillStyle = '#ff5a3c'
    ctx.beginPath(); ctx.arc(x + 35, y - 4, 2, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = '#5ce8ff'
    ctx.beginPath(); ctx.arc(x - 66, y - 14, 1.6, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.arc(x + 184, y - 14, 1.6, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
  // 中景基地设施 (视差 0.34): 塔台 / 天线 / 停泊臂
  ctx.save()
  const baseOff = -cx * 0.34
  for (let i = Math.floor(baseOff / 380) - 1; i < Math.floor((VIEW_W - baseOff) / 380) + 2; i++) {
    const x = i * 380 + baseOff + 90
    if (x < -120 || x > VIEW_W + 80) continue
    ctx.globalAlpha = 0.9
    ctx.fillStyle = '#243c5c'
    // 基座与塔身
    ctx.fillRect(x, 186, 54, 34)
    ctx.fillRect(x + 18, 132, 18, 54)
    ctx.fillRect(x + 24, 112, 6, 22)
    // 平台横梁
    ctx.fillRect(x - 14, 168, 82, 6)
    // 窗灯
    ctx.fillStyle = '#ffd66a'
    for (let k = 0; k < 4; k++) ctx.fillRect(x + 7 + k * 12, 194, 5, 8)
    ctx.fillStyle = '#5ce8ff'
    ctx.fillRect(x + 24, 142, 6, 4)
    // 天线
    ctx.strokeStyle = '#3a587c'
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(x + 27, 112); ctx.lineTo(x + 27, 96)
    ctx.moveTo(x + 19, 102); ctx.lineTo(x + 35, 102)
    ctx.moveTo(x + 23, 98); ctx.lineTo(x + 31, 98)
    ctx.stroke()
    ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(frame * 0.08 + i * 1.7))
    ctx.fillStyle = '#ff5a3c'
    ctx.beginPath(); ctx.arc(x + 27, 94, 2, 0, Math.PI * 2); ctx.fill()
    // 停泊臂
    ctx.globalAlpha = 0.8
    ctx.fillStyle = '#1e3450'
    ctx.fillRect(x + 72, 176, 46, 8)
    ctx.fillRect(x + 110, 168, 8, 20)
  }
  ctx.restore()
  // 近景金属结构剪影 (视差 0.58): 甲板护栏与管线
  ctx.save()
  ctx.globalAlpha = 0.92
  ctx.fillStyle = '#0e1c30'
  const nearOff = -cx * 0.58
  for (let i = Math.floor(nearOff / 160) - 1; i < Math.floor((VIEW_W - nearOff) / 160) + 2; i++) {
    const x = i * 160 + nearOff
    ctx.fillRect(x, 218, 100, 24)
    ctx.fillRect(x + 12, 198, 6, 22)
    ctx.fillRect(x + 78, 198, 6, 22)
    ctx.fillRect(x, 196, 96, 4)
    ctx.fillStyle = '#28507c'
    ctx.fillRect(x + 4, 220, 60, 3)
    ctx.fillStyle = '#0e1c30'
  }
  ctx.restore()
}

// 地下军事基地: 岩洞穹顶 / 钟乳石 / 混凝土掩体墙 / 管线与警示灯 / 钢梁支护
function drawUnderground(ctx, cx, W, frame) {
  skyGradient(ctx, [[0, '#070605'], [0.35, '#14100c'], [0.72, '#221a12'], [1, '#302418']])
  // 远景隧道微光 (视差 0.08)
  for (let i = 0; i < 4; i++) {
    const span = 760
    const gx = ((i * 210 + 90 - cx * 0.08) % span + span) % span - 90
    glow(ctx, gx, 132, 74, '255,176,96', 0.1)
  }
  // 顶部岩层与钟乳石 (视差 0.12)
  ctx.save()
  ctx.globalAlpha = 0.95
  ctx.fillStyle = '#120e0a'
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(VIEW_W, 0)
  for (let x = VIEW_W; x >= 0; x -= 24) {
    const wx = x - cx * 0.12
    ctx.lineTo(x, 34 + Math.sin(wx * 0.03) * 12 + Math.sin(wx * 0.071 + 1.2) * 6)
  }
  ctx.closePath()
  ctx.fill()
  const stalOff = -cx * 0.12
  for (let i = Math.floor(stalOff / 46) - 1; i < Math.floor((VIEW_W - stalOff) / 46) + 2; i++) {
    const x = i * 46 + stalOff + 12
    const len = 18 + rnd(i * 2.9 + 1.1) * 34
    ctx.beginPath()
    ctx.moveTo(x - 7, 26)
    ctx.lineTo(x + rnd(i * 4.3) * 6 - 3, 26 + len)
    ctx.lineTo(x + 8, 26)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
  // 远景隧道拱形钢架 (视差 0.2)
  ctx.save()
  const archOff = -cx * 0.2
  for (let i = Math.floor(archOff / 210) - 1; i < Math.floor((VIEW_W - archOff) / 210) + 2; i++) {
    const x = i * 210 + archOff + 40
    if (x < -120 || x > VIEW_W + 120) continue
    ctx.globalAlpha = 0.75
    ctx.strokeStyle = '#2c241a'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.arc(x + 70, 168, 78, Math.PI, Math.PI * 2)
    ctx.stroke()
    ctx.strokeStyle = '#3c3224'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(x + 70, 168, 78, Math.PI, Math.PI * 2)
    ctx.stroke()
    // 拱顶灯
    ctx.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(frame * 0.05 + i * 1.4))
    ctx.fillStyle = '#ffb450'
    ctx.beginPath()
    ctx.arc(x + 70, 90, 3, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
  // 中景混凝土掩体墙 + 管线 + 警示斜纹 (视差 0.34)
  ctx.save()
  const wallOff = -cx * 0.34
  ctx.globalAlpha = 0.9
  ctx.fillStyle = '#2a241c'
  ctx.fillRect(0, 168, VIEW_W, 50)
  // 墙体分缝
  ctx.strokeStyle = '#17130e'
  ctx.lineWidth = 1.4
  for (let i = Math.floor(wallOff / 64) - 1; i < Math.floor((VIEW_W - wallOff) / 64) + 2; i++) {
    const x = i * 64 + wallOff
    ctx.beginPath()
    ctx.moveTo(x, 168)
    ctx.lineTo(x, 218)
    ctx.stroke()
  }
  // 水平管线
  ctx.strokeStyle = '#4a3e2e'
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(0, 180)
  ctx.lineTo(VIEW_W, 180)
  ctx.stroke()
  ctx.strokeStyle = '#6a5a40'
  ctx.lineWidth = 1.2
  ctx.beginPath()
  ctx.moveTo(0, 178.6)
  ctx.lineTo(VIEW_W, 178.6)
  ctx.stroke()
  // 管道法兰/阀门与警示块
  for (let i = Math.floor(wallOff / 128) - 1; i < Math.floor((VIEW_W - wallOff) / 128) + 2; i++) {
    const x = i * 128 + wallOff + 30
    if (x < -40 || x > VIEW_W + 40) continue
    ctx.fillStyle = '#5c5040'
    ctx.fillRect(x, 172, 8, 16)
    // 警示斜纹条
    ctx.fillStyle = '#d8a028'
    ctx.fillRect(x + 40, 196, 26, 8)
    ctx.strokeStyle = '#1c1610'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let k = 0; k < 4; k++) {
      ctx.moveTo(x + 40 + k * 7, 204)
      ctx.lineTo(x + 46 + k * 7, 196)
    }
    ctx.stroke()
    // 警示红灯
    ctx.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(frame * 0.09 + i * 2.1))
    ctx.fillStyle = '#ff4430'
    ctx.beginPath()
    ctx.arc(x + 64, 168 + 6, 2.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 0.9
  }
  ctx.restore()
  // 近景竖向钢梁与箱体剪影 (视差 0.55)
  ctx.save()
  const beamOff = -cx * 0.55
  for (let i = Math.floor(beamOff / 190) - 1; i < Math.floor((VIEW_W - beamOff) / 190) + 2; i++) {
    const x = i * 190 + beamOff + 50
    if (x < -60 || x > VIEW_W + 60) continue
    ctx.globalAlpha = 0.95
    ctx.fillStyle = '#14110d'
    ctx.fillRect(x, 0, 12, 218)
    ctx.fillRect(x + 3, 0, 2, 218)
    // 斜撑
    ctx.strokeStyle = '#14110d'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(x, 70)
    ctx.lineTo(x + 40, 40)
    ctx.moveTo(x + 12, 70)
    ctx.lineTo(x - 28, 40)
    ctx.stroke()
    // 弹药箱/物资堆剪影
    ctx.fillStyle = '#1c1813'
    ctx.fillRect(x + 34, 200, 34, 18)
    ctx.fillRect(x + 40, 188, 22, 14)
    ctx.strokeStyle = '#2e2820'
    ctx.lineWidth = 1
    ctx.strokeRect(x + 34, 200, 34, 18)
    ctx.strokeRect(x + 40, 188, 22, 14)
  }
  ctx.restore()
}

// === 主题注册表 ===
const THEMES = {
  jungle: {
    label: '丛林',
    skyColor: '#5c94fc',
    weather: 'fireflies',
    draw: drawJungle,
    tiles: {
      ground: { pattern: 'turf', top: '#3ca028', topHi: '#66cc4c', topLo: '#246018', body: '#7c4a1a', bodyHi: '#9a6228', bodyLo: '#5c2c0a', speck: '#54260a', accent: '#f4d84a' },
      fill: { pattern: 'soil', body: '#7c4a1a', bodyHi: '#95602a', bodyLo: '#5a2c0a', speck: '#4a2208' },
      high: { pattern: 'mossrock', base: '#888888', lite: '#aaaaaa', dark: '#555555', speck: '#6a6a6a', accent: '#3ca028' },
      platform: { pattern: 'sod', top: '#3ca028', topHi: '#62c04a', topLo: '#246018', body: '#7c4a1a', bodyLo: '#54280a', accent: '#9a6228' },
      pit: { pattern: 'river', deep: '#1a4c98', mid: '#2c68c0', surf: '#4c94e8', foam: '#a8d8ff', sparkle: '#e8f8ff' }
    }
  },
  grassland: {
    label: '草原',
    skyColor: '#7ec8f0',
    weather: 'pollen',
    draw: drawGrassland,
    tiles: {
      ground: { pattern: 'turf', top: '#6fc843', topHi: '#a4e86a', topLo: '#3f8a2a', body: '#8a5a32', bodyHi: '#a87444', bodyLo: '#5e3a1c', speck: '#6a4624', accent: '#fff0f8' },
      fill: { pattern: 'soil', body: '#8a5a32', bodyHi: '#a87444', bodyLo: '#5e3a1c', speck: '#6a4624' },
      high: { pattern: 'earthrock', base: '#8a6a44', lite: '#b08a5c', dark: '#5e4630', speck: '#6e5638', accent: '#6fc843' },
      platform: { pattern: 'sod', top: '#6fc843', topHi: '#a4e86a', topLo: '#3f8a2a', body: '#8a5a32', bodyLo: '#56341a', accent: '#c9a06a' },
      pit: { pattern: 'river', deep: '#1a5c84', mid: '#2782b4', surf: '#54b4dc', foam: '#c8f0ff', sparkle: '#ffffff' }
    }
  },
  forest: {
    label: '森林',
    skyColor: '#3f7a5c',
    weather: 'leaves',
    draw: drawForest,
    tiles: {
      ground: { pattern: 'moss', top: '#2f6e3a', topHi: '#5ca052', topLo: '#1b4424', body: '#3e3524', bodyHi: '#564a34', bodyLo: '#282116', speck: '#1e1912', accent: '#c84040' },
      fill: { pattern: 'loam', body: '#3e3524', bodyHi: '#564a34', bodyLo: '#282116', speck: '#1e1912' },
      high: { pattern: 'mossrock', base: '#5e6a60', lite: '#869488', dark: '#39443c', speck: '#4a574c', accent: '#3f8448' },
      platform: { pattern: 'log', top: '#3f8448', topHi: '#6cb462', topLo: '#235228', body: '#5a4328', bodyLo: '#3a2a16', accent: '#8a6a3a' },
      pit: { pattern: 'bog', deep: '#122a24', mid: '#1c4438', surf: '#357054', foam: '#7fb890', sparkle: '#c8e8b8' }
    }
  },
  karst: {
    label: '喀斯特',
    skyColor: '#a8d4d8',
    weather: 'mist',
    draw: drawKarst,
    tiles: {
      ground: { pattern: 'limestone', top: '#7fa06a', topHi: '#a8c88a', topLo: '#4e6a44', body: '#b0b8b0', bodyHi: '#d0d6cc', bodyLo: '#889088', speck: '#78827a', accent: '#6e8a5c' },
      fill: { pattern: 'limestone', body: '#a4ada6', bodyHi: '#c4cbc2', bodyLo: '#7c8882', speck: '#6a7670' },
      high: { pattern: 'karstcliff', base: '#9aa8a2', lite: '#c0ccc4', dark: '#68766f', speck: '#7e8a84', accent: '#5f8a5a' },
      platform: { pattern: 'slab', top: '#8ea87e', topHi: '#b8d0a4', topLo: '#5f7a56', body: '#98a49c', bodyLo: '#6c7872', accent: '#7c8a80' },
      pit: { pattern: 'cenote', deep: '#0f3e3c', mid: '#186a66', surf: '#38a89c', foam: '#b8f0e0', sparkle: '#e8fff8' }
    }
  },
  snowmountain: {
    label: '雪山',
    skyColor: '#6aa8d8',
    weather: 'snow',
    draw: drawSnowmountain,
    tiles: {
      ground: { pattern: 'snowrock', top: '#f4f8fc', topHi: '#ffffff', topLo: '#b4cce0', body: '#4c6478', bodyHi: '#66809a', bodyLo: '#364c60', speck: '#dce8f2', accent: '#a8c8e0' },
      fill: { pattern: 'darkrock', body: '#3e5568', bodyHi: '#557086', bodyLo: '#2b3f52', speck: '#6e8a9e' },
      high: { pattern: 'snowcrag', base: '#4a6278', lite: '#7894ac', dark: '#2d4256', speck: '#9cb8cc', accent: '#f4f8fc' },
      platform: { pattern: 'snowledge', top: '#f4f8fc', topHi: '#ffffff', topLo: '#a8c4dc', body: '#587288', bodyLo: '#3a5064', accent: '#cfe4f4' },
      pit: { pattern: 'crevasse', deep: '#0a1e30', mid: '#123250', surf: '#3a6a96', foam: '#c8e8ff', sparkle: '#e8f8ff' }
    }
  },
  arctic: {
    label: '北极圈',
    skyColor: '#0a2145',
    weather: 'snow',
    draw: drawArctic,
    tiles: {
      ground: { pattern: 'ice', top: '#f8fcff', topHi: '#ffffff', topLo: '#a8d4e8', body: '#4e94b8', bodyHi: '#7cc0dc', bodyLo: '#2e6c90', speck: '#d4f0fa', accent: '#ffffff' },
      fill: { pattern: 'iceblock', body: '#2f6a8c', bodyHi: '#4e94b8', bodyLo: '#1c4a6a', speck: '#8cc8e0' },
      high: { pattern: 'glacier', base: '#3a7a9e', lite: '#74b8d6', dark: '#1e5274', speck: '#a8dcee', accent: '#eefaff' },
      platform: { pattern: 'icefloe', top: '#f8fcff', topHi: '#ffffff', topLo: '#a8d4e8', body: '#5aa0c2', bodyLo: '#33708f', accent: '#c8ecf8' },
      pit: { pattern: 'lead', deep: '#04162e', mid: '#0a2c52', surf: '#1e5a8a', foam: '#9ad4ee', sparkle: '#ffffff' }
    }
  },
  siberia: {
    label: '西伯利亚',
    skyColor: '#6e8195',
    weather: 'blizzard',
    draw: drawSiberia,
    tiles: {
      ground: { pattern: 'permafrost', top: '#e6eef4', topHi: '#ffffff', topLo: '#a4b8c8', body: '#4a443c', bodyHi: '#645a4e', bodyLo: '#302a24', speck: '#78a8c0', accent: '#d8e8f2' },
      fill: { pattern: 'permafrostdeep', body: '#3c3630', bodyHi: '#544c42', bodyLo: '#26221e', speck: '#6a98b0' },
      high: { pattern: 'frozenrock', base: '#55606a', lite: '#7e8c98', dark: '#363f48', speck: '#9fb4c2', accent: '#d8e8f2' },
      platform: { pattern: 'frostplank', top: '#dbe7f0', topHi: '#ffffff', topLo: '#9fb4c4', body: '#6a5338', bodyLo: '#463522', accent: '#8e7250' },
      pit: { pattern: 'frozenlake', deep: '#0d2034', mid: '#183850', surf: '#4a7a9a', foam: '#c0e0f2', sparkle: '#e8f8ff' }
    }
  },
  underground: {
    label: '地下军事基地',
    skyColor: '#141413',
    weather: 'embers',
    draw: drawUnderground,
    tiles: {
      ground: { pattern: 'concrete', top: '#9a9488', topHi: '#c8c2b4', topLo: '#5e584e', body: '#4e4a44', bodyHi: '#6e6860', bodyLo: '#2e2a26', speck: '#b0a48c', accent: '#f4c838' },
      fill: { pattern: 'brickwork', body: '#3a3632', bodyHi: '#56504a', bodyLo: '#201e1c', speck: '#6a6054' },
      high: { pattern: 'bulkhead', base: '#4a5058', lite: '#76808c', dark: '#262c34', speck: '#a0b0c0', accent: '#f4c838' },
      platform: { pattern: 'grate', top: '#c8a040', topHi: '#f0d070', topLo: '#6a5018', body: '#3e4650', bodyLo: '#242a32', accent: '#f43018' },
      pit: { pattern: 'sump', deep: '#050a04', mid: '#0e1a0c', surf: '#2c4a18', foam: '#7ab030', sparkle: '#d0f070' }
    }
  },
  spacebase: {
    label: '太空基地',
    skyColor: '#0a1530',
    weather: 'sparks',
    draw: drawSpacebase,
    tiles: {
      ground: { pattern: 'deck', top: '#8fb8d8', topHi: '#d8f0ff', topLo: '#4a6e8c', body: '#3a4e60', bodyHi: '#5c7a92', bodyLo: '#253340', speck: '#ffd050', accent: '#28e8fc' },
      fill: { pattern: 'hull', body: '#2c3c4c', bodyHi: '#48607a', bodyLo: '#18242e', speck: '#6a8ca8' },
      high: { pattern: 'machine', base: '#3c5468', lite: '#668aa8', dark: '#1f3040', speck: '#9cc8e8', accent: '#28e8fc' },
      platform: { pattern: 'catwalk', top: '#e8b038', topHi: '#ffe078', topLo: '#8a5e14', body: '#4a5e72', bodyLo: '#2a3a4c', accent: '#28e8fc' },
      pit: { pattern: 'void', deep: '#02040c', mid: '#071226', surf: '#0e2648', foam: '#3a78b8', sparkle: '#9cd8ff' }
    }
  },
  desert: {
    label: '沙漠',
    skyColor: '#f8c868',
    weather: 'dust',
    draw: drawDesert,
    tiles: null
  },
  underwater: {
    label: '水下',
    skyColor: '#0a2868',
    weather: null,
    draw: drawUnderwater,
    tiles: null
  }
}

export function getTheme(id) {
  return THEMES[id] || THEMES.jungle
}

export function getThemeLabel(id) {
  return getTheme(id).label
}

export function getSkyColor(id) {
  return getTheme(id).skyColor
}

export function drawThemeBackground(ctx, themeId, cameraX, levelWidth, frame = 0) {
  const theme = getTheme(themeId)
  theme.draw(ctx, cameraX, levelWidth, frame)
}

// === 天气/氛围粒子层 (低透明度, 覆盖在瓦片之上、实体之下或之后) ===
function snowWeather(ctx, cameraX, frame, density, speed, streak) {
  ctx.save()
  const span = VIEW_W + 80
  const spanY = VIEW_H + 24
  for (let i = 0; i < density; i++) {
    const seed = i * 7.31 + 3
    const speedY = speed * (0.55 + rnd(seed) * 0.9)
    const y = ((rnd(seed + 2) * spanY + frame * speedY) % spanY) - 12
    const drift = Math.sin(frame * 0.03 + i) * 7
    const x = (((rnd(seed + 1) * span + drift - cameraX * (0.2 + rnd(seed + 3) * 0.25) - frame * 0.25) % span) + span) % span - 40
    const size = 0.9 + rnd(seed + 4) * 1.5
    ctx.globalAlpha = 0.32 + rnd(seed + 5) * 0.45
    ctx.fillStyle = '#ffffff'
    if (streak && i % 4 === 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x - 9, y + 2.5)
      ctx.stroke()
    } else {
      ctx.fillRect(x, y, size, size)
    }
  }
  ctx.restore()
}

function particleWeather(ctx, cameraX, frame, opts) {
  ctx.save()
  for (let i = 0; i < opts.count; i++) {
    const seed = i * 5.17 + opts.seed
    const spanX = VIEW_W + 60
    const baseX = rnd(seed) * spanX
    const x = ((baseX + Math.sin(frame * opts.sway + i) * opts.driftX - cameraX * opts.factor - frame * opts.speedX) % spanX + spanX) % spanX - 30
    const y = opts.yBase + Math.sin(frame * opts.swayY + i * 1.7) * opts.driftY + rnd(seed + 1) * opts.yRange
    const pulse = opts.pulse ? 0.45 + 0.55 * Math.abs(Math.sin(frame * 0.05 + i * 2.1)) : 1
    ctx.globalAlpha = opts.alpha * pulse
    ctx.fillStyle = opts.color
    if (opts.shape === 'fly') {
      ctx.beginPath()
      ctx.arc(x, y, 1.6, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = opts.alpha * pulse * 0.25
      ctx.beginPath()
      ctx.arc(x, y, 4.5, 0, Math.PI * 2)
      ctx.fill()
    } else if (opts.shape === 'leaf') {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(frame * 0.03 + i)
      ctx.fillRect(-2.4, -1.1, 4.8, 2.2)
      ctx.restore()
    } else if (opts.shape === 'streak') {
      ctx.strokeStyle = opts.color
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + 10, y + 1.5)
      ctx.stroke()
    } else {
      ctx.beginPath()
      ctx.arc(x, y, opts.size ? opts.size + rnd(seed + 2) * 1.2 : 1.2, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

export function drawThemeWeather(ctx, themeId, cameraX, frame = 0) {
  const weather = getTheme(themeId).weather
  if (!weather) return
  switch (weather) {
    case 'snow':
      snowWeather(ctx, cameraX, frame, themeId === 'arctic' ? 34 : 26, themeId === 'arctic' ? 0.5 : 0.85, false)
      break
    case 'blizzard':
      snowWeather(ctx, cameraX, frame, 30, 0.95, true)
      particleWeather(ctx, cameraX, frame, {
        count: 12, seed: 1.3, color: 'rgba(230,240,248,0.55)', shape: 'streak',
        yBase: 30, yRange: 180, driftX: 6, driftY: 10, sway: 0.05, swayY: 0.02, speedX: 1.4, factor: 0.35, alpha: 0.5
      })
      break
    case 'fireflies':
      particleWeather(ctx, cameraX, frame, {
        count: 14, seed: 2.7, color: '#fff4a0', shape: 'fly', pulse: true,
        yBase: 120, yRange: 75, driftX: 18, driftY: 12, sway: 0.035, swayY: 0.05, speedX: 0.15, factor: 0.4, alpha: 0.75
      })
      particleWeather(ctx, cameraX, frame, {
        count: 8, seed: 8.9, color: '#3f8a48', shape: 'leaf',
        yBase: 20, yRange: 150, driftX: 16, driftY: 10, sway: 0.02, swayY: 0.03, speedX: 0.4, factor: 0.5, alpha: 0.5
      })
      break
    case 'leaves':
      particleWeather(ctx, cameraX, frame, {
        count: 12, seed: 4.1, color: '#8fbc6a', shape: 'leaf',
        yBase: 10, yRange: 170, driftX: 20, driftY: 8, sway: 0.018, swayY: 0.025, speedX: 0.35, factor: 0.5, alpha: 0.55
      })
      particleWeather(ctx, cameraX, frame, {
        count: 10, seed: 6.3, color: '#fff0a0', shape: 'fly', pulse: true,
        yBase: 130, yRange: 70, driftX: 14, driftY: 10, sway: 0.04, swayY: 0.06, speedX: 0.12, factor: 0.4, alpha: 0.65
      })
      break
    case 'pollen':
      particleWeather(ctx, cameraX, frame, {
        count: 18, seed: 3.3, color: '#ffffff', shape: 'dot', size: 0.9,
        yBase: 60, yRange: 110, driftX: 22, driftY: 8, sway: 0.025, swayY: 0.03, speedX: 0.3, factor: 0.45, alpha: 0.65
      })
      break
    case 'dust':
      particleWeather(ctx, cameraX, frame, {
        count: 16, seed: 5.5, color: 'rgba(255,232,170,0.7)', shape: 'streak',
        yBase: 140, yRange: 60, driftX: 10, driftY: 4, sway: 0.03, swayY: 0.02, speedX: 1.1, factor: 0.45, alpha: 0.45
      })
      break
    case 'sparks':
      particleWeather(ctx, cameraX, frame, {
        count: 14, seed: 6.1, color: '#bfe8ff', shape: 'fly', pulse: true,
        yBase: 40, yRange: 170, driftX: 10, driftY: 8, sway: 0.03, swayY: 0.04, speedX: 0.25, factor: 0.4, alpha: 0.6
      })
      particleWeather(ctx, cameraX, frame, {
        count: 8, seed: 9.3, color: '#ffd66a', shape: 'dot', size: 0.9,
        yBase: 20, yRange: 150, driftX: 14, driftY: 6, sway: 0.02, swayY: 0.03, speedX: 0.35, factor: 0.5, alpha: 0.4
      })
      break
    case 'embers':
      particleWeather(ctx, cameraX, frame, {
        count: 12, seed: 7.7, color: 'rgba(255,180,96,0.75)', shape: 'dot', size: 1,
        yBase: 120, yRange: 110, driftX: 12, driftY: 10, sway: 0.025, swayY: 0.04, speedX: 0.18, factor: 0.45, alpha: 0.5
      })
      break
    case 'mist':
      ctx.save()
      ctx.fillStyle = '#ffffff'
      for (let i = 0; i < 3; i++) {
        const y = 190 + i * 16
        ctx.globalAlpha = 0.06 + i * 0.015
        ctx.beginPath()
        ctx.moveTo(0, y)
        for (let x = 0; x <= VIEW_W; x += 48) {
          ctx.quadraticCurveTo(x + 24, y + Math.sin((x - cameraX * 0.3 + frame * 0.35) * 0.025 + i) * 4, x + 48, y)
        }
        ctx.lineTo(VIEW_W, y + 12)
        ctx.lineTo(0, y + 12)
        ctx.closePath()
        ctx.fill()
      }
      ctx.restore()
      break
    default:
      break
  }
}
