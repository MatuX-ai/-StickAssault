import { COLORS, TILE } from '../constants.js'
import {
  drawSoldier, drawTurret, drawMech,
  drawFrogman, drawMine, drawJellyfish, drawTorpedo, drawOctopus, drawDeepMech,
  drawEnemyHeli, drawTank, drawSnowmobile, drawSubmarine,
  HEAVY_VEHICLE_GEO, getVehicleMuzzle
} from '../engine/Sprites.js'

// 敌人开火射程上限 (px): 玩家超出此距离时敌人不开火, 避免屏外偷袭
const ENEMY_FIRE_RANGE = 360

// 机甲炮弹 (mechball) 每帧下坠加速度, 与 Bullet 中保持一致
const SHELL_GRAVITY = 0.16

// 给定水平距离 dx (朝向为正) 与高度差 dy (向下为正), 求初速 speed 命中目标的发射角。
// 解抛物线方程 K*tan²a + dx*tan a + (K - dy) = 0, K = g*dx²/(2v²); 取低伸弹道 (较小仰角)。
// 返回局部前向坐标系角度: 0 为水平前向, 负值向上抬升。
function solveShellAngle(dx, dy, speed, gravity = SHELL_GRAVITY) {
  if (dx <= 0.001) return 0
  const k = (gravity * dx * dx) / (2 * speed * speed)
  if (k < 1e-6) return Math.atan2(dy, dx)
  const disc = dx * dx - 4 * k * (k - dy)
  if (disc < 0) {
    // 超出该初速最大射程: 以 45° 最大射程角发射
    return -Math.PI / 4
  }
  const u = (-dx + Math.sqrt(disc)) / (2 * k)
  return Math.atan(u)
}

// 重型载具 (需 10 弹击毁): 敌方武装直升机 / 坦克 / 雪地车 / 潜艇
export const HEAVY_VEHICLE_TYPES = ['heli', 'tank', 'snowmobile', 'submarine']
export const HEAVY_VEHICLE_HP = 10
export function isHeavyVehicleType(type) {
  return HEAVY_VEHICLE_TYPES.includes(type)
}

// 敌人类型集合
// 关卡1-2: soldier | turret | mech | heli | tank
// 关卡3(水下): frogman | mine | jellyfish | torpedo | octopus | deepmech | submarine
// 关卡4-10: 含 heli | tank | snowmobile (雪地关)
// 全局递增 ID: 用于区分"同一个敌人实例" (受击无敌只免疫同一敌人的持续接触)
let enemyIdCounter = 0

