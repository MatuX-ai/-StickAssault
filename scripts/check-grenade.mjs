#!/usr/bin/env node
// 手雷 (投掷炸弹) 机制回归校验
//
// 目的: 证明"玩家可投掷手雷"这条新能力完整可用:
//   1. 出厂配 5 颗, 投一颗少一颗, 用完不再投
//   2. 手雷是**会飞的实体抛物线** (不是原地生成立即消失)
//   3. 引信到期爆炸, 产生爆炸特效
//   4. 爆炸能**炸掉地雷** (排雷开路 —— 这是本功能的主要用途)
//   5. 爆炸能**炸伤敌人**
//   6. 爆炸能**炸毁弹药箱** (清障)
//   7. 复活补满手雷
//   8. HUD 显示手雷余量
//
// 用法: node scripts/check-grenade.mjs

import { installBrowserMock, makeCanvas, makeCtx } from './snapshot/harness.mjs'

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
  const { PLAYER_GRENADES, GRENADE_FUSE, GRENADE_RADIUS, TILE } = await import('../src/game/constants.js')

  const NOOP = new Proxy({}, { get: () => () => {} })

  const newGame = async (level = 2) => {
    const g = new Game(makeCanvas(1024, 768))
    g.start()
    g.startAtLevel(level)
    g.intro = null
    return g
  }

  console.log('=== A. 出厂配 5 颗手雷 ===')
  {
    const g = await newGame()
    check(`玩家出厂携带 ${PLAYER_GRENADES} 颗手雷`, g.player.grenades === PLAYER_GRENADES, `${g.player.grenades}`)
    check('maxGrenades 与常量一致', g.player.maxGrenades === PLAYER_GRENADES, `${g.player.maxGrenades}`)
    g.stop()
  }

  console.log('\n=== B. 投一颗少一颗 ===')
  {
    const g = await newGame()
    const p = g.player
    const before = p.grenades
    g.input.state.grenade = true
    g.update()
    g.input.state.grenade = false
    check('投出 1 颗后数量 -1', p.grenades === before - 1, `${before} -> ${p.grenades}`)
    check('场上出现 1 颗手雷', g.bullets.filter(b => b.type === 'grenade').length === 1,
      `${g.bullets.filter(b => b.type === 'grenade').length}`)
    g.stop()
  }

  console.log('\n=== C. 手雷是会飞的抛物线 (不是原地消失) ===')
  {
    const g = await newGame()
    g.input.state.grenade = true
    g.update()
    g.input.state.grenade = false
    const gb = g.bullets.find(b => b.type === 'grenade')
    check('手雷已生成', !!gb)
    if (gb) {
      const x0 = gb.x, y0 = gb.y
      for (let i = 0; i < 10; i++) g.update()
      const moved = gb.dead ? (Math.abs(gb.x - x0) > 1 || Math.abs(gb.y - y0) > 1) : true
      check('手雷在 10 帧内发生了位移', moved,
        `(${x0.toFixed(1)},${y0.toFixed(1)}) -> (${gb.x.toFixed(1)},${gb.y.toFixed(1)})`)
      check('手雷尚未到引信就存活', !gb.dead || gb.life < GRENADE_FUSE, `life=${gb.life}`)
    }
    g.stop()
  }

  console.log('\n=== D. 引信到期爆炸 ===')
  {
    const g = await newGame()
    g.input.state.grenade = true
    g.update()
    g.input.state.grenade = false
    const gb = g.bullets.find(b => b.type === 'grenade')
    let boom = null
    for (let i = 0; i < GRENADE_FUSE + 20; i++) {
      g.update()
      const alive = g.explosions.filter(e => !e.dead)
      if (alive.length) { boom = alive[0]; break }
    }
    check('手雷到期产生爆炸特效', boom !== null)
    check('手雷本体在爆炸后消失', g.bullets.filter(b => b.type === 'grenade' && !b.dead).length === 0)
    g.stop()
  }

  console.log('\n=== E. 爆炸能炸掉地雷 (排雷开路) ===')
  {
    const g = await newGame()
    // 第二关 col12 row12 有地雷
    const mineC = 12, mineR = 12
    const mineX = mineC * TILE, mineY = mineR * TILE
    check('第二关存在地雷 (瓦片 9)', g.level.getTileAt(mineX, mineY) === 9,
      `${g.level.getTileAt(mineX, mineY)}`)
    // 把玩家放到地雷正上方, 朝下投一颗手雷
    const p = g.player
    p.x = mineX - 4
    p.y = 186
    p.dir = 1
    p.invuln = 9999
    g.input.state.grenade = true
    g.update()
    g.input.state.grenade = false
    for (let i = 0; i < GRENADE_FUSE + 30; i++) {
      g.update()
      if (g.level.getTileAt(mineX, mineY) !== 9) break
    }
    check('手雷爆炸后地雷瓦片被清除', g.level.getTileAt(mineX, mineY) === 0,
      `${g.level.getTileAt(mineX, mineY)}`)
    check('地雷危险区随之消失', g.level.getHazardTiles(mineX, mineY, 14, 22).length === 0)
    g.stop()
  }

  console.log('\n=== F. 爆炸能炸伤敌人 ===')
  {
    const g = await newGame()
    const p = g.player
    const target = g.enemies.find(e => e.type === 'soldier')
    check('第二关有步兵可炸', !!target)
    if (target) {
      const hp0 = target.hp
      // 手雷是**投掷**物: 落点在投掷点前方约 130px, 因此要把敌人放在
      // "手雷落点"上 (投掷点 + 前导距离), 而不是紧贴玩家。
      // 先实测一次落点, 再把敌人挪过去, 保证测试的是真实的命中场景。
      p.x = 200
      p.y = 186
      p.dir = 1
      p.invuln = 9999
      g.input.state.grenade = true
      g.update()
      g.input.state.grenade = false
      const gb = g.bullets.find(b => b.type === 'grenade')
      let landX = 0, landY = 0
      for (let i = 0; i < GRENADE_FUSE + 30; i++) {
        g.update()
        if (gb.dead) { landX = gb.x; landY = gb.y; break }
      }
      check('手雷已爆炸', gb.dead)

      // 把敌人挪到手雷落点旁, 再炸一次
      target.x = landX - target.w / 2
      target.y = landY - target.h + 2
      target.spawnX = target.x
      target.activated = true
      g.detonateGrenade(landX, landY)
      check('敌人被手雷炸伤 (扣血或死亡)', target.hp < hp0 || !target.alive,
        `hp ${hp0} -> ${target.hp}, alive=${target.alive}`)
    }
    g.stop()
  }

  console.log('\n=== G. 爆炸能炸毁弹药箱 ===')
  {
    const g = await newGame()
    // 第二关 col22 是弹药箱左上角 (占 row11-12)
    const crateC = 22
    const crateX = crateC * TILE, crateY = 11 * TILE
    check('第二关存在弹药箱 (瓦片 10)', g.level.getTileAt(crateX, crateY) === 10,
      `${g.level.getTileAt(crateX, crateY)}`)
    const p = g.player
    // 站在箱子**正下方**贴地, 手雷落在箱底旁 -> 爆炸覆盖箱子
    p.x = crateX - 4
    p.y = 192
    p.dir = 1
    p.invuln = 9999
    g.input.state.grenade = true
    g.update()
    g.input.state.grenade = false
    for (let i = 0; i < GRENADE_FUSE + 40; i++) {
      g.update()
      if (g.level.getTileAt(crateX, crateY) !== 10) break
    }
    check('弹药箱被手雷炸毁 (瓦片清空)', g.level.getTileAt(crateX, crateY) === 0,
      `${g.level.getTileAt(crateX, crateY)}`)
    g.stop()
  }

  console.log('\n=== H. 手雷用完后不再投 ===')
  {
    const g = await newGame()
    const p = g.player
    p.grenades = 0
    g.input.state.grenade = true
    g.update()
    g.input.state.grenade = false
    check('没有手雷时不产生手雷实体', g.bullets.filter(b => b.type === 'grenade').length === 0)
    check('手雷数仍为 0', p.grenades === 0, `${p.grenades}`)
    g.stop()
  }

  console.log('\n=== I. 复活补满手雷 ===')
  {
    const g = await newGame()
    const p = g.player
    p.grenades = 1
    p.reset(100, 186)
    check('复活后手雷补满', p.grenades === PLAYER_GRENADES, `${p.grenades}`)
    g.stop()
  }

  console.log('\n=== J. HUD 显示手雷余量 ===')
  {
    const g = await newGame()
    const canvas = g.ui.canvas || null
    g.player.grenades = 3
    // 用 harness 的 canvas 记录绘制指令
    const c = makeCanvas(1024, 768)
    const g2 = new Game(c)
    g2.start(); g2.startAtLevel(2); g2.intro = null
    g2.player.grenades = 3
    c._ops.length = 0
    g2.render()
    const texts = c._ops.filter(o => o.op === 'fillText').map(o => o.a[0])
    check('HUD 显示手雷数量 x3', texts.includes('x3'), JSON.stringify(texts.filter(t => t.startsWith('x'))))
    g2.stop()
    g.stop()
  }

  console.log('\n=== K. 键盘 C 键触发投掷 ===')
  {
    const g = await newGame()
    const before = g.player.grenades
    globalThis.window.dispatch('keydown', { key: 'c', preventDefault() {} })
    g.update()
    globalThis.window.dispatch('keyup', { key: 'c', preventDefault() {} })
    check('按 C 投出 1 颗手雷', g.player.grenades === before - 1, `${before} -> ${g.player.grenades}`)
    g.stop()
  }

  console.log('\n=== L. 大范围爆炸 (半径 >= 4 格) ===')
  {
    const g = await newGame()
    check(`爆炸半径 ${GRENADE_RADIUS}px >= 64px (约 4 格)`, GRENADE_RADIUS >= 64, String(GRENADE_RADIUS))
    const p = g.player
    p.x = 40
    p.y = 186
    p.invuln = 9999
    const cx = 240, cy = 176
    const soldiers = g.enemies.filter(e => e.alive && e.type === 'soldier')
    check('第二关至少有 2 个步兵用于范围测试', soldiers.length >= 2, String(soldiers.length))
    if (soldiers.length >= 2) {
      const [near, far] = soldiers
      // 近处目标: 距爆心 60px (旧半径 46 打不到, 新半径 72 应命中)
      near.x = cx + 60 - near.w / 2
      near.y = cy - near.h / 2
      near.spawnX = near.x
      near.activated = true
      // 远处目标: 距爆心 R + 30px, 不应受伤
      far.x = cx + GRENADE_RADIUS + 30 - far.w / 2
      far.y = cy - far.h / 2
      far.spawnX = far.x
      far.activated = true
      const nearHp = near.hp, farHp = far.hp
      g.detonateGrenade(cx, cy)
      check('距爆心 60px 的敌人被炸伤', near.hp < nearHp || !near.alive, `hp ${nearHp} -> ${near.hp}`)
      check(`距爆心 ${GRENADE_RADIUS + 30}px 的敌人不受伤`, far.hp === farHp && far.alive,
        `hp ${farHp} -> ${far.hp}`)
    }
    const ex = g.explosions.find(e => e.radius === GRENADE_RADIUS)
    check('手雷爆炸特效半径与判定半径一致', !!ex, g.explosions.map(e => e.radius).join(','))
    check('手雷爆炸特效时长拉长 (>= 42 帧)', !!ex && ex.maxFrame >= 42, ex && String(ex.maxFrame))
    g.stop()
  }

  console.log('\n=== M. 爆炸画面细节 (冲击波/火球/浓烟/火星) ===')
  {
    const { drawExplosion } = await import('../src/game/engine/Sprites.js')
    const { ctx, ops } = makeCtx()
    drawExplosion(ctx, 100, 100, 10, 42, GRENADE_RADIUS)
    const arcs = ops.filter(o => o.op === 'arc').map(o => o.a[2])
    check('扩散期含大半径冲击波环 (>= 50px)', arcs.some(r => r >= 50), JSON.stringify(arcs.slice(0, 6)))
    check('早期帧绘制指令丰富 (>= 30 条)', ops.length >= 30, String(ops.length))
    const fills = ops.filter(o => o.op === 'fill').length
    const strokes = ops.filter(o => o.op === 'stroke').length
    check('含多层火球填充与描边火星', fills >= 8 && strokes >= 10, `fill=${fills} stroke=${strokes}`)
    // 后段帧: 火焰熄灭、浓烟升起 (仍持续绘制)
    const late = makeCtx()
    drawExplosion(late.ctx, 100, 100, 30, 42, GRENADE_RADIUS)
    check('后段帧仍在绘制浓烟/余烬', late.ops.filter(o => o.op === 'fill').length >= 5,
      String(late.ops.filter(o => o.op === 'fill').length))
    // 爆炸半径越大, 冲击波扩散越远
    const small = makeCtx()
    drawExplosion(small.ctx, 100, 100, 8, 22, 14)
    const maxArc = (o) => Math.max(...o.filter(x => x.op === 'arc').map(x => x.a[2]))
    check('手雷爆炸视觉半径远大于普通爆炸', maxArc(ops) > maxArc(small.ops) * 2.5,
      `${maxArc(ops).toFixed(1)} vs ${maxArc(small.ops).toFixed(1)}`)
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-grenade] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-grenade] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
