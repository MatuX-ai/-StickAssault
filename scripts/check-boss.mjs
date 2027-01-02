#!/usr/bin/env node
// 全关卡 Boss 回归校验 (Boss 2.0)
//
// 判据:
//   1. 10 关 (含第 8 关 8a/8b 双 Boss) 均有完整数据定义 (部位/阶段/攻击/主题色)
//   2. 激活后先进入入场预警 (introTimer), 期间不发射弹幕
//   3. 战斗中会出现预警线/圈/扇形 (telegraph) 且会实际发射弹幕, 子弹坐标/速度有限
//   4. 按弱点顺序可击破全部阶段直至 Boss 死亡 (不卡死/不软锁)
//   5. 真实 Game 循环中 Boss 渲染不报错, 击败后生成连锁爆炸队列并最终清空
//
// 用法: node scripts/check-boss.mjs

import { installBrowserMock, makeCanvas } from './snapshot/harness.mjs'

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

const LEVEL_STAGES = {
  1: [1], 2: [2], 3: [3], 4: [4], 5: [5], 6: [6], 7: [7], 8: ['8a', '8b'], 9: [9], 10: [10]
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
  const { Boss } = await import('../src/game/entities/Boss.js')
  const { getBossDef, getBossStageIds } = await import('../src/game/entities/BossDefs.js')
  const platform = (await import('../src/platform/index.js')).default
  platform.registerPlatform('web', await import('../src/platform/web.js'))
  platform.selectPlatform('web')

  console.log('=== A. Boss 数据定义完整性 (10 关 / 11 个 Boss) ===')
  check('Boss 定义数量 = 11 (1-7 + 8a/8b + 9/10)', getBossStageIds().length === 11,
    getBossStageIds().join(','))
  for (const [lv, stages] of Object.entries(LEVEL_STAGES)) {
    for (const sid of stages) {
      const def = getBossDef(sid)
      const ok = def && def.name && def.shortName && typeof def.build === 'function' &&
        typeof def.phaseOf === 'function' && Array.isArray(def.phases) &&
        def.phases.length >= 2 && def.phases.every(ph => ph.attacks && ph.attacks.length >= 1) &&
        def.phases.every(ph => ph.attacks.every(a => typeof a.fire === 'function' && a.cd >= 20))
      check(`L${lv} Boss(${sid}) 定义完整 (${def && def.name})`, !!ok)
    }
  }

  console.log('\n=== B. 逐 Boss: 入场预警 / 预警+弹幕 / 按弱点可击破 ===')
  const g = new Game(makeCanvas(1024, 768))
  g.start()
  g.startGame()
  g.godMode = true
  for (const [lvStr, stages] of Object.entries(LEVEL_STAGES)) {
    const lv = Number(lvStr)
    for (const sid of stages) {
      g.loadLevel(lv, { fresh: true })
      const boss = g.bosses.find(b => String(b.stageId) === String(sid))
      if (!boss) { check(`L${lv} 找到 Boss(${sid})`, false); continue }
      // 第 8 关后半最终 Boss 由中 Boss 门控, 单独测其数据时放开前置
      if (boss.gate) boss.gate.alive = false
      const player = g.player
      player.invuln = 999
      player.x = boss.spawnX + 120
      player.y = 186
      // 激活 (触发入场预警)
      boss.update(g.level, player, g.audio, () => {}, () => {}, g.input.state)
      check(`L${lv} ${boss.shortName} 激活并进入入场预警`,
        boss.activated && boss.introTimer > 0, `activated=${boss.activated} intro=${boss.introTimer}`)
      let introBullets = 0
      const introFrames = boss.introTimer
      for (let f = 0; f < introFrames - 1; f++) {
        boss.update(g.level, player, g.audio, () => { introBullets++ }, () => {}, g.input.state)
      }
      check(`L${lv} ${boss.shortName} 入场预警期间不发射弹幕`, introBullets === 0,
        `intro 期间子弹 ${introBullets}`)

      // 战斗模拟: 先纯观察 150 帧 (确认预警/弹幕正常), 再按弱点顺序攻击直到击破
      let bullets = 0
      let telegraphSeen = false
      let badBullets = 0
      let hits = 0
      let frame = 1000
      let renderErr = null
      const fakeSpawn = (x, y, vx, vy, c, t) => {
        bullets++
        if (![x, y, vx, vy].every(Number.isFinite) || Math.abs(vx) > 12 || Math.abs(vy) > 12) {
          badBullets++
          void c; void t
        }
      }
      for (let f = 0; f < 160; f++) {
        boss.update(g.level, player, g.audio, fakeSpawn, () => {}, g.input.state)
        if (boss.telegraphs.length) telegraphSeen = true
        if (f % 80 === 0) {
          try { boss.draw(g.ctx, g.camera) } catch (e) { renderErr = e.message }
        }
      }
      for (let f = 0; f < 1200 && boss.alive; f++) {
        boss.update(g.level, player, g.audio, fakeSpawn, () => {}, g.input.state)
        if (boss.telegraphs.length) telegraphSeen = true
        if (f % 120 === 0) {
          try { boss.draw(g.ctx, g.camera) } catch (e) { renderErr = e.message }
        }
        if (!boss.alive) break
        boss.applyPhase()
        const target = boss.getRects().find(r => r.part.vulnerable && !r.part.hidden && r.part.hp > 0)
        if (target && boss.takeHit(1, g.audio, frame++, () => true)) hits++
      }
      check(`L${lv} ${boss.shortName} 出现攻击预警 (线/圈/扇形)`, telegraphSeen)
      check(`L${lv} ${boss.shortName} 实际发射弹幕且坐标合法`, bullets > 0 && badBullets === 0,
        `bullets=${bullets} bad=${badBullets}`)
      check(`L${lv} ${boss.shortName} 弹幕数量可控 (<= 600)`, bullets <= 600, String(bullets))
      check(`L${lv} ${boss.shortName} 按弱点顺序可击破 (不软锁)`, !boss.alive && hits > 0,
        `alive=${boss.alive} hits=${hits}`)
      check(`L${lv} ${boss.shortName} 战斗中渲染无异常`, renderErr === null, String(renderErr))
    }
  }

  console.log('\n=== C. 真实 Game 流程: 攻击 / HUD / 死亡连锁爆炸 ===')
  {
    const g2 = new Game(makeCanvas(1024, 768))
    g2.start()
    g2.startGame()
    g2.godMode = true
    g2.loadLevel(9, { fresh: true })
    const boss = g2.bosses[0]
    g2.enemies = [boss]
    g2.player.x = boss.spawnX + 120
    g2.player.y = 188
    g2.player.invuln = 999
    for (let i = 0; i < 3; i++) g2.update()
    check('真实流程: L9 Boss 激活并显示入场预警',
      g2.activeBoss === boss && boss.activated && boss.introTimer > 0,
      `active=${!!g2.activeBoss} intro=${boss.introTimer}`)
    let renderErr = null
    try { g2.render() } catch (e) { renderErr = e.message }
    check('真实流程: 入场预警横幅 + 分段血条渲染正常', renderErr === null, String(renderErr))
    for (let i = 0; i < 160; i++) g2.update()
    const bossBullets = g2.bullets.filter(b => !b.fromPlayer && !b.dead).length
    check('真实流程: 入场结束后 Boss 实际开火', bossBullets > 0 || g2.bullets.some(b => !b.fromPlayer),
      `enemyBullets=${bossBullets}`)
    // 强制击败并触发死亡演出
    boss.kill(g2.audio)
    g2.handleEnemyKilled(boss)
    check('Boss 击败后生成分帧连锁爆炸队列', g2.bossDeathFx.length > 0, String(g2.bossDeathFx.length))
    const fxBefore = g2.bossDeathFx.length
    let explosionsSeen = 0
    for (let i = 0; i < 90; i++) {
      g2.update()
      if (g2.explosions.length > explosionsSeen) explosionsSeen = g2.explosions.length
    }
    check('连锁爆炸逐帧触发并清空队列',
      fxBefore > 0 && g2.bossDeathFx.length === 0 && explosionsSeen > 0,
      `fxLeft=${g2.bossDeathFx.length} explosions=${explosionsSeen}`)
    g2.stop()
  }

  // 直接构造所有 Boss 用真实 Game 渲染一次 (覆盖 drawPart 全部形态)
  console.log('\n=== D. 全部 Boss 部件形态渲染覆盖 ===')
  {
    const g3 = new Game(makeCanvas(1024, 768))
    g3.start()
    g3.startGame()
    for (const [lvStr, stages] of Object.entries(LEVEL_STAGES)) {
      const lv = Number(lvStr)
      for (const sid of stages) {
        g3.loadLevel(lv, { fresh: true })
        const b = g3.bosses.find(x => String(x.stageId) === String(sid))
        if (!b) continue
        g3.player.x = b.spawnX + 100
        g3.update()
        b.takeHit(1, g3.audio, 9999, () => true)
        let err = null
        try { g3.render() } catch (e) { err = e.message }
        check(`L${lv} ${b.shortName} 全部部位形态渲染正常`, err === null, String(err))
      }
    }
    // 额外直接 new Boss 验证构造不依赖 Game
    const bDirect = new Boss(9, 1000, 96, { finished: 0, gun: 0 })
    check('直接构造 Boss 可初始化部位与满血',
      bDirect.parts.length >= 2 && bDirect.maxHp > 0 && bDirect.hp === bDirect.maxHp,
      `parts=${bDirect.parts.length} hp=${bDirect.hp}/${bDirect.maxHp}`)
    g3.stop()
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-boss] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-boss] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
