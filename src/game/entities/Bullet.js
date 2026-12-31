import { TILE, GRENADE_ROLL_FRICTION } from '../constants.js'
import { drawBullet } from '../engine/Sprites.js'

// 子弹 - 玩家或敌人发射
export class Bullet {
  constructor(x, y, vx, vy, color, type, fromPlayer, extra = {}) {
    this.x = x
    this.y = y
    this.vx = vx
    this.vy = vy
    this.color = color
    // normal | laser | fireball | flash | mechball | grenade
    this.type = type
    this.fromPlayer = fromPlayer
    this.dead = false
    this.life = 0
    // 火球有重力
    this.gravity = type === 'fireball' ? 0.18 : 0
    this.w = type === 'laser' ? 12 : type === 'fireball' ? 6 : type === 'flash' ? 8
      : type === 'mechball' ? 7 : type === 'grenade' ? 7 : 5
    this.h = type === 'laser' ? 3 : type === 'fireball' ? 6 : type === 'flash' ? 8
      : type === 'mechball' ? 7 : type === 'grenade' ? 7 : 3
    this.damage = 1
    this.weaponKey = extra.weaponKey || null // 用于按武器统计同屏弹数上限
    this.wallClipped = !!extra.wallClipped // 枪口埋墙后回退出生: 撞墙时补石屑火花
    this.hitCrateTile = null // 撞到的弹药箱格 { c, r }, 由 Game 层结算 1 点耐久
    // 激光/喷火: 同一发对同一敌人只结算一次 (跨帧有效, 存活期内不重复扣血)
    this.hitOnce = new Set()
    // 激光光束: 任意方向的单位向量 + 长度 (由Player计算, Game按方向截断并绘制)
    if (type === 'laser') {
      this.dirX = extra.dirX
      this.dirY = extra.dirY
      this.length = extra.length
    }
    // 喷火: 扇形火焰 (angle=中心朝向, halfAngle=半张角; Game判定与Sprites绘制共用)
    if (type === 'fireball') {
      this.radius = extra.radius
      this.angle = extra.angle
      this.halfAngle = extra.halfAngle
    }
    // 闪光弹: 短寿命, 到达后引爆清屏 (不撞墙消失, 由Game处理引爆)
    this.maxLife = type === 'flash' ? 45 : 0
    // 激光/喷火: 短寿命 (发出去闪几帧就消失)
    if (type === 'laser') this.maxLife = 8
    if (type === 'fireball') this.maxLife = 6
    // 机甲炮弹: **会飞行的实体弹** (带重力, 撞地形消失)
    // —— 原实现复用了 'fireball' (瞬时扇形判定, 不移动), 导致机甲的炮口原地
    //    闪一下就没有下文, 表现为"机器人不打子弹"。
    if (type === 'mechball') this.gravity = 0.16
    // 手雷: 带重力的抛物线, 落地后弹跳, 引信到期由 Game 引爆
    if (type === 'grenade') {
      this.gravity = extra.gravity !== undefined ? extra.gravity : 0.26
      this.fuse = extra.fuse !== undefined ? extra.fuse : 72
      this.spin = extra.spin !== undefined ? extra.spin : 0.25
      this.bounces = 0
      this.rest = false
    }
  }

