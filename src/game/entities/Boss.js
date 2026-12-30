import { COLORS, bossHpStage8Main, bossHpStage8Mouth, bossHpStage8Pods, bossHpStage6 } from '../constants.js'

// 多部位 Boss: 单一真源的位置/判定/绘制 + 原版弱点状态机 + 每帧 1 伤上限
function makePart(id, label, x, y, w, h, hp, shape, color, extra = {}) {
  return {
    id, label, x, y, w, h,
    hp, maxHp: hp, shape, color,
    flash: 0, hidden: false, vulnerable: false, active: true, countHp: true,
    ...extra
  }
}

const STAGE_META = {
  1: { name: '激震炮破坏者', shortName: 'CANNON', activateRange: 340, arenaOffset: 270 },
  2: { name: '独炎眼加尔玛奇尔玛', shortName: 'GARMA', activateRange: 340, arenaOffset: 270 },
  3: { name: '阴兽魔神像格鲁梅迪斯', shortName: 'GRUMEDIS', activateRange: 340, arenaOffset: 270 },
  4: { name: '分幻鬼格德姆加', shortName: 'GEDEMGA', activateRange: 340, arenaOffset: 270 },
  5: { name: '重装甲扫讨车与格鲁塔夫', shortName: 'TANK / UFO', activateRange: 340, arenaOffset: 280 },
  6: { name: '兜鬼巨神兵格鲁蒂亚', shortName: 'GRUTIA', activateRange: 340, arenaOffset: 300 },
  7: { name: 'WALL', shortName: 'WALL', activateRange: 340, arenaOffset: 270 },
  '8a': { name: '天王鬼龙神加瓦', shortName: 'GAWA', activateRange: 340, arenaOffset: 280 },
  '8b': { name: '天王创魔心格美拉莫斯王', shortName: 'GEMERAMOS', activateRange: 340, arenaOffset: 300 }
}

export class Boss {
  constructor(stageId, x, y, opts = {}) {
    this.type = 'boss'
    this.stageId = stageId
    this.meta = STAGE_META[stageId] || STAGE_META[1]
    this.name = this.meta.name
    this.shortName = this.meta.shortName
    this.x = x
    this.y = y
    this.w = 96
    this.h = 104
    this.spawnX = x
    this.spawnY = y
    this.finished = opts.finished || 0
    this.gun = opts.gun || 0
    this.alive = true
    this.activated = false
    this.score = 5000
    this.frame = 0
    this.lastHitFrame = -1
    this.fireTimer = 40
    this.phase = 0
    this.facing = -1
    this.turnTimer = 180
    this.parts = []
    this.hp = 0
    this.maxHp = 0
    this.arenaX = x + this.meta.arenaOffset
    this.activateRange = this.meta.activateRange
    this.gate = opts.gate || null // 前置 Boss (如第 8 关中 Boss 加瓦未败则最终 Boss 不激活)
    this.parasiteCooldown = 0
    this.initParts(this.finished, this.gun)
  }

