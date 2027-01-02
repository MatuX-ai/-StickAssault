import { COLORS, GAME_WIDTH, GAME_HEIGHT, WEAPONS, PLAYER_W, PLAYER_H, PLAYER_MAX_HP, CONTINUES_MAX } from '../constants.js'
import platform, { currentPlatformName } from '../../platform/index.js'
import { drawPlayer, drawGrenadeIcon, drawStickmanIcon } from './Sprites.js'

// Canvas 内 UI：HUD / 菜单 / 结算 / 虚拟按键 + 命中检测
// 所有交互均经 platform.onInput 透传，不直接访问 DOM
//
// 视觉规范 (本轮 UI 重做):
//   蒙版   全屏 rgba(14,6,8,0.78)  —— 先压暗游戏画面
//   面板   rgba(26,12,14,0.92) + 切角细双线边框 (禁止粗红大框)
//   文字   主 #fcfcfc / 战火红 #f43018 / 辅助暖橙 #fc8c38 / 次要暖沙灰 #d8c2a0
//   按钮   深色底 + 红/白描边 + 白字 (或红底白字), 160x30 逻辑像素, 文字居中
//   字体   统一粗体 sans-serif / monospace, 层级: 标题 > 分数 > 按钮 > 提示
//
//   整体为**暖红 / 深炭红**硬朗军事色调, 不使用冷紫、冷蓝、粉色调 UI。
//   游戏世界内的实体/武器颜色 (激光青弹、2P 蓝) 不受影响, 保证辨识度。

const UI = {
  // 颜色 (只用 COLORS 里已有的, 或这里明确给出的这四个)
  primary: '#fcfcfc',              // 主文字
  accentRed: '#f43018',           // 战火红 (R244 G48 B24, 零蓝偏; 原 #fc2848 带蓝呈玫红/紫红)
  cyan: '#fc8c38',                // 辅助暖橙 (原辅助青 #28e8fc)
  muted: '#d8c2a0',               // 次要文字暖沙灰 (原灰粉 #c8b0b0 / 淡紫灰 #a8b0c8)
  // 底色
  scrim: 'rgba(16,6,6,0.78)',     // 全屏暗色蒙版
  panel: 'rgba(30,12,10,0.94)',   // 面板底色
  buttonFace: 'rgba(26,10,8,0.95)', // 按钮底色
  hudFace: 'rgba(38,12,10,0.78)', // HUD 小面板底色 (暖棕炭, B<=G, 不泛紫)
  // 字体层级: 标题 > 分数 > 按钮 > 提示
  fontTitle: 'bold 30px sans-serif',
  fontTitleSmall: 'bold 22px sans-serif',
  fontSub: 'bold 13px sans-serif',
  fontSubSmall: 'bold 12px sans-serif',
  fontScore: 'bold 15px monospace',
  fontButton: 'bold 12px sans-serif',
  fontHint: 'bold 9px sans-serif',
  fontLabel: 'bold 9px monospace'
}

// 按钮几何: 统一 160x30 逻辑像素, 命中区 = 视觉区 (无外扩)
const BTN_W = 160
const BTN_H = 30

// 底部"功能按键说明"条 (仅网页 + 键盘操作时显示, 右侧带"不再显示"关闭按钮)
const KEY_GUIDE = {
  x: 6, y: 262, w: 500, h: 22,
  close: { x: 444, y: 263, w: 60, h: 20 }
}
const KEY_GUIDE_STORAGE = 'stick-assault.keyguide.hidden'
const KEY_HINTS = [
  { key: '← →', label: '移动' },
  { key: '↑', label: '瞄准' },
  { key: '↓', label: '蹲/卧倒' },
  { key: 'Z', label: '跳跃' },
  { key: 'X', label: '射击' },
  { key: 'C', label: '投弹' },
  { key: 'Enter', label: '暂停' }
]

const RECT = {
  sound: { x: 456, y: 4, w: 20, h: 16 },
  music: { x: 478, y: 4, w: 20, h: 16 },
  pause: { x: 300, y: 4, w: 20, h: 18 },
  start: { x: 176, y: 155, w: BTN_W, h: BTN_H },
  resume: { x: 176, y: 128, w: BTN_W, h: BTN_H },
  // 暂停面板: 返回菜单 (继续之上)
  menuPause: { x: 176, y: 162, w: BTN_W, h: BTN_H },
  // 失败/结算面板: 重试本关 / 返回菜单 / 重新开始 (纵向排列)
  retryStage: { x: 176, y: 118, w: BTN_W, h: BTN_H },
  menu: { x: 176, y: 152, w: BTN_W, h: BTN_H },
  restart: { x: 176, y: 186, w: BTN_W, h: BTN_H },
  keyGuideClose: KEY_GUIDE.close,
  up: { x: 34, y: 202, w: 24, h: 24 },
  down: { x: 34, y: 250, w: 24, h: 24 },
  left: { x: 10, y: 226, w: 24, h: 24 },
  right: { x: 58, y: 226, w: 24, h: 24 },
  shoot: { x: 442, y: 228, w: 32, h: 32 },
  jump: { x: 470, y: 192, w: 32, h: 32 },
  // 手雷投掷键 (右下角, 与射击/跳跃并列; 放在射击键正上方, 不与跳跃键重叠)
  grenade: { x: 438, y: 192, w: 32, h: 32 }
}

const TOUCH_ACTIONS = ['up', 'down', 'left', 'right', 'shoot', 'jump', 'grenade']

function inRect(px, py, r) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h
}

function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

// 切角矩形路径 (八边形): 四个角各切 cut 像素
function cutRectPath(ctx, x, y, w, h, cut = 6) {
  const c = Math.min(cut, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + c, y)
  ctx.lineTo(x + w - c, y)
  ctx.lineTo(x + w, y + c)
  ctx.lineTo(x + w, y + h - c)
  ctx.lineTo(x + w - c, y + h)
  ctx.lineTo(x + c, y + h)
  ctx.lineTo(x, y + h - c)
  ctx.lineTo(x, y + c)
  ctx.closePath()
}

// 切角细双线面板: 深色底 + 外细线 + 内细线 (间距 4px), 无粗红大框
function cutPanel(ctx, x, y, w, h, opts = {}) {
  const accent = opts.accent || UI.muted
  const cut = opts.cut === undefined ? 8 : opts.cut
  ctx.save()
  ctx.fillStyle = opts.fill || UI.panel
  cutRectPath(ctx, x, y, w, h, cut)
  ctx.fill()
  ctx.strokeStyle = accent
  ctx.lineWidth = 1
  ctx.lineJoin = 'miter'
  cutRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, cut)
  ctx.stroke()
  ctx.strokeStyle = opts.inner || 'rgba(244,180,120,0.22)'
  cutRectPath(ctx, x + 4.5, y + 4.5, w - 9, h - 9, Math.max(2, cut - 3))
  ctx.stroke()
  ctx.restore()
}

