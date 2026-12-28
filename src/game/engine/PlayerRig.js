// 玩家侧视 2D 火柴人骨架 (基于 StickFigure-Animation-Engine 的 Skeleton 前向运动学)
//
// 引擎来源: src/vendor/stickfigure-engine.mjs (MIT, 零依赖单文件 ESM)
//   - Skeleton 类: 骨骼层级 + 前向运动学 resolve()
//
// 我们**自定义**了骨骼定义 (SIDE_SKELETON), 而不是用引擎默认的 stick-humanoid,
// 因为引擎默认骨架对侧视 2D 有三个致命问题:
//
//   1. thigh.L / thigh.R 的 parent 都是 'root' 且**没有 offset** —— 两条腿从
//      **同一点**伸出, 于是任何屈膝都是"圆规摆动", 根本做不出迈步;
//   2. thigh rest = 90 (竖直向下) + shin rest = 0 (沿大腿延伸) —— 小腿永远
//      与大腿同向, 想让膝盖**向前**弯就得让 shin 角度反号, 极易出现
//      "反向关节"(Z 字 / 鸟腿);
//   3. 默认骨架是 112 单位的世界尺度, 与本项目 44px 的视觉尺寸不匹配。
//
// 自定义骨架 (像素单位, 面朝 +x, y 向下):
//   - 双髋锚点分开 (thigh.L / thigh.R 带 ±1px offset)
//   - 姿态一律用**绝对角度**表达 (见 setAbsolute):
//       上 = -90°, 下 = +90°, 前 = 0°, 后 = 180°
//   - 小腿角 = 大腿角 + 正的弯曲角 -> 膝盖**只可能向前弯**, 物理上排除反向关节
//
// 比例 (站立视觉高 44px, 实心粗管剪影):
//   头半径 5.8px (头径约占身高 27%), 肢体粗管 6.6px (约占身高 15%),
//   颈到髋 15.5px, 腿长 23px, 上臂/前臂 11px
//
// 关键约束:
//   1. 枪口**锚定在碰撞盒基准上** (computeAimAnchor 与旧实现公式逐字一致)
//      -> 子弹生成点不变 -> 碰撞判定逐帧等价;
//      身体可自由前倾/弹跳/摆臂, 手臂 IK 自动补偿。
//   2. 手臂 IK 用"**前臂指向优先**"求解: 前臂尽量沿瞄准方向 (持枪水平),
//      肘部由几何决定, 于是"上臂向下前 + 前臂水平持枪"。
//   3. 远侧肢体 (后腿 / 后臂) 先画且略细略暗, 区分前后。

import { Skeleton, BASIC_POSE } from '../../vendor/stickfigure-engine.mjs'

const RAD2DEG = 180 / Math.PI
const DEG2RAD = Math.PI / 180

// ---------------------------------------------------------------- 侧视骨架定义
export const SIDE_SKELETON = {
  name: 'stick-side-view',
  version: 1,
  units: 'px',
  height: 44,
  bones: [
    // 躯干: 髋 -> 骨盆 -> 脊柱 -> 胸 -> 颈 -> 头
    // 颈到髋 = 3(骨盆) + 5(脊柱) + 3.5(胸) + 4(颈) = 15.5px
    { name: 'root', parent: null, length: 0, rest: 0, width: 0, kind: 'root' },
    { name: 'pelvis', parent: 'root', length: 3, rest: -90, width: 0 },
    { name: 'spine', parent: 'pelvis', length: 5, rest: 0, width: 0 },
    { name: 'chest', parent: 'spine', length: 3.5, rest: 0, width: 0 },
    { name: 'neck', parent: 'chest', length: 4, rest: 0, width: 0 },
    { name: 'head', parent: 'neck', length: 0, rest: 0, width: 0, radius: 5.8 },

    // 后臂 (远侧): 肩 -> 肘 -> 手
    // 上臂+前臂 = 18px, 必须 >= 锚点握把到肩的距离 (~17px),
    // 否则手臂完全伸直 -> 看不到肘部折角 (手臂变成直棍)。
    { name: 'upperArm.L', parent: 'chest', length: 11, rest: 100, offset: [2.5, -1.2], width: 0, depth: 'far' },
    { name: 'foreArm.L', parent: 'upperArm.L', length: 11, rest: 0, width: 0, depth: 'far' },
    { name: 'hand.L', parent: 'foreArm.L', length: 0, rest: 0, width: 0, depth: 'far' },

    // 后腿 (远侧): 髋 -> 膝 -> 踝 (腿长 23px)
    { name: 'thigh.L', parent: 'root', length: 11.5, rest: 90, offset: [-1, 0], width: 0, depth: 'far' },
    { name: 'shin.L', parent: 'thigh.L', length: 11.5, rest: 0, width: 0, depth: 'far' },
    { name: 'foot.L', parent: 'shin.L', length: 5, rest: -90, width: 0, depth: 'far' },

    // 前臂 (近侧): 肩 -> 肘 -> 手
    { name: 'upperArm.R', parent: 'chest', length: 11, rest: 80, offset: [2.5, 1.2], width: 0, depth: 'near' },
    { name: 'foreArm.R', parent: 'upperArm.R', length: 11, rest: 0, width: 0, depth: 'near' },
    { name: 'hand.R', parent: 'foreArm.R', length: 0, rest: 0, width: 0, depth: 'near' },

    // 前腿 (近侧): 髋 -> 膝 -> 踝
    { name: 'thigh.R', parent: 'root', length: 11.5, rest: 90, offset: [1, 0], width: 0, depth: 'near' },
    { name: 'shin.R', parent: 'thigh.R', length: 11.5, rest: 0, width: 0, depth: 'near' },
    { name: 'foot.R', parent: 'shin.R', length: 5, rest: -90, width: 0, depth: 'near' }
  ],
  drawOrder: [
    'thigh.L', 'shin.L', 'foot.L',
    'upperArm.L', 'foreArm.L', 'hand.L',
    'pelvis', 'spine', 'chest', 'neck', 'head',
    'thigh.R', 'shin.R', 'foot.R',
    'upperArm.R', 'foreArm.R', 'hand.R'
  ]
}

