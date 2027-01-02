#!/usr/bin/env node
// 敌人密度规划回归 (逐关递增的步兵密度 + 重型载具 + 推进波次 + 避开深坑/Boss 区)
//
// 规划:
//   1. 10 关总敌人数 (预置 + 增援) 逐关递增: 58 → 69 → 79 → 92 → 105 → 118 → 128 → 143 → 154 → 167,
//      最终关 L10 至少 100 个敌人 (预置 68 + 增援 99), 步兵 155 名
//   2. 步兵 (士兵/青蛙兵) 数量在上一版基础上每关再 ×1.5: 54 → 59 → 62 → 81 → 92 → 110 → 117 → 132 → 143 → 155
//   3. 重型载具 (需 10 弹击毁): 关内预置敌方武装直升机 / 坦克 / 雪地车 / 潜艇, 逐关增多
//   4. 增援全部带更远的巡逻范围 (>=80px) 与更快的推进速度 (>=0.85), 从屏幕外冲入, delay 错峰
//   5. 预置敌人与增援落点避开深坑并在 Boss 激活列之前结束
//   6. 累计击杀每满 100 个敌人奖 1 条命 (跨关累计, 重试回退)
//
// 用法: node scripts/check-enemy-plan.mjs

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

  const FOOT_TYPES = new Set(['soldier', 'frogman'])
  const HEAVY_TYPES = ['heli', 'tank', 'snowmobile', 'submarine']
  // 规划基线:
  //   总敌人 = 预置 + 增援 (逐关递增, L10 >= 100)
  //   步兵 = 上一版步兵数 × 1.5 (四舍五入)
  //   重型载具 = 各关预置的 10 弹击毁设备型号数量
  const EXPECT_TOTAL = [58, 69, 79, 92, 105, 118, 128, 143, 154, 167]
  const EXPECT_FOOT = [54, 59, 62, 81, 92, 110, 117, 132, 143, 155]
  const EXPECT_HEAVY = [
    { heli: 1, tank: 1 },
    { tank: 2, heli: 1 },
    { submarine: 4 },
    { heli: 2, tank: 2 },
    { snowmobile: 3, heli: 1 },
    { tank: 3, heli: 1 },
    { snowmobile: 3, heli: 1 },
    { snowmobile: 4, heli: 2 },
    { tank: 4, heli: 2 },
    { tank: 5, heli: 1 }
  ]
  const g = new Game(makeCanvas(1024, 768))
  g.start()

  console.log('=== A. 全 10 关: 敌人/步兵逐关递增, 最终关 >= 100, 重型载具 ===')
  let prevTotal = 0
  let prevFoot = 0
  let prevHeavy = 0
  for (let lv = 1; lv <= 10; lv++) {
    g.loadLevel(lv, { fresh: true })
    const data = g.level.data
    const pre = data.enemies
    const reinf = data.reinforcements
    const preFoot = pre.filter(e => FOOT_TYPES.has(e.type)).length
    const reinfFoot = reinf.filter(e => FOOT_TYPES.has(e.type)).length
    const totalFoot = preFoot + reinfFoot
    const total = pre.length + reinf.length
    const heavies = pre.filter(e => HEAVY_TYPES.includes(e.type))
    const heavyCount = {}
    for (const e of heavies) heavyCount[e.type] = (heavyCount[e.type] || 0) + 1
    const bossActX = Math.min(...g.bosses.map(b => b.spawnX - b.activateRange))
    const perScreen = {}
    for (const e of pre) {
      const s = Math.floor(e.x / 512)
      perScreen[s] = (perScreen[s] || 0) + 1
    }
    const maxPerScreen = Math.max(...Object.values(perScreen))

    check(`L${lv} 总敌人数 ${total} = 规划 ${EXPECT_TOTAL[lv - 1]}`,
      total === EXPECT_TOTAL[lv - 1], String(total))
    check(`L${lv} 总敌人数 ${total} 多于上一关 (${prevTotal})`,
      lv === 1 || total > prevTotal, `${total} vs ${prevTotal}`)
    check(`L${lv} 含增援步兵 ${totalFoot} = 上一版×1.5 规划 ${EXPECT_FOOT[lv - 1]}`,
      totalFoot === EXPECT_FOOT[lv - 1], String(totalFoot))
    check(`L${lv} 步兵数 ${totalFoot} 多于上一关 (${prevFoot})`,
      lv === 1 || totalFoot > prevFoot, `${totalFoot} vs ${prevFoot}`)
    check(`L${lv} 预置步兵 ${preFoot} >= 26`, preFoot >= 26, String(preFoot))
    check(`L${lv} 预置每屏敌人最多 ${maxPerScreen} <= 20`, maxPerScreen <= 20, JSON.stringify(perScreen))

    // 重型载具: 型号/数量符合规划, 且每台都是 10 弹击毁
    const expHeavy = EXPECT_HEAVY[lv - 1]
    const normObj = (obj) => Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]]))
    check(`L${lv} 重型载具 ${heavies.length} 台符合规划 ${JSON.stringify(expHeavy)}`,
      JSON.stringify(normObj(heavyCount)) === JSON.stringify(normObj(expHeavy)) &&
      heavies.length === Object.values(expHeavy).reduce((a, b) => a + b, 0),
      JSON.stringify(heavyCount))
    check(`L${lv} 重型载具数量 ${heavies.length} 不少于上一关 (${prevHeavy})`,
      lv === 1 || heavies.length >= prevHeavy, `${heavies.length} vs ${prevHeavy}`)
    check(`L${lv} 重型载具全部 hp=10 (10 弹击毁)`,
      heavies.every(e => e.opts && e.opts.hp === 10), heavies.map(e => e.opts && e.opts.hp).join(','))
    // 水下关只出潜艇; 雪地关 (5/7/8) 出雪地车; 其余陆地关出直升机/坦克
    const snowLevels = [5, 7, 8]
    check(`L${lv} 重型载具型号与关卡主题匹配`,
      lv === 3 ? heavies.every(e => e.type === 'submarine')
        : (snowLevels.includes(lv) ? heavies.some(e => e.type === 'snowmobile')
          : heavies.every(e => e.type === 'heli' || e.type === 'tank')),
      [...new Set(heavies.map(e => e.type))].join(','))

    check(`L${lv} 增援波次 ${reinf.length} 条 >= 8 (含步兵 ${reinfFoot} 条)`,
      reinf.length >= 8 && reinfFoot >= 8, `${reinf.length}/${reinfFoot}`)
    check(`L${lv} 预置敌人全部在 Boss 激活列之前`,
      pre.every(e => e.x < bossActX),
      pre.filter(e => e.x >= bossActX).map(e => `${e.type}@${Math.floor(e.x / TILE)}`).join(','))
    check(`L${lv} 增援触发点全部在 Boss 激活列之前`,
      reinf.every(r => r.triggerX < bossActX),
      reinf.filter(r => r.triggerX >= bossActX).map(r => Math.floor(r.triggerX / TILE)).join(','))

    // 落点合法性: 所有重力敌人脚下都有实体地面 (不在坑/虚空上)
    const noGround = g.enemies.filter(e => e.type !== 'boss' && e.usesGravity &&
      g.level.getGroundTop(e.x, e.w, true) == null)
    check(`L${lv} 预置敌人落点无坑/虚空`, noGround.length === 0,
      noGround.map(e => `${e.type}@${Math.floor(e.x / TILE)}`).join(','))
    // 安全开局区 (cols 0-8) 不放敌人
    check(`L${lv} 出生安全区 cols 0-8 无预置敌人`, pre.every(e => e.x >= 9 * TILE),
      pre.filter(e => e.x < 9 * TILE).map(e => Math.floor(e.x / TILE)).join(','))

    // 推进属性: 增援步兵必须主动冲锋
    const badReinf = reinf.filter(r => FOOT_TYPES.has(r.type) &&
      !(r.opts && r.opts.range >= 80 && r.opts.speed >= 0.85))
    check(`L${lv} 增援步兵全部带推进属性 (range>=80, speed>=0.85)`, badReinf.length === 0,
      badReinf.map(r => `${r.type} r=${r.opts && r.opts.range} s=${r.opts && r.opts.speed}`).join(','))
    const delays = new Set(reinf.map(r => r.delay || 0))
    check(`L${lv} 增援含错峰 delay (先头→后续)`, delays.size >= 2 && [...delays].some(d => d > 0),
      [...delays].sort((a, b) => a - b).join(','))
    const triggerXs = new Set(reinf.map(r => r.triggerX))
    check(`L${lv} 增援覆盖至少 2 个推进触发点`, triggerXs.size >= 2, String(triggerXs.size))
    // 预置步兵中也要有相当比例会主动前压 (range >= 60)
    const preFootList = pre.filter(e => FOOT_TYPES.has(e.type))
    const marching = preFootList.filter(e => e.opts && e.opts.range >= 60).length
    check(`L${lv} 预置步兵主动前压比例 ${marching}/${preFootList.length} >= 50%`,
      marching * 2 >= preFootList.length, `${marching}/${preFootList.length}`)

    if (lv === 10) {
      check(`最终关 L10 总敌人 ${total} >= 100`, total >= 100, String(total))
      check(`最终关 L10 预置敌人 ${pre.length} >= 60`, pre.length >= 60, String(pre.length))
      check(`最终关 L10 步兵 ${totalFoot} >= 150`, totalFoot >= 150, String(totalFoot))
    }
    prevTotal = total
    prevFoot = totalFoot
    prevHeavy = heavies.length
  }

  console.log('\n=== B. 增援错峰刷出 (delay 生效, 屏幕外出生, 贴地) ===')
  {
    g.loadLevel(1, { fresh: true })
    g.intro = null
    const triggerXs = [...new Set(g.level.data.reinforcements.map(r => r.triggerX))].sort((a, b) => a - b)
    const t0 = triggerXs[0]
    const wave0 = g.level.data.reinforcements.filter(r => r.triggerX === t0)
    const wave0Immediate = wave0.filter(r => !r.delay).length
    const baseCount = g.enemies.length
    // 未越过触发点: 不刷出
    g.player.x = t0 - 1
    g.camera.update(g.player)
    g.updateReinforcements()
    check('未到 triggerX 时不刷增援', g.enemies.length === baseCount, `${g.enemies.length} vs ${baseCount}`)
    // 越过触发点: 同帧只刷 delay=0 的先头兵
    g.player.x = t0
    g.camera.update(g.player)
    g.updateReinforcements()
    check(`触发瞬间只刷先头兵 (delay=0 共 ${wave0Immediate})`,
      g.enemies.length === baseCount + wave0Immediate,
      `${g.enemies.length - baseCount} vs ${wave0Immediate}`)
    const spawned = g.enemies.slice(baseCount)
    check('先头兵出生在屏幕右侧外',
      spawned.every(e => e.x > g.camera.x + 512),
      spawned.map(e => `${Math.floor(e.x)} vs ${Math.floor(g.camera.x + 512)}`).join(' '))
    check('先头兵落点贴地 (重力兵脚下有地面)',
      spawned.every(e => !e.usesGravity || Math.abs((e.y + e.h) - g.level.getGroundTop(e.x, e.w, true)) < 1.5),
      spawned.map(e => `${e.y + e.h}`).join(','))
    // 错峰后续兵在 delay 帧后刷出 (按该波实际 delay 计算等待帧数)
    const posDelays = wave0.map(r => r.delay || 0).filter(d => d > 0)
    const minDelay = posDelays.length ? Math.min(...posDelays) : 1
    const maxDelay = posDelays.length ? Math.max(...posDelays) : 0
    for (let i = 0; i < Math.max(1, minDelay - 2); i++) g.updateReinforcements()
    check('delay 未到时不刷后续兵', g.enemies.length === baseCount + wave0Immediate,
      `${g.enemies.length - baseCount} vs ${wave0Immediate}`)
    for (let i = 0; i < maxDelay + 3; i++) g.updateReinforcements()
    check('delay 到期后整队刷出', g.enemies.length === baseCount + wave0.length,
      `${g.enemies.length - baseCount} vs ${wave0.length}`)
  }

  console.log('\n=== C. 全 10 关增援触发链: 全部按触发点刷完且落点合法 ===')
  for (let lv = 1; lv <= 10; lv++) {
    g.loadLevel(lv, { fresh: true })
    g.intro = null
    const baseCount = g.enemies.length
    const triggerXs = [...new Set(g.level.data.reinforcements.map(r => r.triggerX))].sort((a, b) => a - b)
    let offscreen = true
    let grounded = true
    for (const t of triggerXs) {
      g.player.x = t
      g.camera.update(g.player)
      const camRight = g.camera.x + 512
      const before = g.enemies.length
      for (let i = 0; i < 80; i++) g.updateReinforcements()
      const newly = g.enemies.slice(before)
      if (!newly.every(e => e.x > camRight)) offscreen = false
      if (!newly.every(e => !e.usesGravity ||
        Math.abs((e.y + e.h) - g.level.getGroundTop(e.x, e.w, true)) < 1.5)) grounded = false
    }
    const spawned = g.enemies.slice(baseCount)
    const allSpawned = g.reinforcements.every(r => r.spawned)
    check(`L${lv} 全部 ${g.reinforcements.length} 条增援均刷出`, allSpawned && spawned.length === g.reinforcements.length,
      `spawned=${spawned.length}/${g.reinforcements.length}`)
    check(`L${lv} 增援全部在屏幕外出生且贴地`, offscreen && grounded,
      `offscreen=${offscreen} grounded=${grounded}`)
  }

  console.log('\n=== D. 增援步兵确实向玩家推进 ===')
  {
    g.loadLevel(1, { fresh: true })
    g.intro = null
    const t0 = Math.min(...g.level.data.reinforcements.map(r => r.triggerX))
    g.player.x = t0
    g.camera.update(g.player)
    for (let i = 0; i < 80; i++) g.updateReinforcements()
    const fighters = g.enemies.filter(e => e.type === 'soldier' && e.x > g.camera.x + 300)
    const e = fighters[0]
    check('找到冲入的增援士兵', !!e)
    if (e) {
      const startX = e.x
      e.activated = true
      const fakePlayer = { x: startX - 200, y: e.y, w: 14, h: 22 }
      const noop = () => {}
      const noopAudio = new Proxy({}, { get: () => () => {} })
      for (let i = 0; i < 45; i++) e.update(g.level, fakePlayer, noopAudio, noop)
      check('士兵朝玩家方向推进 (向左移动 >= 20px)',
        e.x <= startX - 20,
        `${startX.toFixed(1)} -> ${e.x.toFixed(1)}`)
    }
  }

  console.log('\n=== E. 累计击杀 100 个敌人奖 1 条命 ===')
  {
    const { KILLS_PER_EXTRA_LIFE } = await import('../src/game/constants.js')
    check(`击杀奖命阈值 = 100 (实际 ${KILLS_PER_EXTRA_LIFE})`, KILLS_PER_EXTRA_LIFE === 100)
    const k = new Game(makeCanvas(1024, 768))
    k.start()
    k.startGame()
    k.godMode = true
    k.intro = null
    const baseLives = k.player.lives
    check('开局累计击杀为 0', k.totalKills === 0 && k.killLifeIndex === 0,
      `${k.totalKills}/${k.killLifeIndex}`)
    for (let i = 0; i < 99; i++) k.registerKill()
    check('99 杀不加命', k.player.lives === baseLives && k.totalKills === 99,
      `lives=${k.player.lives} kills=${k.totalKills}`)
    k.registerKill()
    check('第 100 杀加 1 条命', k.player.lives === baseLives + 1 && k.killLifeIndex === 1,
      `lives=${k.player.lives} idx=${k.killLifeIndex}`)
    // 跨关累计: 正常切关 (非 fresh 重开) 击杀数、奖命次数与命数均保留
    k.loadLevel(2)
    check('换关后累计击杀与已奖命次数保留',
      k.totalKills === 100 && k.killLifeIndex === 1 && k.player.lives === baseLives + 1,
      `kills=${k.totalKills} idx=${k.killLifeIndex} lives=${k.player.lives}`)
    // 只差 1 杀不会重复奖命
    for (let i = 0; i < 99; i++) k.registerKill()
    check('第 199 杀不重复奖命', k.player.lives === baseLives + 1, String(k.player.lives))
    k.registerKill()
    check('第 200 杀再加 1 条命 (累计 2 次)', k.player.lives === baseLives + 2 && k.killLifeIndex === 2,
      `lives=${k.player.lives} idx=${k.killLifeIndex}`)
    // 单次多杀溢出不会漏奖 (300 杀一次结算只应补 1 命)
    k.totalKills = 299
    k.registerKill()
    check('第 300 杀再加 1 条命 (累计 3 次)', k.player.lives === baseLives + 3 && k.killLifeIndex === 3,
      `lives=${k.player.lives} idx=${k.killLifeIndex}`)
    // emit 暴露击杀进度
    let emitted = null
    k.callbacks.onUpdate = (s) => { emitted = s }
    k.emit()
    check('emit 暴露击杀数与距下一命进度',
      emitted && emitted.kills === 300 && emitted.killsToNextLife === 100,
      emitted ? `kills=${emitted.kills} next=${emitted.killsToNextLife}` : 'null')
    // 新开局清零
    k.startGame()
    check('新开局累计击杀清零', k.totalKills === 0 && k.killLifeIndex === 0,
      `${k.totalKills}/${k.killLifeIndex}`)
    k.stop()

    // 重试本关回退击杀进度 (不刷命): 进入本关快照记录击杀数
    const r = new Game(makeCanvas(1024, 768))
    r.start()
    r.startAtLevel(1)
    r.intro = null
    const rLives = r.player.lives
    for (let i = 0; i < 150; i++) r.registerKill()
    check('本关内 150 杀加过 1 命', r.player.lives === rLives + 1 && r.killLifeIndex === 1,
      `lives=${r.player.lives}`)
    r.retryLevel()
    check('重试本关后击杀数与奖命回退到进关快照',
      r.totalKills === 0 && r.killLifeIndex === 0 && r.player.lives === rLives,
      `kills=${r.totalKills} idx=${r.killLifeIndex} lives=${r.player.lives}`)
    r.stop()
  }

  console.log('\n=== F. 重型载具 (直升机/坦克/雪地车/潜艇): hp=10 需 10 弹击毁 ===')
  {
    const { Enemy } = await import('../src/game/entities/Enemy.js')
    const { makeCtx } = await import('./snapshot/harness.mjs')
    const kinds = ['heli', 'tank', 'snowmobile', 'submarine']
    // 1) 四种重型载具基础属性: 10 点血 + 高价值分数
    for (const type of kinds) {
      const e = new Enemy(100, 200, type, {})
      check(`${type} hp = 10`, e.hp === 10 && e.maxHp === 10, `${e.hp}/${e.maxHp}`)
      check(`${type} 分数 >= 1000`, e.score >= 1000, String(e.score))
    }
    check('heli 飞行不受重力', new Enemy(0, 100, 'heli', {}).usesGravity === false)
    check('submarine 水下不受重力', new Enemy(0, 100, 'submarine', {}).usesGravity === false)
    check('tank 地面受重力贴地', new Enemy(0, 212, 'tank', {}).usesGravity === true)
    check('snowmobile 雪地车受重力贴地', new Enemy(0, 212, 'snowmobile', {}).usesGravity === true)

    // 2) 逐发实弹计数: 9 弹不死, 第 10 弹击毁 (每帧最多 1 伤 -> 跨帧命中)
    for (const type of kinds) {
      const e = new Enemy(100, 200, type, {})
      const fakeAudio = new Proxy({}, { get: () => () => {} })
      for (let i = 0; i < 9; i++) e.takeHit(1, fakeAudio, i)
      const aliveAfter9 = e.alive && e.hp === 1
      const killedOn10 = e.takeHit(1, fakeAudio, 9)
      check(`${type} 9 弹存活, 第 10 弹击毁`, aliveAfter9 && killedOn10 && !e.alive, `alive=${e.alive} hp=${e.hp}`)
    }
    // 3) 同帧多发只结算 1 点 (不改变 10 弹铁律)
    {
      const e = new Enemy(100, 200, 'tank', {})
      const fakeAudio = new Proxy({}, { get: () => () => {} })
      const first = e.takeHit(1, fakeAudio, 5)
      const second = e.takeHit(1, fakeAudio, 5)
      check('同帧多弹只掉 1 血', first && !second && e.hp === 9, `hp=${e.hp}`)
    }
    // 4) 实际 Game 流程: 10 发玩家子弹击毁重型载具 (走 handleEnemyKilled 结算)
    {
      const { Bullet } = await import('../src/game/entities/Bullet.js')
      const gg = new Game(makeCanvas(1024, 768))
      gg.start(); gg.startGame(); gg.intro = null
      gg.godMode = true
      gg.enemies = []
      const tank = new Enemy(300, 212, 'tank', { hp: 10, dir: -1, range: 0 })
      tank.activated = true
      tank.fireTimer = 99999
      gg.enemies.push(tank)
      gg.player.x = 200; gg.player.y = 186; gg.player.invuln = 9999
      let hits = 0
      for (let f = 0; f < 10; f++) {
        gg.frame++
        const b = new Bullet(tank.x + 10, tank.y + 10, 0, 0, '#fcfcfc', 'normal', true)
        if (gg.aabb(b.x, b.y, b.w, b.h, tank.x, tank.y, tank.w, tank.h)) {
          if (tank.takeHit(b.damage, gg.audio, gg.frame)) hits++
          if (!tank.alive) gg.handleEnemyKilled(tank)
        }
      }
      check('10 发命中后重型坦克被击毁并计入击杀', hits === 10 && !tank.alive && gg.totalKills === 1,
        `hits=${hits} alive=${tank.alive} kills=${gg.totalKills}`)
      gg.stop()
    }
    // 5) Falcon 清屏对重型载具只造成 1 点低伤害 (不能秒杀 10 血重装)
    {
      const gg = new Game(makeCanvas(1024, 768))
      gg.start(); gg.startGame(); gg.intro = null
      gg.enemies = []
      const heli = new Enemy(260, 190, 'heli', { hp: 10, dir: -1, range: 0 })
      heli.activated = true
      gg.enemies.push(heli)
      gg.player.x = 200; gg.player.y = 186; gg.player.invuln = 9999
      gg.triggerFalcon()
      check('Falcon 对重型载具仅 1 点低伤害 (不秒杀)', heli.alive && heli.hp === 9,
        `alive=${heli.alive} hp=${heli.hp}`)
      gg.stop()
    }
    // 6) AI: 直机/潜艇会朝玩家方向推进, 坦克/雪地车受重力落地, 都会开火
    {
      const fakeAudio = new Proxy({}, { get: () => () => {} })
      const airLevel = { getSolidTiles: () => [], width: 3000 }
      // 模拟 208 地面: 脚底越过 208 时提供实体地面
      const groundLevel = {
        width: 3000,
        getSolidTiles: (x, y, w, h) => (y + h > 208 ? [{ x, y: 208, w: 16, h: 16 }] : [])
      }
      const farPlayer = { x: 300, y: 186, w: 14, h: 22 }
      const nearPlayer = { x: 700, y: 186, w: 14, h: 22 }
      for (const type of ['heli', 'submarine', 'snowmobile']) {
        const lvl = type === 'snowmobile' ? groundLevel : airLevel
        const e = new Enemy(900, 196, type, { dir: -1, range: 220, speed: 0.9, fireInterval: 10, fireDelay: 1 })
        e.activated = true
        const x0 = e.x
        for (let i = 0; i < 60; i++) e.update(lvl, farPlayer, fakeAudio, () => {})
        const e2 = new Enemy(900, 196, type, { dir: -1, range: 220, speed: 0.9, fireInterval: 10, fireDelay: 1 })
        e2.activated = true
        let shots = 0
        for (let i = 0; i < 60; i++) e2.update(lvl, nearPlayer, fakeAudio, () => { shots++ })
        check(`${type} 朝玩家方向推进 (向左移动 >= 10px)`, e.x <= x0 - 10, `${x0} -> ${e.x.toFixed(1)}`)
        check(`${type} 会朝玩家开火`, shots >= 1, String(shots))
      }
      const tank = new Enemy(900, 190, 'tank', { dir: -1, range: 200, speed: 0.55, fireInterval: 10, fireDelay: 1 })
      tank.activated = true
      const y0 = tank.y
      let tankShots = 0
      for (let i = 0; i < 90; i++) tank.update(groundLevel, nearPlayer, fakeAudio, () => { tankShots++ })
      check('tank 按重力下落到地面 (脚底贴 208)', Math.abs((tank.y + tank.h) - 208) < 1 && tank.y > y0,
        `foot=${(tank.y + tank.h).toFixed(1)} y0=${y0}`)
      check('tank 会朝玩家开火', tankShots >= 1, String(tankShots))
    }
    // 6.5) 炮塔/炮管朝向与出弹方向一致 (含左右镜像与坦克/雪地车重力补偿仰角)
    {
      const { getVehicleMuzzle } = await import('../src/game/engine/Sprites.js')
      const fakeAudio = new Proxy({}, { get: () => () => {} })
      const airLevel = { width: 3000, getSolidTiles: () => [], height: 288 }
      const groundLevel = {
        width: 3000, height: 288,
        getSolidTiles: (x, y, w, h) => (y + h > 208 ? [{ x, y: 208, w: 16, h: 16 }] : [])
      }
      const cases = [
        { type: 'tank', lvl: groundLevel, frames: 90, speed: 6.2 },
        { type: 'snowmobile', lvl: groundLevel, frames: 90, speed: 6.6 },
        { type: 'heli', lvl: airLevel, frames: 60, speed: 4.4 },
        { type: 'submarine', lvl: airLevel, frames: 60, speed: 4.2 }
      ]
      for (const { type, lvl, frames, speed: shellSpeed } of cases) {
        for (const side of [-1, 1]) {
          const e = new Enemy(900, 190, type, { dir: side, range: 400, speed: 0, fireInterval: 10, fireDelay: 1 })
          e.activated = true
          const player = { x: side < 0 ? 700 : 1100, y: 150, w: 14, h: 22 }
          let shots = 0
          let angleOk = true
          let muzzleOk = true
          let aimedUp = true
          let badDetail = ''
          for (let i = 0; i < frames; i++) {
            e.update(lvl, player, fakeAudio, (bx, by, vx, vy) => {
              shots++
              const a = e.aimAngle
              const dir = e.dir
              // 出弹初速方向 = 炮管朝向 (世界向量: dir*cos(a), sin(a))
              const expectVx = dir * Math.cos(a) * shellSpeed
              const expectVy = Math.sin(a) * shellSpeed
              if (Math.abs(vx - expectVx) > 1e-6 || Math.abs(vy - expectVy) > 1e-6) {
                angleOk = false
                badDetail = `v=(${vx.toFixed(2)},${vy.toFixed(2)}) expect=(${expectVx.toFixed(2)},${expectVy.toFixed(2)})`
              }
              // 出弹点 = 炮口几何 (与绘制共用同一函数)
              const m = getVehicleMuzzle(type, e.x, e.y, e.w, e.h, dir, a)
              if (Math.abs(bx - m.x) > 1e-6 || Math.abs(by - m.y) > 1e-6) {
                muzzleOk = false
                badDetail = `b=(${bx.toFixed(2)},${by.toFixed(2)}) m=(${m.x.toFixed(2)},${m.y.toFixed(2)})`
              }
              // 速度水平分量必须指向玩家一侧
              if (Math.sign(vx) !== side) { angleOk = false; badDetail = `vx=${vx}` }
              if (type === 'tank' || type === 'snowmobile') {
                // 目标高于炮塔 + mechball 下坠补偿 => 炮管必须上仰 (aimAngle < 0)
                if (!(a < 0)) { aimedUp = false; badDetail = `aim=${a}` }
              }
            })
          }
          const tag = `${type} ${side < 0 ? '朝左' : '朝右'}`
          check(`${tag} 炮管朝向与出弹初速方向一致`, shots >= 1 && angleOk, badDetail || `shots=${shots}`)
          check(`${tag} 炮口位置与出弹点一致`, shots >= 1 && muzzleOk, badDetail || `shots=${shots}`)
          if (type === 'tank' || type === 'snowmobile') {
            check(`${tag} 炮管带重力补偿上仰`, shots >= 1 && aimedUp, badDetail || `shots=${shots}`)
          }
        }
      }
    }
    // 7) 绘制不报错 (四种载具全部形态)
    for (const type of kinds) {
      const e = new Enemy(100, 200, type, {})
      const { ctx, ops } = makeCtx()
      let err = null
      try { e.draw(ctx, { x: 0, y: 0 }) } catch (ex) { err = ex.message }
      check(`${type} 绘制无异常且产生绘制指令`, err === null && ops.length >= 6, err || `ops=${ops.length}`)
    }
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[enemy-plan] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[enemy-plan] 全部通过 —— 敌人密度/推进波次/重型载具/落点规划/击杀奖命符合预期')
}

main().catch((e) => { console.error(e); process.exit(1) })