// HUD 小面板: 深色半透明 + 单细线
function hudPanel(ctx, x, y, w, h) {
  ctx.save()
  ctx.fillStyle = UI.hudFace
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = 'rgba(252,252,252,0.26)'
  ctx.lineWidth = 1
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  ctx.restore()
}

// 按钮: 深色底 + 红色/白色描边 + 白字; 红底白字为强调态
// variant: 'ghost' (深底红描边) | 'solid' (红底白字) | 'white' (深底白描边)
function button(ctx, r, label, opts = {}) {
  const variant = opts.variant || 'ghost'
  const pressed = !!opts.pressed
  const accent = variant === 'white' ? UI.primary : UI.accentRed
  const face = variant === 'solid' ? UI.accentRed : UI.buttonFace
  ctx.save()
  // 按下反馈: 整体下沉 1px
  const dy = pressed ? 1 : 0
  ctx.fillStyle = face
  ctx.fillRect(r.x, r.y + dy, r.w, r.h)
  ctx.strokeStyle = accent
  ctx.lineWidth = 1.5
  ctx.lineCap = 'round'
  ctx.strokeRect(r.x + 0.75, r.y + 0.75 + dy, r.w - 1.5, r.h - 1.5)
  // 左端强调色短竖条 (细线条, 不做粗边框)
  ctx.strokeStyle = accent
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(r.x + 5, r.y + 8 + dy)
  ctx.lineTo(r.x + 5, r.y + r.h - 8 + dy)
  ctx.stroke()
  ctx.fillStyle = UI.primary
  ctx.font = UI.fontButton
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, r.x + r.w / 2 + 3, r.y + r.h / 2 + 0.5 + dy)
  ctx.restore()
}

export class CanvasUI {
  constructor() {
    const query = platform.getQuery ? platform.getQuery() : null
    const info = platform.getScreenInfo ? platform.getScreenInfo() : { width: GAME_WIDTH }
    this.touchMode = !!(query && query.get('touch') === '1') ||
      (info && info.width > 0 && info.width < 820)
    this.pointers = new Map() // pointerId -> action | null
    this.onTouchDetected = null
    this.pressed = null      // 当前被按住的 UI 按钮 kind (用于按下反馈)
    // 底部按键说明条: 仅网页端 + 键盘操作时显示; 用户点"不再显示"后持久化隐藏
    this.keyGuideHidden = this.loadKeyGuideHidden()
  }

  // 读取"按键说明已隐藏"状态 (网页端 localStorage; 小游戏端为空实现, 不影响)
  loadKeyGuideHidden() {
    try {
      if (!platform.getStorage) return false
      return platform.getStorage(KEY_GUIDE_STORAGE) === '1'
    } catch (e) {
      return false
    }
  }

  // 持久化"不再显示"
  saveKeyGuideHidden() {
    try {
      if (platform.setStorage) platform.setStorage(KEY_GUIDE_STORAGE, '1')
    } catch (e) {
      // 存储不可用时静默降级 (本次会话内仍然隐藏)
    }
  }

  // 底部按键说明条是否应当显示:
  //   仅网页端 (web) + 键盘操作(非触摸模式) + 用户未点"不再显示"
  shouldShowKeyGuide() {
    if (this.keyGuideHidden) return false
    if (this.touchMode) return false
    if (currentPlatformName && currentPlatformName() !== 'web') return false
    return true
  }

  hitButton(px, py, game) {
    if (inRect(px, py, RECT.sound)) return { kind: 'sound' }
    if (inRect(px, py, RECT.music)) return { kind: 'music' }
    if (inRect(px, py, RECT.pause)) return { kind: 'pause' }
    if (this.shouldShowKeyGuide() && inRect(px, py, RECT.keyGuideClose)) {
      return { kind: 'keyguide-close' }
    }
    if (game.state === 'menu' && inRect(px, py, RECT.start)) return { kind: 'start' }
    if (game.state === 'paused') {
      if (inRect(px, py, RECT.resume)) return { kind: 'resume' }
      if (inRect(px, py, RECT.menuPause)) return { kind: 'menu' }
    }
    if (game.state === 'gameover' || game.state === 'victory') {
      // 失败: 重试本关 / 返回菜单 / 重新开始
      // 通关: 只显示 返回菜单 / 重新开始 (无"重试本关")
      if (game.state === 'gameover' && inRect(px, py, RECT.retryStage)) {
        return { kind: 'continue-stage' }
      }
      if (inRect(px, py, RECT.menu)) return { kind: 'menu' }
      if (inRect(px, py, RECT.restart)) return { kind: 'restart' }
    }
    if (this.touchMode && (game.state === 'playing' || game.state === 'paused')) {
      for (const action of TOUCH_ACTIONS) {
        if (inRect(px, py, RECT[action])) return { kind: 'touch', action }
      }
    }
    return null
  }

  activate(hit, game) {
    if (!hit) return
    if (hit.kind === 'sound') { game.toggleSound(); return }
    if (hit.kind === 'music') { game.toggleMusic(); return }
    if (hit.kind === 'pause') {
      if (game.state === 'playing') game.setState('paused')
      else if (game.state === 'paused') { game.setState('playing'); game.audio.resumeMusic() }
      return
    }
    if (hit.kind === 'resume') {
      game.setState('playing')
      // 统一走 resumeMusic(): 内部判断"暂停续播 / 未播起播 / 已在播 no-op"
      game.audio.resumeMusic()
      return
    }
    if (hit.kind === 'menu') {
      game.returnToMenu()
      return
    }
    if (hit.kind === 'continue-stage') {
      game.continueGame()
      return
    }
    if (hit.kind === 'restart') {
      game.audio.init()
      game.audio.resume()
      game.startGame()
      return
    }
    if (hit.kind === 'keyguide-close') {
      this.keyGuideHidden = true
      this.saveKeyGuideHidden()
      return
    }
    if (hit.kind === 'start') {
      game.audio.init()
      game.audio.resume()
      game.startGame()
      return
    }
    if (hit.kind === 'touch') game.setTouch(hit.action, true)
  }