export class Enemy {
  // x, y 为**脚底位置** (关卡配置用脚底坐标, 换算成碰撞盒顶部)
  constructor(x, y, type = 'soldier', opts = {}) {
    this.id = ++enemyIdCounter
    this.x = x
    this.type = type
    this.spawnX = x

    // 尺寸配置 (w, h)
    //
    // 高度参照 FC/NES《魂斗罗》原版精灵尺寸 (nesmaps.com Contra sprites):
    //   主角 Bill/Lance 站立 23x34, 士兵 Soldier 16x32, Big Gun Man 32x32
    //   -> 原版士兵与主角**几乎等高**, 子弹能稳定命中。
    // 本项目主角视觉高 44px (碰撞盒 14x22), 故士兵同样取 ~40px 高,
    // 否则蹲下时躯干会整个高过敌人头顶, 子弹从头顶飞过打不到人。
    const sizes = {
      turret: [20, 16], mech: [26, 36],
      frogman: [16, 34], mine: [18, 18], jellyfish: [18, 16],
      torpedo: [20, 12], octopus: [22, 20], deepmech: [30, 40],
      heli: [46, 26], tank: [40, 26], snowmobile: [38, 24], submarine: [46, 22]
    }
    const sz = sizes[type] || [16, 40]
    this.w = sz[0]; this.h = sz[1]
    // y 传脚底 -> 换算为碰撞盒顶部 (敌人从脚下往上长)
    this.y = y - this.h
    this.spawnY = this.y

    this.vx = 0
    this.vy = 0
    this.dir = opts.dir || -1
    this.alive = true
    this.frame = 0
    this.fireTimer = opts.fireDelay !== undefined ? opts.fireDelay : 60
    // 关卡配置间隔整体收紧 25%, 提升火力压迫感 (75-140 → 56-105 帧)
    this.fireInterval = Math.round((opts.fireInterval || 110) * 0.75)
    this.patrolRange = opts.range || 48
    this.activated = false
    this.aimAngle = 0
    this.shotAge = 999 // 距上次开火的帧数 (重型载具炮管后坐动画用, 999 = 未开火)
    this.onGround = false
    this.color = opts.color
    this.telegraph = 0 // 开火前摇剩余帧数 (炮台/机甲/深海机甲)
    this.staggerTimer = 0 // Boss 受闪光弹冲击后的短硬直

    // HP 配置 (重型载具 heli/tank/snowmobile/submarine 需 10 弹击毁)
    const hpMap = {
      turret: 3, mech: 5, frogman: 1, mine: 1, jellyfish: 2, torpedo: 2, octopus: 4, deepmech: 14,
      heli: HEAVY_VEHICLE_HP, tank: HEAVY_VEHICLE_HP, snowmobile: HEAVY_VEHICLE_HP, submarine: HEAVY_VEHICLE_HP
    }
    this.hp = opts.hp !== undefined ? opts.hp : (hpMap[type] || 1)
    this.maxHp = this.hp

    // 分数配置 (opts.score 可覆盖, 用于精英档)
    const scoreMap = {
      turret: 300, mech: 500, frogman: 100, mine: 150, jellyfish: 200, torpedo: 250, octopus: 400, deepmech: 1000,
      heli: 1200, tank: 1200, snowmobile: 1000, submarine: 1000
    }
    this.score = opts.score !== undefined ? opts.score : (scoreMap[type] || 100)

    // 伤害结算节流: 每帧最多受 1 点伤害 (原版铁律), 同帧多弹只结算一次
    this.lastHitFrame = -1
    this.hitFlash = 0 // 受击闪白剩余帧数 (仅视觉)

    // 速度配置
    this.speed = opts.speed || (type === 'deepmech' ? 0.6 : type === 'torpedo' ? 4.0 : type === 'heli' ? 1.1 : type === 'tank' ? 0.55 : type === 'snowmobile' ? 0.9 : type === 'submarine' ? 0.9 : 0.6)

    // 物理特性
    this.usesGravity = !['mine', 'jellyfish', 'torpedo', 'octopus', 'heli', 'submarine'].includes(type)
    this.collidesTerrain = type !== 'jellyfish' && type !== 'heli'

    // 特殊属性
    this.fuseTimer = 0 // 水雷引信
    this.triggered = false // 水雷触发
    this.exploded = false // 爆炸标记 (用于范围伤害)
    this.burstCount = 0 // 深海机甲连发计数
    this.burstTimer = 0 // 连发间隔
  }

  // 固定类敌人 (炮台) 按脚下实际地形贴地。
  //
  // 为什么需要: 关卡配置里的 y 是按"标准地面"(row 13 顶 = 208) 写的, 但同一列
  // 可能是沙丘/高地/流沙坑 —— 硬编码 y 会让炮台陷进土里 (只露炮管) 或浮在半空。
  // 截图现象: 第二关 col112 的炮台沉进沙丘 20px。
  //
  // 关键: 取**炮台中心所在列**的地面高度, 而不是跨越的所有列取最小/最大值。
  //   旧实现用 getGroundTop(x, w) 覆盖整个底座宽度并取 MIN, 炮台横跨两列
  //   且两列地面高度不同时 (如 col112 被地雷占据导致地面在 208, col113 是
  //   沙丘顶在 192) -> 取 MIN=192 会让炮台在 col112 一侧悬空 16px,
  //   底座又嵌进 col113 的沙丘体 —— 正是"炮塔埋在土里"的现象。
  //   改为以中心列为准: 炮台要么完整坐在地面上, 要么完整站在沙丘上。
  //
  // 只处理"贴地固定"的敌人:
  //   - 炮台: 坐在地面上的固定炮位, 必须贴地;
  //   - 章鱼炮台: 关卡配置刻意把它挂在半空 (水下浮空炮位), 不贴地;
  //   - 其他敌人靠重力自行落地, 交给 moveY 处理。
  snapToGround(level) {
    if (!level || !this.usesGravity) return
    if (this.type !== 'turret') return
    const top = this.findTurretGroundTop(level)
    if (top == null) return
    const feet = this.y + this.h
    // 只在明显错位时校正 (容差 1px, 避免每帧抖动)
    if (Math.abs(feet - top) > 1) {
      this.y = top - this.h
      this.spawnY = this.y
      this.vy = 0
    }
  }

