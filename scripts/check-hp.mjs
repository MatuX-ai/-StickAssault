#!/usr/bin/env node
// 生命值 (HP) 与命数分离机制回归校验
//
// 目的: 防止"一条命只能挨 1 枪"的旧逻辑回退, 并保证命数/血量/复活一致。
//
// 判据:
//   1. 初始满血 3 格, 命数 3
//   2. 前 2 次受击只掉血, 不死亡、不扣命
//   3. 第 3 次受击血空 -> 扣 1 条命并死亡
//   4. 复活后血量重置为满血, 命数保持
//   5. HUD 绘制 HP 长条血条 (3 格) 与命数
//   6. 第二关地雷 (瓦片 9) 存在且为危险物 (非实体障碍), 踩到扣血
//
// 用法: node scripts/check-hp.mjs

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
  const webAdapter = await import('../src/platform/web.js')
  platform.registerPlatform('web', webAdapter)
  platform.selectPlatform('web')
  const { Level } = await import('../src/game/engine/Level.js')
  const { PLAYER_MAX_HP } = await import('../src/game/constants.js')

  const NOOP = new Proxy({}, { get: () => () => {} })
  const canvas = makeCanvas(1024, 768)
  const g = new Game(canvas)
  g.start(); g.startGame()
  for (let i = 0; i < 25; i++) g.update()
  const p = g.player

  console.log('=== A. 初始状态 ===')
  check(`初始满血 ${PLAYER_MAX_HP} 格`, p.hp === PLAYER_MAX_HP, `${p.hp}`)
  check('初始命数 3', p.lives === 3, `${p.lives}`)
  check('maxHp 与 PLAYER_MAX_HP 一致', p.maxHp === PLAYER_MAX_HP, `${p.maxHp}`)

  console.log('\n=== B. 挨满血格数才死 ===')
  // 开局有 110 帧无敌, 先清掉才能逐枪验证
  p.spawnInvuln = 0; p.invuln = 0
  // 逐枪挨打: 前 (满血-1) 枪只掉血, 第满血枪血空才扣命
  //
  // 注意: 新无敌语义下**同帧只结算 1 点伤害** (原版铁律), 因此每枪要跨帧 +
  // 换伤害源, 才能模拟"挨了一发新子弹"。
  for (let i = 1; i < PLAYER_MAX_HP; i++) {
    const before = p.hp
    p.frame += 100 // 跨帧 (同帧只结算一次)
    const d = p.takeHit(NOOP, null, 1, `shot-${i}`); p.spawnInvuln = 0; p.invuln = 0
    check(`第 ${i} 枪: 掉血不死, 不扣命`,
      d === 'hit' && p.hp === before - 1 && p.lives === 3 && p.alive,
      `hp=${p.hp} lives=${p.lives} alive=${p.alive}`)
  }
  check(`第 ${PLAYER_MAX_HP} 枪: 血空 -> 扣 1 命并死亡`, (() => {
    p.frame += 100
    const d = p.takeHit(NOOP, null, 1, 'shot-final')
    return d === 'dead' && p.hp === 0 && p.lives === 2 && !p.alive
  })(), `hp=${p.hp} lives=${p.lives} alive=${p.alive}`)
  check('受击无敌期: 同一伤害源重复命中被吞掉 (返回 null)', (() => {
    p.spawnInvuln = 0; p.invuln = 60
    const before = p.hp
    const d = p.takeHit(NOOP, null, 1, 'same-src')
    const ok = d === null && p.hp === before
    p.spawnInvuln = 0; p.invuln = 0
    return ok
  })(), '未生效时应返回 null')

  console.log('\n=== C. 复活重置血量 ===')
  {
    const p2 = g.player
    p2.lives = 3
    p2.reset(100, 186)
    check('复活后血量满', p2.hp === PLAYER_MAX_HP, `${p2.hp}`)
    check('复活后命数保留 (未因 reset 归零)', p2.lives === 3, `${p2.lives}`)
    check('复活后存活', p2.alive === true)
  }

  console.log('\n=== D. HUD 绘制血条 ===')
  {
    g.player.hp = PLAYER_MAX_HP - 1
    canvas._ops.length = 0
    g.render()
    const texts = canvas._ops.filter(o => o.op === 'fillText').map(o => o.a[0])
    check(`HUD 显示血量数值 ${PLAYER_MAX_HP - 1}/${PLAYER_MAX_HP}`,
      texts.includes(`${PLAYER_MAX_HP - 1}/${PLAYER_MAX_HP}`),
      JSON.stringify(texts.filter(t => t.includes('/'))))
    const rects = canvas._ops.filter(o => o.op === 'fillRect')
    check('HUD 绘制血条格子 (>=4 个矩形)', rects.length >= 4, `${rects.length} 个`)
  }

  console.log('\n=== E. 第二关地雷 ===')
  {
    const level = Level.createLevel2()
    let mine = null
    for (let r = 0; r < level.rows && !mine; r++) {
      for (let c = 0; c < level.cols; c++) {
        if (level.getTileAt(c * 16, r * 16) === 9) { mine = { c, r }; break }
      }
    }
    check('第二关存在地雷 (瓦片 9)', !!mine)
    check('地雷为危险物而非实体障碍', level.isSolid(9) === false)
    const hazards = level.getHazardTiles(mine.c * 16, mine.r * 16, 14, 22)
    check('地雷有刺伤判定区', hazards.length > 0, `${hazards.length} 个`)
    check('地雷判定区不与背景混淆 (有明确矩形)', hazards.length > 0 && hazards[0].w > 0 && hazards[0].h > 0)
    // 地雷必须坐在**地面**上 (判定区底边 = 地面线 208), 不能飘在格子中间
    const GROUND_Y = 13 * 16
    const hz = hazards[0]
    check(`地雷判定区底边贴地面线 ${GROUND_Y}px (不悬空)`,
      Math.abs((hz.y + hz.h) - GROUND_Y) < 1.5, `${(hz.y + hz.h).toFixed(1)} vs ${GROUND_Y}`)
  }

  console.log('\n=== F. 踩到地雷会爆炸 ===')
  {
    const { Game } = await import('../src/game/engine/Game.js')
    const platform = (await import('../src/platform/index.js')).default
    const webAdapter = await import('../src/platform/web.js')
    platform.registerPlatform('web', webAdapter)
    platform.selectPlatform('web')
    const { makeCanvas } = await import('./snapshot/harness.mjs')
    const g2 = new Game(makeCanvas(1024, 768))
    g2.start()
    g2.startAtLevel(2)
    for (let i = 0; i < 5; i++) g2.update()
    const pl = g2.player
    pl.x = 12 * 16 - 40
    pl.y = 186
    pl.spawnInvuln = 0; pl.invuln = 0
    pl.hp = PLAYER_MAX_HP
    const key = (k, d) => globalThis.window.dispatch(d ? 'keydown' : 'keyup', { key: k, preventDefault() {} })
    key('ArrowRight', true)
    let boom = null
    for (let i = 0; i < 120; i++) {
      g2.update()
      const alive = g2.explosions.filter(e => !e.dead)
      if (alive.length) { boom = alive[0]; break }
    }
    key('ArrowRight', false)
    check('走过地雷产生爆炸特效', boom !== null)
    check('地雷扣 1 格血但不扣命', pl.hp === PLAYER_MAX_HP - 1 && pl.lives === 3, `hp=${pl.hp} lives=${pl.lives}`)
    if (boom) {
      check('爆炸发生在地雷位置 (x=200 附近)', Math.abs(boom.x - 200) < 3, `x=${boom.x.toFixed(1)}`)
      check('爆炸为大特效 (maxFrame 36)', boom.maxFrame === 36, `${boom.maxFrame}`)
    }
    g2.stop()
  }

  console.log('\n=== G. 受击方向红闪 ===')
  {
    const { Game } = await import('../src/game/engine/Game.js')
    const { Bullet } = await import('../src/game/entities/Bullet.js')
    const platform = (await import('../src/platform/index.js')).default
    const webAdapter = await import('../src/platform/web.js')
    platform.registerPlatform('web', webAdapter)
    platform.selectPlatform('web')
    const g3 = new Game(makeCanvas(1024, 768))
    g3.start()
    g3.startAtLevel(1)
    g3.godMode = false
    for (const [tag, dx, wantDir] of [['右侧来伤', 10, 1], ['左侧来伤', -6, -1]]) {
      const p = g3.player
      p.x = 200; p.y = 186; p.hp = PLAYER_MAX_HP; p.spawnInvuln = 0; p.invuln = 0
      g3.damageFlash = 0; g3.damageFlashDir = 0
      g3.bullets.push(new Bullet(p.x + dx, p.y + 10, dx > 0 ? -3 : 3, 0, '#f00', 'normal', false))
      g3.update()
      check(`${tag} -> 对应侧红闪 (dir=${wantDir})`,
        p.hp === PLAYER_MAX_HP - 1 && g3.damageFlash > 0 && g3.damageFlashDir === wantDir,
        `hp=${p.hp} flash=${g3.damageFlash} dir=${g3.damageFlashDir}`)
    }
    // 完全无敌期 (开局/复活) 内受击不触发红闪
    g3.player.spawnInvuln = 30
    g3.damageFlash = 0
    g3.bullets.push(new Bullet(g3.player.x + 10, g3.player.y + 10, -3, 0, '#f00', 'normal', false))
    g3.update()
    check('完全无敌期内受击不触发红闪', g3.damageFlash === 0, `${g3.damageFlash}`)
    g3.player.spawnInvuln = 0; g3.player.invuln = 0
    g3.bullets.push(new Bullet(g3.player.x + 10, g3.player.y + 10, -3, 0, '#f00', 'normal', false))
    g3.update()
    const flashPeak = g3.damageFlash
    g3.update()
    check('红闪逐帧衰减', flashPeak > 0 && g3.damageFlash === flashPeak - 1,
      `${flashPeak} -> ${g3.damageFlash}`)
    g3.stop()
  }

  console.log('\n=== H. 地雷引爆后消失 ===')
  {
    const { Game } = await import('../src/game/engine/Game.js')
    const platform = (await import('../src/platform/index.js')).default
    platform.registerPlatform('web', await import('../src/platform/web.js'))
    platform.selectPlatform('web')
    const { TILE } = await import('../src/game/constants.js')
    const g4 = new Game(makeCanvas(1024, 768))
    g4.start()
    g4.startAtLevel(2)
    g4.intro = null
    const p4 = g4.player
    // 第二关地雷在 row 12, col 12 (世界 x = 192..208)
    const mineC = 12, mineR = 12
    const mineX = mineC * TILE
    check('第二关地雷初始存在于瓦片 9', g4.level.getTileAt(mineX, mineR * TILE) === 9,
      `${g4.level.getTileAt(mineX, mineR * TILE)}`)
    p4.x = mineX - 30; p4.y = 186
    p4.spawnInvuln = 0; p4.invuln = 0; p4.hp = PLAYER_MAX_HP
    g4.input.state.right = true
    let boom = null
    let maxDebris = 0
    for (let i = 0; i < 120; i++) {
      g4.update()
      const alive = g4.explosions.filter(e => !e.dead)
      if (alive.length) {
        if (!boom) boom = alive[0]
        maxDebris = Math.max(maxDebris, g4.debris.length)
        if (boom.frame > 8) break
      }
    }
    g4.input.state.right = false
    check('踩到地雷产生爆炸特效', boom !== null)
    if (boom) {
      check('爆炸发生在地雷位置 (x=200 附近)', Math.abs(boom.x - 200) < 3, `x=${boom.x.toFixed(1)}`)
      check('爆炸为大特效 (maxFrame 36)', boom.maxFrame === 36, `${boom.maxFrame}`)
    }
    check('引爆产生沙屑飞溅', maxDebris > 0, `${maxDebris} 片`)
    check('地雷瓦片被清除 (从地图上消失)', g4.level.getTileAt(mineX, mineR * TILE) === 0,
      `${g4.level.getTileAt(mineX, mineR * TILE)}`)
    check('地雷危险区随之消失 (不再重复触发)',
      g4.level.getHazardTiles(mineX, mineR * TILE, 14, 22).length === 0,
      `${g4.level.getHazardTiles(mineX, mineR * TILE, 14, 22).length} 个`)
    check('地雷扣 1 格血但不扣命', p4.hp === PLAYER_MAX_HP - 1 && p4.lives === 3, `hp=${p4.hp} lives=${p4.lives}`)
    // 引爆后原地停留不应再被同一颗雷扣血
    const hpAfter = p4.hp
    p4.spawnInvuln = 999
    for (let i = 0; i < 60; i++) g4.update()
    check('引爆后不再被同一颗雷重复扣血', p4.hp === hpAfter, `hp=${p4.hp} (应仍为 ${hpAfter})`)
    // 重开关卡: 地雷应复原 (Level 必须持有自己的瓦片副本)
    g4.retryLevel()
    check('重开关卡后地雷复原', g4.level.getTileAt(mineX, mineR * TILE) === 9,
      `${g4.level.getTileAt(mineX, mineR * TILE)}`)
    g4.stop()
  }

  g.stop()
  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-hp] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-hp] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
