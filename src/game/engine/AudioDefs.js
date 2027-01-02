// 音频定义 (单一真源)
// ---------------------------------------------------------------------------
// 本文件被两条链路共用:
//   1. Audio.js        —— 浏览器端 Web Audio 实时合成 (AudioSystem.playVoice)
//   2. scripts/render-audio.mjs —— 离线预渲染为 WAV, 供小游戏端资源播放
//
// 共用同一份参数可避免"浏览器听得见、小游戏放不出来"或两者音色漂移。
// 音色取向: 自制 FC/2A03 风格 —— 短促脉冲波、三角波低音、低通噪声爆破，
// 不采样、不搬运任何既有游戏音频。
//
// op 语义 (与 Audio.js 的原语一一对应):
//   sweep   { from, to, dur, type, vol }        → Audio.sweep(from,to,dur,type,vol)
//   tone    { freq, dur, type, vol, when }      → Audio.tone(freq,dur,type,vol,when)
//   sparkle { freq, dur, vol, when }            → Audio.sparkle(freq,dur,vol,when)
//                                                  (内部即 tone(type='triangle'))
//   noise   { dur, vol, filter }                → Audio.noise(dur,vol,filter)
//   notes   { notes[], dur, type, vol, step }   → 逐音符 tone(n, dur, type, vol, i*step)
//
// 注意: sweep 与 noise 在 Audio.js 中不支持 when, 仅 tone/sparkle/notes 支持。
//
// 增益包络 (两链路一致):
//   0.0001 → vol 用 0.01s 指数上升; vol → 0.0001 用剩余时长指数下降
//   噪声: vol → 0.0001 用整个时长指数下降, 前置一阶衰减白噪 + 低通

