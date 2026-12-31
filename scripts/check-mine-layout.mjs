#!/usr/bin/env node
// 第二关地雷布局回归校验
//
// 根因:
//   关卡配置里的地雷紧挨流沙坑 (原 col128 的雷 vs col130-132 的坑, 只隔 2 格),
//   跳 3 格宽的坑需要约 65px 跳距, 起跳点必须落在坑前 1-2 格 ——
//   而那正是地雷所在位置。玩家起跳瞬间踩雷爆炸, 跳不过也躲不开, 必死局。
//   另一处: 地雷压在沙丘顶上 (row12), 会把沙丘顶那一格替换成非实体瓦片,
//   该列地面从 row12 掉回 row13, 凭空多出一级台阶 (炮台贴地也因此算错高度)。
//
// 判据:
//   1. 每颗地雷与最近的流沙坑至少隔 4 格
//   2. 地雷不得落在任何坑的"起跳区"(坑前 2 格)或"落地区"(坑后 2 格)
//   3. 地雷彼此至少隔 6 格 (避免连续地雷把玩家夹在中间无处落脚)
//   4. 地雷**不落在沙丘上** (沙丘顶面高度不同, 且会破坏地形台阶)
//   5. 地雷不落在弹药箱上 (会被箱体遮住)
//   6. 地雷数量与段落分布合理 (每段至少有雷, 保持关卡节奏)
//
// 用法: node scripts/check-mine-layout.mjs

import { installBrowserMock } from './snapshot/harness.mjs'

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

