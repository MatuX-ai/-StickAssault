#!/usr/bin/env node
// 碰撞等价验证 (视觉升级阶段)
//
// 目的: 证明"把玩家/敌人从手绘关节换成 18 骨骼引擎渲染"这一轮**只动视觉**,
//       没有动碰撞/物理/AI/射击。判据: 同一份确定性输入脚本跑 240 帧,
//       每一帧的**游戏状态摘要**必须与改造前记录的基线逐帧一致。
//
// 与 snapshot.mjs 的区别:
//   snapshot.mjs        -> 视图变换回归, 状态 + 绘制指令都要求一致
//   本脚本             -> 视觉改造回归, **只要求状态一致** (绘制指令必然变化)
//
// 用法:
//   node scripts/check-collision-equivalence.mjs --write   # 记录/覆盖基线
//   node scripts/check-collision-equivalence.mjs --check   # 与基线比对 (默认)
//   node scripts/check-collision-equivalence.mjs --frames 240

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { installBrowserMock, runDeterministicRun, hashPayload } from './snapshot/harness.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const BASELINE_FILE = path.resolve(ROOT, 'scripts/snapshot/collision-baseline.json')

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

async function main() {
  const args = process.argv.slice(2)
  const mode = args.find(a => a === '--write' || a === '--check') || '--check'
  const frameArgIndex = args.indexOf('--frames')
  const FRAMES = frameArgIndex >= 0 ? parseInt(args[frameArgIndex + 1], 10) : 240

  installBrowserMock()
  const run = await runDeterministicRun(FRAMES)

  const payload = {
    meta: { frames: FRAMES, seed: 20240601, purpose: 'visual-upgrade collision equivalence' },
    stateHash: run.stateHash,
    balance: run.balance,
    finalMatrix: run.finalMatrix,
    frames: run.frames.map(f => ({ frame: f.frame, state: f.state }))
  }
  payload.hash = hashPayload(payload)

  if (mode === '--write') {
    fs.mkdirSync(path.dirname(BASELINE_FILE), { recursive: true })
    fs.writeFileSync(BASELINE_FILE, JSON.stringify(payload, null, 2) + '\n', 'utf8')
    console.log(`[collision-equiv] 基线已写入: ${path.relative(ROOT, BASELINE_FILE)}`)
    console.log(`[collision-equiv] stateHash=${payload.stateHash} frames=${FRAMES}`)
    return
  }

  if (!fs.existsSync(BASELINE_FILE)) {
    console.error(`[collision-equiv] 基线文件不存在: ${path.relative(ROOT, BASELINE_FILE)} (先执行 --write)`)
    process.exit(1)
  }
  const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'))

  console.log('=== A. 状态摘要逐帧一致 (碰撞/物理/AI/射击等价) ===')
  {
    const bs = baseline.frames || []
    let firstDiff = -1
    for (let i = 0; i < Math.max(bs.length, run.frames.length); i++) {
      const a = bs[i], b = run.frames[i]
      if (!a || !b) { firstDiff = i; break }
      if (JSON.stringify(a.state) !== JSON.stringify(b.state)) { firstDiff = i; break }
    }
    if (firstDiff < 0) {
      check(`全部 ${FRAMES} 帧状态逐帧一致`, true)
    } else {
      const a = bs[firstDiff], b = run.frames[firstDiff]
      console.error(`  [FAIL] 帧 ${firstDiff + 1} 状态不一致`)
      console.error(`    baseline: ${JSON.stringify(a && a.state)}`)
      console.error(`    current : ${JSON.stringify(b && b.state)}`)
      failures++; checks++
    }
    check('stateHash 与基线一致', baseline.stateHash === run.stateHash,
      `baseline=${baseline.stateHash} current=${run.stateHash}`)
  }

  console.log('\n=== B. save/restore 配平 (绘制栈未被破坏) ===')
  {
    const b = run.balance
    check(`绘制栈深度归零 (depth=${b.depth})`, b.depth === 0)
    check(`无 restore 溢出 (underflow=${b.underflow})`, b.underflow === 0)
    check(`最大嵌套深度合理 (maxDepth=${b.maxDepth})`, b.maxDepth > 0 && b.maxDepth <= 6)
  }

  console.log('\n=== C. 帧末变换矩阵 (与基线一致, 绘制层未额外叠加变换) ===')
  {
    // 注意: 帧末矩阵是平台层 beginFrame() 施加的 cover 缩放 (a=d=2.667),
    // 本就**不是**单位矩阵。正确判据是"与改造前基线完全相同",
    // 即绘制层没有在平台基准之上额外叠加任何变换。
    const m = run.finalMatrix
    const b = baseline.finalMatrix || {}
    check('帧末变换矩阵与基线完全一致', JSON.stringify(m) === JSON.stringify(b),
      `baseline=${JSON.stringify(b)} current=${JSON.stringify(m)}`)
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[collision-equiv] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[collision-equiv] 全部通过 —— 视觉改造未影响碰撞/物理/AI/射击')
}

main().catch((e) => { console.error(e); process.exit(1) })
