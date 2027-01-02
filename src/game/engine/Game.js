import {
  GAME_WIDTH, GAME_HEIGHT, TILE, COLORS, INVULN_FRAMES, WEAPONS, DEFAULT_WEAPON,
  FALCON_LETTER, FALCON_MECH_DAMAGE, EXTRA_LIFE_THRESHOLDS, CONTINUES_MAX,
  LEVEL_CLEAR_LIFE_INTERVAL, KILLS_PER_EXTRA_LIFE,
  COMBO_TIMEOUT_FRAMES, COMBO_MULT_STEP, COMBO_MULT_MAX, COMBO_FLASH_FRAMES,
  PLAYER_MAX_HP, CRATE_MAX_HP,
  GRENADE_RADIUS, GRENADE_DAMAGE
} from '../constants.js'
import platform from '../../platform/index.js'
import { Input } from './Input.js'
import { AudioSystem } from './Audio.js'
import { Camera } from './Camera.js'
import { Level } from './Level.js'
import { Player } from '../entities/Player.js'
import { Enemy, isHeavyVehicleType } from '../entities/Enemy.js'
import { Boss } from '../entities/Boss.js'
import { Bullet } from '../entities/Bullet.js'
import { PowerUp } from '../entities/PowerUp.js'
import { SupplyPod } from '../entities/SupplyPod.js'
import { Explosion } from '../entities/Explosion.js'
import { drawBubble, drawHelicopter, initSprites } from './Sprites.js'
import { getSkyColor } from './Biomes.js'
import { CanvasUI } from './CanvasUI.js'
import {
  createExtraction, updateExtraction, drawExtraction, EXTRACT_TOTAL
} from './Extraction.js'

// 子弹"同屏"判定时额外放宽的边界 (像素): 屏幕外的子弹刚飞出时仍算占位
const BULLET_SCREEN_MARGIN = 32

// 主游戏控制器
export class Game {
  constructor(canvas, callbacks = {}) {
    // canvas 可以是 platform.createCanvas 返回的 { canvas, ctx }，也可以是原生 canvas 元素
    const surface = platform.createCanvas(GAME_WIDTH, GAME_HEIGHT, canvas?.canvas || canvas)
    this.canvas = surface.canvas
    this.ctx = surface.ctx
    this.callbacks = callbacks // onStateChange, onScoreChange 等

    this.input = new Input()
    this.ui = new CanvasUI()
    this.input.onPointer = (type, e) => this.ui.handlePointer(type, e, this)
    this.audio = new AudioSystem()

    this.state = 'menu' // menu | playing | paused | gameover | victory | levelclear
    this.score = 0
    this.highScore = this.loadHighScore()
    this.extraLifeIndex = 0 // 已触发的 1UP 阶梯序号 (对应 EXTRA_LIFE_THRESHOLDS)
    this.levelClearBonus = false // 本次过关是否触发了通关奖命 (供过关面板显示)
    this.totalKills = 0 // 累计击杀数 (跨关累计, 每满 KILLS_PER_EXTRA_LIFE 奖 1 命)
    this.killLifeIndex = 0 // 已触发的击杀奖命次数
    this.frame = 0
    this.running = false
    this.lastTime = 0
    this.rafId = null
    this.accumulator = 0
    this.fixedDt = 1000 / 60

    this.player = null
    this.enemies = []
    this.bullets = []
    this.powerUps = []
    this.supplyPods = [] // 魂斗罗式空中武器补给舱 (击落后掉落 PowerUp)
    this.explosions = []
    this.bossDeathFx = [] // Boss 死亡连锁爆炸队列 (纯演出, 不阻塞过关判定)
    this.extraction = null // 过关接应载具 (levelclear 过渡期间演出)
    this.debris = [] // 弹药箱炸裂后的木屑碎片
    this.level = null
    this.camera = null

    this.shake = 0
    this.flash = 0 // Falcon 清屏白光特效帧数
    this.damageFlash = 0 // 受击方向红闪剩余帧数
    this.damageFlashDir = 0 // 来伤方向: -1 左 / +1 右 / 0 双侧
    this.currentLevel = 1 // 当前关卡编号
    this.totalLevels = 10 // 总关卡数 (原版 8 关 + 追加 第 9 关太空基地 / 第 10 关地下军事基地)
    this.levelClearTimer = 0 // 关卡过渡计时器
    this.bubbles = [] // 水下气泡粒子
    this.godMode = false // 调试用无敌模式
    this.playerVariant = 'red' // 玩家配色: 'red' (1P) | 'blue' (2P)
    this.continuesLeft = CONTINUES_MAX // 剩余续关次数 (街机基线 3 次)
    this.finished = 0 // 周目数 (原版 FINISHED 变量, 影响第 8 关 Boss HP)
    this.checkpoint = { level: 1, x: 0, y: 0, index: -1 } // 最近通过的检查点
    this.bosses = []
    this.activeBoss = null
    // 击杀连击 Combo (仅内存, 不进 levelStartSnapshot; 重试/死亡清零)
    this.combo = 0
    this.comboTimer = 0
    this.comboFlash = 0
    this.comboBest = 0
    // 第一关开场直升机空降演出 (仅新开局, 不改变核心物理)
    this.intro = null
  }

  // === 击杀连击 Combo ===
  resetCombo() {
    this.combo = 0
    this.comboTimer = 0
    this.comboFlash = 0
  }

  // 连击得分倍率: 1 连 x1, 每多 1 连 +0.1, 上限 x2
  getComboMultiplier() {
    return Math.min(COMBO_MULT_MAX, 1 + Math.max(0, this.combo - 1) * COMBO_MULT_STEP)
  }

  // 仅由 handleEnemyKilled 调用 (击杀计数, 命中不计数)
  registerKill() {
    this.combo++
    this.comboTimer = COMBO_TIMEOUT_FRAMES
    this.comboFlash = COMBO_FLASH_FRAMES
    if (this.combo > this.comboBest) this.comboBest = this.combo
    // 击杀奖命: 累计击杀每满 KILLS_PER_EXTRA_LIFE (100) 个加 1 条命
    this.totalKills++
    const killLives = Math.floor(this.totalKills / KILLS_PER_EXTRA_LIFE)
    while (this.player && this.killLifeIndex < killLives) {
      this.killLifeIndex++
      this.player.lives++
      this.audio.powerUp()
      this.audio.voice('extraLife') // "哇哈，加命，加命"
    }
    // 连击升级升调短音 (复用现有 tone 原语, 不新增资源)
    if (this.audio && this.audio.ctx) {
      const freq = 440 + Math.min(this.combo, 10) * 55
      this.audio.tone(freq, 0.05, 'square', 0.12)
    }
    this.emit()
  }

  // 最高分持久化 (经 platform 抽象, web 落 localStorage, 小游戏端空实现)
  loadHighScore() {
    try {
      const raw = platform.getStorage('stick-assault.highscore')
      const n = parseInt(raw, 10)
      return Number.isFinite(n) && n > 0 ? n : 0
    } catch (e) {
      return 0
    }
  }

  saveHighScore() {
    try {
      platform.setStorage('stick-assault.highscore', this.highScore)
    } catch (e) {
      // 存储不可用时静默降级
    }
  }

  // 统一加分入口: 同步最高分与原版 1UP 阶梯 (无命数封顶)
  // 原版阈值: 20000 / 40000 / 80000 / 120000 / 150000 / 170000 / 200000
  addScore(points) {
    this.score += points
    if (this.score > this.highScore) {
      this.highScore = this.score
      this.saveHighScore()
    }
    while (this.player && this.extraLifeIndex < EXTRA_LIFE_THRESHOLDS.length &&
           this.score >= EXTRA_LIFE_THRESHOLDS[this.extraLifeIndex]) {
      this.extraLifeIndex++
      this.player.lives++
      this.audio.powerUp()
      this.audio.voice('extraLife') // 1UP 奖命: "哇哈，加命，加命"
    }
    this.emit()
  }

  start() {
    initSprites()
    this.input.attach()
    this.audio.init()
    // 开机/标题画面即播放燃向 BGM (浏览器未解锁音频时由 AudioSystem 延迟到首次手势后起播)
    if (this.state === 'menu') this.audio.startMusic()
    this.running = true
    this.lastTime = platform.now()
    this.accumulator = 0
    this.rafId = platform.raf(this.loop)
  }

  stop() {
    this.running = false
    if (this.rafId != null) {
      platform.cancelRaf(this.rafId)
      this.rafId = null
    }
    this.input.detach()
    this.audio.stopMusic()
    this.audio.stopVehicle()
  }

  // 生命周期暂停 (onHide): 停 raf + 释放按键 + 暂停 BGM, 但保留游戏进度
  // BGM 采用"暂停"而非"停止": 小游戏端恢复时可直接续播, 浏览器端为 no-op。
  pause() {
    if (!this.running) return
    this.running = false
    if (this.rafId != null) {
      platform.cancelRaf(this.rafId)
      this.rafId = null
    }
    this.input.releaseAll()
    this.audio.pauseMusic()
    // 过关接应载具循环声在后台静音 (回到前台后 levelclear 逐帧音量会恢复)
    if (this.extraction) this.audio.setVehicleLevel(0)
  }