  // 按原版公式初始化各部位 HP (FINISHED=周目数, GUN=武器编号)
  initParts(finished, gun) {
    this.finished = finished
    this.gun = gun
    const x = this.spawnX
    const y = this.spawnY
    const s = this.stageId
    if (s === 1) {
      // 弱点顺序: 先顶兵, 再炮, 最后门
      // 由左至右分层: 顶兵 -> 炮 -> 门, 弱点顺序同时由状态机与物理遮挡保证
      this.parts = [
        makePart('top', '顶兵', x, y + 64, 26, 26, 6, 'soldier', COLORS.enemy),
        makePart('cannon', '炮', x + 30, y + 48, 44, 42, 10, 'cannon', COLORS.mineBody),
        makePart('door', '门', x + 78, y + 32, 28, 64, 8, 'door', COLORS.rustMetal)
      ]
    } else if (s === 2) {
      // 先 4 能量核, 再独眼
      const cores = [
        makePart('core0', '核', x + 8, y + 16, 18, 18, 3, 'core', COLORS.playerAccent),
        makePart('core1', '核', x + 76, y + 16, 18, 18, 3, 'core', COLORS.playerAccent),
        makePart('core2', '核', x + 8, y + 72, 18, 18, 3, 'core', COLORS.playerAccent),
        makePart('core3', '核', x + 76, y + 72, 18, 18, 3, 'core', COLORS.playerAccent)
      ]
      this.parts = [...cores, makePart('eye', '独眼', x + 34, y + 34, 34, 34, 12, 'eye', COLORS.player)]
    } else if (s === 3) {
      // 先触手, 再嘴
      this.parts = [
        makePart('tentacleL', '左触手', x + 2, y + 24, 20, 60, 6, 'tentacle', COLORS.coralDark),
        makePart('tentacleR', '右触手', x + 78, y + 24, 20, 60, 6, 'tentacle', COLORS.coralDark),
        makePart('mouth', '嘴', x + 28, y + 42, 44, 38, 14, 'mouth', COLORS.coral)
      ]
    } else if (s === 4) {
      // 幻影合并时核心开关才可打, 打掉开关后本体核心暴露
      this.parts = [
        makePart('phantomA', '幻影A', x + 4, y + 20, 24, 50, 4, 'phantom', COLORS.underwaterSkyLight, { countHp: false }),
        makePart('phantomB', '幻影B', x + 72, y + 20, 24, 50, 4, 'phantom', COLORS.underwaterSkyLight, { countHp: false }),
        makePart('switch', '核心开关', x + 40, y + 28, 20, 20, 4, 'core', COLORS.player),
        makePart('core', '本体核心', x + 34, y + 56, 32, 32, 10, 'core', COLORS.player)
      ]
    } else if (s === 5) {
      // 坦克限时变色可打; 飞碟悬浮隐身, 现身时可打
      this.parts = [
        makePart('tank', '扫讨车', x, y + 62, 76, 36, 18, 'tank', COLORS.mechBody),
        makePart('ufo', '格鲁塔夫', x + 48, y + 12, 44, 22, 12, 'ufo', COLORS.mechCockpit)
      ]
    } else if (s === 6) {
      // 绕背: 正面无敌装甲, 背心 HP = 64 + 8*GUN
      const backHp = bossHpStage6(gun)
      // 初始朝向 facing=-1 (面向左侧), 正面装甲在左, 背心在右 -> 必须绕背
      this.parts = [
        makePart('armor', '正面装甲', x + 8, y + 20, 44, 76, 1, 'armor', COLORS.mineBody, { countHp: false }),
        makePart('back', '背心', x + 68, y + 32, 28, 50, backHp, 'core', COLORS.player, { vulnerable: true })
      ]
    } else if (s === 7) {
      // 能量核循环开启, 击中全部核后 Wall 崩塌
      this.parts = [
        makePart('wall', 'Wall', x, y + 8, 96, 96, 1, 'wall', COLORS.rockDark, { countHp: false }),
        makePart('core0', '能量核', x + 38, y + 18, 20, 22, 9, 'core', COLORS.player),
        makePart('core1', '能量核', x + 38, y + 44, 20, 24, 9, 'core', COLORS.player),
        makePart('core2', '能量核', x + 38, y + 78, 20, 22, 9, 'core', COLORS.player)
      ]
    } else if (s === '8a') {
      // 中 Boss 加瓦: 先荚舱(24+2F+2G), 再嘴部(4+2F+G), 最后本体(55+16F+16G), 击败开墙
      const podHp = bossHpStage8Pods(finished, gun)
      const mouthHp = bossHpStage8Mouth(finished, gun)
      const mainHp = bossHpStage8Main(finished, gun)
      this.parts = [
        makePart('podL', '荚舱', x + 4, y + 48, 22, 26, podHp, 'pod', COLORS.coralDark),
        makePart('podR', '荚舱', x + 74, y + 48, 22, 26, podHp, 'pod', COLORS.coralDark),
        makePart('mouth', '嘴部', x + 36, y + 66, 26, 22, mouthHp, 'mouth', COLORS.player),
        makePart('body', '本体', x + 28, y + 12, 44, 48, mainHp, 'eye', COLORS.playerAccent)
      ]
    } else if (s === '8b') {
      // 最终 Boss: 先左下母体/孵化器, 跳跃会引把妖虫, 最后本体核心
      const podHp = bossHpStage8Pods(finished, gun)
      const mouthHp = bossHpStage8Mouth(finished, gun)
      const mainHp = bossHpStage8Main(finished, gun)
      this.parts = [
        makePart('mother', '左下母体', x + 2, y + 72, 30, 26, podHp, 'mother', COLORS.coralDark, { vulnerable: true }),
        makePart('incubator', '孵化器', x + 62, y + 70, 30, 28, mouthHp, 'pod', COLORS.playerAccent),
        makePart('core', '创魔心', x + 32, y + 16, 38, 44, mainHp, 'core', COLORS.player)
      ]
    }
    this.applyPhase()
    this.recalcHp()
  }

