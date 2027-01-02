import { drawExplosion } from '../engine/Sprites.js'

// 爆炸特效
// radius: 视觉爆炸半径 (px); 不传时按 big 取默认值, 手雷传入 GRENADE_RADIUS 与判定范围一致
export class Explosion {
  constructor(x, y, big = false, radius = 0) {
    this.x = x
    this.y = y
    this.big = big
    this.frame = 0
    this.radius = radius > 0 ? radius : (big ? 22 : 14)
    this.maxFrame = radius >= 60 ? 52 : radius > 0 ? 42 : (big ? 36 : 22)
    this.dead = false
  }

  update() {
    this.frame++
    if (this.frame >= this.maxFrame) this.dead = true
  }

  draw(ctx, camera) {
    drawExplosion(ctx, this.x - camera.x, this.y - camera.y, this.frame, this.maxFrame, this.radius)
  }
}
