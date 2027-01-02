import { COLORS, GAME_WIDTH, CRATE_MAX_HP } from '../constants.js'
import platform from '../../platform/index.js'
import { drawBiomeTile } from './TileArt.js'
import { drawThemeBackground } from './Biomes.js'
import {
  computePlayerRig, buildPlayerPose, drawRigFigure, drawHeadband,
  rigPoints, poseFootDrop, transformPoints, rotatePoints, pointsBounds,
  setAbsoluteAngle, RIG_LINE_WIDTH
} from './PlayerRig.js'

// 空翻姿态下的头半径 (与站立一致)
const RIG_HEAD_RADIUS = 4.2

// 全部绘制均为纯 Canvas 路径/纯色块，无图片精灵依赖
let spritesInitialized = false

// 保留显式初始化入口，维持 Game.start() 的调用契约
export function initSprites() {
  if (spritesInitialized) return
  spritesInitialized = true
}

// === 持枪几何 (单一真源) ===
// drawPlayer 绘制枪管 与 Player.fire 发射子弹 必须共用同一套计算,
// 否则会出现"子弹不是从枪口飞出去"的错位。
// 返回值全部为**世界坐标**(未做左右镜像), 可直接用于生成子弹。
//
// 计算持枪手臂与枪管的几何量 (不依赖 ctx, 纯数学)
// flip: { angle, active } —— 空翻状态 (蜷身 360° 翻滚)
//       angle 为绕身体中心的旋转角 (仅供**绘制**使用)
// 返回值全部为**世界坐标**(未做左右镜像), 可直接用于生成子弹。
//
// 重要: 枪口**不随空翻旋转**。原版规则是"空翻是视觉动作, 射击方向由输入决定",
//       所以 flip 分支与常规分支返回**同一套锚点**, 只有 drawPlayer 用
//       flip.angle 去旋转身体剪影。
export function getGunGeometry(x, y, w, h, dir, state, aim, frame = 0, flip = null) {
  const cx = x + w / 2
  const footY = y + h
  const vh = h * 2
  const crouch = state === 'crouch'
  const prone = state === 'prone'
  const jump = state === 'jump'
  const run = state === 'run'
  const face = dir < 0 ? -1 : 1

  // === 空翻分支: 几何与常规分支一致 (枪口不随身体旋转) ===
  if (flip && flip.active) {
    const rig = computePlayerRig({ x, y, w, h, dir, state: 'jump', aim, frame })
    const a = rig.anchor
    return {
      cx, footY, vh, crouch, prone, jump, run, face,
      verticalAim: a.verticalAim,
      headY: a.headY, neckY: a.neckY, hipY: a.hipY, lean: a.lean, headR: a.headR,
      shoulderX: a.shoulderX, shoulderY: a.shoulderY,
      ax: a.ax, ay: a.ay,
      armLen: a.armLen,
      handX: a.handX, handY: a.handY,
      muzzleX: a.muzzleX,
      muzzleY: a.muzzleY,
      aimDx: a.ax * face,
      aimDy: a.ay,
      boxCy: a.boxCy,
      // 空翻专属
      somersault: true,
      flipAngle: flip.angle,
      somersaultR: 0,
      bodyCy: y + h * 0.5
    }
  }

  // === 常规分支: 由 18 骨骼骨架计算 (姿态与枪口联动) ===
  // 枪口锚定在碰撞盒基准上 (与旧实现完全一致 -> 碰撞判定等价),
  // 身体则由骨架自由前倾/弹跳, 手臂 IK 自动补偿到位。
  const rig = computePlayerRig({ x, y, w, h, dir, state, aim, frame })
  const a = rig.anchor

  return {
    cx, footY, vh, crouch, jump, run, face,
    verticalAim: a.verticalAim,
    headY: a.headY, neckY: a.neckY, hipY: a.hipY, lean: a.lean,
    headR: a.headR,
    shoulderX: a.shoulderX, shoulderY: a.shoulderY,
    // ax/ay: 瞄准方向的单位向量 (局部空间, 未镜像)
    ax: a.ax, ay: a.ay,
    armLen: a.armLen,
    handX: a.handX, handY: a.handY,
    // 枪口 (世界坐标) —— 与 drawPlayer 画出的枪管末端完全一致
    muzzleX: a.muzzleX,
    muzzleY: a.muzzleY,
    // 枪管方向单位向量 (世界坐标, 已考虑左右镜像)
    aimDx: a.ax * face,
    aimDy: a.ay,
    boxCy: a.boxCy,
    somersault: false,
    flipAngle: 0,
    somersaultR: 0,
    bodyCy: y + h * 0.5,
    // 骨架数据 (供 drawPlayer 复用, 避免二次计算)
    rig
  }
}

// 枪口世界坐标 (子弹生成点) —— 供 Player.fire 使用
export function getMuzzlePos(x, y, w, h, dir, state, aim, frame = 0, flip = null) {
  const g = getGunGeometry(x, y, w, h, dir, state, aim, frame, flip)
  return { x: g.muzzleX, y: g.muzzleY }
}

// variant: 'red' (1P 默认) | 'blue' (2P) —— 头带颜色 (深色剪影身体不变)
export function drawPlayer(ctx, x, y, w, h, dir, state, aim, frame, weapon, deathTimer = 0, flip = null, variant = 'red') {
  const cx = x + w / 2
  const footY = y + h
  const vh = h * 2
  const crouch = state === 'crouch'
  const prone = state === 'prone'
  const jump = state === 'jump'
  const run = state === 'run'
  const face = dir < 0 ? -1 : 1
  const lw = RIG_LINE_WIDTH
  const bodyColor = COLORS.mineBody
  const bandColor = variant === 'blue' ? COLORS.playerBlue : COLORS.player
  const gunColor = COLORS.playerHair

  // === 死亡: 向后倒地 + 四肢散开 + 淡出 (deathTimer 仅视觉参数) ===
  // 用引擎骨架的"die"姿态**向后**倒在地上 (头朝后/上, 脚朝前),
  // 倒下过程随 deathTimer 推进 (身体从站立逐渐躺平), 不是僵硬 L 形漂浮。
  if (state === 'die') {
    const dt = Math.max(0, deathTimer || 0)
    const fall = Math.min(1, dt / 20)          // 倒下进度 0..1
    const spread = Math.min(1, dt / 26)        // 四肢张开进度
    const alpha = Math.max(0.2, 1 - Math.max(0, dt - 24) / 70)

    const pose = buildPlayerPose('die', frame, aim)
    // 随时间张开四肢 (用绝对角度改写: 大腿后伸/前伸, 小腿伸直, 手臂上扬)
    const spreadLeg = (thighBase, shinBase, thighAdd, shinAdd) => {
      setAbsoluteAngle(pose, 'thigh.R', thighBase + spread * thighAdd)
      setAbsoluteAngle(pose, 'shin.R', shinBase + spread * shinAdd)
    }
    spreadLeg(70, 130, 26, -34)
    setAbsoluteAngle(pose, 'thigh.L', 86 + spread * 20)
    setAbsoluteAngle(pose, 'shin.L', 96 + spread * -30)
    setAbsoluteAngle(pose, 'upperArm.R', 140 + spread * 34)
    setAbsoluteAngle(pose, 'foreArm.R', 170 + spread * -18)
    setAbsoluteAngle(pose, 'upperArm.L', 40 + spread * 40)
    setAbsoluteAngle(pose, 'foreArm.L', 20 + spread * 30)
    setAbsoluteAngle(pose, 'spine', 96 + spread * 18)

    const pts = rigPoints(pose, cx, footY - poseFootDrop(pose))

    // 绕髋部**逆时针**转 90 度: 头顶转向后方(-x), 脚尖朝前(+x),
    // 身体仰面朝上躺下 —— 这是"向后倒地"。
    const angle = -Math.PI / 2 * fall
    let lying = rotatePoints(pts, pts.hip.x, pts.hip.y, angle)
    // 躺平后对齐: 身体中线落在地面线上
    const b = pointsBounds(lying)
    const dx = cx - (b.minX + b.maxX) / 2
    const dy = footY - b.maxY
    lying = transformPoints(lying, (p) => ({ x: p.x + dx, y: p.y + dy }))

    ctx.save()
    ctx.globalAlpha = alpha
    drawRigFigure(ctx, lying, { color: bodyColor, lineWidth: lw })
    // 头带随身体一起倒下 (应用与骨架相同的旋转 + 平移)
    const hip = pts.hip
    ctx.translate(dx, dy)
    ctx.translate(hip.x, hip.y)
    ctx.rotate(angle)
    ctx.translate(-hip.x, -hip.y)
    drawHeadband(ctx, pts, { motion: 'stand', color: bandColor, frame })
    ctx.restore()
    return
  }

  // === 空翻绘制 (蜷身 360° 翻滚) ===
  // 身体整体绕**身体中心**旋转 flip.angle (一整圈 = 2π), 头/躯干/四肢/头带一起转;
  // 枪管**不随身体旋转** —— 仍沿 aim 方向指向固定锚点, 与子弹生成点完全一致
  // (原版规则: 空翻是视觉动作, 射击方向由输入决定)。
  if (flip && flip.active) {
    const rig = computePlayerRig({ x, y, w, h, dir, state: 'jump', aim, frame })
    const a = rig.anchor
    // 旋转中心 = **蜷身身体自身的包围盒中心** (而不是碰撞盒中心),
    // 这样 360° 翻滚时身体绕自己的中心转, 不会甩出画面或蹭到地面。
    const bb = pointsBounds(rig.points)
    const bodyCx = (bb.minX + bb.maxX) / 2
    const bodyCy = (bb.minY + bb.maxY) / 2
    const rotated = rotatePoints(rig.points, bodyCx, bodyCy, flip.angle)
    // 握把点 (枪管往回退一个枪管长度) —— 锚定在碰撞盒, 不随身体旋转
    const grip = {
      x: a.muzzleLocalX - a.ax * a.barrelLen,
      y: a.muzzleLocalY - a.ay * a.barrelLen
    }

    ctx.save()
    // 与常规姿态同一套镜像约定 (面朝 +x 的局部坐标 -> 世界坐标)
    ctx.translate(cx, 0)
    ctx.scale(face, 1)
    ctx.translate(-cx, 0)

    // 身体 (整体旋转后的蜷身剪影)
    drawRigFigure(ctx, rotated, { color: bodyColor, lineWidth: lw })

    // 头带: 随身体一起旋转 (绕头心再转 flip.angle)
    ctx.save()
    ctx.translate(rotated.head.x, rotated.head.y)
    ctx.rotate(flip.angle)
    ctx.translate(-rotated.head.x, -rotated.head.y)
    drawHeadband(ctx, { head: rotated.head, headRadius: rotated.headRadius },
      { motion: 'jump', color: bandColor, frame })
    ctx.restore()

    // 手臂够到枪把 (连接旋转后的肩与固定的握把点)
    ctx.strokeStyle = bodyColor
    ctx.lineWidth = lw
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(rotated.shoulderR.x, rotated.shoulderR.y)
    ctx.lineTo(grip.x, grip.y)
    ctx.stroke()

    // 枪管: 从握把指向瞄准方向, 末端 = 子弹生成点 (最后一段同色描边)
    ctx.strokeStyle = gunColor
    ctx.lineWidth = lw * 0.6
    ctx.beginPath()
    ctx.moveTo(grip.x, grip.y)
    ctx.lineTo(a.muzzleLocalX, a.muzzleLocalY)
    ctx.stroke()

    ctx.restore()
    return
  }

  // === 常规姿态: 引擎 18 骨骼 + 持枪手臂 IK ===
  // 骨架与枪口同源于 computePlayerRig(): drawPlayer 与 getGunGeometry 共用,
  // 所以"画出的枪管末端"必然等于"子弹生成点"。
  const rig = computePlayerRig({ x, y, w, h, dir, state, aim, frame })
  const pts = rig.points

  ctx.save()
  // 以视觉中心 x 为轴水平翻转, 左右朝向对称且脚底锚定不变
  ctx.translate(cx, 0)
  ctx.scale(face, 1)
  ctx.translate(-cx, 0)

  // 实心剪影骨架 (纯色圆头 + 粗圆管四肢, 无描边/五官)
  drawRigFigure(ctx, pts, { color: bodyColor, lineWidth: lw })
  // 红/蓝头带 + 脑后飘带 (1P 红 / 2P 蓝)
  drawHeadband(ctx, pts, { motion: state, color: bandColor, frame })

  // 枪: 主手握住枪身中部, 枪管向前延伸到枪口, 枪身向后延伸出枪托。
  // 这样整把枪的视觉长度 ≈ 手臂长度 (FC 原版步枪比例),
  // 且**枪口锚点不变** —— 子弹生成点与碰撞判定完全不受影响。
  const anc = rig.anchor
  const bLen = anc.barrelLen
  // 枪身从枪托延伸到枪口, 主手握在中部; 枪托向后延伸, 使整枪长度 ≈ 手臂长度
  const stockLen = bLen * 1.5
  const stockX = pts.handR.x - anc.ax * stockLen
  const stockY = pts.handR.y - anc.ay * stockLen
  const muzzleX = rig.muzzleLocalX
  const muzzleY = rig.muzzleLocalY
  ctx.strokeStyle = gunColor
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // 枪管: 细长一段 (从主手前方到枪口)
  ctx.lineWidth = lw * 0.42
  ctx.beginPath()
  ctx.moveTo(pts.handR.x, pts.handR.y)
  ctx.lineTo(muzzleX, muzzleY)
  ctx.stroke()
  // 枪身 (主手后方): 略粗, 体现机匣
  ctx.lineWidth = lw * 0.58
  ctx.beginPath()
  ctx.moveTo(stockX, stockY)
  ctx.lineTo(pts.handR.x, pts.handR.y)
  ctx.stroke()
  // 枪托: 末端向后下方折出 (与菜单剪影同一语言)
  ctx.lineWidth = lw * 0.5
  ctx.beginPath()
  ctx.moveTo(stockX, stockY)
  ctx.lineTo(stockX - anc.ax * lw * 0.9 - anc.ay * lw * 0.5, stockY - anc.ay * lw * 0.9 + anc.ax * lw * 0.5)
  ctx.stroke()
  // 弹匣: 主手下方一小段竖直枪管
  ctx.lineWidth = lw * 0.42
  ctx.beginPath()
  ctx.moveTo(pts.handR.x + anc.ax * lw * 0.25, pts.handR.y + anc.ay * lw * 0.25)
  ctx.lineTo(pts.handR.x + anc.ax * lw * 0.25 - anc.ay * lw * 0.85,
            pts.handR.y + anc.ay * lw * 0.25 + anc.ax * lw * 0.85)
  ctx.stroke()
  // 枪口闪光/准星: 枪口一小段深色
  ctx.lineWidth = lw * 0.34
  ctx.beginPath()
  ctx.moveTo(muzzleX - anc.ax * lw * 0.2, muzzleY - anc.ay * lw * 0.2)
  ctx.lineTo(muzzleX, muzzleY)
  ctx.stroke()

  ctx.restore()
}

// === 敌人士兵绘制 ===
// 敌人简笔画线条工具（与玩家火柴人同一套语言，统一 lineCap/lineJoin）
function strokeStyle(ctx, color, lw) {
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
}

function strokeLine(ctx, x1, y1, x2, y2) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