const skeleton = new Skeleton(SIDE_SKELETON)
const byName = skeleton.byName

// ---------------------------------------------------------------- 比例常量
export const HEAD_RADIUS = 5.8        // 实心圆头半径 (头径约占身高 27%)
export const TORSO_LENGTH = 14        // 颈到髋 14-15px
export const LEG_LENGTH = 22          // 腿长 22-23px
export const RIG_VISUAL_HEIGHT = 44   // 站立视觉总高
export const RIG_CROUCH_HEIGHT = 28   // 蹲姿视觉总高 (站立 60-65%)
export const RIG_PRONE_HEIGHT = 13   // 卧倒视觉总高 (站立 30%)
export const RIG_LINE_WIDTH = 6.6     // 实心粗管肢体 (约身高 44px 的 15%)
export const FAR_ALPHA = 1            // 纯色剪影: 远近肢体同色, 不透明叠加

// ---------------------------------------------------------------- 角度工具
// 引擎骨骼最终角 = 父角度 + rest + delta
// 我们用**绝对角度**描述姿态, 反解 delta:
//   delta = wantAbsolute - parentAbsolute - rest
function setAbsolute(pose, boneName, wantAbsDeg) {
  const bone = byName.get(boneName)
  const parentAbs = bone.parent ? absoluteAngle(pose, bone.parent) : 0
  pose.rotations[boneName] = wantAbsDeg - parentAbs - bone.rest
}

// 读取骨骼当前的绝对角度 (度)
function absoluteAngle(pose, boneName) {
  const bone = byName.get(boneName)
  const parentAbs = bone.parent ? absoluteAngle(pose, bone.parent) : 0
  return parentAbs + bone.rest + (pose.rotations[boneName] || 0)
}

// 导出给外部 (死亡动画按绝对角张开四肢)
export { setAbsolute, absoluteAngle }
export const setAbsoluteAngle = setAbsolute

// ---------------------------------------------------------------- 姿态构建
// 跑动相位: 约 21 帧一圈
const RUN_PHASE_SCALE = 0.3 / (Math.PI * 2)

function basePose() {
  return {
    root: { x: 0, y: 0, rot: 0 },
    rotations: { ...BASIC_POSE }
  }
}

// 站姿: 微屈膝、双脚分开、肩微不对称
// 角度约定: 上 = -90, 下 = +90, 前 = 0
// 脚掌: foot = thigh + shin - 180 (腿竖直时脚掌水平朝前)
function standPose() {
  const p = basePose()
  setAbsolute(p, 'spine', -88)     // 躯干直立略前倾 2°
  setAbsolute(p, 'chest', -87)
  setAbsolute(p, 'neck', -89)
  setAbsolute(p, 'head', -92)
  // 后腿: 大腿略后 (95), 小腿向前折 12° (膝盖向后弯)
  setAbsolute(p, 'thigh.L', 95)
  setAbsolute(p, 'shin.L', 107)
  setAbsolute(p, 'foot.L', 95 + 107 - 180)
  // 前腿: 大腿略前 (86), 小腿向前折 10°
  setAbsolute(p, 'thigh.R', 86)
  setAbsolute(p, 'shin.R', 96)
  setAbsolute(p, 'foot.R', 86 + 96 - 180)
  // 后臂自然下垂 (略微屈肘)
  setAbsolute(p, 'upperArm.L', 100)
  setAbsolute(p, 'foreArm.L', 78)
  // 前臂 (IK 会接管)
  setAbsolute(p, 'upperArm.R', 85)
  setAbsolute(p, 'foreArm.R', 20)
  return p
}