  // 生命周期恢复 (onShow): 复位计时器避免时间跳变, 重启 raf, 恢复 BGM
  resume() {
    if (this.running) return
    this.running = true
    this.lastTime = platform.now()
    this.accumulator = 0
    this.rafId = platform.raf(this.loop)
    // 游戏进行中或菜单态恢复 BGM (结算/暂停态不误起)
    if (this.state === 'playing' || this.state === 'menu') this.audio.resumeMusic()
  }

  // 由 Vue 触发: 开始游戏 (从头开始, 第一关)
  startGame(opts = {}) {
    this.audio.init()
    this.audio.resume()
    this.score = 0
    this.extraLifeIndex = 0
    this.totalKills = 0
    this.killLifeIndex = 0
    this.frame = 0
    this.currentLevel = 1
    this.finished = opts.finished != null ? opts.finished : 0
    this.continuesLeft = CONTINUES_MAX
    this.loadLevel(1, { fresh: true, introDrop: true })
  }

  // 调试用: 直接跳到指定关卡 (通过 URL 参数 ?level=N 触发)
  startAtLevel(levelNum) {
    this.audio.init()
    this.audio.resume()
    this.score = 0
    this.extraLifeIndex = 0
    this.totalKills = 0
    this.killLifeIndex = 0
    this.frame = 0
    this.continuesLeft = CONTINUES_MAX
    this.loadLevel(levelNum, { fresh: true })
  }

  // 玩家配色变体: 'red' (1P 默认) | 'blue' (2P)
  // 只切换头带颜色, 不影响任何碰撞/物理/AI/射击逻辑。
  // 供 ?p2=1 调试参数与调试开关调用。
  setPlayerVariant(variant) {
    const v = variant === 'blue' ? 'blue' : 'red'
    this.playerVariant = v
    if (this.player) this.player.variant = v
    return v
  }

  togglePlayerVariant() {
    return this.setPlayerVariant(this.playerVariant === 'blue' ? 'red' : 'blue')
  }

  // 加载指定关卡 (保留分数和生命用于关卡切换)
  loadLevel(levelNum, opts = {}) {
    // 上一关接应载具循环声/实体立即收尾 (切关或重试时不能残留)
    if (this.extraction) {
      this.extraction = null
      this.audio.stopVehicle()
    }
    this.currentLevel = levelNum
    this.frame = 0
    this.levelClearTimer = 0
    this.levelClearBonus = false
    this.level = Level.createLevel(levelNum)
    // 保存"进入本关"快照: 必须在玩家状态被改写之前, 但要在本关 level 构建之后
    this.saveLevelSnapshot()
    this.camera = new Camera(this.level.width)
    this.enemies = this.level.data.enemies.map(e => {
      const en = new Enemy(e.x, e.y, e.type, e.opts)
      // 炮台等固定敌人按脚下实际地形贴地 (配置 y 按标准地面写, 遇沙丘/高地会陷进土里)
      en.snapToGround(this.level)
      return en
    })
    // 多部位 Boss (按原版公式在激活时计算 HP)
    const gun = (opts.fresh || !this.player) ? WEAPONS[DEFAULT_WEAPON].gun : this.player.weaponGun
    this.bosses = (this.level.data.bosses || []).map(b =>
      new Boss(b.stageId, b.x, b.y, { finished: this.finished, gun })
    )
    // 第 8 关: 中 Boss 加瓦未败前, 最终 Boss 不激活/不开火 (先中 Boss 开墙)
    const midBoss = this.bosses.find(b => b.stageId === '8a')
    if (midBoss) {
      for (const b of this.bosses) if (b.stageId === '8b') b.gate = midBoss
    }
    this.enemies.push(...this.bosses)
    this.activeBoss = null
    // 兼容旧的关底守卫配置 (若有)
    const guardCfg = this.level.data.guards || null
    this.guardCfg = guardCfg
    this.guardTriggerX = guardCfg ? guardCfg.triggerX : Infinity
    this.guardsTriggered = !guardCfg
    this.guardsCleared = !guardCfg
    this.guardsTotalHp = 0
    this.guardsTotal = 0
    if (guardCfg) {
      for (const g of guardCfg.enemies) {
        const e = new Enemy(g.x, g.y, g.type, g.opts)
        e.snapToGround(this.level)
        e.isGuard = true
        this.enemies.push(e)
        this.guardsTotal++
        this.guardsTotalHp += e.maxHp
      }
    }
    // 屏幕内增援: 关卡配置 reinforcements, 玩家推进到 triggerX 后在屏幕外刷出
    // delay 为触发后延迟帧数, 同一触发点可错开刷出一整队士兵
    this.reinforcements = (this.level.data.reinforcements || []).map(r => ({
      ...r, spawned: false, triggered: false, spawnTimer: r.delay || 0
    }))
    // 武器补给改为魂斗罗式空中补给舱: 从配置点上方空域掠过, 击落后掉落对应武器道具
    this.supplyPods = (this.level.data.powerUps || []).map(p =>
      new SupplyPod(p.x, p.y, p.letter)
    )
    this.powerUps = []
    this.bullets = []
    this.explosions = []
    this.bossDeathFx = []
    this.debris = []
    this.bubbles = []
    this.damageFlash = 0
    this.damageFlashDir = 0
    const ps = this.level.data.playerStart
    const prevLives = (opts.fresh || !this.player) ? 3 : this.player.lives
    const prevWeapon = (opts.fresh || !this.player) ? DEFAULT_WEAPON : this.player.weapon
    this.player = new Player(ps.x, ps.y)
    // 第一关新开局: 直升机飞过, 主角挂在机腹, 飞到起点上方后跳下
    if (opts.introDrop && levelNum === 1) {
      this.intro = {
        elapsed: 0, duration: 160, dropAt: 22, dropped: false,
        heliX: -96, heliY: 62, speed: 4.2 // 第 22 帧机身中心恰好到主角正上方
      }
      this.player.y = this.intro.heliY + 22
      this.player.state = 'jump'
    } else {
      this.intro = null
    }
    this.player.lives = prevLives
    this.player.weapon = prevWeapon
    this.player.variant = this.playerVariant
    this.player.spawnInvuln = INVULN_FRAMES // 开局无敌约 1.83 秒 (完全免疫)
    this.resetCombo() // 每关从 0 开始, 不继承上一关连击
    // 检查点: 续关可指定恢复点, 否则为本关起点
    const cps = this.level.data.checkpoints || []
    const cp = opts.checkpoint && opts.checkpoint.level === levelNum ? opts.checkpoint : null
    let cpIndex = -1
    if (cp) {
      for (let i = 0; i < cps.length; i++) if (cps[i].x <= cp.x) cpIndex = i
      this.checkpoint = { level: levelNum, x: cp.x, y: cp.y, index: cpIndex }
    } else {
      this.checkpoint = { level: levelNum, x: ps.x, y: ps.y, index: -1 }
    }
    this.setState('playing')
    this.audio.startMusic()
    if (!this.intro) this.audio.voice('hereICome') // 从上方跳下: "我来啦！"
    this.emit()
  }

  setState(s) {
    this.state = s
    if (s === 'menu') {
      // 开机/返回标题画面: 持续播放燃向 BGM (菜单态不再是静音)
      this.resetCombo()
      this.audio.startMusic()
    } else if (s !== 'playing') {
      this.audio.stopMusic()
      this.resetCombo() // 暂停/结算/关卡过渡时清零
    }
    this.emit()
  }

  // === 关卡快照 (重试本关的恢复基准) ===
  //
  // 保存"进入本关时"的状态, 供 retryLevel() 回退。
  // 目的: 重试本关不得保留本关内已获得的分数/武器/命数/奖命档位, 防止反复刷分。
  // 最高分 (highScore) 是跨局累计记录, 不回退。
  saveLevelSnapshot() {
    const p = this.player
    // 坐标取本关起点 (level.data.playerStart), 而非玩家当前残留位置 ——
    // 重试本关应把玩家放回本关起点, 不能停在上一关的坐标上。
    const start = (this.level && this.level.data && this.level.data.playerStart) || null
    this.levelStartSnapshot = {
      level: this.currentLevel,
      score: this.score,
      lives: p ? p.lives : 3,
      hp: p ? p.hp : PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      weapon: p ? p.weapon : DEFAULT_WEAPON,
      extraLifeIndex: this.extraLifeIndex,
      totalKills: this.totalKills,
      killLifeIndex: this.killLifeIndex,
      continuesLeft: this.continuesLeft,
      playerX: start ? start.x : (p ? p.x : 0),
      playerY: start ? start.y : (p ? p.y : 0)
    }
    return this.levelStartSnapshot
  }

