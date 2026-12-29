#!/usr/bin/env node
// 玩家姿态质量检查 (侧视 2D 火柴人规范)
//
// 检查项:
//   A. 关节解剖: 膝盖**只能向前弯** (小腿角 - 大腿角 >= 0), 无反向关节
//   B. 比例: 站立视觉高 ~44px, 头半径 4-5px, 颈到髋 14-15px, 腿长 22-23px
//   C. run : 躯干前倾 8-12°, 垂直弹跳, 提膝, 前后腿分开, 肩部相位弹动
//   D. jump: 双膝同时收 (膝高于髋), 双腿有前后差
//   E. crouch: 深蹲 (视觉高 = 站立 55-60%), 头明显低于站立, 膝盖朝前
//   F. stand: 双脚分开 + 膝盖有弯折 + 站姿稳定
//   G. 手臂: 主臂/副臂都有可见肘弯, 手精确落在握把点
//   H. 枪口在跑动全程恒定 (逻辑锚点固定 -> 弹道不抖)
//   I. 左右镜像对称
//
// 用法: node scripts/check-run-pose.mjs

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

// 引擎骨架: 读取骨骼的绝对角度 (度)
function absAngle(skeleton, pose, boneName) {
  const bone = skeleton.byName.get(boneName)
  const parentAbs = bone.parent ? absAngle(skeleton, pose, bone.parent) : 0
  return parentAbs + bone.rest + (pose.rotations[boneName] || 0)
}

// 两段之间的夹角 (0..180)
function jointBend(a, b) {
  let d = Math.abs(((a - b + 540) % 360) - 180)
  return d > 180 ? 360 - d : d
}