  // 炮台落脚点: 以中心列为准; 中心列无实体地面 (坑/悬空) 时,
  // 退而取底座覆盖范围内**离中心最近**的有地面列 (避免炮台整个悬在坑上)。
  // 只认**真正的地面**, 不认浮空平台 (平台顶面不是落脚地)。
  findTurretGroundTop(level) {
    const c0 = Math.floor(this.x / TILE)
    const c1 = Math.floor((this.x + this.w - 0.01) / TILE)
    const center = (this.x + this.w / 2) / TILE
    const cands = []
    for (let c = c0; c <= c1; c++) {
      const top = level.getGroundTop(c * TILE, 1, true)
      if (top != null) cands.push({ c, top, d: Math.abs(c + 0.5 - center) })
    }
    if (cands.length === 0) return null
    cands.sort((a, b) => a.d - b.d)
    return cands[0].top
  }

  update(level, player, audio, spawnBullet) {
    if (!this.alive) return
    this.frame++
    if (this.hitFlash > 0) this.hitFlash--
    if (this.shotAge < 999) this.shotAge++

    // 激活检测
    const dist = Math.abs(player.x - this.x)
    const isHeavyVehicle = isHeavyVehicleType(this.type)
    const activateRange = this.type === 'deepmech' ? 400 : isHeavyVehicle ? 360 : 280
    if (!this.activated && dist < activateRange) {
      this.activated = true
    }
    // 水雷和鱼雷需要更早激活 (鱼雷从远处冲刺)
    if (!this.activated && (this.type === 'torpedo') && dist < 400) {
      this.activated = true
    }
    if (!this.activated) {
      // 未激活的重力敌人也先贴地：避免出生点落在浮空平台下方或半空时一直悬空
      if (this.usesGravity) {
        this.vy = Math.min(this.vy + 0.5, 8)
        this.moveY(level)
      }
      return
    }

    // Boss 短硬直: 停止移动与开火, 但仍受击
    if (this.staggerTimer > 0) {
      this.staggerTimer--
      this.telegraph = 0
      return
    }

    // 开火前摇: 炮台/机甲/重型载具/深海机甲在开火前 12 帧显示枪口闪烁
    const telegraphTypes = this.type === 'turret' || this.type === 'mech' || this.type === 'deepmech' ||
      isHeavyVehicleType(this.type)
    this.telegraph = telegraphTypes
      ? ((this.fireTimer > 0 && this.fireTimer <= 12) || (this.burstCount > 0 && this.burstTimer > 0 && this.burstTimer <= 12) ? 1 : 0)
      : 0

    switch (this.type) {
      case 'turret': this.updateTurret(player, audio, spawnBullet); break
      case 'mech': this.updateMech(level, player, audio, spawnBullet); break
      case 'frogman': this.updateFrogman(level, player, audio, spawnBullet); break
      case 'mine': this.updateMine(player, audio); break
      case 'jellyfish': this.updateJellyfish(player, audio); break
      case 'torpedo': this.updateTorpedo(level, player, audio); break
      case 'octopus': this.updateOctopus(player, audio, spawnBullet); break
      case 'deepmech': this.updateDeepMech(level, player, audio, spawnBullet); break
      case 'heli': this.updateHeli(level, player, audio, spawnBullet); break
      case 'tank': this.updateTank(level, player, audio, spawnBullet); break
      case 'snowmobile': this.updateSnowmobile(level, player, audio, spawnBullet); break
      case 'submarine': this.updateSubmarine(level, player, audio, spawnBullet); break
      default: this.updateSoldier(level, player, audio, spawnBullet); break
    }
  }

  // === 敌方武装直升机: 低空悬停, 追着玩家水平巡弋并点射 ===
  updateHeli(level, player, audio, spawnBullet) {
    const geo = HEAVY_VEHICLE_GEO.heli
    const centerX = this.x + this.w / 2
    this.dir = (player.x + 7) < centerX ? -1 : 1
    const dist = Math.abs(player.x - this.x)
    if (dist > 210) this.vx = this.dir * this.speed
    else if (dist < 120) this.vx = -this.dir * this.speed * 0.8
    else this.vx = 0
    if (this.x < this.spawnX - this.patrolRange) { this.x = this.spawnX - this.patrolRange; this.vx = Math.abs(this.vx) }
    else if (this.x > this.spawnX + this.patrolRange) { this.x = this.spawnX + this.patrolRange; this.vx = -Math.abs(this.vx) }
    this.x += this.vx
    // 悬停上下浮动 (围绕出生高度 ±10px, 飞行不受地形/重力影响)
    const targetY = this.spawnY + Math.sin(this.frame * 0.05) * 10
    this.y += (targetY - this.y) * 0.08

    // 机头航炮瞄准: 从炮塔转轴指向玩家, 角度取局部前向坐标系 (绘制镜像后直接 rotate)
    const pivotX = centerX + this.dir * geo.pivotX * this.w
    const pivotY = this.y + geo.pivotY * this.h
    const dxLocal = (player.x + 7 - pivotX) * this.dir
    const dyLocal = player.y + 8 - pivotY
    let aimed = Math.atan2(dyLocal, Math.max(4, dxLocal))
    if (aimed > 1.45) aimed = 1.45
    if (aimed < -1.45) aimed = -1.45
    this.aimAngle = aimed
    this.fireTimer--
    if (this.fireTimer <= 0 && dist <= 330 && dist <= ENEMY_FIRE_RANGE) {
      const speed = 4.4
      const a = this.aimAngle
      const m = getVehicleMuzzle('heli', this.x, this.y, this.w, this.h, this.dir, a)
      spawnBullet(m.x, m.y,
        this.dir * Math.cos(a) * speed, Math.sin(a) * speed, '#fc6428', 'normal', false)
      this.fireTimer = this.fireInterval
      this.shotAge = 0
      audio.shoot()
    }
  }

