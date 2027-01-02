import {
  PLAYER_SPEED, JUMP_POWER, PLAYER_W, PLAYER_H, PLAYER_H_CROUCH, PLAYER_H_PRONE,
  GRAVITY, MAX_FALL, WEAPONS, DEFAULT_WEAPON, FALCON_LETTER,
  INVULN_FRAMES, DROP_THROUGH_FRAMES, PRONE_HOLD_FRAMES,
  SWIM_SPEED, SWIM_BUOYANCY, SWIM_FRICTION, SWIM_UP_POWER, AIR_SPEED_MULT,
  FLIP_SPEED, PLAYER_MAX_HP, HIT_INVULN_FRAMES,
  PLAYER_GRENADES, GRENADE_SPEED, GRENADE_LIFT, GRENADE_GRAVITY, GRENADE_FUSE
} from '../constants.js'
import { drawPlayer, getGunGeometry } from '../engine/Sprites.js'

export class Player {
  constructor(x, y) {
    this.x = x
    this.y = y
    this.w = PLAYER_W
    this.h = PLAYER_H
    this.vx = 0
    this.vy = 0
    this.dir = 1
    this.onGround = false
    this.crouch = false
    this.prone = false        // 卧倒 (长按 ↓)
    this.proneHold = 0       // ↓ 按住的帧数 (达到阈值切卧倒)
    this.aim = 0 // 弧度, 0=水平, 负=上, 正=下
    this.state = 'stand'
    this.frame = 0
    this.alive = true
    this.lives = 3
    this.hp = PLAYER_MAX_HP   // 当前血量 (每条命 3 格)
    this.maxHp = PLAYER_MAX_HP
    this.hitFlash = 0        // 受击闪红剩余帧 (仅视觉)
    // 无敌帧分两类:
    //   spawnInvuln —— 开局/复活无敌 (完全免疫, 玩家此时无法操作)
    //   invuln      —— 受击后短暂无敌 (**只免疫同一伤害源**, 其他来源照常扣血)
    this.invuln = 0
    this.spawnInvuln = 0
    this.lastHitSource = null // 上次受击的伤害源标识 (同源重复命中被吞掉)
    this.lastHitFrame = -1   // 上次受击的帧号 (同帧只结算一次)
    this.fireTimer = 0
    this.weapon = DEFAULT_WEAPON // 开局/死亡默认 Normal
    // 手雷: 出厂配 5 颗 (可炸地雷排雷 / 炸敌人 / 炸弹药箱清障)
    this.grenades = PLAYER_GRENADES
    this.maxGrenades = PLAYER_GRENADES
    // 角色配色变体: 'red' = 1P (默认, 红头带), 'blue' = 2P (蓝头带)
    // 只影响头带颜色, 不影响任何逻辑。
    this.variant = 'red'
    this.deathTimer = 0
    this.respawnTimer = 0
    this.spawnX = x
    this.spawnY = y
    this.dropThroughTimer = 0 // ↓+跳 下穿薄平台窗口
    // 游泳状态
    this.swimming = false
    this.justEnteredWater = false
    this.justExitedWater = false
    // 空翻 (蜷身空翻): 跳跃时身体绕中心旋转, 枪口随之转动
    this.somersaulting = false
    this.flipStarted = false
    this.flipAngle = 0
    this.flipDir = 1
  }

  reset(x, y) {
    this.x = x; this.y = y
    this.vx = 0; this.vy = 0
    this.w = PLAYER_W; this.h = PLAYER_H
    this.dir = 1; this.onGround = false; this.crouch = false
    this.prone = false; this.proneHold = 0
    this.aim = 0; this.state = 'stand'; this.frame = 0
    this.alive = true
    // 开局/复活: 完全无敌 (spawnInvuln), 受击无敌另算
    this.invuln = 0
    this.spawnInvuln = INVULN_FRAMES
    this.lastHitSource = null
    this.lastHitFrame = -1
    this.hp = PLAYER_MAX_HP; this.maxHp = PLAYER_MAX_HP; this.hitFlash = 0
    this.fireTimer = 0; this.weapon = DEFAULT_WEAPON
    // 复活补满手雷 (与血量一样, 复活即回满, 避免复活后无手雷可用)
    this.grenades = this.maxGrenades
    this.deathTimer = 0; this.respawnTimer = 0
    this.dropThroughTimer = 0
    this.swimming = false
    this.justEnteredWater = false
    this.justExitedWater = false
    this.somersaulting = false
    this.flipStarted = false
    this.flipAngle = 0
    this.flipDir = 1
  }

