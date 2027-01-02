import { TILE, CRATE_MAX_HP } from '../constants.js'
import { LEVEL1 } from '../levels/level1.js'
import { LEVEL2 } from '../levels/level2.js'
import { LEVEL3 } from '../levels/level3.js'
import { LEVEL4 } from '../levels/level4.js'
import { LEVEL5 } from '../levels/level5.js'
import { LEVEL6 } from '../levels/level6.js'
import { LEVEL7 } from '../levels/level7.js'
import { LEVEL8 } from '../levels/level8.js'
import { LEVEL9 } from '../levels/level9.js'
import { LEVEL10 } from '../levels/level10.js'
import { drawTile, drawWaterOverlay } from '../engine/Sprites.js'
import { drawThemeBackground, drawThemeWeather } from './Biomes.js'

// 关卡 - 管理瓦片地图, 碰撞查询和绘制
export class Level {
  constructor(data) {
    this.data = data
    // **深拷贝瓦片数组**: 关卡数据 (LEVEL1/LEVEL2/...) 是模块级单例, 多个 Level
    // 实例若共享同一 tiles 数组, 运行时的破坏 (打爆弹药箱 / 引爆地雷) 会污染
    // 常量数据 —— 重开关卡后地雷与弹药箱会永久消失 (实测弹药箱重试后仍为 0)。
    // 每个 Level 实例持有自己的副本, 重建关卡即自动还原。
    this.tiles = data.tiles.map(row => row.slice())
    this.cols = data.cols
    this.rows = data.rows
    this.width = data.width
    this.height = data.height
    this.theme = data.theme || 'jungle'
    // 弹药箱耐久: key = "列,行" -> 剩余 HP (归零则该箱被打爆移除)
    this.crateHp = new Map()
  }

  static createLevel1() {
    return new Level(LEVEL1)
  }

  static createLevel2() {
    return new Level(LEVEL2)
  }

  static createLevel3() {
    return new Level(LEVEL3)
  }

  static createLevel4() { return new Level(LEVEL4) }
  static createLevel5() { return new Level(LEVEL5) }
  static createLevel6() { return new Level(LEVEL6) }
  static createLevel7() { return new Level(LEVEL7) }
  static createLevel8() { return new Level(LEVEL8) }
  static createLevel9() { return new Level(LEVEL9) }
  static createLevel10() { return new Level(LEVEL10) }

  static createLevel(n) {
    const fn = Level['createLevel' + n]
    return fn ? fn() : Level.createLevel1()
  }

  // 获取瓦片类型 (世界坐标)
  getTileAt(wx, wy) {
    const c = Math.floor(wx / TILE)
    const r = Math.floor(wy / TILE)
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return 0
    return this.tiles[r][c]
  }

  // 判断瓦片是否实体 (可碰撞)
  // 丛林: 1草 2泥 3岩 4草平台 6木板
  // 沙漠: 7沙土 8沙丘 9地雷 10弹药箱(占2格高) 11金属平台 (12流沙为致命, 非实体)
  // 水下: 13珊瑚礁 14锈蚀金属 15海藻平台 16石柱 (17深海沟为致命, 非实体)
  isSolid(tileType) {
    // 9 地雷为危险物(非实体), 踩到即爆炸扣血而非挡路
    return tileType === 1 || tileType === 2 || tileType === 3 || tileType === 4 || tileType === 6
      || tileType === 7 || tileType === 8 || tileType === 10 || tileType === 11
      || tileType === 13 || tileType === 14 || tileType === 15 || tileType === 16
  }

  // 可站立薄平台 (浮空平台): ↓+跳 可向下穿过, 实心地面不可穿
  isDropThrough(tileType) {
    return tileType === 4 || tileType === 6 || tileType === 11 || tileType === 15
  }

  // === 弹药箱 (瓦片 10, 占 2x2 格) ===
  //
  // 弹药箱可被子弹打爆: 每箱 3 点耐久, 打满后整箱消失 (瓦片清空, 不再挡路)。
  // 耐久按"左上角格"记录, 2x2 的 4 格共享同一份 HP。