export const SFX_DEFS = {
  // 普通弹: 高频急坠 "啪" + 低频冲击体 + 枪口爆裂噪声, 短促有力
  shoot: [
    { op: 'sweep', from: 1320, to: 330, dur: 0.06, type: 'square', vol: 0.42 },
    { op: 'sweep', from: 240, to: 82, dur: 0.10, type: 'square', vol: 0.46, when: 0.004 },
    { op: 'sparkle', freq: 2640, dur: 0.02, vol: 0.14 },
    { op: 'noise', dur: 0.035, vol: 0.32, filter: 2600 },
    { op: 'noise', dur: 0.06, vol: 0.24, filter: 1200, when: 0.035 }
  ],
  // 机关枪: 极短高频脉冲 + 低中频"咚" + 噪点, 连发不糊但更扎实
  machineGun: [
    { op: 'sweep', from: 1100, to: 480, dur: 0.032, type: 'square', vol: 0.36 },
    { op: 'sweep', from: 260, to: 105, dur: 0.055, type: 'square', vol: 0.30, when: 0.003 },
    { op: 'sparkle', freq: 2800, dur: 0.015, vol: 0.10 },
    { op: 'noise', dur: 0.03, vol: 0.26, filter: 2200 }
  ],
  // 散弹: 上行脉冲 + 低频冲击 + 宽厚低通噪声 + 高频爆裂层 "砰！"
  spread: [
    { op: 'sweep', from: 520, to: 1180, dur: 0.085, type: 'square', vol: 0.40 },
    { op: 'tone', freq: 660, dur: 0.06, type: 'square', vol: 0.28, when: 0.02 },
    { op: 'sweep', from: 200, to: 70, dur: 0.13, type: 'square', vol: 0.36, when: 0.01 },
    { op: 'noise', dur: 0.1, vol: 0.42, filter: 1400 },
    { op: 'noise', dur: 0.05, vol: 0.34, filter: 3200, filterType: 'highpass', when: 0.005 },
    { op: 'sparkle', freq: 1760, dur: 0.03, vol: 0.10 }
  ],
  // 激光: 高频锯齿急速下坠 + 高频嘶裂噪声 "咻——"
  laser: [
    { op: 'sweep', from: 2600, to: 220, dur: 0.16, type: 'sawtooth', vol: 0.42 },
    { op: 'tone', freq: 3200, dur: 0.04, type: 'square', vol: 0.18 },
    { op: 'sweep', from: 900, to: 160, dur: 0.14, type: 'sawtooth', vol: 0.22, when: 0.01 },
    { op: 'sparkle', freq: 4200, dur: 0.03, vol: 0.14 },
    { op: 'noise', dur: 0.14, vol: 0.24, filter: 4000, filterType: 'highpass' }
  ],
  // 喷火: 超低频三角波轰鸣 + 厚重气流噪声, 持续压迫感
  fireball: [
    { op: 'sweep', from: 70, to: 340, dur: 0.22, type: 'triangle', vol: 0.50 },
    { op: 'sweep', from: 55, to: 120, dur: 0.26, type: 'triangle', vol: 0.42, when: 0.02 },
    { op: 'noise', dur: 0.24, vol: 0.46, filter: 650 },
    { op: 'noise', dur: 0.14, vol: 0.30, filter: 1400, when: 0.04 }
  ],
  // 闪光弹: 高频正弦脆响 + 高八度泛音 + 下行脉冲尾音
  flash: [
    { op: 'tone', freq: 2800, dur: 0.18, type: 'sine', vol: 0.45 },
    { op: 'tone', freq: 3600, dur: 0.12, type: 'sine', vol: 0.28, when: 0.02 },
    { op: 'sparkle', freq: 5200, dur: 0.08, vol: 0.20 },
    { op: 'sweep', from: 3400, to: 300, dur: 0.18, type: 'square', vol: 0.14 }
  ],
  // 跳跃: 快速上行脉冲 "咻"
  jump: [
    { op: 'sweep', from: 360, to: 960, dur: 0.12, type: 'square', vol: 0.24 }
  ],
  // 投掷手雷: 短促金属抛掷声 (低通噪声 + 上行小跳音), 区别于枪声
  throwGrenade: [
    { op: 'noise', dur: 0.07, vol: 0.2, filter: 900 },
    { op: 'sweep', from: 520, to: 240, dur: 0.09, type: 'triangle', vol: 0.18 }
  ],
  // 出入水: 噪声水花 + 下行正弦
  splash: [
    { op: 'noise', dur: 0.16, vol: 0.32, filter: 1400 },
    { op: 'sweep', from: 960, to: 180, dur: 0.12, type: 'sine', vol: 0.16 }
  ],
  // 命中: 短促方波点 + 脆噪 "嗒"
  hit: [
    { op: 'noise', dur: 0.055, vol: 0.28, filter: 1100 },
    { op: 'tone', freq: 440, dur: 0.035, type: 'square', vol: 0.14 }
  ],
  // 爆炸: 以宽带高频爆裂为主体 (短促撕裂 + 中高频轰响 + 碎片噼啪), 低频只做短促冲击垫底,
  // 避免长段低频正弦下潜听起来像"放屁"。
  // 手雷/大型爆炸加强: 增加短促低频冲击波 (150→42Hz 正弦) + 更长轰鸣残响, 峰值拉满。
  explosion: [
    { op: 'noise', dur: 0.06, vol: 1.0, filter: 5200, filterType: 'highpass' },
    { op: 'noise', dur: 0.28, vol: 1.0, filter: 2800 },
    { op: 'sweep', from: 640, to: 72, dur: 0.20, type: 'square', vol: 0.80 },
    // 低频冲击波: 短促下潜的"轰"体感, 音量拉满
    { op: 'sweep', from: 150, to: 42, dur: 0.38, type: 'sine', vol: 1.0 },
    // 中频轰鸣 + 长尾回响
    { op: 'noise', dur: 0.56, vol: 0.92, filter: 1100, when: 0.02 },
    { op: 'sweep', from: 260, to: 58, dur: 0.30, type: 'triangle', vol: 0.65, when: 0.015 },
    // 碎片噼啪 + 低频残响
    { op: 'noise', dur: 0.34, vol: 0.52, filter: 3800, filterType: 'highpass', when: 0.08 },
    { op: 'noise', dur: 0.76, vol: 0.44, filter: 700, when: 0.16 }
  ],
  // 拾取: 急促五音上行琶音 (D 大调)
  powerUp: [
    { op: 'notes', notes: [587, 740, 880, 1175, 1480], dur: 0.06, type: 'square', vol: 0.24, step: 0.055 }
  ],
  // 换弹: 两声干脆咔哒
  swapWeapon: [
    { op: 'tone', freq: 880, dur: 0.035, type: 'square', vol: 0.18 },
    { op: 'tone', freq: 587, dur: 0.05, type: 'square', vol: 0.18, when: 0.045 }
  ],
  // 玩家死亡: 六音下行 (E 小调)
  playerDie: [
    { op: 'notes', notes: [659, 554, 440, 330, 247, 165], dur: 0.12, type: 'square', vol: 0.26, step: 0.1 }
  ],
  // 敌人被击毁: 脆亮爆裂噪 + 短促下行脉冲, 不用低沉方波 (原 300Hz 方波听着发闷像放屁)
  enemyDie: [
    { op: 'noise', dur: 0.09, vol: 0.50, filter: 2200 },
    { op: 'noise', dur: 0.06, vol: 0.36, filter: 4500, filterType: 'highpass', when: 0.01 },
    { op: 'sweep', from: 900, to: 200, dur: 0.11, type: 'square', vol: 0.36 }
  ],
  // 过关庆祝: 胜利号角琶音 (C 大调上行 + 高八度呼应) 叠加人群欢呼噪声
  levelClear: [
    { op: 'notes', notes: [523, 659, 784, 1047], dur: 0.14, type: 'square', vol: 0.32, step: 0.11 },
    { op: 'notes', notes: [659, 784, 988, 1319, 1568], dur: 0.16, type: 'triangle', vol: 0.26, step: 0.10, when: 0.42 },
    { op: 'sweep', from: 392, to: 1568, dur: 0.24, type: 'square', vol: 0.24, when: 0.02 },
    // 观众欢呼: 带通噪声 (齐声爆出 + 两声拖尾)
    { op: 'noise', dur: 0.95, vol: 0.46, filter: 1400, filterType: 'bandpass', q: 0.7, when: 0.06 },
    { op: 'noise', dur: 0.50, vol: 0.36, filter: 2400, filterType: 'bandpass', q: 1.5, when: 0.28 },
    { op: 'noise', dur: 0.80, vol: 0.40, filter: 1050, filterType: 'bandpass', q: 0.8, when: 0.62 }
  ],
  // 接应载具引擎/旋翼声 (小游戏端循环播放; 浏览器端由 Audio.startVehicle 实时合成同音色)
  // sustain: 循环资源用持续包络 (不做衰减), 避免每秒出现一次"掉音量"的脉冲;
  // 多层谐波 + 双层噪声让声浪厚重有压迫感 (与 VEHICLE_SPECS 对齐)
  vehicleHelicopter: [
    { op: 'sweep', from: 52, to: 54, dur: 0.9, type: 'triangle', vol: 0.55, sustain: true },
    { op: 'sweep', from: 104, to: 108, dur: 0.9, type: 'sawtooth', vol: 0.46, sustain: true },
    { op: 'sweep', from: 156, to: 160, dur: 0.9, type: 'square', vol: 0.22, sustain: true },
    { op: 'sweep', from: 300, to: 320, dur: 0.9, type: 'sawtooth', vol: 0.24, sustain: true },
    { op: 'noise', dur: 0.9, vol: 0.80, filter: 780, sustain: true },
    { op: 'noise', dur: 0.9, vol: 0.45, filter: 1650, filterType: 'bandpass', q: 0.7, sustain: true }
  ],
  vehicleSubmarine: [
    { op: 'sweep', from: 38, to: 41, dur: 1.0, type: 'sine', vol: 0.62, sustain: true },
    { op: 'sweep', from: 76, to: 80, dur: 1.0, type: 'sawtooth', vol: 0.46, sustain: true },
    { op: 'sweep', from: 114, to: 120, dur: 1.0, type: 'triangle', vol: 0.24, sustain: true },
    { op: 'sweep', from: 90, to: 96, dur: 1.0, type: 'triangle', vol: 0.30, sustain: true },
    { op: 'noise', dur: 1.0, vol: 0.66, filter: 260, sustain: true },
    { op: 'noise', dur: 1.0, vol: 0.42, filter: 720, sustain: true }
  ],
  vehicleWalker: [
    { op: 'sweep', from: 64, to: 68, dur: 0.9, type: 'square', vol: 0.50, sustain: true },
    { op: 'sweep', from: 128, to: 132, dur: 0.9, type: 'sawtooth', vol: 0.38, sustain: true },
    { op: 'sweep', from: 192, to: 198, dur: 0.9, type: 'triangle', vol: 0.18, sustain: true },
    { op: 'sweep', from: 150, to: 165, dur: 0.9, type: 'sawtooth', vol: 0.22, sustain: true },
    { op: 'noise', dur: 0.9, vol: 0.66, filter: 950, sustain: true },
    { op: 'noise', dur: 0.9, vol: 0.36, filter: 1850, filterType: 'bandpass', q: 0.8, sustain: true }
  ]
}

