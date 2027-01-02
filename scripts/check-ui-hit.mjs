#!/usr/bin/env node
// UI 命中区域回归 (本轮 UI 重做后)
//
// 目的: 证明"重做菜单/结算/暂停/HUD 视觉与文案"这一轮**只动视觉**,
//       没有破坏按钮命中区域、触屏虚拟按键、以及竖屏旋转后的反向映射。
//
// 判据:
//   1. 菜单"START MISSION"按钮在逻辑坐标上有明确命中区, 且点击后进入 playing
//   2. 暂停面板"继续"按钮命中后回到 playing
//   3. 结算面板"重新开始/再玩一次"按钮命中后回到 playing
//   4. 竖屏 (portrait) 下, 屏幕坐标 -> 逻辑坐标的反向映射与横屏一致,
//      即 UI 命中区在竖屏旋转后依然准确
//   5. 触屏虚拟按键 (方向/跳/射/换) 命中后能改变输入状态
//
// 用法: node scripts/check-ui-hit.mjs

import { installBrowserMock, makeCanvas, makeCtx } from './snapshot/harness.mjs'

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

const LOGICAL_W = 512
const LOGICAL_H = 288

// 把逻辑坐标映射到屏幕坐标 (与 ViewTransform 同一套语义)
function toScreen(transform, lx, ly) {
  return transform.toScreen(lx, ly)
}