  // 检测玩家中心是否在水域内
  checkInWater(level) {
    if (!level.data.waterZones) return false
    const cx = this.x + this.w / 2
    const cy = this.y + this.h / 2
    for (const z of level.data.waterZones) {
      if (cx >= z.x && cx <= z.x + z.w && cy >= z.y && cy <= z.y + z.h) {
        return true
      }
    }
    return false
  }

  update(input, level, audio, spawnBullet) {
    this.frame++
    if (!this.alive) {
      this.deathTimer++
      if (this.deathTimer > 90) {
        this.respawnTimer++
      }
      return
    }

    // 水域检测 + 出入水事件
    this.justEnteredWater = false
    this.justExitedWater = false
    const wasSwimming = this.swimming
    this.swimming = this.checkInWater(level)
    if (this.swimming && !wasSwimming) {
      this.justEnteredWater = true
    } else if (!this.swimming && wasSwimming) {
      this.justExitedWater = true
    }

    if (this.invuln > 0) this.invuln--
    if (this.spawnInvuln > 0) this.spawnInvuln--
    if (this.fireTimer > 0) this.fireTimer--
    if (this.hitFlash > 0) this.hitFlash--

    if (this.swimming) {
      this.updateSwimming(input, level, audio, spawnBullet)
    } else {
      this.updatePlatformer(input, level, audio, spawnBullet)
    }

    // 边界
    if (this.x < 0) this.x = 0
    if (this.x + this.w > level.width) this.x = level.width - this.w
    if (this.y < 0) { this.y = 0; this.vy = 0 }
    if (this.y > level.height + 40) {
      this.die(audio, 'aiya') // 掉沟里: "哎呀——"
    }
  }

  // === 游泳物理 ===
  updateSwimming(input, level, audio, spawnBullet) {
    const movingLeft = input.left && !input.right
    const movingRight = input.right && !input.left
    const movingUp = input.up || input.jump // 跳跃键 = 上浮
    const movingDown = input.down && !input.up

    // 蹲下在水下禁用
    this.crouch = false
    this.h = PLAYER_H

    // 水平移动
    if (movingLeft) { this.vx = -SWIM_SPEED; this.dir = -1 }
    else if (movingRight) { this.vx = SWIM_SPEED; this.dir = 1 }
    else { this.vx *= SWIM_FRICTION; if (Math.abs(this.vx) < 0.1) this.vx = 0 }

    // 垂直移动 (上浮键 / 下潜键 + 浮力)
    if (movingUp) {
      this.vy -= SWIM_UP_POWER * 0.3 // 持续上浮推力
      if (this.vy < -SWIM_SPEED * 1.5) this.vy = -SWIM_SPEED * 1.5
    } else if (movingDown) {
      this.vy += SWIM_UP_POWER * 0.3
      if (this.vy > SWIM_SPEED * 1.5) this.vy = SWIM_SPEED * 1.5
    } else {
      // 无输入时: 浮力 + 阻力
      this.vy += SWIM_BUOYANCY
      this.vy *= SWIM_FRICTION
      if (Math.abs(this.vy) < 0.1) this.vy = 0
    }

    // 八方向瞄准
    if (movingUp && movingLeft) { this.aim = -0.75; this.dir = -1 }
    else if (movingUp && movingRight) { this.aim = -0.75; this.dir = 1 }
    else if (movingDown && movingLeft) { this.aim = 0.75; this.dir = -1 }
    else if (movingDown && movingRight) { this.aim = 0.75; this.dir = 1 }
    else if (movingUp) { this.aim = -1.1 }
    else if (movingDown) { this.aim = 1.1 }
    else { this.aim = 0 }

    // 射击
    if (input.shoot && this.fireTimer <= 0) {
      const w = WEAPONS[this.weapon]
      // fire() 返回 false 表示被"同屏弹数上限"拒绝: 不播音效、不进入射击间隔
      if (this.fire(level, audio, spawnBullet)) this.fireTimer = w.interval
    }

    // 投掷手雷 (水下同样可投: 引信照常走, 爆炸伤害照常结算)
    if (input.grenadePressed) {
      this.throwGrenade(level, audio, spawnBullet)
    }

    // 物理移动 + 碰撞
    this.moveX(level)
    this.moveY(level)

    // 状态 (游泳时用 run 表示移动, stand 表示静止)
    if (this.vx !== 0 || this.vy !== 0) this.state = 'run'
    else this.state = 'stand'
  }