  recalcHp() {
    const pool = this.parts.filter(p => p.active && p.countHp)
    this.hp = pool.reduce((s, p) => s + Math.max(0, p.hp), 0)
    this.maxHp = pool.reduce((s, p) => s + Math.max(0, p.maxHp), 0)
  }

  part(id) { return this.parts.find(p => p.id === id) }
  isDead(id) { const p = this.part(id); return !p || !p.active || p.hp <= 0 }

  // 根据已破坏部位设置可击打弱点 (弱点顺序状态机)
  applyPhase() {
    const s = this.stageId
    for (const p of this.parts) { p.vulnerable = false; p.hidden = false }
    if (s === 1) {
      if (!this.isDead('top')) this.part('top').vulnerable = true
      else if (!this.isDead('cannon')) this.part('cannon').vulnerable = true
      else if (!this.isDead('door')) this.part('door').vulnerable = true
    } else if (s === 2) {
      for (let i = 0; i < 4; i++) if (!this.isDead('core' + i)) this.part('core' + i).vulnerable = true
      if (['core0', 'core1', 'core2', 'core3'].every(id => this.isDead(id)) && !this.isDead('eye')) {
        this.part('eye').vulnerable = true
      }
    } else if (s === 3) {
      if (!this.isDead('tentacleL')) this.part('tentacleL').vulnerable = true
      if (!this.isDead('tentacleR')) this.part('tentacleR').vulnerable = true
      if (this.isDead('tentacleL') && this.isDead('tentacleR') && !this.isDead('mouth')) {
        this.part('mouth').vulnerable = true
      }
    } else if (s === 4) {
      if (!this.isDead('switch')) {
        const a = this.part('phantomA'), b = this.part('phantomB')
        if (a && b && Math.abs(a.x - b.x) < 14) this.part('switch').vulnerable = true
      } else if (!this.isDead('core')) {
        this.part('core').vulnerable = true
      }
    } else if (s === 5) {
      if (this.phase % 120 < 45 && !this.isDead('tank')) this.part('tank').vulnerable = true
      if (this.phase % 100 < 50 && !this.isDead('ufo')) this.part('ufo').vulnerable = true
      else if (!this.isDead('ufo')) this.part('ufo').hidden = true
    } else if (s === 6) {
      this.part('back').vulnerable = true
    } else if (s === 7) {
      const idx = Math.floor(this.phase / 100) % 3
      for (let i = 0; i < 3; i++) {
        const p = this.part('core' + i)
        if (!p || p.hp <= 0) continue
        if (i !== idx) p.hidden = true
        else if (this.phase % 100 < 60) p.vulnerable = true
        else p.hidden = true
      }
    } else if (s === '8a') {
      if (!this.isDead('podL')) this.part('podL').vulnerable = true
      if (!this.isDead('podR')) this.part('podR').vulnerable = true
      if (this.isDead('podL') && this.isDead('podR') && !this.isDead('mouth')) {
        this.part('mouth').vulnerable = true
      }
      if (this.isDead('podL') && this.isDead('podR') && this.isDead('mouth') && !this.isDead('body')) {
        this.part('body').vulnerable = true
      }
    } else if (s === '8b') {
      if (!this.isDead('mother')) this.part('mother').vulnerable = true
      else if (!this.isDead('incubator')) this.part('incubator').vulnerable = true
      else if (!this.isDead('core')) this.part('core').vulnerable = true
    }
  }