  handlePointer(type, e, game) {
    if (type === 'touch' && !this.touchMode) {
      this.touchMode = true
      if (this.onTouchDetected) this.onTouchDetected()
    }
    if (type === 'pointerdown') {
      const hit = this.hitButton(e.x, e.y, game)
      this.pointers.set(e.id, hit && hit.kind === 'touch' ? hit.action : null)
      // 记录被按下的 UI 按钮 (非虚拟按键), 供按下反馈
      this.pressed = hit && hit.kind !== 'touch' ? hit.kind : null
      this.activate(hit, game)
      return
    }
    if (type === 'pointerup' || type === 'pointercancel') {
      const action = this.pointers.get(e.id)
      if (action) game.setTouch(action, false)
      this.pointers.delete(e.id)
      this.pressed = null
      return
    }
    if (type === 'pointermove') {
      const prev = this.pointers.get(e.id)
      if (prev == null) return
      const hit = this.hitButton(e.x, e.y, game)
      const next = hit && hit.kind === 'touch' ? hit.action : null
      if (next !== prev) {
        if (prev) game.setTouch(prev, false)
        if (next) game.setTouch(next, true)
        this.pointers.set(e.id, next)
      }
    }
  }

  // === HUD（统一深色半透明小面板 + 细线条, 三块互不重叠） ===
  renderHud(ctx, game) {
    if (game.state !== 'playing' && game.state !== 'paused' && game.state !== 'levelclear') return
    ctx.save()
    // 左: SCORE / 血条 / LIVES+CONT
    hudPanel(ctx, 6, 4, 116, 48)
    // 中左: STAGE (加宽面板, 数值右对齐防溢出)
    hudPanel(ctx, 130, 4, 68, 18)
    // 中: WPN (随 STAGE 面板右移, 保持右边线 288)
    hudPanel(ctx, 202, 4, 86, 18)
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.font = UI.fontLabel
    ctx.fillStyle = UI.muted
    ctx.fillText('SCORE', 11, 13)
    ctx.fillStyle = UI.primary
    ctx.fillText(String(game.score).padStart(6, '0'), 48, 13)
    // 血条: 长条形, 每格代表 1 点血量 (满血 5 格)
    const hp = game.player ? Math.max(0, game.player.hp) : 0
    const maxHp = game.player && game.player.maxHp ? game.player.maxHp : PLAYER_MAX_HP
    const hpX = 11, hpY = 26, hpW = 84, hpH = 7
    ctx.fillStyle = 'rgba(20,8,8,0.85)'
    ctx.fillRect(hpX, hpY, hpW, hpH)
    const cellW = hpW / maxHp
    for (let i = 0; i < maxHp; i++) {
      const filled = i < hp
      ctx.fillStyle = filled
        ? (hp <= 1 ? UI.accentRed : '#fcfc28')
        : 'rgba(252,252,252,0.12)'
      ctx.fillRect(hpX + i * cellW + 0.5, hpY + 0.5, cellW - 1, hpH - 1)
    }
    ctx.strokeStyle = 'rgba(252,252,252,0.32)'
    ctx.lineWidth = 1
    ctx.strokeRect(hpX + 0.5, hpY + 0.5, hpW - 1, hpH - 1)
    // 血量数值 (血条右侧), 不用标签, 避免与 SCORE 行重叠
    ctx.fillStyle = UI.muted
    ctx.fillText(`${hp}/${maxHp}`, hpX + hpW + 4, hpY + hpH / 2)
    // 命数 (小火柴人图标) 与续关次数
    const lives = Math.max(0, game.player ? game.player.lives : 0)
    if (lives <= 0) {
      ctx.font = UI.fontLabel
      ctx.fillStyle = UI.muted
      ctx.fillText('-', 11, 41)
    } else {
      // 最多 6 个图标; 超出用 "+N" 摘要, 避免溢出到 CONT 区域
      const shown = lives <= 6 ? lives : 4
      for (let i = 0; i < shown; i++) {
        drawStickmanIcon(ctx, 13 + i * 7, 46, 10, UI.accentRed)
      }
      if (lives > 6) {
        ctx.font = UI.fontLabel
        ctx.fillStyle = UI.accentRed
        ctx.fillText(`+${lives - shown}`, 38, 41)
      }
    }
    ctx.font = UI.fontLabel
    ctx.fillStyle = UI.muted
    ctx.fillText('CONT', 56, 41)
    ctx.fillStyle = UI.primary
    ctx.fillText(String(game.continuesLeft), 80, 41)
    // 手雷余量: 红色手雷图标 + xN (放在 CONT 右侧, 血条下方同一行)
    const gr = game.player ? Math.max(0, game.player.grenades) : 0
    drawGrenadeIcon(ctx, 97, 41, 3)
    ctx.fillStyle = gr > 0 ? UI.primary : UI.muted
    ctx.fillText(`x${gr}`, 103, 41)
    ctx.fillStyle = UI.muted
    ctx.fillText('STAGE', 134, 13)
    ctx.fillStyle = UI.primary
    ctx.textAlign = 'right'
    ctx.fillText(`${game.currentLevel}/${game.totalLevels}`, 193, 13)
    ctx.textAlign = 'left'
    ctx.fillStyle = UI.muted
    ctx.fillText('WPN', 207, 13)
    const w = game.player ? game.player.weapon : 'N'
    ctx.fillStyle = (WEAPONS[w] && WEAPONS[w].color) || UI.primary
    ctx.fillText((WEAPONS[w] && WEAPONS[w].name) || w, 234, 13)
    ctx.restore()

    // Boss 血条 (复用 HUD 面板样式, 仅在 Boss 激活时出现)
    this.renderBossBar(ctx, game)
    // Boss 入场预警横幅
    this.renderBossIntro(ctx, game)
    // 击杀连击 Combo (右上角, 与 HUD/Boss 血条互不重叠)
    this.renderCombo(ctx, game)

    // 顶部暂停按钮
    this.renderIconButton(ctx, RECT.pause, game.state === 'paused' ? 'play' : 'pause', false)
    // 音效/音乐按钮
    this.renderIconButton(ctx, RECT.sound, 'sound', !game.audio.enabled)
    this.renderIconButton(ctx, RECT.music, 'music', !game.audio.musicEnabled)
  }

