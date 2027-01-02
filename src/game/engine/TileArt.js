// 主题结构瓦片 (类型 1-6) 精细绘制
//
// 同一个结构瓦片在不同主题下呈现对应地貌材质:
//   1 地表(顶层) / 2 填充层 / 3 高地岩体 / 4 浮空平台 / 5 致命水/深渊
// 纹理全部由瓦片坐标 (tx, ty) 确定性生成, 滚动时不闪烁, 且每格略有差异。
// 调色板来自 Biomes.js 的 THEMES[theme].tiles, 未登记主题回退 jungle。

import { getTheme } from './Biomes.js'

// 确定性哈希: 返回 [0,1)
function R(c, r, s) {
  const v = Math.sin(c * 12.9898 + r * 78.233 + s * 37.719) * 43758.5453
  return v - Math.floor(v)
}

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
}

function line(ctx, x1, y1, x2, y2, color, lw = 1) {
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

// === 地表瓦片 (类型 1) ===
function drawGround(ctx, sx, sy, p, c, r) {
  rect(ctx, sx, sy, 16, 16, p.body)
  rect(ctx, sx, sy + 12, 16, 4, p.bodyLo)
  // 土壤颗粒/小石子
  for (let i = 0; i < 4; i++) {
    const x = sx + 1 + R(c, r, i * 3 + 1) * 12
    const y = sy + 6 + R(c, r, i * 3 + 2) * 8
    const s = 1 + R(c, r, i * 3 + 3) * 1.6
    rect(ctx, x, y, s, s, i % 2 ? p.bodyHi : p.speck)
  }

  switch (p.pattern) {
    case 'turf': {
      // 草皮顶层 + 亮暗边
      rect(ctx, sx, sy, 16, 5, p.top)
      rect(ctx, sx, sy, 16, 1.4, p.topHi)
      rect(ctx, sx, sy + 4, 16, 1.3, p.topLo)
      // 草皮垂根
      for (let i = 0; i < 4; i++) {
        const gx = sx + 0.8 + i * 4 + R(c, r, i + 10) * 1.8
        rect(ctx, gx, sy + 4.6, 1.2, 1.4 + R(c, r, i + 20) * 1.6, i % 2 ? p.top : p.topLo)
      }
      // 顶部草尖
      for (let i = 0; i < 3; i++) {
        const gx = sx + 1.5 + R(c, r, i + 30) * 12.5
        const h = 1.4 + R(c, r, i + 40) * 2
        rect(ctx, gx, sy - h + 1, 1.3, h, p.topLo)
      }
      // 草皮亮斑
      for (let i = 0; i < 3; i++) {
        const gx = sx + 2 + R(c, r, i + 60) * 11
        rect(ctx, gx, sy + 1.8 + R(c, r, i + 61) * 1.6, 2, 1, p.topHi)
      }
      // 野花点缀
      if (R(c, r, 55) > 0.78) {
        const fx = sx + 3 + R(c, r, 56) * 10
        const fy = sy + 0.4 + R(c, r, 57) * 1.5
        rect(ctx, fx, fy, 1.8, 1.8, p.accent)
        rect(ctx, fx + 0.5, fy + 0.5, 0.8, 0.8, p.topHi)
      }
      break
    }
    case 'moss': {
      // 深绿苔藓层 + 苔球 + 垂苔
      rect(ctx, sx, sy, 16, 5.5, p.top)
      rect(ctx, sx, sy, 16, 1.3, p.topHi)
      rect(ctx, sx, sy + 4.6, 16, 1.2, p.topLo)
      for (let i = 0; i < 4; i++) {
        const mx = sx + 1 + R(c, r, i + 70) * 13
        const mw = 2 + R(c, r, i + 71) * 2.2
        rect(ctx, mx, sy - 0.4 + R(c, r, i + 72) * 1.2, mw, 1.4, p.topHi)
        rect(ctx, mx + 1, sy + 5, mw * 0.8, 1.2 + R(c, r, i + 73) * 1.6, p.topLo)
      }
      // 深色根部纹理
      line(ctx, sx + 3, sy + 8, sx + 5.5, sy + 11.5, p.bodyLo, 1.3)
      line(ctx, sx + 10, sy + 9, sx + 12, sy + 12.5, p.bodyLo, 1)
      // 落叶/小蘑菇
      if (p.accent && R(c, r, 66) > 0.82) {
        const mx = sx + 3 + R(c, r, 67) * 10
        rect(ctx, mx, sy + 6.5, 1.2, 2, '#d8c8a8')
        rect(ctx, mx - 1, sy + 5.4, 3.2, 1.6, p.accent)
      }
      break
    }
    case 'limestone': {
      // 石灰岩体: 块状砌缝 + 裂隙 + 顶面苔藓
      rect(ctx, sx, sy + 5, 16, 0.8, p.bodyLo)
      rect(ctx, sx + 5 + R(c, r, 80) * 5, sy + 5.8, 0.8, 5.4, p.bodyLo)
      rect(ctx, sx + 10 + R(c, r, 81) * 4, sy + 11.2, 0.8, 4.8, p.bodyLo)
      rect(ctx, sx, sy + 11.4, 16, 0.8, p.bodyLo)
      // 高光切面
      rect(ctx, sx + 1, sy + 6.2, 3.2, 1.2, p.bodyHi)
      rect(ctx, sx + 7, sy + 12.2, 4, 1.1, p.bodyHi)
      rect(ctx, sx + 1, sy + 12.6, 1.6, 1.6, p.bodyLo)
      // 裂隙
      line(ctx, sx + 12, sy + 6.4, sx + 14.5, sy + 9.5, p.speck, 0.9)
      // 苔藓顶盖
      rect(ctx, sx, sy, 16, 4, p.top)
      rect(ctx, sx, sy, 16, 1.2, p.topHi)
      for (let i = 0; i < 4; i++) {
        const mx = sx + 0.6 + i * 4 + R(c, r, i + 82) * 1.4
        rect(ctx, mx, sy + 3.8, 2.2, 1 + R(c, r, i + 83) * 1.8, i % 2 ? p.top : p.topLo)
      }
      break
    }
    case 'snowrock': {
      // 雪盖岩层: 积雪顶 + 蓝灰岩体 + 地层线
      rect(ctx, sx, sy + 7, 16, 0.8, p.bodyLo)
      rect(ctx, sx + 2 + R(c, r, 90) * 6, sy + 11.5, 0.9, 4.5, p.bodyLo)
      rect(ctx, sx + 1, sy + 7.8, 5, 1.2, p.bodyHi)
      rect(ctx, sx + 9, sy + 12.4, 5, 1.2, p.bodyHi)
      // 雪盖 (下缘起伏)
      rect(ctx, sx, sy, 16, 5, p.top)
      for (let i = 0; i < 4; i++) {
        const lx = sx + i * 4
        const h = 1 + R(c, r, i + 91) * 2.2
        rect(ctx, lx + 0.4, sy + 4.4, 3.4, h, p.top)
      }
      rect(ctx, sx, sy, 16, 1.3, p.topHi)
      rect(ctx, sx + 1, sy + 5.2, 14, 1.1, p.topLo)
      // 雪面起伏阴影
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 2 + R(c, r, i + 95) * 10, sy + 2.2 + R(c, r, i + 96) * 1.4, 2, 0.9, p.topLo)
      }
      // 岩面雪屑
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 1 + R(c, r, i + 97) * 13, sy + 8 + R(c, r, i + 98) * 6, 1.2, 1.2, p.speck)
      }
      break
    }
    case 'ice': {
      // 海冰层: 雪沿 + 半透明蓝冰切面 + 冰裂 + 闪光
      rect(ctx, sx + 2, sy + 5, 5, 8, p.bodyHi)
      rect(ctx, sx + 9, sy + 7, 4, 6, p.bodyLo)
      rect(ctx, sx + 3, sy + 12, 10, 3, p.bodyLo)
      line(ctx, sx + 6, sy + 6, sx + 9, sy + 10, p.bodyLo, 0.9)
      line(ctx, sx + 9, sy + 10, sx + 8, sy + 14, p.bodyLo, 0.9)
      line(ctx, sx + 11, sy + 5.5, sx + 12, sy + 8, p.speck, 0.8)
      // 雪沿
      rect(ctx, sx, sy, 16, 4.4, p.top)
      rect(ctx, sx, sy, 16, 1.3, p.topHi)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + i * 5 + 0.5, sy + 4, 2.6, 1 + R(c, r, i + 100) * 1.2, p.top)
      }
      rect(ctx, sx + 1, sy + 4.8, 14, 1, p.topLo)
      // 冰晶闪光
      for (let i = 0; i < 2; i++) {
        const gx = sx + 2 + R(c, r, i + 104) * 12
        const gy = sy + 6 + R(c, r, i + 105) * 8
        rect(ctx, gx, gy, 1.2, 1.2, p.speck)
      }
      break
    }
    case 'deck': {
      // 太空基地金属甲板: 顶部亮边 + 拼缝 + 铆钉 + 中央通风格栅 + 指示灯
      rect(ctx, sx, sy, 16, 5, p.top)
      rect(ctx, sx, sy, 16, 1.3, p.topHi)
      rect(ctx, sx, sy + 4, 16, 1.2, p.topLo)
      rect(ctx, sx + 6, sy, 1, 16, p.bodyLo)
      rect(ctx, sx, sy + 10, 16, 1, p.bodyLo)
      // 铆钉
      for (let i = 0; i < 4; i++) {
        rect(ctx, sx + 1.5 + i * 4.2, sy + 6.2, 1.3, 1.3, p.bodyHi)
      }
      // 通风格栅
      for (let i = 0; i < 3; i++) rect(ctx, sx + 2 + i * 4, sy + 12, 2.4, 2.2, p.bodyLo)
      // 边角指示灯
      rect(ctx, sx + 13, sy + 2, 2, 1.4, p.accent)
      if (R(c, r, 130) > 0.72) rect(ctx, sx + 2 + R(c, r, 131) * 8, sy + 1.4, 1.6, 1, p.speck)
      break
    }
    case 'concrete': {
      // 地下基地混凝土地面: 顶面压光 + 裂纹 + 安全警示黄线 + 骨料
      rect(ctx, sx, sy, 16, 4.6, p.top)
      rect(ctx, sx, sy, 16, 1.2, p.topHi)
      rect(ctx, sx, sy + 0.8, 16, 1.1, p.accent)
      rect(ctx, sx, sy + 4.2, 16, 1.2, p.topLo)
      // 裂缝
      line(ctx, sx + 4 + R(c, r, 132) * 4, sy + 5.4, sx + 9 + R(c, r, 133) * 3, sy + 12, p.bodyLo, 1)
      line(ctx, sx + 11, sy + 6.4, sx + 13, sy + 10, p.bodyLo, 0.8)
      // 骨料颗粒
      for (let i = 0; i < 4; i++) {
        rect(ctx, sx + 1 + R(c, r, i + 134) * 13, sy + 6 + R(c, r, i + 135) * 8, 1.3, 1.2, i % 2 ? p.bodyHi : p.speck)
      }
      break
    }
    case 'permafrost':
    default: {
      // 永久冻土: 斑驳积雪 + 冻土冰透镜体 + 砾石
      rect(ctx, sx, sy, 16, 6, p.body)
      // 冻结层冰纹
      for (let i = 0; i < 3; i++) {
        const lx = sx + 1 + R(c, r, i + 110) * 7
        const ly = sy + 7 + R(c, r, i + 111) * 6
        rect(ctx, lx, ly, 3 + R(c, r, i + 112) * 5, 1.1, p.speck)
        rect(ctx, lx + 1, ly + 1.2, 2.4, 0.7, p.bodyHi)
      }
      // 砾石
      for (let i = 0; i < 3; i++) {
        const gx = sx + 1 + R(c, r, i + 115) * 13
        const gy = sy + 6 + R(c, r, i + 116) * 8
        rect(ctx, gx, gy, 1.2, 1.2, p.bodyLo)
      }
      // 斑驳积雪顶
      rect(ctx, sx, sy, 16, 3, p.topLo)
      for (let i = 0; i < 4; i++) {
        const nx = sx + i * 4
        if (R(c, r, i + 120) > 0.22) {
          rect(ctx, nx, sy, 3.6, 2.6, p.top)
          rect(ctx, nx + 0.4, sy, 2.8, 0.9, p.topHi)
        }
      }
      rect(ctx, sx, sy + 2.8, 16, 0.8, p.topLo)
      break
    }
  }
}