  // 重试本关: 回退到"进入本关时"的快照并重建本关 (续关耗尽后的兜底)
  retryLevel() {
    const snap = this.levelStartSnapshot
    if (!snap) {
      this.startGame()
      return
    }
    const saved = { ...snap }
    this.loadLevel(saved.level, { fresh: true })
    this.score = saved.score
    this.extraLifeIndex = saved.extraLifeIndex
    this.totalKills = saved.totalKills != null ? saved.totalKills : 0
    this.killLifeIndex = saved.killLifeIndex != null ? saved.killLifeIndex : 0
    this.continuesLeft = saved.continuesLeft
    const p = this.player
    p.lives = saved.lives
    p.weapon = WEAPONS[saved.weapon] ? saved.weapon : DEFAULT_WEAPON
    p.x = saved.playerX
    p.y = saved.playerY
    p.vx = 0
    p.vy = 0
    p.spawnInvuln = INVULN_FRAMES
    // 还原快照基准, 防止反复重试刷分/刷续关
    this.levelStartSnapshot = { ...saved }
    this.setState('playing')
    this.audio.startMusic()
    this.emit()
  }

  // 续关: 消耗 1 次续关, 从最近检查点重开本关并回到 Normal 武器
  continueGame() {
    if (this.continuesLeft <= 0) {
      this.retryLevel()
      return
    }
    this.continuesLeft--
    const cp = { ...this.checkpoint }
    this.loadLevel(this.currentLevel, { fresh: true, checkpoint: cp })
    this.player.lives = 3
    this.player.weapon = DEFAULT_WEAPON
    this.player.x = cp.x
    this.player.y = cp.y
    this.player.spawnInvuln = INVULN_FRAMES
    this.setState('playing')
    this.audio.startMusic()
    this.emit()
  }

  // 返回菜单: 释放按键 + 切到 menu 态 (setState 会自动起播菜单 BGM)
  // 暂停态与结算态下 raf 均在运行, 因此**不重启也不停止 raf**;
  // 菜单态的 Game.update 会走 state!=='playing' 分支, 不推进游戏逻辑。
  returnToMenu() {
    this.input.releaseAll()
    this.intro = null
    if (this.extraction) {
      this.extraction = null
      this.audio.stopVehicle()
    }
    this.setState('menu')
  }

  emit() {
    if (this.callbacks.onUpdate) {
      this.callbacks.onUpdate({
        state: this.state,
        score: this.score,
        highScore: this.highScore,
        lives: this.player ? this.player.lives : 0,
        hp: this.player ? this.player.hp : 0,
        maxHp: PLAYER_MAX_HP,
        weapon: this.player ? this.player.weapon : 'N',
        grenades: this.player ? this.player.grenades : 0,
        level: this.currentLevel,
        kills: this.totalKills,
        killsToNextLife: KILLS_PER_EXTRA_LIFE - (this.totalKills % KILLS_PER_EXTRA_LIFE),
        totalLevels: this.totalLevels,
        continuesLeft: this.continuesLeft
      })
    }
  }

  loop = (now) => {
    if (!this.running) return
    const elapsed = now - this.lastTime
    this.lastTime = now
    this.accumulator += elapsed
    // 固定时间步长
    let steps = 0
    while (this.accumulator >= this.fixedDt && steps < 5) {
      this.update()
      this.accumulator -= this.fixedDt
      steps++
    }
    this.render()
    this.rafId = platform.raf(this.loop)
  }