  // 部位世界矩形 (判定与绘制单一真源)
  getRects() {
    return this.parts.filter(p => p.active && !p.hidden).map(p => ({
      id: p.id, x: p.x, y: p.y, w: p.w, h: p.h, part: p
    }))
  }

  update(level, player, audio, spawnBullet, spawnEnemy, input) {
    if (!this.alive) return
    if (!this.activated) {
      const gateOpen = !this.gate || !this.gate.alive
      if (gateOpen && player.x >= this.spawnX - this.activateRange) {
        this.activated = true
        // 激活瞬间按玩家当前武器计算原版 GUN 相关 HP
        this.initParts(this.finished, player.weaponGun != null ? player.weaponGun : this.gun)
      }
      return
    }
    this.frame++
    this.phase++
    if (this.parasiteCooldown > 0) this.parasiteCooldown--
    for (const p of this.parts) if (p.flash > 0) p.flash--
    this.moveParts(player)
    this.applyPhase()
    this.updateFire(player, audio, spawnBullet)
    if (this.stageId === '8b') this.updateParasites(player, spawnEnemy, input)
  }

  moveParts(player) {
    const s = this.stageId
    const x = this.spawnX
    const y = this.spawnY
    if (s === 4) {
      // 幻影周期性合并/分离
      const d = 34 + Math.sin(this.phase * 0.05) * 34
      this.part('phantomA').x = x + 46 - d
      this.part('phantomB').x = x + 46 + d - 24
    } else if (s === 5) {
      this.part('ufo').x = x + 48 + Math.sin(this.phase * 0.04) * 28
      this.part('ufo').y = y + 12 + Math.sin(this.phase * 0.07) * 10
    } else if (s === 3) {
      this.part('tentacleL').y = y + 24 + Math.sin(this.phase * 0.08) * 8
      this.part('tentacleR').y = y + 24 + Math.cos(this.phase * 0.08) * 8
    } else if (s === 6) {
      // 缓慢转身, 给玩家绕背窗口; 背心随朝向换边
      this.turnTimer--
      if (this.turnTimer <= 0) {
        this.facing = player.x < this.spawnX + 48 ? -1 : 1
        this.turnTimer = 180
      }
      const armor = this.part('armor')
      const back = this.part('back')
      // 正面装甲朝向玩家, 背心在反侧 -> 必须绕到背后才能击打
      if (this.facing < 0) { armor.x = x + 8; back.x = x + 68 }
      else { armor.x = x + 48; back.x = x + 8 }
    }
  }

  fireAt(px, py, player, speed, color, audio, spawnBullet) {
    const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
    spawnBullet(px, py, Math.cos(a) * speed, Math.sin(a) * speed, color, 'normal', false)
  }