// 跑姿: 大幅前倾 ~32° + 大跨步冲刺 (对齐参考实心火柴人动画的奔跑剪影)
//
// 单腿相位 0..1 的四段:
//   0.00-0.25 前脚落地微屈 -> 下压支撑
//   0.25-0.50 后腿蹬直大幅后伸 (髋部被顶起)
//   0.50-0.75 摆动腿提膝前摆 (大腿向前上, 小腿向后折)
//   0.75-1.00 前伸落地
//
// 绝对角约定 (下 = +90, 前 = 0):
//   thigh < 90  = 大腿向前抬;  > 90 = 大腿向后伸
//   shin = thigh + kneeBend (kneeBend >= 0) -> 小腿永远在膝盖**后方** (向前弯膝)
function runPose(frame) {
  const p = basePose()
  const phase = (frame * RUN_PHASE_SCALE) % 1
  const LEAN = -58   // 躯干前倾 32° (从 -90 直立往前倾)

  const leanBob = Math.sin(phase * Math.PI * 2) * 3
  setAbsolute(p, 'spine', LEAN + leanBob)
  setAbsolute(p, 'chest', LEAN - 2 + leanBob)
  setAbsolute(p, 'neck', LEAN - 8 + leanBob)
  setAbsolute(p, 'head', LEAN - 14 + leanBob)   // 头部视线略抬, 仍在髋部前方

  const legAngles = (ph) => {
    if (ph < 0.25) {
      // 前脚落地微屈 -> 下压
      const t = ph / 0.25
      return { thigh: 42 + 22 * t, kneeBend: 12 + 16 * t }
    }
    if (ph < 0.5) {
      // 下压 -> 蹬地后伸 (大腿大幅后伸到 140°, 小腿几乎伸直)
      const t = (ph - 0.25) / 0.25
      return { thigh: 64 + 76 * t, kneeBend: 28 - 18 * t }
    }
    if (ph < 0.75) {
      // 后摆 -> 提膝前摆 (大腿快速前抬, 小腿折起收脚)
      const t = (ph - 0.5) / 0.25
      return { thigh: 140 - 128 * t, kneeBend: 10 + 85 * t }
    }
    // 提膝 -> 前伸落地
    const t = (ph - 0.75) / 0.25
    return { thigh: 12 + 30 * t, kneeBend: 95 - 83 * t }
  }

  const front = legAngles(phase)
  const back = legAngles((phase + 0.5) % 1)

  // 前腿 (近侧)
  setAbsolute(p, 'thigh.R', front.thigh)
  setAbsolute(p, 'shin.R', front.thigh + front.kneeBend)
  setAbsolute(p, 'foot.R', front.thigh + front.kneeBend - 180)
  // 后腿 (远侧)
  setAbsolute(p, 'thigh.L', back.thigh)
  setAbsolute(p, 'shin.L', back.thigh + back.kneeBend)
  setAbsolute(p, 'foot.L', back.thigh + back.kneeBend - 180)

  // 垂直弹跳: 蹬直期髋部抬高 (root.y 负值 = 抬起)
  const drive = Math.sin(phase * Math.PI * 2) * 0.5 + 0.5   // 0..1
  p.root.y = -3.6 * (1 - drive)
  // 髋部水平位移 (大步幅带来的前进感)
  p.root.x = 2.2 * Math.cos(phase * Math.PI * 2)

  // 肩部相位弹动 (不是整体平移): 肩随步频上下 + 前后小幅摆
  const shoulderBob = Math.sin(phase * Math.PI * 4) * 1.6
  setAbsolute(p, 'chest', LEAN - 2 + leanBob + shoulderBob * 0.35)
  setAbsolute(p, 'upperArm.R', 85 + shoulderBob * 0.9)
  setAbsolute(p, 'upperArm.L', 100 - shoulderBob * 1.5)
  // 副臂在 computePlayerRig 中随步态自由摆动 (主臂仍 IK 握枪)
  setAbsolute(p, 'foreArm.L', 78 + shoulderBob * 1.4)

  return p
}

// 跳跃: **蜷身**姿势 —— 双膝收到胸前, 身体团成一团 (原版魂斗罗的蜷身空翻)
//
// 蜷身要点:
//   1. 骨盆前翻 (pelvis ≈ -95°): 躯干整体前弓, 头颈低垂, 下巴贴胸
//   2. 大腿抬起 (thigh ≈ -55°), 小腿折回 (shin ≈ 90°), 脚尖朝前上 -> 收成球
//   3. 双臂收向膝部 (抱住小腿)
// 结果: 身体包围盒约 28x26px (紧凑球), 绕身体中心转 360° 时读作"团身翻滚"。
function jumpPose() {
  const p = basePose()
  const PELVIS = -95
  setAbsolute(p, 'pelvis', PELVIS)
  setAbsolute(p, 'spine', PELVIS)
  setAbsolute(p, 'chest', PELVIS - 2)
  setAbsolute(p, 'neck', PELVIS - 10)
  setAbsolute(p, 'head', PELVIS - 18)  // 低垂
  // 双腿收起: 大腿抬起, 小腿折回, 脚尖朝前
  setAbsolute(p, 'thigh.R', -55)
  setAbsolute(p, 'shin.R', 90)
  setAbsolute(p, 'foot.R', 30)
  setAbsolute(p, 'thigh.L', -43)
  setAbsolute(p, 'shin.L', 98)
  setAbsolute(p, 'foot.L', 38)
  // 双臂收向膝部 (抱腿) —— 主臂随后由 IK 接管去握枪
  setAbsolute(p, 'upperArm.L', 150)
  setAbsolute(p, 'foreArm.L', 100)
  setAbsolute(p, 'upperArm.R', 146)
  setAbsolute(p, 'foreArm.R', 96)
  return p
}

// 蹲姿: **深蹲** —— 躯干基本直立 (微前倾), 髋部下沉, 双腿深折, 脚掌平贴地面
//
// 关键修正 (旧实现三处错误):
//   1) 旧实现把躯干角度设在 spine 上而骨盆骨(pelvis)保持竖直 -> 躯干实际仍直立,
//      但**头**被甩到身体前方 13px, 整个人糊成一团;
//      现在保持躯干直立微前倾 (pelvis -88°), 头在髋正上方, 剪影读得出"蹲着"。
//   2) 脚掌角度曾用 thigh+shin-180 (直腿推导式), 屈膝时会指向斜上方,
//      视觉上变成"踮脚"; 现在直接给脚掌 0° (= 平贴地面朝前)。
//   3) 旧实现大腿前伸后小腿竖直, 脚落在髋前方 12px -> 重心前栽;
//      现在大腿略向后、大腿小腿深折 (膝弯曲 120°), 脚落在髋前 ~11px, 重心稳在脚下。
// 目标视觉高度约 28px (站立 44px 的 64%)
function crouchPose() {
  const p = basePose()
  const PELVIS = -88   // 躯干保持直立, 仅微前倾 2°
  setAbsolute(p, 'pelvis', PELVIS)
  setAbsolute(p, 'spine', PELVIS)
  setAbsolute(p, 'chest', PELVIS - 2)
  setAbsolute(p, 'neck', PELVIS - 6)
  setAbsolute(p, 'head', PELVIS - 12)
  // 前腿: 大腿略向后 (thigh -30°), 小腿折回竖直 (shin 92°)
  //   => 膝弯曲角 = 92 - (-30) = 122° (深蹲的深度折叠)
  //   => 膝在髋前 10.6px 略低, 脚在髋前 15.6px 落地
  setAbsolute(p, 'thigh.R', -30)
  setAbsolute(p, 'shin.R', 92)
  setAbsolute(p, 'foot.R', 0)          // 脚掌平贴地面朝前
  // 后腿: 折得略浅一点, 制造前后层次
  setAbsolute(p, 'thigh.L', -24)
  setAbsolute(p, 'shin.L', 96)
  setAbsolute(p, 'foot.L', -8)
  // 手臂: 水平前伸持枪 (IK 接管), 后臂自然下垂
  setAbsolute(p, 'upperArm.L', 96)
  setAbsolute(p, 'foreArm.L', 76)
  setAbsolute(p, 'upperArm.R', 82)
  setAbsolute(p, 'foreArm.R', 10)
  return p
}