  update() {
    this.input.beginFrame()
    this.frame++

    if (this.input.state.startPressed) {
      if (this.state === 'menu') {
        this.audio.init()
        this.audio.resume()
        this.startGame()
      } else if (this.state === 'playing') this.setState('paused')
      else if (this.state === 'paused') {
        this.setState('playing')
        // 统一走 resumeMusic(): 内部判断"暂停续播 / 未播起播 / 已在播 no-op"
        this.audio.resumeMusic()
      }
    }

    if (this.state !== 'playing') {
      // 关卡过渡: 等待接应载具接走主角, 计时结束后进入下一关 (最后一关进入胜利结算)
      if (this.state === 'levelclear') {
        this.levelClearTimer--
        this.updateLevelClear()
        if (this.levelClearTimer <= 0) {
          this.endLevelClear()
        }
        return
      }
      // 暂停面板: M 返回菜单 (Enter 已在上面处理为继续)
      if (this.state === 'paused' && this.input.state.menuPressed) {
        this.returnToMenu()
        return
      }
      // 失败/结算面板: R 续关 / M 返回菜单 / Enter 重新开始 (通关后 Enter 进入下一周目)
      if (this.state === 'gameover' || this.state === 'victory') {
        if (this.input.state.retryPressed && this.state === 'gameover') {
          this.continueGame()
          return
        }
        if (this.input.state.menuPressed) {
          this.returnToMenu()
          return
        }
        if (this.input.state.startPressed) {
          this.startGame({ finished: this.state === 'victory' ? this.finished + 1 : 0 })
        }
      }
      return
    }

    // 连击超时与高亮计时 (仅 playing 帧推进)
    if (this.comboTimer > 0) {
      this.comboTimer--
      if (this.comboTimer <= 0) this.resetCombo()
    }
    if (this.comboFlash > 0) this.comboFlash--

    // 第一关开场: 直升机飞过 (前 22 帧主角挂在机腹), 随后跳下进入正常玩法
    if (this.intro) {
      const intro = this.intro
      intro.elapsed++
      intro.heliX = -96 + intro.elapsed * intro.speed
      if (!intro.dropped) {
        this.player.x = this.level.data.playerStart.x
        this.player.y = intro.heliY + 22
        this.player.vy = 0
        this.player.state = 'jump'
        if (intro.elapsed >= intro.dropAt) {
          intro.dropped = true
          this.audio.jump()
          this.audio.voice('hereICome')
        }
        return
      }
      if (intro.elapsed >= intro.duration) this.intro = null
    }

    // 玩家更新
    // GodMode: 完全免疫 (走 spawnInvuln, 与开局/复活无敌同语义)
    if (this.godMode) this.player.spawnInvuln = 999

    this.player.update(this.input.state, this.level, this.audio, (x, y, vx, vy, c, t, fp, extra) => {
      // 激光不再取消旧光束: 每一发都是独立飞行的光束段, 可多段同时在途
      // 原版同屏弹数上限 (N=4, M=6, L=8, F=28 (7 道火焰 × 4 轮), S=10)
      // 只统计**屏幕内**的子弹: 子弹飞出画面即释放名额。
      // 若按"整关卡存活数"计数, 子弹要飞越 2560px 全关才死亡,
      // 会导致按住射击键 4 发后长时间不再发射 (连发被卡死)。
      const w = WEAPONS[this.player.weapon]
      if (w && w.maxBullets) {
        const camX = this.camera ? this.camera.x : 0
        const left = camX - BULLET_SCREEN_MARGIN
        const right = camX + GAME_WIDTH + BULLET_SCREEN_MARGIN
        const active = this.bullets.filter(b =>
          !b.dead && b.fromPlayer && b.weaponKey === this.player.weapon &&
          b.x + b.w >= left && b.x <= right).length
        if (active >= w.maxBullets) return false
      }
      this.bullets.push(new Bullet(x, y, vx, vy, c, t, fp, extra))
      return true
    })
    if (!this.player.alive) this.resetCombo() // 玩家死亡清零

    // 检查点推进 (死亡/续关从最近通过的检查点重开)
    const cps = this.level.data.checkpoints || []
    for (let i = 0; i < cps.length; i++) {
      if (i > this.checkpoint.index && this.player.x >= cps[i].x) {
        this.checkpoint = { level: this.currentLevel, x: cps[i].x, y: cps[i].y, index: i }
        this.emit()
      }
    }

    // 关底精英防线: 玩家推进到 triggerX 后激活守卫 (未到达前不锁场, 不显示血条)
    if (!this.guardsTriggered && this.player.x >= this.guardTriggerX) {
      this.guardsTriggered = true
    }

    // 终点硬门槛: 已激活 Boss 在其竞技场右界锁场 (第 8 关中 Boss 死亡即"开墙"), 守卫存活时锁在终点前
    let lockX = Infinity
    for (const boss of this.bosses) {
      if (boss.alive && boss.activated) lockX = Math.min(lockX, boss.arenaX)
    }
    if (this.enemies.some(e => e.alive && e.isGuard)) {
      lockX = Math.min(lockX, this.level.data.goalX - 40)
    }
    if (this.player.x > lockX) {
      this.player.x = lockX
      if (this.player.vx > 0) this.player.vx = 0
    }

    // 地雷: 踩到即爆炸扣血 (与敌人接触伤害一致, 受无敌帧保护)
    if (this.player.alive) {
      const cacti = this.level.getHazardTiles(this.player.x, this.player.y, this.player.w, this.player.h)
      const hit = cacti.find(t => this.aabb(this.player.x, this.player.y, this.player.w, this.player.h, t.x, t.y, t.w, t.h))
      if (hit) {
        // 踩到地雷: **无论是否致死都爆一次** (受伤也应有即时反馈)
        // 爆炸发生在**地雷位置** (而非玩家位置), 视觉上才是"地雷炸了"
        const bx = hit.x + hit.w / 2
        const by = hit.y + hit.h / 2
        // 先清地雷: 引爆后该雷从地图消失 (不再残留雷体, 也不会反复触发)
        this.level.clearMine(hit.c, hit.r)
        this.explosions.push(new Explosion(bx, by, true))
        this.spawnMineDebris(bx, by)
        this.audio.explosion()
        // sourceKey: 地雷格坐标 (同一颗雷的多帧范围判定被吞掉)
        const hitRes = this.player.takeHit(this.audio, 'oops', 1, `mine${hit.c},${hit.r}`)
        this.shake = hitRes === 'dead' ? 12 : 9
        if (hitRes === 'dead' || hitRes === 'hit') {
          this.flashDamageEdge(bx)
          if (hitRes === 'dead') {
            this.explosions.push(new Explosion(this.player.x + this.player.w / 2, this.player.y + this.player.h / 2, true))
          }
          this.emit()
        }
      }
    }

    // 水花音效 (出入水时播放)
    if (this.player.justEnteredWater || this.player.justExitedWater) {
      this.audio.splash()
    }

    // 气泡粒子 (游泳时持续产生)
    if (this.player.swimming && this.player.alive && this.frame % 6 === 0) {
      this.bubbles.push({
        x: this.player.x + Math.random() * this.player.w,
        y: this.player.y + Math.random() * this.player.h,
        vy: -0.4 - Math.random() * 0.6,
        vx: (Math.random() - 0.5) * 0.3,
        size: 1 + Math.random() * 2,
        life: 50 + Math.random() * 20,
        maxLife: 70
      })
    }
    // 更新气泡
    for (const b of this.bubbles) {
      b.y += b.vy
      b.x += b.vx
      b.life--
    }

    // 玩家死亡处理: 从最近检查点复活, **保留已获得的武器**
    // (原版检查点重开会退回 Normal, 但高血量 Boss 战一旦阵亡就失去升级,
    //  重打时挫败感过强; 保留武器可显著降低连续阵亡惩罚)
    if (!this.player.alive && this.player.deathTimer > 90) {
      if (this.player.lives > 0) {
        const cp = this.checkpoint
        const keepWeapon = this.player.weapon
        this.player.reset(cp.x, cp.y)
        this.player.weapon = keepWeapon
        this.audio.voice('hereICome') // 复活从上方落下: "我来啦！"
        this.bullets = this.bullets.filter(b => b.fromPlayer && !b.dead)
        this.emit()
      } else {
        this.setState('gameover')
        return
      }
    }

    // 敌人 / Boss 更新
    const spawnEnemyBullet = (x, y, vx, vy, c, t, fp) => {
      this.bullets.push(new Bullet(x, y, vx, vy, c, t, fp))
    }
    const spawnParasite = (x, y, type, opts) => {
      this.enemies.push(new Enemy(x, y, type, opts))
    }
    for (const e of this.enemies) {
      if (e.type === 'boss') {
        e.update(this.level, this.player, this.audio, spawnEnemyBullet, spawnParasite, this.input.state)
      } else {
        e.update(this.level, this.player, this.audio, spawnEnemyBullet)
      }
    }
    const prevActiveBoss = this.activeBoss
    this.activeBoss = this.bosses.find(b => b.alive && b.activated) || null
    if (this.activeBoss && this.activeBoss !== prevActiveBoss) {
      // Boss 入场预警: 锁场镜头震动
      this.shake = Math.max(this.shake, 6)
    }

    // 处理自毁敌人 (水雷靠近引爆 / 鱼雷撞墙自爆)
    for (const e of this.enemies) {
      if (!e.alive && e.exploded) {
        const big = e.type === 'mine' || e.type === 'torpedo' || e.type === 'deepmech'
        this.explosions.push(new Explosion(e.x + e.w / 2, e.y + e.h / 2, big))
        // 水雷范围伤害
        if (e.type === 'mine') {
          this.shake = 8
          const dx = this.player.x + this.player.w / 2 - (e.x + e.w / 2)
          const dy = this.player.y + this.player.h / 2 - (e.y + e.h / 2)
          if (dx * dx + dy * dy < 40 * 40) {
            // sourceKey: 水雷实例标识
            const res = this.player.takeHit(this.audio, null, 1, `wmine${e.id}`)
            if (res === 'dead' || res === 'hit') {
              this.flashDamageEdge(e.x + e.w / 2)
              if (res === 'dead') {
                this.explosions.push(new Explosion(this.player.x + this.player.w / 2, this.player.y + this.player.h / 2, true))
                this.shake = 12
              } else {
                this.shake = 5
              }
              this.emit()
            }
          }
        }
        e.exploded = false
      }
    }

    // 子弹更新
    for (const b of this.bullets) b.update(this.level)
    // 枪口贴墙回退后仍给石屑火花反馈 (玩家子弹不受地形阻挡, 但贴墙开枪要有可见反馈)
    for (const b of this.bullets) {
      if (b.fromPlayer && b.wallClipped && !b.hitCrateTile && !b.wallSparkDone) {
        b.wallSparkDone = true
        this.spawnWallSparks(b.x + b.w / 2, b.y + b.h / 2, b.color)
      }
    }

    // 手雷: 引信到期 -> 引爆 (范围伤害 + 排雷 + 炸箱清障)
    for (const b of this.bullets) {
      if (b.type !== 'grenade' || b.dead) continue
      b.fuse--
      if (b.fuse > 0) continue
      b.dead = true
      this.detonateGrenade(b.x + b.w / 2, b.y + b.h / 2)
    }

    // 碰撞: 玩家子弹 vs 敌人
    // 伤害结算规则 (原版铁律):
    //   1) 每个敌人每帧最多受 1 点伤害 (Enemy.lastHitFrame 节流)
    //   2) 单发 laser / fireball 对同一敌人只结算一次 (bullet.hitOnce 跨帧有效)
    //   3) 普通弹一发一目标, 命中即消失
    for (const b of this.bullets) {
      // 手雷不是"子弹": 碰到敌人**不应**消失或造成伤害,
      // 它只由引信到期引爆 (范围伤害在 detonateGrenade 里结算)。
      // 若不排除, 手雷一碰到敌人就被吃掉, 根本炸不到人。
      if (b.dead || !b.fromPlayer || b.type === 'grenade') continue
      // 激光光束段: 不被土壤/浮空平台阻挡, 仅按弹药箱 (瓦片 10) 截断
      if (b.type === 'laser') {
        b.length = this.truncateLaser(b)
        if (b.length <= 0) {
          b.dead = true
          if (!b.hitCrateTile) this.spawnWallSparks(b.x, b.y, b.color)
          continue
        }
      }
      // 贴身重叠补判: 枪口在玩家身前约 18px, 敌人与玩家重叠时其碰撞盒可能
      // 完全落在子弹出生点之后, 子弹会越过敌人飞走。首帧补一条从玩家身体前缘
      // 到枪口的扫掠判定, 确保贴身敌人仍能被击中 (中间有实体墙时不穿墙)。
      let sweep = null
      if (b.type === 'normal' && b.life <= 1 && this.player && this.player.alive) {
        const p = this.player
        const sx = b.vx >= 0 ? p.x + p.w - 2 : Math.min(b.x, p.x - 2)
        const ex = b.vx >= 0 ? Math.max(b.x + b.w, p.x + p.w + 2) : p.x + 2
        const sw = ex - sx
        if (sw > 0 && this.level.getSolidTiles(sx, b.y, sw, b.h).length === 0) {
          sweep = { x: sx, y: b.y, w: sw, h: b.h }
        }
      }
      for (const e of this.enemies) {
        if (!e.alive) continue
        // 激光/喷火: 同一发对同一敌人只结算一次 (跨帧)
        if ((b.type === 'laser' || b.type === 'fireball') && b.hitOnce.has(e)) continue
        const testRect = (r) => b.type === 'laser'
          ? this.laserHit(b, r.x, r.y, r.w, r.h)
          : this.aabb(b.x, b.y, b.w, b.h, r.x, r.y, r.w, r.h)
        if (e.type === 'boss') {
          // Boss: 多部位弱点判定 + 每帧 1 伤 (Boss.takeHit 内部节流)
          const applied = e.takeHit(b.damage, this.audio, this.frame, testRect)
          if (applied) {
            if (b.type === 'laser' || b.type === 'fireball') b.hitOnce.add(e)
            if (!e.alive) this.handleEnemyKilled(e)
            if (b.type === 'laser' || b.type === 'fireball') continue
            b.dead = true
            break
          }
          // 未命中当前可击打弱点: 子弹继续飞行 (不穿透 Boss 的实心部位, 可直接穿过空隙)
          continue
        }
        const hit = testRect(e) ||
          (sweep && this.aabb(sweep.x, sweep.y, sweep.w, sweep.h, e.x, e.y, e.w, e.h))
        if (hit) {
          if (b.type === 'laser' || b.type === 'fireball') b.hitOnce.add(e)
          const applied = e.takeHit(b.damage, this.audio, this.frame)
          if (!applied) continue
          if (!e.alive) this.handleEnemyKilled(e)
          // 激光/喷火: 单帧瞬时 (命中不消失, 同帧内可命中多个敌人)
          if (b.type === 'laser' || b.type === 'fireball') continue
          b.dead = true
          break
        }
      }
    }

    // 空中补给舱: 巡航飞行, 超过留存时间后自行飞离
    for (const pod of this.supplyPods) pod.update(this.level)

    // 玩家子弹击中补给舱 -> 击落并掉落武器道具
    for (const b of this.bullets) {
      if (b.dead || !b.fromPlayer || b.type === 'grenade') continue
      for (const pod of this.supplyPods) {
        if (!pod.alive) continue
        const hit = b.type === 'laser'
          ? this.laserHit(b, pod.x, pod.y, pod.w, pod.h)
          : this.aabb(b.x, b.y, b.w, b.h, pod.x, pod.y, pod.w, pod.h)
        if (!hit) continue
        this.destroySupplyPod(pod)
        if (b.type === 'laser' || b.type === 'fireball') continue
        b.dead = true
        break
      }
    }
    this.supplyPods = this.supplyPods.filter(p => p.alive)

    // 玩家子弹打中弹药箱 (瓦片 10): 每发扣 1 点耐久, 满 3 发炸裂并清除整箱
    // 放在激光截断之后, 保证激光同一帧命中的耐久也能结算
    for (const b of this.bullets) {
      if (!b.fromPlayer || !b.hitCrateTile) continue
      // 激光段会被墙体截短并在墙前持续多帧, 每个弹药箱只结算一次伤害
      if (b.type === 'laser') {
        if (b.crateHit) continue
        b.crateHit = true
      }
      const { c, r } = b.hitCrateTile
      const res = this.level.damageCrate(c, r, b.damage)
      const left = res.destroyed ? 0 : this.level.getCrateHp(res.origin.c, res.origin.r)
      this.audio.hit()
      if (res.destroyed) {
        // 整箱 2x2 共 4 格已清空 -> 在箱体中心爆开 + 木屑飞溅
        const cx = (res.origin.c + 1) * TILE
        const cy = (res.origin.r + 1) * TILE
        this.explosions.push(new Explosion(cx, cy, true))
        this.spawnCrateDebris(cx, cy)
        this.shake = Math.max(this.shake, 10)
        this.audio.explosion()
        this.addScore(100)
      } else if (left < CRATE_MAX_HP) {
        // 受击轻微震动, 提示打中了 (裂纹在 drawTile 中按剩余 HP 绘制)
        this.shake = Math.max(this.shake, 2)
      }
      this.emit()
    }

    // 碰撞: 敌人子弹 vs 玩家
    for (const b of this.bullets) {
      if (b.dead || b.fromPlayer) continue
      if (this.aabb(b.x, b.y, b.w, b.h, this.player.x, this.player.y, this.player.w, this.player.h)) {
        b.dead = true
        // 受击: 掉血但没死时也给轻微反馈, 致死才播大爆炸
        // sourceKey: 每发子弹独立标识 —— 受击无敌只免疫"同一发子弹"的重复
        // 结算, 其他子弹/其他敌人照样扣血 (否则高密度火力下会被静默吞掉)
        const res = this.player.takeHit(this.audio, null, 1, `b${b.id}`)
        if (res === 'dead' || res === 'hit') {
          this.flashDamageEdge(b.x + b.w / 2)
          if (res === 'dead') {
            this.explosions.push(new Explosion(this.player.x + this.player.w / 2, this.player.y + this.player.h / 2, true))
            this.shake = 12
          } else {
            this.shake = 5
          }
          this.emit()
        }
      }
    }

    // 玩家 vs 敌人接触
    for (const e of this.enemies) {
      if (!e.alive) continue
      const touching = e.type === 'boss'
        ? e.getRects().some(r => this.aabb(this.player.x, this.player.y, this.player.w, this.player.h, r.x, r.y, r.w, r.h))
        : this.aabb(this.player.x, this.player.y, this.player.w, this.player.h, e.x, e.y, e.w, e.h)
      if (touching) {
        // sourceKey: 敌人实例标识 (同一敌人的持续接触被吞掉, 其他敌人可继续扣血)
        const res = this.player.takeHit(this.audio, null, 1, `e${e.id}`)
        if (res === 'dead' || res === 'hit') {
          this.flashDamageEdge(e.x + e.w / 2)
          if (res === 'dead') {
            this.explosions.push(new Explosion(this.player.x + this.player.w / 2, this.player.y + this.player.h / 2, true))
            this.shake = 12
          } else {
            this.shake = 5
          }
          this.emit()
        }
      }
      // 接触伤害结算后再做软分离: 敌人不会与玩家糊成一团、也不会躲在枪口后方
      if (e.type !== 'boss') this.separatePlayerFromEnemy(e)
    }

    // 道具更新 + 拾取
    for (const p of this.powerUps) {
      p.update(this.level)
      if (!p.dead && this.aabb(this.player.x, this.player.y, this.player.w, this.player.h, p.x, p.y, p.w, p.h)) {
        p.dead = true
        if (p.letter === FALCON_LETTER) this.triggerFalcon()
        else this.player.pickWeapon(p.letter)
        this.addScore(500)
        this.audio.powerUp()
      }
    }

    // 爆炸更新
    for (const ex of this.explosions) ex.update()
    // Boss 死亡连锁爆炸 (分帧延迟触发, 纯演出不阻塞过关)
    this.updateBossDeathFx()
    // 木屑碎片更新 (带重力, 落地即停)
    for (const d of this.debris) {
      d.x += d.vx
      d.y += d.vy
      d.vy += 0.28
      d.rot += d.vr
      d.life--
    }
    this.debris = this.debris.filter(d => d.life > 0)

    // 清理
    this.bullets = this.bullets.filter(b => !b.dead)
    this.enemies = this.enemies.filter(e => e.alive)
    this.powerUps = this.powerUps.filter(p => !p.dead)
    this.supplyPods = this.supplyPods.filter(p => p.alive)
    this.explosions = this.explosions.filter(ex => !ex.dead)
    this.bubbles = this.bubbles.filter(b => b.life > 0)

    // 摄像机
    this.camera.update(this.player)

    // 屏幕内增援: 玩家推进到 triggerX 后, 在屏幕外刷出增援并进入激活流程
    this.updateReinforcements()

    // 屏幕震动衰减
    if (this.shake > 0) this.shake--
    // Falcon 清屏白光衰减
    if (this.flash > 0) this.flash--
    // 受击方向红闪衰减
    if (this.damageFlash > 0) this.damageFlash--

    // 胜利判定 - 到达终点 (Boss / 关底守卫存活时不可过关)
    const terminalStillAlive = this.bosses.some(b => b.alive) ||
      this.enemies.some(e => e.alive && (e.type === 'deepmech' || e.isGuard))
    if (this.player.x > this.level.data.goalX && !terminalStillAlive) {
      this.addScore(1000)
      this.levelClearBonus = this.awardLevelClearLife()
      this.beginLevelClear()
    }
  }