  updateFire(player, audio, spawnBullet) {
    this.fireTimer--
    if (this.fireTimer > 0) return
    const s = this.stageId
    const cx = this.spawnX + 48
    const cy = this.spawnY + 50
    if (s === 1) {
      this.fireTimer = 75
      if (!this.isDead('cannon')) this.fireAt(this.part('cannon').x, this.part('cannon').y + 16, player, 3.6, COLORS.explosion, audio, spawnBullet)
      if (!this.isDead('top')) this.fireAt(this.part('top').x + 12, this.part('top').y + 12, player, 3.0, COLORS.playerAccent, audio, spawnBullet)
    } else if (s === 2) {
      this.fireTimer = 65
      if (!this.isDead('eye')) {
        for (const da of [-0.25, 0, 0.25]) {
          const a = Math.atan2(player.y - cy, player.x - cx) + da
          spawnBullet(cx, cy, Math.cos(a) * 3.4, Math.sin(a) * 3.4, COLORS.player, 'normal', false)
        }
      }
    } else if (s === 3) {
      this.fireTimer = 70
      if (this.isDead('tentacleL') && this.isDead('tentacleR') && !this.isDead('mouth')) {
        for (const da of [-0.3, 0, 0.3]) {
          const a = Math.atan2(player.y - cy, player.x - cx) + da
          spawnBullet(cx, cy, Math.cos(a) * 3.5, Math.sin(a) * 3.5, COLORS.coral, 'normal', false)
        }
      } else {
        this.fireAt(cx - 36, cy - 10, player, 3.2, COLORS.coralDark, audio, spawnBullet)
        this.fireAt(cx + 36, cy - 10, player, 3.2, COLORS.coralDark, audio, spawnBullet)
      }
    } else if (s === 4) {
      this.fireTimer = 80
      if (Math.abs(this.part('phantomA').x - this.part('phantomB').x) >= 14) {
        this.fireAt(this.part('phantomA').x + 12, cy, player, 3.2, COLORS.underwaterSkyLight, audio, spawnBullet)
        this.fireAt(this.part('phantomB').x + 12, cy, player, 3.2, COLORS.underwaterSkyLight, audio, spawnBullet)
      }
    } else if (s === 5) {
      this.fireTimer = 70
      if (!this.isDead('tank')) this.fireAt(this.part('tank').x + 36, this.part('tank').y + 8, player, 3.4, COLORS.explosion, audio, spawnBullet)
      if (!this.isDead('ufo') && !this.part('ufo').hidden) {
        const u = this.part('ufo')
        this.fireAt(u.x + 22, u.y + 20, player, 3.8, COLORS.mechCockpit, audio, spawnBullet)
      }
    } else if (s === 6) {
      this.fireTimer = 60
      const front = this.facing < 0 ? this.part('armor').x : this.part('armor').x + this.part('armor').w
      this.fireAt(front, cy, player, 3.6, COLORS.explosion, audio, spawnBullet)
    } else if (s === 7) {
      this.fireTimer = 85
      this.fireAt(cx + 34, cy, player, 3.2, COLORS.explosion, audio, spawnBullet)
    } else if (s === '8a') {
      this.fireTimer = 65
      if (!this.isDead('podL')) this.fireAt(this.part('podL').x + 10, this.part('podL').y + 12, player, 3.3, COLORS.coralDark, audio, spawnBullet)
      if (!this.isDead('podR')) this.fireAt(this.part('podR').x + 10, this.part('podR').y + 12, player, 3.3, COLORS.coralDark, audio, spawnBullet)
      if (!this.isDead('body')) this.fireAt(cx, this.part('body').y + 24, player, 3.8, COLORS.player, audio, spawnBullet)
    } else if (s === '8b') {
      this.fireTimer = 62
      if (!this.isDead('core')) {
        for (const da of [-0.22, 0, 0.22]) {
          const a = Math.atan2(player.y - cy, player.x - cx) + da
          spawnBullet(cx, cy, Math.cos(a) * 3.6, Math.sin(a) * 3.6, COLORS.player, 'normal', false)
        }
      } else if (!this.isDead('incubator')) {
        const p = this.part('incubator')
        this.fireAt(p.x + 14, p.y + 12, player, 3.2, COLORS.playerAccent, audio, spawnBullet)
      }
    }
  }

  // 最终 Boss: 孵化器存活时跳跃会引出把妖虫 (冷却按帧递减)
  updateParasites(player, spawnEnemy, input) {
    if (this.isDead('incubator') || !spawnEnemy) return
    if (!input || !input.jumpPressed || this.parasiteCooldown > 0) return
    this.parasiteCooldown = 60
    const p = this.part('incubator')
    // 敌人 y 为**脚底位置** (从脚下往上长), 故传孵化器底边
    spawnEnemy(p.x + 8, p.y + 18, 'soldier', { dir: -1, range: 80, fireInterval: 120, speed: 1.1 })
  }