// 卧倒 (匍匐): 身体**贴地** —— 躯干几乎水平 (头朝前), 双腿屈膝后拖
//
// 与"深蹲"的区别: 躯干从直立压到水平, 髋部落到地面高度,
//                  整体视觉高度约 13px (站立 44px 的 30%)。
// 腿部要点: 膝**着地**(最低点), 小腿略上翘 -> 避免"一条直棍"式的长条剪影,
//           屈膝后能读出"匍匐"的腿部形状。
function pronePose() {
  const p = basePose()
  const PELVIS = 0      // 躯干水平 (骨盆不前翻, 脊柱几乎水平)
  setAbsolute(p, 'pelvis', PELVIS)
  setAbsolute(p, 'spine', PELVIS)
  setAbsolute(p, 'chest', PELVIS - 2)
  setAbsolute(p, 'neck', PELVIS - 14)  // 颈部前伸 -> 头朝前
  setAbsolute(p, 'head', PELVIS - 20)
  // 双腿: 大腿向后下 (膝着地), 小腿向后上翘 (脚尖离地)
  setAbsolute(p, 'thigh.R', 140)
  setAbsolute(p, 'shin.R', 200)
  setAbsolute(p, 'foot.R', 190)
  setAbsolute(p, 'thigh.L', 135)
  setAbsolute(p, 'shin.L', 195)
  setAbsolute(p, 'foot.L', 185)
  // 前臂前伸贴地持枪 (IK 接管), 后臂贴地
  setAbsolute(p, 'upperArm.L', 0)
  setAbsolute(p, 'foreArm.L', 0)
  setAbsolute(p, 'upperArm.R', -4)
  setAbsolute(p, 'foreArm.R', -4)
  return p
}

// 死亡: 蜷缩 (由 Sprites 旋转放平 + 四肢随时间张开)
function diePose() {
  const p = basePose()
  setAbsolute(p, 'spine', -84)
  setAbsolute(p, 'chest', -86)
  setAbsolute(p, 'neck', -88)
  setAbsolute(p, 'head', -92)
  setAbsolute(p, 'thigh.R', 70)
  setAbsolute(p, 'shin.R', 130)
  setAbsolute(p, 'foot.R', 40)
  setAbsolute(p, 'thigh.L', 86)
  setAbsolute(p, 'shin.L', 96)
  setAbsolute(p, 'foot.L', 6)
  setAbsolute(p, 'upperArm.R', 140)
  setAbsolute(p, 'foreArm.R', 170)
  setAbsolute(p, 'upperArm.L', 40)
  setAbsolute(p, 'foreArm.L', 20)
  return p
}

// 垂直瞄准的躯干配合
export function applyAimPosture(pose, aim) {
  if (aim === -1.1) {
    // 举枪向上: 挺身, 头后仰
    setAbsolute(pose, 'spine', absoluteAngle(pose, 'spine') + 4)
    setAbsolute(pose, 'chest', absoluteAngle(pose, 'chest') + 6)
    setAbsolute(pose, 'neck', absoluteAngle(pose, 'neck') + 8)
    setAbsolute(pose, 'head', absoluteAngle(pose, 'head') + 4)
  } else if (aim === 1.1) {
    // 枪指地面: 前倾屈膝
    setAbsolute(pose, 'spine', absoluteAngle(pose, 'spine') - 8)
    setAbsolute(pose, 'chest', absoluteAngle(pose, 'chest') - 4)
    setAbsolute(pose, 'neck', absoluteAngle(pose, 'neck') - 8)
    setAbsolute(pose, 'head', absoluteAngle(pose, 'head') - 4)
  }
  return pose
}

// 各状态的姿态工厂
export function buildPlayerPose(state, frame, aim = 0) {
  let pose
  switch (state) {
    case 'run': pose = runPose(frame); break
    case 'jump': pose = jumpPose(); break
    case 'crouch': pose = crouchPose(); break
    case 'prone': pose = pronePose(); break
    case 'die': pose = diePose(); break
    default: pose = standPose(); break
  }
  if (aim === -1.1 || aim === 1.1) applyAimPosture(pose, aim)
  return pose
}

// ---------------------------------------------------------------- 几何辅助
// 姿态空间里最低的脚点 (相对髋部原点)
export function poseFootDrop(pose) {
  const r = skeleton.resolve(pose)
  const root = pose.root || { x: 0, y: 0 }
  let drop = -Infinity
  for (const n of ['foot.L', 'foot.R', 'shin.L', 'shin.R']) {
    drop = Math.max(drop, r.bones[n].end.y)
  }
  return drop - root.y
}

// 姿态空间里头顶 (相对髋部原点, 负值)
export function headTopOffset(pose) {
  const r = skeleton.resolve(pose)
  const root = pose.root || { x: 0, y: 0 }
  const head = r.bones.head
  return head.end.y - root.y - HEAD_RADIUS
}