  // === 平台跳跃物理 ===
  updatePlatformer(input, level, audio, spawnBullet) {
    const movingLeft = input.left && !input.right
    const movingRight = input.right && !input.left
    const aimUp = input.up && !input.down
    const aimDown = input.down && !input.up

    // ↓ 键: 两段式姿态 —— 轻按=下蹲, 长按=卧倒 (原版魂斗罗的下蹲/卧倒切换)
    //   wantCrouch: 按住 ↓ (未达卧倒时长)
    //   wantProne : 继续按住 ↓ 超过 PRONE_HOLD_FRAMES -> 卧倒
    //   卧倒时不能移动/跳跃; 松开 ↓ 立刻恢复站立。
    const holdingDown = input.down && !aimUp && this.onGround
    this.proneHold = holdingDown ? this.proneHold + 1 : 0
    const wantProne = holdingDown && this.proneHold >= PRONE_HOLD_FRAMES
    const wantCrouch = holdingDown && !wantProne && !movingLeft && !movingRight

    // 蹲起/站立时锚定脚底位置 (高度变化时调整y, 避免悬空导致onGround抖动)
    const newH = wantProne ? PLAYER_H_PRONE : wantCrouch ? PLAYER_H_CROUCH : PLAYER_H
    if (newH !== this.h) {
      if (newH > this.h) {
        // 站起: 检查头顶是否有遮挡
        const headTiles = level.getSolidTiles(this.x, this.y - (newH - this.h), this.w, newH)
        if (headTiles.length > 0) {
          // 头顶有障碍物, 保持低姿态 (卧倒优先)
          this.crouch = !wantProne
          this.prone = wantProne
          this.h = wantProne ? PLAYER_H_PRONE : PLAYER_H_CROUCH
        } else {
          this.y -= newH - this.h
          this.h = newH
          this.crouch = wantCrouch
          this.prone = wantProne
        }
      } else {
        // 蹲下/卧倒: 底部锚定 (y下移, 脚底不动)
        this.y += this.h - newH
        this.h = newH
        this.crouch = wantCrouch
        this.prone = wantProne
      }
    } else {
      this.crouch = wantCrouch
      this.prone = wantProne
    }

    if (this.crouch || this.prone) {
      this.vx = 0
    } else {
      // 空中不比地面更快; 跳跃高度/滞空保持不变
      const speed = this.onGround ? PLAYER_SPEED : PLAYER_SPEED * AIR_SPEED_MULT
      if (movingLeft) { this.vx = -speed; this.dir = -1 }
      else if (movingRight) { this.vx = speed; this.dir = 1 }
      else { this.vx = 0 }
    }

    // ↓+跳 下穿脚下薄平台 (实心地面不可穿; 按↓在实地上不触发跳跃)
    const dropUnder = input.down && input.jumpPressed && this.onGround &&
      level.hasDropThroughUnder(this.x, this.y, this.w, this.h)
    if (dropUnder) {
      this.dropThroughTimer = DROP_THROUGH_FRAMES
      this.onGround = false
      this.vy = 1.5
      this.somersaulting = false
      this.flipStarted = false
      this.flipAngle = 0
    } else if (input.jumpPressed && this.onGround && !input.down) {
      this.vy = -JUMP_POWER
      this.onGround = false
      // 空翻: 仅视觉动画, 枪口方向由 aim 决定
      this.somersaulting = true
      this.flipStarted = false
      this.flipAngle = 0
      this.flipDir = this.dir >= 0 ? 1 : -1
      audio.jump()
    }

    // 地面/空中八向瞄准: 上/斜上/下/斜下/水平
    // 卧倒/下蹲时只能水平瞄准 (身体贴地, 无法举枪向上)
    if (aimUp && !this.prone) {
      this.aim = (movingLeft || movingRight) ? -0.75 : -1.1
    } else if (aimDown && !this.onGround) {
      this.aim = (movingLeft || movingRight) ? 0.75 : 1.1
    } else {
      this.aim = 0
    }

    if (input.shoot && this.fireTimer <= 0) {
      const w = WEAPONS[this.weapon]
      // fire() 返回 false 表示被"同屏弹数上限"拒绝: 不播音效、不进入射击间隔,
      // 下帧继续尝试, 避免出现"音效响了但没有子弹"。
      if (this.fire(level, audio, spawnBullet)) this.fireTimer = w.interval
    }

    // 投掷手雷 (按键边沿触发, 每次按键只投 1 颗)
    if (input.grenadePressed) {
      this.throwGrenade(level, audio, spawnBullet)
    }

    this.vy += GRAVITY
    if (this.vy > MAX_FALL) this.vy = MAX_FALL

    this.moveX(level)
    this.moveY(level)

    // 空翻旋转: 真正离地后开始绕身体中心旋转, 落地时复位
    if (this.somersaulting) {
      if (this.flipStarted) {
        // 已在空中: 落地则复位, 否则继续转
        if (this.onGround) {
          this.somersaulting = false
          this.flipStarted = false
          this.flipAngle = 0
        } else {
          this.flipAngle += FLIP_SPEED * this.flipDir
        }
      } else if (!this.onGround) {
        // 起跳后首次离地, 正式开始空翻
        this.flipStarted = true
        this.flipAngle += FLIP_SPEED * this.flipDir
      }
    }

    if (!this.onGround) this.state = 'jump'
    else if (this.prone) this.state = 'prone'
    else if (this.crouch) this.state = 'crouch'
    else if (this.vx !== 0) this.state = 'run'
    else this.state = 'stand'

    if (this.dropThroughTimer > 0) this.dropThroughTimer--
  }

