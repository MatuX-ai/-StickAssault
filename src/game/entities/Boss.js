import { COLORS } from '../constants.js'
import { getBossDef } from './BossDefs.js'

// 多部位 Boss 执行引擎:
//   - 数据定义来自 BossDefs.js (部位/阶段/攻击/位移/主题色)
//   - 统一状态机: 未激活 -> 入场预警(intro) -> 战斗(多阶段) -> 死亡
//   - 攻击带前摇预警 (warnLine / warnCircle / warnCone), 命中判定与绘制共用部位矩形
//   - 每帧最多 1 点伤害, 仅可击打弱点结算

const DEFAULT_INTRO = 42

export class Boss {
  constructor(stageId, x, y, opts = {}) {
    this.type = 'boss'
    this.stageId = stageId
    this.def = getBossDef(stageId)
    this.meta = {
      name: this.def.name,
      shortName: this.def.shortName,
      activateRange: this.def.activateRange || 340,
      arenaOffset: this.def.arenaOffset || 270
    }
    this.name = this.meta.name
    this.shortName = this.meta.shortName
    this.themeColor = this.def.themeColor || COLORS.explosion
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
    this.score = this.def.score || 5000
    this.frame = 0
    this.time = 0
    this.lastHitFrame = -1
    this.fireTimer = 40
    this.phase = 0 // 兼容旧字段: 战斗帧计时 (每帧递增)
    this.stagePhase = 0 // 当前阶段序号
    this.facing = -1
    this.turnTimer = 180
    this.parts = [makeEmpty()]
    this.hp = 0
    this.maxHp = 0
    this.arenaX = x + this.meta.arenaOffset
    this.activateRange = this.meta.activateRange
    this.gate = opts.gate || null
    this.parasiteCooldown = 0
    this.introTimer = 0
    this.phaseFlash = 0
    this.telegraphs = []
    this.attackStates = null
    this._attackPhase = -1
    this.pendingPhaseFx = false
    this.initParts(this.finished, this.gun)
  }