// 姿态空间里整体高度 (最低脚点 -> 头顶)
export function poseHeight(pose) {
  const r = skeleton.resolve(pose)
  const root = pose.root || { x: 0, y: 0 }
  let foot = -Infinity
  for (const n of ['foot.L', 'foot.R', 'shin.L', 'shin.R']) {
    foot = Math.max(foot, r.bones[n].end.y)
  }
  const head = r.bones.head
  const top = head.end.y - root.y - HEAD_RADIUS
  return foot - top
}

// 局部游戏坐标 <-> 姿态空间 (姿态空间本身就是像素)
export function localToPose(localX, localY, cx, rootY) {
  return { x: localX - cx, y: localY - rootY }
}

export function poseToLocal(p, cx, rootY) {
  return { x: cx + p.x, y: rootY + p.y }
}

// ---------------------------------------------------------------- 手臂 IK
// "前臂指向优先 + 肘部必须弯"求解:
//
//   已知肩 S、握把 G、上臂 L1、前臂 L2。
//   令前臂方向 ψ, 则肘 E = G - L2*u(ψ), 要求 |E - S| = L1:
//     |S - G + L2*u(ψ)| = L1
//   => cos(ψ - angle(S-G)) = (L1² - |S-G|² - L2²) / (2*L2*|S-G|)
//   得到两个候选 ψ, 选**更弯**的那个 (而不是完全伸直),
//   这样上臂与前臂之间始终有可见的肘部折角。
function solveArm(pose, target, side, desiredForeDeg, elbowDown = true) {
  const upper = `upperArm.${side}`
  const fore = `foreArm.${side}`
  const hand = `hand.${side}`
  const shoulder = skeleton.resolve(pose).bones[upper].start
  const L1 = byName.get(upper).length
  const L2 = byName.get(fore).length

  const dx = shoulder.x - target.x
  const dy = shoulder.y - target.y
  const d = Math.hypot(dx, dy)
  const base = Math.atan2(dy, dx) * RAD2DEG

  let solutions = []
  const denom = 2 * L2 * d
  if (denom > 1e-6) {
    const k = (L1 * L1 - d * d - L2 * L2) / denom
    if (k >= -1 && k <= 1) {
      const a = Math.acos(k) * RAD2DEG
      solutions = [base + a, base - a]
    }
  }
  if (!solutions.length) {
    // 完全够不到: 前臂指向目标, 手臂伸直
    solutions = [Math.atan2(target.y - shoulder.y, target.x - shoulder.x) * RAD2DEG]
  }

  // 选解: 优先选**肘部弯折明显**的那个解 (bend 最小),
  //       并要求肘部在肩-手连线的指定侧 (elbowDown)。
  //       前臂方向作为次要权重 —— 这样手臂永远有可见的肘部折角,
  //       而不是"伸直的直棍"。
  let best = solutions[0]
  let bestScore = Infinity
  for (const psi of solutions) {
    const elbow = {
      x: target.x - Math.cos(psi * DEG2RAD) * L2,
      y: target.y - Math.sin(psi * DEG2RAD) * L2
    }
    const upperAbs = Math.atan2(elbow.y - shoulder.y, elbow.x - shoulder.x) * RAD2DEG
    // 肘折角 (上臂 -> 前臂 的夹角, 越小越弯)
    let bend = Math.abs(((psi - upperAbs + 540) % 360) - 180)
    if (bend > 180) bend = 360 - bend
    // 肘在肩-手线上的侧向符号
    const cross = (target.x - shoulder.x) * (elbow.y - shoulder.y) -
      (target.y - shoulder.y) * (elbow.x - shoulder.x)
    const sideOk = elbowDown ? cross > 0 : cross < 0
    // 评分: 侧向不对重罚; 肘越弯越好; 前臂方向偏差权重低
    const score = bend * 3 + Math.abs(((psi - desiredForeDeg + 540) % 360) - 180) * 0.15 +
      (sideOk ? 0 : 600)
    if (score < bestScore) { bestScore = score; best = psi }
  }

  const foreAbs = best
  const elbow = {
    x: target.x - Math.cos(foreAbs * DEG2RAD) * L2,
    y: target.y - Math.sin(foreAbs * DEG2RAD) * L2
  }
  const upperAbs = Math.atan2(elbow.y - shoulder.y, elbow.x - shoulder.x) * RAD2DEG

  setAbsolute(pose, upper, upperAbs)
  setAbsolute(pose, fore, foreAbs)
  pose.rotations[hand] = 0
  return true
}

/**
 * 持枪手臂 IK: 主手握把 + 副手扶枪管。
 * 主臂肘向下弯 (上臂向下前, 前臂沿瞄准方向持枪);
 * 副臂肘反向弯 (明显屈肘, 视觉上与主臂分开)。
 */
export function solveGunArms(pose, grip, support, aimDeg, swingPhase = null) {
  solveArm(pose, grip, 'R', aimDeg, true)
  if (swingPhase !== null) {
    // 奔跑时副臂随步态前后自由摆动 (主臂仍 IK 握枪), 还原参考动画的摆臂剪影
    const swing = Math.sin(swingPhase * Math.PI * 2)
    const upper = 90 + swing * 55
    setAbsolute(pose, 'upperArm.L', upper)
    setAbsolute(pose, 'foreArm.L', upper - 45)
    pose.rotations['hand.L'] = 0
  } else {
    // 副臂同样肘向下: 实心剪影下不会在头旁顶出第二个"圆头"凸起
    solveArm(pose, support, 'L', aimDeg, true)
  }
  return { gripReachable: true, supportReachable: true }
}