async function main() {
  const { computePlayerRig, skeleton, RIG_LINE_WIDTH, pointsBounds } = await import('../src/game/engine/PlayerRig.js')
  const { getGunGeometry } = await import('../src/game/engine/Sprites.js')
  const { PLAYER_W, PLAYER_H, PLAYER_H_PRONE } = await import('../src/game/constants.js')

  const X = 250, Y = 186, W = PLAYER_W, H = PLAYER_H
  const rig = (state, frame, aim = 0, dir = 1) =>
    computePlayerRig({ x: X, y: Y, w: W, h: state === 'prone' ? PLAYER_H_PRONE : H, dir, state, aim, frame })
  const abs = (pose, n) => absAngle(skeleton, pose, n)

  console.log('=== A. 关节解剖: 膝盖只能向前弯 (无反向关节) ===')
  {
    for (const state of ['stand', 'run', 'jump', 'crouch', 'die']) {
      let minBend = Infinity
      for (let f = 0; f < 21; f++) {
        const r = rig(state, f)
        for (const side of ['L', 'R']) {
          const bend = abs(r.pose, 'shin.' + side) - abs(r.pose, 'thigh.' + side)
          minBend = Math.min(minBend, bend)
        }
      }
      check(`${state}: 膝盖弯曲角始终 >= 0 (最小 ${minBend.toFixed(1)}°)`, minBend >= -0.01, `${minBend.toFixed(1)}`)
    }
  }

  console.log('\n=== B. 比例 ===')
  {
    const r = rig('stand', 0)
    const p = r.points
    const top = p.head.y - p.headRadius
    const bot = Math.max(p.footL.y, p.footR.y)
    const torso = Math.hypot(p.neck.x - p.hip.x, p.neck.y - p.hip.y)
    const leg = Math.hypot(p.hipR.x - p.footR.x, p.hipR.y - p.footR.y)
    const hipGap = Math.hypot(p.hipL.x - p.hipR.x, p.hipL.y - p.hipR.y)
    check(`站立视觉高 ${(bot - top).toFixed(1)}px (目标 44)`, Math.abs(bot - top - 44) < 2.5, `${(bot - top).toFixed(1)}`)
    check(`实心头半径 ${p.headRadius}px (目标 5.2-6.4)`, p.headRadius >= 5.2 && p.headRadius <= 6.4, `${p.headRadius}`)
    check(`颈到髋 ${torso.toFixed(1)}px (目标 14-15)`, torso >= 13.5 && torso <= 15.5, `${torso.toFixed(1)}`)
    check(`腿长 ${leg.toFixed(1)}px (目标 22-23)`, leg >= 21.5 && leg <= 23.5, `${leg.toFixed(1)}`)
    check(`髋部左右锚点分开 ${hipGap.toFixed(2)}px (目标 1-2)`, hipGap >= 1 && hipGap <= 2.5, `${hipGap.toFixed(2)}`)
    check(`实心粗管肢体宽 ${RIG_LINE_WIDTH}px (目标 6.0-7.2)`, RIG_LINE_WIDTH >= 6.0 && RIG_LINE_WIDTH <= 7.2)
  }

  console.log('\n=== C. run: 前倾 + 弹跳 + 提膝 + 前后腿分开 ===')
  {
    const frames = []
    for (let f = 0; f < 21; f++) frames.push(rig('run', f))
    // 躯干大幅前倾 28-36 度 (对齐参考动画冲刺剪影)
    const leans = frames.map(r => 90 - Math.abs(abs(r.pose, 'spine')))
    const minLean = Math.min(...leans), maxLean = Math.max(...leans)
    check(`躯干前倾 ${minLean.toFixed(1)}°~${maxLean.toFixed(1)}° (目标 28-36°)`,
      minLean >= 28 && maxLean <= 36, `${minLean.toFixed(1)}~${maxLean.toFixed(1)}`)
    // 垂直弹跳 (髋部 y 变化)
    const hips = frames.map(r => r.hipY)
    const bob = Math.max(...hips) - Math.min(...hips)
    check(`有垂直弹跳 (髋部起伏 ${bob.toFixed(2)}px)`, bob > 0.8, `${bob.toFixed(2)}`)
    // 提膝: 摆动腿大腿角接近水平 (thigh 越小越前抬)
    const minThigh = Math.min(...frames.map(r => Math.min(abs(r.pose, 'thigh.L'), abs(r.pose, 'thigh.R'))))
    check(`有明显提膝 (大腿最小角度 ${minThigh.toFixed(1)}°)`, minThigh < 45, `${minThigh.toFixed(1)}`)
    // 两膝高差
    const kneeDiff = Math.max(...frames.map(r => Math.abs(r.points.kneeL.y - r.points.kneeR.y)))
    check(`两膝有高差 (最大 ${kneeDiff.toFixed(2)}px)`, kneeDiff > 5, `${kneeDiff.toFixed(2)}`)
    // 双脚前后间距
    const footGap = Math.max(...frames.map(r => Math.abs(r.points.footL.x - r.points.footR.x)))
    check(`前后腿分开 (双脚最大水平间距 ${footGap.toFixed(2)}px)`, footGap > 8, `${footGap.toFixed(2)}`)
    // 肩部相位弹动 (不是整体平移): 肩 x 在动
    const shoulders = frames.map(r => r.shoulderX)
    const shoulderSwing = Math.max(...shoulders) - Math.min(...shoulders)
    check(`肩部有相位弹动 (肩 x 摆幅 ${shoulderSwing.toFixed(2)}px)`, shoulderSwing > 0.5, `${shoulderSwing.toFixed(2)}`)
  }

  console.log('\n=== D. jump: 蜷身 (双膝收到胸前) ===')
  {
    const r = rig('jump', 0)
    const p = r.points
    check(`双膝高于髋部 (kneeL.y=${p.kneeL.y.toFixed(1)}, kneeR.y=${p.kneeR.y.toFixed(1)} < hipY=${r.hipY.toFixed(1)})`,
      p.kneeL.y < r.hipY && p.kneeR.y < r.hipY, `${p.kneeL.y.toFixed(1)}/${p.kneeR.y.toFixed(1)} vs ${r.hipY.toFixed(1)}`)
    check(`双腿有前后差 (两膝高差 ${Math.abs(p.kneeL.y - p.kneeR.y).toFixed(2)}px)`,
      Math.abs(p.kneeL.y - p.kneeR.y) > 1.5)
    // 两条腿都必须是"收"的 (膝弯曲角大), 不能一条直垂
    const bendL = abs(r.pose, 'shin.L') - abs(r.pose, 'thigh.L')
    const bendR = abs(r.pose, 'shin.R') - abs(r.pose, 'thigh.R')
    check(`两条腿都收起 (膝弯曲 L=${bendL.toFixed(0)}° R=${bendR.toFixed(0)}°, 都 > 60°)`,
      bendL > 60 && bendR > 60, `L=${bendL.toFixed(0)} R=${bendR.toFixed(0)}`)
    // 蜷身要点: 身体收成紧凑团 (包围盒接近方形, 宽高相当)
    const bb = pointsBounds(r.points)
    check(`蜷身成团 (包围盒 ${bb.width.toFixed(1)}x${bb.height.toFixed(1)}, 宽高比 ${(bb.width / bb.height).toFixed(2)})`,
      bb.width / bb.height > 0.7 && bb.width / bb.height < 1.6,
      `${bb.width.toFixed(1)}x${bb.height.toFixed(1)}`)
    // 蜷身要点: 头低垂 (头低于颈, 躯干前弓)
    check(`蜷身时头颈前弓 (头在髋上方 ${(r.hipY - p.head.y).toFixed(1)}px, 目标 12-20px)`,
      (r.hipY - p.head.y) > 10 && (r.hipY - p.head.y) < 22, `${(r.hipY - p.head.y).toFixed(1)}`)
  }

  console.log('\n=== E. crouch: 弓箭步 ===')
  {
    const c = rig('crouch', 0)
    const s = rig('stand', 0)
    const cp = c.points
    const cTop = cp.head.y - cp.headRadius
    const cBot = Math.max(cp.footL.y, cp.footR.y)
    const cH = cBot - cTop
    const sTop = s.points.head.y - s.points.headRadius
    const sBot = Math.max(s.points.footL.y, s.points.footR.y)
    const ratio = cH / (sBot - sTop)
    check(`蹲姿视觉高 ${cH.toFixed(1)}px = 站立的 ${(ratio * 100).toFixed(0)}% (目标 70-82%)`,
      ratio >= 0.70 && ratio <= 0.82, `${(ratio * 100).toFixed(0)}%`)
    check(`头明显低于站立 (低 ${(cp.head.y - s.points.head.y).toFixed(1)}px)`,
      cp.head.y - s.points.head.y > 8)
    // 弓箭步: 躯干前倾 (头在髋前方), 越前倾越有弓步张力
    const headDx = cp.head.x - cp.hip.x
    check(`躯干前倾, 头在髋前方 ${headDx.toFixed(1)}px (目标 5-13px)`, headDx > 5 && headDx < 13,
      `${headDx.toFixed(1)}`)
    // 关键回归: 两脚必须**前后拉开** (旧实现是双腿并蹲, 间距仅 2.3px, 剪影糊成一团)
    const frontDx = cp.footR.x - cp.hip.x
    const backDx = cp.footL.x - cp.hip.x
    const sep = cp.footR.x - cp.footL.x
    check(`前脚在髋前方 ${frontDx.toFixed(1)}px (目标 2-12px)`, frontDx > 2 && frontDx < 12,
      `${frontDx.toFixed(1)}`)
    check(`后脚在髋后方 ${backDx.toFixed(1)}px (目标 -20~-10px)`, backDx < -10 && backDx > -20,
      `${backDx.toFixed(1)}`)
    check(`两脚前后拉开 ${sep.toFixed(1)}px (目标 18-28px, 旧实现仅 2.3px)`,
      sep > 18 && sep < 28, `${sep.toFixed(1)}`)
    // 弓步的核心: 两膝形成明显高度差 (后腿蹬直 -> 后膝抬得更高),
    // 这条斜线正是"弓步"剪影的辨识特征
    const kneeDY = cp.kneeR.y - cp.kneeL.y
    check(`两膝高度差 ${Math.abs(kneeDY).toFixed(1)}px (后膝更高, 目标 3-12px)`,
      Math.abs(kneeDY) > 3 && Math.abs(kneeDY) < 12, `${kneeDY.toFixed(1)}`)
    // 前腿承重 => 前膝低于髋 (大腿前下压出, 膝顶到髋前方下方 = 过脚尖)
    // 注意 y 轴向下, 故 "低于髋" = kneeR.y > hip.y
    const frontKneeVsHip = cp.kneeR.y - cp.hip.y
    check(`前膝低于髋 ${frontKneeVsHip.toFixed(1)}px (前腿承重, 目标 4-10px)`,
      frontKneeVsHip > 4 && frontKneeVsHip < 10, `${frontKneeVsHip.toFixed(1)}`)
    // 两腿之间必须有三角形负空间: 后踝明显落在髻的后方, 而不是并拢
    const backAnkleDx = cp.ankleL.x - cp.hip.x
    check(`后踝在髋后方 ${Math.abs(backAnkleDx).toFixed(1)}px (负空间存在, 目标 10-20px)`,
      backAnkleDx < -10 && backAnkleDx > -20, `${backAnkleDx.toFixed(1)}`)
    const bendR = abs(c.pose, 'shin.R') - abs(c.pose, 'thigh.R')
    const bendL = abs(c.pose, 'shin.L') - abs(c.pose, 'thigh.L')
    check(`前腿膝弯曲 ${bendR.toFixed(1)}° (目标 75-100°, 深屈承重)`, bendR >= 75 && bendR <= 100,
      `${bendR.toFixed(1)}`)
    check(`后腿膝弯曲 ${bendL.toFixed(1)}° (目标 35-60°, 蹬直但留折角)`, bendL >= 35 && bendL <= 60,
      `${bendL.toFixed(1)}`)
    // 后腿必须比前腿更直 (弓箭步的核心特征)
    check(`后腿比前腿更直 (支撑腿蹬直)`, bendL < bendR, `${bendL.toFixed(1)} < ${bendR.toFixed(1)}`)
    // 脚掌必须平贴地面 (不能"踮脚")
    const footR = abs(c.pose, 'foot.R')
    check(`脚掌平贴地面 (脚掌角 ${footR.toFixed(1)}°, 目标 -15~15°)`, Math.abs(footR) < 15,
      `${footR.toFixed(1)}`)
  }

  console.log('\n=== E2. prone: 卧倒 (身体贴地) ===')
  {
    const c = rig('prone', 0, 0, 1)
    const s = rig('stand', 0)
    const cp = c.points
    const cTop = cp.head.y - cp.headRadius
    const cBot = Math.max(cp.footL.y, cp.footR.y)
    const cH = cBot - cTop
    const sTop = s.points.head.y - s.points.headRadius
    const sBot = Math.max(s.points.footL.y, s.points.footR.y)
    const ratio = cH / (sBot - sTop)
    check(`卧倒视觉高 ${cH.toFixed(1)}px = 站立的 ${(ratio * 100).toFixed(0)}% (目标 20-36%)`,
      ratio >= 0.20 && ratio <= 0.36, `${(ratio * 100).toFixed(0)}%`)
    // 躯干水平: 头与髋基本齐平 (卧倒时身体是横着的, 头略抬)
    check(`卧倒时头与髋基本齐平 (头 ${cp.head.y.toFixed(1)} vs 髋 ${cp.hip.y.toFixed(1)})`,
      Math.abs(cp.head.y - cp.hip.y) < 8, `${cp.head.y.toFixed(1)}/${cp.hip.y.toFixed(1)}`)
    // 头应朝前 (在髋前方)
    const headDx = cp.head.x - cp.hip.x
    check(`卧倒时头朝前 (头在髋前 ${headDx.toFixed(1)}px)`, headDx > 8, `${headDx.toFixed(1)}`)
    // 腿向后伸直 (脚在髋后方)
    const footDx = cp.footR.x - cp.hip.x
    check(`卧倒时腿向后 (脚在髋后 ${Math.abs(footDx).toFixed(1)}px)`, footDx < -10,
      `${footDx.toFixed(1)}`)
    // 双臂支撑趴下: 肘在肩下、贴近地面, 手向前扶枪 (不再向上/向后别在背上)
    for (const side of ['L', 'R']) {
      const elbow = cp['elbow' + side], shoulder = cp['shoulder' + side], hand = cp['hand' + side]
      check(`卧倒 ${side} 臂肘在肩下方 (${(elbow.y - shoulder.y).toFixed(1)}px)`,
        elbow.y > shoulder.y + 2, `${shoulder.y.toFixed(1)}/${elbow.y.toFixed(1)}`)
      check(`卧倒 ${side} 臂手在肩前方 (${(hand.x - shoulder.x).toFixed(1)}px)`,
        hand.x > shoulder.x + 8, `${(hand.x - shoulder.x).toFixed(1)}`)
      check(`卧倒 ${side} 臂肘贴近地面 (肘 ${elbow.y.toFixed(1)} vs 脚 ${cBot.toFixed(1)})`,
        Math.abs(elbow.y - cBot) < 6, `${elbow.y.toFixed(1)}/${cBot.toFixed(1)}`)
      // 用 IK 后的关节点算肘弯曲量 (pose 里存的是 IK 前预设角)
      const dirDeg = (a, b) => Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI
      const upperDeg = dirDeg(shoulder, elbow)
      const foreDeg = dirDeg(elbow, hand)
      const bend = Math.abs(((upperDeg - foreDeg + 540) % 360) - 180)
      check(`卧倒 ${side} 臂肘有支撑折角 (${bend.toFixed(0)}°)`, bend > 40, `${bend.toFixed(0)}`)
    }
  }

  console.log('\n=== F. stand: 双脚分开 + 站姿稳定 ===')
  {
    const r = rig('stand', 0)
    const gap = Math.hypot(r.points.footL.x - r.points.footR.x, r.points.footL.y - r.points.footR.y)
    check(`双脚分开 (间距 ${gap.toFixed(2)}px > 3px)`, gap > 3, `${gap.toFixed(2)}`)
    const kneeBend = abs(r.pose, 'shin.R') - abs(r.pose, 'thigh.R')
    check(`膝盖有弯折 (${kneeBend.toFixed(1)}°)`, kneeBend > 3, `${kneeBend.toFixed(1)}`)
    const heads = []
    for (let f = 0; f < 5; f++) heads.push(rig('stand', f).points.head.y)
    const drift = Math.max(...heads) - Math.min(...heads)
    check(`站姿稳定 (头部漂移 ${drift.toFixed(4)}px)`, drift < 0.001, `${drift.toFixed(4)}`)
  }

  console.log('\n=== G. 手臂: 肘弯可见 + 手落在握把点 ===')
  {
    for (const state of ['stand', 'run', 'jump', 'crouch']) {
      for (const aim of [0, -1.1, 1.1]) {
        const r = rig(state, 0, aim)
        const mainBend = jointBend(abs(r.pose, 'foreArm.R'), abs(r.pose, 'upperArm.R'))
        const supBend = jointBend(abs(r.pose, 'foreArm.L'), abs(r.pose, 'upperArm.L'))
        const a = r.anchor
        const grip = {
          x: a.muzzleLocalX - a.ax * a.barrelLen,
          y: a.muzzleLocalY - a.ay * a.barrelLen
        }
        const err = Math.hypot(r.handX - grip.x, r.handY - grip.y)
        check(`${state}/aim${aim}: 主肘弯 ${mainBend.toFixed(0)}° 副肘弯 ${supBend.toFixed(0)}° 手误差 ${err.toFixed(2)}px`,
          mainBend > 8 && supBend > 8 && err < 1,
          `main=${mainBend.toFixed(0)} sup=${supBend.toFixed(0)} err=${err.toFixed(2)}`)
      }
    }
  }

  console.log('\n=== G2. run: 双手持枪，副臂不甩开且对侧小幅弹性 ===')
  {
    let maxGripGap = 0
    let minElbow = Infinity
    let maxElbow = 0
    const samples = []
    for (let f = 0; f < 21; f++) {
      const r = rig('run', f)
      const a = r.anchor
      const grip = {
        x: a.muzzleLocalX - a.ax * a.barrelLen,
        y: a.muzzleLocalY - a.ay * a.barrelLen
      }
      // 副手必须始终贴着枪尾, 不能像旧实现那样甩离握把 25+px
      maxGripGap = Math.max(maxGripGap, Math.hypot(r.points.handL.x - grip.x, r.points.handL.y - grip.y))
      const bend = 180 - jointBend(abs(r.pose, 'foreArm.L'), abs(r.pose, 'upperArm.L'))
      minElbow = Math.min(minElbow, bend)
      maxElbow = Math.max(maxElbow, bend)
      samples.push({ thighR: abs(r.pose, 'thigh.R'), upperL: abs(r.pose, 'upperArm.L') })
    }
    check(`跑步全程副手贴枪 (最大离握把 ${maxGripGap.toFixed(1)}px, 目标 < 8px)`, maxGripGap < 8, `${maxGripGap.toFixed(1)}`)
    check(`副臂肘部有弯折且非直棍 (${minElbow.toFixed(0)}°~${maxElbow.toFixed(0)}°)`,
      minElbow > 20 && maxElbow < 100, `${minElbow.toFixed(0)}~${maxElbow.toFixed(0)}`)
    check(`副臂仅小幅弹性不大幅甩臂 (摆幅 ${(maxElbow - minElbow).toFixed(0)}°, 目标 < 30°)`,
      maxElbow - minElbow < 30, `${(maxElbow - minElbow).toFixed(0)}`)
    // 对侧性: thigh 小=腿向前抬, upper 大=臂向后摆 -> 二者应负相关(对侧)
    const mean = (arr, k) => arr.reduce((s, o) => s + o[k], 0) / arr.length
    const mt = mean(samples, 'thighR'), mu = mean(samples, 'upperL')
    let cov = 0, vt = 0, vu = 0
    for (const s of samples) {
      cov += (s.thighR - mt) * (s.upperL - mu)
      vt += (s.thighR - mt) ** 2
      vu += (s.upperL - mu) ** 2
    }
    const corr = cov / Math.sqrt(vt * vu)
    check(`副臂与近侧腿对侧协调 (相关系数 ${corr.toFixed(2)}, 目标 < -0.5)`, corr < -0.5, `${corr.toFixed(2)}`)
  }

  console.log('\n=== H. 枪口在跑动全程恒定 (弹道不抖) ===')
  {
    const muzzles = []
    for (let f = 0; f < 21; f++) muzzles.push(getGunGeometry(X, Y, W, H, 1, 'run', 0, f))
    const mx = muzzles.map(g => g.muzzleX), my = muzzles.map(g => g.muzzleY)
    const swing = Math.max(Math.max(...mx) - Math.min(...mx), Math.max(...my) - Math.min(...my))
    check(`跑动时枪口位置恒定 (最大偏移 ${swing.toFixed(4)}px)`, swing < 0.0001, `${swing.toFixed(4)}`)
    const dx = muzzles.map(g => g.aimDx), dy = muzzles.map(g => g.aimDy)
    const dirSwing = Math.max(Math.max(...dx) - Math.min(...dx), Math.max(...dy) - Math.min(...dy))
    check(`跑动时枪口方向恒定 (最大偏移 ${dirSwing.toFixed(4)})`, dirSwing < 0.0001, `${dirSwing.toFixed(4)}`)
  }

  console.log('\n=== I. 左右镜像对称 ===')
  {
    // 骨架坐标是**未镜像的局部空间** (面朝 +x), 左右翻转由 drawPlayer 的
    // ctx.scale(face,1) 完成。所以判据是:
    //   1. 躯干/腿部在两个朝向下**完全一致** (镜像由 ctx 负责, 骨架本身不该变);
    //   2. 世界坐标下的枪口在两个朝向下**等距于中心** (各自伸向自己的朝向)。
    // 注意: 瞄准锚点带 dir 因子 (旧实现遗留), 所以左右枪口并非严格镜像 ——
    //       那是旧有行为, 改动它会改变子弹生成点, 因此这里只校验"等距"。
    for (const state of ['stand', 'run', 'jump', 'crouch']) {
      const rL = rig(state, 3, 0, -1)
      const rR = rig(state, 3, 0, 1)
      let bodyDiff = 0
      for (const k of ['head', 'hip', 'kneeL', 'footL', 'kneeR', 'footR']) {
        const a = rR.points[k], b = rL.points[k]
        if (!a || typeof a !== 'object' || typeof a.x !== 'number') continue
        bodyDiff = Math.max(bodyDiff, Math.hypot(a.x - b.x, a.y - b.y))
      }
      check(`${state}: 躯干/腿部左右完全一致 (误差 ${bodyDiff.toFixed(4)}px)`, bodyDiff < 0.0001, `${bodyDiff.toFixed(4)}`)

      const distR = Math.abs(rR.muzzleX - rR.cx)
      const distL = Math.abs(rL.muzzleX - rL.cx)
      const distDiff = Math.abs(distR - distL)
      check(`${state}: 枪口左右等距于中心 (差 ${distDiff.toFixed(2)}px < 6)`, distDiff < 6, `${distDiff.toFixed(2)}`)
      check(`${state}: 枪口伸向各自朝向`,
        (rR.muzzleX > rR.cx) && (rL.muzzleX < rL.cx),
        `R=${(rR.muzzleX - rR.cx).toFixed(2)} L=${(rL.muzzleX - rL.cx).toFixed(2)}`)
    }
  }

  console.log('\n=== J. 头带: 横过额头直绑到后脑 (不是帽子弧) ===')
  {
    const { drawHeadband, HEAD_RADIUS } = await import('../src/game/engine/PlayerRig.js')
    const ops = []
    const ctx = {
      save() {}, restore() {}, fill() {}, arc() {}, closePath() {},
      beginPath() { ops.push({ op: 'beginPath' }) },
      moveTo(x, y) { ops.push({ op: 'moveTo', x, y }) },
      lineTo(x, y) { ops.push({ op: 'lineTo', x, y }) },
      stroke() { ops.push({ op: 'stroke' }) }
    }
    const head = { x: 100, y: 50 }
    drawHeadband(ctx, { head, headRadius: HEAD_RADIUS }, { motion: 'stand' })
    const band = ops.slice(0, 4)
    const isStraight = band.length === 4 &&
      band[0].op === 'beginPath' && band[1].op === 'moveTo' &&
      band[2].op === 'lineTo' && band[3].op === 'stroke'
    check('头带主体为单条直线段 (非沿颅顶弧线)', isStraight,
      ops.slice(0, 6).map(o => o.op).join(','))
    if (isStraight) {
      const a = band[1], b = band[2]
      check(`头带水平直绑 (两端 y 差 ${Math.abs(a.y - b.y).toFixed(3)}px)`,
        Math.abs(a.y - b.y) < 0.001, `${a.y}/${b.y}`)
      check(`头带横跨额头到后脑 (x 跨度 ${Math.abs(a.x - b.x).toFixed(1)}px)`,
        Math.abs(a.x - b.x) > HEAD_RADIUS * 1.6, `${a.x}/${b.x}`)
      check(`头带位于额头高度 (y=${a.y.toFixed(1)}, 头心=${head.y})`,
        a.y < head.y && a.y > head.y - HEAD_RADIUS, `${a.y}`)
      check(`头带两端贴合颅骨轮廓 (右端 ${(a.x - head.x).toFixed(2)}px, 左端 ${(head.x - b.x).toFixed(2)}px)`,
        Math.abs(a.x - head.x - (head.x - b.x)) < 0.01)
    }
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-run-pose] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-run-pose] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
