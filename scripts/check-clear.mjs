#!/usr/bin/env node
// 过关演出回归校验:
//   A. 按关卡场景配置的接应载具 (直升机/步行战车/潜水艇)
//   B. 过关流程: 越旗杆 → 载具进场(大声) → 停稳怠机登机(小声) → 撤离(大声) → 下一关/最终胜利
//   C. Boss 被击败时的宏大爆炸演出 (多阶段连锁爆炸 + 终末巨爆 + 残骸/震屏/白光)
//   D. 全部关卡接应载具渲染无异常
//
// 用法: node scripts/check-clear.mjs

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
  const { GAME_WIDTH } = await import('../src/game/constants.js')
  const {
    EXTRACTION_BY_LEVEL, EXTRACT_TOTAL, EXTRACT_APPROACH, EXTRACT_IDLE, EXTRACT_DEPART
  } = await import('../src/game/engine/Extraction.js')

  const newGame = async (level = 1) => {
    const g = new Game(makeCanvas(1024, 768))
    g.start()
    g.startGame()
    g.godMode = true
    g.loadLevel(level, { fresh: true })
    g.intro = null
    g.bosses = []
    g.enemies = []
    return g
  }

  console.log('=== A. 按场景设计的接应载具 ===')
  {
    const types = new Set()
    let allOk = true
    for (let lv = 1; lv <= 10; lv++) {
      const def = EXTRACTION_BY_LEVEL[lv]
      if (!def || !['helicopter', 'submarine', 'walker'].includes(def.type) || !def.name) allOk = false
      if (def) types.add(def.type)
    }
    check('1-10 关均配置了接应载具 (类型合法 + 有名称)', allOk)
    check('三种载具均有出场 (直升机/步行战车/潜水艇)', types.size === 3, [...types].join(','))
    check('L1 草原 → 直升机', EXTRACTION_BY_LEVEL[1].type === 'helicopter')
    check('L2 沙漠 → 步行战车', EXTRACTION_BY_LEVEL[2].type === 'walker')
    check('L3 水下 → 潜水艇', EXTRACTION_BY_LEVEL[3].type === 'submarine')
    check('L8 北极圈 → 潜水艇', EXTRACTION_BY_LEVEL[8].type === 'submarine')
    check('L10 地下 → 步行战车', EXTRACTION_BY_LEVEL[10].type === 'walker')
  }

  console.log('\n=== B. 过关流程: 接应载具进场 → 登机 → 撤离 + 音量曲线 ===')
  {
    const g = await newGame(1)
    const calls = { levelClear: 0, startVehicle: [], levels: [], stopVehicle: 0 }
    g.audio.levelClear = () => { calls.levelClear++ }
    g.audio.startVehicle = (type) => { calls.startVehicle.push(type) }
    g.audio.setVehicleLevel = (v) => {
      calls.levels.push(v)
      if (g.extraction) g.extraction.soundLevel = v
    }
    const origStop = g.audio.stopVehicle.bind(g.audio)
    g.audio.stopVehicle = () => { calls.stopVehicle++; origStop() }

    // 触发过关
    g.player.x = g.level.data.goalX + 10
    g.player.y = 186
    g.update()
    check('越旗杆后进入 levelclear 过渡', g.state === 'levelclear', g.state)
    const ex0 = g.extraction
    check('生成接应载具实体', !!ex0 && ex0.type === EXTRACTION_BY_LEVEL[1].type, ex0 && ex0.type)
    check('过渡计时 = 接应完整时长', g.levelClearTimer === EXTRACT_TOTAL, String(g.levelClearTimer))
    check('过关触发庆祝/欢呼音效 (audio.levelClear)', calls.levelClear === 1, String(calls.levelClear))
    check('接应载具开始播放对应循环声', calls.startVehicle.length === 1 && calls.startVehicle[0] === ex0.type,
      JSON.stringify(calls.startVehicle))
    check('载具从屏幕左侧外进场', ex0.x < g.camera.x, `${ex0.x} vs cam ${g.camera.x}`)

    const track = []
    let maxLevel = 0
    for (let i = 0; i < EXTRACT_TOTAL + 8; i++) {
      g.update()
      if (g.state !== 'levelclear') break
      const ex = g.extraction
      if (!ex) break
      track.push({
        phase: ex.phase, elapsed: ex.elapsed, level: ex.soundLevel,
        boarded: ex.playerBoarded, x: ex.x, camX: ex.camX, stopX: ex.stopX,
        y: ex.y, groundY: ex.groundY, type: ex.type
      })
      if (ex.soundLevel > maxLevel) maxLevel = ex.soundLevel
    }
    const approach = track.filter(t => t.phase === 'approach')
    const idle = track.filter(t => t.phase === 'idle')
    const depart = track.filter(t => t.phase === 'depart')
    check('经历 进场→怠机→撤离 三个阶段', approach.length > 0 && idle.length > 0 && depart.length > 0,
      `${approach.length}/${idle.length}/${depart.length}`)
    // 阶段顺序正确
    const firstIdle = track.findIndex(t => t.phase === 'idle')
    const firstDepart = track.findIndex(t => t.phase === 'depart')
    check('阶段顺序为 approach → idle → depart',
      firstIdle > 0 && firstDepart > firstIdle, `${firstIdle}/${firstDepart}`)
    // 接近时大声
    const earlyApproach = approach.slice(0, 20)
    check('来接时声音大声 (进场前段音量 ≥ 0.95)',
      earlyApproach.length > 0 && earlyApproach.every(t => t.level >= 0.95),
      earlyApproach.map(t => t.level.toFixed(2)).slice(0, 3).join(','))
    // 停下来怠机小声
    const idleMid = idle.slice(10, -10)
    check('停稳怠机声音小 (怠机段音量 ≤ 0.35)',
      idleMid.length > 0 && idleMid.every(t => t.level <= 0.35),
      idleMid.map(t => t.level.toFixed(2)).slice(0, 3).join(','))
    check('进场收尾音量已收敛到怠机小声', approach.length > 0 && approach[approach.length - 1].level < 0.45,
      String(approach[approach.length - 1] && approach[approach.length - 1].level))
    // 离开时大声
    const lateDepart = depart.slice(30)
    check('启动离开声音再次变大 (撤离中后段音量 ≥ 0.95)',
      lateDepart.length > 0 && lateDepart.every(t => t.level >= 0.95),
      lateDepart.map(t => t.level.toFixed(2)).slice(0, 3).join(','))
    check('音量经历大声 → 小声 → 大声', maxLevel >= 0.9 && Math.min(...idle.map(t => t.level)) <= 0.35 &&
      Math.max(...depart.map(t => t.level)) >= 0.9,
      `max=${maxLevel.toFixed(2)} idleMin=${Math.min(...idle.map(t => t.level)).toFixed(2)}`)
    // 运动: 进场向左停靠点收敛 → 怠机停稳 → 撤离向右离屏
    check('进场阶段载具向停靠点靠近', approach.length > 2 && approach[approach.length - 1].x > approach[0].x,
      `${approach[0].x.toFixed(0)} -> ${approach[approach.length - 1].x.toFixed(0)}`)
    check('怠机阶段载具停在停靠点附近', idle.every(t => Math.abs(t.x - t.stopX) < 1),
      idle.length ? `${idle[0].x.toFixed(1)} vs ${idle[0].stopX.toFixed(1)}` : '')
    // 直升机必须落地接人 (滑橇底面贴地: 锚点 y = 地面 - 10), 不能半空悬停
    const heliIdle = idle.filter(t => t.type === 'helicopter')
    check('L1 直升机怠机阶段已落地 (滑橇贴地 y = groundY - 10)',
      heliIdle.length > 0 && heliIdle.every(t => Math.abs(t.y - (t.groundY - 10)) < 0.01),
      heliIdle.length ? `y=${heliIdle[0].y.toFixed(2)} ground=${heliIdle[0].groundY}` : 'no idle')
    const heliApproach = approach.filter(t => t.type === 'helicopter')
    check('直升机进场从高空下降并最终落地',
      heliApproach.length > 2 && heliApproach[0].y < heliApproach[heliApproach.length - 1].y &&
      Math.abs(heliApproach[heliApproach.length - 1].y - (heliApproach[0].groundY - 10)) < 6,
      `${heliApproach[0].y.toFixed(1)} -> ${heliApproach[heliApproach.length - 1].y.toFixed(1)} (ground=${heliApproach[0].groundY})`)
    const heliDepartLast = depart.filter(t => t.type === 'helicopter').pop()
    check('直升机撤离先升空再飞离',
      heliDepartLast && heliDepartLast.y < (heliDepartLast.groundY - 10) - 20,
      heliDepartLast ? `y=${heliDepartLast.y.toFixed(1)}` : '')
    const lastDepart = depart[depart.length - 1]
    check('撤离阶段载具飞出屏幕右侧', lastDepart && lastDepart.x > lastDepart.camX + GAME_WIDTH,
      lastDepart ? `${lastDepart.x.toFixed(0)} vs ${(lastDepart.camX + GAME_WIDTH).toFixed(0)}` : '')
    // 玩家跑向载具并登机
    check('怠机阶段玩家跑向载具并完成登机', idle.some(t => t.boarded), idle.filter(t => t.boarded).length + ' 帧已登机')
    // 过渡结束 → 下一关
    check('接应结束后进入下一关', g.currentLevel === 2 && g.state === 'playing',
      `level=${g.currentLevel} state=${g.state}`)
    check('接应结束后停止载具循环声', calls.stopVehicle >= 1, String(calls.stopVehicle))
    check('下一关不再残留接应载具', g.extraction === null)
    check('音量曲线采样覆盖全程 (≥ 280 帧)', calls.levels.length >= 280, String(calls.levels.length))
    g.stop()
  }

  console.log('\n=== C. 最后一关: 先接应撤离再进入胜利结算 ===')
  {
    const g = await newGame(10)
    let levelClearCalled = 0
    g.audio.levelClear = () => { levelClearCalled++ }
    g.player.x = g.level.data.goalX + 10
    g.update()
    check('L10 越旗杆先进入接应过渡', g.state === 'levelclear', g.state)
    check('L10 接应载具类型正确', g.extraction && g.extraction.type === EXTRACTION_BY_LEVEL[10].type)
    let frames = 0
    while (g.state === 'levelclear' && frames < EXTRACT_TOTAL + 20) { g.update(); frames++ }
    check('L10 接应结束后进入 victory', g.state === 'victory' && g.currentLevel === 10,
      `state=${g.state} level=${g.currentLevel} frames=${frames}`)
    check('L10 过关同样播放庆祝声', levelClearCalled === 1, String(levelClearCalled))
    check('L10 结束后清空接应载具', g.extraction === null)
    g.stop()
  }

  console.log('\n=== D. 全部关卡接应载具渲染 (进场/怠机/撤离三阶段) ===')
  {
    const g = await newGame()
    let allOk = true
    let detail = ''
    for (let lv = 1; lv <= 10; lv++) {
      g.loadLevel(lv, { fresh: true })
      g.bosses = []
      g.enemies = []
      g.player.x = g.level.data.goalX + 10
      g.update()
      if (g.state !== 'levelclear' || !g.extraction) { allOk = false; detail = `L${lv} no extraction`; break }
      if (g.extraction.type !== EXTRACTION_BY_LEVEL[lv].type) { allOk = false; detail = `L${lv} wrong type`; break }
      const renderAt = (label) => {
        try { g.render() } catch (e) { allOk = false; detail = `L${lv} ${label}: ${e.message}` }
      }
      renderAt('approach')
      for (let i = 0; i < EXTRACT_APPROACH; i++) g.update()
      if (g.state === 'levelclear') renderAt('idle')
      for (let i = 0; i < EXTRACT_IDLE + 30; i++) g.update()
      if (g.state === 'levelclear') renderAt('depart')
      if (!allOk) break
      g.loadLevel(lv, { fresh: true }) // 清理当前关状态, 下一轮重新触发
    }
    check('1-10 关接应载具三阶段渲染均无异常', allOk, detail)
    g.stop()
  }

  console.log('\n=== E. Boss 击败爆炸演出更宏大 ===')
  {
    const g = new Game(makeCanvas(1024, 768))
    g.start()
    g.startGame()
    g.godMode = true
    g.loadLevel(9, { fresh: true })
    g.enemies = g.bosses.slice()
    const boss = g.bosses[0]
    g.player.x = boss.spawnX + 120
    g.player.y = 188
    g.player.invuln = 9999
    for (let i = 0; i < 3; i++) g.update()
    const fxBefore = g.bossDeathFx.length
    boss.kill(g.audio)
    g.handleEnemyKilled(boss)
    const queue = g.bossDeathFx.slice()
    check('Boss 击败生成大规模连锁爆炸队列 (≥ 25 个)', queue.length >= 25, String(queue.length))
    const maxRadius = Math.max(...queue.map(f => f.radius || 22))
    check('含终末巨爆 (爆炸半径 ≥ 70px)', maxRadius >= 70, String(maxRadius))
    const uniqueTimers = new Set(queue.map(f => f.timer)).size
    check('爆炸按多阶段错峰触发 (不同延迟 ≥ 20 档)', uniqueTimers >= 20, String(uniqueTimers))
    const early = queue.filter(f => f.timer <= 25).length
    const late = queue.filter(f => f.timer >= 60).length
    check('前段部位起爆 + 后段终末巨爆均有排布', early >= 8 && late >= 2, `${early}/${late}`)
    check('击败瞬间强震屏 + 白光', g.shake >= 20 && g.flash >= 10, `shake=${g.shake} flash=${g.flash}`)
    check('生成 Boss 崩解金属残骸 (≥ 20 片)', g.debris.length >= 20, String(g.debris.length))

    let maxExplosions = 0, maxRadiusSeen = 0, flashSeen = 0, shakeSeen = 0, renderErr = null
    for (let i = 0; i < 90; i++) {
      g.update()
      maxExplosions = Math.max(maxExplosions, g.explosions.length)
      for (const ex of g.explosions) maxRadiusSeen = Math.max(maxRadiusSeen, ex.radius || 0)
      flashSeen = Math.max(flashSeen, g.flash)
      shakeSeen = Math.max(shakeSeen, g.shake)
      if (i % 10 === 0) {
        try { g.render() } catch (e) { renderErr = e.message }
      }
    }
    check('连锁爆炸逐帧触发并清空队列', fxBefore === 0 && g.bossDeathFx.length === 0,
      `fxLeft=${g.bossDeathFx.length}`)
    check('演出期间同屏大型爆炸数量可观 (≥ 12 个)', maxExplosions >= 12, String(maxExplosions))
    check('实际生成终末巨爆 (半径 ≥ 70px)', maxRadiusSeen >= 70, String(maxRadiusSeen))
    check('终末巨爆伴随白光', flashSeen >= 8, String(flashSeen))
    check('连锁殉爆持续强震屏 (≥ 20)', shakeSeen >= 20, String(shakeSeen))
    check('爆炸演出期间渲染无异常', renderErr === null, String(renderErr))
    g.stop()
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-clear] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-clear] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