// BGM 音序 (原创 A 和声小调进行曲: 脉冲主旋律 + 三角波低音 + 噪声军鼓)
// 32 步 × 0.13s = 4.16s 整段循环, 短促断奏与导音 G# (415Hz) 营造推进感
// 战斗 BGM (E 弗里几亚调式: E-F 半音冲突制造紧张压迫感, 32 步循环)
//   - 主旋律: 锯齿波短促连打 + 八度跳进 (火爆冲锋感, 原为大调欢快方波)
//   - 低音:   八分音符推进 (每 2 步一次, 原每 4 步), E2/F2 半音拉扯
//   - 战鼓:   底鼓(低频扫频) + 军鼓(中频噪声) + 反拍踩镲(高频噪声) 三层
export const MUSIC_DEF = {
  melody: [
    330, 330, 349, 330, 392, 349, 330, 294,
    330, 330, 349, 330, 440, 392, 349, 330,
    494, 494, 523, 494, 587, 523, 494, 440,
    392, 440, 494, 523, 494, 440, 349, 330
  ],
  // 贝斯主音 E3/F3/G3/D3 (147-196Hz, 厚实甜区), 低八度由 drone 三角波托底
  bass: [
    165, 165, 175, 165, 165, 165, 175, 147,
    165, 165, 175, 165, 196, 175, 165, 147
  ],
  stepDur: 0.105,            // 由 0.13 提速到 0.105s, 更紧迫
  melodyType: 'sawtooth',    // 原 square -> 锯齿波更有冲劲
  melodyVol: 0.18,
  melodyDurFactor: 0.90,     // 更短促, 留出鼓点空隙
  // 主旋律低八度方波叠层: 厚度与饱满度 (方波 RMS 高于锯齿, 撑起火爆质感)
  harmonyType: 'square', harmonyDiv: 2, harmonyVol: 0.10,
  bassType: 'square',        // 方波贝斯: 基频强 (1.57x 锯齿) + 3f 低中频体量, 经典 FC 厚重贝斯
  bassVol: 0.26,        // 压低 BGM, 给枪声/爆炸让出动态空间
  bassDurFactor: 2.00,       // 延长至接近一整拍, 低音不断气
  bassEvery: 2, bassOffset: 1, // 原每 4 步 -> 每 2 步的反拍低音 (与底鼓错开, 不叠瞬态)
  // 底鼓: 低频扫频 (150 -> 48 Hz), 每 4 步一次
  kickEvery: 4, kickFrom: 150, kickTo: 58, kickDur: 0.10, kickVol: 0.22, kickType: 'triangle',
  // 军鼓: 中频噪声, 在反拍 (步 2, 6, 10...)
  snareEvery: 4, snareOffset: 2, snareDur: 0.11, snareVol: 0.14, snareFilter: 1800,
  // 踩镲: 高频短噪声, 每 2 步的反拍 (步 1, 3, 5...) 维持推进速度
  hatEvery: 2, hatOffset: 1, hatDur: 0.035, hatVol: 0.08, hatFilter: 6500,
  // 持续低频战争底噪: 每 8 步换一次根音 (E2-F2-E2-D2), 撑起紧张压迫感与平均响度
  droneEvery: 8, droneOffset: 2, droneNotes: [82, 87, 82, 73], droneType: 'triangle',
  droneVol: 0.16, droneDurFactor: 7.9,
  // 底噪方波叠层: 持续低中频厚度
  droneLayerType: 'square', droneLayerVol: 0.06
}