  // 关底血条: 当前已激活的多部位 Boss (分部位段 + 当前弱点 + 阶段)
  renderBossBar(ctx, game) {
    const boss = game.activeBoss && game.activeBoss.alive && game.activeBoss.activated ? game.activeBoss : null
    const guards = (!boss && game.guardsTriggered && !game.guardsCleared)
      ? game.enemies.filter(e => e.alive && e.isGuard)
      : null
    if (!boss && (!guards || guards.length === 0)) return
    if (!boss) {
      // 关底精英守卫: 沿用旧面板 (x 数量 + 总血量条)
      const bx = 130, by = 26, bw = 190, bh = 18
      hudPanel(ctx, bx, by, bw, bh)
      ctx.save()
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'left'
      ctx.font = UI.fontLabel
      ctx.fillStyle = UI.muted
      ctx.fillText('GUARD', bx + 5, by + 9)
      const barX = bx + 34, barY = by + 6, barH = 6, barW = bw - 62
      ctx.textAlign = 'right'
      ctx.fillStyle = UI.primary
      ctx.fillText(`x${guards.length}`, bx + bw - 6, by + 9)
      ctx.textAlign = 'left'
      ctx.fillStyle = UI.buttonFace
      ctx.fillRect(barX, barY, barW, barH)
      const cur = guards.reduce((sum, e) => sum + Math.max(0, e.hp), 0)
      const max = game.guardsTotalHp || cur
      const ratio = Math.max(0, Math.min(1, cur / max))
      ctx.fillStyle = UI.accentRed
      ctx.fillRect(barX, barY, barW * ratio, barH)
      ctx.strokeStyle = 'rgba(252,252,252,0.35)'
      ctx.lineWidth = 1
      ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, barH - 1)
      ctx.restore()
      return
    }
    const bx = 130, by = 26, bw = 196, bh = 28
    hudPanel(ctx, bx, by, bw, bh)
    ctx.save()
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.font = UI.fontLabel
    ctx.fillStyle = UI.muted
    ctx.fillText(boss.shortName || 'BOSS', bx + 5, by + 9)
    const barX = bx + 68, barY = by + 5, barH = 6
    const barW = bw - 74
    ctx.fillStyle = UI.buttonFace
    ctx.fillRect(barX, barY, barW, barH)
    // 分部位血量段: 每个可计血部位按 maxHp 占比分段, 残血按比例填充
    const pool = boss.parts.filter(p => p.active && p.countHp && p.maxHp > 0)
    const totalMax = pool.reduce((s, p) => s + p.maxHp, 0) || 1
    let cursor = barX
    for (const p of pool) {
      const segW = barW * (p.maxHp / totalMax)
      const ratio = Math.max(0, Math.min(1, p.hp / p.maxHp))
      ctx.fillStyle = (p.vulnerable && !p.hidden) ? UI.accentRed : '#9a6a58'
      ctx.fillRect(cursor, barY, segW * ratio, barH)
      cursor += segW
    }
    // 分段竖线
    cursor = barX
    ctx.strokeStyle = 'rgba(16,6,6,0.9)'
    ctx.lineWidth = 1
    for (let i = 0; i < pool.length - 1; i++) {
      cursor += barW * (pool[i].maxHp / totalMax)
      ctx.beginPath()
      ctx.moveTo(cursor + 0.5, barY)
      ctx.lineTo(cursor + 0.5, barY + barH)
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgba(252,252,252,0.35)'
    ctx.strokeRect(barX + 0.5, barY + 0.5, barW - 1, barH - 1)
    // 第二行: 当前弱点 + 阶段进度
    ctx.font = UI.fontHint
    ctx.fillStyle = UI.muted
    const weak = boss.getWeakLabels ? boss.getWeakLabels() : []
    ctx.fillText(`弱点: ${weak.join(' / ') || '寻找破绽'}`, bx + 5, by + 21)
    const totalPhases = (boss.def && boss.def.phases) ? boss.def.phases.length : 1
    const curPhase = (boss.stagePhase != null ? boss.stagePhase : 0) + 1
    ctx.textAlign = 'right'
    ctx.fillStyle = UI.cyan
    ctx.fillText(`P${curPhase}/${totalPhases}`, bx + bw - 5, by + 21)
    ctx.restore()
  }

  // Boss 入场预警横幅: 激活后的 introTimer 内显示
  renderBossIntro(ctx, game) {
    const boss = game.activeBoss
    if (!boss || !boss.alive || !boss.activated || boss.introTimer <= 0) return
    const total = (boss.def && boss.def.introFrames) || 42
    const k = Math.min(1, boss.introTimer / Math.max(1, total))
    const y = 90
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const flash = Math.floor(boss.introTimer / 4) % 2 === 0
    ctx.fillStyle = 'rgba(16,6,6,0.74)'
    ctx.fillRect(96, y - 24, 320, 48)
    ctx.strokeStyle = flash ? UI.accentRed : UI.cyan
    ctx.lineWidth = 1.5
    ctx.strokeRect(96.5, y - 23.5, 319, 47)
    ctx.font = UI.fontLabel
    ctx.fillStyle = flash ? UI.accentRed : UI.cyan
    ctx.fillText('WARNING  BOSS APPROACHING', GAME_WIDTH / 2, y - 12)
    ctx.font = UI.fontSub
    ctx.fillStyle = UI.primary
    ctx.fillText(boss.name || 'BOSS', GAME_WIDTH / 2, y + 5)
    ctx.fillStyle = UI.accentRed
    ctx.fillRect(106, y + 17, 300 * k, 2)
    ctx.restore()
  }

  // 击杀连击面板: 位于 WPN/暂停按钮右侧、音效按钮左侧, 与 Boss 血条 (y=26..44) 不重叠
  renderCombo(ctx, game) {
    if (game.combo <= 0) return
    const fade = game.comboTimer < 45 ? Math.max(0, game.comboTimer / 45) : 1
    if (fade <= 0) return
    const pulse = game.comboFlash > 0 && game.comboFlash % 4 < 2
    const x = 326, y = 4, w = 124, h = 18
    ctx.save()
    ctx.globalAlpha = fade
    ctx.fillStyle = 'rgba(20,8,8,0.8)'
    ctx.fillRect(x, y, w, h)
    ctx.strokeStyle = pulse ? UI.cyan : 'rgba(252,252,252,0.26)'
    ctx.lineWidth = 1
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.font = UI.fontLabel
    ctx.fillStyle = UI.cyan
    ctx.fillText('COMBO', x + 6, y + 9)
    ctx.fillStyle = pulse ? UI.cyan : UI.primary
    ctx.fillText(`x${game.combo}`, x + 48, y + 9)
    ctx.restore()
  }

