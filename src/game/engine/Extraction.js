import { GAME_WIDTH } from '../constants.js'

// === 过关接应载具 (Extraction) ===
//
// 玩家越过分段终点 (旗杆) 后进入 levelclear 过渡: 按关卡场景派出不同接应载具,
// 载入 → 玩家跑向载具登机 → 载具离开, 全程配合音量变化:
//   大声 (来接时) → 小声 (停稳怠机) → 大声 (启动离开)
//
// 载具类型 (按关卡主题):
//   helicopter 直升机  —— 草原/森林/喀斯特/太空基地
//   walker     步行战车 —— 沙漠/雪原/雪山/地下
//   submarine  潜水艇  —— 水下/北极圈

export const EXTRACT_APPROACH = 95 // 载具进场 (大声)
export const EXTRACT_IDLE = 105     // 停稳登机 (小声怠机)
export const EXTRACT_DEPART = 100   // 启动离开 (大声)
export const EXTRACT_TOTAL = EXTRACT_APPROACH + EXTRACT_IDLE + EXTRACT_DEPART // 300 帧 (5 秒)

export const EXTRACTION_BY_LEVEL = {
  1: { type: 'helicopter', name: '丛林救援直升机' },
  2: { type: 'walker', name: '沙漠步行战车' },
  3: { type: 'submarine', name: '深海接应潜艇' },
  4: { type: 'helicopter', name: '林区运输直升机' },
  5: { type: 'walker', name: '雪原步行战车' },
  6: { type: 'helicopter', name: '峰林救援直升机' },
  7: { type: 'walker', name: '雪山步行战车' },
  8: { type: 'submarine', name: '极地破冰潜艇' },
  9: { type: 'helicopter', name: '轨道运输直升机' },
  10: { type: 'walker', name: '地下重装步行车' }
}

export function getExtractionDef(level) {
  return EXTRACTION_BY_LEVEL[level] || { type: 'helicopter', name: '救援直升机' }
}

// 按关卡创建接应载具实体 (坐标基于当前冻结的摄像机)
export function createExtraction(game) {
  const def = getExtractionDef(game.currentLevel)
  const camX = game.camera ? game.camera.x : 0
  const p = game.player
  const playerX = p ? p.x : camX + GAME_WIDTH - 100
  // 停靠点: 玩家左侧一段距离, 且保持在当前屏幕可见范围内
  let stopX = playerX - 70
  stopX = Math.max(camX + 150, Math.min(camX + GAME_WIDTH - 110, stopX))
  const groundY = game.level && game.level.getGroundTop
    ? (game.level.getGroundTop(stopX - 24, 48, true) ?? 208)
    : 208
  const ex = {
    type: def.type,
    name: def.name,
    camX,
    stopX,
    groundY,
    elapsed: 0,
    phase: 'approach',
    x: camX - 150,
    y: groundY,
    soundLevel: 1,
    playerBoarded: false,
    boardHold: 0,
    boardX: stopX - 9,
    walkClock: 0,
    moving: true
  }
  // 初始化位置
  if (ex.type === 'helicopter') {
    ex.y = groundY - 110
  } else if (ex.type === 'submarine') {
    ex.y = groundY + 54
  } else {
    ex.y = groundY
  }
  return ex
}

