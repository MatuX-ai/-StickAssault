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
  // === 接应载具引擎声 (音色真源) ===
  //
  // 踩过的坑与结论 (三轮调音):
  //   1. **禁止 2kHz 以上宽带噪声** —— 那是电弧/电流的典型频段, 听感就是"电流声";
  //      气流一律低通压到 1200Hz 以下。
  //   2. **噪声不要深度参与 chop 调制** —— 被斩波调制的宽带噪声会变成
  //      "周期性嘶-嘶脉冲", 听感仍是电流。噪声只做很浅的调制 (≤0.3)。
  //   3. **机械感来自中频共振体 (250~520Hz) 被拍击**, 不是来自低频, 也不是
  //      来自高频噪声 —— 低频段的包络起伏人耳几乎感知不到, 中频段才"有劲"。
  //   4. **节律速率要落在"能听出快慢"的范围** (5~15Hz): 太快 (>18Hz) 变成颤音,
  //      太慢 (<4Hz) 变成脉冲。
  //   5. **主体不能压在 20~120Hz** —— 手机小喇叭还原不了, 会变成"闷嗡"。
  //
  // 直升机: 旋翼 12Hz 叶片拍击 + 机体共振 + 柔和涡轮
  helicopter: {
    dur: 1.0,
    chop: { rate: 12, depth: 0.86 },
    body: [
      // 中频共振体 (受强节律调制 -> 叶片拍击的"有劲"起伏)
      { freq: 262, type: 'sawtooth', vol: 0.24 },
      { freq: 349, type: 'square', vol: 0.14 },
      { freq: 523, type: 'triangle', vol: 0.09 },
      // 低频重量感 (少量, 浅调制)
      { freq: 131, type: 'triangle', vol: 0.11, chopDepth: 0.35 }
    ],
    whine: [
      // 涡轮体: 三角波柔和, 浅调制 (避免尖锐锯齿带来的电流感)
      { freq: 784, type: 'triangle', vol: 0.10, chopDepth: 0.15 },
      { freq: 1046, type: 'triangle', vol: 0.05, chopDepth: 0.15 }
    ],
    noise: [
      // 下洗气流: 低通压住, 浅调制
      { freq: 700, type: 'lowpass', vol: 0.15, chopDepth: 0.25 },
      { freq: 1100, type: 'lowpass', vol: 0.04, chopDepth: 0.25 }
    ],
    // 叶片拍击瞬态: 闷区, 避免电弧感
    slap: { freq: 950, q: 0.8, vol: 0.24, decay: 0.022 }
  },
  // 深潜艇: 螺旋桨 5Hz 慢涌 + 船体共振 + 声呐提示音
  submarine: {
    dur: 1.0,
    chop: { rate: 5, depth: 0.72 },
    body: [
      // 潜艇走"水下低频涌动"路线 (与直升机的高频拍击明确区分)
      { freq: 147, type: 'sawtooth', vol: 0.17 },
      { freq: 220, type: 'triangle', vol: 0.14 },
      { freq: 294, type: 'square', vol: 0.10 },
      { freq: 74, type: 'sine', vol: 0.13 }
    ],
    whine: [
      // 水下空化 (中频, 比柴油机柔和、比直升机低沉)
      { freq: 370, type: 'triangle', vol: 0.09, chopDepth: 0.18 },
      { freq: 554, type: 'sine', vol: 0.05, chopDepth: 0.18 }
    ],
    noise: [
      { freq: 620, type: 'lowpass', vol: 0.15, chopDepth: 0.22 },
      { freq: 1050, type: 'lowpass', vol: 0.03, chopDepth: 0.22 }
    ],
    slap: { freq: 520, q: 1.0, vol: 0.18, decay: 0.05 },
    // 声呐 ping (水下识别度, 每次循环一次)
    ping: { freq: 1180, vol: 0.20, decay: 0.16, at: 0.5 }
  },
  // 步行战车: 柴油机 14Hz 活塞行程 + 排气轰鸣 + 金属敲击
  walker: {
    dur: 1.0,
    chop: { rate: 14, depth: 0.88 },
    body: [
      // 活塞中频体 (柴油机的"哒哒"感)
      { freq: 233, type: 'sawtooth', vol: 0.20 },
      { freq: 349, type: 'square', vol: 0.15 },
      { freq: 466, type: 'triangle', vol: 0.09 },
      { freq: 116, type: 'square', vol: 0.09, chopDepth: 0.35 }
    ],
    whine: [
      { freq: 660, type: 'triangle', vol: 0.09, chopDepth: 0.22 },
      { freq: 880, type: 'triangle', vol: 0.05, chopDepth: 0.22 }
    ],
    noise: [
      // 排气低频轰鸣 + 粗糙感
      { freq: 620, type: 'lowpass', vol: 0.17, chopDepth: 0.26 },
      { freq: 1000, type: 'lowpass', vol: 0.05, chopDepth: 0.26 }
    ],
    slap: { freq: 780, q: 0.9, vol: 0.28, decay: 0.02 }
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
