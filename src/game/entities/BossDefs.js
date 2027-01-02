// 全部关卡 Boss 数据定义 (单一真源)
//
// 每个 Boss:
//   - meta: 名称/缩写/激活范围/锁场偏移/入场预警帧数/主题色
//   - build(finished, gun, x, y): 部件列表 (含 HP/弱点顺序形态)
//   - phaseOf(boss): 当前阶段序号 (0 起)
//   - apply(boss, phase): 每帧设置可击打/隐藏状态
//   - move(boss, player): 每帧位移 (配合关卡地形特色的动作)
//   - phases[i].attacks: 攻击列表, 每个攻击 { cd, initial, windup, start, fire }
//       start(boss, player, ctx) 可画预警 (warnLine / warnCircle / warnCone) 并返回瞄准数据
//       fire(boss, player, ctx, data) 在 windup 结束后真正发射子弹
//   - afterUpdate(boss, player, ctx, input): 额外逻辑 (如第 8 关寄生虫)
//
// 攻击按关卡主题设计:
//   草原=土炮/顶兵点射  沙漠=沙弹扇形/旋转沙核  水下=墨弹/气泡  森林=幻影绿焰/落叶环
//   西伯利亚=坦克冰弹/暴风雪冰锥  喀斯特=落石/钻地重炮  雪山=冰棱/雪崩
//   北极圈=冰弹/寄生虫  太空基地=等离子球/轨道光柱  地下基地=钻头岩弹/顶部落石/地火

import {
  COLORS, bossHpStage6, bossHpStage8Main, bossHpStage8Mouth, bossHpStage8Pods
} from '../constants.js'

export function makePart(id, label, x, y, w, h, hp, shape, color, extra = {}) {
  return {
    id, label, x, y, w, h,
    hp, maxHp: hp, shape, color,
    flash: 0, hidden: false, vulnerable: false, active: true, countHp: true,
    ...extra
  }
}

// 攻击辅助: 冻结瞄准角度 (前摇开始时的玩家位置, 让玩家能靠走位躲避)
function aimData(boss, player, px, py, spreadCount = 1, spreadStep = 0.2, speed = 3.4, color = COLORS.explosion, type = 'normal') {
  const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
  return { px, py, a, spreadCount, spreadStep, speed, color, type }
}

// 通用落点打击: 选玩家附近一列作为预警点 (夹在 Boss 锁场范围内)
function strikeX(boss, player, minOff = 70, maxOff = 320) {
  const minX = boss.spawnX + minOff
  const maxX = boss.spawnX + maxOff
  return Math.max(minX, Math.min(maxX, player.x + player.w / 2))
}