// === 敌人士兵：实心剪影火柴人 + 头盔 + 步枪 ===
export function drawSoldier(ctx, x, y, w, h, dir, frame, color = COLORS.playerHair) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  y = Math.floor(y)
  // 比例: 参照 FC 原版 Soldier 16x32 的**瘦高人形** (头约占身高 1/5),
  // 而非"大头娃娃"。头半径由**高度**推导, 不由宽度, 否则高个士兵会变成大头。
  const lw = Math.max(4, Math.min(w, h) * 0.24)
  const cx = x + w / 2
  const headR = Math.max(4, Math.min(h * 0.105, w * 0.34))
  const headY = y + headR + 0.5
  const neckY = headY + headR * 0.92
  const hipY = y + h * 0.52          // 髋部略高于中点 -> 腿更长
  const shoulderY = neckY + 1.2
  const footY = y + h - lw * 0.3
  const f = Math.floor(frame / 6) % 2
  const s = f === 0 ? 1 : -1

  ctx.fillStyle = color
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // 实心圆头
  ctx.beginPath()
  ctx.arc(cx, headY, headR, 0, Math.PI * 2)
  ctx.fill()
  // 实心头盔弧盖 (略深于主体, 保持帽子可辨识)
  ctx.strokeStyle = COLORS.mineBody
  ctx.lineWidth = Math.max(1.6, lw * 0.45)
  ctx.beginPath()
  ctx.arc(cx, headY - 0.5, headR + 0.6, Math.PI * 1.05, Math.PI * 1.95)
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  // 躯干 + 双腿（按 frame/6 交替：前腿屈膝迈步，后腿直伸抬跟）
  ctx.beginPath()
  ctx.moveTo(cx, neckY)
  ctx.lineTo(cx, hipY)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx + s * 2.8, hipY + (footY - hipY) * 0.55)
  ctx.lineTo(cx + s * 3.4, footY)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx - s * 2.6, footY)
  // 双手持枪
  ctx.moveTo(cx, shoulderY)
  ctx.lineTo(cx + w * 0.42, shoulderY + 1.5)
  ctx.moveTo(cx - w * 0.12, shoulderY + 1)
  ctx.lineTo(cx + w * 0.30, shoulderY + 1.5)
  ctx.stroke()
  // 步枪 (深色粗管) —— 枪身 + 枪托, 长度与手臂相当
  strokeStyle(ctx, COLORS.mineBody, Math.max(2, lw * 0.55))
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.10, shoulderY + 1.5)   // 枪托端 (向后伸出)
  ctx.lineTo(cx + w * 0.86, shoulderY + 1.5)   // 枪口端
  ctx.stroke()
  // 枪托下折
  ctx.lineWidth = Math.max(1.6, lw * 0.42)
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.10, shoulderY + 1.5)
  ctx.lineTo(cx - w * 0.16, shoulderY + 5)
  ctx.stroke()
  ctx.restore()
}

// 简笔翻转工具：以碰撞盒中心为轴，保持 dir 朝向语义
function cxFlip(ctx, x, w, dir) {
  x = Math.floor(x)
  if (dir < 0) {
    ctx.translate(Math.floor(x + w), 0)
    ctx.scale(-1, 1)
    ctx.translate(-x, 0)
  }
}

// === 炮台：简笔底座 + 旋转炮管 ===
//
// 底座下沿 = 碰撞盒底边 = 地面线, **不向下溢出**:
//   旧实现把梯形底边画在 y+h (地面线) 上, 而地面瓦片自身的顶面条 (2px 高亮
//   + 波浪线) 就画在这条线上, 于是底座下沿被地形"吃掉" 2-4px, 看起来像
//   炮塔沉进土里。现在底座下沿收到 y+h-1, 并加一条压在地平线上的暗色
//   "接地阴影", 让炮台明确"坐在"地面上而不是陷进去。
export function drawTurret(ctx, x, y, w, h, aimAngle) {
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.5, Math.min(w, h) * 0.045)
  const cx = x + w / 2
  const cy = y + 6
  // 接地阴影: 地面线上的一条暗色短横 (明确"坐在这上面")
  strokeStyle(ctx, COLORS.sandDark, lw)
  ctx.beginPath()
  ctx.moveTo(x + 1, y + h - 0.5)
  ctx.lineTo(x + w - 1, y + h - 0.5)
  ctx.stroke()
  strokeStyle(ctx, COLORS.rock, lw)
  // 底座梯形 (下沿收到 y+h-1, 不越过地面线)
  ctx.beginPath()
  ctx.moveTo(x + 2, y + h - 1)
  ctx.lineTo(x + 4, y + 7)
  ctx.lineTo(x + w - 4, y + 7)
  ctx.lineTo(x + w - 2, y + h - 1)
  ctx.closePath()
  ctx.stroke()
  // 炮塔圆座
  ctx.beginPath()
  ctx.arc(cx, cy, Math.max(2.5, w * 0.22), 0, Math.PI * 2)
  ctx.stroke()
  // 炮管（按 aimAngle 旋转）
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(aimAngle)
  strokeStyle(ctx, COLORS.mineBody, lw * 1.2)
  ctx.beginPath()
  ctx.moveTo(-w * 0.18, 0)   // 炮身后端
  ctx.lineTo(w * 0.78, 0)     // 炮口端
  ctx.stroke()
  ctx.restore()
}

// === 机甲：大号火柴人 + 简笔肩甲/胸甲 ===
export function drawMech(ctx, x, y, w, h, dir, frame, aimAngle = 0) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  y = Math.floor(y)
  const lw = Math.max(1.5, Math.min(w, h) * 0.045)
  const cx = x + w / 2
  const headR = w * 0.13
  const headY = y + headR + 2
  const neckY = headY + headR
  const hipY = y + h * 0.70
  const shoulderY = neckY + 3
  const legFrame = Math.floor(frame / 8) % 4
  const lo = [[0, 0], [1.5, 0], [0, 0], [-1.5, 0]][legFrame][0]
  const flash = Math.floor(frame / 20) % 2 === 0

  strokeStyle(ctx, COLORS.mechBody, lw)
  // 头部圆 + 驾驶舱
  ctx.beginPath()
  ctx.arc(cx, headY, headR, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.22, neckY + 2)
  ctx.lineTo(cx + w * 0.22, neckY + 2)
  ctx.lineTo(cx + w * 0.18, neckY + 7)
  ctx.lineTo(cx - w * 0.18, neckY + 7)
  ctx.closePath()
  ctx.stroke()
  ctx.strokeStyle = flash ? COLORS.mechCockpit : COLORS.deepMechBodyDark
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.12, neckY + 3.5)
  ctx.lineTo(cx + w * 0.12, neckY + 3.5)
  ctx.stroke()
  // 躯干 + 双腿（按 frame/8 轻摆）
  strokeStyle(ctx, COLORS.mechBody, lw)
  ctx.beginPath()
  ctx.moveTo(cx, neckY)
  ctx.lineTo(cx, hipY)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx - w * 0.16 + lo, y + h * 0.86)
  ctx.lineTo(cx - w * 0.20 + lo, y + h)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx + w * 0.16 - lo, y + h * 0.86)
  ctx.lineTo(cx + w * 0.20 - lo, y + h)
  ctx.stroke()
  // 肩甲
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.40, shoulderY - 2)
  ctx.lineTo(cx - w * 0.22, shoulderY - 3)
  ctx.lineTo(cx - w * 0.18, shoulderY + 4)
  ctx.moveTo(cx + w * 0.22, shoulderY - 3)
  ctx.lineTo(cx + w * 0.40, shoulderY - 2)
  ctx.lineTo(cx + w * 0.18, shoulderY + 4)
  ctx.stroke()
  // 双手持炮
  ctx.beginPath()
  ctx.moveTo(cx + w * 0.22, shoulderY)
  ctx.lineTo(cx + w * 0.42, shoulderY + 2)
  ctx.moveTo(cx - w * 0.16, shoulderY + 1)
  ctx.lineTo(cx + w * 0.34, shoulderY + 2)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mineBody, lw * 1.0)
  ctx.beginPath()
  ctx.moveTo(cx + w * 0.04, shoulderY + 2)   // 炮身后端
  ctx.lineTo(cx + w * 0.72, shoulderY + 2)   // 炮口端
  ctx.stroke()
  ctx.restore()
}

// === 青蛙兵：实心剪影火柴人 + 蛙眼 + 脚蹼 ===
export function drawFrogman(ctx, x, y, w, h, dir, frame, color = COLORS.seaweed) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  y = Math.floor(y)
  const lw = Math.max(5, Math.min(w, h) * 0.30)
  const cx = x + w / 2
  const headR = Math.max(5, w * 0.40)
  const headY = y + headR + 0.5
  const neckY = headY + headR
  const hipY = y + h * 0.74
  const shoulderY = neckY + 1.5
  const f = Math.floor(frame / 6) % 2
  const s = f === 0 ? 1 : -1

  ctx.fillStyle = color
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // 实心圆头 + 两侧蛙眼凸起
  ctx.beginPath()
  ctx.arc(cx, headY, headR, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx - headR * 0.5, headY - headR * 0.95, headR * 0.38, 0, Math.PI * 2)
  ctx.arc(cx + headR * 0.5, headY - headR * 0.95, headR * 0.38, 0, Math.PI * 2)
  ctx.fill()
  // 躯干 + 脚蹼腿（按 frame/6 交替：屈膝前蹼 + 直伸后蹼）
  ctx.beginPath()
  ctx.moveTo(cx, neckY)
  ctx.lineTo(cx, hipY)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx + s * 2.6, hipY + (y + h - hipY) * 0.55)
  ctx.lineTo(cx + s * 3.2, y + h - lw * 0.3)
  ctx.lineTo(cx + s * 5.2, y + h - lw * 0.25)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx - s * 2.8, y + h - lw * 0.4)
  ctx.lineTo(cx - s * 4.8, y + h - lw * 0.4)
  // 双手持鱼叉枪
  ctx.moveTo(cx, shoulderY)
  ctx.lineTo(cx + w * 0.42, shoulderY + 1.5)
  ctx.moveTo(cx - w * 0.12, shoulderY + 1)
  ctx.lineTo(cx + w * 0.30, shoulderY + 1.5)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mineBody, Math.max(2, lw * 0.55))
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.12, shoulderY + 1.5)   // 枪托端
  ctx.lineTo(cx + w * 0.88, shoulderY + 1.5)   // 枪口端 (鱼叉)
  ctx.stroke()
  // 枪托下折
  ctx.lineWidth = Math.max(1.6, lw * 0.42)
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.12, shoulderY + 1.5)
  ctx.lineTo(cx - w * 0.18, shoulderY + 5)
  ctx.stroke()
  ctx.restore()
}

// === 水雷：圆 + 短刺 + 红灯闪烁（frame/15） ===
export function drawMine(ctx, x, y, w, h, frame) {
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.5, Math.min(w, h) * 0.045)
  const cx = x + w / 2
  const cy = y + h / 2
  const r = Math.min(w, h) * 0.34
  const blink = Math.floor(frame / 15) % 2 === 0

  strokeStyle(ctx, COLORS.mineSpike, lw)
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  // 8 方向短刺
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    ctx.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
    ctx.lineTo(cx + Math.cos(a) * (r + 2.8), cy + Math.sin(a) * (r + 2.8))
  }
  ctx.stroke()
  // 锚链
  ctx.beginPath()
  ctx.moveTo(cx, cy + r)
  ctx.lineTo(cx, y + h - 0.5)
  ctx.stroke()
  // 闪烁红灯
  ctx.fillStyle = blink ? COLORS.mineLight : COLORS.mechWeapon
  ctx.beginPath()
  ctx.arc(cx, cy, Math.max(1.2, r * 0.22), 0, Math.PI * 2)
  ctx.fill()
}

// === 水母：伞盖 + 正弦摆动触手 ===
export function drawJellyfish(ctx, x, y, w, h, frame) {
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.5, Math.min(w, h) * 0.045)
  const cx = x + w / 2
  const r = w * 0.40

  strokeStyle(ctx, COLORS.jellyfish, lw)
  ctx.beginPath()
  ctx.arc(cx, y + r * 0.7, r, Math.PI, 0)
  ctx.lineTo(cx - r, y + r * 0.7)
  ctx.stroke()
  strokeStyle(ctx, COLORS.jellyfishDark, lw)
  ctx.beginPath()
  ctx.moveTo(cx - r * 0.8, y + r * 0.7)
  ctx.lineTo(cx + r * 0.8, y + r * 0.7)
  ctx.stroke()
  // 4 条触手，正弦摆动
  ctx.beginPath()
  for (let i = 0; i < 4; i++) {
    const tx = cx - r * 0.6 + i * r * 0.4
    ctx.moveTo(tx, y + r * 0.7)
    for (let j = 1; j <= 4; j++) {
      const offset = Math.sin(frame * 0.1 + i + j * 0.5) * 1.5
      ctx.lineTo(tx + offset, y + r * 0.7 + j * (h * 0.13))
    }
  }
  ctx.stroke()
}

// === 鱼雷：简笔弹体 + 尾翼 + 尾焰（frame/3） ===
export function drawTorpedo(ctx, x, y, w, h, dir, frame) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  y = Math.floor(y)
  const lw = Math.max(1.5, Math.min(w, h) * 0.045)
  const cy = y + h / 2
  const flame = Math.floor(frame / 3) % 2 === 0

  strokeStyle(ctx, COLORS.torpedoDark, lw)
  // 弹体轮廓
  ctx.beginPath()
  ctx.moveTo(x + 2, cy - h * 0.30)
  ctx.lineTo(x + w - 3, cy - h * 0.30)
  ctx.lineTo(x + w - 0.5, cy)
  ctx.lineTo(x + w - 3, cy + h * 0.30)
  ctx.lineTo(x + 2, cy + h * 0.30)
  ctx.closePath()
  ctx.stroke()
  // 尾翼
  ctx.beginPath()
  ctx.moveTo(x + 2, cy - h * 0.30)
  ctx.lineTo(x, cy - h * 0.46)
  ctx.moveTo(x + 2, cy + h * 0.30)
  ctx.lineTo(x, cy + h * 0.46)
  ctx.stroke()
  // 红色弹头
  strokeStyle(ctx, COLORS.torpedoTip, lw)
  ctx.beginPath()
  ctx.moveTo(x + w - 5, cy - h * 0.30)
  ctx.lineTo(x + w - 0.5, cy)
  ctx.lineTo(x + w - 5, cy + h * 0.30)
  ctx.stroke()
  // 尾焰闪烁
  if (flame) {
    strokeStyle(ctx, COLORS.explosion, lw * 0.9)
    ctx.beginPath()
    ctx.moveTo(x - 1, cy)
    ctx.lineTo(x - 3.5, cy)
    ctx.stroke()
  }
  ctx.restore()
}