  // 过关开始: 庆祝声 + 按关卡场景派出接应载具 (最后一关同样先接走主角再进入胜利结算)
  beginLevelClear() {
    this.extraction = createExtraction(this)
    this.setState('levelclear')
    this.levelClearTimer = EXTRACT_TOTAL // 5 秒: 进场 → 怠机登机 → 撤离
    this.audio.levelClear()
    this.audio.startVehicle(this.extraction.type)
    this.audio.setVehicleLevel(this.extraction.soundLevel)
    this.emit()
  }

  // 过关过渡逐帧更新: 接应载具动画/音量 + 继续播放爆炸/Boss 殉爆/碎片/震屏/闪光
  updateLevelClear() {
    if (this.extraction) {
      updateExtraction(this.extraction, this)
      this.audio.setVehicleLevel(this.extraction.soundLevel)
    }
    for (const ex of this.explosions) ex.update()
    this.explosions = this.explosions.filter(ex => !ex.dead)
    this.updateBossDeathFx()
    for (const d of this.debris) {
      d.x += d.vx
      d.y += d.vy
      d.vy += 0.28
      d.rot += d.vr
      d.vx *= 0.985
      d.life--
    }
    this.debris = this.debris.filter(d => d.life > 0)
    if (this.shake > 0) this.shake--
    if (this.flash > 0) this.flash--
  }

  // 过关过渡结束: 停止载具声 → 进入下一关 / 最终胜利
  endLevelClear() {
    this.audio.stopVehicle()
    if (this.currentLevel < this.totalLevels) {
      this.loadLevel(this.currentLevel + 1)
    } else {
      this.extraction = null
      this.setState('victory')
      this.emit()
    }
  }

  // Boss 死亡连锁爆炸队列推进 (playing 与 levelclear 过渡共用)
  updateBossDeathFx() {
    if (!this.bossDeathFx || !this.bossDeathFx.length) return
    for (const fx of this.bossDeathFx) fx.timer--
    for (const fx of this.bossDeathFx) {
      if (fx.timer > 0) continue
      this.explosions.push(new Explosion(fx.x, fx.y, true, fx.radius || 22))
      if (fx.sound) this.audio.explosion()
      this.shake = Math.max(this.shake, fx.radius >= 60 ? 24 : fx.big ? 12 : 6)
      if (fx.radius >= 60) this.flash = Math.max(this.flash, 8)
    }
    this.bossDeathFx = this.bossDeathFx.filter(fx => fx.timer > 0)
  }