// ---------------------------------------------------------------- 瞄准锚点 (逻辑枪口)
// 与旧实现公式**逐字一致** -> 子弹生成点不变 -> 碰撞判定等价
export function computeAimAnchor(x, y, w, h, dir, state, aim) {
  const cx = x + w / 2
  const footY = y + h
  const vh = h * 2
  const crouch = state === 'crouch'
  const prone = state === 'prone'
  const jump = state === 'jump'
  const run = state === 'run'
  const face = dir < 0 ? -1 : 1

  const visualH = crouch ? vh * 0.64 : prone ? vh * 0.45 : vh
  const headR = crouch ? vh * 0.09 : prone ? vh * 0.07 : vh * 0.125
  const verticalAim = aim === -1.1 || aim === 1.1

  let headY, neckY, hipY, lean
  if (crouch || prone) {
    const lowTop = footY - visualH
    headY = lowTop + headR
    neckY = headY + headR + 0.5
    hipY = footY - visualH * (prone ? 0.20 : 0.32)
    lean = vh * (prone ? 0.16 : 0.10)
  } else {
    headY = footY - visualH + headR + vh * (jump ? 0.005 : 0.02)
    neckY = headY + headR + vh * 0.005
    hipY = footY - vh * 0.40
    lean = run ? vh * 0.10 : jump ? vh * 0.08 : 0
  }
  const shoulderX = verticalAim ? cx + vh * 0.12 : cx + lean + vh * 0.02
  const shoulderY = crouch ? neckY + vh * 0.04 : prone ? neckY + vh * 0.02 : neckY + vh * 0.08

  const boxCy = y + (crouch ? 6 : prone ? 4 : 9)

  // 枪管方向严格等于 aim 的绝对角度 (局部空间, 左右由 face 镜像), 保证绘制枪口与子弹方向一致
  const aimAngle = aim === -1.1 ? -Math.PI / 2
    : aim === 1.1 ? Math.PI / 2
      : aim === -0.75 ? -Math.PI / 4
        : aim === 0.75 ? Math.PI / 4 : 0
  const ax = Math.cos(aimAngle)
  const ay = Math.sin(aimAngle)
  const armLen = vh * 0.24
  const barrelLen = vh * 0.14
  const handX = shoulderX + ax * armLen
  const handY = shoulderY + ay * armLen

  const muzzleLocalX = handX + ax * barrelLen
  const muzzleLocalY = handY + ay * barrelLen

  return {
    ax, ay, armLen, barrelLen,
    handX, handY,
    shoulderX, shoulderY,
    muzzleLocalX, muzzleLocalY,
    muzzleX: cx + (muzzleLocalX - cx) * face,
    muzzleY: muzzleLocalY,
    face,
    headY, neckY, hipY, lean, headR,
    boxCy,
    verticalAim,
    // 枪管方向 (绝对角, 供手臂 IK 让前臂沿此方向)
    aimDeg: Math.atan2(ay, ax) * RAD2DEG
  }
}

// ---------------------------------------------------------------- 核心: 一次算完整套骨架
export function computePlayerRig(o) {
  const { x, y, w, h, dir, state, aim, frame } = o
  const cx = x + w / 2
  const footY = y + h
  const face = dir < 0 ? -1 : 1

  // 1. 姿态
  const pose = buildPlayerPose(state, frame, aim)

  // 2. 蹲姿压缩: 深蹲时整个身体压低到站立的 55-60%。
  //    用**等比缩放**会连头一起缩小 (头会变小), 所以这里只缩**躯干与腿**的
  //    垂直分量: 做法是把髋部锚点抬高, 让头顶落到更低的位置。
  //    更简单的做法: 蹲姿单独用一套角度 + 把髋部下沉量按比例缩小。
  let poseUse = pose
  if (state === 'crouch' || state === 'prone') {
    const targetH = state === 'crouch' ? RIG_CROUCH_HEIGHT : RIG_PRONE_HEIGHT
    const k = targetH / poseHeight(pose)
    // 只缩 root 的位移, 骨骼角度保持 (保证膝盖方向不变)
    poseUse = {
      root: { x: pose.root.x * k, y: pose.root.y * k, rot: pose.root.rot },
      rotations: { ...pose.rotations }
    }
  }

  // 3. 髋部锚点
  //    run  : 髋部基准高度取跑动周期**最低**脚点, 弹跳由 pose.root.y 承担
  //    jump : 空中姿态 —— 按**髋部**固定在碰撞盒中部 (身体挺立, 只是腿收起)
  //    crouch: 深蹲 —— 脚掌踩地, 髋部按深蹲高度下沉
  //    其余 : 最低脚点锚定在碰撞盒底边 (脚踩地)
  let rootY
  if (state === 'run') {
    rootY = footY - RUN_MAX_DROP
  } else if (state === 'jump') {
    // 空中: 髋部保持在碰撞盒中心高度附近, 双腿收起
    rootY = footY - RIG_VISUAL_HEIGHT * 0.62
  } else if (state === 'crouch' || state === 'prone') {
    // 深蹲/卧倒: 脚掌(或身体)贴地 -> 髋部按实际脚底下沉量锚定
    rootY = footY - poseFootDrop(poseUse)
  } else {
    rootY = footY - poseFootDrop(poseUse)
  }

  // 4. 瞄准锚点 (逻辑枪口, 锚定碰撞盒 —— 与旧实现一致)
  const anchor = computeAimAnchor(x, y, w, h, dir, state, aim)

  // 5. 手臂 IK
  //    主手: 落到握把点 (枪口往回退一个枪管长度) —— 握把点在枪管延长线上,
  //          所以手到枪口的方向 = 瞄准方向, 枪管必然对齐瞄准。
  //    副手: 落在"肩 -> 握把"连线的 60% 处 —— 这样一定在臂长之内,
  //          手臂有可见的肘部折角, 且手仍贴在枪管上。
  const gripTarget = localToPose(
    anchor.muzzleLocalX - anchor.ax * anchor.barrelLen,
    anchor.muzzleLocalY - anchor.ay * anchor.barrelLen,
    cx, rootY
  )
  const pre = skeleton.resolve(poseUse)
  const shoulderL = pre.bones['upperArm.L'].start
  const reach = byName.get('upperArm.L').length + byName.get('foreArm.L').length
  const sdx = gripTarget.x - shoulderL.x
  const sdy = gripTarget.y - shoulderL.y
  const sdist = Math.hypot(sdx, sdy) || 1
  const supportDist = Math.min(sdist * 0.6, reach * 0.85)
  const supportTarget = {
    x: shoulderL.x + (sdx / sdist) * supportDist,
    y: shoulderL.y + (sdy / sdist) * supportDist
  }
  // 主臂: 前臂沿瞄准方向 (水平持枪), 肘向下
  // 副臂: 肘向上 (明显屈肘, 与主臂在视觉上分开)
  const swingPhase = state === 'run' ? (frame * RUN_PHASE_SCALE) % 1 : null
  solveGunArms(poseUse, gripTarget, supportTarget, anchor.aimDeg, swingPhase)

  // 6. 关节 (局部坐标, 未镜像)
  const points = rigPoints(poseUse, cx, rootY)

  // 6. 枪口 = 锚点 (世界坐标)
  return {
    pose, points, scale: 1, rootY, cx, footY, face, anchor,
    handX: points.handR.x,
    handY: points.handR.y,
    muzzleLocalX: anchor.muzzleLocalX,
    muzzleLocalY: anchor.muzzleLocalY,
    muzzleX: anchor.muzzleX,
    muzzleY: anchor.muzzleY,
    aimDx: anchor.ax * face,
    aimDy: anchor.ay,
    shoulderX: points.shoulderR.x,
    shoulderY: points.shoulderR.y,
    headY: points.head.y,
    headR: HEAD_RADIUS,
    hipY: points.hip.y
  }
}