// === 章鱼炮台：圆头 + 触手 + 按 aimAngle 偏移的眼睛 ===
export function drawOctopus(ctx, x, y, w, h, frame, aimAngle = 0) {
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.5, Math.min(w, h) * 0.045)
  const cx = x + w / 2
  const r = w * 0.34
  const headY = y + r + 1
  const blink = Math.floor(frame / 20) % 2 === 0

  strokeStyle(ctx, COLORS.octopus, lw)
  ctx.beginPath()
  ctx.arc(cx, headY, r, 0, Math.PI * 2)
  ctx.stroke()
  // 8 条触手，正弦摆动（sin(frame*0.08 + i*0.5)）
  strokeStyle(ctx, COLORS.octopusDark, lw)
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const tx = cx - r * 0.85 + i * (r * 0.24)
    const wave = Math.sin(frame * 0.08 + i * 0.5) * 2
    ctx.moveTo(tx, headY + r * 0.7)
    ctx.lineTo(tx + wave * 0.5, y + h * 0.78)
    ctx.lineTo(tx + wave, y + h)
  }
  ctx.stroke()
  // 眼睛按 aimAngle 偏移
  const eyeX = cx + Math.cos(aimAngle) * 1.5
  const eyeY = headY + Math.sin(aimAngle) * 1.5
  ctx.fillStyle = COLORS.text
  ctx.beginPath()
  ctx.arc(eyeX, eyeY, Math.max(1.5, r * 0.24), 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = COLORS.shadow
  ctx.beginPath()
  ctx.arc(eyeX + 0.4, eyeY, Math.max(0.8, r * 0.11), 0, Math.PI * 2)
  ctx.fill()
  // 闪烁标记
  if (blink) {
    strokeStyle(ctx, COLORS.mineLight, lw * 0.8)
    ctx.beginPath()
    ctx.moveTo(cx - 1.5, headY - r - 1)
    ctx.lineTo(cx + 1.5, headY - r - 1)
    ctx.stroke()
  }
}

// === 深海机甲：大号火柴人机甲 + 推进器火焰（frame/3） ===
export function drawDeepMech(ctx, x, y, w, h, dir, frame, aimAngle = 0) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  y = Math.floor(y)
  const lw = Math.max(1.5, Math.min(w, h) * 0.045)
  const cx = x + w / 2
  const headR = w * 0.12
  const headY = y + headR + 2
  const neckY = headY + headR
  const hipY = y + h * 0.68
  const shoulderY = neckY + 4
  const legFrame = Math.floor(frame / 10) % 4
  const lo = [[0, 0], [1.5, 0], [0, 0], [-1.5, 0]][legFrame][0]
  const flame = Math.floor(frame / 3) % 2 === 0
  const blink = Math.floor(frame / 15) % 2 === 0

  strokeStyle(ctx, COLORS.deepMechBody, lw)
  // 头部圆 + 驾驶舱框
  ctx.beginPath()
  ctx.arc(cx, headY, headR, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.24, neckY + 2)
  ctx.lineTo(cx + w * 0.24, neckY + 2)
  ctx.lineTo(cx + w * 0.20, neckY + 9)
  ctx.lineTo(cx - w * 0.20, neckY + 9)
  ctx.closePath()
  ctx.stroke()
  // 躯干 + 双腿 + 脚底推进器
  ctx.beginPath()
  ctx.moveTo(cx, neckY)
  ctx.lineTo(cx, hipY)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx - w * 0.16 + lo, y + h * 0.86)
  ctx.lineTo(cx - w * 0.20 + lo, y + h - 2)
  ctx.moveTo(cx, hipY)
  ctx.lineTo(cx + w * 0.16 - lo, y + h * 0.86)
  ctx.lineTo(cx + w * 0.20 - lo, y + h - 2)
  ctx.stroke()
  // 肩甲
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.44, shoulderY - 2)
  ctx.lineTo(cx - w * 0.24, shoulderY - 4)
  ctx.lineTo(cx - w * 0.20, shoulderY + 5)
  ctx.moveTo(cx + w * 0.24, shoulderY - 4)
  ctx.lineTo(cx + w * 0.44, shoulderY - 2)
  ctx.lineTo(cx + w * 0.20, shoulderY + 5)
  ctx.stroke()
  // 双手持重炮
  ctx.beginPath()
  ctx.moveTo(cx + w * 0.24, shoulderY)
  ctx.lineTo(cx + w * 0.40, shoulderY + 3)
  ctx.moveTo(cx - w * 0.18, shoulderY + 1)
  ctx.lineTo(cx + w * 0.32, shoulderY + 3)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mineBody, lw * 1.0)
  ctx.beginPath()
  ctx.moveTo(cx + w * 0.04, shoulderY + 3)   // 炮身后端
  ctx.lineTo(cx + w * 0.70, shoulderY + 3)   // 炮口端
  ctx.stroke()
  // 推进器尾焰（frame/3）
  if (flame) {
    strokeStyle(ctx, COLORS.deepMechLight, lw)
    ctx.beginPath()
    ctx.moveTo(cx - w * 0.20 + lo, y + h - 2)
    ctx.lineTo(cx - w * 0.20 + lo, y + h + 1)
    ctx.moveTo(cx + w * 0.20 - lo, y + h - 2)
    ctx.lineTo(cx + w * 0.20 - lo, y + h + 1)
    ctx.stroke()
  }
  // 状态灯（frame/15）
  ctx.fillStyle = blink ? COLORS.mineLight : COLORS.mechWeapon
  ctx.beginPath()
  ctx.arc(cx - w * 0.14, neckY + 5.5, 1.2, 0, Math.PI * 2)
  ctx.arc(cx + w * 0.14, neckY + 5.5, 1.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

// === 重型载具 (需 10 弹击毁): 敌方武装直升机 / 坦克 / 雪地车 / 潜艇 ===
//
// 炮口几何 (绘制与 Enemy 瞄准/出弹共用同一真源):
//   pivotX:    炮塔转轴相对碰撞盒中心的**前向偏移** (以 w 为单位, 朝面向方向为正)
//   pivotY:    转轴相对碰撞盒顶部的偏移 (以 h 为单位)
//   barrelLen: 炮管长度 (以 w 为单位)
// 局部坐标系中 +x 恒指向车头, aimAngle 即出弹方向 (朝前为 0, 向上为负);
// Enemy 出弹按世界向量 (dir*cos(a), sin(a)) 计算初速, 绘制在 cxFlip 镜像后
// 直接 ctx.rotate(aimAngle) —— 炮管朝向与子弹初速严格一致。
export const HEAVY_VEHICLE_GEO = {
  heli: { pivotX: 0.28, pivotY: 0.64, barrelLen: 0.22 },
  tank: { pivotX: -0.02, pivotY: 0.40, barrelLen: 0.52 },
  snowmobile: { pivotX: 0.04, pivotY: 0.22, barrelLen: 0.42 },
  submarine: { pivotX: 0.06, pivotY: 0.50, barrelLen: 0.44 }
}

// 给定载具精灵盒与炮管角度, 返回炮口世界坐标 (同时也是 Enemy 的子弹出生点)
export function getVehicleMuzzle(type, x, y, w, h, dir, aimAngle = 0) {
  const g = HEAVY_VEHICLE_GEO[type] || HEAVY_VEHICLE_GEO.tank
  const px = x + w / 2 + dir * g.pivotX * w
  const py = y + g.pivotY * h
  const len = g.barrelLen * w
  return {
    x: px + dir * Math.cos(aimAngle) * len,
    y: py + Math.sin(aimAngle) * len,
    pivotX: px,
    pivotY: py
  }
}

// 敌方武装直升机: 流线机身 + 驾驶舱玻璃 + 尾梁/尾桨 + 主旋翼虚影 + 滑橇 + 机头航炮
export function drawEnemyHeli(ctx, x, y, w, h, dir, frame, aimAngle = 0, recoil = 0) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.4, Math.min(w, h) * 0.06)
  const geo = HEAVY_VEHICLE_GEO.heli
  const cy = y + h * 0.47
  const blink = Math.floor(frame / 12) % 2 === 0

  // 尾梁
  ctx.beginPath()
  ctx.moveTo(x + w * 0.36, cy - h * 0.07)
  ctx.lineTo(x + 4, cy - h * 0.16)
  ctx.lineTo(x + 4, cy - h * 0.06)
  ctx.lineTo(x + w * 0.30, cy + h * 0.16)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.85)
  ctx.stroke()
  // 垂直尾翼 + 红色警示条
  ctx.beginPath()
  ctx.moveTo(x + 3.5, cy - h * 0.14)
  ctx.lineTo(x + 6.5, y + h * 0.03)
  ctx.lineTo(x + 10, y + h * 0.08)
  ctx.lineTo(x + 9.5, cy - h * 0.10)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.8)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechWeapon, lw * 0.9)
  ctx.beginPath()
  ctx.moveTo(x + 6.4, y + h * 0.10)
  ctx.lineTo(x + 9.6, y + h * 0.13)
  ctx.stroke()

  // 机身 (流线型, 机头朝前)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.30, cy - h * 0.06)
  ctx.bezierCurveTo(x + w * 0.40, y + h * 0.16, x + w * 0.62, y + h * 0.10, x + w * 0.80, y + h * 0.27)
  ctx.quadraticCurveTo(x + w * 0.97, y + h * 0.40, x + w * 0.87, y + h * 0.64)
  ctx.bezierCurveTo(x + w * 0.76, y + h * 0.84, x + w * 0.46, y + h * 0.82, x + w * 0.28, y + h * 0.62)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw)
  ctx.stroke()
  // 机身顶部高光棱线
  strokeStyle(ctx, COLORS.mechBody, lw * 0.8)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.36, cy - h * 0.14)
  ctx.quadraticCurveTo(x + w * 0.54, y + h * 0.16, x + w * 0.76, y + h * 0.29)
  ctx.stroke()
  // 机身蒙皮接缝
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.55)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.46, cy - h * 0.16)
  ctx.lineTo(x + w * 0.44, cy + h * 0.22)
  ctx.moveTo(x + w * 0.36, cy - h * 0.02)
  ctx.lineTo(x + w * 0.38, cy + h * 0.20)
  ctx.stroke()
  // 侧舱门 + 把手
  ctx.fillStyle = COLORS.mechBody
  ctx.fillRect(x + w * 0.46, cy - h * 0.14, w * 0.12, h * 0.30)
  strokeStyle(ctx, COLORS.mechBodyDark, lw * 0.7)
  ctx.strokeRect(x + w * 0.46, cy - h * 0.14, w * 0.12, h * 0.30)
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.6)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.53, cy - h * 0.01)
  ctx.lineTo(x + w * 0.55, cy - h * 0.01)
  ctx.stroke()

  // 驾驶舱玻璃 (机头) + 反光
  ctx.beginPath()
  ctx.moveTo(x + w * 0.64, y + h * 0.22)
  ctx.quadraticCurveTo(x + w * 0.81, y + h * 0.24, x + w * 0.89, y + h * 0.44)
  ctx.lineTo(x + w * 0.81, y + h * 0.50)
  ctx.quadraticCurveTo(x + w * 0.74, y + h * 0.34, x + w * 0.61, y + h * 0.34)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechCockpit
  ctx.fill()
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.85)
  ctx.stroke()
  strokeStyle(ctx, COLORS.text, lw * 0.7)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.68, y + h * 0.27)
  ctx.lineTo(x + w * 0.74, y + h * 0.40)
  ctx.stroke()

  // 起落滑橇 (支柱 + 带弯头滑橇)
  const skidY = y + h - 1.8
  strokeStyle(ctx, COLORS.mechJoint, lw)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.42, y + h * 0.74)
  ctx.lineTo(x + w * 0.38, skidY)
  ctx.moveTo(x + w * 0.68, y + h * 0.72)
  ctx.lineTo(x + w * 0.64, skidY)
  ctx.moveTo(x + w * 0.29, skidY - 1.2)
  ctx.quadraticCurveTo(x + w * 0.28, skidY + 0.3, x + w * 0.31, skidY + 0.3)
  ctx.lineTo(x + w * 0.79, skidY + 0.3)
  ctx.quadraticCurveTo(x + w * 0.82, skidY + 0.3, x + w * 0.81, skidY - 1.2)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.55)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.33, skidY - 0.6)
  ctx.lineTo(x + w * 0.78, skidY - 0.6)
  ctx.stroke()

  // 机头航炮 (随 aimAngle 对准出弹方向; 开火后坐)
  const gx = x + w / 2 + geo.pivotX * w
  const gy = y + geo.pivotY * h
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.beginPath()
  ctx.arc(gx, gy, 3.2, 0, Math.PI * 2)
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.8)
  ctx.stroke()
  ctx.save()
  ctx.translate(gx - Math.cos(aimAngle) * recoil * 2, gy - Math.sin(aimAngle) * recoil * 2)
  ctx.rotate(aimAngle)
  const gl = geo.barrelLen * w - 1.5
  ctx.fillStyle = COLORS.mechJoint
  ctx.fillRect(0, -1.4, gl, 2.8)
  strokeStyle(ctx, COLORS.mechWeapon, lw * 0.7)
  ctx.strokeRect(0, -1.4, gl, 2.8)
  ctx.fillStyle = COLORS.mechWeapon
  ctx.fillRect(gl - 2.6, -2.1, 2.6, 4.2)
  strokeStyle(ctx, COLORS.mechBody, lw * 0.45)
  ctx.beginPath()
  ctx.moveTo(2, -0.5)
  ctx.lineTo(gl - 3, -0.5)
  ctx.stroke()
  ctx.restore()

  // 主旋翼: 桅杆 + 旋转虚影盘 + 两对桨叶
  const hubX = x + w * 0.50
  const hubY = y + 3.4
  strokeStyle(ctx, COLORS.mechJoint, lw * 1.3)
  ctx.beginPath()
  ctx.moveTo(hubX, hubY + 1)
  ctx.lineTo(hubX, y + h * 0.16)
  ctx.stroke()
  const bladeLen = w * 0.50
  ctx.save()
  ctx.globalAlpha = 0.22
  ctx.translate(hubX, hubY)
  ctx.scale(1, 0.15)
  strokeStyle(ctx, COLORS.mechBody, 1.6)
  ctx.beginPath()
  ctx.arc(0, 0, bladeLen, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
  const rotorA = frame * 0.42
  strokeStyle(ctx, COLORS.mineBody, 2.2)
  for (let i = 0; i < 2; i++) {
    const a = rotorA + (i * Math.PI) / 2
    const bx = Math.cos(a) * bladeLen
    const by = Math.sin(a) * bladeLen * 0.15
    ctx.beginPath()
    ctx.moveTo(hubX - bx, hubY - by)
    ctx.lineTo(hubX + bx, hubY + by)
    ctx.stroke()
  }
  ctx.fillStyle = COLORS.mechBody
  ctx.beginPath()
  ctx.arc(hubX, hubY, 2, 0, Math.PI * 2)
  ctx.fill()
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.55)
  ctx.stroke()

  // 尾桨 (旋转虚影 + 两片桨叶)
  const tx = x + 3.6
  const ty = cy - h * 0.16
  ctx.save()
  ctx.globalAlpha = 0.2
  strokeStyle(ctx, COLORS.mechBody, 1)
  ctx.beginPath()
  ctx.arc(tx, ty, 5.4, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
  const tailA = frame * 0.9
  strokeStyle(ctx, COLORS.mechJoint, 1.5)
  ctx.beginPath()
  for (let i = 0; i < 2; i++) {
    const a = tailA + (i * Math.PI) / 2
    ctx.moveTo(tx - Math.cos(a) * 5.2, ty - Math.sin(a) * 5.2)
    ctx.lineTo(tx + Math.cos(a) * 5.2, ty + Math.sin(a) * 5.2)
  }
  ctx.stroke()

  // 尾翼航行灯 (闪烁) + 机头探照灯
  ctx.fillStyle = blink ? COLORS.mineLight : COLORS.mechWeapon
  ctx.beginPath()
  ctx.arc(x + 7, y + h * 0.05, 1.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.save()
  ctx.globalAlpha = 0.25
  ctx.fillStyle = COLORS.jellyfish
  ctx.beginPath()
  ctx.arc(x + w * 0.86, y + h * 0.57, 3.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = COLORS.jellyfish
  ctx.beginPath()
  ctx.arc(x + w * 0.86, y + h * 0.57, 1.3, 0, Math.PI * 2)
  ctx.fill()

  // 尾部排烟 (随帧向后上方飘散)
  const puff = (frame * 0.22) % 1
  ctx.save()
  ctx.globalAlpha = 0.22 * (1 - puff)
  ctx.fillStyle = COLORS.rock
  ctx.beginPath()
  ctx.arc(x + w * 0.28 - puff * 6, cy - h * 0.02 - puff * 6, 1.3 + puff * 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.restore()
}

// 重型坦克: 履带/负重轮 + 侧裙装甲 + 铸造炮塔 + 随出弹方向转动的炮管
export function drawTank(ctx, x, y, w, h, dir, frame, aimAngle = 0, recoil = 0) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.4, Math.min(w, h) * 0.06)
  const geo = HEAVY_VEHICLE_GEO.tank
  const bottom = y + h - 0.5
  const trackH = 8
  const trackY = bottom - trackH
  const trackX = x + 2.5
  const trackW = w - 5
  const blink = Math.floor(frame / 14) % 2 === 0

  // 履带槽 + 滚动齿纹
  ctx.fillStyle = COLORS.mechJoint
  ctx.fillRect(trackX, trackY, trackW, trackH)
  ctx.fillStyle = COLORS.mechBodyDark
  const lug = 3.2
  const off = (frame * 0.55) % lug
  for (let lx = trackX + 1 - off; lx < trackX + trackW - 1; lx += lug) {
    const x0 = Math.max(trackX + 1, lx)
    const x1 = Math.min(trackX + trackW - 1, lx + 1.7)
    if (x1 > x0) {
      ctx.fillRect(x0, trackY + 0.8, x1 - x0, 1.1)
      ctx.fillRect(x0, trackY + trackH - 1.9, x1 - x0, 1.1)
    }
  }
  // 负重轮 (带轮辐)
  const wheelY = trackY + trackH / 2
  const wheelR = 2.55
  for (let i = 0; i < 4; i++) {
    const wx = x + 8.5 + i * ((w - 17) / 3)
    ctx.fillStyle = COLORS.mechBody
    ctx.beginPath()
    ctx.arc(wx, wheelY, wheelR, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = COLORS.mechJoint
    ctx.beginPath()
    ctx.arc(wx, wheelY, wheelR * 0.48, 0, Math.PI * 2)
    ctx.fill()
    const sa = frame * 0.12 + i * 1.3
    strokeStyle(ctx, COLORS.mechBodyDark, 0.8)
    ctx.beginPath()
    ctx.moveTo(wx, wheelY)
    ctx.lineTo(wx + Math.cos(sa) * wheelR * 0.9, wheelY + Math.sin(sa) * wheelR * 0.9)
    ctx.stroke()
  }
  // 履带外框 + 上缘挡泥板
  strokeStyle(ctx, COLORS.mechBody, lw * 0.75)
  ctx.strokeRect(trackX, trackY, trackW, trackH)
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fillRect(x + 1.5, trackY - 1.4, w - 3, 1.7)

  // 车体 (梯形体, 车头在右侧斜面)
  const hullTop = y + h * 0.32
  ctx.beginPath()
  ctx.moveTo(x + 3, trackY - 1)
  ctx.lineTo(x + 6, hullTop + 1.5)
  ctx.lineTo(x + w * 0.64, hullTop)
  ctx.lineTo(x + w - 5, hullTop + 2.5)
  ctx.lineTo(x + w - 2, trackY - 1)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.9)
  ctx.stroke()
  // 前上装甲高光
  strokeStyle(ctx, COLORS.mechBody, lw * 0.65)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.64, hullTop + 0.7)
  ctx.lineTo(x + w - 5, hullTop + 3)
  ctx.stroke()
  // 侧裙装甲板接缝 + 铆钉
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.55)
  ctx.beginPath()
  for (let i = 1; i <= 2; i++) {
    const sx = x + 5 + (i * (w * 0.58)) / 3
    ctx.moveTo(sx, hullTop + 3)
    ctx.lineTo(sx, trackY - 2)
  }
  ctx.stroke()
  ctx.fillStyle = COLORS.mechBody
  for (let i = 0; i < 4; i++) {
    ctx.beginPath()
    ctx.arc(x + 7 + (i * (w * 0.62)) / 3, hullTop + 4.6, 0.8, 0, Math.PI * 2)
    ctx.fill()
  }
  // 尾部发动机散热格栅
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.55)
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    ctx.moveTo(x + 4.5, hullTop + 3.6 + i * 1.6)
    ctx.lineTo(x + 9.5, hullTop + 3.6 + i * 1.6)
  }
  ctx.stroke()

  // 炮塔座圈 + 铸造炮塔
  const px = x + w / 2 + geo.pivotX * w
  const py = y + geo.pivotY * h
  ctx.fillStyle = COLORS.mechJoint
  ctx.beginPath()
  ctx.arc(px, py + 1.2, 7.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.moveTo(px - 7.4, py + 1.8)
  ctx.quadraticCurveTo(px - 7.0, py - 4.4, px - 1.6, py - 5.2)
  ctx.quadraticCurveTo(px + 4.8, py - 5.0, px + 6.6, py + 0.4)
  ctx.lineTo(px + 6.0, py + 2.4)
  ctx.lineTo(px - 6.9, py + 2.4)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.85)
  ctx.stroke()
  // 炮塔顶部高光
  strokeStyle(ctx, COLORS.mechBody, lw * 0.6)
  ctx.beginPath()
  ctx.moveTo(px - 4.6, py - 3.4)
  ctx.quadraticCurveTo(px - 1, py - 4.6, px + 3.2, py - 3.4)
  ctx.stroke()
  // 舱盖 + 观察窗
  ctx.fillStyle = COLORS.mechBody
  ctx.beginPath()
  ctx.arc(px - 2.6, py - 2.2, 2.3, 0, Math.PI * 2)
  ctx.fill()
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.5)
  ctx.stroke()
  ctx.fillStyle = COLORS.mechCockpit
  ctx.fillRect(px + 1.2, py - 3.2, 2.2, 1.2)
  // 天线 + 警示灯
  strokeStyle(ctx, COLORS.mechJoint, 1)
  ctx.beginPath()
  ctx.moveTo(px - 6.4, py - 1.2)
  ctx.lineTo(px - 7.4, y + h * 0.02)
  ctx.stroke()
  ctx.fillStyle = blink ? COLORS.mineLight : COLORS.mechWeapon
  ctx.beginPath()
  ctx.arc(px - 7.4, y + h * 0.02, 1.2, 0, Math.PI * 2)
  ctx.fill()

  // 炮管 (沿出弹方向转动; 开火瞬间后坐)
  ctx.save()
  ctx.translate(px - Math.cos(aimAngle) * recoil * 2.4, py - Math.sin(aimAngle) * recoil * 2.4)
  ctx.rotate(aimAngle)
  // 炮盾
  ctx.beginPath()
  ctx.moveTo(-3.4, -4.2)
  ctx.lineTo(2.8, -3.4)
  ctx.lineTo(2.8, 3.4)
  ctx.lineTo(-3.4, 4.2)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.7)
  ctx.stroke()
  // 炮管
  const bl = geo.barrelLen * w
  ctx.fillStyle = COLORS.mechJoint
  ctx.fillRect(2, -1.6, bl - 2, 3.2)
  strokeStyle(ctx, COLORS.mechBodyDark, lw * 0.5)
  ctx.strokeRect(2, -1.6, bl - 2, 3.2)
  ctx.fillStyle = COLORS.mechBody
  ctx.fillRect(4, -1.1, bl - 8, 0.8)
  // 炮口制退器
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fillRect(bl - 4.2, -2.4, 4.2, 4.8)
  strokeStyle(ctx, COLORS.mechBody, lw * 0.55)
  ctx.strokeRect(bl - 4.2, -2.4, 4.2, 4.8)
  strokeStyle(ctx, COLORS.mechJoint, 0.8)
  ctx.beginPath()
  ctx.moveTo(bl - 2.8, -1.5)
  ctx.lineTo(bl - 0.9, -1.5)
  ctx.moveTo(bl - 2.8, 0.9)
  ctx.lineTo(bl - 0.9, 0.9)
  ctx.stroke()
  ctx.restore()

  // 车头灯
  ctx.fillStyle = COLORS.jellyfish
  ctx.beginPath()
  ctx.arc(x + w - 5.2, hullTop + 4.3, 1.4, 0, Math.PI * 2)
  ctx.fill()

  // 尾部排烟
  const puff = (frame * 0.18) % 1
  ctx.save()
  ctx.globalAlpha = 0.26 * (1 - puff)
  ctx.fillStyle = COLORS.rock
  ctx.beginPath()
  ctx.arc(x + 5 - puff * 5, hullTop - 1 - puff * 5, 1.3 + puff * 2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.restore()
}

