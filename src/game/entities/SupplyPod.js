import { drawSupplyPod } from '../engine/Sprites.js'

// 飞行补给舱 (魂斗罗式空中武器舱)
// - 在关卡配置的武器点上方空域缓慢巡航 (左右往返 + 上下浮动), 而不是固定悬停
// - 玩家子弹 / 激光 / 火焰 / 散弹击中即击落, 原地爆开并掉落对应字母的武器道具 (PowerUp)
// - 留存时间加长: 60 秒后才自行飞离; 掉落的武器道具另保留 30 秒
const POD_LIFE = 3600 // 60s (60fps)
const PATROL_RANGE = 56 // 以配置点为中心的巡航半径 (px)
const FLY_SPEED = 0.55 // 巡航速度 (px/帧)

export class SupplyPod {
  constructor(x, y, letter) {
    this.w = 22
    this.h = 12
    this.letter = letter
    this.anchorX = x
    // 关卡配置的 y 是"道具箱顶部": 贴地配置 (y>=190) 时舱体抬到玩家水平射击线 (≈180px),
    // 高台配置保持原高度, 需要跳起或斜上射击才能打下来
    this.baseY = y >= 186 ? y - 24 : y
    this.x = x
    this.baseY0 = this.baseY
    this.y = this.baseY
    this.dir = 1
    this.frame = 0
    this.life = POD_LIFE
    this.alive = true
  }

  update(level) {
    this.frame++
    this.life--
    if (this.life <= 0) { this.alive = false; return }
    // 水平巡航 (在锚点附近往返飞行, 像魂斗罗补给舱一样从空中掠过)
    this.x += this.dir * FLY_SPEED
    const minX = Math.max(8, this.anchorX - PATROL_RANGE)
    let maxX = this.anchorX + PATROL_RANGE
    if (level) maxX = Math.min(maxX, level.width - this.w - 8)
    if (this.x < minX) { this.x = minX; this.dir = 1 }
    else if (this.x > maxX) { this.x = maxX; this.dir = -1 }
    // 上下悬浮
    this.y = this.baseY0 + Math.sin(this.frame * 0.05) * 5
  }

  draw(ctx, camera) {
    drawSupplyPod(ctx, this.x - camera.x, this.y - camera.y, this.frame, this.letter, this.dir)
  }
}
