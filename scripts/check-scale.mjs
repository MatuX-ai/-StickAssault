#!/usr/bin/env node
// 视口自适应缩放回归校验
//
// 目的: 防止缩放从 contain 退回 cover —— cover 会按较大比例缩放并**裁掉画面边缘**
//        (1024x768 横向裁掉 341px, 800x600 裁掉 267px), 玩家会以为画面就这么宽。
//
// 判据:
//   1. 横屏用 contain: scale = min(w/512, h/288)
//   2. 画面**完整可见** (不裁切任何一边)
//   3. 画面比例恒定 16:9
//   4. 竖屏用 contain: scale = min(w/288, h/512), 四角都在屏幕内
//   5. 逻辑坐标 <-> 屏幕坐标往返映射一致 (指针命中不偏)
//   6. 黑边区域被正确识别 (供 beginFrame 填黑)
//
// 用法: node scripts/check-scale.mjs

import { ViewTransform } from '../src/platform/ViewTransform.js'

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

const LW = 512, LH = 288
const LANDSCAPES = [[1920, 1080], [1366, 768], [1280, 1024], [1024, 768], [800, 600], [1280, 800], [1600, 900], [1400, 700]]
const PORTRAITS = [[375, 812], [414, 896], [500, 900], [768, 1024]]

function main() {
  console.log('=== A. 横屏: contain 缩放, 完整可见, 比例恒定 ===')
  for (const [w, h] of LANDSCAPES) {
    const t = new ViewTransform({ logicalWidth: LW, logicalHeight: LH, width: w, height: h, dpr: 1 })
    check(`${w}x${h}: 横屏判定`, t.rotated === false)
    const expect = Math.min(w / LW, h / LH)
    check(`${w}x${h}: scale = min(w/512,h/288) = ${expect.toFixed(3)}`,
      Math.abs(t.scale - expect) < 1e-9, `${t.scale.toFixed(3)}`)
    // 画面实际占用的屏幕区域
    const corners = [[0, 0], [LW, 0], [0, LH], [LW, LH]].map(([x, y]) => t.toScreen(x, y))
    const minX = Math.min(...corners.map(p => p.x)), maxX = Math.max(...corners.map(p => p.x))
    const minY = Math.min(...corners.map(p => p.y)), maxY = Math.max(...corners.map(p => p.y))
    check(`${w}x${h}: 画面完整可见 (未裁切)`, minX >= -0.5 && maxX <= w + 0.5 && minY >= -0.5 && maxY <= h + 0.5,
      `x[${minX.toFixed(1)},${maxX.toFixed(1)}] y[${minY.toFixed(1)},${maxY.toFixed(1)}] 窗口 ${w}x${h}`)
    check(`${w}x${h}: 画面比例 16:9`, Math.abs((maxX - minX) / (maxY - minY) - LW / LH) < 1e-6,
      `${((maxX - minX) / (maxY - minY)).toFixed(4)}`)
  }

  console.log('\n=== B. 竖屏: contain 缩放, 四角在屏内 ===')
  for (const [w, h] of PORTRAITS) {
    const t = new ViewTransform({ logicalWidth: LW, logicalHeight: LH, width: w, height: h, dpr: 1 })
    check(`${w}x${h}: 竖屏判定`, t.rotated === true)
    const expect = Math.min(w / LH, h / LW)
    check(`${w}x${h}: scale = min(w/288,h/512) = ${expect.toFixed(3)}`,
      Math.abs(t.scale - expect) < 1e-9, `${t.scale.toFixed(3)}`)
    const corners = [[0, 0], [LW, 0], [0, LH], [LW, LH]].map(([x, y]) => t.toScreen(x, y))
    const inside = corners.every(p => p.x >= -0.5 && p.x <= w + 0.5 && p.y >= -0.5 && p.y <= h + 0.5)
    check(`${w}x${h}: 画面四角都在屏幕内`, inside,
      JSON.stringify(corners.map(c => [Math.round(c.x), Math.round(c.y)])))
  }

  console.log('\n=== C. 往返映射一致 (指针命中不偏) ===')
  for (const [w, h] of [[1024, 768], [800, 600], [375, 812], [1920, 1080]]) {
    const t = new ViewTransform({ logicalWidth: LW, logicalHeight: LH, width: w, height: h, dpr: 1 })
    let maxErr = 0
    for (const [lx, ly] of [[0, 0], [256, 144], [512, 288], [100, 200], [400, 50]]) {
      const s = t.toScreen(lx, ly)
      const back = t.toLogical(s.x, s.y)
      maxErr = Math.max(maxErr, Math.abs(back.x - lx), Math.abs(back.y - ly))
    }
    check(`${w}x${h}: 逻辑->屏幕->逻辑 往返误差 < 0.01px`, maxErr < 0.01, `${maxErr.toFixed(4)}px`)
  }

  console.log('\n=== D. 黑边识别 ===')
  {
    const exact = new ViewTransform({ logicalWidth: LW, logicalHeight: LH, width: 1920, height: 1080, dpr: 1 })
    check('16:9 窗口无黑边', exact.getLetterbox() === null)
    const padded = new ViewTransform({ logicalWidth: LW, logicalHeight: LH, width: 1024, height: 768, dpr: 1 })
    const bar = padded.getLetterbox()
    check('1024x768 检出黑边', bar !== null)
    check('黑边区域覆盖整块画布 (供 beginFrame 填黑)',
      bar && bar.width === 1024 && bar.height === 768, bar ? `${bar.width}x${bar.height}` : 'null')
    check('黑边内给出画面实际位置', bar && Math.abs(bar.drawW - 1024) < 1 && Math.abs(bar.drawH - 576) < 1,
      bar ? `draw ${bar.drawW.toFixed(0)}x${bar.drawH.toFixed(0)}` : 'null')
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-scale] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-scale] 全部通过')
}

main()
