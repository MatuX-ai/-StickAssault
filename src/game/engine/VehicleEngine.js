// === 接应载具引擎声 (浏览器实时合成 + 小游戏离线预渲染共用) ===
//
// 为什么要独立成模块: 之前 Web 端用 LFO 调制、离线端只渲染持续音, 两端音色不一致,
// 且两者都把频谱重心压在 20~120Hz —— 手机小喇叭还原不了, 听感只剩"闷嗡"。
//
// 设计要点:
//   1. 频谱重心放在 150~2500Hz (手机可还原), 低频只占少量作"重量感";
//   2. 机械节律用"快起 + 指数衰减"的拍击包络 (chop), 而不是平滑正弦 —— 才有
//      活塞行程 / 叶片拍击的打击感; Web 端用 WaveShaper 还原同一条曲线;
//   3. 涡轮啸叫 / 螺旋桨空化 持续不随节律起伏, 作为三种载具的音色标识;
//   4. 三个载具节律速率与音色互相区分: 直升机 16Hz 快拍 / 潜艇 3Hz 慢涌+声呐 /
//      步行战车 11Hz 活塞;
//   5. 循环时长保证节律整周期数 (rate * dur 为整数), 循环接缝无相位断裂。

// 拍击包络衰减常数 (exp(-p * CHOP_DECAY)): 越大越"短促有打击感"
export const CHOP_DECAY = 5

// 相位 p∈[0,1) 处的节律增益 (1 = 无节律)
export function chopGain(phase, depth) {
  const p = phase - Math.floor(phase)
  return (1 - depth) + depth * Math.exp(-p * CHOP_DECAY)
}

// Web Audio WaveShaper 曲线: 输入 -1..1 的锯齿 LFO → 输出 chopGain 绝对值。
//
// 方向要点: 锯齿 LFO 在每个周期从 -1 跳到 +1 (瞬间上升) 再线性降到 -1,
// 而 WaveShaper 的输入 x 越大输出越大。要让"跳变点"对应拍击峰值,
// 曲线必须在 x=+1 端取 chopGain(0) (峰值), 在 x=-1 端取 chopGain(1) (谷值)。
// 即相位 p = (1 - x) / 2 —— 与离线端 chopGain(t * rate) 的相位定义一致。
export function buildChopCurve(depth, n = 1024) {
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1
    const p = (1 - x) / 2
    curve[i] = (1 - depth) + depth * Math.exp(-p * CHOP_DECAY)
  }
  return curve
}

export const VEHICLE_ENGINES = {
  // 救援直升机: 旋翼 5Hz 拍击 (真实叶片通过率) + 涡轮啸叫 + 高频下洗气流
  // 配比要点: 持续啸叫必须明显弱于受节律调制的引擎体, 否则会盖住机械节律,
  // 听感就变成"糊的持续嗡鸣"而不是"有节奏的引擎"
  helicopter: {
    dur: 1.0,
    chop: { rate: 5, depth: 0.86 },
    body: [
      { freq: 156, type: 'sawtooth', vol: 0.28 },
      { freq: 312, type: 'square', vol: 0.16 },
      { freq: 468, type: 'triangle', vol: 0.08 },
      { freq: 78, type: 'triangle', vol: 0.10 }
    ],
    whine: [
      // whineChop: 啸叫层参与节律的深度 (低于引擎体, 保留涡轮的持续感)
      { freq: 1420, type: 'sawtooth', vol: 0.19, chopDepth: 0.35 },
      { freq: 2130, type: 'sawtooth', vol: 0.09, chopDepth: 0.35 }
    ],
    noise: [
      { freq: 2700, type: 'bandpass', q: 0.7, vol: 0.30 },
      { freq: 900, type: 'lowpass', vol: 0.12 }
    ],
    // 叶片拍击瞬态 (离线端叠加, 让"啪"更突出)
    slap: { freq: 1150, q: 0.9, vol: 0.34, decay: 0.05 }
  },
  // 深潜艇: 螺旋桨 2Hz 慢涌 + 水中空化 + 声呐提示音
  // 潜艇靠"水下空化闷响 + 声呐 ping"识别, 主体放在 240~900Hz
  submarine: {
    dur: 1.0,
    chop: { rate: 2, depth: 0.74 },
    body: [
      { freq: 240, type: 'sawtooth', vol: 0.20 },
      { freq: 360, type: 'square', vol: 0.10 },
      { freq: 128, type: 'triangle', vol: 0.17 },
      { freq: 64, type: 'sine', vol: 0.15 }
    ],
    whine: [
      { freq: 460, type: 'triangle', vol: 0.13, chopDepth: 0.4 },
      { freq: 900, type: 'sine', vol: 0.09, chopDepth: 0.4 }
    ],
    noise: [
      { freq: 820, type: 'bandpass', q: 0.8, vol: 0.30 },
      { freq: 190, type: 'lowpass', vol: 0.13 }
    ],
    slap: { freq: 620, q: 1.1, vol: 0.16, decay: 0.08 },
    // 声呐 ping (水下识别度, 每次循环一次)
    ping: { freq: 1180, vol: 0.24, decay: 0.16, at: 0.5 }
  },
  // 步行战车: 柴油机 9Hz 活塞行程 + 排气管嘶声 + 金属敲击
  // 主体放在 176~352Hz (活塞), 620/1240Hz 为排气泛音
  walker: {
    dur: 1.0,
    chop: { rate: 9, depth: 0.90 },
    body: [
      { freq: 176, type: 'sawtooth', vol: 0.26 },
      { freq: 352, type: 'triangle', vol: 0.13 },
      { freq: 88, type: 'square', vol: 0.13 }
    ],
    whine: [
      { freq: 620, type: 'sawtooth', vol: 0.16, chopDepth: 0.3 },
      { freq: 1240, type: 'square', vol: 0.08, chopDepth: 0.3 }
    ],
    noise: [
      { freq: 2100, type: 'bandpass', q: 0.9, vol: 0.27 },
      { freq: 360, type: 'lowpass', vol: 0.15 }
    ],
    slap: { freq: 1500, q: 1.0, vol: 0.32, decay: 0.045 }
  }
}

// 接应载具类型 → 引擎音色 key
export const VEHICLE_ENGINE_BY_TYPE = {
  helicopter: 'helicopter',
  submarine: 'submarine',
  walker: 'walker'
}

// 软限幅 (Web 端 WaveShaper / 离线端逐样本共用同一条曲线):
// tanh 会把低电平也压平, 机械拍击的瞬态会被削掉 (波峰因数只剩 1.3),
// 这里改成"低电平完全线性, 只在 knee 之上渐近压缩到 1.0", 瞬态得以保留。
export const LIMIT_KNEE = 0.72
export function softLimit(x) {
  const a = Math.abs(x)
  if (a <= LIMIT_KNEE) return x
  const over = a - LIMIT_KNEE
  const y = LIMIT_KNEE + over / (1 + over / 0.28)
  return x < 0 ? -Math.min(y, 1) : Math.min(y, 1)
}

// Web Audio WaveShaper 曲线 (输入 -1..1 → softLimit)
export function buildLimitCurve(n = 2048) {
  const curve = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    curve[i] = softLimit((i / (n - 1)) * 2 - 1)
  }
  return curve
}