// === 填充层 (类型 2) ===
function drawFill(ctx, sx, sy, p, c, r) {
  rect(ctx, sx, sy, 16, 16, p.body)
  rect(ctx, sx, sy + 11, 16, 5, p.bodyLo)
  switch (p.pattern) {
    case 'loam': {
      // 森林腐殖土: 树根 + 石块 + 落叶碎屑
      line(ctx, sx + 2, sy + 2, sx + 7, sy + 7, p.bodyLo, 1.2)
      line(ctx, sx + 7, sy + 7, sx + 6, sy + 13, p.bodyLo, 1.2)
      line(ctx, sx + 11, sy + 4, sx + 13, sy + 9, p.bodyLo, 1)
      for (let i = 0; i < 4; i++) {
        rect(ctx, sx + 1 + R(c, r, i + 130) * 13, sy + 2 + R(c, r, i + 131) * 12, 1.4 + R(c, r, i + 132), 1.2, i % 2 ? p.bodyHi : p.speck)
      }
      break
    }
    case 'limestone': {
      // 石灰岩砌块: 错缝 + 暗缝 + 高光 + 溶蚀小孔
      rect(ctx, sx, sy + 5.4, 16, 0.8, p.bodyLo)
      rect(ctx, sx, sy + 11, 16, 0.8, p.bodyLo)
      rect(ctx, sx + 4 + R(c, r, 140) * 6, sy, 0.8, 5.4, p.bodyLo)
      rect(ctx, sx + 9 + R(c, r, 141) * 5, sy + 6.2, 0.8, 4.8, p.bodyLo)
      rect(ctx, sx + 1, sy + 1, 4, 1.1, p.bodyHi)
      rect(ctx, sx + 7, sy + 7, 4.4, 1.1, p.bodyHi)
      rect(ctx, sx + 4, sy + 12.4, 5, 1.1, p.bodyHi)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 2 + R(c, r, i + 142) * 12, sy + 2 + R(c, r, i + 143) * 11, 1.2, 1.2, p.speck)
      }
      break
    }
    case 'darkrock': {
      // 冷色深岩: 斜层理 + 冰屑 + 裂隙
      line(ctx, sx + 1, sy + 5, sx + 8, sy + 3, p.bodyLo, 1)
      line(ctx, sx + 6, sy + 10, sx + 15, sy + 7, p.bodyLo, 1)
      line(ctx, sx + 4, sy + 13, sx + 11, sy + 15, p.bodyHi, 0.9)
      line(ctx, sx + 11, sy + 1, sx + 13, sy + 6, p.bodyLo, 0.9)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 1 + R(c, r, i + 150) * 13, sy + 2 + R(c, r, i + 151) * 11, 1.2, 1.2, p.speck)
      }
      break
    }
    case 'iceblock': {
      // 深层冰芯: 切面 + 气泡 + 裂纹
      ctx.fillStyle = p.bodyHi
      ctx.globalAlpha = 0.55
      ctx.beginPath()
      ctx.moveTo(sx + 1, sy + 2)
      ctx.lineTo(sx + 7, sy + 1)
      ctx.lineTo(sx + 4, sy + 7)
      ctx.lineTo(sx + 1, sy + 6)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(sx + 10, sy + 8)
      ctx.lineTo(sx + 15, sy + 7)
      ctx.lineTo(sx + 14, sy + 14)
      ctx.lineTo(sx + 9, sy + 13)
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = 1
      line(ctx, sx + 5, sy + 8, sx + 11, sy + 12, p.bodyLo, 0.9)
      line(ctx, sx + 11, sy + 12, sx + 12, sy + 15, p.bodyLo, 0.9)
      for (let i = 0; i < 3; i++) {
        const bx = sx + 2 + R(c, r, i + 160) * 12
        const by = sy + 2 + R(c, r, i + 161) * 11
        rect(ctx, bx, by, 1.3, 1.3, p.speck)
      }
      break
    }
    case 'permafrostdeep': {
      // 深层冻土: 冰脉 + 石块
      for (let i = 0; i < 2; i++) {
        const lx = sx + 1 + R(c, r, i + 170) * 8
        const ly = sy + 3 + R(c, r, i + 171) * 9
        line(ctx, lx, ly, lx + 4 + R(c, r, i + 172) * 4, ly + 1.5, p.speck, 1.2)
      }
      for (let i = 0; i < 4; i++) {
        const gx = sx + 1 + R(c, r, i + 173) * 13
        const gy = sy + 2 + R(c, r, i + 174) * 12
        rect(ctx, gx, gy, 1.4 + R(c, r, i + 175), 1.2, i % 2 ? p.bodyHi : p.bodyLo)
      }
      break
    }
    case 'hull': {
      // 太空基地船体装甲板: 横向板缝 + 竖向拼缝 + 铆钉 + 高光折线
      rect(ctx, sx, sy + 5.2, 16, 0.9, p.bodyLo)
      rect(ctx, sx, sy + 11, 16, 0.9, p.bodyLo)
      rect(ctx, sx + 7.5 + R(c, r, 145) * 2, sy, 0.9, 5.2, p.bodyLo)
      rect(ctx, sx + 3 + R(c, r, 146) * 4, sy + 6.1, 0.9, 4.9, p.bodyLo)
      rect(ctx, sx + 10 + R(c, r, 147) * 3, sy + 11.9, 0.9, 4.1, p.bodyLo)
      rect(ctx, sx + 1, sy + 1, 5, 1.2, p.bodyHi)
      rect(ctx, sx + 9, sy + 7, 5, 1.2, p.bodyHi)
      // 铆钉点
      for (let i = 0; i < 4; i++) {
        rect(ctx, sx + 1.6 + (i % 2) * 11 + R(c, r, i + 148) * 1.4, sy + 2 + Math.floor(i / 2) * 9.4, 1.2, 1.2, p.speck)
      }
      break
    }
    case 'brickwork': {
      // 地下基地混凝土砌块墙: 错缝砖纹 + 暗缝 + 受潮水渍
      rect(ctx, sx, sy + 5.2, 16, 0.9, p.bodyLo)
      rect(ctx, sx, sy + 10.8, 16, 0.9, p.bodyLo)
      rect(ctx, sx + 5 + R(c, r, 149) * 4, sy, 0.9, 5.2, p.bodyLo)
      rect(ctx, sx + 10 + R(c, r, 150) * 4, sy + 6.1, 0.9, 4.7, p.bodyLo)
      rect(ctx, sx + 2 + R(c, r, 151) * 6, sy + 11.7, 0.9, 4.3, p.bodyLo)
      rect(ctx, sx + 1, sy + 1.2, 4.4, 1, p.bodyHi)
      rect(ctx, sx + 7.4, sy + 7.2, 4.8, 1, p.bodyHi)
      // 裂纹与湿渍
      line(ctx, sx + 9, sy + 12.6, sx + 13.4, sy + 15, p.speck, 0.8)
      for (let i = 0; i < 2; i++) {
        rect(ctx, sx + 2 + R(c, r, i + 152) * 11, sy + 3 + R(c, r, i + 153) * 9, 1.3, 1.3, p.speck)
      }
      break
    }
    case 'soil':
    default: {
      // 普通泥土: 土块层次 + 砂砾
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 1 + R(c, r, i + 180) * 9, sy + 2 + R(c, r, i + 181) * 11, 3 + R(c, r, i + 182) * 3, 1.3, i % 2 ? p.bodyHi : p.speck)
      }
      line(ctx, sx + 3, sy + 9, sx + 8, sy + 11, p.bodyLo, 1.1)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 2 + R(c, r, i + 183) * 12, sy + 3 + R(c, r, i + 184) * 10, 1.3, 1.3, p.bodyHi)
      }
      break
    }
  }
}