  // === 坦克 / 雪地车 共用的地面载具 AI: 缓慢推进 + 抛物线炮击 ===
  updateGroundVehicle(level, player, audio, spawnBullet, cfg) {
    const geo = HEAVY_VEHICLE_GEO[this.type] || HEAVY_VEHICLE_GEO.tank
    const centerX0 = this.x + this.w / 2
    this.dir = (player.x + 7) < centerX0 ? -1 : 1
    const dist = Math.abs(player.x - this.x)
    if (dist > cfg.stopFar) this.vx = this.dir * this.speed
    else if (dist < cfg.stopNear) this.vx = -this.dir * this.speed * 0.4
    else this.vx = 0

    if (this.x < this.spawnX - this.patrolRange) { this.x = this.spawnX - this.patrolRange; this.vx = Math.abs(this.vx) }
    else if (this.x > this.spawnX + this.patrolRange) { this.x = this.spawnX + this.patrolRange; this.vx = -Math.abs(this.vx) }

    this.vy += 0.5
    if (this.vy > 8) this.vy = 8
    this.moveX(level)
    this.moveY(level)

    // 炮塔瞄准: 以移动后的位置, 从炮塔转轴朝玩家解带重力补偿的发射角
    const centerX = this.x + this.w / 2
    const targetX = player.x + 7
    const targetY = player.y + 8
    this.dir = targetX < centerX ? -1 : 1
    const pivotX = centerX + this.dir * geo.pivotX * this.w
    const pivotY = this.y + geo.pivotY * this.h
    const dxLocal = Math.max(12, (targetX - pivotX) * this.dir)
    const dyLocal = targetY - pivotY
    // 弹药初速需覆盖开火射程: 按 mechball 重力 0.16 反解仰角
    const shellSpeed = cfg.shellSpeed
    let aimed = solveShellAngle(dxLocal, dyLocal, shellSpeed)
    if (aimed > 0.45) aimed = 0.45
    if (aimed < -1.25) aimed = -1.25
    this.aimAngle = aimed

    this.fireTimer--
    if (this.fireTimer <= 0 && dist < cfg.fireRange && dist <= ENEMY_FIRE_RANGE &&
        Math.abs(player.y - this.y) < 140) {
      const a = this.aimAngle
      const m = getVehicleMuzzle(this.type, this.x, this.y, this.w, this.h, this.dir, a)
      spawnBullet(m.x, m.y,
        this.dir * Math.cos(a) * shellSpeed, Math.sin(a) * shellSpeed, '#fc4c28', 'mechball', false)
      this.fireTimer = this.fireInterval
      this.shotAge = 0
      audio.fireball()
    }
  }

  updateTank(level, player, audio, spawnBullet) {
    // 初速 6.2: 最大射程 v²/g ≈ 240px, 覆盖 130~180 的停车射击距离
    this.updateGroundVehicle(level, player, audio, spawnBullet, {
      stopFar: 180, stopNear: 130, fireRange: 230, shellSpeed: 6.2
    })
  }

  updateSnowmobile(level, player, audio, spawnBullet) {
    // 初速 6.6: 最大射程 v²/g ≈ 272px, 覆盖 90~150 的停车射击距离
    this.updateGroundVehicle(level, player, audio, spawnBullet, {
      stopFar: 150, stopNear: 90, fireRange: 240, shellSpeed: 6.6
    })
  }

