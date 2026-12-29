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

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-autofire] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-autofire] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