// === 高地岩体 (类型 3) ===
function drawHigh(ctx, sx, sy, p, c, r, aboveType) {
  const exposedTop = aboveType !== 3
  rect(ctx, sx, sy, 16, 16, p.base)
  switch (p.pattern) {
    case 'karstcliff': {
      // 喀斯特石灰岩壁: 竖向溶沟 + 亮面 + 苔藓垂挂
      rect(ctx, sx, sy, 3.4, 16, p.lite)
      rect(ctx, sx + 3.4, sy, 1.4, 16, p.lite)
      rect(ctx, sx + 12, sy, 4, 16, p.dark)
      line(ctx, sx + 6.5, sy + 1, sx + 5.5, sy + 8, p.dark, 1.3)
      line(ctx, sx + 5.5, sy + 8, sx + 7, sy + 15, p.dark, 1.3)
      line(ctx, sx + 10, sy + 4, sx + 11, sy + 12, p.dark, 1)
      rect(ctx, sx + 7.5, sy + 2, 1.6, 4, p.speck)
      rect(ctx, sx + 9, sy + 9, 1.4, 4, p.speck)
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3, p.accent)
        rect(ctx, sx, sy, 16, 1, '#a8d088')
        for (let i = 0; i < 3; i++) {
          const mx = sx + 2 + R(c, r, i + 190) * 12
          rect(ctx, mx, sy + 2.6, 1.6, 2.6 + R(c, r, i + 191) * 3, p.accent)
        }
      } else {
        rect(ctx, sx, sy, 16, 1.2, p.lite)
      }
      // 苔藓斑
      for (let i = 0; i < 2; i++) {
        rect(ctx, sx + 2 + R(c, r, i + 192) * 10, sy + 6 + R(c, r, i + 193) * 8, 2.4, 1.4, p.accent)
      }
      break
    }
    case 'snowcrag': {
      // 雪山岩壁: 斜切面 + 雪檐 + 冰棱
      ctx.fillStyle = p.lite
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(sx + 8, sy)
      ctx.lineTo(sx + 3, sy + 10)
      ctx.lineTo(sx, sy + 8)
      ctx.closePath()
      ctx.fill()
      rect(ctx, sx + 10, sy + 4, 6, 12, p.dark)
      line(ctx, sx + 4, sy + 10, sx + 11, sy + 7, p.dark, 1.1)
      line(ctx, sx + 8, sy + 13, sx + 15, sy + 11, p.dark, 1)
      rect(ctx, sx + 5, sy + 7, 1.4, 1.4, p.speck)
      rect(ctx, sx + 12, sy + 8, 1.4, 1.4, p.speck)
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3.6, p.accent)
        rect(ctx, sx, sy, 16, 1.2, '#ffffff')
        for (let i = 0; i < 3; i++) {
          const ix = sx + 1 + i * 5 + R(c, r, i + 195) * 2
          rect(ctx, ix, sy + 3.6, 1.4, 1.6 + R(c, r, i + 196) * 2.4, p.accent)
        }
      }
      break
    }
    case 'glacier': {
      // 冰川冰壁: 大斜切冰面 + 深蓝层理 + 雪帽
      ctx.fillStyle = p.lite
      ctx.globalAlpha = 0.75
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(sx + 7, sy)
      ctx.lineTo(sx + 2, sy + 12)
      ctx.lineTo(sx, sy + 10)
      ctx.closePath()
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(sx + 9, sy + 6)
      ctx.lineTo(sx + 15, sy + 4)
      ctx.lineTo(sx + 13, sy + 13)
      ctx.lineTo(sx + 8, sy + 12)
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = 1
      line(ctx, sx + 3, sy + 9, sx + 12, sy + 8, p.dark, 1)
      line(ctx, sx + 7, sy + 12, sx + 15, sy + 14, p.dark, 0.9)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 2 + R(c, r, i + 200) * 12, sy + 4 + R(c, r, i + 201) * 10, 1.3, 1.3, p.speck)
      }
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3.2, p.accent)
        rect(ctx, sx, sy, 16, 1.1, '#ffffff')
        for (let i = 0; i < 3; i++) {
          rect(ctx, sx + 1 + R(c, r, i + 202) * 13, sy + 3, 2, 1 + R(c, r, i + 203) * 1.2, p.accent)
        }
      }
      break
    }
    case 'frozenrock': {
      // 冻原岩壁: 横向岩层 + 冰脉 + 雪檐
      rect(ctx, sx, sy + 5, 16, 0.9, p.dark)
      rect(ctx, sx, sy + 10.5, 16, 0.9, p.dark)
      rect(ctx, sx + 5, sy, 1, 5, p.dark)
      rect(ctx, sx + 11, sy + 6, 1, 4.5, p.dark)
      rect(ctx, sx, sy, 2.4, 16, p.lite)
      rect(ctx, sx + 13.5, sy, 2.5, 16, p.dark)
      line(ctx, sx + 3, sy + 7, sx + 7, sy + 8.5, p.speck, 1)
      line(ctx, sx + 8, sy + 12.5, sx + 12, sy + 13.5, p.speck, 1)
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3, p.accent)
        rect(ctx, sx, sy, 16, 1, '#ffffff')
        for (let i = 0; i < 3; i++) {
          rect(ctx, sx + 1 + R(c, r, i + 205) * 13, sy + 2.6, 2, 1 + R(c, r, i + 206) * 1.4, p.accent)
        }
      }
      break
    }
    case 'earthrock': {
      // 草原土石高地: 草皮顶 + 土层 + 裸岩
      rect(ctx, sx, sy + 7, 16, 0.9, p.dark)
      rect(ctx, sx + 3, sy + 3, 1, 4, p.dark)
      rect(ctx, sx + 10, sy + 8, 1, 8, p.dark)
      rect(ctx, sx, sy, 2.6, 16, p.lite)
      rect(ctx, sx + 13.4, sy, 2.6, 16, p.dark)
      rect(ctx, sx + 8, sy + 9, 2.4, 2, p.speck)
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3.2, p.accent)
        rect(ctx, sx, sy, 16, 1.1, '#a4e86a')
        rect(ctx, sx, sy + 2.8, 16, 0.7, '#3f8a2a')
        for (let i = 0; i < 3; i++) {
          const gx = sx + 1.5 + R(c, r, i + 210) * 12
          rect(ctx, gx, sy - 1 + 1, 1.3, 2.2, '#3f8a2a')
        }
      }
      break
    }
    case 'machine': {
      // 太空基地机械舱块: 散热百叶 + 发光面板 + 铆钉
      rect(ctx, sx + 2, sy + 4, 8, 10, p.dark)
      for (let i = 0; i < 3; i++) rect(ctx, sx + 3, sy + 6 + i * 2.4, 6, 1.2, p.speck)
      rect(ctx, sx + 11.5, sy + 5, 3, 6, p.accent)
      rect(ctx, sx + 12, sy + 13, 2, 2, p.lite)
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3, p.accent)
        rect(ctx, sx, sy, 16, 1, '#d8f4ff')
        rect(ctx, sx, sy + 2.4, 16, 0.7, p.dark)
      } else {
        rect(ctx, sx, sy, 16, 1.1, p.lite)
      }
      break
    }
    case 'bulkhead': {
      // 地下基地钢制舱壁: 竖向加强肋 + 螺栓 + 警示黄黑顶边
      rect(ctx, sx + 1, sy, 2.4, 16, p.lite)
      rect(ctx, sx + 6.6, sy, 2.4, 16, p.lite)
      rect(ctx, sx + 12.2, sy, 2.4, 16, p.dark)
      rect(ctx, sx + 3.4, sy + 4, 3.2, 1.4, p.dark)
      rect(ctx, sx + 9, sy + 9, 3.2, 1.4, p.dark)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 4.2 + i * 5.4, sy + 1.8, 1.2, 1.2, p.speck)
        rect(ctx, sx + 4.2 + i * 5.4, sy + 12.6, 1.2, 1.2, p.speck)
      }
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3, p.accent)
        rect(ctx, sx, sy, 16, 1, '#ffe070')
        for (let i = 0; i < 4; i++) rect(ctx, sx + i * 4 + 1, sy + 1.6, 2, 1, '#1c1610')
      }
      break
    }
    case 'mossrock':
    default: {
      // 苔石高地: 受光面/背光面 + 裂隙 + 顶部苔藓
      ctx.fillStyle = p.lite
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(sx + 7, sy + 1)
      ctx.lineTo(sx + 3, sy + 9)
      ctx.lineTo(sx, sy + 7)
      ctx.closePath()
      ctx.fill()
      rect(ctx, sx + 11, sy + 3, 5, 13, p.dark)
      line(ctx, sx + 5, sy + 6, sx + 8, sy + 11, p.dark, 1.3)
      line(ctx, sx + 8, sy + 11, sx + 7, sy + 15, p.dark, 1.2)
      rect(ctx, sx + 8, sy + 3, 2.2, 1.4, p.speck)
      rect(ctx, sx + 3, sy + 11, 2, 1.4, p.speck)
      if (exposedTop) {
        rect(ctx, sx, sy, 16, 3.2, p.accent)
        rect(ctx, sx, sy, 16, 1.1, '#7fd070')
        for (let i = 0; i < 3; i++) {
          rect(ctx, sx + 1 + R(c, r, i + 215) * 13, sy + 2.8, 2, 1.4 + R(c, r, i + 216) * 2, p.accent)
        }
      } else {
        rect(ctx, sx, sy, 16, 1.1, p.lite)
      }
      break
    }
  }
  // 右下阴影收边
  rect(ctx, sx + 14, sy, 2, 16, p.dark)
  rect(ctx, sx, sy + 14.4, 16, 1.6, p.dark)
}

