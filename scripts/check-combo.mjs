#!/usr/bin/env node
// 击杀连击 Combo 回归校验
//
// 目的: 验证连击计数、3.5s 超时、死亡/暂停/重试清零、得分倍率上限,
//       以及最高分/1UP/快照不被破坏、HUD 面板绘制正常。
//
// 用法: node scripts/check-combo.mjs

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
  const { EXTRA_LIFE_THRESHOLDS, COMBO_TIMEOUT_FRAMES, COMBO_MULT_MAX } =
    await import('../src/game/constants.js')

  const canvas = makeCanvas(1024, 768)
  const game = new Game(canvas)
  game.start()
  game.startGame()
  for (let i = 0; i < 25; i++) game.update() // 跳过第一关直升机空降开场

  const kill = (score = 100) => game.handleEnemyKilled({
    type: 'soldier', x: 100, y: 100, w: 14, h: 16, score, isGuard: false
  })
  const texts = () => canvas._ops.filter(o => o.op === 'fillText').map(o => o.a[0])

  console.log('=== A. 连续击杀涨连击 + 倍率上限 ===')
  check('初始 combo=0, 倍率 x1', game.combo === 0 && game.getComboMultiplier() === 1)
  let scoreBefore = game.score
  kill(100)
  check('第 1 杀: combo=1, x1, +100', game.combo === 1 && game.getComboMultiplier() === 1 && game.score - scoreBefore === 100)
  scoreBefore = game.score
  kill(100)
  check('第 2 杀: combo=2, x1.1, +110',
    game.combo === 2 && Math.abs(game.getComboMultiplier() - 1.1) < 1e-9 && game.score - scoreBefore === 110)
  for (let i = 0; i < 12; i++) kill(100)
  check('连杀 14 次: 倍率封顶 x2', game.combo === 14 && game.getComboMultiplier() === COMBO_MULT_MAX,
    `combo=${game.combo} mult=${game.getComboMultiplier()}`)
  check('击杀后计时重置为 210 帧, 高亮 12 帧',
    game.comboTimer === COMBO_TIMEOUT_FRAMES && game.comboFlash === 12)
  canvas._ops.length = 0
  game.render()
  check('HUD 绘制 COMBO xN', texts().includes('COMBO') && texts().includes('x14'))
  check('comboBest 记录本局最高', game.comboBest === 14)

  console.log('\n=== B. 超时清零 ===')
  game.comboTimer = 1
  game.update()
  check('3.5s 无击杀后 combo 归零', game.combo === 0 && game.comboTimer === 0)
  canvas._ops.length = 0
  game.render()
  check('combo=0 时不绘制 COMBO 面板', !texts().includes('COMBO'))

  console.log('\n=== C. 死亡 / 暂停 / 重试 / 菜单清零 ===')
  kill(); kill()
  check('击杀 2 次 combo=2', game.combo === 2)
  game.player.die(game.audio)
  game.update()
  check('玩家死亡后 combo 清零', game.combo === 0)
  game.player.lives = 1

  kill(); kill()
  game.setState('paused')
  check('暂停后 combo 清零', game.combo === 0)
  game.setState('playing')

  kill(); kill()
  game.retryLevel()
  check('重试本关后 combo 清零', game.combo === 0)

  kill(); kill()
  game.returnToMenu()
  check('返回菜单后 combo 清零', game.combo === 0)
  game.startGame()

  console.log('\n=== D. 最高分 / 1UP / 快照不受破坏 ===')
  const livesBefore = game.player.lives
  game.score = EXTRA_LIFE_THRESHOLDS[0] - 100
  game.extraLifeIndex = 0
  game.addScore(100)
  check('达到原版阈值仍正常加命', game.player.lives === livesBefore + 1 && game.extraLifeIndex === 1)
  check('最高分正常记录', game.highScore >= EXTRA_LIFE_THRESHOLDS[0])
  check('levelStartSnapshot 不含 combo 字段',
    game.levelStartSnapshot && !Object.keys(game.levelStartSnapshot).some(k => k.toLowerCase().includes('combo')))

  game.stop()
  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-combo] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-combo] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