// 雪地车: 后履带 + 前滑橇/减震 + 流线车身 + 挡风玻璃 + 车顶炮塔 + 旗杆
export function drawSnowmobile(ctx, x, y, w, h, dir, frame, aimAngle = 0, recoil = 0) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.4, Math.min(w, h) * 0.06)
  const geo = HEAVY_VEHICLE_GEO.snowmobile
  const bottom = y + h - 0.5
  const trackH = 7
  const trackY = bottom - trackH
  const trackW = w * 0.56
  const blink = Math.floor(frame / 12) % 2 === 0
  const cx = x + w / 2

  // 后履带 + 滚动齿纹
  ctx.fillStyle = COLORS.mechJoint
  ctx.fillRect(x + 2.5, trackY, trackW, trackH)
  ctx.fillStyle = COLORS.mechBodyDark
  const lug = 2.8
  const off = (frame * 0.5) % lug
  for (let lx = x + 3.5 - off; lx < x + 2.5 + trackW - 1; lx += lug) {
    const x0 = Math.max(x + 3.5, lx)
    const x1 = Math.min(x + 2.5 + trackW - 1, lx + 1.5)
    if (x1 > x0) {
      ctx.fillRect(x0, trackY + 0.7, x1 - x0, 1)
      ctx.fillRect(x0, trackY + trackH - 1.7, x1 - x0, 1)
    }
  }
  // 履带轮 (带轮辐)
  for (let i = 0; i < 3; i++) {
    const wx = x + 8 + i * ((trackW - 10) / 2)
    const wy = trackY + trackH / 2
    ctx.fillStyle = COLORS.mechBody
    ctx.beginPath()
    ctx.arc(wx, wy, 2.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = COLORS.mechJoint
    ctx.beginPath()
    ctx.arc(wx, wy, 1.05, 0, Math.PI * 2)
    ctx.fill()
    const sa = frame * 0.15 + i
    strokeStyle(ctx, COLORS.mechBodyDark, 0.7)
    ctx.beginPath()
    ctx.moveTo(wx, wy)
    ctx.lineTo(wx + Math.cos(sa) * 2.1, wy + Math.sin(sa) * 2.1)
    ctx.stroke()
  }
  strokeStyle(ctx, COLORS.mechBody, lw * 0.65)
  ctx.strokeRect(x + 2.5, trackY, trackW, trackH)

  // 前滑橇 + 减震支柱/弹簧
  const skiY = bottom - 1.5
  strokeStyle(ctx, COLORS.mechBodyDark, lw * 1.5)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.64, skiY)
  ctx.lineTo(x + w * 0.95, skiY)
  ctx.quadraticCurveTo(x + w - 0.5, skiY, x + w - 1.2, skiY - 2.4)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.55)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.66, skiY - 0.8)
  ctx.lineTo(x + w * 0.94, skiY - 0.8)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.9)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.74, y + h * 0.48)
  ctx.lineTo(x + w * 0.76, skiY - 1)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.6)
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    const sy = y + h * 0.66 + i * 1.7
    ctx.moveTo(x + w * 0.70, sy)
    ctx.lineTo(x + w * 0.80, sy + 0.9)
  }
  ctx.stroke()

  // 车身外形
  ctx.beginPath()
  ctx.moveTo(x + 2.5, trackY + 1)
  ctx.lineTo(x + w * 0.13, y + h * 0.36)
  ctx.quadraticCurveTo(x + w * 0.20, y + h * 0.15, x + w * 0.36, y + h * 0.14)
  ctx.lineTo(x + w * 0.54, y + h * 0.18)
  ctx.lineTo(x + w * 0.68, y + h * 0.34)
  ctx.lineTo(x + w * 0.88, y + h * 0.46)
  ctx.lineTo(x + w * 0.84, y + h * 0.62)
  ctx.lineTo(x + w * 0.58, trackY + 1)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.9)
  ctx.stroke()
  // 车身顶部高光 + 侧面涂装条
  strokeStyle(ctx, COLORS.mechBody, lw * 0.65)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.18, y + h * 0.30)
  ctx.lineTo(x + w * 0.66, y + h * 0.34)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechWeapon, lw * 0.9)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.16, y + h * 0.44)
  ctx.lineTo(x + w * 0.76, y + h * 0.56)
  ctx.stroke()

  // 座垫
  ctx.beginPath()
  ctx.moveTo(x + w * 0.18, y + h * 0.20)
  ctx.lineTo(x + w * 0.40, y + h * 0.18)
  ctx.lineTo(x + w * 0.44, y + h * 0.30)
  ctx.lineTo(x + w * 0.16, y + h * 0.32)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechJoint
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.45)
  ctx.stroke()

  // 挡风玻璃 + 反光
  ctx.beginPath()
  ctx.moveTo(x + w * 0.52, y + h * 0.26)
  ctx.lineTo(x + w * 0.64, y + h * 0.04)
  ctx.lineTo(x + w * 0.72, y + h * 0.12)
  ctx.lineTo(x + w * 0.62, y + h * 0.32)
  ctx.closePath()
  ctx.fillStyle = COLORS.mechCockpit
  ctx.fill()
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.7)
  ctx.stroke()
  strokeStyle(ctx, COLORS.text, lw * 0.55)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.61, y + h * 0.12)
  ctx.lineTo(x + w * 0.57, y + h * 0.24)
  ctx.stroke()

  // 车头灯 (带光晕, 闪烁)
  ctx.save()
  ctx.globalAlpha = 0.25
  ctx.fillStyle = COLORS.text
  ctx.beginPath()
  ctx.arc(x + w * 0.87, y + h * 0.51, 3.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = blink ? COLORS.text : COLORS.mechJoint
  ctx.beginPath()
  ctx.arc(x + w * 0.87, y + h * 0.51, 1.4, 0, Math.PI * 2)
  ctx.fill()

  // 车顶小炮塔 (随出弹方向转动; 开火后坐)
  const gx = cx + geo.pivotX * w
  const gy = y + geo.pivotY * h
  ctx.fillStyle = COLORS.mechJoint
  ctx.beginPath()
  ctx.arc(gx, gy, 2.9, 0, Math.PI * 2)
  ctx.fill()
  strokeStyle(ctx, COLORS.mechBody, lw * 0.65)
  ctx.stroke()
  ctx.save()
  ctx.translate(gx - Math.cos(aimAngle) * recoil * 2, gy - Math.sin(aimAngle) * recoil * 2)
  ctx.rotate(aimAngle)
  const bl = geo.barrelLen * w
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fillRect(0, -1.3, bl, 2.6)
  strokeStyle(ctx, COLORS.mechWeapon, lw * 0.65)
  ctx.strokeRect(0, -1.3, bl, 2.6)
  ctx.fillStyle = COLORS.mechWeapon
  ctx.fillRect(bl - 2.4, -1.9, 2.4, 3.8)
  strokeStyle(ctx, COLORS.mechBody, lw * 0.45)
  ctx.beginPath()
  ctx.moveTo(2, -0.4)
  ctx.lineTo(bl - 3, -0.4)
  ctx.stroke()
  ctx.restore()

  // 车尾巡逻旗杆 (旗面随帧摆动)
  const poleX = x + w * 0.15
  strokeStyle(ctx, COLORS.mechJoint, 1.2)
  ctx.beginPath()
  ctx.moveTo(poleX, y + h * 0.34)
  ctx.lineTo(poleX, y + 1)
  ctx.stroke()
  const wave = Math.sin(frame * 0.25) * 1.2
  ctx.beginPath()
  ctx.moveTo(poleX, y + 1)
  ctx.lineTo(poleX + 4.2, y + 2.2 + wave * 0.5)
  ctx.lineTo(poleX, y + 4)
  ctx.closePath()
  ctx.fillStyle = COLORS.mineLight
  ctx.fill()

  // 履带后扬起的雪雾
  ctx.save()
  ctx.globalAlpha = 0.5
  ctx.fillStyle = COLORS.text
  for (let i = 0; i < 3; i++) {
    const t = (frame * 0.05 + i * 0.33) % 1
    ctx.beginPath()
    ctx.arc(x + 3 - t * 4, bottom - 3 - t * 4, 0.8 + t * 1.2, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  ctx.restore()
}

// 敌方潜艇: 流线艇体 + 指挥塔/潜望镜 + 舷窗 + 尾鳍/螺旋桨 + 艇艏鱼雷管
export function drawSubmarine(ctx, x, y, w, h, dir, frame, aimAngle = 0, recoil = 0) {
  ctx.save()
  cxFlip(ctx, x, w, dir)
  x = Math.floor(x); y = Math.floor(y)
  const lw = Math.max(1.4, Math.min(w, h) * 0.06)
  const geo = HEAVY_VEHICLE_GEO.submarine
  const cy = y + h * 0.5
  const blink = Math.floor(frame / 15) % 2 === 0
  const glow = Math.floor(frame / 18) % 2 === 0

  // 艇体 (雪茄形)
  ctx.beginPath()
  ctx.moveTo(x + 3, cy)
  ctx.bezierCurveTo(x + w * 0.14, cy - h * 0.36, x + w * 0.54, cy - h * 0.38, x + w * 0.78, cy - h * 0.26)
  ctx.quadraticCurveTo(x + w * 0.97, cy - h * 0.17, x + w - 1, cy)
  ctx.quadraticCurveTo(x + w * 0.97, cy + h * 0.21, x + w * 0.76, cy + h * 0.28)
  ctx.bezierCurveTo(x + w * 0.50, cy + h * 0.36, x + w * 0.14, cy + h * 0.26, x + 3, cy)
  ctx.closePath()
  ctx.fillStyle = COLORS.torpedoDark
  ctx.fill()
  strokeStyle(ctx, COLORS.torpedo, lw)
  ctx.stroke()
  // 背脊受光高光 + 艇腹暗影
  strokeStyle(ctx, COLORS.deepMechLight, lw * 0.65)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.16, cy - h * 0.14)
  ctx.bezierCurveTo(x + w * 0.34, cy - h * 0.29, x + w * 0.60, cy - h * 0.29, x + w * 0.80, cy - h * 0.17)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.65)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.22, cy + h * 0.18)
  ctx.bezierCurveTo(x + w * 0.42, cy + h * 0.28, x + w * 0.62, cy + h * 0.27, x + w * 0.78, cy + h * 0.17)
  ctx.stroke()
  // 装甲接缝 + 铆钉
  strokeStyle(ctx, COLORS.mechJoint, lw * 0.5)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.30, cy - h * 0.24)
  ctx.lineTo(x + w * 0.30, cy + h * 0.22)
  ctx.moveTo(x + w * 0.66, cy - h * 0.26)
  ctx.lineTo(x + w * 0.66, cy + h * 0.24)
  ctx.stroke()
  ctx.fillStyle = COLORS.torpedo
  for (let i = 0; i < 3; i++) {
    ctx.beginPath()
    ctx.arc(x + w * (0.36 + i * 0.1), cy + h * 0.11, 0.7, 0, Math.PI * 2)
    ctx.fill()
  }
  // 艇艏红色识别带
  strokeStyle(ctx, COLORS.torpedoTip, lw * 1.3)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.86, cy + h * 0.16)
  ctx.lineTo(x + w * 0.90, cy - h * 0.06)
  ctx.stroke()

  // 指挥塔 (帆罩) + 加强筋 + 潜望镜/雷达桅杆
  ctx.beginPath()
  ctx.moveTo(x + w * 0.38, cy - h * 0.28)
  ctx.lineTo(x + w * 0.42, y + 2.6)
  ctx.quadraticCurveTo(x + w * 0.48, y + 1.2, x + w * 0.54, y + 2.6)
  ctx.lineTo(x + w * 0.58, cy - h * 0.28)
  ctx.closePath()
  ctx.fillStyle = COLORS.torpedoDark
  ctx.fill()
  strokeStyle(ctx, COLORS.torpedo, lw * 0.9)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechBodyDark, lw * 0.55)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.40, cy - h * 0.14)
  ctx.lineTo(x + w * 0.56, cy - h * 0.14)
  ctx.moveTo(x + w * 0.41, cy - h * 0.06)
  ctx.lineTo(x + w * 0.55, cy - h * 0.06)
  ctx.stroke()
  strokeStyle(ctx, COLORS.mechJoint, 1.3)
  ctx.beginPath()
  ctx.moveTo(x + w * 0.46, y + 2.6)
  ctx.lineTo(x + w * 0.46, y + 0.4)
  ctx.moveTo(x + w * 0.52, y + 2.6)
  ctx.lineTo(x + w * 0.52, y + 1.4)
  ctx.lineTo(x + w * 0.57, y + 1.4)
  ctx.stroke()
  ctx.fillStyle = blink ? COLORS.mineLight : COLORS.mechWeapon
  ctx.beginPath()
  ctx.arc(x + w * 0.46, y + 0.4, 1.1, 0, Math.PI * 2)
  ctx.fill()

  // 舷窗 (暖黄灯光)
  for (let i = 0; i < 2; i++) {
    const px = x + w * (0.36 + i * 0.16)
    const py = cy - h * 0.02
    ctx.fillStyle = COLORS.mechJoint
    ctx.beginPath()
    ctx.arc(px, py, 2.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = glow ? COLORS.jellyfish : COLORS.jellyfishDark
    ctx.beginPath()
    ctx.arc(px, py, 1.4, 0, Math.PI * 2)
    ctx.fill()
  }

  // 艇艏鱼雷发射管 (随 aimAngle 对准鱼雷出膛方向; 发射后坐)
  const gx = x + w / 2 + geo.pivotX * w
  const gy = y + geo.pivotY * h
  ctx.save()
  ctx.translate(gx - Math.cos(aimAngle) * recoil * 2, gy - Math.sin(aimAngle) * recoil * 2)
  ctx.rotate(aimAngle)
  const tl = geo.barrelLen * w
  ctx.fillStyle = COLORS.mechJoint
  ctx.fillRect(0, -2.2, tl, 4.4)
  strokeStyle(ctx, COLORS.torpedo, lw * 0.8)
  ctx.strokeRect(0, -2.2, tl, 4.4)
  ctx.fillStyle = COLORS.torpedoTip
  ctx.fillRect(2, -2.2, 1.8, 4.4)
  ctx.fillStyle = COLORS.mechBodyDark
  ctx.fillRect(tl - 3.4, -2.8, 3.4, 5.6)
  strokeStyle(ctx, COLORS.mechBody, lw * 0.55)
  ctx.strokeRect(tl - 3.4, -2.8, 3.4, 5.6)
  ctx.fillStyle = COLORS.shadow
  ctx.beginPath()
  ctx.arc(tl - 1.7, 0, 1.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 尾鳍 (上下安定面) + 桨轴 + 螺旋桨
  strokeStyle(ctx, COLORS.torpedo, lw * 0.85)
  for (const s of [-1, 1]) {
    ctx.beginPath()
    ctx.moveTo(x + w * 0.20, cy)
    ctx.lineTo(x + 2.5, cy + s * h * 0.30)
    ctx.lineTo(x + w * 0.17, cy + s * h * 0.14)
    ctx.closePath()
    ctx.fillStyle = COLORS.torpedoDark
    ctx.fill()
    ctx.stroke()
  }
  strokeStyle(ctx, COLORS.mechJoint, 1.5)
  ctx.beginPath()
  ctx.moveTo(x + 4, cy)
  ctx.lineTo(x + 1, cy)
  ctx.stroke()
  const pa = frame * 0.75
  strokeStyle(ctx, COLORS.mechBody, 1.4)
  ctx.beginPath()
  for (let i = 0; i < 3; i++) {
    const a = pa + (i * Math.PI * 2) / 3
    ctx.moveTo(x + 2.5, cy)
    ctx.lineTo(x + 2.5 + Math.cos(a) * 2.2, cy + Math.sin(a) * 3.6)
  }
  ctx.stroke()
  ctx.fillStyle = COLORS.mechBody
  ctx.beginPath()
  ctx.arc(x + 2.5, cy, 1.5, 0, Math.PI * 2)
  ctx.fill()

  // 螺旋桨搅动气泡 (向后上方漂散)
  ctx.save()
  ctx.fillStyle = COLORS.bubble
  for (let i = 0; i < 4; i++) {
    const t = (frame * 0.016 + i * 0.25) % 1
    ctx.globalAlpha = 0.65 * (1 - t)
    const bx = x + 4 - t * 6 + Math.sin((frame + i * 20) * 0.12) * 1.3
    const by = cy - 2 - t * 9 - (i % 2) * 2
    ctx.beginPath()
    ctx.arc(bx, by, 0.9 + (i % 2) * 0.7, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()

  ctx.restore()
}

// === 子弹 / 爆炸 / 道具 — 简笔画线条绘制 ===
export function drawBullet(ctx, x, y, w, h, color, type = 'normal') {
  x = Math.floor(x)
  y = Math.floor(y)
  const cx = x + w / 2
  const cy = y + h / 2
  ctx.save()
  strokeStyle(ctx, color, 1.5)

  if (type === 'laser') {
    // 激光光束: 细长线 + 两侧淡光晕，方向/长度由 Bullet.draw 挂载的 __beamRef 提供
    const b = ctx.__beamRef
    if (b) {
      const flicker = 0.85 + 0.15 * Math.sin(platform.now() / 40)
      const x0 = x
      const y0 = y
      const x1 = x + b.dirX * b.length
      const y1 = y + b.dirY * b.length
      const nx = -b.dirY * 1.5
      const ny = b.dirX * 1.5
      ctx.globalAlpha = 0.25 * flicker
      strokeLine(ctx, x0 - nx, y0 - ny, x1 - nx, y1 - ny)
      strokeLine(ctx, x0 + nx, y0 + ny, x1 + nx, y1 + ny)
      ctx.globalAlpha = 1
      strokeStyle(ctx, color, 2)
      strokeLine(ctx, x0, y0, x1, y1)
      ctx.globalAlpha = 0.9 * flicker
      strokeStyle(ctx, COLORS.text, 1.5)
      strokeLine(ctx, x0, y0, x1, y1)
    } else {
      strokeLine(ctx, x, cy, x + w, cy)
    }
  } else if (type === 'fireball') {
    // 喷火 (F): 飞行的火焰流, 沿速度方向拖尾, 拖尾/火芯随寿命闪动
    const b = ctx.__flameRef
    if (b) {
      const flicker = 0.82 + 0.18 * Math.sin(platform.now() / 34 + (b.life || 0) * 0.9)
      const sp = Math.hypot(b.vx, b.vy) || 1
      const ddx = b.vx / sp
      const ddy = b.vy / sp
      const tail = 12 * flicker
      // 外焰拖尾 (橙)
      ctx.globalAlpha = 0.4 * flicker
      strokeStyle(ctx, COLORS.explosion, 3.2)
      strokeLine(ctx, cx - ddx * tail, cy - ddy * tail, cx, cy)
      // 内焰拖尾 (武器色)
      ctx.globalAlpha = 0.9 * flicker
      strokeStyle(ctx, color, 2)
      strokeLine(ctx, cx - ddx * tail * 0.62, cy - ddy * tail * 0.62, cx, cy)
      // 火芯 + 白热高光
      ctx.globalAlpha = 1
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(cx, cy, 2.3 * flicker, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = COLORS.text
      ctx.beginPath()
      ctx.arc(cx + ddx * 0.6, cy + ddy * 0.6, 1.1, 0, Math.PI * 2)
      ctx.fill()
    } else {
      strokeLine(ctx, x, cy, x + w, cy)
    }
  } else if (type === 'flash') {
    // 闪光弹: 十字星形闪光，按帧闪烁
    const t = Math.floor(platform.now() / 60) % 2
    const r = (w + h) / 2 + (t ? 2 : 0)
    const d = r * 0.55
    ctx.globalAlpha = t ? 0.9 : 0.65
    strokeStyle(ctx, color, 1.5)
    strokeLine(ctx, cx - r, cy, cx + r, cy)
    strokeLine(ctx, cx, cy - r, cx, cy + r)
    strokeStyle(ctx, COLORS.text, 1.5)
    strokeLine(ctx, cx - d, cy - d, cx + d, cy + d)
    strokeLine(ctx, cx - d, cy + d, cx + d, cy - d)
  } else if (type === 'ink') {
    // 墨弹 (章鱼炮台): 空心小圆 + 墨点
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(1.5, w / 2), 0, Math.PI * 2)
    ctx.stroke()
    ctx.fillStyle = COLORS.inkColor
    ctx.beginPath()
    ctx.arc(cx, cy, 1, 0, Math.PI * 2)
    ctx.fill()
  } else if (type === 'torpedo') {
    // 鱼雷弹 (青蛙兵/深海机甲): 细长弹身 + 红色尖头
    strokeLine(ctx, x, cy, x + w, cy)
    strokeStyle(ctx, COLORS.torpedoTip, 1.5)
    strokeLine(ctx, x + w - 2, cy - 1.5, x + w, cy)
    strokeLine(ctx, x + w - 2, cy + 1.5, x + w, cy)
  } else if (type === 'mechball') {
    // 机甲炮弹: 实心圆弹 + 高光 + 尾焰, 明显区别于玩家的细直线弹
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(2, w / 2), 0, Math.PI * 2)
    ctx.fill()
    ctx.globalAlpha = 0.9
    strokeStyle(ctx, COLORS.explosion, 1.5)
    ctx.beginPath()
    ctx.arc(cx - 1, cy - 1, Math.max(1, w / 4), 0, Math.PI * 2)
    ctx.stroke()
  } else if (type === 'grenade') {
    // 手雷: 深色圆壳 + 顶部引信 + 闪动火花 (自转与剩余引信由 Game 传入 ctx.__grenadeRef)
    const g = ctx.__grenadeRef
    const spin = g ? (g.life * 0.5) % (Math.PI * 2) : 0
    ctx.fillStyle = COLORS.mechJoint
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(2.5, w / 2), 0, Math.PI * 2)
    ctx.fill()
    strokeStyle(ctx, COLORS.mineSpike, 1.2)
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(2.5, w / 2), 0, Math.PI * 2)
    ctx.stroke()
    // 环状刻纹 (随自转变化, 让玩家看出在滚动)
    strokeStyle(ctx, COLORS.mineBody, 1)
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(1.2, w / 3.5), spin, spin + 2.2)
    ctx.stroke()
    // 引信 (顶部小杆)
    strokeStyle(ctx, COLORS.mechJoint, 1.2)
    ctx.beginPath()
    ctx.moveTo(cx, cy - w / 2)
    ctx.lineTo(cx + 1.5, cy - w / 2 - 3)
    ctx.stroke()
    // 闪动火花 (引信越接近爆炸越亮)
    const blink = g ? (Math.floor(g.life / 4) % 2 === 0) : true
    ctx.fillStyle = blink ? COLORS.explosion : COLORS.mechWeapon
    ctx.beginPath()
    ctx.arc(cx + 1.5, cy - w / 2 - 3.5, 1.4, 0, Math.PI * 2)
    ctx.fill()
  } else {
    // normal: 短横线弹丸 + 弹头高光
    strokeLine(ctx, x, cy, x + w, cy)
    ctx.globalAlpha = 0.85
    strokeStyle(ctx, COLORS.text, 1.5)
    strokeLine(ctx, x + w * 0.5, cy, x + w, cy)
  }
  ctx.restore()
}

