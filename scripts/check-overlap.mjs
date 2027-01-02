#!/usr/bin/env node
// 第三关"和敌人重在一起、开枪打不死"回归校验
//
// 根因:
//   1) 玩家碰撞盒 14px, 枪口却伸出碰撞盒约 17px; 敌人与玩家重叠时整个碰撞盒
//      可能落在子弹出生点之后 -> 子弹越过敌人飞走, 贴身打不到。
//   2) 玩家贴石柱时枪口埋进实体瓦片, 子弹首帧即被地形吞掉, 没有命中也没有火花,
//      看起来像"开枪没反应"。
//   3) 玩家与敌人没有软分离, 两者视觉上糊成一团 (甚至背对背)。
//
// 修复:
//   - Game.separatePlayerFromEnemy(): 接触伤害结算后把敌人水平推出玩家身外
//   - Game 子弹首帧扫掠补判: 覆盖玩家前缘到枪口之间的贴身敌人 (中间有墙不穿墙)
//   - Player.findFreeMuzzle(): 枪口埋墙时沿反方向回退到身前空位, 撞墙出石屑火花
//
// 用法: node scripts/check-overlap.mjs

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

  // 构造第三关石柱(瓦片16)旁的重叠场景
  function setup(dx = 5, dir = 1, px = 22 * TILE) {
    const g = new Game(makeCanvas(1024, 768))
    g.start(); g.startGame(); g.loadLevel(3); g.intro = null
    const p = g.player
    p.x = px; p.y = 12 * TILE
    p.vx = 0; p.vy = 0; p.onGround = true
    p.spawnInvuln = 999; p.dir = dir; p.weapon = 'N'
    const e = g.enemies.find(x => x.type === 'frogman')
    e.x = p.x + dx; e.y = 208 - e.h
    e.spawnX = e.x; e.activated = false; e.fireTimer = 9999
    g.camera.x = Math.max(0, p.x - 100)
    return { g, p, e }
  }

  function run(g, frames = 10) {
    for (let i = 0; i < frames; i++) g.update()
  }

  console.log('=== A. 玩家与敌人软分离 ===')
  {
    const { g, p, e } = setup(5, 1)
    const beforeX = p.x
    run(g, 3)
    const gap = e.x - (p.x + p.w)
    check('敌人被推出玩家碰撞盒 (不再重叠)', gap >= -0.01, `gap=${gap.toFixed(2)}`)
    check('玩家位置不被推动 (跳跃/地形手感不变)', p.x === beforeX, `p.x=${p.x}`)
    check('巡逻中心随敌人同步平移 (不会被 AI 拉回抖动)',
      Math.abs(e.spawnX - e.x) <= e.patrolRange + 1,
      `spawnX=${e.spawnX.toFixed(1)} x=${e.x.toFixed(1)} range=${e.patrolRange}`)
  }
  {
    // 敌人右侧紧贴石柱(col 36 = x576), 不可推入墙
    const { g, p, e } = setup(5, 1, 34 * TILE)
    g.level.tiles[10][36] = 16; g.level.tiles[11][36] = 16; g.level.tiles[12][36] = 16
    run(g, 3)
    check('敌人背后是石柱时不穿墙推进', e.x + e.w <= 36 * TILE + 0.01,
      `eRight=${(e.x + e.w).toFixed(1)} wall=${36 * TILE}`)
  }
  {
    const { g, p } = setup(5, 1)
    p.spawnInvuln = 0; p.invuln = 0; p.hp = 3
    run(g, 2)
    check('重叠接触仍然结算伤害 (软分离不免除接触扣血)', p.hp < 3, `hp=${p.hp}`)
  }

  console.log('\n=== B. 贴身重叠开枪补判 ===')
  for (const dx of [0, 5, 10, 14]) {
    const { g, e } = setup(dx, 1)
    g.input.state.shoot = true
    run(g, 10)
    check(`重叠 dx=${dx} 面向敌人开枪可击杀`, !e.alive && e.hp <= 0, `hp=${e.hp} alive=${e.alive}`)
  }
  {
    const { g, e } = setup(5, -1, 22 * TILE)
    g.input.state.shoot = true
    run(g, 10)
    check('背对重叠敌人开枪不误杀 (仍按朝向射击)', e.alive, `alive=${e.alive}`)
  }

  console.log('\n=== C. 枪口埋墙回退与石屑反馈 ===')
  {
    // 玩家在石柱(第 20 列 = x320..336)右侧, 朝左开枪
    const { g, p, e } = setup(5, -1, 21.5 * TILE)
    e.x = p.x + 5; e.spawnX = e.x
    g.input.state.shoot = true
    let spawned = null
    const origPush = g.bullets.push.bind(g.bullets)
    g.bullets.push = (...args) => {
      for (const b of args) {
        if (b.fromPlayer && !spawned) spawned = { x: b.x, y: b.y, w: b.w, h: b.h, wallClipped: b.wallClipped }
      }
      return origPush(...args)
    }
    run(g, 2)
    check('贴石柱射击时子弹出生点不再埋进实体瓦片',
      spawned && g.level.getSolidTiles(spawned.x, spawned.y, spawned.w, spawned.h).length === 0,
      spawned ? `x=${spawned.x.toFixed(1)} wallClipped=${spawned.wallClipped}` : '未发射')
    check('墙前开枪产生石屑火花 (不再无声消失)', g.debris.length > 0, `debris=${g.debris.length}`)
    check('朝墙开枪不会误杀背后的敌人', e.alive, `alive=${e.alive}`)

    // 截图复现: 转身向右打被分离出来的青蛙兵
    p.dir = 1; p.spawnInvuln = 999; p.fireTimer = 0
    run(g, 12)
    check('转身朝敌人开枪可击杀 (截图场景闭环)', !e.alive, `hp=${e.hp} alive=${e.alive}`)
  }
  {
    const { g, p } = setup(5, 1)
    p.weapon = 'L'
    g.input.state.shoot = true
    // 右侧远处放石柱, 让玩家贴住后朝右打激光
    g.level.tiles[11][25] = 16; g.level.tiles[12][25] = 16
    p.x = 25 * TILE - p.w - 1
    run(g, 2)
    check('贴石柱时激光仍有可见命中/石屑反馈',
      g.debris.length > 0 || g.bullets.some(b => b.type === 'laser' && !b.dead && b.length > 0),
      `debris=${g.debris.length}`)
  }
  {
    const { g } = setup(5, 1)
    g.input.state.shoot = true
    let spawned = null
    const origPush = g.bullets.push.bind(g.bullets)
    g.bullets.push = (...args) => {
      for (const b of args) if (b.fromPlayer && !spawned) spawned = b
      return origPush(...args)
    }
    run(g, 1)
    check('空旷处子弹仍从枪口发出 (不改变原枪口一致性)', spawned && !spawned.wallClipped,
      spawned ? `wallClipped=${spawned.wallClipped}` : '未发射')
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures) process.exit(1)
  console.log('[check-overlap] 全部通过')
}

main().catch(err => { console.error(err); process.exit(1) })