  // aim 值 → 绝对弧度 (仅表示朝向, 左右由 dir 决定)
  getAimAngle() {
    if (this.aim === -1.1) return -Math.PI / 2
    if (this.aim === 1.1) return Math.PI / 2
    if (this.aim === -0.75) return -Math.PI / 4
    if (this.aim === 0.75) return Math.PI / 4
    return 0
  }

  // 原版 GUN 变量编号 (供 Boss HP 公式使用)
  get weaponGun() {
    return (WEAPONS[this.weapon] && WEAPONS[this.weapon].gun) || 0
  }

  // 枪口伸出碰撞盒约 17px; 贴石柱/墙壁时枪口会埋进实体瓦片, 子弹首帧即被地形吞掉,
  // 表现为"开枪没有反应"。仅当出生点在实体内时沿反方向回退到玩家身前空位;
  // 空旷处仍严格等于绘制枪口坐标 (与 check-muzzle 一致)。
  findFreeMuzzle(level, mx, my, boxW, boxH, dirX, dirY) {
    if (!level || level.getSolidTiles(mx - boxW / 2, my - boxH / 2, boxW, boxH).length === 0) {
      return { x: mx, y: my, wallClipped: false }
    }
    const cx = this.x + this.w / 2
    for (let step = 1; step <= 24; step++) {
      const tx = mx - dirX * step
      const ty = my - dirY * step
      if (dirX >= 0 ? tx <= cx : tx >= cx) break
      if (level.getSolidTiles(tx - boxW / 2, ty - boxH / 2, boxW, boxH).length === 0) {
        return { x: tx, y: ty, wallClipped: true }
      }
    }
    return { x: mx, y: my, wallClipped: true }
  }