// === 手雷图标 (HUD 用): 红色手雷造型 (红雷体 + 高光 + 金属顶盖/引信) ===
export function drawGrenadeIcon(ctx, x, y, r = 3) {
  ctx.save()
  const bodyRx = r * 0.96
  const bodyRy = r * 1.12
  const bodyCy = y + r * 0.28
  // 雷体: 红色卵形外壳 + 深红描边 (用缩放圆绘制, 兼容简化 Canvas mock)
  const drawEgg = (cx, cy, rx, ry, rot) => {
    ctx.save()
    ctx.translate(cx, cy)
    if (rot) ctx.rotate(rot)
    ctx.scale(1, ry / rx)
    ctx.beginPath()
    ctx.arc(0, 0, rx, 0, Math.PI * 2)
    ctx.restore()
  }
  ctx.fillStyle = COLORS.mineLight
  drawEgg(x, bodyCy, bodyRx, bodyRy, 0)
  ctx.fill()
  ctx.strokeStyle = '#8c1410'
  ctx.lineWidth = 1
  drawEgg(x, bodyCy, bodyRx, bodyRy, 0)
  ctx.stroke()
  // 雷体左侧高光 (让红色更有立体感)
  ctx.fillStyle = '#ffd0b8'
  ctx.globalAlpha = 0.85
  drawEgg(x - r * 0.38, bodyCy - r * 0.28, Math.max(0.5, r * 0.22), Math.max(0.8, r * 0.42), -0.35)
  ctx.fill()
  ctx.globalAlpha = 1
  // 雷体中部横刻纹
  ctx.strokeStyle = '#8c1410'
  ctx.lineWidth = 0.8
  ctx.beginPath()
  ctx.moveTo(x - r * 0.72, bodyCy + r * 0.18)
  ctx.lineTo(x + r * 0.72, bodyCy + r * 0.18)
  ctx.stroke()
  // 金属顶盖 + 引信座
  ctx.fillStyle = COLORS.mineSpike
  ctx.fillRect(x - r * 0.42, bodyCy - bodyRy - 0.6, r * 0.84, Math.max(1.4, r * 0.5))
  // 引信拉杆 (向右上翘) + 拉环
  ctx.strokeStyle = COLORS.mechJoint
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(x, bodyCy - bodyRy - 0.4)
  ctx.lineTo(x + r * 0.5, bodyCy - bodyRy - 1.6)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x + r * 0.82, bodyCy - bodyRy - 1.4, Math.max(0.9, r * 0.34), 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

// === 命数图标 (HUD 用): 迷你火柴人剪影 (替代 ♥) ===
// x,y 为脚底中点; h 为总高度; color 为剪影颜色
export function drawStickmanIcon(ctx, x, y, h = 10, color = COLORS.player) {
  const headR = h * 0.17
  const headY = y - h + headR
  const neckY = headY + headR
  const hipY = y - h * 0.34
  const armY = neckY + h * 0.16
  const armSpan = h * 0.27
  const legSpan = h * 0.25
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = Math.max(1.1, h * 0.15)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // 头
  ctx.beginPath()
  ctx.arc(x, headY, headR, 0, Math.PI * 2)
  ctx.fill()
  // 躯干 + 平举双臂 + 分腿站姿
  ctx.beginPath()
  ctx.moveTo(x, neckY)
  ctx.lineTo(x, hipY)
  ctx.moveTo(x - armSpan, armY)
  ctx.lineTo(x + armSpan, armY)
  ctx.moveTo(x, hipY)
  ctx.lineTo(x - legSpan, y)
  ctx.moveTo(x, hipY)
  ctx.lineTo(x + legSpan, y)
  ctx.stroke()
  ctx.restore()
}

// 爆炸绘制用确定性伪随机 (固定种子哈希, 不依赖 Math.random, 保证快照可复现)
function expNoise(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

// 爆炸: 冲击波环 + 多瓣火球 (白热核心→黄→橙→暗红, 随时间降温) + 上升浓烟 + 飞溅火星
// radius 为视觉爆炸半径 (px): 默认小爆 14 / 大爆 22; 手雷传入 GRENADE_RADIUS 使视觉与判定范围一致
export function drawExplosion(ctx, x, y, frame, maxFrame, radius = 18) {
  const t = Math.min(1, frame / maxFrame)
  const cx = x
  const cy = y
  const R = radius
  ctx.save()

  // 1) 冲击波环: 前 55% 快速扩散到满半径 (先快后慢), 白亮外环 + 橙色内环
  if (t < 0.55) {
    const k = t / 0.55
    const ease = 1 - (1 - k) * (1 - k)
    const ringR = R * (0.22 + 0.82 * ease)
    ctx.globalAlpha = (1 - k) * 0.9
    strokeStyle(ctx, '#fff8dc', Math.max(1, 2.5 * (1 - k) + 0.5))
    ctx.beginPath()
    ctx.arc(cx, cy, ringR, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalAlpha = (1 - k) * 0.5
    strokeStyle(ctx, '#ff9a2e', Math.max(1, 2 * (1 - k)))
    ctx.beginPath()
    ctx.arc(cx, cy, ringR * 0.8, 0, Math.PI * 2)
    ctx.stroke()
  }

  // 2) 火焰主体: 前 80% 膨胀 + 降温 (白热→橙黄→暗红), 三层不规则火球 (外/中/芯)
  if (t < 0.8) {
    const k = t / 0.8
    const grow = 1 - Math.pow(1 - Math.min(1, k * 1.7), 2)
    const spread = R * (0.22 + 0.58 * grow)
    let outerCol, midCol, coreCol
    if (k < 0.35) { outerCol = '#e2481c'; midCol = '#ff8a1e'; coreCol = '#ffe98a' }
    else if (k < 0.65) { outerCol = '#b83416'; midCol = '#f0701c'; coreCol = '#ffc94a' }
    else { outerCol = '#7a2414'; midCol = '#b8481a'; coreCol = '#e87a20' }
    // 外焰: 7 瓣暗红橙火球, 向外翻卷
    ctx.fillStyle = outerCol
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.85
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + expNoise(i + 1) * 0.7 + frame * 0.03
      const d = spread * 0.42 * (0.75 + 0.4 * expNoise(i + 5))
      const rr = spread * 0.46 * (1 - 0.3 * k)
      if (rr <= 0.2) continue
      ctx.beginPath()
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr, 0, Math.PI * 2)
      ctx.fill()
    }
    // 中焰: 5 瓣橙色火球
    ctx.fillStyle = midCol
    ctx.globalAlpha = Math.max(0, 1 - k * 1.1) * 0.95
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - expNoise(i + 11) * 0.6 - frame * 0.02
      const d = spread * 0.24 * (0.7 + 0.4 * expNoise(i + 13))
      const rr = spread * 0.34 * (1 - 0.35 * k)
      if (rr <= 0.2) continue
      ctx.beginPath()
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr, 0, Math.PI * 2)
      ctx.fill()
    }
    // 火芯: 前 45% 白热亮核, 之后收成橙黄小核
    if (k < 0.62) {
      const coreK = 1 - k / 0.62
      ctx.globalAlpha = Math.min(1, coreK * 1.4)
      ctx.fillStyle = k < 0.28 ? '#fffbe6' : coreCol
      const cr = Math.max(1, spread * 0.3 * coreK)
      ctx.beginPath()
      ctx.arc(cx, cy, cr, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 3) 浓烟: 32% 之后从火球中翻出 7 团深灰褐烟柱, 上升 + 扩散 + 淡出
  if (t > 0.32) {
    const k = (t - 0.32) / 0.68
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + expNoise(i + 23) * 0.9
      const d = R * (0.16 + 0.62 * k) * (0.6 + 0.5 * expNoise(i + 29))
      const rr = R * (0.2 + 0.18 * expNoise(i + 31)) * (0.5 + 0.9 * k)
      const px = cx + Math.cos(a) * d
      const py = cy + Math.sin(a) * d * 0.8 - k * R * 0.32
      if (rr <= 0.3) continue
      ctx.globalAlpha = Math.max(0, (1 - k) * 0.5)
      ctx.fillStyle = i % 2 ? '#3a302c' : '#2a2220'
      ctx.beginPath()
      ctx.arc(px, py, rr, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 4) 飞溅火星: 14 道拖尾短线, 初速快后衰减并受重力下坠, 全程可见
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + expNoise(i + 3) * 0.6
    const spd = 0.55 + expNoise(i + 7) * 0.85
    const dist = R * (0.12 + spd * (1 - (1 - t) * (1 - t)))
    const gravity = t * t * R * 0.42
    const hx = cx + Math.cos(a) * dist
    const hy = cy + Math.sin(a) * dist + gravity
    const tailLen = Math.max(1.2, R * 0.16 * (1 - t) * (0.5 + spd))
    const alpha = Math.max(0, 1 - t * 1.05)
    if (alpha <= 0.02) continue
    ctx.globalAlpha = alpha
    strokeStyle(ctx, i % 3 === 0 ? '#fff2b0' : i % 3 === 1 ? '#ffc23c' : '#ff7a1c', Math.max(1, R * 0.045))
    strokeLine(ctx, hx, hy, hx - Math.cos(a) * tailLen, hy - Math.sin(a) * tailLen + gravity * 0.4)
  }

  // 5) 余烬亮点: 前 60% 向外散开的星点
  if (t < 0.6) {
    const k = t / 0.6
    ctx.fillStyle = '#ffd86a'
    ctx.globalAlpha = (1 - k) * 0.9
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + expNoise(i + 41)
      const d = R * (0.35 + 0.62 * k) * (0.7 + 0.5 * expNoise(i + 43))
      ctx.beginPath()
      ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, Math.max(0.8, R * 0.035), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

// === 飞行补给舱 (魂斗罗式空中武器舱): 红白胶囊 + 尾焰 + 字母标识 ===
export function drawSupplyPod(ctx, x, y, frame, letter, dir = 1) {
  x = Math.round(x)
  y = Math.round(y)
  ctx.save()
  // 尾焰 (位于飞行反方向, 闪烁)
  const flick = Math.sin(frame * 0.7) * 1.5
  const tailX = dir >= 0 ? x + 1 : x + 21
  const dirSign = dir >= 0 ? -1 : 1
  ctx.fillStyle = '#f8a028'
  ctx.beginPath()
  ctx.moveTo(tailX, y + 3)
  ctx.lineTo(tailX + dirSign * (5 + flick), y + 6)
  ctx.lineTo(tailX, y + 9)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#fcf0a0'
  ctx.beginPath()
  ctx.moveTo(tailX, y + 5)
  ctx.lineTo(tailX + dirSign * (2.5 + flick * 0.4), y + 6)
  ctx.lineTo(tailX, y + 7)
  ctx.closePath()
  ctx.fill()
  // 舱体 (红白胶囊)
  ctx.fillStyle = '#c82828'
  ctx.fillRect(x + 1, y + 2, 20, 8)
  ctx.fillRect(x + 2, y + 1, 18, 10)
  ctx.fillStyle = '#f8f0dc'
  ctx.fillRect(x + 3, y + 2, 16, 3)
  ctx.fillStyle = '#8c1818'
  ctx.fillRect(x + 2, y + 9, 18, 2)
  // 舱身框线
  strokeStyle(ctx, '#381010', 1)
  ctx.strokeRect(x + 2.5, y + 1.5, 17, 9)
  // 上下稳定翼
  ctx.fillStyle = '#f0c040'
  ctx.fillRect(x + 7, y - 1, 3, 2)
  ctx.fillRect(x + 13, y - 1, 3, 2)
  ctx.fillRect(x + 7, y + 11, 3, 2)
  ctx.fillRect(x + 13, y + 11, 3, 2)
  // 指示灯闪烁
  ctx.fillStyle = (Math.floor(frame / 8) % 2 === 0) ? '#fcf838' : '#f87828'
  ctx.fillRect(x + 2.5, y + 5, 2, 2)
  // 中央白色徽标 + 字母
  ctx.fillStyle = '#fcfcfc'
  ctx.fillRect(x + 7, y + 2.6, 11, 7)
  ctx.fillStyle = '#181818'
  ctx.font = 'bold 8px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(letter, x + 12.5, y + 6.4)
  ctx.restore()
}

// 道具: 14x10 简笔画方框 + 字母，保留 frame 驱动的浮动与闪烁
export function drawPowerUp(ctx, x, y, frame, letter) {
  x = Math.floor(x)
  y = Math.floor(y)
  const bob = Math.sin(frame * 0.1) * 1.5
  y += bob
  const flash = Math.floor(frame / 8) % 2 === 0
  ctx.save()
  strokeStyle(ctx, flash ? COLORS.text : COLORS.explosion, 1.5)
  ctx.strokeRect(x + 0.75, y + 0.75, 12.5, 8.5)
  const tick = 1.5
  strokeLine(ctx, x + 1, y + 3, x + 1, y + 1)
  strokeLine(ctx, x + 1, y + 1, x + 1 + tick, y + 1)
  strokeLine(ctx, x + 13, y + 3, x + 13, y + 1)
  strokeLine(ctx, x + 13, y + 1, x + 13 - tick, y + 1)
  strokeLine(ctx, x + 1, y + 7, x + 1, y + 9)
  strokeLine(ctx, x + 1, y + 9, x + 1 + tick, y + 9)
  strokeLine(ctx, x + 13, y + 7, x + 13, y + 9)
  strokeLine(ctx, x + 13, y + 9, x + 13 - tick, y + 9)
  ctx.fillStyle = COLORS.text
  ctx.font = 'bold 8px monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(letter, x + 7, y + 5)
  ctx.restore()
}

// === 地形瓦片绘制 — 简笔画（16x16 网格对齐，线条溢出 <=1px） ===
function fillBlock(ctx, x, y, w, h, color) {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
}

function strokeWave(ctx, x0, x1, y, amp, period, phase) {
  ctx.beginPath()
  ctx.moveTo(x0, y)
  for (let x = x0; x < x1; x += period) {
    const dir = Math.floor((x + phase) / period) % 2 === 0 ? -1 : 1
    ctx.quadraticCurveTo(x + period / 2, y + amp * dir, Math.min(x + period, x1), y)
  }
  ctx.stroke()
}

// 瓦片坐标确定性哈希 (同一格纹理固定, 不随滚动闪烁)
function tileRand(c, r, s) {
  const v = Math.sin(c * 12.9898 + r * 78.233 + s * 37.719) * 43758.5453
  return v - Math.floor(v)
}

// isTopLeft: 标记该瓦片是否为堆叠结构 (弹药箱 2x2) 的**左上角格**
//            —— 只有左上角那一格负责画完整形体, 其余格不画, 避免重复描边
// frame: 用于地雷红灯闪烁等时间相关效果 (Level.draw 每帧传入)
// options: { theme, tx, ty, above } —— 主题化结构瓦片 (类型 1-6) 的绘制上下文
//          theme 缺省回退 'jungle', 旧调用方式 (只传 7 个参数) 完全兼容
export function drawTile(ctx, sx, sy, type, isTopLeft = true, frame = 0, crateHp = CRATE_MAX_HP, options = {}) {
  ctx.save()
  const opts = options || {}
  // 类型 1-6 为按主题换肤的结构瓦片, 由 TileArt 按 (theme, tx, ty) 绘制
  if (type >= 1 && type <= 6 && drawBiomeTile(ctx, opts.theme || 'jungle', type, sx, sy, opts.tx || 0, opts.ty || 0, opts.above || 0, frame)) {
    ctx.restore()
    return
  }
  switch (type) {
    case 7: { // 沙土地面（实体）
      const c = opts.tx || 0, r = opts.ty || 0
      fillBlock(ctx, sx, sy, 16, 16, COLORS.sand)
      // 下层压实暗沙
      fillBlock(ctx, sx, sy + 11, 16, 5, COLORS.sandDark)
      fillBlock(ctx, sx, sy + 12.4, 16, 3.6, '#c08034')
      // 顶部亮沙 + 分界
      fillBlock(ctx, sx, sy, 16, 2.4, COLORS.sandLight)
      fillBlock(ctx, sx, sy + 2.4, 16, 1.2, COLORS.sandDark)
      // 风蚀波纹 (亮暗成对)
      strokeStyle(ctx, COLORS.sandDark, 1)
      strokeWave(ctx, sx + 1.5, sx + 10, sy + 7, 1, 4, c)
      strokeWave(ctx, sx + 6.5, sx + 14.5, sy + 10.2, 1, 4, 2 + c)
      strokeStyle(ctx, COLORS.sandLight, 0.9)
      strokeWave(ctx, sx + 3, sx + 9, sy + 5.6, 0.8, 4, c)
      // 砂砾颗粒
      for (let i = 0; i < 4; i++) {
        const rx = sx + 1.5 + tileRand(c, r, i + 1) * 13
        const ry = sy + 5 + tileRand(c, r, i + 5) * 9
        fillBlock(ctx, rx, ry, 1.2, 1.2, i % 2 ? COLORS.sandLight : COLORS.sandDark)
      }
      break
    }
    case 8: { // 沙丘（实体，高地）
      const c = opts.tx || 0, r = opts.ty || 0
      fillBlock(ctx, sx, sy, 16, 16, COLORS.dune)
      // 背风坡暗面 + 底部阴影
      fillBlock(ctx, sx + 9.4, sy + 3.4, 6.6, 12.6, '#c0802c')
      fillBlock(ctx, sx, sy + 12, 16, 4, '#b87828')
      // 丘脊亮边
      fillBlock(ctx, sx, sy, 16, 2.2, COLORS.sandLight)
      fillBlock(ctx, sx, sy + 2.2, 16, 1.3, COLORS.sandDark)
      // 层理弧线
      strokeStyle(ctx, COLORS.sandDark, 1.1)
      ctx.beginPath()
      ctx.moveTo(sx + 1.5, sy + 6.2)
      ctx.quadraticCurveTo(sx + 5, sy + 4.4, sx + 8.6, sy + 6.4)
      ctx.moveTo(sx + 6, sy + 11)
      ctx.quadraticCurveTo(sx + 9.5, sy + 9.2, sx + 13.6, sy + 11)
      ctx.stroke()
      strokeStyle(ctx, COLORS.sandLight, 0.9)
      ctx.beginPath()
      ctx.moveTo(sx + 1.6, sy + 5.4)
      ctx.quadraticCurveTo(sx + 5, sy + 3.8, sx + 8.2, sy + 5.6)
      ctx.stroke()
      // 沙粒
      for (let i = 0; i < 3; i++) {
        fillBlock(ctx, sx + 2 + tileRand(c, r, i + 20) * 11, sy + 7 + tileRand(c, r, i + 24) * 6, 1.2, 1.2, COLORS.sandDark)
      }
      break
    }
    case 9: // 地雷（危险物, 踩到即爆炸扣血）
      // 深色半圆雷体 + 顶部尖刺 + 引信 + 闪烁红灯
      // —— 与背景装饰明显区分: 背景是**淡化剪影**, 地雷是**实心深色 + 红灯**,
      //    一眼能判断"这个要避开"。
      //
      // 地雷坐在**格子底部** (半圆弧心 = 格底 = 地面线), 像放在地面上,
      // 而不是浮在格子中间 (之前弧心在 sy+13, 只露 8px, 看着像飘在空中)。
      const mBase = sy + 16   // 格底 = 地面线
      const mR = 6            // 雷体半径
      const mCx = sx + 8      // 水平中心
      ctx.fillStyle = COLORS.mineBody
      ctx.beginPath()
      ctx.arc(mCx, mBase, mR, Math.PI, 0)
      ctx.closePath()
      ctx.fill()
      strokeStyle(ctx, COLORS.mechJoint, 1)
      ctx.beginPath()
      ctx.arc(mCx, mBase, mR, Math.PI, 0)
      ctx.stroke()
      // 尖刺 (沿地面向外放射)
      strokeStyle(ctx, COLORS.mechJoint, 1.2)
      strokeLine(ctx, mCx - mR + 1, mBase, mCx - mR - 1.5, mBase - 2.5)
      strokeLine(ctx, mCx + mR - 1, mBase, mCx + mR + 1.5, mBase - 2.5)
      strokeLine(ctx, mCx, mBase - mR, mCx, mBase - mR - 2.5)
      // 引信 (从雷体顶部上翘)
      strokeStyle(ctx, COLORS.mechJoint, 1.2)
      ctx.beginPath()
      ctx.moveTo(mCx, mBase - mR)
      ctx.quadraticCurveTo(mCx + 2.5, mBase - mR - 2.8, mCx + 4, mBase - mR - 1.8)
      ctx.stroke()
      // 闪烁红灯 (提示危险)
      const blink = (frame % 20) < 12
      ctx.fillStyle = blink ? COLORS.explosion : COLORS.mechJoint
      ctx.beginPath()
      ctx.arc(mCx + 4, mBase - mR - 1.8, 1.7, 0, Math.PI * 2)
      ctx.fill()
      break
    case 10: // 弹药箱（实体障碍, 占 2x2 格 = 32x32px, 可跳上顶）
      // 正方形箱体: 宽 2 格 (32px) x 高 2 格 (32px)
      // —— 与主角视觉高 44px 同量级, 横向有分量, 读作"箱子"而非"门框";
      //    底边与地面线齐平, 不悬空; 占满格子 -> 碰撞盒无缝隙。
      //
      // 箱子横跨 2x2 共 4 格, 每格都会被绘制一次, 因此**只在左上角那一格**
      // 画完整箱体 (isTopLeft), 其余 3 格不画, 避免重复描边。
      if (isTopLeft) {
        const W = 32, H = 32
        // 箱体 (木色)
        fillBlock(ctx, sx, sy, W, H, COLORS.ammoCrate)
        // 顶盖 (略亮)
        fillBlock(ctx, sx, sy, W, 4, COLORS.ammoCrateTop)
        // 箱体描边
        strokeStyle(ctx, COLORS.ammoCrateDark, 1.5)
        ctx.strokeRect(sx + 0.5, sy + 0.5, W - 1, H - 1)
        // 中缝 (横向木板分隔)
        strokeLine(ctx, sx + 1, sy + 16, sx + W - 1, sy + 16)
        // 金属包角 (四角)
        strokeStyle(ctx, COLORS.ammoCrateDark, 2)
        strokeLine(ctx, sx + 0.5, sy + 0.5, sx + 5, sy + 0.5)
        strokeLine(ctx, sx + W - 5, sy + 0.5, sx + W - 0.5, sy + 0.5)
        strokeLine(ctx, sx + 0.5, sy + H - 0.5, sx + 5, sy + H - 0.5)
        strokeLine(ctx, sx + W - 5, sy + H - 0.5, sx + W - 0.5, sy + H - 0.5)
        // 斜撑木条 (木箱感, 左右各一组)
        strokeStyle(ctx, COLORS.ammoCrateDark, 1.5)
        strokeLine(ctx, sx + 3, sy + 12, sx + 11, sy + 20)
        strokeLine(ctx, sx + W - 3, sy + 12, sx + W - 11, sy + 20)
        // 弹药标识: 黄色三发弹壳 (居中)
        strokeStyle(ctx, '#fcfc28', 1.5)
        for (let i = 0; i < 3; i++) {
          const bx = sx + 11 + i * 5
          ctx.beginPath()
          ctx.moveTo(bx, sy + 27)
          ctx.lineTo(bx, sy + 21)
          ctx.stroke()
          ctx.beginPath()
          ctx.arc(bx, sy + 20, 1.4, 0, Math.PI * 2)
          ctx.stroke()
        }
        // 受损裂纹: 每挨一发多一道裂痕, 3 发后整箱炸裂消失
        const dmg = CRATE_MAX_HP - crateHp
        if (dmg >= 1) {
          strokeStyle(ctx, COLORS.ammoCrateDark, 1.6)
          ctx.beginPath()
          ctx.moveTo(sx + 4, sy + 3)
          ctx.lineTo(sx + 9, sy + 10)
          ctx.lineTo(sx + 6, sy + 16)
          ctx.lineTo(sx + 12, sy + 22)
          ctx.stroke()
          // 崩掉的木屑缺口 (右上角)
          ctx.fillStyle = COLORS.ammoCrateDark
          ctx.fillRect(sx + W - 5, sy + 1, 4, 3)
        }
        if (dmg >= 2) {
          // 第 2 发: 交叉大裂纹 + 整体压暗, 一眼看出快炸了
          ctx.fillStyle = 'rgba(0, 0, 0, 0.16)'
          ctx.fillRect(sx + 1, sy + 1, W - 2, H - 2)
          strokeStyle(ctx, '#2b1c0e', 1.8)
          ctx.beginPath()
          ctx.moveTo(sx + W - 3, sy + 5)
          ctx.lineTo(sx + 20, sy + 13)
          ctx.lineTo(sx + 25, sy + 20)
          ctx.lineTo(sx + 18, sy + H - 2)
          ctx.moveTo(sx + 6, sy + 16)
          ctx.lineTo(sx + 20, sy + 13)
          ctx.stroke()
          ctx.fillStyle = COLORS.ammoCrateDark
          ctx.fillRect(sx + 1, sy + H - 4, 4, 3)
        }
      }
      break
    case 11: { // 金属平台（实体，可站）
      const c = opts.tx || 0
      fillBlock(ctx, sx, sy, 16, 16, COLORS.metalPlatformDark)
      fillBlock(ctx, sx, sy + 12, 16, 4, '#2c2c2c')
      // 顶面钢板 + 高光倒角
      fillBlock(ctx, sx, sy, 16, 4, COLORS.metalPlatform)
      fillBlock(ctx, sx, sy, 16, 1.2, '#c8c8c8')
      fillBlock(ctx, sx, sy + 3.2, 16, 1, '#585858')
      // 交叉斜撑
      strokeStyle(ctx, COLORS.metalPlatform, 1.4)
      strokeLine(ctx, sx + 2, sy + 5, sx + 14, sy + 14)
      strokeLine(ctx, sx + 14, sy + 5, sx + 2, sy + 14)
      // 铆钉
      fillBlock(ctx, sx + 2, sy + 2, 1.6, 1.6, '#d8d8d8')
      fillBlock(ctx, sx + 12.4, sy + 2, 1.6, 1.6, '#d8d8d8')
      fillBlock(ctx, sx + 2.2, sy + 6, 1.2, 1.2, '#a0a0a0')
      fillBlock(ctx, sx + 12.6, sy + 6, 1.2, 1.2, '#a0a0a0')
      // 交替警示黄标
      if (c % 2 === 0) fillBlock(ctx, sx + 7.2, sy + 2.1, 1.8, 1.2, '#f0c040')
      break
    }
    case 12: // 流沙坑（致命，非实体）
      // 深褐底 + 警示斜纹 + 红色危险边, 与浅沙地面明显区分
      fillBlock(ctx, sx, sy, 16, 16, '#7a4e20')
      fillBlock(ctx, sx, sy + 12, 16, 4, '#54330e')
      // 沙流漩涡线
      strokeStyle(ctx, '#5e3c14', 1.2)
      ctx.beginPath()
      ctx.moveTo(sx + 2, sy + 6)
      ctx.quadraticCurveTo(sx + 8, sy + 3.4, sx + 14, sy + 6.4)
      ctx.moveTo(sx + 3, sy + 10.4)
      ctx.quadraticCurveTo(sx + 8, sy + 8, sx + 13, sy + 10.6)
      ctx.stroke()
      // 警示斜纹 + 红色危险边
      strokeStyle(ctx, '#4a2e10', 2)
      strokeLine(ctx, sx + 1, sy + 15, sx + 9, sy + 1)
      strokeLine(ctx, sx + 7, sy + 15, sx + 15, sy + 1)
      strokeStyle(ctx, COLORS.enemy, 1.8)
      strokeLine(ctx, sx + 0.75, sy + 1, sx + 15.25, sy + 1)
      strokeStyle(ctx, '#b07030', 1)
      strokeWave(ctx, sx + 0.75, sx + 15.25, sy + 11, 1.5, 5, 0)
      // 下沉气泡
      fillBlock(ctx, sx + 5, sy + 4.4, 1.6, 1.6, '#a8743a')
      fillBlock(ctx, sx + 10, sy + 7, 1.2, 1.2, '#a8743a')
      break
    case 13: { // 珊瑚礁地面（实体，可站）
      const c = opts.tx || 0, r = opts.ty || 0
      fillBlock(ctx, sx, sy, 16, 16, COLORS.coral)
      fillBlock(ctx, sx, sy + 12, 16, 4, COLORS.coralDark)
      // 顶部亮珊瑚层
      fillBlock(ctx, sx, sy, 16, 2.4, COLORS.coralBranch)
      fillBlock(ctx, sx, sy + 2.4, 16, 1.1, COLORS.coralDark)
      // 珊瑚枝
      strokeStyle(ctx, COLORS.coralDark, 1.3)
      strokeLine(ctx, sx + 4, sy + 13, sx + 4, sy + 8)
      strokeLine(ctx, sx + 4, sy + 8, sx + 2, sy + 6)
      strokeLine(ctx, sx + 4, sy + 8, sx + 6.5, sy + 6)
      strokeLine(ctx, sx + 11, sy + 14, sx + 11, sy + 9)
      strokeLine(ctx, sx + 11, sy + 9, sx + 9, sy + 7)
      strokeLine(ctx, sx + 11, sy + 9, sx + 13, sy + 7)
      // 珊瑚虫孔亮点
      for (let i = 0; i < 3; i++) {
        const px = sx + 2 + tileRand(c, r, i + 31) * 12
        const py = sy + 5 + tileRand(c, r, i + 35) * 8
        fillBlock(ctx, px, py, 1.3, 1.3, i % 2 ? '#d8ece6' : '#8fb8a8')
      }
      break
    }
    case 14: { // 锈蚀金属（实体）
      const c = opts.tx || 0, r = opts.ty || 0
      fillBlock(ctx, sx, sy, 16, 16, COLORS.rustMetal)
      fillBlock(ctx, sx, sy + 12, 16, 4, COLORS.rustMetalDark)
      // 顶部金属亮边
      fillBlock(ctx, sx, sy, 16, 2.4, COLORS.rustMetalLight)
      fillBlock(ctx, sx, sy + 2.4, 16, 1, COLORS.rustMetalDark)
      // 板材拼缝与铆钉
      strokeStyle(ctx, COLORS.rustMetalDark, 1)
      strokeLine(ctx, sx + 8, sy + 3.6, sx + 8, sy + 12)
      fillBlock(ctx, sx + 2.4, sy + 4.6, 1.4, 1.4, '#d0a060')
      fillBlock(ctx, sx + 11.6, sy + 4.6, 1.4, 1.4, '#d0a060')
      fillBlock(ctx, sx + 2.4, sy + 10.6, 1.4, 1.4, '#a07040')
      fillBlock(ctx, sx + 11.6, sy + 10.6, 1.4, 1.4, '#a07040')
      // 锈斑与划痕
      for (let i = 0; i < 3; i++) {
        const rx = sx + 3 + tileRand(c, r, i + 41) * 10
        const ry = sy + 4 + tileRand(c, r, i + 45) * 8
        fillBlock(ctx, rx, ry, 1.8 + tileRand(c, r, i + 49) * 1.6, 1.3, i % 2 ? COLORS.rustMetalDark : '#b86030')
      }
      strokeStyle(ctx, '#6c4824', 1)
      strokeLine(ctx, sx + 3, sy + 7, sx + 6, sy + 9)
      strokeLine(ctx, sx + 10, sy + 8, sx + 13, sy + 10)
      break
    }
    case 15: { // 海藻平台（实体，浮空可站；浅色轮廓提升与绿色青蛙兵的对比度）
      fillBlock(ctx, sx, sy, 16, 16, COLORS.waterDeep)
      fillBlock(ctx, sx, sy + 11, 16, 5, '#081a44')
      fillBlock(ctx, sx, sy, 16, 3.6, COLORS.seaweed)
      fillBlock(ctx, sx, sy, 16, 1.3, '#48a85c')
      strokeStyle(ctx, COLORS.waterSurface, 1.3)
      strokeLine(ctx, sx + 0.75, sy + 0.75, sx + 15.25, sy + 0.75)
      strokeLine(ctx, sx + 0.75, sy + 3.5, sx + 15.25, sy + 3.5)
      strokeStyle(ctx, COLORS.bubble, 1)
      strokeLine(ctx, sx + 0.75, sy + 15.25, sx + 15.25, sy + 15.25)
      // 垂挂海藻叶片
      strokeStyle(ctx, COLORS.seaweed, 1.5)
      for (let i = 0; i < 3; i++) {
        const x = sx + 3.5 + i * 4.5
        ctx.beginPath()
        ctx.moveTo(x, sy + 5)
        ctx.quadraticCurveTo(x + 1.6, sy + 9, x, sy + 13)
        ctx.stroke()
      }
      // 海藻亮点与气泡
      fillBlock(ctx, sx + 5.6, sy + 1.4, 1.4, 1.4, '#5cc070')
      fillBlock(ctx, sx + 10.4, sy + 1.8, 1.2, 1.2, '#5cc070')
      strokeStyle(ctx, COLORS.bubble, 1)
      ctx.beginPath()
      ctx.arc(sx + 12.6, sy + 7.4, 1.4, 0, Math.PI * 2)
      ctx.stroke()
      break
    }
    case 16: { // 石柱（实体）
      const c = opts.tx || 0
      fillBlock(ctx, sx, sy, 16, 16, COLORS.stoneColumn)
      // 柱头/柱础线脚与阴影
      fillBlock(ctx, sx, sy, 16, 3, COLORS.stoneColumnDark)
      fillBlock(ctx, sx, sy, 16, 1.2, '#8a9aa2')
      fillBlock(ctx, sx, sy + 13, 16, 3, COLORS.stoneColumnDark)
      fillBlock(ctx, sx, sy + 12, 16, 1, '#8898a0')
      fillBlock(ctx, sx + 13, sy + 3, 3, 10, COLORS.stoneColumnDark)
      fillBlock(ctx, sx, sy + 3, 1.8, 10, '#8a9aa2')
      // 柱身凹槽
      strokeStyle(ctx, COLORS.stoneColumnDark, 1.2)
      strokeLine(ctx, sx + 5, sy + 3.4, sx + 5, sy + 12)
      strokeLine(ctx, sx + 10, sy + 3.4, sx + 10, sy + 12)
      strokeStyle(ctx, '#98a8b0', 0.8)
      strokeLine(ctx, sx + 6.4, sy + 4, sx + 6.4, sy + 12)
      strokeLine(ctx, sx + 11.4, sy + 4, sx + 11.4, sy + 12)
      // 裂纹与青苔
      strokeStyle(ctx, COLORS.stoneColumnDark, 1)
      strokeLine(ctx, sx + 6.6, sy + 7, sx + 8.6, sy + 9.2)
      if (c % 3 === 0) fillBlock(ctx, sx + 2, sy + 4.4, 2.2, 2.6, '#4c7c68')
      break
    }
    case 17: { // 深海沟（致命，非实体）
      const c = opts.tx || 0, r = opts.ty || 0
      fillBlock(ctx, sx, sy, 16, 16, COLORS.waterDeep)
      // 深度分层
      fillBlock(ctx, sx, sy, 16, 4, '#0e2c6c')
      fillBlock(ctx, sx, sy + 4, 16, 6, '#0a2258')
      fillBlock(ctx, sx, sy + 10, 16, 6, '#061640')
      // 深渊微光波纹
      strokeStyle(ctx, COLORS.bubble, 1.4)
      strokeWave(ctx, sx + 0.75, sx + 15.25, sy + 4.5, 1.5, 5, c)
      strokeWave(ctx, sx + 0.75, sx + 15.25, sy + 10.5, 1.3, 5, 2.5 + c)
      // 上升小气泡
      for (let i = 0; i < 2; i++) {
        const bx = sx + 3 + tileRand(c, r, i + 51) * 10
        const by = sy + 6 + tileRand(c, r, i + 55) * 8
        fillBlock(ctx, bx, by, 1.3, 1.3, 'rgba(170,215,255,0.55)')
      }
      break
    }
    default:
      break
  }
  ctx.restore()
}

// === 水域蒙版（半透明简笔水波，不影响瞄准可读性） ===
export function drawWaterOverlay(ctx, zone, camera) {
  const sx = zone.x - camera.x
  const sy = zone.y - camera.y
  if (sx + zone.w < 0 || sx > GAME_WIDTH) return
  ctx.save()
  ctx.fillStyle = COLORS.waterOverlay
  ctx.fillRect(Math.floor(sx), Math.floor(sy), zone.w, zone.h)
  strokeStyle(ctx, 'rgba(120, 180, 240, 0.5)', 1.5)
  strokeWave(ctx, sx, sx + zone.w, sy + 0.75, 2, 16, camera.x * 0.5)
  strokeStyle(ctx, 'rgba(100, 160, 220, 0.3)', 1.5)
  strokeWave(ctx, sx, sx + zone.w, sy + 7, 1.5, 16, camera.x * 0.5 + 8)
  ctx.restore()
}

// === 气泡粒子（空心圆 + 弧线高光） ===
export function drawBubble(ctx, x, y, size, alpha) {
  ctx.save()
  strokeStyle(ctx, `rgba(180, 220, 255, ${alpha})`, 1.2)
  ctx.beginPath()
  ctx.arc(x, y, size, 0, Math.PI * 2)
  ctx.stroke()
  strokeStyle(ctx, `rgba(220, 240, 255, ${Math.min(1, alpha * 0.9)})`, 1)
  ctx.beginPath()
  ctx.arc(x - size * 0.3, y - size * 0.3, size * 0.35, Math.PI * 1.05, Math.PI * 1.65)
  ctx.stroke()
  ctx.restore()
}

// === 背景绘制兼容入口: 委托给 Biomes.js 的多层视差场景系统 ===
export function drawUnderwaterBackground(ctx, cameraX, levelWidth, frame = 0) {
  drawThemeBackground(ctx, 'underwater', cameraX, levelWidth, frame)
}

export function drawDesertBackground(ctx, cameraX, levelWidth, frame = 0) {
  drawThemeBackground(ctx, 'desert', cameraX, levelWidth, frame)
}

export function drawBackground(ctx, cameraX, levelWidth, frame = 0) {
  drawThemeBackground(ctx, 'jungle', cameraX, levelWidth, frame)
}

// === 菜单简笔半身像 (56x84) ===
export function drawMenuPortrait(ctx, ox, oy) {
  const cx = ox + 28
  const headY = oy + 28
  ctx.save()
  // 暖红光晕托底，提升深色长发与深炭红菜单背景的对比度
  ctx.globalAlpha = 0.22
  ctx.fillStyle = COLORS.explosion
  ctx.beginPath()
  ctx.arc(cx, headY + 6, 22, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  // 红色和服肩部（少量纯色块）
  ctx.fillStyle = COLORS.player
  ctx.beginPath()
  ctx.moveTo(cx - 13, oy + 48)
  ctx.lineTo(cx, oy + 43)
  ctx.lineTo(cx + 13, oy + 48)
  ctx.lineTo(cx + 17, oy + 72)
  ctx.lineTo(cx - 17, oy + 72)
  ctx.closePath()
  ctx.fill()
  strokeStyle(ctx, COLORS.playerHair, 1.5)
  ctx.beginPath()
  ctx.moveTo(cx - 18, oy + 72)
  ctx.lineTo(cx - 13, oy + 48)
  ctx.lineTo(cx, oy + 43)
  ctx.lineTo(cx + 13, oy + 48)
  ctx.lineTo(cx + 18, oy + 72)
  ctx.stroke()
  // 交叉领口
  strokeLine(ctx, cx - 10, oy + 48, cx, oy + 58)
  strokeLine(ctx, cx + 10, oy + 48, cx, oy + 58)
  // 金色腰带 + 粉色饰线
  strokeStyle(ctx, COLORS.playerDetail, 1.5)
  strokeLine(ctx, cx - 15, oy + 63, cx + 15, oy + 63)
  strokeStyle(ctx, COLORS.playerAccent, 1.5)
  strokeLine(ctx, cx - 6, oy + 67, cx + 6, oy + 67)
  // 颈与圆脸
  strokeStyle(ctx, COLORS.playerHair, 1.5)
  strokeLine(ctx, cx, headY + 11, cx, oy + 43)
  ctx.fillStyle = COLORS.playerSkin
  ctx.beginPath()
  ctx.arc(cx, headY, 11, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  // 刘海与长发垂落线
  ctx.beginPath()
  ctx.arc(cx, headY - 1, 11.5, Math.PI * 1.05, Math.PI * 1.95)
  ctx.stroke()
  strokeLine(ctx, cx - 10, headY - 2, cx - 4, headY + 2)
  strokeLine(ctx, cx + 10, headY - 2, cx + 4, headY + 2)
  ctx.beginPath()
  ctx.moveTo(cx - 13, headY - 6)
  ctx.quadraticCurveTo(cx - 19, headY + 22, cx - 17, oy + 76)
  ctx.moveTo(cx + 13, headY - 6)
  ctx.quadraticCurveTo(cx + 19, headY + 22, cx + 17, oy + 76)
  ctx.stroke()
  // 金色发丝高光（现有 COLORS.playerDetail，描出长发轮廓）
  strokeStyle(ctx, COLORS.playerDetail, 1)
  ctx.beginPath()
  ctx.moveTo(cx - 11, headY - 7)
  ctx.quadraticCurveTo(cx - 16.5, headY + 20, cx - 14.5, oy + 72)
  ctx.moveTo(cx + 11, headY - 7)
  ctx.quadraticCurveTo(cx + 16.5, headY + 20, cx + 14.5, oy + 72)
  ctx.stroke()
  // 眼睛与微笑
  ctx.fillStyle = COLORS.playerHair
  ctx.beginPath()
  ctx.arc(cx - 4, headY + 1, 1.2, 0, Math.PI * 2)
  ctx.arc(cx + 4, headY + 1, 1.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(cx, headY + 4, 3, Math.PI * 0.15, Math.PI * 0.85)
  ctx.stroke()
  ctx.restore()
}

// 第一关开场直升机: 简笔/像素风 (向右飞行), 主角从机腹跳下
// (x, y) 为机身左上角逻辑坐标, frame 驱动旋翼转动
export function drawHelicopter(ctx, x, y, frame) {
  ctx.save()
  ctx.translate(x, y)
  const body = '#3a4a3c'
  const dark = '#243028'
  const accent = '#fc2848'
  const glass = '#28e8fc'
  // 主旋翼 (横向往复, 表现高速旋转)
  const blade = 24 + Math.sin(frame * 0.9) * 8
  ctx.strokeStyle = '#e8eef4'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(32 - blade, -2)
  ctx.lineTo(32 + blade, -2)
  ctx.stroke()
  ctx.strokeStyle = dark
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(32, -2); ctx.lineTo(32, 3)
  ctx.stroke()
  // 尾梁 + 尾翼
  ctx.fillStyle = body
  ctx.fillRect(0, 7, 20, 5)
  ctx.fillRect(0, 2, 4, 14)
  // 尾桨
  const tailSpin = Math.sin(frame * 1.2) * 5
  ctx.strokeStyle = '#e8eef4'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(-2, 6 - tailSpin); ctx.lineTo(-2, 6 + tailSpin)
  ctx.stroke()
  // 机身 (用 arc + scale 画椭圆, 兼容最小 Canvas 桩)
  ctx.save()
  ctx.translate(36, 10)
  ctx.scale(1, 8 / 18)
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.arc(0, 0, 18, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = dark
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.restore()
  // 机头座舱玻璃 (朝右)
  ctx.save()
  ctx.translate(46, 9)
  ctx.scale(1, 5 / 7)
  ctx.fillStyle = glass
  ctx.beginPath()
  ctx.arc(0, 0, 7, -Math.PI * 0.6, Math.PI * 0.6)
  ctx.fill()
  ctx.restore()
  // 红色识别条纹
  ctx.fillStyle = accent
  ctx.fillRect(24, 12, 18, 2)
  // 起落滑橇
  ctx.strokeStyle = dark
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(24, 17); ctx.lineTo(24, 21)
  ctx.moveTo(48, 17); ctx.lineTo(48, 21)
  ctx.moveTo(20, 21); ctx.lineTo(52, 21)
  ctx.stroke()
  ctx.restore()
}