// 更新接应载具 (仅 levelclear 状态调用)
export function updateExtraction(ex, game) {
  if (!ex) return
  const f = ex.elapsed
  ex.elapsed++
  const camX = ex.camX
  const leftStart = camX - 150
  const offRight = camX + GAME_WIDTH + 160
  const A = EXTRACT_APPROACH
  const I = EXTRACT_APPROACH + EXTRACT_IDLE

  if (f < A) ex.phase = 'approach'
  else if (f < I) ex.phase = 'idle'
  else if (f < EXTRACT_TOTAL) ex.phase = 'depart'
  else ex.phase = 'done'

  // ---- 位置轨迹 (分载具类型) ----
  if (ex.type === 'walker') {
    if (f < A) {
      const k = f / A
      const ease = 1 - Math.pow(1 - k, 2)
      ex.x = leftStart + (ex.stopX - leftStart) * ease
      ex.moving = true
    } else if (f < I) {
      ex.x = ex.stopX
      ex.moving = false
    } else {
      const k = Math.min(1, (f - I) / EXTRACT_DEPART)
      const ease = k * k
      ex.x = ex.stopX + (offRight - ex.stopX) * ease
      ex.moving = f < EXTRACT_TOTAL
    }
    ex.y = ex.groundY
  } else if (ex.type === 'helicopter') {
    // 落地接人: 滑橇底面贴合地面 (drawRescueHelicopter 起落滑橇在锚点 y+10)
    const landY = ex.groundY - 10
    const cruiseY = ex.groundY - 110
    if (f < A) {
      const k = f / A
      const ease = 1 - Math.pow(1 - k, 2)
      ex.x = leftStart + (ex.stopX - leftStart) * ease
      // 飞到停靠点上空后缓降落地: 前 45% 保持巡航高度, 后段落地缓冲
      const landK = Math.min(1, Math.max(0, (k - 0.45) / 0.55))
      const yEase = 1 - Math.pow(1 - landK, 2.2)
      ex.y = cruiseY + (landY - cruiseY) * (0.2 * ease + 0.8 * yEase)
      ex.moving = true
    } else if (f < I) {
      // 已落地停稳: 滑橇贴地不再悬停浮动
      ex.x = ex.stopX
      ex.y = landY
      ex.moving = false
    } else {
      const k = Math.min(1, (f - I) / EXTRACT_DEPART)
      // 启动离开: 先垂直升空再加速飞离
      const lift = Math.pow(Math.min(1, k * 1.35), 2)
      const fly = Math.pow(k, 2.2)
      ex.x = ex.stopX + (offRight - ex.stopX) * fly
      ex.y = landY - lift * 74 - fly * 8
      ex.moving = f < EXTRACT_TOTAL
    }
  } else { // submarine
    const dockY = ex.groundY - 34
    if (f < A) {
      const k = f / A
      const ease = 1 - Math.pow(1 - k, 2)
      ex.x = leftStart + (ex.stopX - leftStart) * ease
      ex.y = (ex.groundY + 54) + (dockY - (ex.groundY + 54)) * ease
      ex.moving = true
    } else if (f < I) {
      ex.x = ex.stopX
      ex.y = dockY + Math.sin(game.frame * 0.08) * 1.5
      ex.moving = false
    } else {
      const k = Math.min(1, (f - I) / EXTRACT_DEPART)
      const ease = k * k
      ex.x = ex.stopX + (offRight - ex.stopX) * ease
      ex.y = dockY + ease * 80
      ex.moving = f < EXTRACT_TOTAL
    }
  }

  // ---- 音量曲线: 大声接近 → 小声怠机 → 大声离开 ----
  const SETTLE = 38
  let lv
  if (f < A) {
    const settleStart = A - SETTLE
    if (f < settleStart) lv = 0.98 + Math.sin(game.frame * 0.4) * 0.02
    else lv = 0.98 + (0.30 - 0.98) * ((f - settleStart) / SETTLE)
  } else if (f < I) {
    lv = 0.28 + Math.sin(game.frame * 0.18) * 0.025
  } else if (f < EXTRACT_TOTAL) {
    const k = (f - I) / EXTRACT_DEPART
    if (k < 0.18) lv = 0.30 + (1.0 - 0.30) * (k / 0.18)
    else lv = 0.98 + Math.sin(game.frame * 0.5) * 0.02
  } else {
    lv = 0
  }
  ex.soundLevel = Math.max(0, Math.min(1, lv))

  // 步行战车步态时钟 (在逻辑更新里推进, 绘制层保持纯函数不写状态)
  if (ex.type === 'walker' && ex.moving) ex.walkClock++

  // ---- 玩家跑向载具并登机 ----
  // 进场阶段原地等待; 停稳后跑向舱门; 登机后隐藏 (跟随载具离开)
  const p = game.player
  if (p && !ex.playerBoarded) {
    if (ex.phase === 'approach') {
      p.vx = 0
      p.vy = 0
      p.state = 'stand'
      p.dir = 1
      p.aim = 0
    } else if (p.x > ex.boardX + 0.5 && ex.phase !== 'depart') {
      const spd = 1.55
      p.x = Math.max(ex.boardX, p.x - spd)
      p.dir = -1
      p.vx = -spd
      p.vy = 0
      p.state = 'run'
      p.aim = 0
      p.frame++
    } else {
      p.x = ex.boardX
      p.vx = 0
      p.vy = 0
      p.dir = -1
      p.state = 'stand'
      if (ex.phase === 'idle') ex.boardHold++
      if (ex.phase === 'depart' || ex.boardHold > 8) ex.playerBoarded = true
    }
  }
  if (p && ex.playerBoarded) {
    // 登机后藏在载具内, 跟随载具位置 (离开时不再单独绘制)
    p.x = ex.boardX
    p.vx = 0
    p.vy = 0
  }
}