  // === 敌方潜艇: 水下巡弋, 发射鱼雷 ===
  updateSubmarine(level, player, audio, spawnBullet) {
    const geo = HEAVY_VEHICLE_GEO.submarine
    const centerX = this.x + this.w / 2
    this.dir = (player.x + 7) < centerX ? -1 : 1
    const dist = Math.abs(player.x - this.x)
    if (dist > 230) this.vx = this.dir * this.speed
    else if (dist < 130) this.vx = -this.dir * this.speed * 0.7
    else this.vx = 0
    if (this.x < this.spawnX - this.patrolRange) { this.x = this.spawnX - this.patrolRange; this.vx = Math.abs(this.vx) }
    else if (this.x > this.spawnX + this.patrolRange) { this.x = this.spawnX + this.patrolRange; this.vx = -Math.abs(this.vx) }
    this.x += this.vx
    // 水下轻微浮沉
    const targetY = this.spawnY + Math.sin(this.frame * 0.04) * 8
    this.y += (targetY - this.y) * 0.06

    // 艇艏鱼雷管瞄准: 从发射管轴心指向玩家 (鱼雷无重力, 直线命中)
    const pivotX = centerX + this.dir * geo.pivotX * this.w
    const pivotY = this.y + geo.pivotY * this.h
    const dxLocal = (player.x + 7 - pivotX) * this.dir
    const dyLocal = player.y + 8 - pivotY
    let aimed = Math.atan2(dyLocal, Math.max(8, dxLocal))
    if (aimed > 0.75) aimed = 0.75
    if (aimed < -0.75) aimed = -0.75
    this.aimAngle = aimed

    this.fireTimer--
    if (this.fireTimer <= 0 && dist <= 340 && dist <= ENEMY_FIRE_RANGE) {
      const speed = 4.2
      const a = this.aimAngle
      const m = getVehicleMuzzle('submarine', this.x, this.y, this.w, this.h, this.dir, a)
      spawnBullet(m.x, m.y,
        this.dir * Math.cos(a) * speed, Math.sin(a) * speed, '#fc8c28', 'torpedo', false)
      this.fireTimer = this.fireInterval
      this.shotAge = 0
      audio.fireball()
    }
  }

  // === 青蛙兵: 类似步兵, 发射鱼雷弹 ===
  updateFrogman(level, player, audio, spawnBullet) {
    this.dir = player.x < this.x ? -1 : 1
    this.vx = this.dir * this.speed
    if (this.x < this.spawnX - this.patrolRange) { this.x = this.spawnX - this.patrolRange; this.dir = 1 }
    else if (this.x > this.spawnX + this.patrolRange) { this.x = this.spawnX + this.patrolRange; this.dir = -1 }

    this.vy += 0.5
    if (this.vy > 8) this.vy = 8
    this.moveX(level)
    this.moveY(level)
    if (this.vx === 0) this.dir = -this.dir

    this.fireTimer--
    // 屏外禁射: 仅当玩家在开火射程内才开火 (避免屏外偷袭)
    if (this.fireTimer <= 0 && Math.abs(player.y - this.y) < 80 &&
        Math.abs(player.x - this.x) <= ENEMY_FIRE_RANGE) {
      const bx = this.dir > 0 ? this.x + this.w : this.x - 6
      const by = this.y + 9
      spawnBullet(bx, by, this.dir * 4.5, 0, '#fc8c28', 'torpedo', false)
      this.fireTimer = this.fireInterval
      audio.machineGun()
    }
  }

  // === 水雷: 静止, 靠近引爆 ===
  updateMine(player, audio) {
    const dx = player.x + player.w / 2 - (this.x + this.w / 2)
    const dy = player.y + player.h / 2 - (this.y + this.h / 2)
    const distSq = dx * dx + dy * dy

    if (!this.triggered && distSq < 40 * 40) {
      this.triggered = true
      this.fuseTimer = 20 // 20帧引信
    }

    if (this.triggered) {
      this.fuseTimer--
      if (this.fuseTimer <= 0) {
        // 引爆
        this.alive = false
        this.exploded = true
        audio.explosion()
      }
    }
  }

  // === 水母: 正弦上下浮动, 接触伤害 ===
  updateJellyfish(player, audio) {
    // 正弦运动 (围绕出生点上下浮动)
    const amplitude = 32
    const targetY = this.spawnY + Math.sin(this.frame * 0.04) * amplitude
    this.y += (targetY - this.y) * 0.1
    // 轻微水平漂移
    this.x += Math.sin(this.frame * 0.02) * 0.3
  }

