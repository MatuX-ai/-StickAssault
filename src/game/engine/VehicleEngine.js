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
  // 五轮调音踩过的坑与结论 (每一条都由实测数据支撑):
  //   1. **禁止 2kHz 以上宽带噪声** —— 那是电弧/电流的典型频段, 听感是"电流声";
  //      气流一律低通压到 1300Hz 以下。
  //   2. **噪声不要深度参与 chop 调制** —— 被深度斩波调制的宽带噪声会变成
  //      "周期性嘶-嘶脉冲", 听感仍是电流。噪声只做很浅的调制 (≤0.3)。
  //   3. **机械感来自中频共振体 (250~520Hz) 被拍击**, 不是来自低频, 也不是
  //      来自高频噪声 —— 低频段的包络起伏人耳几乎感知不到, 中频段才"有劲"。
  //   4. **节律速率要落在"能听出快慢"的范围** (5~15Hz): 太快 (>18Hz) 变成颤音,
  //      太慢 (<4Hz) 变成脉冲。
  //   5. **主体不能压在 20~120Hz** —— 手机小喇叭还原不了, 会变成"闷嗡"。
  //   6. **"嗡嗡"(蜂鸣)的真正根因: 纯振荡器本身就是极窄带源**。
  //      实测每层单独渲染的锐度: 正弦/三角 Q≈140~149dB, 锯齿 Q≈57~81dB,
  //      方波 Q≈81dB —— 全是尖锐的单频峰, 无论怎么失谐叠加仍是"几个单音高",
  //      听起来就是嗡嗡。
  //      => **必须让噪声成为主体, 纯音只做很轻的骨架**。
  //      真实机械声的粗糙感来自"持续气流噪声 + 瞬态冲击", 纯音只是体量感。
  //   7. **纯音层要用锯齿波** (富含谐波, 听感接近噪声), 不要用正弦/三角波
  //      (近乎纯音, 最尖锐)。
  //   8. **加频率抖动 (vibrato)** —— 真实机械的音高总在轻微波动, 静态纯音
  //      一旦叠合必然产生"锁定"的蜂鸣感; 抖动打破锁定 => 有颗粒感。
  //
  // 直升机: 旋翼 12Hz 叶片拍击 + 宽频下洗气流(主体) + 轻骨架
  helicopter: {
    dur: 1.0,
    chop: { rate: 12, depth: 0.86 },
    body: [
      // 骨架层: 锯齿波 (富含谐波), 音量克制
      { freq: 127, type: 'sawtooth', vol: 0.11, dirty: 0.55 },
      { freq: 173, type: 'sawtooth', vol: 0.08, dirty: 0.55 },
      { freq: 241, type: 'sawtooth', vol: 0.05, dirty: 0.55 },
      { freq: 349, type: 'sawtooth', vol: 0.03, dirty: 0.55, vibrato: 7, vibratoDepth: 0.014 }
    ],
    whine: [
      // 涡轮: 锯齿 (不用三角波, 三角波太纯太尖)
      { freq: 713, type: 'sawtooth', vol: 0.05, chopDepth: 0.15, dirty: 0.5 },
      { freq: 379, type: 'sawtooth', vol: 0.03, chopDepth: 0.15, dirty: 0.5 }
    ],
    noise: [
      // **主体**: 宽频下洗气流 + 旋翼湍流 (低通压住, 浅调制)
      { freq: 900, type: 'lowpass', vol: 0.34, chopDepth: 0.28 },
      { freq: 1400, type: 'lowpass', vol: 0.14, chopDepth: 0.28 },
      { freq: 420, type: 'lowpass', vol: 0.20, chopDepth: 0.28 }
    ],
    // 叶片拍击瞬态: 闷区, 避免电弧感
    slap: { freq: 950, q: 0.8, vol: 0.30, decay: 0.022 }
  },
  // 深潜艇: 螺旋桨 5Hz 慢涌 + 水体涌动(主体) + 声呐提示音
  submarine: {
    dur: 1.0,
    chop: { rate: 5, depth: 0.72 },
    body: [
      // 骨架: 锯齿波
      { freq: 83, type: 'sawtooth', vol: 0.11, dirty: 0.55 },
      { freq: 118, type: 'sawtooth', vol: 0.09, dirty: 0.55 },
      { freq: 191, type: 'sawtooth', vol: 0.05, dirty: 0.55 },
      { freq: 271, type: 'sawtooth', vol: 0.03, dirty: 0.55, vibrato: 4, vibratoDepth: 0.016 }
    ],
    whine: [
      { freq: 331, type: 'sawtooth', vol: 0.04, chopDepth: 0.18, dirty: 0.5 },
      { freq: 229, type: 'sawtooth', vol: 0.03, chopDepth: 0.18, dirty: 0.5 }
    ],
    noise: [
      // **主体**: 水体涌动 + 气泡
      { freq: 780, type: 'lowpass', vol: 0.30, chopDepth: 0.24 },
      { freq: 1200, type: 'lowpass', vol: 0.10, chopDepth: 0.24 },
      { freq: 380, type: 'lowpass', vol: 0.22, chopDepth: 0.24 }
    ],
    slap: { freq: 520, q: 1.0, vol: 0.20, decay: 0.05 },
    // 声呐 ping (水下识别度, 每次循环一次)
    ping: { freq: 1180, vol: 0.20, decay: 0.16, at: 0.5 }
  },
  // 步行战车: 柴油机 14Hz 活塞行程 + 排气轰鸣(主体) + 金属敲击
  walker: {
    dur: 1.0,
    chop: { rate: 14, depth: 0.88 },
    body: [
      // 骨架: 锯齿波 (柴油机的不规则 combustion)
      { freq: 139, type: 'sawtooth', vol: 0.12, dirty: 0.6 },
      { freq: 197, type: 'sawtooth', vol: 0.09, dirty: 0.6 },
      { freq: 291, type: 'sawtooth', vol: 0.05, dirty: 0.6 },
      { freq: 397, type: 'sawtooth', vol: 0.03, dirty: 0.6, vibrato: 9, vibratoDepth: 0.015 }
    ],
    whine: [
      { freq: 457, type: 'sawtooth', vol: 0.05, chopDepth: 0.22, dirty: 0.55 },
      { freq: 313, type: 'sawtooth', vol: 0.03, chopDepth: 0.22, dirty: 0.55 }
    ],
    noise: [
      // **主体**: 排气轰鸣 + 粗糙气流
      { freq: 1000, type: 'lowpass', vol: 0.30, chopDepth: 0.28 },
      { freq: 1600, type: 'lowpass', vol: 0.12, chopDepth: 0.28 },
      { freq: 520, type: 'lowpass', vol: 0.22, chopDepth: 0.28 }
    ],
    slap: { freq: 780, q: 0.9, vol: 0.30, decay: 0.02 }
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