// 主角台词 (程序化共振峰合成, 纯代码无采样; 当前仅 web 端实时合成)
// 音节字段:
//   dur      时长(秒)
//   f0       [起, ...止] 基频折线(Hz), 决定声调 (三声降升 / 二声升 / 四声降 / 一声平)
//   formants 三条共振峰轨迹 [[时间比, Hz], ...], 对应 F1 / F2 / F3
//   vol      音节音量(默认 0.5)
//   burst    可选辅音噪声 { dur, freq, q, vol }
export const VOICE_DEFS = {
  // 开局从上方跳下: "我来啦！" (wǒ lái la)
  hereICome: [
    {
      dur: 0.15, f0: [210, 150, 235], vol: 0.8,
      formants: [
        [[0, 320], [0.35, 480], [1, 560]],
        [[0, 750], [0.35, 820], [1, 900]],
        [[0, 2300], [1, 2400]]
      ]
    },
    {
      dur: 0.22, f0: [190, 275], vol: 0.9,
      formants: [
        [[0, 400], [0.2, 730], [0.8, 450], [1, 320]],
        [[0, 1150], [0.2, 1150], [0.8, 1800], [1, 2150]],
        [[0, 2600], [1, 2900]]
      ],
      burst: { dur: 0.025, freq: 1400, q: 1.5, vol: 0.08 }
    },
    {
      dur: 0.15, f0: [215, 175], vol: 0.72,
      formants: [
        [[0, 420], [0.18, 730], [1, 700]],
        [[0, 1200], [0.18, 1150], [1, 1100]],
        [[0, 2600], [1, 2450]]
      ]
    }
  ],
  // 踩到地雷: "我去" (wǒ qù)
  oops: [
    {
      dur: 0.15, f0: [210, 150, 235], vol: 0.8,
      formants: [
        [[0, 320], [0.35, 480], [1, 560]],
        [[0, 750], [0.35, 820], [1, 900]],
        [[0, 2300], [1, 2400]]
      ]
    },
    {
      dur: 0.22, f0: [285, 150], vol: 0.92,
      formants: [
        [[0, 310], [1, 320]],
        [[0, 1800], [0.2, 1950], [1, 1850]],
        [[0, 2200], [1, 2250]]
      ],
      burst: { dur: 0.045, freq: 3400, q: 1.2, vol: 0.16 }
    }
  ],
  // 掉进沟里: "哎呀——" (āi yā——)
  aiya: [
    {
      dur: 0.2, f0: [250, 255], vol: 0.9,
      formants: [
        [[0, 760], [0.7, 550], [1, 320]],
        [[0, 1150], [0.7, 1600], [1, 2100]],
        [[0, 2450], [1, 2900]]
      ]
    },
    {
      dur: 0.55, f0: [255, 250, 205], vol: 0.92,
      formants: [
        [[0, 350], [0.15, 760], [1, 720]],
        [[0, 2100], [0.15, 1200], [1, 1150]],
        [[0, 2900], [0.15, 2450], [1, 2400]]
      ]
    }
  ],
  // 1UP 奖命: "哇哈，加命，加命" (wā hā jiā mìng jiā mìng)
  extraLife: [
    {
      dur: 0.11, f0: [265, 265], vol: 0.88,
      formants: [
        [[0, 320], [0.45, 700], [1, 760]],
        [[0, 720], [0.45, 1050], [1, 1200]],
        [[0, 2300], [1, 2450]]
      ]
    },
    {
      dur: 0.12, f0: [260, 255], vol: 0.9,
      formants: [
        [[0, 760], [1, 740]],
        [[0, 1200], [1, 1180]],
        [[0, 2450], [1, 2450]]
      ],
      burst: { dur: 0.035, freq: 1700, q: 1, vol: 0.12 }
    },
    {
      dur: 0.12, f0: [255, 255], vol: 0.88,
      formants: [
        [[0, 300], [0.45, 730], [1, 740]],
        [[0, 2200], [0.45, 1350], [1, 1200]],
        [[0, 2900], [1, 2450]]
      ],
      burst: { dur: 0.03, freq: 3200, q: 1.2, vol: 0.14 }
    },
    {
      dur: 0.17, f0: [275, 140], vol: 0.92,
      formants: [
        [[0, 280], [0.75, 300], [1, 350]],
        [[0, 2200], [0.7, 2050], [1, 1500]],
        [[0, 2900], [1, 2500]]
      ]
    },
    {
      dur: 0.11, f0: [255, 255], vol: 0.88,
      formants: [
        [[0, 300], [0.45, 730], [1, 740]],
        [[0, 2200], [0.45, 1350], [1, 1200]],
        [[0, 2900], [1, 2450]]
      ],
      burst: { dur: 0.03, freq: 3200, q: 1.2, vol: 0.14 }
    },
    {
      dur: 0.16, f0: [275, 140], vol: 0.92,
      formants: [
        [[0, 280], [0.75, 300], [1, 350]],
        [[0, 2200], [0.7, 2050], [1, 1500]],
        [[0, 2900], [1, 2500]]
      ]
    }
  ]
}