  // === 鱼雷: 高速直线冲刺, 撞墙消失 ===
  updateTorpedo(level, player, audio) {
    // 朝玩家方向冲刺
    this.vx = this.dir * this.speed
    this.x += this.vx

    // 检测墙壁碰撞
    if (this.collidesTerrain) {
      const tiles = level.getSolidTiles(this.x, this.y, this.w, this.h)
      if (tiles.length > 0) {
        // 撞墙, 自爆
        this.alive = false
        this.exploded = true
        audio.explosion()
      }
    }

    // 超出关卡边界则消失
    if (this.x < -40 || this.x > level.width + 40) {
      this.alive = false
    }
  }

  // === 章鱼炮台: 固定, 3发散射墨弹 ===
  updateOctopus(player, audio, spawnBullet) {
    const cx = this.x + this.w / 2
    const cy = this.y + this.h / 2
    this.aimAngle = Math.atan2(player.y - cy, player.x - cx)

    this.fireTimer--
    // 屏外禁射: 仅当玩家在开火射程内才开火 (避免屏外偷袭)
    if (this.fireTimer <= 0 && Math.abs(player.x - this.x) <= ENEMY_FIRE_RANGE) {
      const speed = 4.5
      const baseAngle = this.aimAngle
      const spreads = [-0.3, 0, 0.3] // 3发散射
      for (const sp of spreads) {
        const a = baseAngle + sp
        const bvx = Math.cos(a) * speed
        const bvy = Math.sin(a) * speed
        spawnBullet(cx + bvx * 3, cy + bvy * 3, bvx, bvy, '#383848', 'ink', false)
      }
      this.fireTimer = this.fireInterval
      audio.shoot()
    }
  }

  // === 深海机甲 (BOSS): 追踪 + 鱼雷连发 ===
  updateDeepMech(level, player, audio, spawnBullet) {
    this.dir = player.x < this.x ? -1 : 1
    const distToPlayer = Math.abs(player.x - this.x)

    // 缓慢追踪
    if (distToPlayer > 120) {
      this.vx = this.dir * this.speed
    } else if (distToPlayer < 80) {
      this.vx = -this.dir * this.speed * 0.5
    } else {
      this.vx = 0
    }

    // 限制巡逻范围 (BOSS活动范围更大)
    const bossRange = this.patrolRange
    if (this.x < this.spawnX - bossRange) { this.x = this.spawnX - bossRange; this.vx = Math.abs(this.vx) }
    else if (this.x > this.spawnX + bossRange) { this.x = this.spawnX + bossRange; this.vx = -Math.abs(this.vx) }

    // 重力
    this.vy += 0.5
    if (this.vy > 8) this.vy = 8
    this.moveX(level)
    this.moveY(level)

    // 瞄准
    const cx = this.x + this.w / 2
    const cy = this.y + 13
    this.aimAngle = Math.atan2(player.y - cy, player.x - cx)
    if (this.aimAngle > 0.6) this.aimAngle = 0.6
    if (this.aimAngle < -1.2) this.aimAngle = -1.2

    // 鱼雷连发 (3连发)
    if (this.burstCount > 0) {
      this.burstTimer--
      if (this.burstTimer <= 0) {
        this.fireTorpedo(audio, spawnBullet)
        this.burstCount--
        this.burstTimer = 8 // 连发间隔
      }
    } else {
      this.fireTimer--
      if (this.fireTimer <= 0 && distToPlayer < 350 && distToPlayer <= ENEMY_FIRE_RANGE) {
        this.burstCount = 3 // 开始一轮3连发
        this.burstTimer = 0
        this.fireTimer = this.fireInterval
      }
    }
  }

  fireTorpedo(audio, spawnBullet) {
    const bx = this.dir > 0 ? this.x + this.w + 4 : this.x - 10
    const by = this.y + 13
    const speed = 4.5
    spawnBullet(bx, by, this.dir * speed, 0, '#fc8c28', 'torpedo', false)
    audio.fireball()
  }

  // === 原有敌人 AI ===
  updateSoldier(level, player, audio, spawnBullet) {
    this.dir = player.x < this.x ? -1 : 1
    this.vx = this.dir * this.speed
    if (this.x < this.spawnX - this.patrolRange) { this.x = this.spawnX - this.patrolRange; this.dir = 1 }
    else if (this.x > this.spawnX + this.patrolRange) { this.x = this.spawnX + this.patrolRange; this.dir = -1 }

    this.vy += 0.5
    if (this.vy > 8) this.vy = 8
    this.moveX(level)
    this.moveY(level)
    if (this.vx === 0) this.dir = -this.dir

    this.fireTimer--
    // 屏外禁射: 仅当玩家在开火射程内才开火 (避免屏外偷袭)
    if (this.fireTimer <= 0 && Math.abs(player.y - this.y) < 60 &&
        Math.abs(player.x - this.x) <= ENEMY_FIRE_RANGE) {
      const bx = this.dir > 0 ? this.x + this.w : this.x - 4
      const by = this.y + 9
      spawnBullet(bx, by, this.dir * 4.5, 0, '#fcd028', 'normal', false)
      this.fireTimer = this.fireInterval
      audio.machineGun()
    }
  }