async function main() {
  installBrowserMock()
  const { Level } = await import('../src/game/engine/Level.js')
  const { TILE } = await import('../src/game/constants.js')

  const level = Level.createLevel2()

  // 收集地雷列与流沙坑区间
  const mineCols = []
  const pitRanges = []
  for (let c = 0; c < level.cols; c++) {
    if (level.getTileAt(c * TILE, 12 * TILE) === 9) mineCols.push(c)
    if (level.getTileAt(c * TILE, 13 * TILE) === 12) {
      const last = pitRanges[pitRanges.length - 1]
      if (last && last[1] === c - 1) last[1] = c
      else pitRanges.push([c, c])
    }
  }
  // 沙丘区间 (row12 为瓦片 8 且 row13 也是 8)
  const duneRanges = []
  for (let c = 0; c < level.cols; c++) {
    if (level.getTileAt(c * TILE, 12 * TILE) === 8 && level.getTileAt(c * TILE, 13 * TILE) === 8) {
      const last = duneRanges[duneRanges.length - 1]
      if (last && last[1] === c - 1) last[1] = c
      else duneRanges.push([c, c])
    }
  }
  // 弹药箱区间 (row11 或 row12 为瓦片 10)
  const crateRanges = []
  for (let c = 0; c < level.cols; c++) {
    if (level.getTileAt(c * TILE, 12 * TILE) === 10 || level.getTileAt(c * TILE, 11 * TILE) === 10) {
      const last = crateRanges[crateRanges.length - 1]
      if (last && last[1] === c - 1) last[1] = c
      else crateRanges.push([c, c])
    }
  }

  const MIN_PIT_GAP = 4      // 与坑的最小间距 (格)
  const MIN_MINE_GAP = 6     // 彼此最小间距 (格)

  console.log('=== A. 布局数据 ===')
  check('第二关存在地雷', mineCols.length > 0, `${mineCols.length} 颗`)
  check('第二关存在 4 个 3 格流沙坑', pitRanges.length === 4 &&
    pitRanges.every(r => r[1] - r[0] + 1 === 3),
    pitRanges.map(r => `${r[0]}-${r[1]}`).join(', '))
  console.log(`    地雷列: ${mineCols.join(', ')}`)

  console.log('\n=== B. 地雷与流沙坑的间距 (≥ 4 格) ===')
  {
    const bad = []
    for (const c of mineCols) {
      for (const [a, b] of pitRanges) {
        const d = c < a ? a - c : (c > b ? c - b : 0)
        if (d < MIN_PIT_GAP) bad.push(`col${c} 距坑 ${a}-${b} 仅 ${d} 格`)
      }
    }
    check(`所有地雷与坑间距 ≥ ${MIN_PIT_GAP} 格`, bad.length === 0, bad.join(' | '))
  }

  console.log('\n=== C. 地雷不落在起跳区/落地区 (死局检查) ===')
  {
    const bad = []
    for (const [a, b] of pitRanges) {
      const takeoff = [a - 2, a - 1]   // 坑前 2 格: 起跳点所在
      const landing = [b + 1, b + 2]  // 坑后 2 格: 落地点所在
      for (const c of mineCols) {
        if (takeoff.includes(c)) bad.push(`col${c} 落在坑 ${a}-${b} 的起跳区`)
        if (landing.includes(c)) bad.push(`col${c} 落在坑 ${a}-${b} 的落地区`)
      }
    }
    check('没有地雷堵住起跳点或落地点', bad.length === 0, bad.join(' | '))
  }

  console.log('\n=== D. 地雷彼此间距 (≥ 5 格) ===')
  {
    const bad = []
    for (let i = 1; i < mineCols.length; i++) {
      const gap = mineCols[i] - mineCols[i - 1]
      if (gap < MIN_MINE_GAP) bad.push(`col${mineCols[i - 1]} -> col${mineCols[i]} 仅 ${gap} 格`)
    }
    check(`相邻地雷间距 ≥ ${MIN_MINE_GAP} 格`, bad.length === 0, bad.join(' | '))
  }

  console.log('\n=== E. 地雷不在沙丘上 ===')
  {
    const bad = []
    for (const c of mineCols) {
      for (const [a, b] of duneRanges) {
        if (c >= a && c <= b) bad.push(`col${c} 落在沙丘 ${a}-${b} 上`)
      }
    }
    check('地雷都落在平整沙地上', bad.length === 0, bad.join(' | '))
  }

  console.log('\n=== F. 地雷不在弹药箱上 ===')
  {
    const bad = []
    for (const c of mineCols) {
      for (const [a, b] of crateRanges) {
        if (c >= a && c <= b) bad.push(`col${c} 落在弹药箱 ${a}-${b} 上`)
      }
    }
    check('地雷不被弹药箱遮挡', bad.length === 0, bad.join(' | '))
  }

  console.log('\n=== G. 地雷不制造地形台阶 ===')
  {
    // 地雷占据 row12 (沙丘顶所在行) 时, 该列地面会从 row12 掉回 row13。
    // 逐列比较: 地雷所在列的地面顶面必须与相邻平地列一致 (无台阶)。
    const bad = []
    for (const c of mineCols) {
      const mineTop = level.getGroundTop(c * TILE, 1)
      if (mineTop == null) continue
      const row = Math.floor(mineTop / TILE)
      // 地雷应坐在**地面之上** (row12 的沙地上), 地面顶面就是 row13
      if (row !== 13) bad.push(`col${c} 地面顶面在 row${row} (应为 row13, 地雷压出了台阶)`)
    }
    check('地雷未压低所在列的地面 (无地形台阶)', bad.length === 0, bad.join(' | '))
  }

  console.log('\n=== H. 段落分布 (每段至少 1 颗, 保持节奏) ===')
  {
    const segs = []
    let segStart = 0
    for (const [a, b] of pitRanges) {
      segs.push([segStart, a - 1])
      segStart = b + 1
    }
    segs.push([segStart, level.cols - 1])
    for (const [a, b] of segs) {
      const inSeg = mineCols.filter(c => c >= a && c <= b)
      check(`段 ${a}-${b} 至少有 1 颗地雷`, inSeg.length >= 1, inSeg.join(',') || '无')
    }
    check('地雷数量保持在 5-8 颗 (关卡难度不因重排而变)', mineCols.length >= 5 && mineCols.length <= 8,
      `${mineCols.length} 颗`)
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-mine-layout] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-mine-layout] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