  // 取弹药箱左上角格 (给定任一格, 返回其所属箱的左上角坐标)
  getCrateOrigin(c, r) {
    for (let dr = 0; dr < 2; dr++) {
      for (let dc = 0; dc < 2; dc++) {
        const cc = c - dc
        const rr = r - dr
        if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue
        if (this.tiles[rr][cc] !== 10) continue
        // 确认 (cc,rr) 是左上角: 上方与左方都不是弹药箱
        const above = rr > 0 ? this.tiles[rr - 1][cc] === 10 : false
        const left = cc > 0 ? this.tiles[rr][cc - 1] === 10 : false
        if (!above && !left) return { c: cc, r: rr }
      }
    }
    return null
  }

  // 弹药箱剩余耐久 (未受损时返回满值)
  getCrateHp(c, r) {
    const o = this.getCrateOrigin(c, r)
    if (!o) return 0
    const key = o.c + ',' + o.r
    const v = this.crateHp.get(key)
    return v === undefined ? CRATE_MAX_HP : v
  }

  // 弹药箱受损: 返回 { destroyed, origin } (destroyed=true 表示这一发打爆了它)
  damageCrate(c, r, dmg = 1) {
    const o = this.getCrateOrigin(c, r)
    if (!o) return { destroyed: false, origin: null }
    const key = o.c + ',' + o.r
    const cur = this.crateHp.has(key) ? this.crateHp.get(key) : CRATE_MAX_HP
    const next = Math.max(0, cur - dmg)
    this.crateHp.set(key, next)
    if (next > 0) return { destroyed: false, origin: o }
    // 归零: 移除该箱占用的全部 4 格
    for (let dr = 0; dr < 2; dr++) {
      for (let dc = 0; dc < 2; dc++) {
        const cc = o.c + dc
        const rr = o.r + dr
        if (cc >= 0 && rr >= 0 && cc < this.cols && rr < this.rows && this.tiles[rr][cc] === 10) {
          this.tiles[rr][cc] = 0
        }
      }
    }
    this.crateHp.delete(key)
    return { destroyed: true, origin: o }
  }