// === 浮空平台 (类型 4) ===
function drawPlatform(ctx, sx, sy, p, c, r) {
  switch (p.pattern) {
    case 'log': {
      // 苔木横枝平台
      rect(ctx, sx, sy, 16, 16, p.body)
      rect(ctx, sx, sy + 11, 16, 5, p.bodyLo)
      // 树皮纹 & 木纹
      line(ctx, sx + 1, sy + 8, sx + 15, sy + 8.6, p.bodyLo, 1)
      line(ctx, sx + 3, sy + 5.6, sx + 12, sy + 6, p.accent, 0.9)
      line(ctx, sx + 5, sy + 10.5, sx + 14, sy + 10.8, p.accent, 0.8)
      // 木节
      rect(ctx, sx + 9 + R(c, r, 220) * 3, sy + 8.4, 2, 1.6, p.bodyLo)
      // 苔藓顶
      rect(ctx, sx, sy, 16, 4.6, p.top)
      rect(ctx, sx, sy, 16, 1.3, p.topHi)
      for (let i = 0; i < 4; i++) {
        const mx = sx + 0.6 + i * 4 + R(c, r, i + 221) * 1.4
        rect(ctx, mx, sy + 4, 2.4, 1 + R(c, r, i + 222) * 1.6, i % 2 ? p.top : p.topLo)
      }
      // 垂挂藤须
      for (let i = 0; i < 2; i++) {
        const vx = sx + 3 + R(c, r, i + 223) * 10
        rect(ctx, vx, sy + 13, 1, 2.4, p.topLo)
      }
      break
    }
    case 'slab': {
      // 石灰岩板平台
      rect(ctx, sx, sy, 16, 16, p.body)
      rect(ctx, sx, sy + 12, 16, 4, p.bodyLo)
      line(ctx, sx + 4, sy + 5, sx + 5, sy + 12, p.bodyLo, 1)
      line(ctx, sx + 11, sy + 6, sx + 10, sy + 12, p.bodyLo, 1)
      rect(ctx, sx + 1, sy + 7, 3, 1.4, p.accent)
      rect(ctx, sx + 6, sy + 9, 4, 1.2, p.accent)
      rect(ctx, sx + 13, sy + 14, 2, 1.4, p.bodyHi)
      // 苔顶
      rect(ctx, sx, sy, 16, 4.4, p.top)
      rect(ctx, sx, sy, 16, 1.2, p.topHi)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 1 + R(c, r, i + 225) * 12, sy + 4, 2.4, 1 + R(c, r, i + 226) * 1.6, p.topLo)
      }
      break
    }
    case 'snowledge':
    case 'icefloe': {
      // 冰雪平台: 雪檐 + 冰面 + 冰棱
      rect(ctx, sx, sy, 16, 16, p.body)
      rect(ctx, sx, sy + 12, 16, 4, p.bodyLo)
      rect(ctx, sx, sy + 4.6, 16, 4, p.body)
      // 冰面切面
      rect(ctx, sx + 2, sy + 5.4, 4, 5.4, p.accent)
      rect(ctx, sx + 10, sy + 7.4, 3.4, 3.6, p.bodyLo)
      line(ctx, sx + 6, sy + 5.4, sx + 8.4, sy + 10, p.bodyLo, 0.9)
      // 雪檐
      rect(ctx, sx, sy, 16, 4.4, p.top)
      rect(ctx, sx, sy, 16, 1.3, p.topHi)
      for (let i = 0; i < 4; i++) {
        rect(ctx, sx + i * 4 + 0.3, sy + 4, 3.4, 0.9 + R(c, r, i + 230) * 1.2, p.top)
      }
      rect(ctx, sx + 1, sy + 4.8, 14, 0.9, p.topLo)
      // 冰棱
      for (let i = 0; i < 3; i++) {
        const ix = sx + 1 + i * 5 + R(c, r, i + 232) * 2
        const ih = 1.6 + R(c, r, i + 233) * 2.8
        rect(ctx, ix, sy + 15.4 - ih, 1.4, ih, i % 2 ? p.accent : p.topLo)
      }
      break
    }
    case 'frostplank': {
      // 霜冻木板平台
      rect(ctx, sx, sy, 16, 16, p.body)
      rect(ctx, sx, sy + 8, 16, 8, p.bodyLo)
      line(ctx, sx, sy + 8, sx + 16, sy + 8, p.bodyLo, 1)
      line(ctx, sx + 5, sy + 5, sx + 5, sy + 8, p.accent, 0.9)
      line(ctx, sx + 11, sy + 9, sx + 11, sy + 14, p.accent, 0.9)
      rect(ctx, sx + 2, sy + 10, 1.4, 1.4, p.accent)
      rect(ctx, sx + 12, sy + 4, 1.4, 1.4, p.accent)
      // 积雪顶层
      rect(ctx, sx, sy, 16, 3.6, p.top)
      rect(ctx, sx, sy, 16, 1.1, p.topHi)
      for (let i = 0; i < 3; i++) {
        rect(ctx, sx + 1 + R(c, r, i + 236) * 12, sy + 3.4, 2.4, 0.9 + R(c, r, i + 237) * 1.2, p.top)
      }
      rect(ctx, sx + 1, sy + 4.4, 14, 0.8, p.topLo)
      break
    }
    case 'catwalk': {
      // 太空基地登船栈桥: 黄色安全边 + 金属格栅 + 支撑梁 + 指示灯
      rect(ctx, sx, sy, 16, 16, p.body)
      rect(ctx, sx, sy + 10, 16, 6, p.bodyLo)
      rect(ctx, sx, sy, 16, 4.6, p.top)
      rect(ctx, sx, sy, 16, 1.4, p.topHi)
      rect(ctx, sx, sy + 3.8, 16, 0.9, p.topLo)
      // 格栅孔
      for (let i = 0; i < 4; i++) rect(ctx, sx + 1.6 + i * 4, sy + 6, 2.2, 2.4, p.bodyLo)
      rect(ctx, sx + 2, sy + 12, 12, 1.4, p.bodyHi)
      rect(ctx, sx + 12.6, sy + 1.2, 1.6, 1.6, p.accent)
      break
    }
    case 'grate': {
      // 地下基地金属格栅平台: 边框 + 竖栅条 + 铆钉 + 警示色边
      rect(ctx, sx, sy, 16, 16, p.body)
      rect(ctx, sx, sy, 16, 3.2, p.top)
      rect(ctx, sx, sy, 16, 1.1, p.topHi)
      rect(ctx, sx, sy + 2.6, 16, 0.8, p.topLo)
      for (let i = 0; i < 5; i++) rect(ctx, sx + 1 + i * 3.4, sy + 3.6, 1.5, 10, p.bodyLo)
      rect(ctx, sx, sy + 13.4, 16, 1.4, p.topLo)
      rect(ctx, sx + 2, sy + 7, 2, 1.2, p.accent)
      break
    }
    case 'sod':
    default: {
      // 草皮土台
      rect(ctx, sx, sy, 16, 16, p.body)
      rect(ctx, sx, sy + 12, 16, 4, p.bodyLo)
      rect(ctx, sx + 2, sy + 7, 3, 1.3, p.accent)
      rect(ctx, sx + 10, sy + 9, 3, 1.3, p.bodyLo)
      rect(ctx, sx, sy, 16, 5, p.top)
      rect(ctx, sx, sy, 16, 1.4, p.topHi)
      rect(ctx, sx, sy + 4.4, 16, 1.1, p.topLo)
      // 草皮垂须 + 草尖
      for (let i = 0; i < 4; i++) {
        const gx = sx + 1 + i * 4 + R(c, r, i + 240) * 1.6
        rect(ctx, gx, sy + 4.6, 1.2, 1.6 + R(c, r, i + 241) * 1.8, i % 2 ? p.top : p.topLo)
      }
      for (let i = 0; i < 3; i++) {
        const gx = sx + 2 + R(c, r, i + 242) * 12
        rect(ctx, gx, sy - 1.6 + 1, 1.3, 2.4, p.topLo)
      }
      if (R(c, r, 245) > 0.8) {
        rect(ctx, sx + 4 + R(c, r, 246) * 8, sy + 0.6, 1.6, 1.6, '#fff4c8')
      }
      break
    }
  }
}