// 跑动周期内的最大脚底下沉量 (取最大 -> 脚不陷入地面)
const RUN_MAX_DROP = (() => {
  let max = -Infinity
  for (let f = 0; f < 64; f++) max = Math.max(max, poseFootDrop(runPose(f)))
  return max
})()

// ---------------------------------------------------------------- 关节提取
export function rigPoints(pose, cx, rootY) {
  const r = skeleton.resolve(pose)
  const g = (n) => poseToLocal(r.bones[n].end, cx, rootY)
  const s = (n) => poseToLocal(r.bones[n].start, cx, rootY)
  return {
    head: g('head'),
    headRadius: HEAD_RADIUS,
    neck: g('neck'),
    chest: g('chest'),
    hip: poseToLocal(r.bones.pelvis.start, cx, rootY),
    shoulderR: s('upperArm.R'),
    elbowR: g('upperArm.R'),
    wristR: g('foreArm.R'),
    handR: g('hand.R'),
    shoulderL: s('upperArm.L'),
    elbowL: g('upperArm.L'),
    wristL: g('foreArm.L'),
    handL: g('hand.L'),
    hipL: s('thigh.L'),
    hipR: s('thigh.R'),
    kneeL: g('thigh.L'),
    footL: g('shin.L'),
    ankleL: g('shin.L'),
    kneeR: g('thigh.R'),
    footR: g('shin.R'),
    ankleR: g('shin.R')
  }
}

/** 对一组关节点做统一变换 */
export function transformPoints(pts, fn) {
  const out = {}
  for (const k of Object.keys(pts)) {
    const v = pts[k]
    out[k] = (v && typeof v === 'object' && typeof v.x === 'number') ? fn(v) : v
  }
  return out
}

/** 绕某点旋转一组关节点 */
export function rotatePoints(pts, ox, oy, angle) {
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)
  return transformPoints(pts, (p) => {
    const rx = p.x - ox
    const ry = p.y - oy
    return { x: ox + rx * cosA - ry * sinA, y: oy + rx * sinA + ry * cosA }
  })
}

/** 一组关节点的包围盒 */
export function pointsBounds(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const k of Object.keys(pts)) {
    const v = pts[k]
    if (!v || typeof v !== 'object' || typeof v.x !== 'number') continue
    minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x)
    minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y)
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

// ---------------------------------------------------------------- 渲染
/**
 * 绘制实心剪影火柴人 (实心圆头 + 粗圆管四肢, 无描边/五官)。
 * 参考风格: 纯色块火柴人动画 —— 远近肢体同色不透明, 交叠处自然融为连贯剪影。
 * 绘制顺序: 头 -> 躯干 -> 后腿 -> 后臂 -> 前腿 -> 前臂
 */