// 音量基准 (与 Audio.js 的总线设置一致)
//   master gain = 0.55 (web.js createAudio 初值, AudioSystem.init 以本值为准)
//   sfxBus gain = 1.0 (Web 端后级经 WaveShaper 软饱和限幅, 抬高 RMS 不爆音), musicBus gain = 1.0
//
// musicBus 从 0.55 提到 1.0: 原来 BGM 总输出峰值只有 0.046, 比枪声 (0.09)
// 还轻 2 倍, 实际听不见; 现在音乐与音效同总线音量, 由各声部 vol 自行平衡。
export const MIX = {
  master: 0.55,
  sfxBus: 1.0,
  musicBus: 1.0
}

// 音效整体增益 (只作用于一次性音效, 不影响 BGM / 台词; 浏览器实时合成与离线预渲染共用)
// master 提升到 0.55 后, 音效源电平再走 3.0x 经 WaveShaper 软饱和: 小信号原样放大,
// 大信号被削在满幅附近 —— 峰值不炸耳朵但 RMS 显著抬高, 枪声/爆炸才真正"响"。
export const SFX_BOOST = 3.0
export const SFX_BOOST_BY_NAME = { explosion: 1.7, machineGun: 1.0, shoot: 1.0 }

// 接应载具类型 → 音效资源名 (小游戏端循环资源; 浏览器端 Audio.startVehicle 按同一类型实时合成)
export const VEHICLE_SFX_NAMES = {
  helicopter: 'vehicleHelicopter',
  submarine: 'vehicleSubmarine',
  walker: 'vehicleWalker'
}

// 音效名清单 (小游戏端需要逐个预渲染)
export const SFX_NAMES = Object.keys(SFX_DEFS)
