#!/usr/bin/env node
// 按住射击键的连发回归校验
//
// 目的: 防止"同屏弹数上限"误统计整关卡子弹, 导致按住射击键若干发后
//       连发被卡死 (表现为按 X 键子弹不再连续发出)。
//
// 判据:
//   1. 按住 X 键 3 秒, 子弹应持续发射 (而不是只发几发就停)
//   2. 子弹飞出画面后应释放名额 (新弹能继续打出)
//   3. 枪声次数与实际子弹数一致 (弹数满时不应出现"只响不弹")
//   4. 同屏存活子弹数不超过该武器的 maxBullets 上限
//
// 用法: node scripts/check-autofire.mjs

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
  const { WEAPONS } = await import('../src/game/constants.js')

  // 按住射击键跑一段, 返回子弹数 / 音效数 / 同屏峰值
  async function hold(weapon, frames) {
    const canvas = makeCanvas(1024, 768)
    const g = new Game(canvas)
    g.start()
    g.startGame()
    for (let i = 0; i < 25; i++) g.update() // 跳过第一关空降开场
    if (weapon) g.player.weapon = weapon

    let sounds = 0
    const realShoot = g.audio.shoot.bind(g.audio)
    g.audio.shoot = () => { sounds++; realShoot() }

    const seen = new Set()
    let peakOnScreen = 0
    globalThis.window.dispatch('keydown', { key: 'x', preventDefault() {} })
    for (let f = 1; f <= frames; f++) {
      g.update()
      for (const b of g.bullets) if (b.fromPlayer && !seen.has(b)) seen.add(b)
      const camX = g.camera ? g.camera.x : 0
      const onScreen = g.bullets.filter(b =>
        !b.dead && b.fromPlayer && b.x + b.w >= camX - 32 && b.x <= camX + 512 + 32).length
      if (onScreen > peakOnScreen) peakOnScreen = onScreen
    }
    globalThis.window.dispatch('keyup', { key: 'x', preventDefault() {} })
    g.stop()
    return { bullets: seen.size, sounds, peakOnScreen }
  }

  console.log('=== A. 按住 X 键持续连发 ===')
  const r = await hold('N', 180) // 3 秒
  check('3 秒内普通弹发射 >= 8 发 (修复前仅 4 发即卡死)', r.bullets >= 8, `实际 ${r.bullets} 发`)
  check('枪声次数与子弹数一致 (无"只响不弹")', r.sounds === r.bullets, `音效 ${r.sounds} / 子弹 ${r.bullets}`)
  check('同屏子弹未超上限 (N=4)', r.peakOnScreen <= WEAPONS.N.maxBullets, `峰值 ${r.peakOnScreen}`)

  console.log('\n=== B. 各武器连发 ===')
  for (const w of ['N', 'M', 'S']) {
    const res = await hold(w, 180)
    check(`${w} 武器 3 秒持续发射 (>= 8 发)`, res.bullets >= 8, `实际 ${res.bullets} 发`)
    check(`${w} 同屏子弹未超上限 (${WEAPONS[w].maxBullets})`,
      res.peakOnScreen <= WEAPONS[w].maxBullets, `峰值 ${res.peakOnScreen}`)
  }

  console.log('\n=== C. 激光光束段直线飞行与穿透 ===')
  {
    const canvas = makeCanvas(1024, 768)
    const g = new Game(canvas)
    g.start()
    g.startGame()
    for (let i = 0; i < 25; i++) g.update()
    g.player.weapon = 'L'
    g.player.invuln = 999
    // 在正前方直线上放两个敌人, 验证一段光束可以一路打穿
    const foes = g.enemies.filter(e => e.type === 'soldier').slice(0, 2)
    foes.forEach((e, i) => {
      e.x = g.player.x + 160 + i * 90
      e.spawnX = e.x
      e.y = 208 - e.h
      e.hp = 1
      e.fireTimer = 99999
    })
    globalThis.window.dispatch('keydown', { key: 'x', preventDefault() {} })
    const seen = new Set()
    let maxDist = 0
    for (let f = 1; f <= 96; f++) {
      g.update()
      for (const b of g.bullets) {
        if (b.type !== 'laser' || b.dead) continue
        if (!seen.has(b)) seen.add(b)
        const dist = b.x - 0
        if (dist > maxDist) maxDist = dist
      }
    }
    globalThis.window.dispatch('keyup', { key: 'x', preventDefault() {} })
    check('按住射击键连续打出多段激光 (>= 6 段)', seen.size >= 6, `实际 ${seen.size} 段`)
    const first = [...seen][0]
    check('激光段沿直线不断向前飞行 (不是原地停留)', first && first.x > 300,
      first ? `x=${first.x.toFixed(0)}` : '未生成')
    check('激光可打到远方 (射程 > 300px)', maxDist > 300, `最远 x=${maxDist.toFixed(0)}`)
    check('单段激光可穿透多个敌人', foes.every(e => !e.alive),
      foes.map(e => `${e.alive ? 'alive' : 'dead'}`).join('/'))
    g.stop()
  }

  console.log('\n=== D. 魂斗罗式子弹穿地形（土壤/浮空平台不阻挡） ===')
  {
    const { TILE } = await import('../src/game/constants.js')
    {
      const g = new Game(makeCanvas(1024, 768))
      g.start(); g.startGame()
      for (let i = 0; i < 25; i++) g.update()
      const p = g.player
      p.invuln = 999; p.dir = 1; p.weapon = 'N'
      const target = g.enemies.find(e => e.type === 'soldier')
      g.enemies = [target]
      target.x = p.x + 200; target.spawnX = target.x
      target.y = 208 - target.h; target.hp = 1; target.fireTimer = 99999
      const col = Math.floor((p.x + 100) / TILE)
      g.level.tiles[11][col] = 1; g.level.tiles[12][col] = 1 // 弹道正中的土块
      g.input.state.shoot = true
      for (let i = 0; i < 70; i++) g.update()
      check('普通子弹穿过土块命中后方敌人（土块仍在）',
        !target.alive && g.level.tiles[11][col] === 1,
        `alive=${target.alive} tile=${g.level.tiles[11][col]}`)
      g.stop()
    }
    {
      const g = new Game(makeCanvas(1024, 768))
      g.start(); g.startGame()
      for (let i = 0; i < 25; i++) g.update()
      const p = g.player
      p.invuln = 999; p.dir = 1; p.weapon = 'L'
      const target = g.enemies.find(e => e.type === 'soldier')
      g.enemies = [target]
      target.x = p.x + 320; target.spawnX = target.x
      target.y = 208 - target.h; target.hp = 1; target.fireTimer = 99999
      const col = Math.floor((p.x + 120) / TILE)
      g.level.tiles[11][col] = 1; g.level.tiles[12][col] = 1
      g.input.state.shoot = true
      for (let i = 0; i < 60; i++) g.update()
      check('激光段穿过土块命中远方敌人（土块仍在）',
        !target.alive && g.level.tiles[11][col] === 1,
        `alive=${target.alive} tile=${g.level.tiles[11][col]}`)
      g.stop()
    }
  }

  console.log('\n=== E. F 喷火: 远距离超级散弹 ===')
  {
    const g = new Game(makeCanvas(1024, 768))
    g.start(); g.startGame()
    for (let i = 0; i < 25; i++) g.update()
    const p = g.player
    p.invuln = 999; p.dir = 1; p.weapon = 'F'
    for (let i = 0; i < 80 && !p.onGround; i++) g.update()
    const target = g.enemies.find(e => e.type === 'soldier')
    g.enemies = [target]
    target.x = p.x + 380; target.spawnX = target.x
    target.y = p.y + p.h - target.h - 8; target.hp = 1; target.fireTimer = 99999
    g.input.state.shoot = true
    const seen = new Set()
    let peak = 0
    let spreadY = 0
    let maxX = 0
    for (let f = 1; f <= 70; f++) {
      g.update()
      for (const b of g.bullets) if (b.type === 'fireball' && !seen.has(b)) seen.add(b)
      peak = Math.max(peak, g.bullets.filter(b => b.type === 'fireball' && !b.dead).length)
    }
    const pellets = [...seen]
    for (const b of pellets) {
      maxX = Math.max(maxX, b.x - p.x)
    }
    if (pellets.length) {
      const ys = pellets.map(b => b.y)
      spreadY = Math.max(...ys) - Math.min(...ys)
    }
    g.input.state.shoot = false
    check('单次射击喷出 7 道火焰 (>= 7)', pellets.length >= 7, `实际 ${pellets.length}`)
    check('火焰流扇形散开 (纵向铺开 > 20px)', spreadY > 20, `纵向铺开 ${spreadY.toFixed(1)}px`)
    check('火焰流能打到远方 (射程 > 300px)', maxX > 300, `最远 ${maxX.toFixed(0)}px`)
    check('F 同屏火焰未超上限 (28)', peak <= WEAPONS.F.maxBullets, `峰值 ${peak}`)
    check('远距离 (380px) 敌人被火焰流击杀', !target.alive, `alive=${target.alive}`)
    g.stop()
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-autofire] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-autofire] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
