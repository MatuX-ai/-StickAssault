#!/usr/bin/env node
// Web 端流程回归 (失败/结算流程 + 1UP + 音频恢复 + 关底精英守卫)
//
// 覆盖:
//   A. 关卡快照: loadLevel 开头保存, 字段完整
//   B. retryLevel: 深拷贝 -> loadLevel -> 覆盖 -> playing
//   C. 防刷分: 同关反复加分->死亡->重试, 分数/命数/武器/1UP 档位恒等于快照
//   D. returnToMenu: 切换菜单 BGM + 释放按键 + state='menu' (raf 不重启)
//   E. 键盘分流: R(重试本关) / M(返回菜单) / Enter(重新开始); Victory 下 R 无效
//   F. 1UP 阶梯 [10000,20000,25000] + 封顶 6
//   G. 音频 resumeMusic 三态: 暂停续播 / 未播起播 / 已在播 no-op
//   H. L1/L2 关底精英守卫: 触发、锁场、总血量条、全灭放行
//
// 用法: node scripts/check-web-flow.mjs

import { installBrowserMock, makeCanvas } from './snapshot/harness.mjs'
import { GAME_WIDTH } from '../src/game/constants.js'

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

const NOOP_AUDIO = new Proxy({}, { get: () => () => {} })

// 最小 Web Audio mock: 让浏览器端走"实时合成"路径 (ctx 存在),
// 而不是资源模式 (ctx=null), 才能验证 resumeMusic 的浏览器端语义。
function installAudioMock() {
  const param = (v) => ({
    value: v,
    setValueAtTime() { return this },
    exponentialRampToValueAtTime() { return this },
    linearRampToValueAtTime() { return this }
  })
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    state: 'running',
    destination: { id: 'destination' },
    resume() { return Promise.resolve() },
    createOscillator() {
      return {
        type: 'square',
        frequency: param(440),
        connect(d) { return d },
        start() {}, stop() {}
      }
    },
    createGain() {
      return { gain: param(1), connect(d) { return d } }
    },
    createBuffer(ch, len) {
      return { getChannelData: () => new Float32Array(len), connect(d) { return d } }
    },
    createBufferSource() {
      return { buffer: null, connect(d) { return d }, start() {}, stop() {} }
    },
    createBiquadFilter() {
      return { type: 'lowpass', frequency: param(1000), Q: param(1), connect(d) { return d } }
    }
  }
  globalThis.window.AudioContext = function () { return ctx }
  globalThis.window.webkitAudioContext = function () { return ctx }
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
  const webAdapter = await import('../src/platform/web.js')
  platform.registerPlatform('web', webAdapter)
  platform.selectPlatform('web')

  const { Game } = await import('../src/game/engine/Game.js')
  const { EXTRA_LIFE_THRESHOLDS, CONTINUES_MAX, WEAPONS, DEFAULT_WEAPON, PLAYER_H, PLAYER_H_CROUCH, PLAYER_H_PRONE } = await import('../src/game/constants.js')

  installAudioMock()

  const mk = () => {
    const g = new Game(makeCanvas(1024, 768))
    g.start()
    return g
  }
  // 模拟按键 (走 Game 的输入状态)
  // 注意: Game.update() 内部第一件事就是 input.beginFrame(), 会用 _prev 计算边沿。
  // 因此这里必须**先**把 _prev 同步为"未按下", 才能让本次 update 识别出按下沿。
  const press = (g, key) => {
    g.input.state[key] = true
    g.input._prev[key] = false
    g.update()
    g.input.state[key] = false
    g.input._prev[key] = false
  }

  console.log('=== A. 关卡快照 ===')
  {
    const g = mk()
    g.startGame()
    check('loadLevel 后存在 levelStartSnapshot', !!g.levelStartSnapshot)
    const s = g.levelStartSnapshot
    check('快照含 level 字段', s.level === 1, String(s.level))
    check('快照含 score', typeof s.score === 'number', String(s.score))
    check('快照含 lives', typeof s.lives === 'number', String(s.lives))
    check('快照含 weapon', typeof s.weapon === 'string', s.weapon)
    check('快照含 continuesLeft', s.continuesLeft === CONTINUES_MAX, String(s.continuesLeft))
    check('快照含 extraLifeIndex', typeof s.extraLifeIndex === 'number', String(s.extraLifeIndex))
    check('快照含 playerX/playerY', typeof s.playerX === 'number' && typeof s.playerY === 'number',
      `${s.playerX},${s.playerY}`)
    check('初始武器为 N', g.player.weapon === DEFAULT_WEAPON, g.player.weapon)
  }

  console.log('\n=== B. retryLevel 流程 ===')
  {
    const g = mk()
    g.startGame()
    const snap = g.levelStartSnapshot
    g.addScore(3000)
    g.player.pickWeapon('L')
    g.continuesLeft = 1
    g.extraLifeIndex = 1
    g.player.lives = 1
    g.retryLevel()
    check('retryLevel 后状态为 playing', g.state === 'playing', g.state)
    check('score 回退到快照', g.score === snap.score, `${g.score} vs ${snap.score}`)
    check('lives 回退到快照', g.player.lives === snap.lives, `${g.player.lives} vs ${snap.lives}`)
    check('extraLifeIndex 回退到快照', g.extraLifeIndex === snap.extraLifeIndex,
      `${g.extraLifeIndex} vs ${snap.extraLifeIndex}`)
    check('continuesLeft 回退到快照 (不刷续关)', g.continuesLeft === snap.continuesLeft,
      `${g.continuesLeft} vs ${snap.continuesLeft}`)
    check('weapon 回退到快照', g.player.weapon === snap.weapon, g.player.weapon)
    const expectedEnemies = g.level.data.enemies.length + g.bosses.length +
      (g.level.data.guards ? g.level.data.guards.enemies.length : 0)
    check('本关敌人与 Boss 已重置', g.enemies.length === expectedEnemies,
      `${g.enemies.length} vs ${expectedEnemies}`)
  }

  console.log('\n=== C. 防刷分: 同关反复失败重试 ===')
  {
    const g = mk()
    g.startGame()
    const snap = { ...g.levelStartSnapshot }
    for (let round = 0; round < 4; round++) {
      g.addScore(5000)
      g.player.pickWeapon('L')
      g.player.lives = 1
      g.player.die(NOOP_AUDIO)
      g.setState('gameover')
      g.retryLevel()
      const ok = g.score === snap.score &&
        g.player.lives === snap.lives &&
        g.extraLifeIndex === snap.extraLifeIndex &&
        g.continuesLeft === snap.continuesLeft &&
        g.player.weapon === snap.weapon
      check(`第 ${round + 1} 轮重试后状态恒等于快照`, ok,
        `score=${g.score} lives=${g.player.lives} idx=${g.extraLifeIndex} weapon=${g.player.weapon}`)
    }
    check('最高分未回退 (仍记录历史最高)', g.highScore >= 5000, String(g.highScore))
    check('最高分恒等于单轮得分 (反复重试不刷高)', g.highScore === 5000, String(g.highScore))
    check('分数未因反复重试而累积', g.score === snap.score, String(g.score))
  }

  console.log('\n=== D. returnToMenu ===')
  {
    const g = mk()
    check('开机菜单态自动播放 BGM', g.state === 'menu' && g.audio.musicTimer !== null,
      `state=${g.state} timer=${g.audio.musicTimer}`)
    g.startGame()
    g.setState('paused')
    const rafBefore = g.rafId
    g.returnToMenu()
    check('state 变为 menu', g.state === 'menu', g.state)
    check('raf 未重启 (句柄不变)', g.rafId === rafBefore, `${rafBefore} -> ${g.rafId}`)
    check('返回菜单后菜单 BGM 在播', g.audio.musicTimer !== null && g.audio.musicPaused === false,
      `timer=${g.audio.musicTimer} paused=${g.audio.musicPaused}`)
    check('按键已释放', g.input.state.left === false && g.input.state.jump === false)

    // 结算态返回菜单
    const g2 = mk()
    g2.startGame()
    g2.setState('gameover')
    const raf2 = g2.rafId
    g2.returnToMenu()
    check('结算态返回菜单后 state=menu', g2.state === 'menu', g2.state)
    check('结算态返回菜单 raf 不重启', g2.rafId === raf2)

    // 菜单态可重新开始
    g.startGame()
    check('菜单态按 Enter 可重新开始', g.state === 'playing', g.state)
    check('重新开始后 score 归零', g.score === 0, String(g.score))
  }

  console.log('\n=== E. 键盘分流 (R / M / Enter) ===')
  {
    const g = mk()
    g.startGame()
    g.setState('gameover')
    press(g, 'retry')
    check('gameover 下按 R 续关 (回到 playing)', g.state === 'playing', g.state)
    check('续关消耗 1 次', g.continuesLeft === CONTINUES_MAX - 1, String(g.continuesLeft))

    const g2 = mk()
    g2.startGame()
    g2.setState('gameover')
    press(g2, 'menu')
    check('gameover 下按 M 返回菜单', g2.state === 'menu', g2.state)

    const g3 = mk()
    g3.startGame()
    g3.setState('gameover')
    press(g3, 'start')
    check('gameover 下按 Enter 重新开始', g3.state === 'playing', g3.state)
    check('重新开始后回到第 1 关', g3.currentLevel === 1, String(g3.currentLevel))

    // Victory: R 无效
    const g4 = mk()
    g4.startGame()
    g4.setState('victory')
    press(g4, 'retry')
    check('victory 下按 R 无效 (仍为 victory)', g4.state === 'victory', g4.state)

    // 暂停: M 返回菜单, Enter 继续
    const g5 = mk()
    g5.startGame()
    g5.setState('paused')
    press(g5, 'menu')
    check('paused 下按 M 返回菜单', g5.state === 'menu', g5.state)

    const g6 = mk()
    g6.startGame()
    g6.setState('paused')
    press(g6, 'start')
    check('paused 下按 Enter 继续游戏', g6.state === 'playing', g6.state)
  }

  console.log('\n=== F. 原版 1UP 7 档阶梯 (无命数封顶) ===')
  {
    const expected = [20000, 40000, 80000, 120000, 150000, 170000, 200000]
    check('阈值配置 = 原版 7 档', JSON.stringify(EXTRA_LIFE_THRESHOLDS) === JSON.stringify(expected),
      JSON.stringify(EXTRA_LIFE_THRESHOLDS))
    const g = mk()
    g.startGame()
    const livesAt = (t) => {
      g.score = 0; g.extraLifeIndex = 0; g.player.lives = 3
      g.addScore(t)
      return g.player.lives
    }
    check('19999 分不奖命', livesAt(19999) === 3, String(livesAt(19999)))
    for (let i = 0; i < expected.length; i++) {
      check(`${expected[i]} 分 → ${3 + i + 1} 命`, livesAt(expected[i]) === 3 + i + 1,
        String(livesAt(expected[i])))
    }
    check('单档只奖一命 (非每 N 分固定奖命)', livesAt(39999) === 4, String(livesAt(39999)))
  }

  console.log('\n=== F2. 每打过三关送一条命 ===')
  {
    const g = mk()
    g.startGame()
    g.godMode = true
    g.loadLevel(1, { fresh: true })
    let lives = g.player.lives
    check('开局初始 3 命', lives === 3, String(lives))
    for (let lv = 1; lv <= 6; lv++) {
      g.bosses = []
      g.enemies = []
      g.player.x = g.level.data.goalX + 10
      g.update()
      const expectBonus = lv % 3 === 0
      const expectLives = lives + (expectBonus ? 1 : 0)
      check(`第 ${lv} 关过关${expectBonus ? '送 1 命' : '不送命'}`,
        g.player.lives === expectLives && g.levelClearBonus === expectBonus,
        `lives=${g.player.lives} bonus=${g.levelClearBonus}`)
      lives = g.player.lives
      if (lv < 6) {
        g.levelClearTimer = 1
        g.update()
        check(`第 ${lv} 关过渡到第 ${lv + 1} 关后命数保留 (${lives})`,
          g.currentLevel === lv + 1 && g.player.lives === lives,
          `level=${g.currentLevel} lives=${g.player.lives}`)
      }
    }
    check('6 关累计送 2 命 (3 -> 5)', lives === 5, String(lives))
    g.stop()
  }

  console.log('\n=== G. 音频 resumeMusic 三态 ===')
  {
    const g = mk()
    g.startGame()
    const a = g.audio
    check('游戏开始后 BGM 在播', a.musicTimer !== null, String(a.musicTimer))

    // 已在播 -> no-op (不叠加新音序)
    const timerBefore = a.musicTimer
    a.resumeMusic()
    check('已在播时 resumeMusic 为 no-op (定时器不变)', a.musicTimer === timerBefore,
      `${timerBefore} -> ${a.musicTimer}`)

    // 暂停 -> 续播
    a.pauseMusic()
    check('pauseMusic 后定时器清空', a.musicTimer === null)
    check('pauseMusic 置暂停标记', a.musicPaused === true)
    a.resumeMusic()
    check('resumeMusic 后 BGM 恢复', a.musicTimer !== null)
    check('resumeMusic 清除暂停标记', a.musicPaused === false)

    // 未播但应起播
    a.stopMusic()
    check('stopMusic 后定时器为空', a.musicTimer === null)
    a.resumeMusic()
    check('未播时 resumeMusic 会起播', a.musicTimer !== null)

    // 音乐开关关闭时不启动
    a.stopMusic()
    a.musicEnabled = false
    a.resumeMusic()
    check('musicEnabled=false 时 resumeMusic 不启动', a.musicTimer === null)
    a.musicEnabled = true

    // 结算态不误起
    a.stopMusic()
    g.setState('victory')
    g.resume()
    check('结算态 resume 不起 BGM', a.musicTimer === null, String(a.musicTimer))

    // 浏览器自动播放策略: 上下文 suspended 时只标记待播, 解锁后自动起播
    const gc = mk()
    const ac = gc.audio
    ac.stopMusic()
    ac.ctx.state = 'suspended'
    ac.startMusic()
    check('音频未解锁时不提前排音序 (无叠音)',
      ac.musicTimer === null && ac.musicPending === true,
      `timer=${ac.musicTimer} pending=${ac.musicPending}`)
    ac.ctx.state = 'running'
    ac.onAudioUnlocked()
    check('音频解锁后待播 BGM 自动起播',
      ac.musicTimer !== null && ac.musicPending === false,
      `timer=${ac.musicTimer} pending=${ac.musicPending}`)
    gc.stop()
  }

  console.log('\n=== H. 10 关与多部位 Boss ===')
  {
    const g = mk()
    g.startGame()
    check('总关卡数为 10', g.totalLevels === 10, String(g.totalLevels))
    for (let lv = 1; lv <= 10; lv++) {
      g.loadLevel(lv, { fresh: true })
      check(`L${lv} 存在 Boss 配置`, g.bosses.length > 0 && g.bosses.every(b => b.parts.length > 0),
        `bosses=${g.bosses.length}`)
      check(`L${lv} 存在检查点`, g.level.data.checkpoints.length >= 2,
        String(g.level.data.checkpoints.length))
    }
    g.loadLevel(9, { fresh: true })
    check('L9 主题为太空基地 (spacebase)', g.level.theme === 'spacebase', g.level.theme)
    g.loadLevel(10, { fresh: true })
    check('L10 主题为地下军事基地 (underground)', g.level.theme === 'underground', g.level.theme)
    check('L9/L10 为最终两关 (第 10 关为最终胜利关)', g.totalLevels === 10)

    // Boss HP 公式验证 (第 6 关平衡后 45+6*GUN, 第 8 关原版 55+16F+16G / 4+2F+G / 24+2F+2G)
    g.loadLevel(6, { fresh: true })
    g.player.weapon = 'S' // GUN=4
    g.player.x = g.bosses[0].spawnX - 200
    g.update()
    check('L6 Boss HP = 45+6*GUN (S: 69)', g.bosses[0].hp === 69 && g.bosses[0].maxHp === 69,
      `${g.bosses[0].hp}/${g.bosses[0].maxHp}`)

    g.finished = 1
    g.loadLevel(8, { fresh: true })
    g.player.weapon = 'L' // GUN=2
    g.player.x = g.bosses[0].spawnX - 200
    g.update()
    const ga = g.bosses[0], gem = g.bosses[1]
    check('L8 加瓦本体 HP = 55+16F+16G (F=1,G=2 → 103)', ga.part('body').hp === 103,
      String(ga.part('body').hp))
    check('L8 荚舱 HP = 24+2F+2G (→ 30)', ga.part('podL').hp === 30 && ga.part('podR').hp === 30,
      `${ga.part('podL').hp}/${ga.part('podR').hp}`)
    check('L8 嘴部 HP = 4+2F+G (→ 8)', ga.part('mouth').hp === 8, String(ga.part('mouth').hp))
    ga.kill(g.audio) // 中 Boss 开墙后最终 Boss 才可激活
    g.player.x = gem.spawnX - 200
    g.update()
    check('L8 最终 Boss 核心 HP = 55+16F+16G (→ 103)', gem.part('core').hp === 103,
      String(gem.part('core').hp))
    check('L8 中 Boss + 最终 Boss 双 Boss', g.bosses.length === 2)

    // 弱点顺序 + 每帧 1 伤上限
    g.loadLevel(1, { fresh: true })
    g.player.x = g.bosses[0].spawnX - 200
    g.update()
    const b = g.bosses[0]
    check('L1 Boss 激活后血条显示', g.activeBoss === b)
    const topHp = b.part('top').hp
    const hit = (frame) => b.takeHit(1, g.audio, frame, () => true)
    check('同帧多弹对 Boss 最多扣 1 HP', hit(1000) && !hit(1000) && b.part('top').hp === topHp - 1,
      String(b.part('top').hp))
    check('顶兵未破时炮不可击打', !b.part('cannon').vulnerable)
    let f = 1001
    while (b.alive && f < 1200) { f++; hit(f) }
    check('按弱点顺序可击破全部部位并过关', !b.alive)
    g.player.x = g.level.data.goalX + 10
    g.update()
    check('Boss 全灭后放行过关', g.state === 'levelclear', g.state)
    g.stop()
  }

  console.log('\n=== I. 武器上限 / 无手动切枪 / 死亡回 N ===')
  {
    const g = mk()
    g.startGame()
    g.godMode = true
    g.input.state.shoot = true
    for (const key of Object.keys(WEAPONS)) {
      g.player.weapon = key
      g.bullets = []
      for (let i = 0; i < 60; i++) g.update()
      const active = g.bullets.filter(b => b.fromPlayer).length
      check(`${key} 同屏弹数不超过上限 ${WEAPONS[key].maxBullets}`,
        active <= WEAPONS[key].maxBullets, `${active}/${WEAPONS[key].maxBullets}`)
    }
    g.player.pickWeapon('S')
    g.input.state.swap = true
    g.input._prev.swap = false
    g.update()
    check('无手动切枪 (S 保持不变)', g.player.weapon === 'S', g.player.weapon)
    g.player.die(NOOP_AUDIO)
    for (let i = 0; i < 92; i++) g.update()
    check('死亡复活保留已获得武器 S', g.player.weapon === 'S', g.player.weapon)
    g.stop()
  }

  console.log('\n=== J. 检查点与有限续关 ===')
  {
    const g = mk()
    g.startGame()
    for (let i = 0; i < 25; i++) g.update() // 跳过第一关直升机空降开场
    const cp = g.level.data.checkpoints[0]
    g.player.x = cp.x + 10
    g.update()
    check('推进后记录检查点', g.checkpoint.x === cp.x && g.checkpoint.index === 0,
      `${g.checkpoint.x},${g.checkpoint.index}`)
    g.player.pickWeapon('S')
    g.player.die(NOOP_AUDIO)
    for (let i = 0; i < 92; i++) g.update()
    check('死亡从检查点复活', g.player.x === cp.x, `${g.player.x} vs ${cp.x}`)
    check('检查点复活保留已获得武器 S', g.player.weapon === 'S', g.player.weapon)

    g.player.lives = 1
    g.player.die(NOOP_AUDIO)
    for (let i = 0; i < 92; i++) g.update()
    check('命耗尽进入 gameover', g.state === 'gameover', g.state)
    g.continueGame()
    check('续关从检查点重开', g.state === 'playing' && g.player.x === cp.x,
      `${g.state},${g.player.x}`)
    check('续关扣 1 次并恢复 3 命', g.continuesLeft === CONTINUES_MAX - 1 && g.player.lives === 3,
      `${g.continuesLeft},${g.player.lives}`)
    check('续关后武器为 N', g.player.weapon === 'N', g.player.weapon)
    g.stop()
  }

  console.log('\n=== K. 稀有 Falcon 清屏 (对机械低伤) ===')
  {
    const g = mk()
    g.startGame()
    g.player.weapon = 'S'
    const mech = g.enemies.find(e => e.type === 'mech') || g.enemies.find(e => e.type === 'turret')
    const mechHpBefore = mech ? mech.hp : null
    g.triggerFalcon()
    check('Falcon 不改变当前武器', g.player.weapon === 'S', g.player.weapon)
    check('Falcon 清掉普通敌人', !g.enemies.some(e => e.alive && e.type === 'soldier'))
    if (mech) check('Falcon 对机械仅 1 点伤害', mech.hp === mechHpBefore - 1 || !mech.alive,
      `${mechHpBefore} -> ${mech.hp}`)
    g.stop()
  }

  console.log('\n=== L. 验收回归: 检查点存活 / 全关渲染 / Boss 门禁与朝向 ===')
  {
    const g = mk()
    g.startGame()
    g.godMode = true
    for (let lv = 1; lv <= 10; lv++) {
      g.loadLevel(lv, { fresh: true })
      const cps = g.level.data.checkpoints
      for (let i = 0; i < cps.length; i++) {
        const cp = cps[i]
        g.player.lives = 3
        g.player.x = cp.x; g.player.y = cp.y
        g.checkpoint = { level: lv, x: cp.x, y: cp.y, index: i }
        g.player.die(NOOP_AUDIO)
        for (let f = 0; f < 95; f++) g.update()
        const livesAfterRespawn = g.player.lives
        for (let f = 0; f < 150; f++) g.update()
        check(`L${lv} 检查点 ${i + 1} 复活后不坠落连死`, g.player.alive && g.player.lives === livesAfterRespawn,
          `alive=${g.player.alive} lives=${livesAfterRespawn}->${g.player.lives} y=${g.player.y.toFixed(1)}`)
      }
      g.loadLevel(lv, { fresh: true })
      g.player.x = g.bosses[0].spawnX - 200
      g.update()
      let renderErr = null
      try { g.render() } catch (e) { renderErr = e.message }
      check(`L${lv} Boss 激活后可正常渲染`, renderErr === null, String(renderErr))
    }

    // 第 8 关: 中 Boss 加瓦未败前最终 Boss 不激活
    g.loadLevel(8, { fresh: true })
    const [ga, gb] = g.bosses
    g.player.x = ga.arenaX - 10
    for (let i = 0; i < 40; i++) { g.player.x = ga.arenaX - 10; g.update() }
    check('L8 中 Boss 存活时最终 Boss 不激活', ga.activated && !gb.activated,
      `8a=${ga.activated},8b=${gb.activated}`)
    ga.kill(g.audio)
    g.update()
    check('L8 中 Boss 击败后最终 Boss 激活', gb.activated)

    // 第 6 关: 初始正面装甲朝左、背心在右 (绕背)
    g.loadLevel(6, { fresh: true })
    const b6 = g.bosses[0]
    g.player.x = b6.spawnX - 100
    g.update()
    check('L6 Boss 初始朝向正面装甲在左、背心在右',
      b6.part('armor').x < b6.part('back').x,
      `armor=${b6.part('armor').x}, back=${b6.part('back').x}`)
    g.stop()
  }

  console.log('\n=== L2. 下蹲/卧倒 两段式姿态 ===')
  {
    const g = mk()
    g.startGame()
    g.godMode = true
    const p = g.player
    // 落到地面
    for (let i = 0; i < 120 && !p.onGround; i++) g.update()
    check('玩家站在地面', p.onGround === true)

    g.input.state.down = true
    g.input._prev.down = false
    g.update()
    g.input.state.down = false
    g.input._prev.down = false
    check('轻按 ↓ 进入下蹲 (非卧倒)', p.state === 'crouch' && p.prone === false,
      `state=${p.state} prone=${p.prone}`)
    check('下蹲碰撞盒变矮', p.h === PLAYER_H_CROUCH, String(p.h))

    // 持续按住 ↓ -> 卧倒
    for (let i = 0; i < 30; i++) {
      g.input.state.down = true
      g.update()
    }
    g.input.state.down = false
    g.input._prev.down = false
    check('长按 ↓ 切换为卧倒', p.state === 'prone' && p.prone === true,
      `state=${p.state} prone=${p.prone}`)
    check('卧倒碰撞盒更矮', p.h === PLAYER_H_PRONE, String(p.h))

    // 松开 -> 恢复站立
    g.update()
    check('松开 ↓ 恢复站立', p.state === 'stand' && p.h === PLAYER_H,
      `state=${p.state} h=${p.h}`)
    g.stop()
  }

  console.log('\n=== K. P0/P1 平衡调整固化 ===')
  {
    const g = mk()
    g.startGame()
    // L3 敌人密度 (再次加密: 逐关递增, 以蛙兵班组为主)
    g.startAtLevel(3)
    const perScreen = {}
    for (const e of g.level.data.enemies) {
      const s = Math.floor(e.x / GAME_WIDTH)
      perScreen[s] = (perScreen[s] || 0) + 1
    }
    const maxDensity = Math.max(...Object.values(perScreen))
    const frogCount = g.level.data.enemies.filter(e => e.type === 'frogman').length
    check(`L3 预置敌人总数 ${g.level.data.enemies.length} 处于规划区间 36-46`,
      g.level.data.enemies.length >= 36 && g.level.data.enemies.length <= 46,
      String(g.level.data.enemies.length))
    check(`L3 每屏敌人最多 ${maxDensity} ≤ 14`, maxDensity <= 14, JSON.stringify(perScreen))
    check(`L3 水下步兵(青蛙兵) ${frogCount} ≥ 24`, frogCount >= 24, String(frogCount))

    // Boss HP 曲线平顺: L6 45, L7 27
    g.startAtLevel(6)
    check('L6 Boss HP = 45 (原 64)', g.bosses[0].maxHp === 45, `${g.bosses[0].maxHp}`)
    g.startAtLevel(7)
    check('L7 Boss HP = 27 (原 18)', g.bosses[0].maxHp === 27, `${g.bosses[0].maxHp}`)

    // 首关首个 M 补给舱从空中掠过 (魂斗罗式), 击落后掉落武器道具
    g.startAtLevel(1)
    const pod = g.supplyPods.find(p => p.letter === 'M')
    check('首关首个 M 补给舱在空中飞行 (baseY < 190)', !!pod && pod.baseY < 190, String(pod && pod.baseY))
    check('首关生成空中 M 补给舱', !!pod && g.powerUps.length === 0, `pods=${g.supplyPods.length}`)
    g.input.state.right = true
    g.input.state.shoot = true
    let shotDown = false
    for (let i = 0; i < 180; i++) {
      g.update()
      if (!pod.alive) { shotDown = true; break }
    }
    check('一路向右 + 射击可击落首个 M 补给舱', shotDown, shotDown ? '' : '舱体仍存活')
    const drop = g.powerUps.find(p => p.letter === 'M')
    check('击落补给舱后掉落 M 武器道具', !!drop, `powerUps=${g.powerUps.length}`)
    check('掉落武器道具留存时间 ≥ 30 秒 (1800 帧)', !!drop && drop.life > 1700, String(drop && drop.life))
    // 拾取掉落的 M 道具 (站到道具位置即可拾取)
    let picked = false
    if (drop) {
      for (let i = 0; i < 60; i++) {
        g.input.state.right = false
        g.input.state.shoot = false
        g.update()
        if (drop.onGround) break
      }
      g.player.x = drop.x
      g.player.y = drop.y
      g.player.vx = 0
      g.player.vy = 0
      g.update()
      picked = g.player.weapon === 'M'
    }
    check('拾取掉落的 M 道具后切换为机枪', picked && g.player.weapon === 'M', g.player.weapon)
    g.stop()
  }

  console.log('\n=== Z. Service Worker 缓存版本 (发布后用户必须拿到新代码) ===')
  {
    // 构建产物一致性: index.html 引用的 bundle 必须真实存在。
    // 若引用了已删除的旧 bundle, 浏览器会报
    // "Failed to load module script: ... MIME type of text/html" (服务器回退到 index.html)。
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
    const distDir = path.join(root, 'dist')
    const htmlPath = path.join(distDir, 'index.html')
    if (fs.existsSync(htmlPath)) {
      const html = fs.readFileSync(htmlPath, 'utf-8')
      const refs = [...html.matchAll(/assets\/[A-Za-z0-9_.-]+\.(?:js|css)/g)].map(m => m[0])
      check('dist/index.html 引用了构建产物', refs.length > 0, refs.join(','))
      for (const ref of refs) {
        check(`dist/${ref} 存在 (无悬空引用)`, fs.existsSync(path.join(distDir, ref)), ref)
      }
      // dist/assets 下不应残留未被 index.html 引用的旧 bundle (发布后旧 SW 可能命中)
      const assetsDir = path.join(distDir, 'assets')
      if (fs.existsSync(assetsDir)) {
        const stale = fs.readdirSync(assetsDir).filter(f => !refs.includes('assets/' + f))
        check('dist/assets 无未引用残留文件', stale.length === 0, stale.join(','))
      }
    }
  }
  {
    // 背景: 曾出现"接应载具声浪改完完全听不到" —— 根因是浏览器仍由旧 SW 控制,
    // 从旧缓存取到几周前的 bundle, 里面根本没有 startVehicle 方法。
    // 修复: 构建时自动注入唯一版本号 => sw.js 内容必变 => 浏览器必定更新 SW。
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
    const tpl = fs.readFileSync(path.join(root, 'public/sw.js'), 'utf-8')
    check('public/sw.js 含 __SW_CACHE_NAME__ 占位符 (模板不写死版本号)',
      tpl.includes("'__SW_CACHE_NAME__'"))
    check('public/sw.js 的缓存名不写死版本号 (否则发布后 SW 不更新)',
      !/CACHE_NAME\s*=\s*'stick-assault-v\d+'/.test(tpl),
      (tpl.match(/CACHE_NAME\s*=\s*'[^']+'/) || [])[0])
    // 构建脚本必须在产出 dist/sw.js 时注入唯一版本号
    const viteCfg = fs.readFileSync(path.join(root, 'vite.config.js'), 'utf-8')
    check('vite.config.js 含 SW 版本注入插件 (closeBundle 写 dist/sw.js)',
      viteCfg.includes('sw-cache-version') && viteCfg.includes('dist/sw.js'))
    // 产物 (若已构建) 必须是真实版本号而非占位符
    const distSw = path.join(root, 'dist/sw.js')
    if (fs.existsSync(distSw)) {
      const code = fs.readFileSync(distSw, 'utf-8')
      const m = code.match(/CACHE_NAME\s*=\s*'([^']+)'/)
      check('dist/sw.js 已注入具体版本号 (非占位符)',
        !!m && m[1] !== '__SW_CACHE_NAME__', m ? m[1] : '未找到')
      // 带内容哈希的 JS/CSS 不得被缓存 (否则旧 bundle 会命中)
      check('SW 不缓存带哈希的 JS/CSS (避免旧 bundle 命中)',
        code.includes('isHtml') && code.includes('isHtml) {'),
        'SW 缓存条件未按 isHtml 限定')
    }
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[web-flow] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[web-flow] 全部通过')
  // BGM 音序使用递归 setTimeout, 会让 Node 事件循环一直存活 —— 主动退出
  process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