  renderIconButton(ctx, r, kind, muted) {
    ctx.save()
    ctx.fillStyle = UI.hudFace
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.globalAlpha = muted ? 0.45 : 0.9
    ctx.strokeStyle = 'rgba(252,252,252,0.5)'
    ctx.lineWidth = 1
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
    const cx = r.x + r.w / 2
    const cy = r.y + r.h / 2
    ctx.strokeStyle = muted ? UI.muted : UI.primary
    ctx.fillStyle = ctx.strokeStyle
    if (kind === 'pause') {
      ctx.beginPath()
      ctx.moveTo(cx - 3, cy - 4); ctx.lineTo(cx - 3, cy + 4)
      ctx.moveTo(cx + 3, cy - 4); ctx.lineTo(cx + 3, cy + 4)
      ctx.stroke()
    } else if (kind === 'play') {
      ctx.beginPath()
      ctx.moveTo(cx - 3, cy - 4)
      ctx.lineTo(cx + 4, cy)
      ctx.lineTo(cx - 3, cy + 4)
      ctx.closePath()
      ctx.stroke()
    } else if (kind === 'sound') {
      ctx.beginPath()
      ctx.moveTo(cx - 5, cy - 2); ctx.lineTo(cx - 2, cy - 2)
      ctx.lineTo(cx + 1, cy - 5); ctx.lineTo(cx + 1, cy + 5)
      ctx.lineTo(cx - 2, cy + 2); ctx.lineTo(cx - 5, cy + 2)
      ctx.closePath()
      ctx.stroke()
      if (!muted) {
        ctx.beginPath()
        ctx.arc(cx + 2, cy, 4, -Math.PI * 0.35, Math.PI * 0.35)
        ctx.stroke()
      }
    } else if (kind === 'music') {
      ctx.beginPath()
      ctx.moveTo(cx - 2, cy + 4); ctx.lineTo(cx - 2, cy - 4)
      ctx.lineTo(cx + 5, cy - 5); ctx.lineTo(cx + 5, cy + 3)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx - 4, cy + 4, 2, 0, Math.PI * 2)
      ctx.arc(cx + 3, cy + 3, 2, 0, Math.PI * 2)
      ctx.fill()
    }
    // 关闭态: 右上角叠加醒目的红色 × (两笔交叉, 不随图标弱化)
    if (muted) {
      ctx.globalAlpha = 1
      ctx.strokeStyle = UI.accentRed
      ctx.lineWidth = 1.8
      ctx.lineCap = 'round'
      line(ctx, cx + 3, cy - 5, cx + 8, cy)
      line(ctx, cx + 8, cy - 5, cx + 3, cy)
    }
    ctx.restore()
  }

  // === 启动 / 菜单画面 ===
  renderMenu(ctx, game) {
    ctx.save()
    // 背景: 深炭红夜色渐变 (压暗, 不抢前景, 无冷紫/冷蓝倾向)
    const grad = ctx.createLinearGradient(0, 0, 0, GAME_HEIGHT)
    grad.addColorStop(0, '#280c0a')
    grad.addColorStop(0.55, '#180706')
    grad.addColorStop(1, '#0c0403')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT)

    // 远景简笔山脊线 (低对比地平线背景)
    ctx.beginPath()
    ctx.moveTo(0, 196)
    ctx.lineTo(52, 174)
    ctx.lineTo(96, 190)
    ctx.lineTo(150, 160)
    ctx.lineTo(206, 184)
    ctx.lineTo(268, 166)
    ctx.lineTo(330, 188)
    ctx.lineTo(396, 170)
    ctx.lineTo(462, 186)
    ctx.lineTo(GAME_WIDTH, 178)
    ctx.lineTo(GAME_WIDTH, 200)
    ctx.lineTo(0, 200)
    ctx.closePath()
    ctx.fillStyle = 'rgba(252,252,252,0.035)'
    ctx.fill()
    ctx.strokeStyle = 'rgba(252,252,252,0.10)'
    ctx.lineWidth = 1
    ctx.stroke()

    // 简笔十字星
    ctx.lineCap = 'round'
    ctx.lineWidth = 1
    for (let i = 0; i < 30; i++) {
      const sx = (i * 37 + game.frame * 0.3) % GAME_WIDTH
      const sy = (i * 23) % 84
      const tw = Math.sin(game.frame * 0.05 + i) * 0.5 + 0.5
      ctx.strokeStyle = `rgba(252,252,252,${tw * 0.26})`
      const r = 1 + tw * 1.5
      ctx.beginPath()
      ctx.moveTo(sx - r, sy); ctx.lineTo(sx + r, sy)
      ctx.moveTo(sx, sy - r); ctx.lineTo(sx, sy + r)
      ctx.stroke()
    }

    // 地面带 (下半部略亮, 让站在上面的角色剪影读得出来)
    ctx.fillStyle = 'rgba(252,252,252,0.04)'
    ctx.fillRect(0, 236, GAME_WIDTH, GAME_HEIGHT - 236)
    ctx.strokeStyle = 'rgba(252,252,252,0.14)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(0, 236.5)
    ctx.lineTo(GAME_WIDTH, 236.5)
    ctx.stroke()

    // 主视觉: 玩家实心红色火柴人站在**最左**、面向右 + 右侧 3 个敌人剪影 (面向左对峙)
    this.drawMenuHero(ctx, game)
    this.drawMenuSilhouette(ctx, 394, 236, 'visor', COLORS.explosion, -1)
    this.drawMenuSilhouette(ctx, 422, 236, 'cap', UI.cyan, -1)
    this.drawMenuSilhouette(ctx, 450, 236, 'helmet', UI.muted, -1)

    // 正式英文主标题 (红在下偏移, 白在上)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    ctx.font = UI.fontTitle
    ctx.fillStyle = UI.accentRed
    ctx.fillText('STICK ASSAULT', GAME_WIDTH / 2 + 2, 38)
    ctx.fillStyle = UI.primary
    ctx.fillText('STICK ASSAULT', GAME_WIDTH / 2, 36)
    // 英文副标题 (青色)
    ctx.font = UI.fontSub
    ctx.fillStyle = UI.cyan
    ctx.fillText('REDLINE SQUAD', GAME_WIDTH / 2, 58)
    // 中文标题
    ctx.font = UI.fontSub
    ctx.fillStyle = UI.primary
    ctx.fillText('—— 火柴突击 ——', GAME_WIDTH / 2, 78)

    // 菜单说明: 压缩为 2 行
    ctx.font = UI.fontHint
    ctx.fillStyle = UI.muted
    ctx.fillText('10 关突入敌巢 — 多部位 BOSS 与弱点', GAME_WIDTH / 2, 98)
    ctx.fillText('武器箱: N 普通 · M 机枪 · L 激光 · F 火焰 · S 散弹', GAME_WIDTH / 2, 110)

    // 主按钮
    button(ctx, RECT.start, 'START MISSION', {
      variant: 'solid',
      pressed: this.pressed === 'start'
    })

    // 按钮下方提示 (触屏 + 键盘同时显示)
    ctx.font = UI.fontHint
    ctx.fillStyle = UI.primary
    ctx.fillText('Enter / 点击开始', GAME_WIDTH / 2, 196)
    ctx.restore()

    // 右上角音效 / 音乐图标 (简笔线条化)
    this.renderIconButton(ctx, RECT.sound, 'sound', !game.audio.enabled)
    this.renderIconButton(ctx, RECT.music, 'music', !game.audio.musicEnabled)

    // 底部功能按键说明条 (菜单态也显示, 避免两处重复按键说明)
    this.renderKeyGuide(ctx, game)
  }

  // 菜单主视觉: 复用玩家骨架绘制 (红头带 / 站姿持枪), 不改动玩家绘制逻辑
  // 站位: **画面最左侧**, 面向右 (敌人剪影在右侧, 与之对峙)
  drawMenuHero(ctx, game) {
    const boxX = 62
    const footY = 236
    const boxY = footY - PLAYER_H
    const cx = boxX + PLAYER_W / 2
    ctx.save()
    // 柔和聚光: 跟随头带配色 (1P 红 / 2P 蓝)
    const blue = game.playerVariant === 'blue'
    const glowRGB = blue ? '40,96,200' : '244,48,24'
    const glow = ctx.createRadialGradient(cx, 198, 4, cx, 198, 44)
    glow.addColorStop(0, `rgba(${glowRGB},0.16)`)
    glow.addColorStop(0.45, `rgba(${glowRGB},0.07)`)
    glow.addColorStop(1, `rgba(${glowRGB},0)`)
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(cx, 198, 44, 0, Math.PI * 2)
    ctx.fill()
    // 脚下光斑
    const spot = ctx.createRadialGradient(cx, footY, 2, cx, footY, 22)
    spot.addColorStop(0, 'rgba(252,252,252,0.30)')
    spot.addColorStop(1, 'rgba(252,252,252,0)')
    ctx.fillStyle = spot
    ctx.beginPath()
    ctx.ellipse(cx, footY, 22, 7, 0, 0, Math.PI * 2)
    ctx.fill()
    // 地面短线
    ctx.strokeStyle = 'rgba(252,252,252,0.34)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(boxX - 16, footY + 0.5)
    ctx.lineTo(boxX + 30, footY + 0.5)
    ctx.stroke()
    // 面向右 (与右侧敌人剪影对峙)
    drawPlayer(ctx, boxX, boxY, PLAYER_W, PLAYER_H, 1, 'stand', 0, game.frame, 'S', 0, null, game.playerVariant)
    ctx.restore()
  }

  // 菜单用的敌人剪影: 实心圆头 + 粗圆管四肢 + 不同帽子, 纯色区分
  // dir: -1 面向左 (与玩家对峙), 1 面向右
  drawMenuSilhouette(ctx, x, groundY, hat, color, dir = -1) {
    ctx.save()
    ctx.globalAlpha = 0.9
    ctx.fillStyle = color
    ctx.strokeStyle = color
    ctx.lineWidth = 6.2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    const headR = 5.6
    const headY = groundY - 30
    const neckY = headY + headR
    const hipY = groundY - 13
    const f = dir
    // 实心圆头
    ctx.beginPath()
    ctx.arc(x, headY, headR, 0, Math.PI * 2)
    ctx.fill()
    // 躯干 + 双腿
    ctx.beginPath()
    ctx.moveTo(x, neckY)
    ctx.lineTo(x, hipY)
    ctx.moveTo(x, hipY)
    ctx.lineTo(x - 4 * f, groundY - 2)
    ctx.moveTo(x, hipY)
    ctx.lineTo(x + 4 * f, groundY - 2)
    ctx.stroke()
    // 持枪手臂 (指向朝向)
    ctx.beginPath()
    ctx.moveTo(x, neckY + 2)
    ctx.lineTo(x + 7 * f, neckY + 5)
    ctx.stroke()
    // 枪 (深色粗管) —— 长度与手臂相当, 才像"步枪"而不是"短棍"
    ctx.strokeStyle = 'rgba(20,8,8,0.85)'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(x + 3 * f, neckY + 5)
    ctx.lineTo(x + 15 * f, neckY + 5)
    ctx.stroke()
    // 枪托 (后端下折一小段, 增加机械感)
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x + 3 * f, neckY + 5)
    ctx.lineTo(x + 1 * f, neckY + 8)
    ctx.stroke()
    // 帽子 (三种自然造型区分: 军盔 / 鸭舌帽 / 头带)
    ctx.fillStyle = color
    if (hat === 'helmet') {
      // 军盔: 上半圆罩 + 两侧护耳
      ctx.beginPath()
      ctx.arc(x, headY - 0.5, headR + 1.2, Math.PI * 1.02, Math.PI * 1.98)
      ctx.closePath()
      ctx.fill()
      ctx.fillRect(x - headR - 1.2, headY - 1, 2.2, 4.5)
      ctx.fillRect(x + headR - 1, headY - 1, 2.2, 4.5)
    } else if (hat === 'cap') {
      // 鸭舌帽: 圆顶 + 朝**朝向**伸出的帽檐 (敌人朝左, 帽檐就朝左)
      ctx.beginPath()
      ctx.arc(x, headY - 0.5, headR + 1, Math.PI * 1.0, Math.PI * 2.0)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(x + f * headR * 0.4, headY - 1.5)
      ctx.lineTo(x + f * (headR + 4.5), headY - 1.5)
      ctx.lineTo(x + f * (headR + 4.5), headY + 1)
      ctx.lineTo(x + f * headR * 0.4, headY + 1)
      ctx.closePath()
      ctx.fill()
    } else {
      // 头带: 额头一条横带 + 后脑飘带 (红匪标记, 飘带朝**背离朝向**一侧)
      ctx.fillRect(x - headR - 1, headY - 2.6, (headR + 1) * 2, 2.4)
      ctx.beginPath()
      ctx.moveTo(x - f * headR + f * 1, headY - 1.5)
      ctx.lineTo(x - f * (headR + 4.5), headY - 0.5)
      ctx.lineTo(x - f * (headR + 4.5), headY + 1.5)
      ctx.lineTo(x - f * headR + f * 1, headY + 0.5)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }

  // === 暂停 / 过关 / 结算 ===
  renderOverlay(ctx, game) {
    if (game.state === 'paused') {
      ctx.save()
      // 全屏暗色蒙版 (先压暗游戏画面)
      ctx.fillStyle = UI.scrim
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT)
      ctx.restore()

      // 居中深色面板 (含"继续"与"返回菜单"两个按钮, 面板相应加高)
      const pw = 220
      const ph = 164
      const px = GAME_WIDTH / 2 - pw / 2
      const py = GAME_HEIGHT / 2 - ph / 2 - 10
      cutPanel(ctx, px, py, pw, ph, { accent: UI.primary })

      ctx.save()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      ctx.font = UI.fontTitleSmall
      ctx.fillStyle = UI.primary
      ctx.fillText('PAUSED', GAME_WIDTH / 2, py + 30)
      ctx.font = UI.fontSub
      ctx.fillStyle = UI.cyan
      ctx.fillText('暂停', GAME_WIDTH / 2, py + 50)
      ctx.restore()

      button(ctx, RECT.resume, '继续 / RESUME', {
        variant: 'ghost',
        pressed: this.pressed === 'resume'
      })
      button(ctx, RECT.menuPause, '返回菜单 / MENU', {
        variant: 'ghost',
        pressed: this.pressed === 'menu'
      })

      // 触屏 + 键盘提示同时显示 (画在面板内, 不压到游戏画面上)
      ctx.save()
      ctx.textAlign = 'center'
      ctx.font = UI.fontHint
      ctx.fillStyle = UI.muted
      ctx.fillText('Enter 继续 · M 返回菜单', GAME_WIDTH / 2, py + ph - 12)
      ctx.restore()
      return
    }

    if (game.state === 'levelclear') {
      // 过关接应演出期间**不压暗全屏**: 载具进场/登机/撤离必须完整可见,
      // 改为顶部紧凑横幅 (STAGE CLEAR + 接应载具状态 + 奖命/下一关提示)
      const ex = game.extraction
      ctx.save()
      const pw = 236
      const ph = game.levelClearBonus ? 66 : 54
      const px = GAME_WIDTH / 2 - pw / 2
      const py = 58
      ctx.fillStyle = UI.panel
      ctx.fillRect(px, py, pw, ph)
      ctx.strokeStyle = UI.cyan
      ctx.lineWidth = 1.5
      ctx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = UI.fontSub
      ctx.fillStyle = UI.primary
      ctx.fillText(`STAGE CLEAR · 第 ${game.currentLevel} 关完成`, GAME_WIDTH / 2, py + 13)
      ctx.font = UI.fontHint
      ctx.fillStyle = UI.cyan
      const phaseText = !ex ? ''
        : ex.phase === 'approach' ? `${ex.name} 正在赶来接应...`
          : ex.phase === 'idle' ? (ex.playerBoarded ? `${ex.name} 待机中...` : `登机中: ${ex.name}`)
            : ex.phase === 'depart' ? `${ex.name} 撤离中...` : '撤离完成'
      ctx.fillText(phaseText, GAME_WIDTH / 2, py + 27)
      if (game.levelClearBonus) {
        ctx.fillStyle = UI.accentRed
        ctx.fillText('过关奖励 +1 命', GAME_WIDTH / 2, py + 39)
      }
      if (ex && ex.phase === 'depart' && Math.floor(game.frame / 14) % 2 === 0) {
        ctx.fillStyle = UI.muted
        ctx.fillText(
          game.currentLevel < game.totalLevels ? `准备进入第 ${game.currentLevel + 1} 关...` : '任务圆满完成',
          GAME_WIDTH / 2, py + ph - 9)
      }
      ctx.restore()
      return
    }

    if (game.state === 'gameover' || game.state === 'victory') {
      const victory = game.state === 'victory'
      ctx.save()
      // 全屏暗色蒙版
      ctx.fillStyle = UI.scrim
      ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT)
      ctx.restore()

      // 居中深色面板 (胜利用青色强调线, 失败用红色强调线)
      // 高度统一为 214: 失败态 3 按钮 (重试本关/返回菜单/重新开始),
      // 通关态 2 按钮 (返回菜单/重新开始) —— 高度一致, 通关态隐藏"重试本关"
      const pw = 268
      const ph = 214
      const px = GAME_WIDTH / 2 - pw / 2
      const py = GAME_HEIGHT / 2 - ph / 2 - 4
      cutPanel(ctx, px, py, pw, ph, {
        accent: victory ? UI.cyan : UI.accentRed
      })

      ctx.save()
      ctx.textAlign = 'center'
      ctx.textBaseline = 'alphabetic'
      // 主标题 (英文大写) + 中文副标题
      ctx.font = UI.fontTitleSmall
      ctx.fillStyle = victory ? UI.cyan : UI.accentRed
      ctx.fillText(victory ? 'MISSION COMPLETE' : 'MISSION FAILED', GAME_WIDTH / 2, py + 32)
      ctx.font = UI.fontSub
      ctx.fillStyle = UI.primary
      ctx.fillText(victory ? '任务完成' : '任务失败', GAME_WIDTH / 2, py + 52)
      // 分数 + 最高分 (沿用既有标签行与色板, 不新增面板行)
      ctx.font = UI.fontLabel
      ctx.fillStyle = UI.muted
      ctx.textAlign = 'left'
      ctx.fillText('FINAL SCORE', px + 20, py + 72)
      ctx.textAlign = 'right'
      const finalLives = Math.max(0, game.player ? game.player.lives : 0)
      ctx.fillText(`BEST ${String(game.highScore || 0).padStart(6, '0')}  LIVES ${finalLives}`, px + pw - 20, py + 72)
      ctx.textAlign = 'center'
      ctx.font = UI.fontScore
      ctx.fillStyle = UI.primary
      ctx.fillText(String(game.score).padStart(6, '0'), GAME_WIDTH / 2, py + 92)
      ctx.restore()

      // 按钮 (纵向排列, 复用既有 button 组件与配色)
      // 失败态: 续关 (R, 从检查点重开) / 返回菜单 (M) / 重新开始 (Enter)
      // 通关态: 返回菜单 (M) / 重新开始 (Enter)
      if (!victory) {
        const canContinue = game.continuesLeft > 0
        button(ctx, RECT.retryStage,
          canContinue
            ? `续关 / CONTINUE (${game.continuesLeft}/${CONTINUES_MAX})`
            : '重试本关 / RETRY STAGE', {
            variant: canContinue ? 'solid' : 'ghost',
            pressed: this.pressed === 'continue-stage'
          })
      }
      button(ctx, RECT.menu, '返回菜单 / MENU', {
        variant: 'ghost',
        pressed: this.pressed === 'menu'
      })
      button(ctx, RECT.restart, victory ? '再玩一次 / PLAY AGAIN' : '重新开始 / RESTART', {
        variant: victory ? 'white' : 'ghost',
        pressed: this.pressed === 'restart'
      })

      // 触屏 + 键盘提示同时显示 (画在面板内, 不压到游戏画面上)
      ctx.save()
      ctx.textAlign = 'center'
      ctx.font = UI.fontHint
      ctx.fillStyle = UI.muted
      ctx.fillText(
        victory ? 'Enter 再玩一次 · M 返回菜单'
          : `R ${game.continuesLeft > 0 ? '续关(检查点)' : '重试本关'} · M 返回菜单 · Enter 重新开始`,
        GAME_WIDTH / 2, py + ph - 12
      )
      ctx.restore()
    }
  }

  // === 底部功能按键说明条（网页端 / 键盘操作, 右侧"不再显示"可关闭） ===
  renderKeyGuide(ctx, game) {
    if (!this.shouldShowKeyGuide()) return
    const g = KEY_GUIDE
    const pressed = this.pressed === 'keyguide-close'
    ctx.save()
    // 底板: 深色半透明条 + 细线 (与 HUD 同一套视觉)
    ctx.fillStyle = 'rgba(20,8,8,0.72)'
    ctx.fillRect(g.x, g.y, g.w, g.h)
    ctx.strokeStyle = 'rgba(252,252,252,0.20)'
    ctx.lineWidth = 1
    ctx.strokeRect(g.x + 0.5, g.y + 0.5, g.w - 1, g.h - 1)
    // 顶部细分隔线 (强调红, 细)
    ctx.strokeStyle = 'rgba(244,48,24,0.55)'
    ctx.beginPath()
    ctx.moveTo(g.x + 1, g.y + 0.5)
    ctx.lineTo(g.x + g.w - 1, g.y + 0.5)
    ctx.stroke()

    // 按键说明: [键] 动作
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.font = UI.fontHint
    let x = g.x + 8
    const cy = g.y + g.h / 2 + 1
    for (const hint of KEY_HINTS) {
      // 键帽: 深色小块 + 细描边
      const kw = ctx.measureText(hint.key).width + 8
      ctx.fillStyle = 'rgba(252,252,252,0.10)'
      ctx.fillRect(x, cy - 7, kw, 13)
      ctx.strokeStyle = 'rgba(252,252,252,0.35)'
      ctx.lineWidth = 1
      ctx.strokeRect(x + 0.5, cy - 6.5, kw - 1, 12)
      ctx.fillStyle = UI.primary
      ctx.fillText(hint.key, x + 4, cy + 0.5)
      x += kw + 3
      // 动作名
      ctx.fillStyle = UI.muted
      ctx.fillText(hint.label, x, cy + 0.5)
      x += ctx.measureText(hint.label).width + 10
    }

    // 右侧关闭按钮: [×] 不再显示
    const c = g.close
    const dy = pressed ? 1 : 0
    ctx.fillStyle = pressed ? 'rgba(244,48,24,0.30)' : 'rgba(244,48,24,0.14)'
    ctx.fillRect(c.x, c.y + dy, c.w, c.h)
    ctx.strokeStyle = 'rgba(244,48,24,0.75)'
    ctx.lineWidth = 1
    ctx.strokeRect(c.x + 0.5, c.y + 0.5 + dy, c.w - 1, c.h - 1)
    // × 图标 (简笔线条)
    const ix = c.x + 11
    const iy = c.y + c.h / 2 + dy
    ctx.strokeStyle = UI.primary
    ctx.lineWidth = 1.4
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(ix - 3, iy - 3); ctx.lineTo(ix + 3, iy + 3)
    ctx.moveTo(ix + 3, iy - 3); ctx.lineTo(ix - 3, iy + 3)
    ctx.stroke()
    // 文案
    ctx.fillStyle = UI.primary
    ctx.font = UI.fontHint
    ctx.textAlign = 'left'
    ctx.fillText('不再显示', c.x + 18, iy + 0.5)
    ctx.restore()
  }

  // === 虚拟按键（仅触摸/窄屏模式显示） ===
  renderTouchControls(ctx, game) {
    if (!this.touchMode || (game.state !== 'playing' && game.state !== 'paused')) return
    const pressed = action => {
      for (const actionId of this.pointers.values()) {
        if (actionId === action) return true
      }
      return false
    }
    ctx.save()
    // D-pad 中心装饰
    hudPanel(ctx, 34, 226, 24, 24)
    const arrows = {
      up: { x: 46, y: 214, dx: 0, dy: -1 },
      down: { x: 46, y: 262, dx: 0, dy: 1 },
      left: { x: 22, y: 238, dx: -1, dy: 0 },
      right: { x: 70, y: 238, dx: 1, dy: 0 }
    }
    for (const action of ['up', 'down', 'left', 'right']) {
      const r = RECT[action]
      const on = pressed(action)
      ctx.globalAlpha = on ? 0.9 : 0.65
      ctx.fillStyle = on ? 'rgba(244,48,24,0.6)' : UI.hudFace
      ctx.fillRect(r.x, r.y, r.w, r.h)
      ctx.globalAlpha = 1
      ctx.strokeStyle = on ? UI.primary : 'rgba(252,252,252,0.45)'
      ctx.lineWidth = 1
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
      const a = arrows[action]
      ctx.beginPath()
      ctx.moveTo(a.x - a.dx * 4 - a.dy * 4, a.y - a.dy * 4 + a.dx * 4)
      ctx.lineTo(a.x + a.dx * 5, a.y + a.dy * 5)
      ctx.lineTo(a.x - a.dx * 4 + a.dy * 4, a.y - a.dy * 4 - a.dx * 4)
      ctx.stroke()
    }
    // 动作圆按钮
    const circles = [
      { action: 'shoot', r: RECT.shoot, color: UI.accentRed, label: '射' },
      { action: 'jump', r: RECT.jump, color: UI.cyan, label: '跳' },
      { action: 'grenade', r: RECT.grenade, color: '#a8b048', label: '雷' }
    ]
    for (const c of circles) {
      const on = pressed(c.action)
      const cx = c.r.x + c.r.w / 2
      const cy = c.r.y + c.r.h / 2
      const rad = c.r.w / 2 - 1
      ctx.globalAlpha = on ? 0.95 : 0.7
      ctx.fillStyle = on ? c.color : UI.hudFace
      ctx.beginPath()
      ctx.arc(cx, cy, rad, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
      ctx.strokeStyle = c.color
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.fillStyle = on ? UI.primary : c.color
      ctx.font = 'bold 10px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(c.label, cx, cy + 0.5)
    }
    ctx.restore()
  }
}
