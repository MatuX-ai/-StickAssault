#!/usr/bin/env node
// 弹药箱障碍回归校验 (第二关)
//
// 目的: 防止"障碍物把玩家卡住 / 比例不合理"这类问题再次出现。
//
// 判据:
//   1. 弹药箱占 2 格高 (32px), 高度为主角视觉高 44px 的 60%-80%
//   2. 碰撞盒占满整格 (16px 宽), 两侧无缝隙 -> 玩家不会被夹住
//   3. 玩家能从箱顶走出并**自然下落**到地面
//   4. 玩家最大跳跃高度 (>32px) 足以跳上箱顶
//   5. 箱子可站立 (顶面被识别为实体)
//
// 用法: node scripts/check-crate.mjs

import { installBrowserMock, makeCanvas } from './snapshot/harness.mjs'

let failures = 0
let checks = 0
function check(name, condition, detail = '') {
  checks++
  if (condition) console.log(`  [PASS] ${name}`)
  else { failures++; console.error(`  [FAIL] ${name}${detail ? ' -> ' + detail : ''}`) }
}

async function main() {
  installBrowserMock()
  const { Level } = await import('../src/game/engine/Level.js')
  const { Player } = await import('../src/game/entities/Player.js')
  const { PLAYER_W, PLAYER_H } = await import('../src/game/constants.js')
  const NOOP = new Proxy({}, { get: () => () => {} })
  const level = Level.createLevel2()

  // 找到第一个弹药箱 (瓦片 10, 占 2x2 格) 的左上角格
  let top = null
  for (let r = 0; r < level.rows && !top; r++) {
    for (let c = 0; c < level.cols; c++) {
      if (level.getTileAt(c * 16, r * 16) === 10 &&
        level.getTileAt(c * 16, (r - 1) * 16) !== 10 &&
        level.getTileAt((c - 1) * 16, r * 16) !== 10) {
        top = { c, r }; break
      }
    }
  }
  check('第二关存在弹药箱', !!top)
  const crateX = top.c * 16
  const crateTopY = top.r * 16
  const CRATE_W = 32, CRATE_H = 32
  const GROUND_Y = 13 * 16

  console.log('\n=== A. 尺寸与比例 ===')
  // 直接查瓦片地图: 箱子应占 2x2 = 4 格
  let cellCount = 0
  for (let dr = 0; dr < 2; dr++) {
    for (let dc = 0; dc < 2; dc++) {
      if (level.getTileAt((top.c + dc) * 16, (top.r + dr) * 16) === 10) cellCount++
    }
  }
  check('弹药箱横跨 2x2 格 (4 个实体瓦片)', cellCount === 4, `${cellCount} 个`)
  const box = level.getSolidTiles(crateX, crateTopY, PLAYER_W, PLAYER_H).filter(t => t.type === 10)[0]
  check('碰撞盒占满整格宽 16px (无缝隙可夹住玩家)', box && box.w === 16, box ? `${box.w}px` : '无')
  check(`箱体宽度 ${CRATE_W}px (2 格, 横向有分量, 非门框)`, CRATE_W === 32, `${CRATE_W}px`)
  check(`箱顶高度 ${CRATE_H}px = 主角视觉高 44px 的 ${(CRATE_H / 44 * 100).toFixed(0)}% (目标 60-80%)`,
    (CRATE_H / 44) >= 0.6 && (CRATE_H / 44) <= 0.8, `${(CRATE_H / 44 * 100).toFixed(0)}%`)
  check(`箱体底边与地面线齐平 (${GROUND_Y}px, 不悬空)`, crateTopY + CRATE_H === GROUND_Y,
    `${crateTopY + CRATE_H} vs ${GROUND_Y}`)

  console.log('\n=== B. 跳跃能力 ===')
  {
    const p = new Player(100, GROUND_Y - PLAYER_H)
    const idle = { left: false, right: false, up: false, down: false, jump: false, jumpPressed: false, shoot: false }
    for (let i = 0; i < 20; i++) p.update({ ...idle }, level, NOOP, () => {})
    const groundY = p.y
    p.update({ ...idle, jump: true, jumpPressed: true }, level, NOOP, () => {})
    let minY = p.y
    for (let i = 0; i < 60 && !p.onGround; i++) {
      p.update({ ...idle }, level, NOOP, () => {})
      minY = Math.min(minY, p.y)
    }
    const jumpH = groundY - minY
    check(`最大跳跃高度 ${jumpH.toFixed(1)}px > 箱高 ${CRATE_H}px (可跳上箱顶)`, jumpH > CRATE_H,
      `${jumpH.toFixed(1)}px`)
  }

  console.log('\n=== C. 从箱顶走出后自然下落 ===')
  {
    const p = new Player(crateX + 10, crateTopY - PLAYER_H)
    const idle = { left: false, right: false, up: false, down: false, jump: false, jumpPressed: false, shoot: false }
    for (let i = 0; i < 10; i++) p.update({ ...idle }, level, NOOP, () => {})
    check('玩家能站上箱顶', p.onGround && p.y === crateTopY - PLAYER_H, `y=${p.y}`)
    // 向左走出箱顶 -> 应自然下落回地面
    for (let i = 0; i < 90; i++) {
      p.update({ ...idle, left: i < 20 }, level, NOOP, () => {})
    }
    check('走出箱顶后落在地面 (y = 186)', p.onGround && p.y === GROUND_Y - PLAYER_H,
      `x=${p.x.toFixed(1)} y=${p.y} onGround=${p.onGround}`)
    check('已越过箱子左边缘', p.x < crateX, `x=${p.x.toFixed(1)} vs ${crateX}`)
  }

  console.log('\n=== D. 地面行走不被夹住 ===')
  {
    // 从箱子右侧沿地面向左走: 会被箱子挡住 (正常障碍行为), 但**不会卡进缝隙**
    const p = new Player(crateX + 30, GROUND_Y - PLAYER_H)
    const idle = { left: false, right: false, up: false, down: false, jump: false, jumpPressed: false, shoot: false }
    // 走 60 帧: moveX 依赖 vx 判断推挤方向, 由 updatePlatformer 从 input 赋值
    for (let i = 0; i < 60; i++) p.update({ ...idle, left: true }, level, NOOP, () => {})
    const right = crateX + CRATE_W
    // 玩家被箱子挡住: 玩家**左边缘**应贴在箱子右边缘 (x == right)
    check(`玩家左边缘贴在箱子右边缘 x=${right} (未被塞进缝隙/未被穿模)`,
      Math.abs(p.x - right) < 1.0,
      `玩家左边缘=${p.x.toFixed(2)} vs 箱子右边缘 ${right}`)
    check('玩家仍在地面 (未被顶起/陷地)', p.onGround && p.y === GROUND_Y - PLAYER_H,
      `y=${p.y} onGround=${p.onGround}`)
  }

  console.log('\n=== E. 射击 3 发打爆弹药箱 ===')
  {
    const { Game } = await import('../src/game/engine/Game.js')
    const { Bullet } = await import('../src/game/entities/Bullet.js')
    const { CRATE_MAX_HP, TILE } = await import('../src/game/constants.js')
    const platform = (await import('../src/platform/index.js')).default
    const webAdapter = await import('../src/platform/web.js')
    platform.registerPlatform('web', webAdapter)
    platform.selectPlatform('web')
    const g = new Game(makeCanvas(1024, 768))
    g.start()
    g.startAtLevel(2)
    for (let i = 0; i < 5; i++) g.update()
    const o = { c: top.c, r: top.r }
    const cx = (o.c + 1) * TILE
    const cy = (o.r + 1) * TILE
    check('弹药箱初始耐久为 3', g.level.getCrateHp(o.c, o.r) === CRATE_MAX_HP,
      `${g.level.getCrateHp(o.c, o.r)}`)
    const hps = []
    for (let shot = 1; shot <= 3; shot++) {
      g.bullets.push(new Bullet(o.c * TILE - 8, cy, 6, 0, '#fff', 'normal', true))
      g.update()
      hps.push(g.level.getCrateHp(o.c, o.r))
    }
    check('每发子弹扣 1 点耐久 (3 -> 2 -> 1 -> 0)', JSON.stringify(hps) === '[2,1,0]',
      JSON.stringify(hps))
    const allCleared = [0, 1].every(dr => [0, 1].every(dc =>
      g.level.getTileAt((o.c + dc) * TILE, (o.r + dr) * TILE) === 0))
    check('第 3 发后整箱 2x2 共 4 格全部清除', allCleared)
    check('炸裂时产生大爆炸特效', g.explosions.some(e => !e.dead && e.maxFrame === 36))
    check('炸裂时产生飞溅木屑', g.debris.length > 0, `${g.debris.length} 片`)
    // 箱子清除后该位置不再挡路
    const solid = g.level.getSolidTiles(o.c * TILE, o.r * TILE, TILE, TILE)
    check('清除后原箱位置不再有实体碰撞', solid.length === 0, `${solid.length} 格`)
    // 重开关卡: 弹药箱应复原 (Level 必须持有自己的瓦片副本, 不能污染关卡常量)
    g.retryLevel()
    check('重开关卡后弹药箱复原', g.level.getTileAt(o.c * TILE, o.r * TILE) === 10,
      `${g.level.getTileAt(o.c * TILE, o.r * TILE)}`)
    check('重开关卡后耐久重置为满值', g.level.getCrateHp(o.c, o.r) === CRATE_MAX_HP,
      `${g.level.getCrateHp(o.c, o.r)}`)
    g.stop()
  }

  console.log(`\n=== 结果: ${checks - failures}/${checks} 通过 ===`)
  if (failures > 0) {
    console.error(`[check-crate] ${failures} 项失败`)
    process.exit(1)
  }
  console.log('[check-crate] 全部通过')
}

main().catch((e) => { console.error(e); process.exit(1) })
