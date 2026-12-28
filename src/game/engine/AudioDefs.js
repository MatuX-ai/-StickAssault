// 音频定义 (单一真源)
// ---------------------------------------------------------------------------
// 本文件被两条链路共用:
//   1. Audio.js        —— 浏览器端 Web Audio 实时合成 (AudioSystem.playVoice)
//   2. scripts/render-audio.mjs —— 离线预渲染为 WAV, 供小游戏端资源播放
//
// 共用同一份参数可避免"浏览器听得见、小游戏放不出来"或两者音色漂移。
//
// op 语义 (与 Audio.js 的原语一一对应):
//   sweep   { from, to, dur, type, vol }        → Audio.sweep(from,to,dur,type,vol)
//   tone    { freq, dur, type, vol, when }      → Audio.tone(freq,dur,type,vol,when)
//   sparkle { freq, dur, vol, when }            → Audio.sparkle(freq,dur,vol,when)
//                                                  (内部即 tone(type='triangle'))
//   noise   { dur, vol, filter }                → Audio.noise(dur,vol,filter)
//   notes   { notes[], dur, type, vol, step }   → 逐音符 tone(n, dur, type, vol, i*step)
//
// 增益包络 (两链路一致):
//   0.0001 → vol 用 0.01s 指数上升; vol → 0.0001 用剩余时长指数下降
//   噪声: vol → 0.0001 用整个时长指数下降, 前置一阶衰减白噪 + 低通

export const SFX_DEFS = {
  // 普通弹: 短促中频方波下滑 "啵"
  shoot: [
    { op: 'sweep', from: 880, to: 440, dur: 0.08, type: 'square', vol: 0.24 },
    { op: 'sparkle', freq: 1760, dur: 0.03, vol: 0.07 }
  ],
  // 机关枪: 极短高频方波脆响 "嗒"
  machineGun: [
    { op: 'tone', freq: 720, dur: 0.035, type: 'square', vol: 0.16 },
    { op: 'sparkle', freq: 2400, dur: 0.02, vol: 0.05 }
  ],
  // 散弹: 双层升调方波 "啪"
  spread: [
    { op: 'sweep', from: 620, to: 1150, dur: 0.09, type: 'square', vol: 0.22 },
    { op: 'tone', freq: 880, dur: 0.05, type: 'square', vol: 0.12, when: 0.02 },
    { op: 'sparkle', freq: 1500, dur: 0.04, vol: 0.08 }
  ],
  // 激光: 锯齿波急速下滑 "嘶——"
  laser: [
    { op: 'sweep', from: 1900, to: 260, dur: 0.13, type: 'sawtooth', vol: 0.22 },
    { op: 'tone', freq: 2400, dur: 0.05, type: 'square', vol: 0.09 },
    { op: 'sparkle', freq: 3600, dur: 0.04, vol: 0.07 }
  ],
  // 喷火: 低频三角波轰鸣 + 噪声气流
  fireball: [
    { op: 'sweep', from: 220, to: 420, dur: 0.16, type: 'triangle', vol: 0.24 },
    { op: 'noise', dur: 0.14, vol: 0.18, filter: 900 }
  ],
  // 闪光弹: 极高频正弦脆响 + 下行尾音
  flash: [
    { op: 'tone', freq: 2600, dur: 0.22, type: 'sine', vol: 0.28 },
    { op: 'tone', freq: 3300, dur: 0.16, type: 'sine', vol: 0.15, when: 0.03 },
    { op: 'sweep', from: 3200, to: 400, dur: 0.22, type: 'square', vol: 0.1 }
  ],
  // 跳跃: 上行扫频
  jump: [
    { op: 'sweep', from: 300, to: 760, dur: 0.18, type: 'square', vol: 0.22 }
  ],
  // 出入水: 噪声水花 + 下行正弦
  splash: [
    { op: 'noise', dur: 0.18, vol: 0.3, filter: 1200 },
    { op: 'sweep', from: 800, to: 200, dur: 0.15, type: 'sine', vol: 0.18 }
  ],
  // 命中: 短噪声
  hit: [
    { op: 'noise', dur: 0.12, vol: 0.3, filter: 800 }
  ],
  // 爆炸: 长噪声 + 低频锯齿
  explosion: [
    { op: 'noise', dur: 0.35, vol: 0.45, filter: 600 },
    { op: 'tone', freq: 120, dur: 0.35, type: 'sawtooth', vol: 0.2 }
  ],
  // 拾取: 四音上行琶音
  powerUp: [
    { op: 'notes', notes: [523, 659, 784, 1047], dur: 0.1, type: 'square', vol: 0.22, step: 0.08 }
  ],
  // 换弹: 两声咔哒
  swapWeapon: [
    { op: 'tone', freq: 700, dur: 0.05, type: 'square', vol: 0.18 },
    { op: 'tone', freq: 440, dur: 0.07, type: 'square', vol: 0.18, when: 0.06 }
  ],
  // 玩家死亡: 五音下行
  playerDie: [
    { op: 'notes', notes: [523, 440, 349, 262, 196], dur: 0.18, type: 'square', vol: 0.25, step: 0.14 }
  ],
  // 敌人死亡: 短噪声
  enemyDie: [
    { op: 'noise', dur: 0.18, vol: 0.28, filter: 900 }
  ]
}

// BGM 音序 (与 Audio.js 的 startMusic 内联定义保持一致)
export const MUSIC_DEF = {
  melody: [
    330, 330, 330, 392, 440, 392, 330, 294,
    262, 262, 294, 330, 330, 294, 294, 330,
    392, 392, 440, 494, 440, 392, 330, 294,
    330, 392, 330, 262, 262, 330, 294, 262
  ],
  bass: [131, 131, 165, 165, 196, 196, 165, 165],
  stepDur: 0.16,
  melodyType: 'triangle',
  melodyVol: 0.16,
  melodyDurFactor: 1.1,
  bassType: 'sine',
  bassVol: 0.2,
  bassDurFactor: 2,
  bassEvery: 4,
  drumEvery: 2,
  drumDur: 0.04,
  drumVol: 0.1,
  drumFilter: 400
}

// 音量基准 (与 Audio.js 的总线设置一致)
//   master gain = 0.35 (web.js createAudio)
//   sfxBus gain = 1.0, musicBus gain = 0.55
export const MIX = {
  master: 0.35,
  sfxBus: 1.0,
  musicBus: 0.55
}

// 音效名清单 (小游戏端需要逐个预渲染)
export const SFX_NAMES = Object.keys(SFX_DEFS)