  updateMech(level, player, audio, spawnBullet) {
    this.dir = player.x < this.x ? -1 : 1
    const distToPlayer = Math.abs(player.x - this.x)
    if (distToPlayer > 80) { this.vx = this.dir * this.speed }
    else if (distToPlayer < 50) { this.vx = -this.dir * this.speed * 0.5 }
    else { this.vx = 0 }

    if (this.x < this.spawnX - this.patrolRange) { this.x = this.spawnX - this.patrolRange; this.vx = Math.abs(this.vx) }
    else if (this.x > this.spawnX + this.patrolRange) { this.x = this.spawnX + this.patrolRange; this.vx = -Math.abs(this.vx) }

    this.vy += 0.5
    if (this.vy > 8) this.vy = 8
    this.moveX(level)
    this.moveY(level)

    const cx = this.x + this.w / 2
    const cy = this.y + 13
    this.aimAngle = Math.atan2(player.y - cy, player.x - cx)
    if (this.aimAngle > 0.6) this.aimAngle = 0.6
    if (this.aimAngle < -1.2) this.aimAngle = -1.2

    this.fireTimer--
    if (this.fireTimer <= 0 && distToPlayer < 280 && distToPlayer <= ENEMY_FIRE_RANGE &&
        Math.abs(player.y - this.y) < 120) {
      const bx = this.dir > 0 ? this.x + this.w + 4 : this.x - 8
      const by = this.y + 13
      // 机甲炮弹: **会飞行的实体弹** (type='mechball'), 撞地形消失, 可被玩家子弹抵消。
      // 不复用玩家的火焰流 'fireball', 以区分敌方弹道与判定。
      spawnBullet(bx, by, this.dir * 4, -0.6, '#fc4c28', 'mechball', false)
      this.fireTimer = this.fireInterval
      audio.fireball()
    }
  }

  updateTurret(player, audio, spawnBullet) {
    const cx = this.x + this.w / 2
    const cy = this.y + 6
    this.aimAngle = Math.atan2(player.y - cy, player.x - cx)
    if (this.aimAngle > 0.5) this.aimAngle = 0.5
    if (this.aimAngle < -1.3) this.aimAngle = -1.3

    this.fireTimer--
    // 屏外禁射: 仅当玩家在开火射程内才开火 (避免屏外偷袭)
    if (this.fireTimer <= 0 && Math.abs(player.x - this.x) <= ENEMY_FIRE_RANGE) {
      const speed = 5
      const bvx = Math.cos(this.aimAngle) * speed
      const bvy = Math.sin(this.aimAngle) * speed
      spawnBullet(cx + bvx * 2, cy + bvy * 2, bvx, bvy, '#fc6428', 'normal', false)
      this.fireTimer = this.fireInterval
      audio.shoot()
    }
  }

  // === 物理移动 ===
  moveX(level) {
    if (!this.collidesTerrain || this.type === 'turret' || this.type === 'octopus' || this.type === 'mine') return
    this.x += this.vx
    const tiles = level.getSolidTiles(this.x, this.y, this.w, this.h)
    for (const t of tiles) {
      if (this.vx > 0) this.x = t.x - this.w
      else if (this.vx < 0) this.x = t.x + t.w
      this.vx = 0
    }
  }

  moveY(level) {
    if (!this.usesGravity) return
    this.y += this.vy
    this.onGround = false
    const tiles = level.getSolidTiles(this.x, this.y, this.w, this.h)
    for (const t of tiles) {
      if (this.vy > 0) {
        this.y = t.y - this.h
        this.vy = 0
        this.onGround = true
      } else if (this.vy < 0) {
        this.y = t.y + t.h
        this.vy = 0
      }
    }
  }

