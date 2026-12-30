// 统一视图变换 (阶段 3A)
// 职责: 逻辑分辨率 (512x288) <-> 屏幕像素 的双向映射, 纯计算模块, 不依赖 DOM / 小游戏 API。
//
// 坐标系约定:
//   - 逻辑坐标 (logical): 游戏内部使用的 512x288 坐标系, 原点在左上角。
//   - 屏幕坐标 (screen): CSS 像素, 原点在画布左上角。
//   - 设备像素 (device): screen * dpr, 画布后备存储使用的坐标系。
//
// 布局规则 (与 2E 的 CSS 缩放 + rotate(90deg) 完全等价):
//   横屏: **contain 缩放**, scale = min(w/512, h/288), 完整显示画面, 多余留黑边。
//   竖屏: 画面顺时针旋转 90 度 (等价 CSS rotate(90deg)), 此时
//          逻辑宽 512 对应屏幕高, 逻辑高 288 对应屏幕宽,
//          scale = min(w/288, h/512),
//          screenX = offsetX - scale * logicalY
//          screenY = offsetY + scale * logicalX

export const DEFAULT_LOGICAL_WIDTH = 512
export const DEFAULT_LOGICAL_HEIGHT = 288

export class ViewTransform {
  constructor(options = {}) {
    this.logicalWidth = options.logicalWidth || DEFAULT_LOGICAL_WIDTH
    this.logicalHeight = options.logicalHeight || DEFAULT_LOGICAL_HEIGHT
    this.width = options.width || this.logicalWidth
    this.height = options.height || this.logicalHeight
    this.dpr = options.dpr || 1
    this.rotated = false
    this.scale = 1
    this.offsetX = 0
    this.offsetY = 0
    this.recompute()
  }

  // 设置逻辑分辨率 (createCanvas 时由平台层告知)
  setLogicalSize(logicalWidth, logicalHeight) {
    if (logicalWidth) this.logicalWidth = logicalWidth
    if (logicalHeight) this.logicalHeight = logicalHeight
    this.recompute()
    return this
  }

  // 更新屏幕尺寸 / 像素比, 重算变换
  update(info = {}) {
    if (info.width) this.width = info.width
    if (info.height) this.height = info.height
    if (info.dpr) this.dpr = info.dpr
    this.recompute()
    return this
  }

  recompute() {
    const lw = this.logicalWidth
    const lh = this.logicalHeight
    const w = this.width
    const h = this.height
    // 竖屏判定: 与 2E 的 platform.getScreenInfo().orientation 判定完全一致
    // (width > height ? 'landscape' : 'portrait'), 即高 >= 宽 即竖屏
    this.rotated = h >= w
    if (!this.rotated) {
      // **contain 缩放**: scale = min(w/lw, h/lh)
      // —— 完整显示整个逻辑画面, 按比例缩放, 多余部分留黑边。
      //    原先用 cover (max) 会按较大比例缩放并**裁掉画面边缘**:
      //    1024x768 窗口横向裁掉 341px (约 1/4 画面), 800x600 裁掉 267px。
      this.scale = Math.min(w / lw, h / lh)
      this.offsetX = (w - lw * this.scale) / 2
      this.offsetY = (h - lh * this.scale) / 2
    } else {
      // 竖屏: 画面顺时针旋转 90 度, 逻辑宽 512 对应屏幕高, 逻辑高 288 对应屏幕宽
      this.scale = Math.min(w / lh, h / lw)
      this.offsetX = w / 2 + (lh * this.scale) / 2
      this.offsetY = h / 2 - (lw * this.scale) / 2
    }
    return this
  }

  // 应用到 2D 上下文: 之后所有绘制指令都按逻辑坐标书写
  applyToContext(ctx) {
    if (!ctx) return this
    const s = this.scale * this.dpr
    if (!this.rotated) {
      ctx.setTransform(s, 0, 0, s, this.offsetX * this.dpr, this.offsetY * this.dpr)
    } else {
      ctx.setTransform(0, s, -s, 0, this.offsetX * this.dpr, this.offsetY * this.dpr)
    }
    return this
  }

  // 屏幕坐标 -> 逻辑坐标 (指针反向映射)
  toLogical(screenX, screenY) {
    if (!this.rotated) {
      return {
        x: (screenX - this.offsetX) / this.scale,
        y: (screenY - this.offsetY) / this.scale
      }
    }
    return {
      x: (screenY - this.offsetY) / this.scale,
      y: (this.offsetX - screenX) / this.scale
    }
  }

  // 逻辑坐标 -> 屏幕坐标 (正向映射, 供调试/自动化测试使用)
  toScreen(logicalX, logicalY) {
    if (!this.rotated) {
      return {
        x: this.offsetX + logicalX * this.scale,
        y: this.offsetY + logicalY * this.scale
      }
    }
    return {
      x: this.offsetX - logicalY * this.scale,
      y: this.offsetY + logicalX * this.scale
    }
  }

  // contain 缩放后的黑边区域 (屏幕 CSS 坐标)
  // 返回 null 表示画面正好铺满 (无需留边)
  getLetterbox() {
    const lw = this.logicalWidth
    const lh = this.logicalHeight
    if (!this.rotated) {
      const drawW = lw * this.scale
      const drawH = lh * this.scale
      const barX = (this.width - drawW) / 2
      const barY = (this.height - drawH) / 2
      if (barX <= 0.5 && barY <= 0.5) return null
      return {
        left: 0, top: 0, width: this.width, height: this.height,
        drawX: barX, drawY: barY, drawW, drawH
      }
    }
    // 竖屏 (画面旋转 90 度): 用逻辑空间的旋转矩形换算
    const drawW = lh * this.scale
    const drawH = lw * this.scale
    const barX = (this.width - drawW) / 2
    const barY = (this.height - drawH) / 2
    if (barX <= 0.5 && barY <= 0.5) return null
    return {
      left: 0, top: 0, width: this.width, height: this.height,
      drawX: barX, drawY: barY, drawW, drawH
    }
  }

  // 画布后备存储尺寸 (设备像素)
  getBackingSize() {
    return {
      width: Math.max(1, Math.round(this.width * this.dpr)),
      height: Math.max(1, Math.round(this.height * this.dpr))
    }
  }

  describe() {
    return {
      logical: `${this.logicalWidth}x${this.logicalHeight}`,
      screen: `${Math.round(this.width)}x${Math.round(this.height)}`,
      dpr: this.dpr,
      rotated: this.rotated,
      scale: Math.round(this.scale * 1000) / 1000
    }
  }
}

export default ViewTransform