const DEFS = {
  // ===== 第一关: 草原 / 激震炮破坏者 =====
  1: {
    name: '激震炮破坏者',
    shortName: 'CANNON',
    themeColor: '#7fd070',
    introFrames: 36,
    arenaOffset: 270,
    score: 5000,
    build(finished, gun, x, y) {
      return [
        makePart('top', '顶兵', x, y + 64, 26, 26, 6, 'soldier', COLORS.enemy),
        makePart('cannon', '炮', x + 30, y + 48, 44, 42, 10, 'cannon', COLORS.mineBody),
        makePart('door', '门', x + 78, y + 32, 28, 64, 8, 'door', COLORS.rustMetal)
      ]
    },
    phaseOf(b) {
      if (!b.isDead('top')) return 0
      if (!b.isDead('cannon')) return 1
      return 2
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      if (phase === 0) b.part('top').vulnerable = true
      else if (phase === 1) b.part('cannon').vulnerable = true
      else b.part('door').vulnerable = true
    },
    move(b) {
      // 顶兵在土台上来回踱步
      const t = b.part('top')
      if (t && t.active) t.x = b.spawnX + Math.sin(b.phase * 0.05) * 5
    },
    phases: [
      {
        attacks: [
          {
            id: 'topRifle', cd: 96, initial: 30, windup: 14,
            start(b, player) {
              const t = b.part('top')
              const px = t.x + 18, py = t.y + 12
              const d = aimData(b, player, px, py, 2, 0.12, 3.3, COLORS.sandLight)
              b.warnLine(px, py, d.a, 150, '#ffe070')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 2, 0.12) }
          },
          {
            id: 'cannonShell', cd: 78, initial: 52, windup: 22,
            start(b, player) {
              const c = b.part('cannon')
              const px = c.x + 34, py = c.y + 18
              const d = aimData(b, player, px, py, 1, 0, 3.5, COLORS.explosion)
              b.warnLine(px, py, d.a, 190, '#ff7040')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireAt(d.px, d.py, player, d.speed, d.color, 'normal') }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'cannonBurst', cd: 62, initial: 34, windup: 18,
            start(b, player) {
              const c = b.part('cannon')
              const px = c.x + 34, py = c.y + 18
              return aimData(b, player, px, py, 3, 0.22, 3.4, COLORS.explosion)
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.22) }
          },
          {
            id: 'fallingEarth', cd: 132, initial: 80, windup: 24,
            start(b, player, ctx) {
              const sx = strikeX(b, player, 80, 300)
              b.warnCircle(sx, 202, 16, '#d8b070')
              return { sx }
            },
            fire(b, player, ctx, d) {
              ctx.fire(d.sx - 3, -12, 0.3, 4.0, '#c89850', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'doorSpread', cd: 48, initial: 24, windup: 16,
            start(b, player) {
              const p = b.part('door')
              const px = p.x + p.w / 2, py = p.y + p.h / 2
              const d = aimData(b, player, px, py, 3, 0.18, 3.5, '#ffb040')
              b.warnCone(px, py, d.a, 0.3, 160, '#ffb040')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', d.spreadCount, d.spreadStep) }
          },
          {
            id: 'earthRain', cd: 110, initial: 60, windup: 22,
            start(b, player) {
              const xs = [strikeX(b, player, 60, 260), strikeX(b, player, 100, 300)]
              for (const x of xs) b.warnCircle(x, 202, 14, '#d8b070')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0.2, 4.2, '#c89850', 'normal')
            }
          }
        ]
      }
    ]
  },

  // ===== 第二关: 沙漠 / 独炎眼加尔玛奇尔玛 =====
  2: {
    name: '独炎眼加尔玛奇尔玛',
    shortName: 'GARMA',
    themeColor: '#f8d878',
    introFrames: 40,
    arenaOffset: 270,
    score: 5000,
    build(finished, gun, x, y) {
      const cores = [
        makePart('core0', '沙核', x + 8, y + 16, 18, 18, 3, 'core', '#f8d878'),
        makePart('core1', '沙核', x + 76, y + 16, 18, 18, 3, 'core', '#f8d878'),
        makePart('core2', '沙核', x + 8, y + 72, 18, 18, 3, 'core', '#f8d878'),
        makePart('core3', '沙核', x + 76, y + 72, 18, 18, 3, 'core', '#f8d878')
      ]
      return [...cores, makePart('eye', '独眼', x + 34, y + 34, 34, 34, 12, 'eye', COLORS.sandDark)]
    },
    phaseOf(b) {
      return ['core0', 'core1', 'core2', 'core3'].every(id => b.isDead(id)) ? 1 : 0
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      for (let i = 0; i < 4; i++) {
        const p = b.part('core' + i)
        if (p && p.hp > 0) p.vulnerable = true
      }
      if (phase === 1 && !b.isDead('eye')) b.part('eye').vulnerable = true
    },
    move(b) {
      // 四颗沙核围绕独眼旋转
      const cx = b.spawnX + 46, cy = b.spawnY + 46
      for (let i = 0; i < 4; i++) {
        const p = b.part('core' + i)
        if (!p || p.hp <= 0) continue
        const a = b.phase * (b.stagePhase === 1 ? 0.045 : 0.028) + i * Math.PI / 2
        p.x = cx + Math.cos(a) * 27 - p.w / 2
        p.y = cy + Math.sin(a) * 23 - p.h / 2
      }
    },
    phases: [
      {
        attacks: [
          {
            id: 'eyeFan', cd: 72, initial: 34, windup: 18,
            start(b, player) {
              const e = b.part('eye')
              const px = e.x + 32, py = e.y + 17
              const d = aimData(b, player, px, py, 3, 0.24, 3.3, '#ffb040')
              b.warnCone(px, py, d.a, 0.4, 190, '#ffb040')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.24) }
          },
          {
            id: 'sandRing', cd: 104, initial: 72, windup: 22,
            start(b, player) {
              const px = b.spawnX + 48, py = b.spawnY + 50
              b.warnCircle(px, py, 42, '#f8d878')
              return { px, py }
            },
            fire(b, player, ctx, d) { ctx.fireRing(d.px, d.py, 2.6, '#f8d878', 'normal', 4, b.phase * 0.07) }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'eyeFanFast', cd: 52, initial: 24, windup: 14,
            start(b, player) {
              const e = b.part('eye')
              const px = e.x + 32, py = e.y + 17
              const d = aimData(b, player, px, py, 5, 0.2, 3.5, '#ffb040')
              b.warnCone(px, py, d.a, 0.5, 200, '#ffb040')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 5, 0.2) }
          },
          {
            id: 'sandRingSix', cd: 88, initial: 60, windup: 20,
            start(b, player) {
              const px = b.spawnX + 48, py = b.spawnY + 50
              b.warnCircle(px, py, 46, '#f8d878')
              return { px, py }
            },
            fire(b, player, ctx, d) { ctx.fireRing(d.px, d.py, 2.9, '#f8d878', 'normal', 6, b.phase * 0.09) }
          }
        ]
      }
    ]
  },

  // ===== 第三关: 水下 / 阴兽魔神像格鲁梅迪斯 =====
  3: {
    name: '阴兽魔神像格鲁梅迪斯',
    shortName: 'GRUMEDIS',
    themeColor: '#88b8ae',
    introFrames: 40,
    arenaOffset: 270,
    score: 5000,
    build(finished, gun, x, y) {
      return [
        makePart('tentacleL', '左触手', x + 2, y + 24, 20, 60, 6, 'tentacle', COLORS.coralDark),
        makePart('tentacleR', '右触手', x + 78, y + 24, 20, 60, 6, 'tentacle', COLORS.coralDark),
        makePart('mouth', '嘴', x + 28, y + 42, 44, 38, 14, 'mouth', COLORS.coral)
      ]
    },
    phaseOf(b) {
      return (b.isDead('tentacleL') && b.isDead('tentacleR')) ? 1 : 0
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      if (!b.isDead('tentacleL')) b.part('tentacleL').vulnerable = true
      if (!b.isDead('tentacleR')) b.part('tentacleR').vulnerable = true
      if (phase === 1 && !b.isDead('mouth')) b.part('mouth').vulnerable = true
    },
    move(b) {
      const y = b.spawnY
      const tl = b.part('tentacleL'), tr = b.part('tentacleR'), m = b.part('mouth')
      if (tl && tl.active) tl.y = y + 24 + Math.sin(b.phase * 0.08) * 8
      if (tr && tr.active) tr.y = y + 24 + Math.cos(b.phase * 0.08) * 8
      if (m && m.active) m.y = y + 42 + Math.sin(b.phase * 0.05) * 4
    },
    phases: [
      {
        attacks: [
          {
            id: 'tentacleInk', cd: 84, initial: 34, windup: 16,
            start(b, player) {
              const pts = []
              for (const id of ['tentacleL', 'tentacleR']) {
                const t = b.part(id)
                if (!t || !t.active) continue
                const px = t.x + 10, py = t.y + 14
                const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
                pts.push({ px, py, a })
                b.warnLine(px, py, a, 140, '#88b8ae')
              }
              return { pts }
            },
            fire(b, player, ctx, d) {
              for (const s of d.pts) ctx.fireAimed(s.px, s.py, s.a, 2.6, '#5a8f88', 'ink')
            }
          },
          {
            id: 'inkDrip', cd: 118, initial: 74, windup: 22,
            start(b, player) {
              const sx = strikeX(b, player, 70, 300)
              b.warnCircle(sx, 186, 18, '#88b8ae')
              return { sx }
            },
            fire(b, player, ctx, d) {
              for (const off of [-12, 0, 12]) {
                ctx.fire(d.sx + off - 3, -10, 0, 2.6 + Math.abs(off) * 0.02, '#5a8f88', 'ink')
              }
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'mouthSpiral', cd: 44, initial: 22, windup: 14,
            start(b, player) {
              const m = b.part('mouth')
              const px = m.x + 22, py = m.y + 19
              const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
              b.warnCone(px, py, a, 0.4, 150, '#88b8ae')
              return { px, py, base: b.phase * 0.07 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 3; i++) {
                const a = d.base + i * (Math.PI * 2 / 3)
                ctx.fireAimed(d.px, d.py, a, 2.5, i % 2 ? '#88b8ae' : '#5a8f88', 'ink')
              }
            }
          },
          {
            id: 'torpedo', cd: 92, initial: 58, windup: 18,
            start(b, player) {
              const m = b.part('mouth')
              const px = m.x + 22, py = m.y + 19
              const d = aimData(b, player, px, py, 1, 0, 3.2, '#88b8ae', 'torpedo')
              b.warnLine(px, py, d.a, 170, '#88b8ae')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireAt(d.px, d.py, player, d.speed, d.color, d.type) }
          },
          {
            id: 'inkDripFast', cd: 96, initial: 40, windup: 20,
            start(b, player) {
              const sx = strikeX(b, player, 60, 290)
              b.warnCircle(sx, 186, 20, '#88b8ae')
              return { sx }
            },
            fire(b, player, ctx, d) {
              for (const off of [-16, -6, 6, 16]) {
                ctx.fire(d.sx + off - 3, -10, 0, 2.8, '#5a8f88', 'ink')
              }
            }
          }
        ]
      }
    ]
  },

  // ===== 第四关: 森林 / 分幻鬼格德姆加 =====
  4: {
    name: '分幻鬼格德姆加',
    shortName: 'GEDEMGA',
    themeColor: '#9ce870',
    introFrames: 40,
    arenaOffset: 270,
    score: 5000,
    build(finished, gun, x, y) {
      return [
        makePart('phantomA', '幻影A', x + 4, y + 20, 24, 50, 4, 'phantom', '#6ad06a', { countHp: false }),
        makePart('phantomB', '幻影B', x + 72, y + 20, 24, 50, 4, 'phantom', '#6ad06a', { countHp: false }),
        makePart('switch', '核心开关', x + 40, y + 28, 20, 20, 4, 'core', '#9ce870'),
        makePart('core', '本体核心', x + 34, y + 56, 32, 32, 10, 'core', '#7fd070')
      ]
    },
    phaseOf(b) { return b.isDead('switch') ? 1 : 0 },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      if (phase === 0) {
        const a = b.part('phantomA'), c = b.part('phantomB')
        if (a && c && Math.abs(a.x - c.x) < 14) b.part('switch').vulnerable = true
      } else if (!b.isDead('core')) {
        b.part('core').vulnerable = true
      }
    },
    move(b) {
      const x = b.spawnX, y = b.spawnY
      const d = 34 + Math.sin(b.phase * 0.05) * 34
      const pa = b.part('phantomA'), pb = b.part('phantomB')
      if (pa) { pa.x = x + 46 - d; pa.y = y + 20 + Math.sin(b.phase * 0.07) * 4 }
      if (pb) { pb.x = x + 46 + d - 24; pb.y = y + 20 - Math.sin(b.phase * 0.07) * 4 }
      const core = b.part('core')
      if (core) core.y = y + 56 + Math.sin(b.phase * 0.06) * 3
    },
    phases: [
      {
        attacks: [
          {
            id: 'phantomOrbs', cd: 74, initial: 34, windup: 16,
            start(b, player) {
              const pts = []
              for (const id of ['phantomA', 'phantomB']) {
                const p = b.part(id)
                if (!p || !p.active) continue
                const px = p.x + 12, py = p.y + 25
                const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
                pts.push({ px, py, a })
                b.warnLine(px, py, a, 140, '#9ce870')
              }
              return { pts }
            },
            fire(b, player, ctx, d) {
              for (const s of d.pts) ctx.fireAimed(s.px, s.py, s.a, 3.0, '#7fd070', 'normal')
            }
          },
          {
            id: 'leafRing', cd: 112, initial: 78, windup: 22,
            start(b, player) {
              const a = b.part('phantomA'), c = b.part('phantomB')
              const merged = a && c && Math.abs(a.x - c.x) < 14
              if (!merged) return { skip: true }
              const px = b.spawnX + 46, py = b.spawnY + 42
              b.warnCircle(px, py, 38, '#9ce870')
              return { px, py, skip: false }
            },
            fire(b, player, ctx, d) {
              if (d.skip) return
              ctx.fireRing(d.px, d.py, 2.6, '#b8f080', 'normal', 6, b.phase * 0.06)
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'coreFan', cd: 56, initial: 24, windup: 15,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 16
              const d = aimData(b, player, px, py, 5, 0.2, 3.2, '#b8f080')
              b.warnCone(px, py, d.a, 0.48, 180, '#b8f080')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 5, 0.2) }
          },
          {
            id: 'phantomEcho', cd: 86, initial: 56, windup: 16,
            start(b, player) {
              const pts = []
              for (const id of ['phantomA', 'phantomB']) {
                const p = b.part(id)
                if (!p || !p.active) continue
                const px = p.x + 12, py = p.y + 25
                const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
                pts.push({ px, py, a })
                b.warnLine(px, py, a, 150, '#9ce870')
              }
              return { pts }
            },
            fire(b, player, ctx, d) {
              for (const s of d.pts) {
                ctx.fireAimed(s.px, s.py, s.a - 0.1, 3.1, '#7fd070', 'normal')
                ctx.fireAimed(s.px, s.py, s.a + 0.1, 3.1, '#7fd070', 'normal')
              }
            }
          },
          {
            id: 'leafRingFast', cd: 100, initial: 74, windup: 20,
            start(b, player) {
              const px = b.spawnX + 46, py = b.spawnY + 58
              b.warnCircle(px, py, 42, '#9ce870')
              return { px, py }
            },
            fire(b, player, ctx, d) { ctx.fireRing(d.px, d.py, 2.9, '#b8f080', 'normal', 8, b.phase * 0.07) }
          }
        ]
      }
    ]
  },

  // ===== 第五关: 西伯利亚 / 重装甲扫讨车与格鲁塔夫 =====
  5: {
    name: '重装甲扫讨车与格鲁塔夫',
    shortName: 'TANK / UFO',
    themeColor: '#c8d8e8',
    introFrames: 42,
    arenaOffset: 280,
    score: 5000,
    build(finished, gun, x, y) {
      return [
        makePart('tank', '扫讨车', x, y + 62, 76, 36, 18, 'tank', COLORS.mechBody),
        makePart('ufo', '格鲁塔夫', x + 48, y + 12, 44, 22, 12, 'ufo', '#6aa8d8')
      ]
    },
    phaseOf(b) { return b.isDead('tank') ? 1 : 0 },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      const tank = b.part('tank'), ufo = b.part('ufo')
      if (tank && tank.hp > 0 && b.phase % 110 < 55) tank.vulnerable = true
      if (ufo && ufo.hp > 0) {
        if (phase === 1) {
          ufo.hidden = false
          ufo.vulnerable = true
        } else if (b.phase % 100 < 50) {
          ufo.vulnerable = true
        } else {
          ufo.hidden = true
        }
      }
    },
    move(b) {
      const x = b.spawnX, y = b.spawnY
      const ufo = b.part('ufo')
      if (ufo) {
        ufo.x = x + 48 + Math.sin(b.phase * 0.04) * 28
        ufo.y = y + 12 + Math.sin(b.phase * 0.07) * 10
      }
      const tank = b.part('tank')
      if (tank) tank.y = y + 62 + Math.sin(b.phase * 0.1) * 1
    },
    phases: [
      {
        attacks: [
          {
            id: 'tankShell', cd: 84, initial: 34, windup: 20,
            start(b, player) {
              const t = b.part('tank')
              if (!t || !t.active) return { skip: true }
              const px = t.x + (player.x < t.x ? 6 : t.w - 6), py = t.y + 12
              const d = aimData(b, player, px, py, 1, 0, 3.8, '#c8d8e8', 'mechball')
              b.warnLine(px, py, d.a, 170, '#ffb450')
              return { ...d, skip: false }
            },
            fire(b, player, ctx, d) {
              if (d.skip) return
              // 坦克炮弹为抛物线实体弹 (符合重装甲炮击)
              ctx.fireAt(d.px, d.py, player, 3.8, '#c8d8e8', 'mechball')
            }
          },
          {
            id: 'ufoShard', cd: 96, initial: 70, windup: 18,
            start(b, player) {
              const u = b.part('ufo')
              if (!u || u.hidden || !u.active) return { skip: true }
              const px = u.x + 22, py = u.y + 18
              const d = aimData(b, player, px, py, 1, 0, 3.6, '#8fe8ff')
              b.warnLine(px, py, d.a, 160, '#8fe8ff')
              return { ...d, skip: false }
            },
            fire(b, player, ctx, d) {
              if (d.skip) return
              ctx.fireAt(d.px, d.py, player, d.speed, d.color, 'normal')
            }
          },
          {
            id: 'blizzard', cd: 128, initial: 96, windup: 24,
            start(b, player) {
              const xs = [strikeX(b, player, 70, 280), strikeX(b, player, 110, 310)]
              for (const x of xs) b.warnCircle(x, 202, 15, '#bfe8ff')
              return { xs, n: 2 }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, -0.5, 4.4, '#bfe8ff', 'normal')
                ctx.fire(x + 6, -12, 0.4, 4.2, '#e8f8ff', 'normal')
              }
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'ufoFan', cd: 58, initial: 24, windup: 16,
            start(b, player) {
              const u = b.part('ufo')
              const px = u.x + 22, py = u.y + 18
              const d = aimData(b, player, px, py, 3, 0.22, 3.6, '#8fe8ff')
              b.warnCone(px, py, d.a, 0.42, 170, '#8fe8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.22) }
          },
          {
            id: 'blizzardFast', cd: 92, initial: 52, windup: 22,
            start(b, player) {
              const xs = [
                strikeX(b, player, 60, 260),
                strikeX(b, player, 100, 300),
                strikeX(b, player, 130, 320)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0, 4.6, '#bfe8ff', 'normal')
            }
          }
        ]
      }
    ]
  },

  // ===== 第六关: 喀斯特 / 兜鬼巨神兵格鲁蒂亚 =====
  6: {
    name: '兜鬼巨神兵格鲁蒂亚',
    shortName: 'GRUTIA',
    themeColor: '#b8c090',
    introFrames: 42,
    arenaOffset: 300,
    score: 5000,
    build(finished, gun, x, y) {
      return [
        makePart('armor', '正面装甲', x + 8, y + 20, 44, 76, 1, 'armor', '#6e6858', { countHp: false }),
        makePart('back', '背心', x + 68, y + 32, 28, 50, bossHpStage6(gun), 'core', COLORS.player, { vulnerable: true })
      ]
    },
    phaseOf(b) {
      const back = b.part('back')
      if (!back || back.maxHp <= 0) return 0
      const r = back.hp / back.maxHp
      return r <= 0.3 ? 2 : r <= 0.65 ? 1 : 0
    },
    apply(b) {
      for (const p of b.parts) p.vulnerable = false
      b.part('back').vulnerable = true
      b.part('armor').vulnerable = false
    },
    move(b, player) {
      const x = b.spawnX, y = b.spawnY
      // 阶段越高转身越快, 给绕背窗口收紧压力
      b.turnTimer--
      if (b.turnTimer <= 0) {
        b.facing = player.x + player.w / 2 < b.spawnX + 48 ? -1 : 1
        b.turnTimer = b.stagePhase === 2 ? 100 : b.stagePhase === 1 ? 140 : 180
      }
      const armor = b.part('armor'), back = b.part('back')
      if (b.facing < 0) { armor.x = x + 8; back.x = x + 68 }
      else { armor.x = x + 48; back.x = x + 8 }
      armor.y = y + 20
      back.y = y + 32
    },
    phases: [
      {
        attacks: [
          {
            id: 'armorCannon', cd: 74, initial: 34, windup: 18,
            start(b, player) {
              const a = b.part('armor')
              const px = b.facing < 0 ? a.x : a.x + a.w
              const py = a.y + 38
              const d = aimData(b, player, px, py, 3, 0.22, 3.5, '#c8d060')
              b.warnCone(px, py, d.a, 0.4, 170, '#b8c090')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.22) }
          },
          {
            id: 'karstRock', cd: 126, initial: 88, windup: 24,
            start(b, player) {
              const xs = [strikeX(b, player, 70, 240), strikeX(b, player, 110, 290), strikeX(b, player, 150, 320)]
              for (const x of xs) b.warnCircle(x, 202, 14, '#b8c090')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0.25, 3.8, '#8a9078', 'mechball')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'armorSpread', cd: 58, initial: 24, windup: 16,
            start(b, player) {
              const a = b.part('armor')
              const px = b.facing < 0 ? a.x : a.x + a.w
              const py = a.y + 38
              const d = aimData(b, player, px, py, 5, 0.18, 3.6, '#c8d060')
              b.warnCone(px, py, d.a, 0.48, 190, '#b8c090')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 5, 0.18) }
          },
          {
            id: 'karstRock', cd: 100, initial: 56, windup: 22,
            start(b, player) {
              const xs = [strikeX(b, player, 60, 230), strikeX(b, player, 100, 280), strikeX(b, player, 140, 320)]
              for (const x of xs) b.warnCircle(x, 202, 15, '#b8c090')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0.2, 4.1, '#8a9078', 'mechball')
                ctx.fire(x + 6, -12, -0.3, 4.0, '#6e7860', 'mechball')
              }
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'berserkFan', cd: 46, initial: 20, windup: 14,
            start(b, player) {
              const a = b.part('armor')
              const px = b.facing < 0 ? a.x : a.x + a.w
              const py = a.y + 38
              const d = aimData(b, player, px, py, 7, 0.16, 3.8, '#d8e070')
              b.warnCone(px, py, d.a, 0.55, 200, '#b8c090')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 7, 0.16) }
          },
          {
            id: 'karstQuake', cd: 84, initial: 48, windup: 20,
            start(b, player) {
              const xs = [
                strikeX(b, player, 50, 220), strikeX(b, player, 90, 270),
                strikeX(b, player, 130, 310), strikeX(b, player, 160, 330)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#b8c090')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0, 4.4, '#8a9078', 'mechball')
            }
          }
        ]
      }
    ]
  },

  // ===== 第七关: 雪山 / WALL =====
  7: {
    name: 'WALL',
    shortName: 'WALL',
    themeColor: '#bfe8ff',
    introFrames: 38,
    arenaOffset: 270,
    score: 5000,
    build(finished, gun, x, y) {
      return [
        makePart('wall', 'Wall', x, y + 8, 96, 96, 1, 'wall', '#5a7a98', { countHp: false }),
        makePart('core0', '能量核', x + 38, y + 18, 20, 22, 9, 'core', '#8fe0ff'),
        makePart('core1', '能量核', x + 38, y + 44, 20, 24, 9, 'core', '#8fe0ff'),
        makePart('core2', '能量核', x + 38, y + 78, 20, 22, 9, 'core', '#8fe0ff')
      ]
    },
    phaseOf(b) {
      let dead = 0
      for (let i = 0; i < 3; i++) if (b.isDead('core' + i)) dead++
      return dead >= 2 ? 2 : dead >= 1 ? 1 : 0
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      const alive = []
      for (let i = 0; i < 3; i++) {
        const p = b.part('core' + i)
        if (p && p.hp > 0) alive.push(i)
      }
      if (alive.length === 0) return
      const cycle = 92 - phase * 10
      if (phase === 2) {
        for (const i of alive) {
          const p = b.part('core' + i)
          p.hidden = false
          p.vulnerable = true
        }
        return
      }
      const idx = alive[Math.floor(b.phase / cycle) % alive.length]
      for (const i of alive) {
        const p = b.part('core' + i)
        if (i !== idx) {
          p.hidden = true
        } else if (b.phase % cycle < cycle * 0.62) {
          p.hidden = false
          p.vulnerable = true
        } else {
          p.hidden = true
        }
      }
    },
    phases: [
      {
        attacks: [
          {
            id: 'iceBolt', cd: 58, initial: 34, windup: 16,
            start(b, player) {
              const px = b.spawnX + 48, py = b.spawnY + 46
              const d = aimData(b, player, px, py, 1, 0, 3.7, '#bfe8ff')
              b.warnLine(px, py, d.a, 180, '#bfe8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireAt(d.px, d.py, player, d.speed, d.color, 'normal') }
          },
          {
            id: 'avalanche', cd: 128, initial: 86, windup: 24,
            start(b, player) {
              const xs = [strikeX(b, player, 60, 250), strikeX(b, player, 100, 290), strikeX(b, player, 140, 320)]
              for (const x of xs) b.warnCircle(x, 202, 15, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0.2, 4.5, '#e8f8ff', 'normal')
                ctx.fire(x + 7, -12, -0.2, 4.2, '#bfe8ff', 'normal')
              }
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'iceFan', cd: 52, initial: 24, windup: 15,
            start(b, player) {
              const px = b.spawnX + 48, py = b.spawnY + 46
              const d = aimData(b, player, px, py, 3, 0.22, 3.8, '#bfe8ff')
              b.warnCone(px, py, d.a, 0.42, 180, '#bfe8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.22) }
          },
          {
            id: 'avalanche', cd: 104, initial: 56, windup: 22,
            start(b, player) {
              const xs = [
                strikeX(b, player, 50, 240), strikeX(b, player, 90, 280),
                strikeX(b, player, 130, 310), strikeX(b, player, 160, 330)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0.15, 4.7, '#e8f8ff', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'iceSpiral', cd: 40, initial: 20, windup: 13,
            start(b, player) {
              const px = b.spawnX + 48, py = b.spawnY + 46
              b.warnCircle(px, py, 36, '#bfe8ff')
              return { px, py, base: b.phase * 0.09 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 4; i++) {
                const a = d.base + i * (Math.PI / 2)
                ctx.fireAimed(d.px, d.py, a, 3.4, '#bfe8ff', 'normal')
              }
            }
          },
          {
            id: 'avalancheHeavy', cd: 82, initial: 48, windup: 20,
            start(b, player) {
              const xs = [
                strikeX(b, player, 40, 230), strikeX(b, player, 80, 270),
                strikeX(b, player, 120, 310), strikeX(b, player, 150, 330)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0, 5.0, '#e8f8ff', 'normal')
                ctx.fire(x + 6, -12, 0.3, 4.6, '#bfe8ff', 'normal')
              }
            }
          }
        ]
      }
    ]
  },

  // ===== 第八关前半: 北极圈 / 天王鬼龙神加瓦 =====
  '8a': {
    name: '天王鬼龙神加瓦',
    shortName: 'GAWA',
    themeColor: '#8fe8ff',
    introFrames: 44,
    arenaOffset: 280,
    score: 5000,
    build(finished, gun, x, y) {
      const podHp = bossHpStage8Pods(finished, gun)
      const mouthHp = bossHpStage8Mouth(finished, gun)
      const mainHp = bossHpStage8Main(finished, gun)
      return [
        makePart('podL', '荚舱', x + 4, y + 48, 22, 26, podHp, 'pod', '#5a9ab0'),
        makePart('podR', '荚舱', x + 74, y + 48, 22, 26, podHp, 'pod', '#5a9ab0'),
        makePart('mouth', '嘴部', x + 36, y + 66, 26, 22, mouthHp, 'mouth', COLORS.player),
        makePart('body', '本体', x + 28, y + 12, 44, 48, mainHp, 'eye', '#6bc8e8')
      ]
    },
    phaseOf(b) {
      if (!b.isDead('podL') || !b.isDead('podR')) return 0
      if (!b.isDead('mouth')) return 1
      return 2
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      if (phase === 0) {
        if (!b.isDead('podL')) b.part('podL').vulnerable = true
        if (!b.isDead('podR')) b.part('podR').vulnerable = true
      } else if (phase === 1) {
        b.part('mouth').vulnerable = true
      } else if (!b.isDead('body')) {
        b.part('body').vulnerable = true
      }
    },
    move(b) {
      const y = b.spawnY
      const body = b.part('body')
      if (body) body.y = y + 12 + Math.sin(b.phase * 0.05) * 4
      const pl = b.part('podL'), pr = b.part('podR')
      if (pl) pl.y = y + 48 + Math.sin(b.phase * 0.07) * 3
      if (pr) pr.y = y + 48 - Math.sin(b.phase * 0.07) * 3
    },
    phases: [
      {
        attacks: [
          {
            id: 'podOrbs', cd: 74, initial: 34, windup: 16,
            start(b, player) {
              const pts = []
              for (const id of ['podL', 'podR']) {
                const p = b.part(id)
                if (!p || !p.active) continue
                const px = p.x + 11, py = p.y + 13
                const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
                pts.push({ px, py, a })
                b.warnLine(px, py, a, 150, '#8fe8ff')
              }
              return { pts }
            },
            fire(b, player, ctx, d) {
              for (const s of d.pts) ctx.fireAimed(s.px, s.py, s.a, 3.3, '#8fe8ff', 'normal')
            }
          },
          {
            id: 'iceBreath', cd: 110, initial: 72, windup: 22,
            start(b, player) {
              const body = b.part('body')
              const px = body.x + 22, py = body.y + 36
              const d = aimData(b, player, px, py, 5, 0.22, 3.4, '#bfe8ff')
              b.warnCone(px, py, d.a, 0.5, 190, '#8fe8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 5, 0.22) }
          },
          {
            id: 'icicleRain', cd: 132, initial: 96, windup: 24,
            start(b, player) {
              const xs = [strikeX(b, player, 60, 260), strikeX(b, player, 100, 300)]
              for (const x of xs) b.warnCircle(x, 202, 14, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0.2, 4.6, '#e8f8ff', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'mouthSpit', cd: 56, initial: 24, windup: 15,
            start(b, player) {
              const m = b.part('mouth')
              const px = m.x + 13, py = m.y + 11
              const d = aimData(b, player, px, py, 3, 0.24, 3.5, COLORS.player)
              b.warnCone(px, py, d.a, 0.42, 170, COLORS.player)
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.24) }
          },
          {
            id: 'eyeBeam', cd: 92, initial: 58, windup: 18,
            start(b, player) {
              const body = b.part('body')
              const px = body.x + 22, py = body.y + 24
              const d = aimData(b, player, px, py, 1, 0, 3.8, '#8fe8ff')
              b.warnLine(px, py, d.a, 200, '#8fe8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireAt(d.px, d.py, player, d.speed, d.color, 'normal') }
          },
          {
            id: 'icicleRain', cd: 110, initial: 80, windup: 22,
            start(b, player) {
              const xs = [
                strikeX(b, player, 50, 250), strikeX(b, player, 90, 290), strikeX(b, player, 130, 320)
              ]
              for (const x of xs) b.warnCircle(x, 202, 15, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0, 4.8, '#e8f8ff', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'bodyRing', cd: 52, initial: 22, windup: 15,
            start(b, player) {
              const body = b.part('body')
              const px = body.x + 22, py = body.y + 24
              b.warnCircle(px, py, 40, '#bfe8ff')
              return { px, py, base: b.phase * 0.08 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 3; i++) {
                const a = d.base + i * (Math.PI * 2 / 3)
                ctx.fireAimed(d.px, d.py, a, 3.5, '#8fe8ff', 'normal')
              }
            }
          },
          {
            id: 'iceBreathFast', cd: 78, initial: 46, windup: 16,
            start(b, player) {
              const body = b.part('body')
              const px = body.x + 22, py = body.y + 36
              const d = aimData(b, player, px, py, 7, 0.18, 3.6, '#bfe8ff')
              b.warnCone(px, py, d.a, 0.6, 200, '#8fe8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 7, 0.18) }
          },
          {
            id: 'icicleStorm', cd: 100, initial: 70, windup: 22,
            start(b, player) {
              const xs = [
                strikeX(b, player, 40, 240), strikeX(b, player, 80, 280),
                strikeX(b, player, 120, 310), strikeX(b, player, 150, 330)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0.2, 5.0, '#e8f8ff', 'normal')
                ctx.fire(x + 6, -12, -0.2, 4.6, '#bfe8ff', 'normal')
              }
            }
          }
        ]
      }
    ]
  },

  // ===== 第八关后半: 北极圈 / 天王创魔心格美拉莫斯王 =====
  '8b': {
    name: '天王创魔心格美拉莫斯王',
    shortName: 'GEMERAMOS',
    themeColor: '#c8a8ff',
    introFrames: 46,
    arenaOffset: 300,
    score: 8000,
    build(finished, gun, x, y) {
      const podHp = bossHpStage8Pods(finished, gun)
      const mouthHp = bossHpStage8Mouth(finished, gun)
      const mainHp = bossHpStage8Main(finished, gun)
      return [
        makePart('mother', '左下母体', x + 2, y + 72, 30, 26, podHp, 'mother', '#5a4a8c', { vulnerable: true }),
        makePart('incubator', '孵化器', x + 62, y + 70, 30, 28, mouthHp, 'pod', '#8f78d8'),
        makePart('core', '创魔心', x + 32, y + 16, 38, 44, mainHp, 'core', '#c8a8ff')
      ]
    },
    phaseOf(b) {
      if (!b.isDead('mother')) return 0
      if (!b.isDead('incubator')) return 1
      return 2
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      if (phase === 0) b.part('mother').vulnerable = true
      else if (phase === 1) b.part('incubator').vulnerable = true
      else if (!b.isDead('core')) b.part('core').vulnerable = true
    },
    move(b) {
      const y = b.spawnY
      const core = b.part('core')
      if (core) core.y = y + 16 + Math.sin(b.phase * 0.05) * 4
      const inc = b.part('incubator')
      if (inc && inc.active) inc.y = y + 70 + Math.sin(b.phase * 0.07) * 3
    },
    afterUpdate(b, player, ctx, input) {
      // 孵化器存活时跳跃会引出把妖虫 (保留原版机制)
      if (b.isDead('incubator') || !ctx.spawnEnemy || !input || !input.jumpPressed || b.parasiteCooldown > 0) return
      b.parasiteCooldown = 60
      const p = b.part('incubator')
      ctx.spawnEnemy(p.x + 8, p.y + 18, 'soldier', { dir: -1, range: 80, fireInterval: 120, speed: 1.1 })
    },
    phases: [
      {
        attacks: [
          {
            id: 'motherOrbs', cd: 66, initial: 34, windup: 16,
            start(b, player) {
              const m = b.part('mother')
              const px = m.x + 15, py = m.y + 12
              const d = aimData(b, player, px, py, 3, 0.22, 3.3, '#a888ff')
              b.warnCone(px, py, d.a, 0.42, 170, '#c8a8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.22) }
          },
          {
            id: 'parasiteDrop', cd: 150, initial: 86, windup: 20,
            start(b, player) {
              const p = b.part('incubator')
              if (!p || !p.active) return { skip: true }
              b.warnCircle(p.x + 15, p.y + 20, 18, '#c8a8ff')
              return { x: p.x + 8, y: p.y + 18, skip: false }
            },
            fire(b, player, ctx, d) {
              if (d.skip || !ctx.spawnEnemy) return
              ctx.spawnEnemy(d.x, d.y, 'soldier', { dir: -1, range: 90, fireInterval: 110, speed: 1.2 })
            }
          },
          {
            id: 'iceFall', cd: 132, initial: 104, windup: 24,
            start(b, player) {
              const xs = [strikeX(b, player, 60, 260), strikeX(b, player, 110, 310)]
              for (const x of xs) b.warnCircle(x, 202, 14, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0.2, 4.6, '#d8f0ff', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'incubatorFan', cd: 56, initial: 24, windup: 15,
            start(b, player) {
              const p = b.part('incubator')
              const px = p.x + 15, py = p.y + 14
              const d = aimData(b, player, px, py, 5, 0.2, 3.4, '#c8a8ff')
              b.warnCone(px, py, d.a, 0.48, 180, '#c8a8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 5, 0.2) }
          },
          {
            id: 'coreDark', cd: 82, initial: 50, windup: 16,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 19, py = c.y + 22
              const d = aimData(b, player, px, py, 1, 0, 3.8, '#a888ff')
              b.warnLine(px, py, d.a, 200, '#c8a8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireAt(d.px, d.py, player, d.speed, d.color, 'normal') }
          },
          {
            id: 'iceFall', cd: 108, initial: 74, windup: 22,
            start(b, player) {
              const xs = [
                strikeX(b, player, 50, 250), strikeX(b, player, 90, 290), strikeX(b, player, 140, 320)
              ]
              for (const x of xs) b.warnCircle(x, 202, 15, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0, 4.8, '#d8f0ff', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'coreRing', cd: 46, initial: 20, windup: 14,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 19, py = c.y + 22
              b.warnCircle(px, py, 42, '#c8a8ff')
              return { px, py, base: b.phase * 0.08 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 4; i++) {
                const a = d.base + i * (Math.PI / 2)
                ctx.fireAimed(d.px, d.py, a, 3.5, '#c8a8ff', 'normal')
              }
            }
          },
          {
            id: 'coreFan', cd: 70, initial: 44, windup: 15,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 19, py = c.y + 22
              const d = aimData(b, player, px, py, 7, 0.18, 3.7, '#a888ff')
              b.warnCone(px, py, d.a, 0.6, 200, '#c8a8ff')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 7, 0.18) }
          },
          {
            id: 'iceStorm', cd: 92, initial: 64, windup: 20,
            start(b, player) {
              const xs = [
                strikeX(b, player, 40, 240), strikeX(b, player, 80, 280),
                strikeX(b, player, 120, 310), strikeX(b, player, 150, 330)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#bfe8ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0.2, 5.0, '#d8f0ff', 'normal')
                ctx.fire(x + 6, -12, -0.2, 4.6, '#c8a8ff', 'normal')
              }
            }
          }
        ]
      }
    ]
  },

  // ===== 第九关: 太空基地 / 轨道要塞 星环主机 =====
  9: {
    name: '轨道要塞 星环主机',
    shortName: 'ORBITAL',
    themeColor: '#28e8fc',
    introFrames: 46,
    arenaOffset: 290,
    score: 6000,
    build(finished, gun, x, y) {
      return [
        makePart('shieldL', '左护盾', x + 2, y + 28, 24, 42, 10, 'shield', '#3aa8d8'),
        makePart('shieldR', '右护盾', x + 70, y + 28, 24, 42, 10, 'shield', '#3aa8d8'),
        makePart('core', '星环核心', x + 32, y + 32, 32, 36, 16, 'core', '#28e8fc')
      ]
    },
    phaseOf(b) {
      if (!b.isDead('shieldL') || !b.isDead('shieldR')) return 0
      return b.hp <= b.maxHp * 0.5 ? 2 : 1
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      if (phase === 0) {
        if (!b.isDead('shieldL')) b.part('shieldL').vulnerable = true
        if (!b.isDead('shieldR')) b.part('shieldR').vulnerable = true
      } else if (!b.isDead('core')) {
        b.part('core').vulnerable = true
      }
    },
    move(b) {
      const x = b.spawnX, y = b.spawnY
      const sl = b.part('shieldL'), sr = b.part('shieldR'), core = b.part('core')
      if (sl) sl.y = y + 28 + Math.sin(b.phase * 0.07) * 5
      if (sr) sr.y = y + 28 - Math.sin(b.phase * 0.07) * 5
      if (core) core.y = y + 32 + Math.sin(b.phase * 0.05) * 3
    },
    phases: [
      {
        attacks: [
          {
            id: 'shieldOrbs', cd: 78, initial: 34, windup: 16,
            start(b, player) {
              const pts = []
              for (const id of ['shieldL', 'shieldR']) {
                const p = b.part(id)
                if (!p || !p.active) continue
                const px = p.x + 12, py = p.y + 20
                const a = Math.atan2(player.y + player.h / 2 - py, player.x + player.w / 2 - px)
                pts.push({ px, py, a })
                b.warnLine(px, py, a, 160, '#28e8fc')
              }
              return { pts }
            },
            fire(b, player, ctx, d) {
              for (const s of d.pts) ctx.fireAimed(s.px, s.py, s.a, 3.4, '#5cd8ff', 'normal')
            }
          },
          {
            id: 'coreRing', cd: 100, initial: 70, windup: 22,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 18
              b.warnCircle(px, py, 40, '#28e8fc')
              return { px, py, base: b.phase * 0.06 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 6; i++) {
                const a = d.base + i * (Math.PI / 3)
                ctx.fireAimed(d.px, d.py, a, 2.7, '#3ac8f0', 'normal')
              }
            }
          },
          {
            id: 'orbitalBeam', cd: 138, initial: 96, windup: 24,
            start(b, player) {
              const xs = [strikeX(b, player, 60, 260), strikeX(b, player, 110, 310)]
              for (const x of xs) b.warnCircle(x, 202, 15, '#bfe4ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0, 5.4, '#bfe4ff', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'coreFan', cd: 48, initial: 22, windup: 14,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 18
              const d = aimData(b, player, px, py, 3, 0.22, 3.8, '#5cd8ff')
              b.warnCone(px, py, d.a, 0.42, 180, '#28e8fc')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 3, 0.22) }
          },
          {
            id: 'coreRing', cd: 76, initial: 50, windup: 18,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 18
              b.warnCircle(px, py, 44, '#28e8fc')
              return { px, py, base: b.phase * 0.08 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 8; i++) {
                const a = d.base + i * (Math.PI / 4)
                ctx.fireAimed(d.px, d.py, a, 3.0, '#3ac8f0', 'normal')
              }
            }
          },
          {
            id: 'orbitalBeam', cd: 104, initial: 62, windup: 22,
            start(b, player) {
              const xs = [
                strikeX(b, player, 50, 250), strikeX(b, player, 95, 295), strikeX(b, player, 140, 320)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#bfe4ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0, 6.0, '#bfe4ff', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'plasmaSpiral', cd: 36, initial: 18, windup: 12,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 18
              b.warnCircle(px, py, 38, '#28e8fc')
              return { px, py, base: b.phase * 0.1 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 4; i++) {
                const a = d.base + i * (Math.PI / 2)
                ctx.fireAimed(d.px, d.py, a, 3.4, '#28e8fc', 'normal')
              }
            }
          },
          {
            id: 'coreFanFast', cd: 56, initial: 40, windup: 14,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 18
              const d = aimData(b, player, px, py, 5, 0.2, 4.0, '#5cd8ff')
              b.warnCone(px, py, d.a, 0.5, 200, '#28e8fc')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 5, 0.2) }
          },
          {
            id: 'orbitalStorm', cd: 86, initial: 58, windup: 20,
            start(b, player) {
              const xs = [
                strikeX(b, player, 40, 240), strikeX(b, player, 80, 280),
                strikeX(b, player, 120, 310), strikeX(b, player, 150, 330)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#bfe4ff')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0, 6.4, '#bfe4ff', 'normal')
                ctx.fire(x + 6, -12, 0.2, 5.8, '#5cd8ff', 'normal')
              }
            }
          }
        ]
      }
    ]
  },

  // ===== 第十关: 地下军事基地 / 地底要塞 重装钻地机甲 =====
  10: {
    name: '地底要塞 重装钻地机甲',
    shortName: 'BUNKER',
    themeColor: '#f4c838',
    introFrames: 48,
    arenaOffset: 300,
    score: 8000,
    build(finished, gun, x, y) {
      return [
        makePart('cannonL', '左臂炮', x + 2, y + 40, 24, 36, 12, 'drill', '#b87838'),
        makePart('cannonR', '右臂炮', x + 70, y + 40, 24, 36, 12, 'drill', '#b87838'),
        makePart('core', '动力核心', x + 32, y + 26, 32, 34, 18, 'core', '#f47828')
      ]
    },
    phaseOf(b) {
      if (!b.isDead('cannonL') || !b.isDead('cannonR')) return 0
      return b.hp <= b.maxHp * 0.5 ? 2 : 1
    },
    apply(b, phase) {
      for (const p of b.parts) p.vulnerable = false
      if (phase === 0) {
        if (!b.isDead('cannonL')) b.part('cannonL').vulnerable = true
        if (!b.isDead('cannonR')) b.part('cannonR').vulnerable = true
      } else if (!b.isDead('core')) {
        b.part('core').vulnerable = true
      }
    },
    move(b) {
      const y = b.spawnY
      const bob = Math.sin(b.phase * 0.06) * 4
      const cl = b.part('cannonL'), cr = b.part('cannonR'), core = b.part('core')
      if (cl) cl.y = y + 40 + bob
      if (cr) cr.y = y + 40 - bob
      if (core) core.y = y + 26 + Math.sin(b.phase * 0.05) * 3
    },
    phases: [
      {
        attacks: [
          {
            id: 'drillL', cd: 92, initial: 32, windup: 18,
            start(b, player) {
              const p = b.part('cannonL')
              if (!p || !p.active) return { skip: true }
              const px = p.x + (player.x < p.x ? 4 : p.w - 4), py = p.y + 12
              const d = aimData(b, player, px, py, 1, 0, 3.8, '#c8a060', 'mechball')
              b.warnLine(px, py, d.a, 170, '#f4c838')
              return { ...d, skip: false }
            },
            fire(b, player, ctx, d) {
              if (d.skip) return
              ctx.fireAt(d.px, d.py, player, 3.8, '#c8a060', 'mechball')
            }
          },
          {
            id: 'drillR', cd: 92, initial: 78, windup: 18,
            start(b, player) {
              const p = b.part('cannonR')
              if (!p || !p.active) return { skip: true }
              const px = p.x + (player.x < p.x ? 4 : p.w - 4), py = p.y + 12
              const d = aimData(b, player, px, py, 1, 0, 3.8, '#c8a060', 'mechball')
              b.warnLine(px, py, d.a, 150, '#ffb450')
              return { ...d, skip: false }
            },
            fire(b, player, ctx, d) {
              if (d.skip) return
              ctx.fireAt(d.px, d.py, player, 3.8, '#c8a060', 'mechball')
            }
          },
          {
            id: 'ceilingRock', cd: 130, initial: 96, windup: 24,
            start(b, player) {
              const xs = [strikeX(b, player, 70, 250), strikeX(b, player, 115, 300)]
              for (const x of xs) b.warnCircle(x, 202, 15, '#d8a040')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) ctx.fire(x - 3, -12, 0.25, 4.0, '#a88a5c', 'normal')
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'coreFan', cd: 48, initial: 22, windup: 14,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 17
              const d = aimData(b, player, px, py, 5, 0.2, 3.7, '#ff8c28')
              b.warnCone(px, py, d.a, 0.5, 190, '#f4c838')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 5, 0.2) }
          },
          {
            id: 'groundEmber', cd: 104, initial: 58, windup: 20,
            start(b, player) {
              const xs = [
                strikeX(b, player, 60, 250), strikeX(b, player, 105, 295), strikeX(b, player, 145, 320)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#d8a040')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0, 4.6, '#ff8c28', 'normal')
                ctx.fire(x + 5, -12, 0.2, 4.2, '#a88a5c', 'normal')
              }
            }
          }
        ]
      },
      {
        attacks: [
          {
            id: 'emberSpiral', cd: 36, initial: 18, windup: 12,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 17
              b.warnCircle(px, py, 38, '#f4c838')
              return { px, py, base: b.phase * 0.1 }
            },
            fire(b, player, ctx, d) {
              for (let i = 0; i < 4; i++) {
                const a = d.base + i * (Math.PI / 2)
                ctx.fireAimed(d.px, d.py, a, 3.5, '#ff8c28', 'normal')
              }
            }
          },
          {
            id: 'coreFanFast', cd: 54, initial: 40, windup: 14,
            start(b, player) {
              const c = b.part('core')
              const px = c.x + 16, py = c.y + 17
              const d = aimData(b, player, px, py, 7, 0.18, 3.9, '#ffd04a')
              b.warnCone(px, py, d.a, 0.56, 200, '#f4c838')
              return d
            },
            fire(b, player, ctx, d) { ctx.fireFan(d.px, d.py, d.a, d.speed, d.color, 'normal', 7, 0.18) }
          },
          {
            id: 'caveCollapse', cd: 84, initial: 56, windup: 20,
            start(b, player) {
              const xs = [
                strikeX(b, player, 40, 240), strikeX(b, player, 80, 280),
                strikeX(b, player, 120, 310), strikeX(b, player, 150, 330)
              ]
              for (const x of xs) b.warnCircle(x, 202, 16, '#d8a040')
              return { xs }
            },
            fire(b, player, ctx, d) {
              for (const x of d.xs) {
                ctx.fire(x - 3, -12, 0.2, 5.0, '#a88a5c', 'normal')
                ctx.fire(x + 6, -12, -0.2, 4.6, '#ff8c28', 'normal')
              }
            }
          }
        ]
      }
    ]
  }
}

export function getBossDef(stageId) {
  return DEFS[stageId] || DEFS[1]
}

export function getBossStageIds() {
  return Object.keys(DEFS)
}

export { DEFS as BOSS_DEFS }