async function main() {
  installBrowserMock()

  // localStorage mock: web.js 的 getStorage/setStorage 依赖它来持久化"不再显示"
  const store = new Map()
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)) },
    removeItem: (k) => { store.delete(k) },
    clear: () => { store.clear() }
  }

  const { Game } = await import('../src/game/engine/Game.js')
  const platform = (await import('../src/platform/index.js')).default
  const webAdapter = await import('../src/platform/web.js')
  platform.registerPlatform('web', webAdapter)
  platform.selectPlatform('web')

  const { ViewTransform } = await import('../src/platform/ViewTransform.js')

  // ---------- A. 横屏: 按钮命中 ----------
  console.log('=== A. 横屏按钮命中 (1024x768 视口, cover 缩放) ===')
  const canvas = makeCanvas(1024, 768)
  const game = new Game(canvas)
  game.start()

  const transform = new ViewTransform({
    logicalWidth: LOGICAL_W, logicalHeight: LOGICAL_H,
    width: 1024, height: 768, dpr: 1
  })

  // 点击屏幕坐标 -> 平台层反向映射 -> UI 命中
  function clickLogical(lx, ly) {
    const s = toScreen(transform, lx, ly)
    canvas.dispatch('pointerdown', {
      clientX: s.x, clientY: s.y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}
    })
    canvas.dispatch('pointerup', {
      clientX: s.x, clientY: s.y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}
    })
  }

  check('初始状态为 menu', game.state === 'menu', game.state)

  // 菜单按钮中心 (RECT.start = x176 y155 w160 h30 -> 中心 256,170)
  clickLogical(256, 170)
  check('点击"START MISSION"按钮后进入 playing', game.state === 'playing', game.state)

  // 暂停
  game.setState('paused')
  check('暂停状态为 paused', game.state === 'paused')
  // 暂停"继续"按钮中心 (RECT.resume = x176 y128 w160 h30 -> 中心 256,143)
  clickLogical(256, 143)
  check('点击"继续"按钮后回到 playing', game.state === 'playing', game.state)

  // 暂停面板"返回菜单" (RECT.menuPause = x176 y162 w160 h30 -> 中心 256,177)
  game.setState('paused')
  clickLogical(256, 177)
  check('暂停面板点击"返回菜单"后回到 menu', game.state === 'menu', game.state)

  // 失败面板: 三按钮 (重试本关 / 返回菜单 / 重新开始)
  game.startGame()
  game.setState('gameover')
  // RECT.retryStage = x176 y118 -> 中心 256,133
  clickLogical(256, 133)
  check('失败面板点击"重试本关"后回到 playing', game.state === 'playing', game.state)
  game.setState('gameover')
  // RECT.menu = x176 y152 -> 中心 256,167
  clickLogical(256, 167)
  check('失败面板点击"返回菜单"后回到 menu', game.state === 'menu', game.state)
  game.startGame()
  game.setState('gameover')
  // RECT.restart = x176 y186 -> 中心 256,201
  clickLogical(256, 201)
  check('失败面板点击"重新开始"后回到 playing', game.state === 'playing', game.state)

  // 通关面板: 只显示 返回菜单 / 重新开始 (无重试本关)
  game.setState('victory')
  // 重试本关按钮位置在通关态应**不命中**
  clickLogical(256, 133)
  check('通关面板点击"重试本关"位置无效 (仍为 victory)', game.state === 'victory', game.state)
  // RECT.menu = x176 y152 -> 中心 256,167
  clickLogical(256, 167)
  check('通关面板点击"返回菜单"后回到 menu', game.state === 'menu', game.state)
  game.startGame()
  game.setState('victory')
  // RECT.restart = x176 y186 -> 中心 256,201
  clickLogical(256, 201)
  check('通关面板点击"再玩一次"后回到 playing', game.state === 'playing', game.state)

  // ---------- B. 按钮区边界外不应命中 ----------
  console.log('\n=== B. 按钮区边界: 区外点击不应触发 ===')
  const game2 = new Game(makeCanvas(1024, 768))
  game2.start()
  const c2 = game2.canvas
  function clickLogical2(lx, ly) {
    const s = toScreen(transform, lx, ly)
    c2.dispatch('pointerdown', {
      clientX: s.x, clientY: s.y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}
    })
    c2.dispatch('pointerup', {
      clientX: s.x, clientY: s.y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}
    })
  }
  // 按钮下方 10px 处 (菜单态: start 按钮中心 256,170 + 下方)
  clickLogical2(256, 190)
  check('菜单按钮下方点击不触发开始', game2.state === 'menu', game2.state)

  // ---------- B2. 底部按键说明条: "不再显示" ----------
  console.log('\n=== B2. 底部按键说明条: "不再显示" 关闭按钮 ===')
  // snapshot/harness.mjs 强制 ?touch=1, 这里切回网页键盘模式以验证说明条
  game2.ui.touchMode = false
  check('初始显示按键说明条', game2.ui.shouldShowKeyGuide() === true)
  // 说明条关闭按钮中心 (RECT.keyGuideClose = x444 y263 w60 h20 -> 中心 474,273)
  clickLogical2(474, 273)
  check('点击"不再显示"后按键说明条隐藏', game2.ui.shouldShowKeyGuide() === false)
  check('隐藏状态已持久化到存储', platform.getStorage('stick-assault.keyguide.hidden') === '1')

  // 重新加载 UI (模拟刷新页面) -> 应保持隐藏
  const game2b = new Game(makeCanvas(1024, 768))
  game2b.start()
  game2b.ui.touchMode = false
  check('刷新后按键说明条仍为隐藏', game2b.ui.shouldShowKeyGuide() === false)

  // ---------- C. 虚拟按键命中 ----------
  console.log('\n=== C. 触屏虚拟按键命中 (竖屏 375x812) ===')
  const game3 = new Game(makeCanvas(375, 812))
  game3.start()
  game3.ui.touchMode = true
  game3.startGame()
  const c3 = game3.canvas
  // 竖屏 ViewTransform: 375x812
  const tPortrait = new ViewTransform({
    logicalWidth: LOGICAL_W, logicalHeight: LOGICAL_H,
    width: 375, height: 812, dpr: 1
  })
  // 手动渲染一帧: 触发 platform.beginFrame(), 让平台层的 ViewTransform
  // 按画布实际尺寸 (375x812) 重算为竖屏旋转模式。
  // (mock 的 requestAnimationFrame 不会回调, 所以这里必须显式 render)
  game3.render()
  check('渲染一帧后平台层变换为竖屏旋转',
    platform.getViewTransform().rotated === true)
  function clickLogical3(lx, ly) {
    // 用平台层自己的 ViewTransform 换算 —— web.js 的指针反向映射用的就是它
    const s = platform.getViewTransform().toScreen(lx, ly)
    c3.dispatch('pointerdown', {
      clientX: s.x, clientY: s.y, button: 0, pointerId: 2, pointerType: 'touch', preventDefault() {}
    })
  }
  // 抬起: web.js 把 pointerup 挂在 window 上 (浏览器行为), 这里保持一致
  function releasePointer3() {
    globalThis.window.dispatch('pointerup', {
      clientX: 0, clientY: 0, button: 0, pointerId: 2, pointerType: 'touch', preventDefault() {}
    })
  }
  // 射击键 (RECT.shoot = x442 y228 w32 h32 -> 中心 458,244)
  clickLogical3(458, 244)
  check('竖屏下点击"射"虚拟键设置 shoot=true', game3.input.state.shoot === true,
    'shoot=' + game3.input.state.shoot)
  releasePointer3()
  check('抬起后 shoot 复位', game3.input.state.shoot === false,
    'shoot=' + game3.input.state.shoot)

  // 左方向键 (RECT.left = x10 y226 w24 h24 -> 中心 22,238)
  clickLogical3(22, 238)
  check('竖屏下点击"左"虚拟键设置 left=true', game3.input.state.left === true,
    'left=' + game3.input.state.left)
  releasePointer3()

  // ---------- D. 竖屏反向映射一致性 ----------
  console.log('\n=== D. 竖屏旋转: 屏幕->逻辑反向映射 ===')
  check('竖屏标记为 rotated', tPortrait.rotated === true)
  // 逻辑 (256,170) -> 屏幕 -> 逻辑, 应回到原点
  const s0 = tPortrait.toScreen(256, 170)
  const back = tPortrait.toLogical(s0.x, s0.y)
  check('逻辑(256,170) 往返映射一致',
    Math.abs(back.x - 256) < 0.001 && Math.abs(back.y - 170) < 0.001,
    JSON.stringify(back))
  // 逻辑四角往返
  let cornerOk = true
  for (const [lx, ly] of [[0, 0], [512, 0], [0, 288], [512, 288], [458, 244], [22, 238]]) {
    const s = tPortrait.toScreen(lx, ly)
    const b = tPortrait.toLogical(s.x, s.y)
    if (Math.abs(b.x - lx) > 0.001 || Math.abs(b.y - ly) > 0.001) {
      cornerOk = false
      console.error(`    往返失败 (${lx},${ly}) -> (${b.x.toFixed(3)},${b.y.toFixed(3)})`)
    }
  }
  check('竖屏全部采样点往返映射一致', cornerOk)

  // ---------- E. HUD 图标与顶部音乐/音效按钮 ----------
  console.log('\n=== E. HUD: 命数火柴人 / 红色手雷 / STAGE 面板 / 音乐按钮 × ===')
  const game4 = new Game(makeCanvas(1024, 576))
  game4.start()
  game4.startGame()
  game4.render() // 用画布实际尺寸刷新平台层 ViewTransform (前序用例曾切换为竖屏)
  const c4 = game4.canvas
  function clickLogical4(lx, ly) {
    const s = toScreen(platform.getViewTransform(), lx, ly)
    for (const type of ['pointerdown', 'pointerup']) {
      c4.dispatch(type, {
        clientX: s.x, clientY: s.y, button: 0, pointerId: 1, pointerType: 'mouse', preventDefault() {}
      })
    }
  }
  function renderHudOps(g) {
    const rec = makeCtx()
    g.ui.renderHud(rec.ctx, g)
    return rec.ops
  }
  // 按钮面板 (fillRect x,y,w,h) 到对应 restore 之间的绘制指令
  function opsInButton(ops, x, y) {
    const start = ops.findIndex(o => o.op === 'fillRect' && o.a[0] === x && o.a[1] === y)
    if (start < 0) return []
    const end = ops.findIndex((o, i) => i > start && o.op === 'restore')
    return ops.slice(start, end + 1)
  }
  // 统计按钮区域内红色 × 的笔画段 (beginPath → moveTo → lineTo → stroke)
  function redCrossSegments(slice, bx, by) {
    const si = slice.findIndex(o => o.op === 'style' && o.key === 'strokeStyle' && o.v === '#f43018')
    if (si < 0) return []
    const segs = []
    for (let i = si + 1; i < slice.length - 3; i++) {
      if (slice[i].op === 'beginPath' && slice[i + 1].op === 'moveTo' &&
          slice[i + 2].op === 'lineTo' && slice[i + 3].op === 'stroke') {
        const a = slice[i + 1].a, b = slice[i + 2].a
        if (a[0] >= bx && a[0] <= bx + 20 && a[1] >= by && a[1] <= by + 16 &&
            b[0] >= bx && b[0] <= bx + 20 && b[1] >= by && b[1] <= by + 16) {
          segs.push([a, b])
        }
      }
    }
    return segs
  }

  // 音乐按钮 (RECT.music = x478 y4 w20 h16 -> 中心 488,12)
  clickLogical4(488, 12)
  check('点击音乐按钮后 musicEnabled 变为 false', game4.audio.musicEnabled === false,
    String(game4.audio.musicEnabled))
  let hudOps = renderHudOps(game4)
  let musicSegs = redCrossSegments(opsInButton(hudOps, 478, 4), 478, 4)
  check('音乐关闭时按钮绘制红色 × (两笔交叉)', musicSegs.length === 2 &&
    (musicSegs[0][1][0] - musicSegs[0][0][0]) * (musicSegs[1][1][0] - musicSegs[1][0][0]) < 0,
    `segments=${musicSegs.length}`)
  clickLogical4(488, 12)
  check('再次点击音乐按钮恢复 musicEnabled=true', game4.audio.musicEnabled === true)
  hudOps = renderHudOps(game4)
  musicSegs = redCrossSegments(opsInButton(hudOps, 478, 4), 478, 4)
  check('音乐开启时按钮不再绘制 ×', musicSegs.length === 0, `segments=${musicSegs.length}`)

  // 音效按钮 (RECT.sound = x456 y4 w20 h16 -> 中心 466,12)
  game4.audio.enabled = true
  clickLogical4(466, 12)
  check('点击音效按钮关闭音效', game4.audio.enabled === false)
  hudOps = renderHudOps(game4)
  const soundSegs = redCrossSegments(opsInButton(hudOps, 456, 4), 456, 4)
  check('音效关闭时按钮同样绘制红色 ×', soundSegs.length === 2, `segments=${soundSegs.length}`)
  clickLogical4(466, 12)
  check('再次点击音效按钮恢复音效', game4.audio.enabled === true)

  // 命数: 3 命 → 3 个火柴人图标, 不再有 ♥ 字符
  game4.player.lives = 3
  hudOps = renderHudOps(game4)
  const headArcs = hudOps.filter(o => o.op === 'arc' && Math.abs(o.a[2] - 1.7) < 0.01 &&
    o.a[0] >= 10 && o.a[0] <= 45 && o.a[1] > 34 && o.a[1] < 42)
  check('命数以小火柴人图标绘制 (3 命 → 3 个头)', headArcs.length === 3, `count=${headArcs.length}`)
  check('HUD 不再绘制 ♥ 字符',
    !hudOps.some(o => o.op === 'fillText' && String(o.a[0]).includes('♥')))
  // 手雷: 红色雷体
  check('手雷图标使用红色雷体 (#fc2828)',
    hudOps.some(o => o.op === 'style' && o.key === 'fillStyle' && o.v === '#fc2828'))

  // STAGE 面板: 加宽 + 数值右对齐, 10/10 不出框; WPN 面板右移不重叠
  game4.currentLevel = 10
  game4.totalLevels = 10
  hudOps = renderHudOps(game4)
  const stagePanel = hudOps.find(o => o.op === 'fillRect' && o.a[0] === 130 && o.a[1] === 4)
  const wpnPanel = hudOps.find(o => o.op === 'fillRect' && o.a[0] >= 192 && o.a[1] === 4)
  check('STAGE 面板加宽到 68px 且与 WPN 面板不重叠',
    !!stagePanel && stagePanel.a[2] === 68 && !!wpnPanel && wpnPanel.a[0] >= stagePanel.a[0] + stagePanel.a[2],
    stagePanel && wpnPanel ? `stage=${stagePanel.a} wpn=${wpnPanel.a}` : 'panel not found')
  const valIdx = hudOps.findIndex(o => o.op === 'fillText' && String(o.a[0]) === '10/10')
  let valAlignRight = false
  for (let i = valIdx; i >= 0; i--) {
    if (hudOps[i].op === 'style' && hudOps[i].key === 'textAlign') {
      valAlignRight = hudOps[i].v === 'right'
      break
    }
  }
  const valX = valIdx >= 0 ? hudOps[valIdx].a[1] : -1
  check('STAGE 数值 10/10 右对齐且不超出面板 (面板右界 198)',
    valIdx >= 0 && valAlignRight && valX <= 193 && valX - 5 * 5.5 >= 130 + 5 * 5.4,
    `idx=${valIdx} alignRight=${valAlignRight} x=${valX}`)

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[ui-hit] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[ui-hit] 全部通过 —— UI 视觉重做未破坏命中区域与竖屏映射')
}

main().catch((e) => { console.error(e); process.exit(1) })