// === 致命水域/深渊 (类型 5) ===
function drawPit(ctx, sx, sy, p, c, r, aboveType, frame) {
  rect(ctx, sx, sy, 16, 16, p.mid)
  const exposed = aboveType !== 5
  // 深水/深渊纵深感
  rect(ctx, sx, sy + 6, 16, 10, p.deep)
  if (!exposed) {
    // 内部暗流 / 裂纹
    const ph = (frame || 0) * 0.05
    line(ctx, sx + 1, sy + 5 + Math.sin(ph + c) * 1.5, sx + 15, sy + 5 + Math.cos(ph + c) * 1.5, p.mid, 1)
    if (p.pattern === 'frozenlake' || p.pattern === 'crevasse' || p.pattern === 'lead') {
      line(ctx, sx + 4, sy + 3, sx + 8, sy + 9, p.surf, 0.8)
      line(ctx, sx + 8, sy + 9, sx + 13, sy + 13, p.surf, 0.8)
    } else {
      for (let i = 0; i < 2; i++) {
        const bx = sx + 3 + R(c, r, i + 250) * 10
        const by = sy + 6 + R(c, r, i + 251) * 7
        rect(ctx, bx, by, 1.2, 1.2, p.surf)
      }
    }
    return
  }
  // 顶面波光 (仅最上一行)
  switch (p.pattern) {
    case 'bog': {
      // 沼泽: 暗绿水面 + 浮萍 + 气泡
      rect(ctx, sx, sy, 16, 4.4, p.surf)
      rect(ctx, sx, sy, 16, 1.2, p.foam)
      for (let i = 0; i < 3; i++) {
        const lx = sx + 1 + R(c, r, i + 255) * 12
        rect(ctx, lx, sy + 2.4 + R(c, r, i + 256) * 1.2, 2.4, 1, p.foam)
      }
      line(ctx, sx + 1, sy + 5, sx + 15, sy + 5, p.mid, 1.2)
      ctx.strokeStyle = p.foam
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.arc(sx + 5 + R(c, r, 258) * 6, sy + 7 + R(c, r, 259) * 5, 1.6, 0, Math.PI * 2)
      ctx.stroke()
      break
    }
    case 'cenote': {
      // 喀斯特地下河: 亮松石色水面 + 波光
      rect(ctx, sx, sy, 16, 4.6, p.surf)
      rect(ctx, sx, sy, 16, 1.3, p.foam)
      const ph = (frame || 0) * 0.08
      line(ctx, sx + 1, sy + 2.8 + Math.sin(ph + c) * 0.8, sx + 15, sy + 2.8 + Math.cos(ph + c) * 0.8, p.mid, 1)
      for (let i = 0; i < 2; i++) {
        rect(ctx, sx + 2 + R(c, r, i + 260) * 10, sy + 1.8 + R(c, r, i + 261) * 2, 2, 0.8, p.sparkle)
      }
      break
    }
    case 'crevasse':
    case 'lead': {
      // 冰裂缝/冰间水道: 深色水体 + 浮冰尖角 + 亮边
      rect(ctx, sx, sy, 16, 2.2, p.foam)
      rect(ctx, sx, sy, 16, 1, '#ffffff')
      for (let i = 0; i < 3; i++) {
        const ix = sx + 1 + i * 5 + R(c, r, i + 262) * 1.6
        const iw = 3 + R(c, r, i + 263) * 2
        ctx.fillStyle = p.surf
        ctx.beginPath()
        ctx.moveTo(ix, sy + 2.6)
        ctx.lineTo(ix + iw * 0.5, sy + 5.4 + R(c, r, i + 264) * 1.4)
        ctx.lineTo(ix + iw, sy + 2.6)
        ctx.closePath()
        ctx.fill()
      }
      line(ctx, sx + 1, sy + 3, sx + 15, sy + 3, p.mid, 1)
      rect(ctx, sx + 3, sy + 8, 2, 1, p.foam)
      break
    }
    case 'frozenlake': {
      // 冰封湖/冻河: 暗冰面 + 亮裂纹 + 雪沿
      rect(ctx, sx, sy, 16, 3.6, p.surf)
      rect(ctx, sx, sy, 16, 1.1, p.foam)
      line(ctx, sx + 2, sy + 4.2, sx + 6, sy + 9, p.foam, 1)
      line(ctx, sx + 6, sy + 9, sx + 5, sy + 15, p.surf, 0.9)
      line(ctx, sx + 10, sy + 3.6, sx + 13, sy + 7, p.foam, 0.9)
      line(ctx, sx + 13, sy + 7, sx + 12, sy + 12, p.surf, 0.9)
      rect(ctx, sx + 8, sy + 10, 1.6, 1.6, p.sparkle)
      break
    }
    case 'void': {
      // 太空基地真空/深空裂隙: 漆黑底 + 星点 + 顶部舱沿蓝光
      rect(ctx, sx, sy, 16, 3, p.foam)
      rect(ctx, sx, sy, 16, 1.2, p.sparkle)
      rect(ctx, sx, sy + 3, 16, 2, p.surf)
      for (let i = 0; i < 2; i++) {
        const sxp = sx + 2 + R(c, r, i + 268) * 11
        const syp = sy + 5 + R(c, r, i + 269) * 8
        rect(ctx, sxp, syp, 1.2, 1.2, p.sparkle)
      }
      break
    }
    case 'sump': {
      // 地下基地废液坑: 暗绿液面 + 亮边 + 浮泡
      rect(ctx, sx, sy, 16, 3.6, p.surf)
      rect(ctx, sx, sy, 16, 1.2, p.foam)
      const ph = (frame || 0) * 0.08
      line(ctx, sx + 1, sy + 2.8 + Math.sin(ph + c) * 0.8, sx + 15, sy + 2.8 + Math.cos(ph + c * 0.7) * 0.8, p.mid, 1)
      for (let i = 0; i < 2; i++) {
        const bx = sx + 3 + R(c, r, i + 264) * 10
        const by = sy + 6.4 + R(c, r, i + 265) * 6
        ctx.strokeStyle = p.sparkle
        ctx.lineWidth = 0.9
        ctx.beginPath()
        ctx.arc(bx, by, 1.8, 0, Math.PI * 2)
        ctx.stroke()
      }
      break
    }
    case 'river':
    default: {
      // 河流: 流动波纹 + 泡沫 + 高光
      rect(ctx, sx, sy, 16, 4.4, p.surf)
      rect(ctx, sx, sy, 16, 1.2, p.foam)
      const ph = (frame || 0) * 0.09
      line(ctx, sx + 1, sy + 2.6 + Math.sin(ph + c * 0.7) * 0.8, sx + 15, sy + 2.6 + Math.cos(ph + c * 0.7) * 0.8, p.mid, 1)
      for (let i = 0; i < 3; i++) {
        const sx2 = sx + 1 + ((i * 5 + Math.floor(frame * 0.12 + c)) % 12)
        rect(ctx, sx2, sy + 1.6 + (i % 2) * 1.2, 2, 0.7, p.sparkle)
      }
      line(ctx, sx + 2, sy + 6.5, sx + 13, sy + 6.5, p.surf, 0.9)
      break
    }
  }
}

// 入口: 绘制主题结构瓦片 1-6; 不属于该体系返回 false
export function drawBiomeTile(ctx, themeId, type, sx, sy, tx, ty, aboveType, frame) {
  const theme = getTheme(themeId)
  const pal = theme.tiles
  if (!pal) return false
  switch (type) {
    case 1: drawGround(ctx, sx, sy, pal.ground, tx, ty); return true
    case 2: drawFill(ctx, sx, sy, pal.fill, tx, ty); return true
    case 3: drawHigh(ctx, sx, sy, pal.high, tx, ty, aboveType); return true
    case 4: drawPlatform(ctx, sx, sy, pal.platform, tx, ty); return true
    case 5: drawPit(ctx, sx, sy, pal.pit, tx, ty, aboveType, frame); return true
    default: return false
  }
}