  // 每帧最多 1 点伤害; 仅命中当前可击打弱点才结算
  takeHit(dmg, audio, frame, hitTest) {
    if (!this.alive || !this.activated) return false
    // 每帧最多 1 点伤害: 仅在真正命中弱点时才占用该帧额度
    if (frame >= 0 && this.lastHitFrame === frame) return false
    for (const r of this.getRects()) {
      const p = r.part
      if (!p.vulnerable || p.hp <= 0) continue
      if (!hitTest(r)) continue
      if (frame >= 0) this.lastHitFrame = frame
      p.hp -= dmg
      p.flash = 3
      audio.hit()
      if (p.hp <= 0) {
        p.active = false
        this.applyPhase()
      }
      this.recalcHp()
      if (this.hp <= 0) {
        this.alive = false
        audio.explosion()
        audio.enemyDie()
      }
      return true
    }
    return false
  }

  kill(audio) {
    if (!this.alive) return
    this.alive = false
    for (const p of this.parts) p.active = false
    this.hp = 0
    audio.explosion()
  }

  draw(ctx, camera) {
    if (!this.alive) return
    const sx = this.spawnX - camera.x
    const sy = this.spawnY - camera.y
    // 未激活时只画所在区域的剪影轮廓 (激活后完整绘制)
    ctx.save()
    for (const r of this.getRects()) {
      const p = r.part
      const bx = r.x - camera.x
      const by = r.y - camera.y
      ctx.globalAlpha = p.hidden ? 0.25 : (this.activated ? 1 : 0.5)
      this.drawPart(ctx, bx, by, r.w, r.h, p)
      if (p.vulnerable && this.activated) {
        // 弱点脉动描边, 提示可击打部位
        ctx.strokeStyle = this.frame % 20 < 10 ? COLORS.text : COLORS.player
        ctx.lineWidth = 1.5
        ctx.strokeRect(bx - 1.5, by - 1.5, r.w + 3, r.h + 3)
      }
      if (p.flash > 0) {
        ctx.globalAlpha = 0.45
        ctx.fillStyle = COLORS.text
        ctx.fillRect(bx, by, r.w, r.h)
      }
    }
    if (this.activated) {
      ctx.globalAlpha = 0.9
      ctx.fillStyle = COLORS.text
      ctx.font = 'bold 7px monospace'
      ctx.textAlign = 'left'
      ctx.fillText(this.shortName, sx, sy - 4)
    }
    ctx.restore()
  }

  drawPart(ctx, x, y, w, h, p) {
    const c = p.color || COLORS.enemy
    ctx.fillStyle = c
    ctx.strokeStyle = COLORS.shadow
    ctx.lineWidth = 1.5
    switch (p.shape) {
      case 'eye':
        ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, Math.PI * 2)
        ctx.fill(); ctx.stroke()
        ctx.fillStyle = COLORS.shadow
        ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 5, 0, Math.PI * 2)
        ctx.fill()
        break
      case 'ufo':
        // 用 arc+scale 代替 ctx.ellipse, 兼容老版小游戏 canvas 与测试 harness
        ctx.save()
        ctx.translate(x + w / 2, y + h / 2)
        ctx.scale(1, h / w)
        ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, Math.PI * 2)
        ctx.fill(); ctx.stroke()
        ctx.restore()
        break
      case 'tentacle':
        ctx.beginPath()
        ctx.moveTo(x + w / 2, y)
        ctx.quadraticCurveTo(x - 6, y + h / 2, x + w / 2, y + h)
        ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.strokeStyle = c; ctx.stroke()
        break
      case 'cannon':
        ctx.fillRect(x, y + h * 0.25, w, h * 0.5); ctx.strokeRect(x, y + h * 0.25, w, h * 0.5)
        ctx.fillRect(x + w - 6, y + h * 0.15, 10, h * 0.7)
        break
      case 'wall':
        ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h)
        ctx.strokeStyle = 'rgba(0,0,0,0.25)'
        for (let yy = y + 12; yy < y + h; yy += 12) { ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke() }
        break
      case 'core':
      case 'pod':
      case 'mother':
        ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, Math.PI * 2)
        ctx.fill(); ctx.stroke()
        break
      default:
        ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h)
        break
    }
  }
}