  // 按公式初始化各部位 (FINISHED=周目数, GUN=武器编号)
  initParts(finished, gun) {
    this.finished = finished
    this.gun = gun
    this.parts = this.def.build(finished, gun, this.spawnX, this.spawnY)
    this.stagePhase = 0
    this.attackStates = null
    this._attackPhase = -1
    this.telegraphs = []
    this.phaseFlash = 0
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

  // 根据已破坏部位/血量计算阶段并应用弱点状态 (每帧调用, 兼顾动态阶段)
  applyPhase() {
    const next = this.def.phaseOf ? this.def.phaseOf(this) : 0
    if (next !== this.stagePhase) {
      this.stagePhase = next
      this.phaseFlash = 18
      this.attackStates = null
      this._attackPhase = -1
      this.pendingPhaseFx = true
    }
    if (this.def.apply) this.def.apply(this, this.stagePhase)
  }

  // 当前可击打弱点标签 (供 HUD 显示)
  getWeakLabels() {
    const out = []
    for (const p of this.parts) {
      if (p.active && p.vulnerable && !p.hidden && p.hp > 0) out.push(p.label)
    }
    return out
  }

  // 部位世界矩形 (判定与绘制单一真源)
  getRects() {
    return this.parts.filter(p => p.active && !p.hidden).map(p => ({
      id: p.id, x: p.x, y: p.y, w: p.w, h: p.h, part: p
    }))
  }

  // === 攻击预警 ===
  warnLine(x, y, angle, len, color = '#ff5a3c', life = 30) {
    this.telegraphs.push({ shape: 'line', x, y, angle, len, color, life, maxLife: life })
  }
  warnCircle(x, y, r, color = '#ff5a3c', life = 30) {
    this.telegraphs.push({ shape: 'circle', x, y, r, color, life, maxLife: life })
  }
  warnCone(x, y, angle, half, len, color = '#ff5a3c', life = 30) {
    this.telegraphs.push({ shape: 'cone', x, y, angle, half, len, color, life, maxLife: life })
  }

  makeAttackCtx(player, audio, spawnBullet, spawnEnemy) {
    const fireOne = (x, y, vx, vy, color, type = 'normal') => {
      spawnBullet(x, y, vx, vy, color, type, false)
    }
    return {
      spawnBullet, spawnEnemy, audio,
      fireAt(px, py, p, speed, color, type = 'normal') {
        const a = Math.atan2(p.y + p.h / 2 - py, p.x + p.w / 2 - px)
        fireOne(px, py, Math.cos(a) * speed, Math.sin(a) * speed, color, type)
      },
      fireAimed(px, py, a, speed, color, type = 'normal') {
        fireOne(px, py, Math.cos(a) * speed, Math.sin(a) * speed, color, type)
      },
      fireFan(px, py, a0, speed, color, type, count, step) {
        for (let i = 0; i < count; i++) {
          const a = a0 + (i - (count - 1) / 2) * step
          fireOne(px, py, Math.cos(a) * speed, Math.sin(a) * speed, color, type)
        }
      },
      fireRing(px, py, speed, color, type, count, offset = 0) {
        for (let i = 0; i < count; i++) {
          const a = offset + i * (Math.PI * 2 / count)
          fireOne(px, py, Math.cos(a) * speed, Math.sin(a) * speed, color, type)
        }
      },
      fire(x, y, vx, vy, color, type = 'normal') {
        fireOne(x, y, vx, vy, color, type)
      }
    }
  }

  update(level, player, audio, spawnBullet, spawnEnemy, input) {
    if (!this.alive) return
    if (!this.activated) {
      const gateOpen = !this.gate || !this.gate.alive
      if (gateOpen && player.x >= this.spawnX - this.activateRange) {
        this.activated = true
        this.introTimer = this.def.introFrames != null ? this.def.introFrames : DEFAULT_INTRO
        // 激活瞬间按玩家当前武器计算原版 GUN 相关 HP
        this.initParts(this.finished, player.weaponGun != null ? player.weaponGun : this.gun)
      }
      return
    }
    this.frame++
    this.phase++
    if (this.parasiteCooldown > 0) this.parasiteCooldown--
    if (this.phaseFlash > 0) this.phaseFlash--
    for (const p of this.parts) if (p.flash > 0) p.flash--
    // 预警残留计时
    for (const t of this.telegraphs) t.life--
    if (this.telegraphs.length) this.telegraphs = this.telegraphs.filter(t => t.life > 0)
    // 入场预警阶段: 只播提示不攻击, 允许被击打 (保证 Boss 不拖节奏)
    if (this.introTimer > 0) {
      this.introTimer--
      return
    }
    if (this.pendingPhaseFx) {
      this.pendingPhaseFx = false
      if (audio) {
        audio.explosion()
        audio.enemyDie()
      }
    }
    if (this.def.move) this.def.move(this, player)
    this.applyPhase()
    const ctx = this.makeAttackCtx(player, audio, spawnBullet, spawnEnemy)
    this.updateAttacks(player, ctx)
    if (this.def.afterUpdate) this.def.afterUpdate(this, player, ctx, input)
  }

  updateAttacks(player, ctx) {
    const phases = this.def.phases || []
    const pdef = phases[Math.min(this.stagePhase, phases.length - 1)]
    if (!pdef) return
    if (!this.attackStates || this._attackPhase !== this.stagePhase) {
      this._attackPhase = this.stagePhase
      this.attackStates = pdef.attacks.map((a, i) => ({
        a,
        cd: a.initial != null ? a.initial : (a.cd || 60) + i * 16,
        windup: 0,
        data: null
      }))
    }
    for (const st of this.attackStates) {
      if (st.windup > 0) {
        st.windup--
        if (st.windup === 0) {
          try {
            if (st.a.fire) st.a.fire(this, player, ctx, st.data || {})
          } catch (e) {
            // 攻击数据异常不应让整局崩溃
            console.error('[boss attack]', this.shortName, st.a.id, e)
          }
          st.cd = st.a.cd || 60
          st.data = null
        }
      } else {
        st.cd--
        if (st.cd <= 0) {
          st.data = st.a.start ? (st.a.start(this, player, ctx) || {}) : {}
          st.windup = st.a.windup != null ? st.a.windup : 16
          if (st.windup <= 0) st.windup = 1
        }
      }
    }
  }

  // 每帧最多 1 点伤害; 仅命中当前可击打弱点才结算
  takeHit(dmg, audio, frame, hitTest) {
    if (!this.alive || !this.activated) return false
    if (frame >= 0 && this.lastHitFrame === frame) return false
    for (const r of this.getRects()) {
      const p = r.part
      if (!p.vulnerable || p.hp <= 0) continue
      if (!hitTest(r)) continue
      if (frame >= 0) this.lastHitFrame = frame
      p.hp -= dmg
      p.flash = 3
      if (audio) audio.hit()
      const prevPhase = this.stagePhase
      if (p.hp <= 0) {
        p.active = false
        p.hp = 0
        this.applyPhase()
        if (this.stagePhase !== prevPhase) {
          this.phaseFlash = 18
          if (audio) audio.explosion()
        }
      }
      this.recalcHp()
      if (this.hp <= 0) {
        this.alive = false
        if (audio) {
          audio.explosion()
          audio.enemyDie()
        }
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
    if (audio) audio.explosion()
  }

  draw(ctx, camera) {
    if (!this.alive) return
    const sx = this.spawnX - camera.x
    const sy = this.spawnY - camera.y
    ctx.save()
    this.drawTelegraphs(ctx, camera)
    for (const r of this.getRects()) {
      const p = r.part
      const bx = r.x - camera.x
      const by = r.y - camera.y
      ctx.globalAlpha = p.hidden ? 0.25 : (this.activated ? 1 : 0.5)
      this.drawPart(ctx, bx, by, r.w, r.h, p)
      if (p.vulnerable && this.activated) {
        // 弱点脉动描边, 提示可击打部位
        ctx.strokeStyle = this.frame % 20 < 10 ? COLORS.text : this.themeColor
        ctx.lineWidth = 1.5
        ctx.strokeRect(bx - 1.5, by - 1.5, r.w + 3, r.h + 3)
      }
      if (p.flash > 0) {
        ctx.globalAlpha = 0.45
        ctx.fillStyle = COLORS.text
        ctx.fillRect(bx, by, r.w, r.h)
      }
    }
    // 阶段切换闪光
    if (this.phaseFlash > 0) {
      ctx.globalAlpha = Math.min(0.5, this.phaseFlash / 24)
      ctx.fillStyle = COLORS.text
      for (const r of this.getRects()) {
        ctx.fillRect(r.x - camera.x, r.y - camera.y, r.w, r.h)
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

  drawTelegraphs(ctx, camera) {
    if (!this.telegraphs.length) return
    ctx.save()
    for (const t of this.telegraphs) {
      const k = t.life / t.maxLife
      const pulse = 0.5 + 0.5 * Math.sin(t.life * 0.75)
      ctx.globalAlpha = 0.25 + 0.55 * pulse
      ctx.strokeStyle = t.color || '#ff5a3c'
      ctx.lineWidth = 1.4
      const x = t.x - camera.x
      const y = t.y - camera.y
      if (t.shape === 'line') {
        const ex = x + Math.cos(t.angle) * t.len
        const ey = y + Math.sin(t.angle) * t.len
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(ex, ey)
        ctx.stroke()
        // 末端十字刻度
        ctx.beginPath()
        ctx.arc(ex, ey, 3, 0, Math.PI * 2)
        ctx.stroke()
      } else if (t.shape === 'circle') {
        const r = t.r * (0.55 + 0.45 * k)
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x - 4, y)
        ctx.lineTo(x + 4, y)
        ctx.moveTo(x, y - 4)
        ctx.lineTo(x, y + 4)
        ctx.stroke()
      } else if (t.shape === 'cone') {
        const a0 = t.angle - t.half
        const a1 = t.angle + t.half
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + Math.cos(a0) * t.len, y + Math.sin(a0) * t.len)
        ctx.moveTo(x, y)
        ctx.lineTo(x + Math.cos(a1) * t.len, y + Math.sin(a1) * t.len)
        ctx.stroke()
      }
    }
    ctx.restore()
  }

  // 各部位精细绘制 (与主题/地形风格统一: 金属/冰霜/岩石/能量/生物)
  drawPart(ctx, x, y, w, h, p) {
    const c = p.color || COLORS.enemy
    const cx = x + w / 2
    const cy = y + h / 2
    ctx.fillStyle = c
    ctx.strokeStyle = COLORS.shadow
    ctx.lineWidth = 1.5
    const box = (rx, ry, rw, rh, fill, stroke) => {
      ctx.fillStyle = fill
      ctx.fillRect(rx, ry, rw, rh)
      if (stroke) { ctx.strokeStyle = stroke; ctx.strokeRect(rx, ry, rw, rh) }
    }
    switch (p.shape) {
      case 'soldier': {
        // 顶兵: 头盔 + 躯干 + 持枪
        ctx.beginPath(); ctx.arc(cx, y + 8, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        box(x + 6, y + 13, w - 12, h - 14, c, COLORS.shadow)
        box(cx - 5, y + 4, 10, 4, '#3a2a1a', COLORS.shadow)
        ctx.strokeStyle = COLORS.text
        ctx.lineWidth = 2
        ctx.beginPath(); ctx.moveTo(x + 4, y + 19); ctx.lineTo(x + w - 3, y + 19); ctx.stroke()
        break
      }
      case 'door': {
        // 掩体门: 门框 + 铆钉 + 中央观察缝 (可击打时透出红光)
        box(x, y, w, h, c, COLORS.shadow)
        box(x + 3, y + 4, w - 6, h - 8, '#4a3620', COLORS.shadow)
        ctx.strokeStyle = '#2c1e12'
        ctx.lineWidth = 1
        for (let ry = y + 10; ry < y + h - 6; ry += 10) {
          ctx.beginPath(); ctx.moveTo(x + 4, ry); ctx.lineTo(x + w - 4, ry); ctx.stroke()
        }
        box(cx - 4, y + 18, 8, 16, p.vulnerable ? '#ff6a3c' : '#241a12', COLORS.shadow)
        break
      }
      case 'cannon': {
        // 重型火炮: 底座 + 炮管 + 炮口
        box(x, y + h * 0.28, w, h * 0.5, c, COLORS.shadow)
        box(x + 4, y + h * 0.36, w - 8, h * 0.3, '#565050')
        box(x + w - 8, y + h * 0.16, 12, h * 0.72, '#3e3a3a', COLORS.shadow)
        box(x + 2, y + h * 0.78, w - 4, h * 0.16, '#2e2a2a')
        break
      }
      case 'core': {
        // 能量核心: 外环 + 内球 + 高光 (按可击打状态亮度变化)
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.fillStyle = p.vulnerable ? '#ffffff' : 'rgba(255,255,255,0.55)'
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) / 4.2, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = COLORS.shadow
        ctx.lineWidth = 1
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) * 0.36, 0, Math.PI * 2); ctx.stroke()
        ctx.fillStyle = 'rgba(255,255,255,0.7)'
        ctx.beginPath(); ctx.arc(cx - w * 0.14, cy - h * 0.14, 2, 0, Math.PI * 2); ctx.fill()
        break
      }
      case 'eye': {
        // 独眼/眼球: 眼白 + 虹膜 + 瞳孔 + 高光
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.fillStyle = '#fcfcfc'
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) * 0.36, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = COLORS.shadow
        ctx.beginPath(); ctx.arc(cx - w * 0.06, cy, Math.min(w, h) * 0.17, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#fcfcfc'
        ctx.beginPath(); ctx.arc(cx - w * 0.12, cy - h * 0.1, 2, 0, Math.PI * 2); ctx.fill()
        break
      }
      case 'mouth': {
        // 嘴部: 圆形口器 + 暗腔 + 利齿
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.fillStyle = '#2a1010'
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) * 0.28, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#fcfcfc'
        for (let i = 0; i < 4; i++) {
          const tw = w / 6
          const tx = x + w * 0.16 + i * (tw * 1.15)
          ctx.beginPath()
          ctx.moveTo(tx, cy - h * 0.08)
          ctx.lineTo(tx + tw / 2, cy - h * 0.28)
          ctx.lineTo(tx + tw, cy - h * 0.08)
          ctx.closePath(); ctx.fill()
        }
        break
      }
      case 'tentacle': {
        // 触手: 弯曲粗线 + 吸盘点
        ctx.strokeStyle = c
        ctx.lineWidth = 6
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(x + w / 2, y)
        ctx.quadraticCurveTo(x - 6, y + h / 2, x + w / 2, y + h)
        ctx.stroke()
        ctx.fillStyle = '#c8e8e0'
        for (let i = 1; i <= 3; i++) {
          ctx.beginPath(); ctx.arc(x + w / 2 + (i - 2) * 2, y + h * (i / 4), 1.4, 0, Math.PI * 2); ctx.fill()
        }
        break
      }
      case 'phantom': {
        // 幻影: 半透明鬼火 + 尾焰
        ctx.globalAlpha *= 0.72
        ctx.beginPath(); ctx.arc(cx, y + h * 0.35, w / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.beginPath()
        ctx.moveTo(x + 2, y + h * 0.45)
        ctx.quadraticCurveTo(cx, y + h, x + w - 2, y + h * 0.45)
        ctx.closePath(); ctx.fill()
        ctx.fillStyle = '#ffffff'
        ctx.beginPath(); ctx.arc(cx - 3, y + h * 0.32, 2, 0, Math.PI * 2); ctx.fill()
        ctx.beginPath(); ctx.arc(cx + 3, y + h * 0.32, 2, 0, Math.PI * 2); ctx.fill()
        break
      }
      case 'tank': {
        // 装甲扫讨车: 履带 + 车体 + 炮塔 + 炮管
        box(x, y + h * 0.68, w, h * 0.32, '#2e2e2e', COLORS.shadow)
        for (let i = 0; i < 6; i++) box(x + 4 + i * (w - 12) / 6, y + h * 0.76, 4, 4, '#6a6a6a')
        box(x + 4, y + h * 0.24, w - 12, h * 0.48, c, COLORS.shadow)
        ctx.beginPath(); ctx.arc(x + w * 0.42, y + h * 0.28, h * 0.24, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        box(x - 4, y + h * 0.26, 18, 5, '#3a3a3a', COLORS.shadow)
        box(x + 8, y + h * 0.4, w - 24, 5, '#565656')
        break
      }
      case 'ufo': {
        // 悬浮飞碟: 碟身 + 透明舱盖 + 灯环
        ctx.save()
        ctx.translate(cx, cy)
        ctx.scale(1, h / w)
        ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.restore()
        ctx.fillStyle = 'rgba(200,240,255,0.45)'
        ctx.beginPath(); ctx.arc(cx, cy - h * 0.1, w * 0.22, Math.PI, 0); ctx.fill()
        ctx.fillStyle = '#ffe070'
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath(); ctx.arc(cx + i * w * 0.16, cy + h * 0.16, 1.6, 0, Math.PI * 2); ctx.fill()
        }
        break
      }
      case 'armor': {
        // 重装甲: 钢板 + 铆钉 + 警示斜纹
        box(x, y, w, h, c, COLORS.shadow)
        box(x + 4, y + 4, w - 8, h - 8, '#7c7666', COLORS.shadow)
        ctx.fillStyle = '#f4c838'
        ctx.fillRect(x + 6, y + h - 14, w - 12, 7)
        ctx.strokeStyle = '#1c1610'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        for (let i = 0; i < 4; i++) {
          ctx.moveTo(x + 8 + i * 10, y + h - 7)
          ctx.lineTo(x + 14 + i * 10, y + h - 14)
        }
        ctx.stroke()
        ctx.fillStyle = '#2a2a2a'
        for (let i = 0; i < 4; i++) {
          ctx.fillRect(x + 8, y + 10 + i * 12, 2, 2)
          ctx.fillRect(x + w - 10, y + 10 + i * 12, 2, 2)
        }
        break
      }
      case 'wall': {
        // 能量墙/岩壁: 墙体 + 横向层理 + 能量裂缝
        box(x, y, w, h, c, COLORS.shadow)
        ctx.strokeStyle = 'rgba(0,0,0,0.28)'
        ctx.lineWidth = 1.2
        for (let yy = y + 10; yy < y + h; yy += 10) {
          ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke()
        }
        ctx.strokeStyle = 'rgba(200,240,255,0.5)'
        ctx.lineWidth = 1
        for (let i = 0; i < 3; i++) {
          const ly = y + 16 + i * 26
          ctx.beginPath()
          ctx.moveTo(x + 8, ly)
          ctx.lineTo(x + 26, ly + 8)
          ctx.lineTo(x + 20, ly + 18)
          ctx.stroke()
        }
        break
      }
      case 'pod': {
        // 荚舱/发生器: 胶囊 + 能量缝 + 呼吸灯
        box(x, y, w, h, c, COLORS.shadow)
        box(x + 3, y + 3, w - 6, h - 6, '#3a4a5a', COLORS.shadow)
        ctx.fillStyle = p.vulnerable ? '#ffffff' : 'rgba(255,255,255,0.45)'
        ctx.fillRect(cx - 2, y + 5, 4, h - 10)
        ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill()
        break
      }
      case 'shield': {
        // 能量护盾: 多边形盾面 + 菱形能量核心
        ctx.beginPath()
        ctx.moveTo(cx, y)
        ctx.lineTo(x + w - 2, y + h * 0.22)
        ctx.lineTo(x + w - 4, y + h * 0.78)
        ctx.lineTo(cx, y + h)
        ctx.lineTo(x + 4, y + h * 0.78)
        ctx.lineTo(x + 2, y + h * 0.22)
        ctx.closePath(); ctx.fill(); ctx.stroke()
        ctx.fillStyle = 'rgba(180,240,255,0.55)'
        ctx.beginPath()
        ctx.moveTo(cx, y + h * 0.2)
        ctx.lineTo(x + w - 8, y + h * 0.5)
        ctx.lineTo(cx, y + h * 0.8)
        ctx.lineTo(x + 8, y + h * 0.5)
        ctx.closePath(); ctx.fill()
        break
      }
      case 'drill': {
        // 钻地机械臂/臂炮: 机械臂 + 钻头 + 炮口
        box(x, y, w, h, c, COLORS.shadow)
        box(x + 3, y + 4, w - 6, h * 0.5, '#d8a050', COLORS.shadow)
        ctx.fillStyle = '#8a5a24'
        ctx.beginPath()
        ctx.moveTo(cx - 6, y + h * 0.58)
        ctx.lineTo(cx, y + h * 0.94)
        ctx.lineTo(cx + 6, y + h * 0.58)
        ctx.closePath(); ctx.fill(); ctx.stroke()
        ctx.fillStyle = '#ffe070'
        ctx.fillRect(cx - 2, y + h * 0.28, 4, h * 0.2)
        break
      }
      case 'mother': {
        // 母体: 肉块 + 触须 + 复眼
        ctx.beginPath(); ctx.arc(cx, cy, Math.min(w, h) / 2, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.strokeStyle = c
        ctx.lineWidth = 3
        for (let i = 0; i < 3; i++) {
          const tx = x + 6 + i * (w - 12) / 2
          ctx.beginPath()
          ctx.moveTo(tx, y + h - 3)
          ctx.lineTo(tx - 3, y + h + 4)
          ctx.stroke()
        }
        ctx.fillStyle = '#ffd070'
        ctx.beginPath(); ctx.arc(cx - 5, cy - 3, 2, 0, Math.PI * 2); ctx.fill()
        ctx.beginPath(); ctx.arc(cx + 5, cy - 3, 2, 0, Math.PI * 2); ctx.fill()
        break
      }
      default: {
        box(x, y, w, h, c, COLORS.shadow)
        break
      }
    }
  }
}

// 占位部件 (构造完成前避免空数组访问异常)
function makeEmpty() {
  return {
    id: '__init__', label: '', x: 0, y: 0, w: 0, h: 0, hp: 1, maxHp: 1,
    shape: 'core', color: COLORS.enemy, flash: 0, hidden: true, vulnerable: false,
    active: false, countHp: false
  }
}