  // 查询与矩形相交的所有实体瓦片
  // ignoreDropThrough=true 时忽略薄平台, 供玩家 ↓+跳 下穿使用
  getSolidTiles(x, y, w, h, ignoreDropThrough = false) {
    const result = []
    const c0 = Math.floor(x / TILE)
    const c1 = Math.floor((x + w - 0.01) / TILE)
    const r0 = Math.floor(y / TILE)
    const r1 = Math.floor((y + h - 0.01) / TILE)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) continue
        const t = this.tiles[r][c]
        if (this.isSolid(t) && !(ignoreDropThrough && this.isDropThrough(t))) {
          result.push({ x: c * TILE, y: r * TILE, w: TILE, h: TILE, type: t })
        }
      }
    }
    return result
  }

  // 查询某列的**地面顶面高度** (脚底应该落到的 y)。
  // 用于固定类敌人 (炮台/章鱼炮台) 按脚下实际地形贴地:
  //   关卡配置里的 y 是按"标准地面"写的, 但同一列可能是沙丘/高地/流沙坑,
  //   硬编码 y 会让炮台陷进土里或浮在半空。
  // 找不到实体地面时返回 null (交给调用方保留原 y)。
  //
  // groundOnly=true 时**忽略浮空平台** (可下穿的薄平台 / 金属平台):
  //   浮空平台不是"地面", 炮台不该站在半空的平台顶面 —— 否则会算出
  //   一个悬空的落脚点 (第八关 col175 炮台曾因此被算到 160, 悬空 48px)。
  getGroundTop(x, w = 0, groundOnly = false) {
    const c0 = Math.floor(x / TILE)
    const c1 = Math.floor((x + Math.max(w, 0.01) - 0.01) / TILE)
    let top = null
    for (let c = c0; c <= c1; c++) {
      if (c < 0 || c >= this.cols) continue
      for (let r = 0; r < this.rows; r++) {
        const t = this.tiles[r][c]
        if (!this.isSolid(t)) continue
        if (groundOnly && this.isDropThrough(t)) continue
        const ty = r * TILE
        if (top === null || ty < top) top = ty
        break
      }
    }
    return top
  }

  // 玩家脚下是否有可下穿的薄平台 (仅检查脚底下一行)
  hasDropThroughUnder(x, y, w, h) {
    const r = Math.floor((y + h + 1) / TILE)
    const c0 = Math.floor(x / TILE)
    const c1 = Math.floor((x + w - 0.01) / TILE)
    for (let c = c0; c <= c1; c++) {
      if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) continue
      if (this.isDropThrough(this.tiles[r][c])) return true
    }
    return false
  }

  // 查询与矩形相交的地雷危险区 (与绘制的地雷雷体对齐)
  getHazardTiles(x, y, w, h) {
    const result = []
    const c0 = Math.floor(x / TILE)
    const c1 = Math.floor((x + w - 0.01) / TILE)
    const r0 = Math.floor(y / TILE)
    const r1 = Math.floor((y + h - 0.01) / TILE)
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) continue
        if (this.tiles[r][c] === 9) {
          // 地雷雷体: 半圆坐在格底 (地面线), 判定区取雷体主体 (不含引信与尖刺)
          // —— 与绘制一致: 弧心在格底, 半径 6
          result.push({ x: c * TILE + 2, y: r * TILE + 10, w: 12, h: 6, type: 9, c, r })
        }
      }
    }
    return result
  }

  // 引爆地雷: 清除该格瓦片, 地雷从地图上消失 (可再次被判定为"无危险")
  // 返回被清除的格坐标; 若该格已不是地雷则返回 null
  clearMine(c, r) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return null
    if (this.tiles[r][c] !== 9) return null
    this.tiles[r][c] = 0
    return { c, r }
  }

  // 绘制可见瓦片
  draw(ctx, camera, frame = 0) {
    // 背景: 由主题注册表选择多层视差场景
    drawThemeBackground(ctx, this.theme, camera.x, this.width, frame)

    const c0 = Math.floor(camera.x / TILE)
    const c1 = Math.ceil((camera.x + 512) / TILE)
    for (let r = 0; r < this.rows; r++) {
      for (let c = c0; c <= c1; c++) {
        if (c < 0 || c >= this.cols) continue
        const t = this.tiles[r][c]
        if (t !== 0) {
          // 堆叠结构 (弹药箱 2x2) 只有左上角格绘制完整形体
          const isTopLeft = (r === 0 || this.tiles[r - 1][c] !== t) &&
            (c === 0 || this.tiles[r][c - 1] !== t)
          const above = r > 0 ? this.tiles[r - 1][c] : 0
          drawTile(ctx, c * TILE - camera.x, r * TILE - camera.y, t, isTopLeft, frame,
            t === 10 ? this.getCrateHp(c, r) : CRATE_MAX_HP,
            { theme: this.theme, tx: c, ty: r, above })
        }
      }
    }

    // 主题天气/氛围粒子 (雪/萤火虫/落叶/花粉/沙尘/薄雾)
    drawThemeWeather(ctx, this.theme, camera.x, frame)

    // 水域蒙版 (水下关卡深水区半透明蓝色覆盖)
    if (this.data.waterZones) {
      for (const zone of this.data.waterZones) {
        drawWaterOverlay(ctx, zone, camera)
      }
    }

    // 绘制终点旗（简笔旗帜 + GOAL 文字，位置仍与 goalX 对齐）
    const gx = this.data.goalX - camera.x
    if (gx > -20 && gx < 520) {
      const topY = 6 * TILE
      ctx.save()
      ctx.strokeStyle = '#fc2828'
      ctx.lineWidth = 1.5
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(gx + 1, topY)
      ctx.lineTo(gx + 1, topY + 8 * TILE)
      ctx.stroke()
      // 旗面（少量纯色 + 简笔轮廓）
      ctx.fillStyle = '#fc2828'
      ctx.beginPath()
      ctx.moveTo(gx + 2, topY)
      ctx.lineTo(gx + 18, topY + 6)
      ctx.lineTo(gx + 2, topY + 12)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = '#fcfc28'
      ctx.stroke()
      ctx.fillStyle = '#fcfc28'
      ctx.beginPath()
      ctx.arc(gx + 1, topY, 2, 0, Math.PI * 2)
      ctx.fill()
      // 文字 GOAL
      ctx.fillStyle = '#fcfc28'
      ctx.font = 'bold 8px monospace'
      ctx.fillText('GOAL', gx - 2, 5 * TILE)
      ctx.restore()
    }
  }
}