// === 绘制: 接应载具 + 特效 ===
// 所有坐标为世界坐标, 内部减 camera.x 转屏幕坐标

function drawGroundShadow(ctx, sx, groundY, w, alpha) {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = '#000000'
  ctx.beginPath()
  ctx.arc(sx, groundY + 1, w, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// 接地/悬停特效 (尘土 / 下洗气流 / 水花) —— 确定性随机, 不污染战斗 RNG
function drawExtractionFx(ctx, sx, groundY, frame, type, phase, strength) {
  if (strength <= 0.01) return
  ctx.save()
  const n = type === 'submarine' ? 6 : 8
  for (let i = 0; i < n; i++) {
    const seed = i * 17.3 + 3.1
    const ph = (frame * (0.045 + (i % 3) * 0.012) + seed) % 1
    const dir = i % 2 === 0 ? 1 : -1
    const dist = (type === 'helicopter' ? 16 : 22) + ph * (type === 'helicopter' ? 34 : 30) * strength
    const px = sx + dir * dist
    const py = groundY - ph * (type === 'submarine' ? 58 : 15)
    ctx.globalAlpha = (1 - ph) * 0.42 * strength
    ctx.fillStyle = type === 'submarine' ? '#cfefff' : (type === 'helicopter' ? '#c9b89a' : '#8c7a66')
    const r = 1.5 + ph * 3.2
    ctx.beginPath()
    ctx.arc(px, py, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

// 直升机 (接应涂装: 军绿机身 + 橙色救援条 + 闪烁航灯 + 旋翼)
function drawRescueHelicopter(ctx, sx, sy, frame, phase, moving) {
  const body = '#39483c'
  const dark = '#1f2a22'
  const accent = '#fc8c28'
  const glass = '#8fe8ff'
  ctx.save()
  ctx.translate(sx, sy)
  // 机身倾斜: 前进时略前倾, 停稳水平
  const tilt = phase === 'approach' ? 0.08 : phase === 'depart' ? 0.13 : 0
  ctx.rotate(tilt)
  // 主旋翼 (高速旋转 + 停稳/离开转速变化)
  const spin = phase === 'idle' ? 0.55 : 1.0
  const blade = 26 + Math.sin(frame * (0.85 * spin + 0.15)) * 10
  ctx.strokeStyle = '#e8eef4'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(34 - blade, -4)
  ctx.lineTo(34 + blade, -4)
  ctx.stroke()
  ctx.strokeStyle = '#9aa8b4'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(34 - blade * 0.55, -6)
  ctx.lineTo(34 + blade * 0.55, -6)
  ctx.stroke()
  ctx.strokeStyle = dark
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(34, -4)
  ctx.lineTo(34, 2)
  ctx.stroke()
  // 尾梁
  ctx.fillStyle = body
  ctx.fillRect(2, 6, 20, 5)
  ctx.fillRect(2, 1, 4, 12)
  // 尾桨
  const tailSpin = Math.sin(frame * 1.3) * 5
  ctx.strokeStyle = '#e8eef4'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(0, 4 - tailSpin)
  ctx.lineTo(0, 4 + tailSpin)
  ctx.stroke()
  // 机身椭圆
  ctx.save()
  ctx.translate(36, 8)
  ctx.scale(1, 7.5 / 18)
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.arc(0, 0, 18, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = dark
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
  // 橙色救援识别带
  ctx.fillStyle = accent
  ctx.fillRect(26, 10, 20, 2.5)
  ctx.fillRect(24, 14, 24, 1.5)
  // 驾驶舱玻璃 (朝右)
  ctx.save()
  ctx.translate(47, 7)
  ctx.scale(1, 4.6 / 7)
  ctx.fillStyle = glass
  ctx.beginPath()
  ctx.arc(0, 0, 6.5, -Math.PI * 0.58, Math.PI * 0.58)
  ctx.fill()
  ctx.restore()
  // 侧舱门 (登机时打开, 露出舱内暖光)
  if (phase === 'idle' || phase === 'approach') {
    ctx.fillStyle = phase === 'idle' ? '#2a1a10' : dark
    ctx.fillRect(29, 10, 7, 6)
    if (phase === 'idle') {
      ctx.fillStyle = '#ffd27a'
      ctx.fillRect(30, 11, 5, 4)
    }
  }
  // 起落滑橇
  ctx.strokeStyle = dark
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(24, 15); ctx.lineTo(24, 20)
  ctx.moveTo(48, 15); ctx.lineTo(48, 20)
  ctx.moveTo(19, 20); ctx.lineTo(53, 20)
  ctx.stroke()
  // 航行灯: 尾部红 + 机腹白 (闪烁)
  ctx.fillStyle = Math.floor(frame / 8) % 2 === 0 ? '#ff3a2a' : '#701810'
  ctx.fillRect(3, 7, 2, 2)
  ctx.fillStyle = Math.floor(frame / 6) % 2 === 0 ? '#fff8d8' : '#6a6048'
  ctx.fillRect(35, 15, 2, 2)
  // 旋翼运动模糊盘
  if (phase !== 'idle') {
    ctx.globalAlpha = 0.25
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(34 - 30, -8); ctx.lineTo(34 + 30, -8)
    ctx.stroke()
  }
  ctx.restore()
}

// 潜水艇 (深灰舰体 + 黄色识别带 + 指挥塔 + 舷窗 + 螺旋桨/水泡)
function drawRescueSubmarine(ctx, sx, sy, frame, phase, moving) {
  const hull = '#2f4a58'
  const hullDark = '#1b2c36'
  const accent = '#f8c838'
  const glass = '#7fe8ff'
  ctx.save()
  ctx.translate(sx, sy)
  if (phase === 'depart') ctx.rotate(0.12)
  else if (phase === 'approach') ctx.rotate(-0.06)
  // 螺旋桨 (尾部左侧)
  const blade = Math.sin(frame * (phase === 'idle' ? 0.6 : 1.4)) * 6
  ctx.strokeStyle = '#c8d4dc'
  ctx.lineWidth = 1.8
  ctx.beginPath()
  ctx.moveTo(-29, -blade * 0.5)
  ctx.lineTo(-29, blade * 0.5)
  ctx.moveTo(-25, -2); ctx.lineTo(-29, 2)
  ctx.stroke()
  ctx.fillStyle = hullDark
  ctx.fillRect(-27, 2, 3, 6)
  // 主艇体 (椭圆)
  ctx.save()
  ctx.translate(2, 4)
  ctx.scale(1, 8 / 26)
  ctx.fillStyle = hull
  ctx.beginPath()
  ctx.arc(0, 0, 26, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = hullDark
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
  // 舰体上部亮面
  ctx.fillStyle = '#3f6272'
  ctx.fillRect(-12, -2, 30, 3)
  // 黄色识别带
  ctx.fillStyle = accent
  ctx.fillRect(-6, 1, 4, 6)
  // 指挥塔
  ctx.fillStyle = hull
  ctx.fillRect(0, -8, 12, 10)
  ctx.strokeStyle = hullDark
  ctx.lineWidth = 1
  ctx.strokeRect(0.5, -7.5, 11, 9)
  // 潜望镜
  ctx.strokeStyle = '#c8d4dc'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(7, -8); ctx.lineTo(7, -14); ctx.lineTo(10, -14)
  ctx.stroke()
  // 舷窗 (发光)
  ctx.fillStyle = glass
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.arc(-8 + i * 8, 4, 2, 0, Math.PI * 2)
    ctx.fill()
  }
  // 登艇舱门 (停稳时开启, 暖光 + 舷梯)
  if (phase === 'idle') {
    ctx.fillStyle = '#2a1a10'
    ctx.fillRect(15, 0, 8, 8)
    ctx.fillStyle = '#ffd27a'
    ctx.fillRect(16, 1, 6, 6)
    ctx.strokeStyle = '#d8c2a0'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(15, 6); ctx.lineTo(9, 12)
    ctx.moveTo(23, 6); ctx.lineTo(29, 12)
    ctx.stroke()
  }
  // 航灯
  ctx.fillStyle = Math.floor(frame / 7) % 2 === 0 ? '#ff3a2a' : '#701810'
  ctx.fillRect(-22, 0, 2, 2)
  ctx.fillStyle = Math.floor(frame / 9) % 2 === 0 ? '#fff8d8' : '#6a6048'
  ctx.fillRect(20, -3, 2, 2)
  // 螺旋桨水泡 / 尾流
  ctx.globalAlpha = 0.55
  ctx.fillStyle = '#cfefff'
  for (let i = 0; i < 4; i++) {
    const ph = ((frame * 0.05 + i * 0.27) % 1)
    ctx.beginPath()
    ctx.arc(-30 - ph * 16, 2 + Math.sin(frame * 0.2 + i) * 4 - ph * 5, 1 + ph * 1.6, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

// 步行战车 (四足装甲步行机: 驾驶舱 + 武器 + 步态循环 + 尾舱门)
function drawRescueWalker(ctx, sx, sy, frame, phase, moving, walkClock) {
  const armor = '#4a5248'
  const armorLight = '#6c7a68'
  const dark = '#22282a'
  const accent = '#fc8c28'
  const glass = '#8fe8ff'
  const t = walkClock || 0
  ctx.save()
  ctx.translate(sx, sy)
  // 机身随步态上下颠簸
  const bob = moving ? Math.abs(Math.sin(t * 0.28)) * 2.2 : Math.sin(frame * 0.05) * 0.6
  // ---- 四条机械腿 (两前两后, 交替摆动) ----
  ctx.strokeStyle = dark
  ctx.lineCap = 'round'
  const legAnchors = [-17, 17]
  for (let i = 0; i < 2; i++) {
    const baseX = legAnchors[i]
    // 前腿与后腿反相
    const sw = moving ? Math.sin(t * 0.28 + (i === 0 ? 0 : Math.PI)) * 5 : 0
    const lift = moving ? Math.max(0, Math.sin(t * 0.28 + (i === 0 ? 0 : Math.PI))) * 4 : 0
    // 远侧腿 (深色略短, 先画)
    ctx.strokeStyle = '#1a2022'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(baseX * 0.8, -15 - bob)
    ctx.lineTo(baseX * 0.8 + 4 - sw * 0.6, -8)
    ctx.lineTo(baseX * 0.8 + 2 - sw, -2)
    ctx.stroke()
    // 近侧腿 (液压关节)
    ctx.strokeStyle = armorLight
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(baseX, -14 - bob)
    ctx.lineTo(baseX + (i === 0 ? -5 : 5) + sw, -8 - lift * 0.5)
    ctx.lineTo(baseX + (i === 0 ? -2 : 2) + sw * 1.2, -2 - lift)
    ctx.stroke()
    // 脚爪
    ctx.fillStyle = dark
    ctx.fillRect(baseX + (i === 0 ? -5 : 1) + sw * 1.2, -3 - lift, 8, 3)
  }
  // ---- 机身 ----
  const bodyY = -21 - bob
  // 底盘/机腹
  ctx.fillStyle = dark
  ctx.fillRect(-19, bodyY + 8, 38, 5)
  // 主装甲舱体
  ctx.fillStyle = armor
  ctx.beginPath()
  ctx.moveTo(-20, bodyY + 9)
  ctx.lineTo(-17, bodyY - 1)
  ctx.lineTo(12, bodyY - 3)
  ctx.lineTo(21, bodyY + 3)
  ctx.lineTo(21, bodyY + 9)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = dark
  ctx.lineWidth = 1
  ctx.stroke()
  // 顶部亮甲
  ctx.fillStyle = armorLight
  ctx.fillRect(-15, bodyY - 2, 24, 2.5)
  // 驾驶舱玻璃 (朝右)
  ctx.fillStyle = glass
  ctx.beginPath()
  ctx.moveTo(9, bodyY - 2)
  ctx.lineTo(19, bodyY + 2)
  ctx.lineTo(19, bodyY + 5)
  ctx.lineTo(9, bodyY + 4)
  ctx.closePath()
  ctx.fill()
  // 橙色识别条
  ctx.fillStyle = accent
  ctx.fillRect(-15, bodyY + 3, 18, 2)
  // 顶部炮塔 / 探照灯
  ctx.fillStyle = dark
  ctx.fillRect(-8, bodyY - 6, 9, 4)
  ctx.strokeStyle = '#9aa8b4'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(-2, bodyY - 4); ctx.lineTo(9, bodyY - 5)
  ctx.stroke()
  // 尾部乘员舱门 (停稳时放下跳板, 暖光)
  if (phase === 'idle') {
    ctx.fillStyle = '#2a1a10'
    ctx.fillRect(-20, bodyY + 2, 7, 7)
    ctx.fillStyle = '#ffd27a'
    ctx.fillRect(-19, bodyY + 3, 5, 5)
    ctx.strokeStyle = '#d8c2a0'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(-19, bodyY + 9); ctx.lineTo(-27, bodyY + 15)
    ctx.stroke()
  }
  // 航灯 (闪烁)
  ctx.fillStyle = Math.floor(frame / 7) % 2 === 0 ? '#ff3a2a' : '#701810'
  ctx.fillRect(19, bodyY + 1, 2, 2)
  // 烟囱排气 (启动时更浓)
  if (phase !== 'idle') {
    ctx.globalAlpha = 0.4
    ctx.fillStyle = '#6f6a62'
    for (let i = 0; i < 3; i++) {
      const ph = ((frame * 0.06 + i * 0.3) % 1)
      ctx.beginPath()
      ctx.arc(-10 - ph * 3, bodyY - 8 - ph * 12, 2 + ph * 3, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

// 绘制接应载具 (世界坐标入口)
export function drawExtraction(ctx, ex, camera, frame) {
  if (!ex) return
  const sx = ex.x - camera.x
  const sy = ex.y
  const phase = ex.phase
  const groundScreenY = ex.groundY
  // 接地/悬停特效强度: 进场与离开强, 怠机弱
  const fxStrength = phase === 'idle' ? 0.25 : (phase === 'approach' || phase === 'depart') ? 1.0 : 0
  if (ex.type === 'helicopter') {
    // 随高度变化的地面阴影: 落地时贴近且更实, 高空时更小更淡
    const alt = Math.max(0, (ex.groundY - 10) - ex.y)
    const shadowW = 22 - Math.min(11, alt * 0.12)
    drawGroundShadow(ctx, sx + 2, groundScreenY, shadowW, 0.26)
    drawExtractionFx(ctx, sx, groundScreenY, frame, 'helicopter', phase, fxStrength)
    drawRescueHelicopter(ctx, sx - 34, sy - 10, frame, phase, ex.moving)
  } else if (ex.type === 'submarine') {
    drawExtractionFx(ctx, sx, groundScreenY, frame, 'submarine', phase, fxStrength)
    drawRescueSubmarine(ctx, sx, sy, frame, phase, ex.moving)
  } else {
    drawGroundShadow(ctx, sx, groundScreenY, 20, 0.24)
    drawExtractionFx(ctx, sx, groundScreenY, frame, 'walker', phase, fxStrength)
    drawRescueWalker(ctx, sx, groundScreenY, frame, phase, ex.moving, ex.walkClock)
  }
}