export function drawRigFigure(ctx, pts, o) {
  const lw = o.lineWidth || RIG_LINE_WIDTH
  const baseAlpha = o.alpha === undefined ? 1 : o.alpha
  ctx.save()
  ctx.globalAlpha = baseAlpha
  ctx.fillStyle = o.color
  ctx.strokeStyle = o.color
  ctx.lineWidth = lw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  // 头 (实心圆)
  ctx.beginPath()
  ctx.arc(pts.head.x, pts.head.y, pts.headRadius, 0, Math.PI * 2)
  ctx.fill()

  // 躯干 (颈 -> 髋)
  ctx.beginPath()
  ctx.moveTo(pts.neck.x, pts.neck.y)
  ctx.lineTo(pts.hip.x, pts.hip.y)
  ctx.stroke()

  // 后腿 (远侧): 髋 -> 膝 -> 踝
  ctx.beginPath()
  ctx.moveTo(pts.hipL.x, pts.hipL.y)
  ctx.lineTo(pts.kneeL.x, pts.kneeL.y)
  ctx.lineTo(pts.footL.x, pts.footL.y)
  ctx.stroke()

  // 后臂 (远侧): 肩 -> 肘 -> 手
  ctx.beginPath()
  ctx.moveTo(pts.shoulderL.x, pts.shoulderL.y)
  ctx.lineTo(pts.elbowL.x, pts.elbowL.y)
  ctx.lineTo(pts.handL.x, pts.handL.y)
  ctx.stroke()

  // 前腿 (近侧): 髋 -> 膝 -> 踝
  ctx.beginPath()
  ctx.moveTo(pts.hipR.x, pts.hipR.y)
  ctx.lineTo(pts.kneeR.x, pts.kneeR.y)
  ctx.lineTo(pts.footR.x, pts.footR.y)
  ctx.stroke()

  // 前臂 (近侧): 肩 -> 肘 -> 手
  ctx.beginPath()
  ctx.moveTo(pts.shoulderR.x, pts.shoulderR.y)
  ctx.lineTo(pts.elbowR.x, pts.elbowR.y)
  ctx.lineTo(pts.handR.x, pts.handR.y)
  ctx.stroke()

  ctx.restore()
}

/**
 * 火柴人头带 (纯色, 无红白条纹):
 *   1. 额头一圈细弧带 (内切于颅骨轮廓, 斜跨头顶)
 *   2. 脑后偏后打结
 *   3. 从结处向后上方拖两条细波浪飘带
 */
export function drawHeadband(ctx, pts, o) {
  const motion = o.motion || 'stand'
  const color = o.color || '#c82828'
  const frame = o.frame || 0
  const hr = pts.headRadius

  const POSE = {
    stand: { base: Math.PI * 1.02, amp: 0.26, freq: 0.16, lenScale: 1.0 },
    run: { base: Math.PI * 1.00, amp: 0.14, freq: 0.46, lenScale: 1.1 },
    jump: { base: Math.PI * 1.16, amp: 0.30, freq: 0.40, lenScale: 1.05 },
    crouch: { base: Math.PI * 0.66, amp: 0.10, freq: 0.12, lenScale: 0.9 },
    prone: { base: Math.PI * 0.86, amp: 0.06, freq: 0.10, lenScale: 0.8 }
  }
  const P = POSE[motion] || POSE.stand

  ctx.save()

  // ---- 1. 额头一圈细布带 ----
  // 从**额头** (头的 +x 侧, 略高于中心) 绕过**头顶**, 落到脑后结处 (-x 侧)。
  // 半径取 0.88*头半径 —— 紧贴颅骨内缘, 读起来是"绕头一圈的布带",
  // 而不是"头顶戴了顶帽子"。宽 1.6px。
  const bandW = 1.6
  const arcR = hr * 0.88
  ctx.strokeStyle = color
  ctx.lineWidth = bandW
  ctx.lineCap = 'butt'
  ctx.beginPath()
  const a0 = -0.02 * Math.PI    // 额头 (+x 侧, 略高于中心)
  const a1 = -0.98 * Math.PI   // 脑后结处 (-x 侧)
  const arcSteps = 14
  for (let i = 0; i <= arcSteps; i++) {
    const a = a0 + (a1 - a0) * (i / arcSteps)
    const px = pts.head.x + Math.cos(a) * arcR
    const py = pts.head.y + Math.sin(a) * arcR
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py)
  }
  ctx.stroke()

  // ---- 2. 脑后偏后的结 (很小) ----
  const knotX = pts.head.x - hr * 0.86
  const knotY = pts.head.y - hr * 0.30
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(knotX, knotY, 0.9, 0, Math.PI * 2)
  ctx.fill()

  // ---- 3. 两条细飘带 ----
  // 起点在结处, 向后上方飘; 宽 1.3 / 1.0, 长 9 / 7, 末端收细
  const streamers = [
    { angleOff: 0.00, len: 9.5, width: 1.3, phase: 0.0, ox: 0, oy: 0 },
    { angleOff: 0.30, len: 7, width: 1.0, phase: 2.2, ox: 0.4, oy: 0.9 }
  ]
  const segs = 7
  for (const st of streamers) {
    const sx = knotX + st.ox
    const sy = knotY + st.oy
    const path = []
    for (let i = 0; i <= segs; i++) {
      const t = i / segs
      const wob = Math.sin(frame * P.freq + t * 4.4 + st.phase) * P.amp * t
      const ang = P.base + st.angleOff + wob
      const d = t * st.len * P.lenScale
      path.push({ x: sx + Math.cos(ang) * d, y: sy + Math.sin(ang) * d })
    }
    ctx.fillStyle = color
    for (let i = 0; i < segs; i++) {
      const a = path[i]
      const b = path[i + 1]
      const na = Math.atan2(b.y - a.y, b.x - a.x)
      const wa = (st.width * (1 - i / segs * 0.5)) / 2
      const wb = (st.width * (1 - (i + 1) / segs * 0.5)) / 2
      const ax = -Math.sin(na) * wa, ay = Math.cos(na) * wa
      const bx = -Math.sin(na) * wb, by = Math.cos(na) * wb
      ctx.beginPath()
      ctx.moveTo(a.x + ax, a.y + ay)
      ctx.lineTo(b.x + bx, b.y + by)
      ctx.lineTo(b.x - bx, b.y - by)
      ctx.lineTo(a.x - ax, a.y - ay)
      ctx.closePath()
      ctx.fill()
    }
  }

  ctx.restore()
}

export { skeleton, RUN_MAX_DROP }