  // 通关奖命: 每打过 LEVEL_CLEAR_LIFE_INTERVAL (3) 关送 1 条命 (第 3、6 关)
  // 返回 true 表示本次过关触发了奖命
  awardLevelClearLife() {
    if (!this.player) return false
    if (this.currentLevel % LEVEL_CLEAR_LIFE_INTERVAL !== 0) return false
    this.player.lives++
    this.audio.powerUp()
    this.audio.voice('extraLife') // "哇哈，加命，加命"
    this.emit()
    return true
  }

  // 屏幕内增援: 玩家推进到 triggerX 后, 在屏幕外 (右侧) 刷出增援
  // 不改变关卡长度与全图预置结构, 仅在既有空白段落补一次遭遇
  // 屏幕内增援: 玩家推进到 triggerX 后, 在屏幕右侧外刷出并进入激活流程
  // 支持 delay 错峰 (同一波士兵先后冲入), 落点自动避坑/贴地
  updateReinforcements() {
    if (!this.reinforcements || this.reinforcements.length === 0) return
    for (const r of this.reinforcements) {
      if (r.spawned) continue
      if (!r.triggered) {
        if (this.player.x < r.triggerX) continue
        r.triggered = true
      }
      if (r.spawnTimer > 0) {
        r.spawnTimer--
        continue
      }
      r.spawned = true
      // 屏幕外右侧落点 (关卡末尾时收回关卡内, 避免刷到地图外)
      let spawnX = Math.min(this.camera.x + GAME_WIDTH + 40, this.level.width - TILE)
      const enemy = new Enemy(spawnX, r.y, r.type, r.opts || {})
      if (enemy.usesGravity) {
        const probe = (x) => {
          if (x < 0 || x + enemy.w > this.level.width) return null
          return this.level.getGroundTop(x, enemy.w, true)
        }
        let groundTop = null
        // 落点若正对深坑, 先在屏幕外向右找可落脚地面, 再向屏幕边缘回退 2 格 (仍保持在屏外)
        for (let tries = 0; tries < 4 && groundTop == null; tries++) {
          const probeX = spawnX + tries * TILE
          const g = probe(probeX)
          if (g != null) { spawnX = probeX; groundTop = g }
        }
        for (let tries = 1; tries <= 2 && groundTop == null; tries++) {
          const probeX = spawnX - tries * TILE
          const g = probe(probeX)
          if (g != null) { spawnX = probeX; groundTop = g }
        }
        if (groundTop != null) {
          enemy.x = spawnX
          enemy.spawnX = spawnX
          enemy.y = groundTop - enemy.h
          enemy.spawnY = enemy.y
        }
      }
      // 增援出生即激活: 从屏幕外直接朝玩家推进 (否则会停在屏外等玩家靠近)
      enemy.activated = true
      enemy.snapToGround(this.level)
      this.enemies.push(enemy)
    }
  }

  // 敌人被击杀的统一结算
  handleEnemyKilled(e) {
    const big = e.type === 'turret' || e.type === 'mech' || e.type === 'octopus' || e.type === 'deepmech' || e.type === 'mine' ||
      isHeavyVehicleType(e.type)
    this.explosions.push(new Explosion(e.x + e.w / 2, e.y + e.h / 2, big))
    if (isHeavyVehicleType(e.type)) this.shake = Math.max(this.shake, 10)
    this.registerKill()
    this.addScore(Math.round(e.score * this.getComboMultiplier()))
    if (e.type === 'boss' || e.type === 'deepmech') this.onBossDefeated(e)
    if (e.isGuard) this.checkGuardsCleared()
  }

  // 关底防线全灭检测: 全部守卫倒下后触发突破演出并放行终点
  checkGuardsCleared() {
    if (!this.guardsTriggered || this.guardsCleared) return
    if (this.enemies.some(e => e.alive && e.isGuard)) return
    this.guardsCleared = true
    this.onGuardsDefeated()
  }

  // 关底防线突破演出: 复用 Boss 级震屏/白光, 不改动敌人清场与得分规则
  onGuardsDefeated() {
    this.shake = 18
    this.flash = 10
    this.audio.explosion()
  }

  // Boss 击败演出: 宏大三级殉爆 (部位连环起爆 → 中段殉爆扩散 → 终末巨爆)
  // + 长期震屏/白光 + 金属残骸飞溅 + 屏幕内残余敌人清场 (第 8 关中 Boss 倒下即开墙)
  onBossDefeated(boss) {
    this.shake = 24
    this.flash = 14
    this.audio.explosion()
    if (!this.bossDeathFx) this.bossDeathFx = []
    const parts = (boss.parts || []).filter(p => p.w > 0)
    const cx = (boss.x || 0) + (boss.w || 0) / 2
    const cy = (boss.y || 0) + (boss.h || 0) / 2
    const seeds = parts.length ? parts : [{ x: cx - 24, y: cy - 16, w: 48, h: 32 }]
    const queue = []
    const push = (x, y, radius, timer, big, sound) => {
      queue.push({ x, y, radius, timer, big, sound })
    }
    // 阶段 1: 全部位连续起爆 (0~24 帧) — 每个部位错落炸开, 小/中爆交替
    for (let i = 0; i < 12; i++) {
      const p = seeds[i % seeds.length]
      const ox = ((i * 41) % 29) - 14
      const oy = ((i * 53) % 25) - 12
      push(p.x + p.w / 2 + ox, p.y + p.h / 2 + oy,
        18 + (i % 4) * 5, 1 + i * 2, i % 3 === 0, i % 3 === 0)
    }
    // 阶段 2: 连环殉爆 (18~58 帧) — 中大型爆炸沿部位滚动扩大
    for (let i = 0; i < 14; i++) {
      const p = seeds[(i * 3 + 1) % seeds.length]
      const ox = ((i * 67) % 45) - 22
      const oy = ((i * 29) % 37) - 18
      push(p.x + p.w / 2 + ox, p.y + p.h / 2 + oy,
        24 + (i % 5) * 7, 18 + i * 3, true, i % 4 === 0)
    }
    // 阶段 3: 终末巨爆 (68~76 帧) — 全屏级大爆炸 + 白光 + 强震
    push(cx, cy, 78, 72, true, true)
    push(cx - 18, cy + 6, 46, 68, true, false)
    push(cx + 20, cy - 6, 46, 76, true, false)
    this.bossDeathFx.push(...queue)
    this.spawnBossDebris(boss, parts)
    const left = this.camera.x - 16
    const right = this.camera.x + GAME_WIDTH + 16
    for (const e of this.enemies) {
      if (!e.alive || e.type === 'boss' || e.type === 'deepmech') continue
      if (e.x + e.w < left || e.x > right) continue
      e.kill(this.audio)
      this.explosions.push(new Explosion(e.x + e.w / 2, e.y + e.h / 2, false))
      this.addScore(e.score)
    }
  }

  // Boss 崩解残骸: 从各部位飞出的金属碎片/装甲板 (与弹药箱木屑共用 debris 管线)
  spawnBossDebris(boss, parts) {
    const colors = ['#565c60', '#8a9298', '#fc8c28', '#3a3a3a', '#d8c2a0']
    const themeColor = (boss && boss.def && boss.def.themeColor) || '#fc8c28'
    const pieces = 26
    for (let i = 0; i < pieces; i++) {
      const p = parts && parts.length ? parts[i % parts.length] : { x: boss.x, y: boss.y, w: boss.w, h: boss.h }
      const ang = -Math.PI * 0.95 + (i / pieces) * Math.PI * 1.9
      const spd = 1.4 + (i % 5) * 0.55
      const life = 40 + (i % 5) * 6
      this.debris.push({
        x: p.x + p.w * (0.2 + ((i * 37) % 60) / 100),
        y: p.y + p.h * (0.2 + ((i * 53) % 60) / 100),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 2.2,
        rot: i * 0.7,
        vr: (i % 2 ? 1 : -1) * 0.24,
        w: 3 + (i % 4) * 1.6,
        h: 2 + (i % 3),
        color: i % 5 === 0 ? themeColor : colors[i % colors.length],
        life,
        maxLife: life
      })
    }
  }

  // 极稀有 Falcon 清屏: 击杀普通敌人; 对载具/机械与 Boss 仅 1 点低伤害
  triggerFalcon() {
    this.flash = 16
    this.shake = 10
    this.audio.flash()
    const fx = this.player.x + this.player.w / 2
    const fy = this.player.y + this.player.h / 2
    this.explosions.push(new Explosion(fx, fy, true))
    for (const e of this.enemies) {
      if (!e.alive) continue
      if (e.type === 'boss') {
        e.takeHit(FALCON_MECH_DAMAGE, this.audio, this.frame, () => true)
        if (!e.alive) this.handleEnemyKilled(e)
        continue
      }
      if (e.type === 'mech' || e.type === 'turret' || e.type === 'deepmech' || isHeavyVehicleType(e.type)) {
        e.takeHit(FALCON_MECH_DAMAGE, this.audio, this.frame)
        if (!e.alive) this.handleEnemyKilled(e)
        continue
      }
      e.kill(this.audio)
      this.handleEnemyKilled(e)
    }
  }