  // 受击结算: 每帧最多 1 点伤害 (原版 Boss 铁律)
  // frame 为逻辑帧号 (Enemy.update 每帧 +1), 同一帧内多次命中只结算一次
  takeHit(dmg, audio, frame = -1) {
    if (frame >= 0) {
      if (this.lastHitFrame === frame) return false
      this.lastHitFrame = frame
    }
    this.hp -= dmg
    this.hitFlash = 2 // 受击闪白 2 帧 (仅视觉)
    audio.hit()
    if (this.hp <= 0) {
      this.alive = false
      // 炮台/机甲/章鱼等机械类被击毁时播完整爆炸声 (原炮台只播 enemyDie, 听感像放屁)
      if (this.isExplosive) {
        audio.explosion()
        audio.enemyDie()
      } else if (this.type === 'mine') {
        this.exploded = true
        audio.explosion()
      } else {
        audio.enemyDie()
      }
    }
    return true
  }

  // 直接清除 (闪光弹/关底清场): 不走伤害节流, 也不计入每帧伤害
  kill(audio) {
    if (!this.alive) return
    this.alive = false
    if (this.isExplosive) {
      audio.explosion()
      audio.enemyDie()
    } else if (this.type === 'mine') {
      this.exploded = true
      audio.explosion()
    } else {
      audio.enemyDie()
    }
  }

  get isExplosive() {
    return this.type === 'mech' || this.type === 'deepmech' || this.type === 'turret' || this.type === 'octopus' ||
      isHeavyVehicleType(this.type)
  }

  // 受击闪白: 在精灵之上叠一层浅色轮廓 + 淡填充 (仅视觉, 不改碰撞/伤害)
  drawHitFlash(ctx, sx, sy) {
    if (this.hitFlash <= 0) return
    ctx.save()
    // 淡填充 (让受击体块整体提亮)
    ctx.globalAlpha = 0.32
    ctx.fillStyle = COLORS.text
    ctx.fillRect(sx, sy, this.w, this.h)
    // 高对比轮廓
    ctx.globalAlpha = 0.9
    ctx.strokeStyle = COLORS.text
    ctx.lineWidth = 2
    ctx.strokeRect(sx - 1, sy - 1, this.w + 2, this.h + 2)
    ctx.restore()
  }

  // 重型载具开火后坐量 (0~1, 5 帧内衰减), 仅视觉
  getRecoil() {
    return this.shotAge < 5 ? 1 - this.shotAge / 5 : 0
  }

  draw(ctx, camera) {
    const sx = this.x - camera.x
    const sy = this.y - camera.y
    const recoil = this.getRecoil()
    switch (this.type) {
      case 'turret': drawTurret(ctx, sx, sy, this.w, this.h, this.aimAngle); break
      case 'mech': drawMech(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.aimAngle); break
      case 'frogman': drawFrogman(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.color); break
      case 'mine': drawMine(ctx, sx, sy, this.w, this.h, this.frame); break
      case 'jellyfish': drawJellyfish(ctx, sx, sy, this.w, this.h, this.frame); break
      case 'torpedo': drawTorpedo(ctx, sx, sy, this.w, this.h, this.dir, this.frame); break
      case 'octopus': drawOctopus(ctx, sx, sy, this.w, this.h, this.frame, this.aimAngle); break
      case 'deepmech': drawDeepMech(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.aimAngle); break
      case 'heli': drawEnemyHeli(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.aimAngle, recoil); break
      case 'tank': drawTank(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.aimAngle, recoil); break
      case 'snowmobile': drawSnowmobile(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.aimAngle, recoil); break
      case 'submarine': drawSubmarine(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.aimAngle, recoil); break
      default: drawSoldier(ctx, sx, sy, this.w, this.h, this.dir, this.frame, this.color); break
    }
    // 受击闪白 (2 帧): 命中可读性
    this.drawHitFlash(ctx, sx, sy)
    // 开火前摇: 枪口处绘制闪烁预警点, 沿用既有调色板
    if (this.telegraph > 0 && this.fireTimer > 0) {
      let mx, my
      if (this.type === 'turret') {
        mx = sx + this.w / 2 + Math.cos(this.aimAngle) * (this.w / 2 + 2)
        my = sy + 6 + Math.sin(this.aimAngle) * (this.w / 2 + 2)
      } else if (isHeavyVehicleType(this.type)) {
        // 重型载具: 预警环画在真实炮口 (与出弹点同一几何)
        const m = getVehicleMuzzle(this.type, sx, sy, this.w, this.h, this.dir, this.aimAngle)
        mx = m.x
        my = m.y
      } else {
        mx = this.dir > 0 ? sx + this.w + 4 : sx - 8
        my = sy + 13
      }
      ctx.save()
      ctx.strokeStyle = COLORS.explosion
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(mx, my, this.frame % 4 < 2 ? 2.5 : 4, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }
}
