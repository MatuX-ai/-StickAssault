#!/usr/bin/env node
// 炮台贴地回归校验 (第二关等)
//
// 根因:
//   关卡配置里的敌人 y 是按"标准地面"(row 13 顶 = 208) 写的, 但同一列可能是
//   沙丘(瓦片 8)/高地/流沙坑 —— 硬编码 y 会让炮台陷进土里 (只露炮管) 或浮在半空。
//   炮台不走重力分支 (Enemy.moveX 对 turret 直接 return), 永远不会自然落到
//   正确高度, 必须在生成时按脚下实际地形校正。
//   截图现象: 第二关 col112 的炮台沉进沙丘 20px。
//
// 判据:
//   1. 全部关卡的炮台脚底与所在列地面顶面完全对齐 (0px 误差)
//   2. 第二关 col112 炮台 (沙丘上) 不再陷入
//   3. 炮台激活后位置稳定, 不漂移
//   4. 刻意的浮空炮位 (水下章鱼炮台) 保持原位, 不被误贴地
//
// 用法: node scripts/check-turret.mjs

import { installBrowserMock, makeCanvas } from './snapshot/harness.mjs'

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

async function main() {
  installBrowserMock()
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: (k) => { store.delete(k) },
    clear: () => { store.clear() }
  }

  const { Game } = await import('../src/game/engine/Game.js')
  const platform = (await import('../src/platform/index.js')).default
  platform.registerPlatform('web', await import('../src/platform/web.js'))
  platform.selectPlatform('web')
  const { TILE } = await import('../src/game/constants.js')
  const NOOP = new Proxy({}, { get: () => () => {} })

  // 取某列的**地面**顶面 (实体瓦片的最高处, 忽略浮空平台)
  // —— 与 Enemy.findTurretGroundTop 同一语义: 炮台坐在**地面**上,
  //    不是站在半空的浮空平台顶面。
  function groundTop(level, x, w) {
    const c0 = Math.floor(x / TILE)
    const c1 = Math.floor((x + w - 0.01) / TILE)
    let top = null
    for (let c = c0; c <= c1; c++) {
      for (let r = 0; r < level.rows; r++) {
        const t = level.getTileAt(c * TILE, r * TILE)
        if (!level.isSolid(t)) continue
        if (level.isDropThrough(t)) continue // 浮空平台不是落脚地
        const ty = r * TILE
        if (top === null || ty < top) top = ty
        break
      }
    }
    return top
  }

  console.log('=== A. 全部关卡炮台精确贴地 ===')
  {
    let totalTurrets = 0
    const bad = []
    for (let lv = 1; lv <= 10; lv++) {
      const g = new Game(makeCanvas(1024, 768))
      g.start(); g.startAtLevel(lv); g.intro = null
      for (const e of g.enemies) {
        if (e.type !== 'turret') continue
        totalTurrets++
        const top = groundTop(g.level, e.x, e.w)
        if (top == null) continue
        const sink = (e.y + e.h) - top
        if (Math.abs(sink) > 1) {
          bad.push(`L${lv} col${Math.floor(e.x / TILE)} 脚底=${e.y + e.h} 地面=${top} 差=${sink.toFixed(1)}`)
        }
        // 逐列检查: 炮台底座覆盖的每一列都必须是同一高度, 否则会出现
        // "一侧悬空 / 一侧埋进沙丘" 的半埋状态 (截图里的炮塔问题)
        const c0 = Math.floor(e.x / TILE)
        const c1 = Math.floor((e.x + e.w - 0.01) / TILE)
        for (let c = c0; c <= c1; c++) {
          const ct = groundTop(g.level, c * TILE, 1)
          if (ct == null) continue
          const d = (e.y + e.h) - ct
          if (Math.abs(d) > 1) {
            bad.push(`L${lv} col${c} 局部错位 脚底=${e.y + e.h} 该列地面=${ct} 差=${d.toFixed(1)}`)
          }
        }
      }
      g.stop()
    }
    check(`全 10 关共 ${totalTurrets} 个炮台全部贴地`, totalTurrets > 0 && bad.length === 0,
      bad.join(' | '))
  }

  console.log('\n=== B. 第二关: 沙丘上的炮台不再陷入 ===')
  {
    const g = new Game(makeCanvas(1024, 768))
    g.start(); g.startAtLevel(2); g.intro = null
    const turrets = g.enemies.filter(e => e.type === 'turret')
    check('第二关有 2 个炮台', turrets.length === 2, String(turrets.length))
    // col54 = 平地 (地面 208), col112 = 沙丘 (地面 192)
    const flat = turrets.find(e => Math.floor(e.x / TILE) === 54)
    const dune = turrets.find(e => Math.floor(e.x / TILE) === 112)
    check('平地炮台 (col54) 脚底 = 208', flat && flat.y + flat.h === 208,
      flat ? `${flat.y + flat.h}` : '无')
    check('沙丘炮台 (col112) 脚底 = 192 (不再陷进沙丘)', dune && dune.y + dune.h === 192,
      dune ? `${dune.y + dune.h}` : '无')
    check('沙丘炮台不再陷入 (差值 <= 1px)', dune && Math.abs((dune.y + dune.h) - 192) <= 1,
      dune ? `${((dune.y + dune.h) - 192).toFixed(1)}` : '无')
    g.stop()
  }

  console.log('\n=== C. 炮台激活后位置稳定 ===')
  {
    const g = new Game(makeCanvas(1024, 768))
    g.start(); g.startAtLevel(2); g.intro = null
    const dune = g.enemies.find(e => e.type === 'turret' && Math.floor(e.x / TILE) === 112)
    const before = dune.y
    const fake = { x: dune.x + 100, y: 0, w: 14, h: 22 }
    for (let i = 0; i < 300; i++) dune.update(g.level, fake, NOOP, () => {})
    check('炮台激活后不上下漂移', dune.y === before, `${before} -> ${dune.y}`)
    check('炮台激活后仍精确贴地', Math.abs((dune.y + dune.h) - 192) <= 1, `${dune.y + dune.h}`)
    g.stop()
  }

  console.log('\n=== D. 刻意的浮空炮位保持原位 ===')
  {
    // 第三关章鱼炮台配置在 y = 9*TILE (144), 刻意挂在半空, 不应被误贴地
    const g = new Game(makeCanvas(1024, 768))
    g.start(); g.startAtLevel(3); g.intro = null
    const octo = g.enemies.find(e => e.type === 'octopus')
    check('第三关存在浮空章鱼炮台', !!octo)
    check('章鱼炮台保持浮空位置 (未被误贴到地面)',
      octo && Math.abs((octo.y + octo.h) - 9 * TILE) < 1,
      octo ? `脚底=${octo.y + octo.h} (期望 ${9 * TILE})` : '无')
    g.stop()
  }

  console.log('\n=== E. Level.getGroundTop 查询正确性 ===')
  {
    const { Level } = await import('../src/game/engine/Level.js')
    const level = Level.createLevel2()
    check('平地 col54 地面顶面 = 208', level.getGroundTop(54 * TILE, 20) === 208,
      `${level.getGroundTop(54 * TILE, 20)}`)
    check('沙丘 col112 地面顶面 = 192', level.getGroundTop(112 * TILE, 20) === 192,
      `${level.getGroundTop(112 * TILE, 20)}`)
    // 流沙坑 (瓦片 12) 整列都是致命坑, 非实体 -> 下方无地面, 应返回 null
    check('流沙坑列无实体地面, 返回 null', level.getGroundTop(26 * TILE, 20) === null,
      `${level.getGroundTop(26 * TILE, 20)}`)
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-turret] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-turret] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