  aabb(x1, y1, w1, h1, x2, y2, w2, h2) {
    return x1 < x2 + w2 && x1 + w1 > x2 && y1 < y2 + h2 && y1 + h1 > y2
  }

  // 玩家与敌人软分离: 两者碰撞盒重叠时, 只把敌人沿水平方向推出玩家身外,
  // 避免"和敌人重在一起"且敌人躲在枪口后方打不到。不推动玩家, 保持跳跃/地形手感。
  separatePlayerFromEnemy(e) {
    const p = this.player
    if (!p || !p.alive || !e.alive) return
    const overlapX = Math.min(p.x + p.w, e.x + e.w) - Math.max(p.x, e.x)
    const overlapY = Math.min(p.y + p.h, e.y + e.h) - Math.max(p.y, e.y)
    if (overlapX <= 0 || overlapY <= 0) return
    const pCx = p.x + p.w / 2
    const eCx = e.x + e.w / 2
    const dir = Math.abs(eCx - pCx) < 1 ? p.dir : (eCx > pCx ? 1 : -1)
    const push = dir > 0 ? (p.x + p.w + 1 - e.x) : (p.x - 1 - (e.x + e.w))
    const nx = e.x + push
    if (nx < 0 || nx + e.w > this.level.width) return
    if (this.level.getSolidTiles(nx, e.y, e.w, e.h).length > 0) return
    const oldX = e.x
    e.x = nx
    // 巡逻型敌人同步平移巡逻中心, 避免下一帧被 AI 拉回重叠位置产生抖动
    if (Math.abs(e.spawnX - oldX) <= e.patrolRange + 1) e.spawnX += push
  }

  // === 手雷引爆 ===
  //
  // 玩家投掷的手雷爆炸时结算三件事:
  //   1) 范围内敌人受伤 (敌人/Boss 扣血, 死亡走统一结算)
  //   2) **排雷**: 范围内的地雷被清除 (不再触发踩到即爆)
  //   3) **炸箱清障**: 范围内的弹药箱整箱炸碎 (瓦片清空)
  // 玩家自身也受伤 (手雷不分敌我), 但受无敌帧保护。
  detonateGrenade(cx, cy) {
    const R = GRENADE_RADIUS
    // 爆炸特效按判定半径展开 (视觉范围 = 实际伤害范围), 首次使用大半径 42 帧长演出
    this.explosions.push(new Explosion(cx, cy, true, R))
    this.spawnMineDebris(cx, cy)
    this.audio.explosion()
    this.shake = Math.max(this.shake, 12)

    // 1) 敌人受伤
    for (const e of this.enemies) {
      if (!e.alive) continue
      const ecx = e.x + e.w / 2
      const ecy = e.y + e.h / 2
      if (Math.hypot(ecx - cx, ecy - cy) > R) continue
      if (e.type === 'boss') {
        const applied = e.takeHit(GRENADE_DAMAGE, this.audio, this.frame, () => true)
        if (applied && !e.alive) this.handleEnemyKilled(e)
        continue
      }
      const applied = e.takeHit(GRENADE_DAMAGE, this.audio, this.frame)
      if (!applied) continue
      if (!e.alive) this.handleEnemyKilled(e)
    }

    // 2) 排雷: 清除爆炸范围内的地雷 (地雷是瓦片 9, 判定区贴地)
    for (let r = 0; r < this.level.rows; r++) {
      for (let c = 0; c < this.level.cols; c++) {
        if (this.level.getTileAt(c * TILE, r * TILE) !== 9) continue
        const mx = c * TILE + 8
        const my = r * TILE + 13
        if (Math.hypot(mx - cx, my - cy) > R) continue
        this.level.clearMine(c, r)
      }
    }

    // 3) 炸箱清障: 范围内的弹药箱整箱炸碎
    for (let r = 0; r < this.level.rows; r++) {
      for (let c = 0; c < this.level.cols; c++) {
        if (this.level.getTileAt(c * TILE, r * TILE) !== 10) continue
        const mx = c * TILE + 8
        const my = r * TILE + 8
        if (Math.hypot(mx - cx, my - cy) > R) continue
        const res = this.level.damageCrate(c, r, CRATE_MAX_HP)
        if (!res.destroyed) continue
        const bx = (res.origin.c + 1) * TILE
        const by = (res.origin.r + 1) * TILE
        this.explosions.push(new Explosion(bx, by, true))
        this.spawnCrateDebris(bx, by)
        this.addScore(100)
      }
    }

    // 4) 空中补给舱: 爆炸范围内的补给舱一并击落
    for (const pod of this.supplyPods) {
      if (!pod.alive) continue
      const pcx = pod.x + pod.w / 2
      const pcy = pod.y + pod.h / 2
      if (Math.hypot(pcx - cx, pcy - cy) <= R) this.destroySupplyPod(pod)
    }
    this.supplyPods = this.supplyPods.filter(p => p.alive)

    // 玩家自身也受伤 (手雷不分敌我; 无敌帧内不受影响)
    if (this.player && this.player.alive) {
      const pcx = this.player.x + this.player.w / 2
      const pcy = this.player.y + this.player.h / 2
      if (Math.hypot(pcx - cx, pcy - cy) <= R) {
        // sourceKey: 爆炸中心坐标 (同一次爆炸的多帧判定被吞掉)
        const res = this.player.takeHit(this.audio, null, 1, `exp${cx},${cy}`)
        if (res === 'dead' || res === 'hit') {
          this.flashDamageEdge(cx)
          if (res === 'dead') {
            this.explosions.push(new Explosion(pcx, pcy, true))
            this.shake = 12
          } else {
            this.shake = 5
          }
          this.emit()
        }
      }
    }
    this.emit()
  }

  // 击落空中补给舱: 原地爆炸 + 金属碎片, 掉落对应字母的武器道具 (PowerUp)
  destroySupplyPod(pod) {
    if (!pod.alive) return
    pod.alive = false
    const cx = pod.x + pod.w / 2
    const cy = pod.y + pod.h / 2
    this.explosions.push(new Explosion(cx, cy, true))
    this.spawnPodDebris(cx, cy)
    this.shake = Math.max(this.shake, 10)
    this.audio.explosion()
    this.powerUps.push(new PowerUp(pod.x, pod.y, pod.letter))
    this.addScore(100)
    this.emit()
  }