  update(level) {
    this.life++
    // 激光/喷火: 瞬时判定, 不移动, 短寿命到期消失
    if (this.type === 'laser' || this.type === 'fireball') {
      if (this.life >= this.maxLife) this.dead = true
      return
    }
    // 闪光弹: 短寿命, 到期由Game引爆 (不撞地形消失)
    if (this.type === 'flash') {
      if (this.life >= this.maxLife) this.dead = true
      return
    }
    this.vy += this.gravity
    this.x += this.vx
    this.y += this.vy

    // 出界
    if (this.x < -20 || this.x > level.width + 20 || this.y > level.height + 20 || this.y < -20) {
      this.dead = true
      return
    }
    // 撞地形
    const tiles = level.getSolidTiles(this.x, this.y, this.w, this.h)
    if (tiles.length > 0) {
      // 手雷: **弹跳**而不是消失 —— 落地反弹几次后停在地面, 引信到期引爆。
      // (与普通子弹"撞墙即消失"不同, 手雷必须能滚到地雷上/敌人旁再炸)
      //
      // 碰撞按**轴分别结算**: 同一帧可能同时碰到地面与侧墙, 若逐瓦片处理,
      // 落到地面后 vy 归零, 下一个瓦片会走进"侧墙"分支把 vx 反向 -> 手雷
      // 刚落地就被弹回去。这里先解算垂直方向, 再解算水平方向, 互不干扰。
      if (this.type === 'grenade') {
        // 垂直: 按**实际穿透方向**结算, 不能只看 vy 符号。
        //   反例 (第二关 col16-19 行10 浮空金属平台): 手雷从平台**下方**飞过,
        //   此时 vy 已因重力转为微正, 若只判 vy>0 就会把"在头顶的瓦片"
        //   当成脚下地面, 手雷被瞬移到平台顶面 (y 173 -> 153), 凭空高出一截。
        //   正确做法: 比较瓦片顶面与手雷中心的高低, 决定往哪边推。
        for (const t of tiles) {
          const overlapY = Math.min(this.y + this.h, t.y + t.h) - Math.max(this.y, t.y)
          if (overlapY <= 0) continue
          const tileAbove = (t.y + t.h / 2) < (this.y + this.h / 2)
          if (tileAbove) {
            // 瓦片在手雷上方 -> 顶到天花板, 向下弹
            this.y = t.y + t.h
            if (this.vy < 0) this.vy = -this.vy * 0.4
          } else {
            // 瓦片在手雷下方 -> 落到顶面
            this.y = t.y - this.h
            if (this.vy > 1.2 && this.bounces < 2) {
              this.vy = -this.vy * 0.42
              this.bounces++
            } else {
              this.vy = 0
              this.rest = true
            }
          }
        }
        // 水平: 撞到侧面则反弹 (贴地滚动时不再反向, 只减速)
        if (this.vx !== 0) {
          for (const t of tiles) {
            const overlapX = Math.min(this.x + this.w, t.x + t.w) - Math.max(this.x, t.x)
            if (overlapX <= 0) continue
            const overlapY = Math.min(this.y + this.h, t.y + t.h) - Math.max(this.y, t.y)
            if (overlapY <= 0) continue
            // 已经在地面上 (vy<=0) 时, 侧面碰撞按"擦过"处理: 只减速, 不反向
            if (this.vy <= 0) {
              this.vx *= 0.7
            } else {
              this.x = this.vx > 0 ? t.x - this.w : t.x + t.w
              this.vx = -this.vx * 0.45
            }
          }
        }
        // 贴地滚动摩擦: 手雷落地后靠摩擦减速停下 (而不是一路滑到底),
        // 这样"投到哪就炸在哪"更可预期, 玩家才敢往地雷/敌人脚下投。
        if (this.rest && Math.abs(this.vx) > 0.05) {
          this.vx *= GRENADE_ROLL_FRICTION
          if (Math.abs(this.vx) < 0.05) this.vx = 0
        }
        return
      }
      // 弹药箱 (瓦片 10) 可被打爆: 子弹记录命中格后消失 (一发扣 1 点耐久),
      // 由 Game 层结算耐久与炸裂; 其余地形直接消失。
      const crate = tiles.find(t => t.type === 10)
      if (crate) this.hitCrateTile = { c: Math.floor(crate.x / TILE), r: Math.floor(crate.y / TILE) }
      this.dead = true
    }
  }

  draw(ctx, camera) {
    // 激光/喷火: 把光束/扇形参数挂到ctx上供drawBullet使用
    if (this.type === 'laser') ctx.__beamRef = this
    if (this.type === 'fireball') ctx.__flameRef = this
    // 手雷: 传入自转帧与剩余引信, 供绘制闪动火花
    if (this.type === 'grenade') ctx.__grenadeRef = this
    drawBullet(ctx, this.x - camera.x, this.y - camera.y, this.w, this.h, this.color, this.type)
    if (this.type === 'laser') ctx.__beamRef = null
    if (this.type === 'fireball') ctx.__flameRef = null
    if (this.type === 'grenade') ctx.__grenadeRef = null
  }
}