  // 返回 true 表示成功发射并应进入武器射击间隔
  // 返回 false 表示被"同屏弹数上限"拒绝 (未产生任何子弹): 此时不播音效
  fire(level, audio, spawnBullet) {
    const w = WEAPONS[this.weapon]
    const dir = this.dir
    const angle = this.getAimAngle()

    // 枪口几何与 drawPlayer 绘制共用 (单一真源); 空翻不再影响枪口方向
    const gun = getGunGeometry(this.x, this.y, this.w, this.h, dir, this.state, this.aim, this.frame)
    const muzzleX = gun.muzzleX
    const muzzleY = gun.muzzleY

    // 单位方向向量 (含左右朝向)
    const ux = Math.cos(angle) * dir
    const uy = Math.sin(angle)
    const mag = Math.hypot(ux, uy) || 1
    const dirX = ux / mag
    const dirY = uy / mag

    // 激光: 沿瞄准方向任意角度瞬时延伸, Game 按方向截断 (同屏只保留最新一道)
    if (this.weapon === 'L') {
      const m = this.findFreeMuzzle(level, muzzleX, muzzleY, 4, 4, dirX, dirY)
      const ok = spawnBullet(m.x, m.y, 0, 0, w.color, 'laser', true,
        { dirX, dirY, length: w.length, speed: w.speed, weaponKey: this.weapon, wallClipped: m.wallClipped })
      if (ok === false) return false
      audio.laser()
      return true
    }

    // 喷火: 超级散弹火焰 —— 向前方扇形喷出多道远距离火焰流 (每道独立飞行, 可穿透敌人)
    if (this.weapon === 'F') {
      const baseVx = dirX * w.speed
      const baseVy = dirY * w.speed
      const bulletW = 6
      const bulletH = 6
      const m = this.findFreeMuzzle(level, muzzleX, muzzleY, bulletW, bulletH, dirX, dirY)
      const bx = m.x - bulletW / 2
      const by = m.y - bulletH / 2
      const speed = Math.hypot(baseVx, baseVy) || w.speed
      const baseAngle = Math.atan2(baseVy, baseVx)
      let spawned = 0
      for (let i = 0; i < w.count; i++) {
        const spreadAngle = (i - (w.count - 1) / 2) * w.spread
        const finalAngle = baseAngle + spreadAngle
        const ok = spawnBullet(bx, by, Math.cos(finalAngle) * speed, Math.sin(finalAngle) * speed,
          w.color, 'fireball', true, { weaponKey: this.weapon, life: w.life, wallClipped: m.wallClipped })
        if (ok !== false) spawned++
      }
      if (spawned === 0) return false
      audio.fireball()
      return true
    }

    // 普通弹 / 机枪 / 散弹: 以瞄准方向为基准对称展开
    const baseVx = dirX * w.speed
    const baseVy = dirY * w.speed
    const bulletW = 5
    const bulletH = 3
    const m = this.findFreeMuzzle(level, muzzleX, muzzleY, bulletW, bulletH, dirX, dirY)
    const bx = m.x - bulletW / 2
    const by = m.y - bulletH / 2
    const wallClipped = m.wallClipped
    const speed = Math.hypot(baseVx, baseVy) || w.speed
    const baseAngle = Math.atan2(baseVy, baseVx)

    let spawned = 0
    for (let i = 0; i < w.count; i++) {
      const spreadAngle = w.count > 1 ? (i - (w.count - 1) / 2) * w.spread : 0
      const finalAngle = baseAngle + spreadAngle
      const ok = spawnBullet(bx, by, Math.cos(finalAngle) * speed, Math.sin(finalAngle) * speed,
        w.color, 'normal', true, { weaponKey: this.weapon, wallClipped })
      if (ok !== false) spawned++
    }
    // 全部被弹数上限拒绝时: 不播音效 (避免"响了一声却没子弹")
    if (spawned === 0) return false
    if (this.weapon === 'S') audio.spread()
    else audio.shoot()
    return true
  }

