#!/usr/bin/env node
// 玩家受击扣血审计 (逐关卡)
//
// 目的: 排查"某些关卡被子弹打中不扣血"。
//
// 审计方法: 对每一关, 在关卡内多个位置生成敌方子弹, 直射玩家,
// 记录 hp/lives 变化, 并区分"扣血了"与"没扣血"两种结果。
// 关键: 必须排除无敌帧 (invuln) 的干扰 —— 否则误判为"不扣血"。
//
// 用法: node scripts/check-player-damage.mjs

import { installBrowserMock, makeCanvas } from './snapshot/harness.mjs'
import { Bullet } from '../src/game/entities/Bullet.js'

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

  const platform = (await import('../src/platform/index.js')).default
  platform.registerPlatform('web', await import('../src/platform/web.js'))
  platform.selectPlatform('web')

  const { Game } = await import('../src/game/engine/Game.js')
  const { Player } = await import('../src/game/entities/Player.js')
  const { GAME_WIDTH } = await import('../src/game/constants.js')

  const fakeAudio = new Proxy({}, { get: () => () => {} })

  console.log('=== A. 玩家 takeHit 基础行为 ===')
  {
    const p = new Player(100, 186)
    check('初始 hp = 5 (血条制)', p.hp === 5, String(p.hp))
    p.spawnInvuln = 0; p.invuln = 0
    const res = p.takeHit(fakeAudio)
    check('受击返回 hit 且扣 1 血', res === 'hit' && p.hp === 4, `res=${res} hp=${p.hp}`)
    // 跨帧 + 不同伤害源 -> 照常扣血 (同源会被无敌帧吞掉, 见 A2 组)
    p.frame += 100
    p.takeHit(fakeAudio, null, 1, 'other-src')
    check('跨帧不同来源再次受击继续扣血', p.hp === 3, String(p.hp))
    // 开局/复活无敌期间完全不扣血
    const p2 = new Player(100, 186)
    p2.spawnInvuln = 60
    const r2 = p2.takeHit(fakeAudio)
    check('开局/复活无敌期间不扣血', r2 === null && p2.hp === 5,
      `res=${r2} hp=${p2.hp}`)
  }

  console.log('\n=== A2. 无敌帧语义 (修"被子弹打中不扣血"的核心) ===')
  {
    const { HIT_INVULN_FRAMES, INVULN_FRAMES } = await import('../src/game/constants.js')
    check(`受击无敌帧已缩短 (${HIT_INVULN_FRAMES} 帧, 旧版 45)`,
      HIT_INVULN_FRAMES <= 20, `${HIT_INVULN_FRAMES}`)
    const audio2 = { hit() {}, voice() {}, explosion() {}, playerDie() {} }

    // 1) 同一伤害源的重复命中被吞掉 (防止同一颗雷/同一处爆炸多帧结算)
    {
      const p = new Player(100, 186)
      p.spawnInvuln = 0; p.invuln = 0; p.hp = 5
      let applied = 0
      for (let i = 0; i < 10; i++) {
        const before = p.hp
        p.takeHit(audio2, null, 1, 'same-src')
        if (p.hp < before) applied++
      }
      check('同一伤害源连续命中只结算 1 次', applied === 1, `applied=${applied}`)
    }
    // 2) 不同伤害源跨帧**照常扣血** (这正是旧实现吞掉伤害的地方)
    {
      const p = new Player(100, 186)
      p.spawnInvuln = 0; p.invuln = 0; p.hp = 5
      let applied = 0
      for (let i = 0; i < 5; i++) {
        p.frame += 100 // 跨帧
        const before = p.hp
        p.takeHit(audio2, null, 1, `src-${i}`)
        if (p.hp < before) applied++
      }
      check('不同伤害源跨帧持续扣血 (旧版会被无敌帧吞掉)', applied === 5, `applied=${applied}`)
    }
    // 3) 同帧多个来源只结算一次 (原版铁律: 每帧最多 1 点伤害)
    {
      const p = new Player(100, 186)
      p.spawnInvuln = 0; p.invuln = 0; p.hp = 5
      let applied = 0
      for (let i = 0; i < 4; i++) {
        const before = p.hp
        p.takeHit(audio2, null, 1, `src-${i}`)
        if (p.hp < before) applied++
      }
      check('同帧多个伤害源只结算 1 次 (原版铁律)', applied === 1, `applied=${applied}`)
    }
    // 4) 开局/复活无敌完全免疫
    {
      const p = new Player(100, 186)
      p.spawnInvuln = INVULN_FRAMES
      p.hp = 5
      const r = p.takeHit(audio2, null, 1, 'x')
      check('开局/复活无敌期间完全免疫', r === null && p.hp === 5, `res=${r} hp=${p.hp}`)
    }
    // 5) 高密度火力实测: 持续扫射必须持续掉血直到死亡
    {
      const g = new Game(makeCanvas(1024, 768))
      g.start(); g.startGame(); g.godMode = false
      g.loadLevel(1, { fresh: true }); g.intro = null; g.bosses = []; g.enemies = []
      const px = 200
      g.player.x = px; g.player.y = 208 - g.player.h
      g.player.vx = 0; g.player.vy = 0; g.player.alive = true
      g.player.hp = 5; g.player.lives = 3
      g.player.spawnInvuln = 0; g.player.invuln = 0
      let hits = 0
      for (let f = 0; f < 180 && g.player.alive; f++) {
        const b = new Bullet(px + 6, g.player.y + 8, -4, 0, '#fc8c28', 'normal', false)
        g.bullets = [b]
        const before = g.player.hp
        g.update()
        if (g.player.hp < before) hits++
      }
      // 旧版: 90 次命中只扣 5 次血, 血量不掉 -> "打不动"
      // 修复后: 每发命中都扣血, 5 次后死亡
      check('持续扫射每次命中都扣血 (不再被无敌帧吞掉)', hits >= 5 && !g.player.alive,
        `hits=${hits} hp=${g.player.hp} alive=${g.player.alive}`)
      g.stop()
    }
  }

  console.log('\n=== B. 逐关卡: 敌方子弹命中玩家是否扣血 ===')
  const summary = []
  for (let lv = 1; lv <= 10; lv++) {
    const g = new Game(makeCanvas(1024, 768))
    g.start()
    g.startGame()
    g.godMode = false
    g.loadLevel(lv, { fresh: true })
    g.intro = null
    g.bosses = []
    g.enemies = []

    // 在关卡内多个横向位置测试: 把玩家放在安全地面, 从右侧射入子弹
    //
    // 注意: 子弹必须生成在**无遮挡**处 —— 若右侧紧邻地形, 子弹会先撞墙
    // (实测 px=1408 处子弹第 0 帧即死亡, 那是地形遮挡而非"不扣血")。
    // 因此这里从**玩家自身位置**生成子弹并向左飞, 保证第一帧就进入碰撞区。
    const samples = []
    for (const frac of [0.15, 0.35, 0.55, 0.75, 0.9]) {
      const px = Math.round(g.level.width * frac)
      // 找该列的地面高度
      const groundTop = g.level.getGroundTop(px - 8, 16, true) ?? 208
      g.player.x = px
      g.player.y = groundTop - g.player.h
      g.player.vx = 0; g.player.vy = 0
      g.player.alive = true
      g.player.hp = 5
      g.player.lives = 3
      g.player.spawnInvuln = 0 // 关卡开局无敌会挡住测试弹
      g.player.invuln = 0

      // 在玩家体内生成子弹 (向左飞), 第一帧即应判定命中
      const b = new Bullet(px + 10, g.player.y + 8, -4, 0, '#fc8c28', 'normal', false)
      g.bullets = [b]
      g.player.update(g.input, g.level, fakeAudio, () => {})
      let hit = false
      for (let i = 0; i < 6; i++) {
        g.update()
        if (g.player.hp < 5) { hit = true; break }
      }
      samples.push({ frac, hp: g.player.hp, lives: g.player.lives, hit })
    }
    const hits = samples.filter(s => s.hit).length
    const levelName = g.level.data.theme || '?'
    summary.push({ lv, levelName, hits, total: samples.length })
    check(`L${lv} (${levelName}) 5 个采样点全部扣血`, hits === samples.length,
      `${hits}/${samples.length} 命中: ` + samples.map(s => `${s.frac}:${s.hit ? '扣' : '未扣'}`).join(' '))
    g.stop()
  }

  console.log('\n=== C. 逐关卡: 垂直方向的子弹命中 (从上方落下) ===')
  for (let lv = 1; lv <= 10; lv++) {
    const g = new Game(makeCanvas(1024, 768))
    g.start(); g.startGame(); g.godMode = false
    g.loadLevel(lv, { fresh: true }); g.intro = null; g.bosses = []; g.enemies = []
    const px = Math.round(g.level.width * 0.5)
    const groundTop = g.level.getGroundTop(px - 8, 16, true) ?? 208
    g.player.x = px
    g.player.y = groundTop - g.player.h
    g.player.vx = 0; g.player.vy = 0
    g.player.alive = true; g.player.hp = 5; g.player.lives = 3
    g.player.spawnInvuln = 0; g.player.invuln = 0
    // 先让玩家落到地面 (否则子弹生成在"落地前"的高度, 玩家下落后会从其身体
    // 下方穿过 —— 那是测试构造问题, 不是游戏 bug; 实测 L2 沙丘顶 groundTop=176)
    for (let i = 0; i < 20; i++) {
      g.player.update(g.input, g.level, fakeAudio, () => {})
      if (g.player.onGround) break
    }
    // 从玩家体内生成下落弹 (保证不被头顶地形挡住)
    const b = new Bullet(px + 4, g.player.y + 4, 0, 3, '#fc4c28', 'mechball', false)
    g.bullets = [b]
    // 推进若干帧让子弹下落 (不同关卡地面高度不同, 给足帧数)。
    // 注意: 必须**先判定扣血再看子弹是否死亡** —— 子弹在玩家体内生成时
    // 可能同帧撞到脚下地形而立即死亡, 但伤害已结算 (实测 L2 沙丘顶)。
    let hit = false
    for (let i = 0; i < 60; i++) {
      b.update(g.level)
      g.update()
      if (g.player.hp < 5) { hit = true; break }
      if (b.dead) break
    }
    check(`L${lv} 垂直下落子弹命中扣血`, hit, `hp=${g.player.hp}`)
    g.stop()
  }

  console.log('\n=== D. 敌人生成的开火方式是否都能造成伤害 ===')
  {
    // 各类型敌人的子弹: 位置/速度/尺寸不同, 逐一验证能命中玩家
    const g = new Game(makeCanvas(1024, 768))
    g.start(); g.startGame(); g.godMode = false
    g.loadLevel(3, { fresh: true }); g.intro = null; g.bosses = []; g.enemies = []
    const px = 200
    const groundTop = g.level.getGroundTop(px - 8, 16, true) ?? 208
    g.player.x = px; g.player.y = groundTop - g.player.h
    g.player.vx = 0; g.player.vy = 0
    g.player.alive = true; g.player.hp = 5; g.player.lives = 3; g.player.invuln = 0
    // 各类敌方弹型
    const kinds = [
      ['normal', '#fc6428'], ['mechball', '#fc4c28'], ['torpedo', '#fc8c28']
    ]
    for (const [type, color] of kinds) {
      g.player.hp = 5; g.player.spawnInvuln = 0; g.player.invuln = 0; g.player.alive = true
      const b = new Bullet(px + 40, g.player.y + 8, -4, 0, color, type, false)
      g.bullets = [b]
      g.player.update(g.input, g.level, fakeAudio, () => {})
      let hit = false
      for (let i = 0; i < 20; i++) {
        g.update()
        if (g.player.hp < 5) { hit = true; break }
      }
      check(`敌弹 ${type} 命中玩家扣血`, hit, `hp=${g.player.hp}`)
    }
    g.stop()
  }

  console.log('\n=== 汇总 ===')
  console.log('  关卡  主题              水平命中  结果')
  for (const s of summary) {
    console.log(`  L${String(s.lv).padStart(2)}   ${s.levelName.padEnd(17)} ${s.hits}/${s.total}    ${s.hits === s.total ? 'OK' : '异常'}`)
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[player-damage] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[player-damage] 全部通过 —— 每关玩家被子弹击中都会扣血')
  process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