  // 补给舱破碎的金属碎片
  spawnPodDebris(cx, cy) {
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + (i % 2) * 0.15
      const spd = 1.5 + (i % 4) * 0.5
      this.debris.push({
        x: cx + Math.cos(ang) * 5,
        y: cy + Math.sin(ang) * 5,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 2.0,
        rot: ang,
        vr: (i % 2 ? 1 : -1) * 0.22,
        w: 4 + (i % 3) * 1.5,
        h: 2,
        color: i % 2 === 0 ? '#f4f4f4' : COLORS.explosion,
        life: 34 + (i % 4) * 4,
        maxLife: 34 + (i % 4) * 4
      })
    }
  }

  // 地雷引爆时的沙屑飞溅 (深色雷壳碎片 + 火星, 与弹药箱木屑区分)
  spawnMineDebris(cx, cy) {
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI * 0.9 + (i / 10) * Math.PI * 1.8
      const spd = 1.8 + (i % 3) * 0.7
      this.debris.push({
        x: cx + Math.cos(ang) * 4,
        y: cy + Math.sin(ang) * 4,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 2.4,
        rot: ang,
        vr: (i % 2 ? 1 : -1) * 0.26,
        w: 3 + (i % 2) * 1.5,
        h: 2,
        color: i % 3 === 0 ? COLORS.explosion : COLORS.mechJoint,
        life: 26 + (i % 4) * 4,
        maxLife: 26 + (i % 4) * 4
      })
    }
  }

  // 枪口贴墙时的石屑火花
  spawnWallSparks(x, y, color) {
    for (let i = 0; i < 4; i++) {
      const ang = -Math.PI * 0.85 + i * 0.55
      this.debris.push({
        x, y,
        vx: Math.cos(ang) * (1.4 + i * 0.3),
        vy: Math.sin(ang) * (1.4 + i * 0.3),
        rot: ang, vr: 0,
        w: 2.5, h: 2,
        color: color || COLORS.bubble,
        life: 10, maxLife: 10
      })
    }
  }

  // 激光光束: 沿任意方向采样, 遇到实心瓦片或出界则截断, 返回有效长度
  // 弹药箱炸裂木屑: 从箱体中心向四周飞散的木板碎片
  spawnCrateDebris(cx, cy) {
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + (i % 3) * 0.12
      const spd = 1.6 + (i % 4) * 0.55
      this.debris.push({
        x: cx + Math.cos(ang) * 6,
        y: cy + Math.sin(ang) * 6,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 2.2,
        rot: ang,
        vr: (i % 2 ? 1 : -1) * 0.18,
        w: 5 + (i % 3) * 2,
        h: 2.5,
        color: i % 3 === 0 ? COLORS.ammoCrateTop : COLORS.ammoCrate,
        life: 40 + (i % 5) * 4,
        maxLife: 40 + (i % 5) * 4
      })
    }
  }

  truncateLaser(b) {
    const len = b.length
    const step = 8
    let d = 0
    for (; d <= len; d += step) {
      const px = b.x + b.dirX * d
      const py = b.y + b.dirY * d
      // 魂斗罗式规则: 土壤/岩石/浮空平台等地形不阻挡激光, 只有可打爆的弹药箱会挡住
      const tiles = this.level.getSolidTiles(px - 2, py - 2, 4, 4).filter(t => t.type === 10)
      if (tiles.length > 0) {
        // 激光打中弹药箱: 记录命中格 (每段只扣 1 点耐久)
        if (b.fromPlayer && !b.hitCrateTile) {
          const crate = tiles[0]
          b.hitCrateTile = { c: Math.floor(crate.x / TILE), r: Math.floor(crate.y / TILE) }
        }
        return d
      }
      // 出界截断
      if (px < -8 || px > this.level.width + 8 || py < -8 || py > this.level.height + 8) return d
    }
    return len
  }

  // 激光命中检测: 敌人盒与任意角度光束线段相交 (Liang-Barsky)
  laserHit(b, ex, ey, ew, eh) {
    const pad = 2
    const x0 = ex - pad, y0 = ey - pad
    const x1 = ex + ew + pad, y1 = ey + eh + pad
    const dx = b.dirX, dy = b.dirY
    const p = [-dx, dx, -dy, dy]
    const q = [b.x - x0, x1 - b.x, b.y - y0, y1 - b.y]
    let t0 = 0, t1 = b.length
    for (let i = 0; i < 4; i++) {
      if (p[i] === 0) {
        if (q[i] < 0) return false
      } else {
        const r = q[i] / p[i]
        if (p[i] < 0) {
          if (r > t1) return false
          if (r > t0) t0 = r
        } else {
          if (r < t0) return false
          if (r < t1) t1 = r
        }
      }
    }
    return t0 <= t1
  }

  render() {
    const ctx = this.ctx
    // 视图变换: 由平台层施加 cover 缩放 + 竖屏旋转 (逻辑 512x288 -> 屏幕)
    // 之后所有绘制仍按逻辑坐标书写
    if (platform.beginFrame) platform.beginFrame()
    // 清屏 - 根据关卡主题选择天空色 (主题注册表单一真源)
    let skyColor = COLORS.sky
    if (this.level) skyColor = getSkyColor(this.level.theme)
    ctx.fillStyle = skyColor
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT)

    if (this.state === 'menu') {
      this.renderMenu()
      return
    }

    // 屏幕震动
    ctx.save()
    if (this.shake > 0) {
      ctx.translate(
        (Math.random() - 0.5) * this.shake,
        (Math.random() - 0.5) * this.shake
      )
    }

    // 关卡 (传递 frame 用于水下背景动画)
    this.level.draw(ctx, this.camera, this.frame)
    // 第一关开场直升机 (屏幕坐标, 飞过后自动消失)
    if (this.intro) drawHelicopter(ctx, this.intro.heliX, this.intro.heliY, this.frame)
    // 空中补给舱
    for (const pod of this.supplyPods) pod.draw(ctx, this.camera)
    // 道具
    for (const p of this.powerUps) p.draw(ctx, this.camera)
    // 敌人
    for (const e of this.enemies) e.draw(ctx, this.camera)
    // 过关接应载具 (载入/停稳登机/撤离; 玩家登机后不再单独绘制)
    if (this.extraction) drawExtraction(ctx, this.extraction, this.camera, this.frame)
    // 玩家
    if (this.player && !(this.extraction && this.extraction.playerBoarded)) {
      this.player.draw(ctx, this.camera)
    }
    // 子弹
    for (const b of this.bullets) b.draw(ctx, this.camera)
    // 爆炸
    for (const ex of this.explosions) ex.draw(ctx, this.camera)
    // 弹药箱炸裂木屑
    for (const d of this.debris) {
      ctx.save()
      ctx.globalAlpha = Math.min(1, d.life / 12)
      ctx.translate(d.x - this.camera.x, d.y - this.camera.y)
      ctx.rotate(d.rot)
      ctx.fillStyle = d.color
      ctx.fillRect(-d.w / 2, -d.h / 2, d.w, d.h)
      ctx.restore()
    }
    // 气泡粒子 (水下关卡)
    for (const b of this.bubbles) {
      const alpha = (b.life / b.maxLife) * 0.5
      drawBubble(ctx, b.x - this.camera.x, b.y - this.camera.y, b.size, alpha)
    }

    ctx.restore()

    // 水下整体蓝色蒙版 (轻薄淡化 + 简笔水波线，不影响瞄准可读性)
    if (this.level && this.level.theme === 'underwater') {
      ctx.save()
      ctx.fillStyle = 'rgba(10, 40, 100, 0.08)'
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT)
      ctx.strokeStyle = 'rgba(180, 220, 255, 0.08)'
      ctx.lineWidth = 1.5
      for (let i = 0; i < 3; i++) {
        const wy = 60 + i * 90
        ctx.beginPath()
        ctx.moveTo(0, wy)
        for (let x = 0; x < GAME_WIDTH; x += 32) {
          const dir = ((this.frame * 0.5 + i) % 32 > 16) ? -3 : 3
          ctx.quadraticCurveTo(x + 16, wy + dir, x + 32, wy)
        }
        ctx.stroke()
      }
      ctx.restore()
    }

    // Falcon 清屏白光覆盖 (清屏特效 + 简笔星芒)
    if (this.flash > 0) {
      ctx.save()
      ctx.fillStyle = `rgba(255, 255, 230, ${this.flash / 20})`
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT)
      ctx.strokeStyle = `rgba(252, 252, 136, ${Math.min(1, this.flash / 12)})`
      ctx.lineWidth = 1.5
      ctx.lineCap = 'round'
      const cx = GAME_WIDTH / 2
      const cy = GAME_HEIGHT / 2
      const r = 24 + (16 - this.flash) * 4
      ctx.beginPath()
      ctx.moveTo(cx - r, cy)
      ctx.lineTo(cx + r, cy)
      ctx.moveTo(cx, cy - r)
      ctx.lineTo(cx, cy + r)
      ctx.moveTo(cx - r * 0.5, cy - r * 0.5)
      ctx.lineTo(cx + r * 0.5, cy + r * 0.5)
      ctx.moveTo(cx - r * 0.5, cy + r * 0.5)
      ctx.lineTo(cx + r * 0.5, cy - r * 0.5)
      ctx.stroke()
      ctx.restore()
    }

    // 受击方向红闪 (屏幕空间, HUD 之下)
    this.renderDamageEdgeFlash(ctx)

    // Canvas 内覆盖层 / HUD / 虚拟按键（暂停、过关、结算、音效音乐按钮）
    this.ui.renderOverlay(ctx, this)
    this.ui.renderHud(ctx, this)
    // 底部功能按键说明条（网页端键盘操作；右侧"不再显示"可关闭并持久化）
    this.ui.renderKeyGuide(ctx, this)
    this.ui.renderTouchControls(ctx, this)
  }

  // 受击方向提示: 按来伤相对玩家的左右方向, 在对应屏幕边缘点亮渐隐红晕
  // sourceX 为伤害源中心世界坐标; 靠近同 x (地雷/爆炸) 时双侧同时闪
  flashDamageEdge(sourceX) {
    const cx = this.player.x + this.player.w / 2
    this.damageFlash = 20
    this.damageFlashDir = sourceX == null ? 0 : Math.sign(sourceX - cx)
  }

  renderDamageEdgeFlash(ctx) {
    if (this.damageFlash <= 0) return
    const alpha = (this.damageFlash / 20) * 0.5
    const dirs = this.damageFlashDir === 0 ? [-1, 1] : [this.damageFlashDir]
    for (const dir of dirs) {
      const edge = dir < 0 ? 0 : GAME_WIDTH
      const grad = ctx.createLinearGradient(edge, 0, edge - dir * 64, 0)
      grad.addColorStop(0, `rgba(244,48,24,${alpha.toFixed(3)})`)
      grad.addColorStop(1, 'rgba(244,48,24,0)')
      ctx.fillStyle = grad
      ctx.fillRect(dir < 0 ? 0 : GAME_WIDTH - 64, 0, 64, GAME_HEIGHT)
      // 边缘细红线强化方向辨识
      ctx.fillStyle = `rgba(244,48,24,${Math.min(1, alpha * 1.6).toFixed(3)})`
      ctx.fillRect(dir < 0 ? 0 : GAME_WIDTH - 3, 0, 3, GAME_HEIGHT)
    }
  }

  renderMenu() {
    this.ui.renderMenu(this.ctx, this)
  }

  // 触摸控制接口
  setTouch(action, val) {
    this.input.setTouch(action, val)
  }

  toggleSound() {
    const v = this.audio.toggleSound()
    return v
  }

  toggleMusic() {
    const v = this.audio.toggleMusic()
    return v
  }
}