  moveX(level) {
    this.x += this.vx
    const ignoreDropThrough = this.dropThroughTimer > 0
    const tiles = level.getSolidTiles(this.x, this.y, this.w, this.h, ignoreDropThrough)
    for (const t of tiles) {
      if (this.vx > 0) {
        this.x = t.x - this.w
      } else if (this.vx < 0) {
        this.x = t.x + t.w
      }
    }
  }

  moveY(level) {
    this.y += this.vy
    this.onGround = false
    const ignoreDropThrough = this.dropThroughTimer > 0
    const tiles = level.getSolidTiles(this.x, this.y, this.w, this.h, ignoreDropThrough)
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

  // 投掷手雷: 沿当前朝向抛出, 形成抛物线, 落地弹跳后引信到期爆炸。
  // 用途: 炸掉地雷 (排雷开路) / 炸伤敌人 / 炸毁弹药箱 (清障开路)。
  // 返回 true 表示已投出 (扣 1 颗手雷); false 表示没有手雷可用。
  throwGrenade(level, audio, spawnBullet) {
    if (this.grenades <= 0) return false
    const dir = this.dir
    const angle = this.getAimAngle()
    // 出生点: 身前一步 (避免手雷立刻撞在自己身上), 高度取胸口
    const sx = this.x + this.w / 2 + dir * 8
    const sy = this.y + 8
    const ux = Math.cos(angle) * dir
    const uy = Math.sin(angle)
    const mag = Math.hypot(ux, uy) || 1
    const dirX = ux / mag
    const dirY = uy / mag
    // 投掷初速: 水平沿朝向, 垂直固定上抛量 (即使水平瞄准也能抛出弧线)
    const vx = dirX * GRENADE_SPEED
    const vy = dirY * GRENADE_SPEED * 0.4 - GRENADE_LIFT
    const ok = spawnBullet(sx, sy, vx, vy, '#383838', 'grenade', true, {
      gravity: GRENADE_GRAVITY,
      fuse: GRENADE_FUSE
    })
    if (ok === false) return false
    this.grenades--
    audio.throwGrenade()
    return true
  }

  // === 生命值 (与命数分离) ===
  //
  // 命数 (lives): 剩余几条命, 血量耗尽才扣 1 条
  // 血量 (hp)   : 当前这条命的血格, 满血 PLAYER_MAX_HP (3)
  // 命中普通伤害 -> hp--, hp>0 时只受伤不死; hp==0 才死亡并 lives--
  //
  // 返回值 (显式状态, 避免布尔二义性):
  //   'hit'  扣血但未死 (需要播受击反馈)
  //   'dead' 致死 (需要播死亡特效)
  //   null   未生效 (已死亡), 调用方不应有任何反馈
  //
  // **无敌帧的语义 (关键, 修过"被子弹打中不扣血"的实机问题):**
  //   - `spawnInvuln > 0` (开局/复活) 时**完全免疫** —— 这段时间玩家无法操作,
  //     不应受伤;
  //   - `invuln > 0` (受击后) 并非完全免疫, 而是**只对"同一伤害源"免疫**:
  //     同一来源 (sourceKey 相同) 的重复命中被吞掉 (防止同一颗地雷/同一处
  //     爆炸在多帧内反复结算), 但**来自其他来源**的伤害照常扣血;
  //   - 旧实现让所有来源共享一段 0.75 秒免疫, 高密度火力下大量命中被静默
  //     吞掉 (实测每帧一发持续扫射 3 秒: 90 次命中只扣 5 次血, 其余 85 次
  //     被吞), 玩家会看到"子弹穿过身体但血不掉" —— 这正是实机反馈的问题。
  //   - `sourceKey` 缺省时按"每帧一个来源"处理: 同帧内多次调用只结算一次,
  //     跨帧正常结算 (即每帧最多扣 1 点血, 与原版铁律一致)。
  takeHit(audio, voiceName = null, damage = 1, sourceKey = null) {
    if (!this.alive) return null
    // 复活/开局无敌: 完全免疫
    if (this.spawnInvuln > 0) return null
    // 受击无敌: 仅免疫同一来源
    if (this.invuln > 0 && this.lastHitSource === sourceKey) return null
    // 同帧多次结算只算一次 (原版铁律: 每帧最多 1 点伤害)
    if (this.lastHitFrame === this.frame) return null
    this.lastHitFrame = this.frame
    this.lastHitSource = sourceKey

    this.hp = Math.max(0, this.hp - damage)
    this.hitFlash = 6 // 受击闪红 (仅视觉)
    if (this.hp > 0) {
      // 还有血: 不死亡, 只受伤 (短暂无敌, 仅免疫同一来源)
      this.invuln = Math.max(this.invuln, HIT_INVULN_FRAMES)
      audio.hit()
      if (voiceName && typeof audio.voice === 'function') audio.voice(voiceName)
      return 'hit'
    }
    this.die(audio, voiceName)
    return 'dead'
  }

  die(audio, voiceName = null) {
    if (!this.alive) return
    this.alive = false
    this.state = 'die'
    this.deathTimer = 0
    this.vy = -6
    this.vx = 0
    this.hp = 0
    this.lives--
    if (voiceName && typeof audio.voice === 'function') audio.voice(voiceName)
    else audio.playerDie()
    audio.explosion()
  }

  // 拾取武器: 直接替换当前武器 (原版规则); Falcon 道具由 Game 单独处理
  pickWeapon(letter) {
    if (letter === FALCON_LETTER) return
    if (WEAPONS[letter]) this.weapon = letter
  }

  draw(ctx, camera) {
    const sx = this.x - camera.x
    const sy = this.y - camera.y
    // 无敌期间 (约 1.83 秒): 前 40 帧闪烁 / 中间 40 帧护盾 / 末 30 帧闪烁警告
    //
    // 注意: 这里用的是 **spawnInvuln** (开局/复活的完全无敌)。
    // 受击无敌 (invuln) 不再让角色闪烁 —— 因为它现在只免疫"同一伤害源",
    // 其他来源的子弹**照样扣血**, 若仍然闪烁会让玩家以为"打不动"。
    if (this.spawnInvuln > 0) {
      const blink = Math.floor(this.spawnInvuln / 4) % 2 === 0
      if (this.spawnInvuln > 70 || this.spawnInvuln < 30) {
        if (blink) return
      } else {
        // 中段: 画金色护盾圈
        ctx.save()
        ctx.strokeStyle = 'rgba(252, 208, 40, 0.6)'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.arc(sx + this.w / 2, sy + this.h / 2, this.h * 1.05 + Math.sin(this.frame * 0.15) * 2, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }
    }
    // deathTimer 仅作视觉传参，供火柴人倒地动画使用；不改变任何死亡逻辑
    // 空翻作为视觉动画传入, 枪口/子弹方向由 aim 决定
    const flip = this.somersaulting ? { active: true, angle: this.flipAngle } : null
    drawPlayer(ctx, sx, sy, this.w, this.h, this.dir, this.state, this.aim, this.frame, this.weapon, this.deathTimer, flip, this.variant)
    // 受击闪红: 掉血但未死亡时, 身体闪红提示 (仅视觉)
    if (this.hitFlash > 0) {
      ctx.save()
      ctx.globalAlpha = Math.min(0.75, this.hitFlash / 6 * 0.75)
      ctx.globalCompositeOperation = 'source-atop'
      ctx.fillStyle = '#fc2848'
      ctx.fillRect(sx - 6, sy - this.h, this.w + 12, this.h * 2.4)
      ctx.restore()
    }
  }
}
