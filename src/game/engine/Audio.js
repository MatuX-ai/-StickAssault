// 音效系统 - 使用 Web Audio API 程序化生成经典 8-bit 音效
// 上下文创建、resume、音序定时器由 platform 提供；合成逻辑保留在本类
//
// 总线结构 (音效 / 音乐分离, 避免 BGM 盖住武器音效):
//   sfxBus  ---> master ---> destination   武器/爆炸/拾取等一次性音效
//   musicBus --> master ---> destination   背景音乐 (可单独压低音量)
// 两者都接 master, 但各自独立增益, 便于分别调节。
//
// 音频参数统一来自 ./AudioDefs.js (与 scripts/render-audio.mjs 离线预渲染共用),
// 保证浏览器端实时合成与小游戏端资源播放音色一致。
//
// BGM 驱动方式 (平台无关):
//   - 浏览器端: 递归 setTimeout (backend.setTimer), 保持既有音序与时基
//   - 小游戏端: backend.setTimer 由平台层实现, 可退化为"帧驱动"模式
//   两种模式下 BGM 音序完全一致, 且平台层不支持定时器时会自动降级为静默。
import platform from '../../platform/index.js'
import { SFX_DEFS, MUSIC_DEF, MIX, VOICE_DEFS, SFX_BOOST, SFX_BOOST_BY_NAME, VEHICLE_SFX_NAMES } from './AudioDefs.js'

// 主角台词整体增益: 共振峰带通链 (Q 5~8) 只保留窄带能量, 原始输出峰值远低于枪声,
// 再经 master 0.35 衰减后几乎被 BGM/枪声淹没。这里在声源包络端统一提升,
// 让台词清晰高于音效与 BGM (峰值约 0.4~0.6, 不削波)。
const VOICE_GAIN = 1.6

// 音效增益系数 (SFX_BOOST / SFX_BOOST_BY_NAME) 统一在 AudioDefs.js 导出,
// 与离线预渲染脚本共用同一份参数, 避免两端增益漂移

// 接应载具循环声规格 (Web 实时合成)
// 音色定义与小游戏离线预渲染共用 VehicleEngine.js, 保证两端一致。
// 频谱重心放在 150~2500Hz (手机小喇叭可还原), 低频只占少量作重量感;
// 节律用"快起 + 指数衰减"的拍击包络 (WaveShaper), 而非平滑正弦。
import { VEHICLE_ENGINES, VEHICLE_ENGINE_BY_TYPE, buildChopCurve, buildLimitCurve } from './VehicleEngine.js'

// 载具声浪源级增益 (与 render-audio.mjs 的 VEHICLE_GAIN 保持一致)
const VEHICLE_GAIN = 2.6

export class AudioSystem {
  constructor() {
    this.backend = platform.createAudio()
    this.ctx = null
    this.master = null
    this.sfxBus = null
    this.musicBus = null
    this.enabled = true
    this.musicEnabled = true
    this.musicTimer = null
    this.musicStep = 0
    this.musicPaused = false
    this.musicPending = false // 浏览器自动播放策略未解锁时的待播标记
    platform.registerAudioBackend(this)
  }

  init() {
    if (this.ctx) return
    try {
      this.backend.init()
      this.ctx = this.backend.ctx
      this.master = this.backend.master
      if (this.ctx && this.master) {
        // master 增益以 MIX 为单一真源 (平台层的初值只是兜底, 避免两处定义漂移)
        if (this.master.gain) this.master.gain.value = MIX.master
        // 建立独立总线 (若平台未提供 master, 直接用 destination)
        const dest = this.master
        this.sfxBus = this.ctx.createGain()
        this.sfxBus.gain.value = MIX.sfxBus
        // 音效软饱和限幅 (浏览器支持 WaveShaper 时): 抬高 RMS 同时避免叠加瞬态硬削波
        if (typeof this.ctx.createWaveShaper === 'function') {
          const shaper = this.ctx.createWaveShaper()
          const n = 1024
          const curve = new Float32Array(n)
          for (let i = 0; i < n; i++) {
            const x = (i / (n - 1)) * 2 - 1
            curve[i] = Math.tanh(x * 1.6) / Math.tanh(1.6)
          }
          shaper.curve = curve
          shaper.oversample = '2x'
          this.sfxShaper = shaper
          this.sfxBus.connect(shaper)
          shaper.connect(dest)
        } else {
          this.sfxBus.connect(dest)
        }
        this.musicBus = this.ctx.createGain()
        this.musicBus.gain.value = MIX.musicBus // 音乐与音效同总线音量, 由各声部 vol 自行平衡
        this.musicBus.connect(dest)
      }
    } catch (e) {
      this.enabled = false
    }
  }

  resume() {
    this.backend.resume()
  }

  // 音效总线 (无 master 时退回 master)
  get sfxOut() {
    return this.sfxBus || this.master
  }

  // 音乐总线
  get musicOut() {
    return this.musicBus || this.master
  }

  // 在音效上叠加一层极轻的高频"亮点", 让武器音在 BGM 中更容易被听见
  // (BGM 走三角波/正弦, 音效走方波/锯齿, 叠加高频可进一步拉开辨识度)
  sparkle(freq, dur, vol, when = 0) {
    this.tone(freq, dur, 'triangle', vol, when, this.sfxOut)
  }

  // 快速起音 + 主体保持 + 线性衰减 (原 exponential 衰减在 30ms 内就掉到 -30dB, 听感又短又闷)
  applyPunchEnvelope(gainParam, vol, t, dur) {
    const attack = Math.min(0.004, dur * 0.25)
    gainParam.setValueAtTime(0.0001, t)
    gainParam.linearRampToValueAtTime(vol, t + attack)
    if (dur > attack * 2) gainParam.setValueAtTime(vol, t + dur * 0.38)
    gainParam.linearRampToValueAtTime(0.0001, t + dur)
  }

  // 通用方波音 (8-bit 风格)
  // bus: 输出目标 (默认音效总线); when: 延迟秒数
  tone(freq, dur, type = 'square', vol = 0.3, when = 0, bus = null) {
    if (!this.ctx || !this.enabled) return
    const t = this.ctx.currentTime + when
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t)
    this.applyPunchEnvelope(gain.gain, vol, t, dur)
    osc.connect(gain)
    gain.connect(bus || this.sfxOut)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  // 扫频音 (跳跃/激光); when: 延迟秒数
  sweep(from, to, dur, type = 'square', vol = 0.3, bus = null, when = 0) {
    if (!this.ctx || !this.enabled) return
    const t = this.ctx.currentTime + when
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur)
    this.applyPunchEnvelope(gain.gain, vol, t, dur)
    osc.connect(gain)
    gain.connect(bus || this.sfxOut)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  // 噪声 (爆炸/枪口爆裂); filterType: lowpass | highpass | bandpass, q: 滤波 Q 值
  noise(dur, vol = 0.4, filterFreq = 1000, bus = null, when = 0, filterType = 'lowpass', q = 1) {
    if (!this.ctx || !this.enabled) return
    const t = this.ctx.currentTime + when
    const bufferSize = Math.floor(this.ctx.sampleRate * dur)
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    // 原始白噪 (只在结尾 3ms 做防爆音淡出); 衰减完全交给增益包络, 避免"双重衰减"把噪声层吃掉
    const tail = Math.max(1, Math.floor(this.ctx.sampleRate * 0.003))
    for (let i = 0; i < bufferSize; i++) {
      const fade = bufferSize - i < tail ? (bufferSize - i) / tail : 1
      data[i] = (Math.random() * 2 - 1) * fade
    }
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    const filter = this.ctx.createBiquadFilter()
    filter.type = filterType
    filter.frequency.value = filterFreq
    if (filterType !== 'lowpass' && filter.Q) filter.Q.value = q
    const gain = this.ctx.createGain()
    // 快速起音 + 保持 25% 时长 + 线性衰减 (爆炸余震/枪口爆裂都能听完整)
    const attack = Math.min(0.0015, dur * 0.25)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.linearRampToValueAtTime(vol, t + attack)
    if (dur > attack * 3) gain.gain.setValueAtTime(vol, t + dur * 0.25)
    gain.gain.linearRampToValueAtTime(0.0001, t + dur)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(bus || this.sfxOut)
    src.start(t)
    src.stop(t + dur + 0.02)
  }

  // === 音效定义驱动 ===
  // 每个音效名对应 AudioDefs.SFX_DEFS 中的一条"发声计划", 由 playVoice 统一解释。
  // 两种运行模式:
  //   - 浏览器端 (ctx 存在): Web Audio 实时合成
  //   - 小游戏端 (ctx 为 null): 交由平台后端播放离线预渲染的 WAV 资源
  playVoice(name) {
    if (!this.ctx) {
      // 资源模式: 平台后端直接播放预渲染音频 (小程序无 Web Audio)
      if (typeof this.backend.playSfx === 'function') this.backend.playSfx(name)
      return
    }
    const plan = SFX_DEFS[name]
    if (!plan) return
    const boost = SFX_BOOST * (SFX_BOOST_BY_NAME[name] || 1)
    for (const step of plan) {
      const vol = (step.vol || 0) * boost
      switch (step.op) {
        case 'sweep':
          this.sweep(step.from, step.to, step.dur, step.type, vol, null, step.when || 0)
          break
        case 'tone':
          this.tone(step.freq, step.dur, step.type, vol, step.when || 0)
          break
        case 'sparkle':
          this.sparkle(step.freq, step.dur, vol, step.when || 0)
          break
        case 'noise':
          this.noise(step.dur, vol, step.filter, null, step.when || 0, step.filterType || 'lowpass', step.q || 1)
          break
        case 'notes':
          step.notes.forEach((f, i) => {
            this.tone(f, step.dur, step.type, vol, (step.when || 0) + i * step.step)
          })
          break
        default:
          break
      }
    }
  }

  // === 主角台词 (共振峰合成, 纯代码 8-bit 卡通语音) ===
  // 锯齿波作声源, 三条带通滤波器模拟元音共振峰 F1/F2/F3,
  // 基频折线表达汉语声调; 可选短噪声 burst 表达辅音。
  voiceSyllable(seg, when = 0) {
    if (!this.ctx || !this.enabled) return
    const t0 = this.ctx.currentTime + when
    const { dur, f0, formants, vol = 0.5, burst } = seg
    // 共振峰 Q 值适度放宽 (原 7/9/11 过窄, 能量太少听起来又小又尖)
    const q = [5, 6.5, 8.5]
    const weights = [1, 0.95, 0.5]

    const src = this.ctx.createOscillator()
    src.type = 'sawtooth'
    src.frequency.setValueAtTime(f0[0], t0)
    for (let i = 1; i < f0.length; i++) {
      src.frequency.linearRampToValueAtTime(f0[i], t0 + dur * i / (f0.length - 1))
    }

    const sum = this.ctx.createGain()
    sum.gain.value = 1
    formants.forEach((track, idx) => {
      const bp = this.ctx.createBiquadFilter()
      bp.type = 'bandpass'
      if (bp.Q) bp.Q.value = q[idx] || 8
      bp.frequency.setValueAtTime(track[0][1], t0 + track[0][0] * dur)
      for (let i = 1; i < track.length; i++) {
        bp.frequency.linearRampToValueAtTime(track[i][1], t0 + track[i][0] * dur)
      }
      const g = this.ctx.createGain()
      g.gain.value = weights[idx] || 0.2
      src.connect(bp)
      bp.connect(g)
      g.connect(sum)
    })

    // 低频本体直通路径: 给窄带共振峰补上胸腔厚度与响度, 台词更饱满
    const body = this.ctx.createBiquadFilter()
    body.type = 'lowpass'
    body.frequency.value = 1100
    const bodyG = this.ctx.createGain()
    bodyG.gain.value = 0.3
    src.connect(body)
    body.connect(bodyG)
    bodyG.connect(sum)

    const env = this.ctx.createGain()
    const attack = Math.min(0.015, dur * 0.15)
    const peak = Math.min(1.8, vol * VOICE_GAIN)
    env.gain.setValueAtTime(0.0001, t0)
    env.gain.linearRampToValueAtTime(peak, t0 + attack)
    env.gain.setValueAtTime(peak, t0 + dur * 0.8)
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    sum.connect(env)
    env.connect(this.sfxOut)
    src.start(t0)
    src.stop(t0 + dur + 0.02)

    if (burst) {
      const n = Math.floor(this.ctx.sampleRate * burst.dur)
      const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n)
      const bSrc = this.ctx.createBufferSource()
      bSrc.buffer = buf
      const bp = this.ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = burst.freq
      if (bp.Q) bp.Q.value = burst.q || 1.5
      const g = this.ctx.createGain()
      g.gain.value = burst.vol * 1.8
      bSrc.connect(bp)
      bp.connect(g)
      g.connect(this.sfxOut)
      bSrc.start(t0)
      bSrc.stop(t0 + burst.dur + 0.01)
    }
  }

  // 播放一句台词 (小游戏端 ctx 为 null 时静默, 仅 web 端实时合成)
  voice(name) {
    if (!this.ctx || !this.enabled) return
    const plan = VOICE_DEFS[name]
    if (!plan) return
    let at = 0
    for (const seg of plan) {
      this.voiceSyllable(seg, at)
      at += seg.dur
    }
  }

  // === 武器音效 ===
  // 每种武器使用**明显不同**的音色/音高走向, 便于在 BGM 上听出区分:
  //   散弹   S : 双层升调方波 "啪"
  //   激光   L : 高频锯齿波急速下滑 "嘶——"
  //   喷火   F : 低频三角波持续轰鸣 "呼"
  //   闪光弹 B : 极高频正弦脆响 + 混响尾巴 "叮！"
  //   machineGun() 供敌人士兵/青蛙兵使用, shoot() 供敌人炮台与章鱼使用
  shoot() { this.playVoice('shoot') }
  machineGun() { this.playVoice('machineGun') }
  spread() { this.playVoice('spread') }
  laser() { this.playVoice('laser') }
  fireball() { this.playVoice('fireball') }
  flash() { this.playVoice('flash') }
  jump() { this.playVoice('jump') }
  throwGrenade() { this.playVoice('throwGrenade') }
  splash() { this.playVoice('splash') }
  hit() { this.playVoice('hit') }
  explosion() { this.playVoice('explosion') }
  levelClear() { this.playVoice('levelClear') }
  powerUp() { this.playVoice('powerUp') }
  swapWeapon() { this.playVoice('swapWeapon') }
  playerDie() { this.playVoice('playerDie') }
  enemyDie() { this.playVoice('enemyDie') }

  // 简单背景音乐 (循环旋律, 经典进行曲风格)
  // 走独立的 musicBus, 与武器音效分轨
  //
  // 两种运行模式:
  //   - 浏览器端 (ctx 存在): 递归 setTimeout 音序 (browser 端时基精确)
  //   - 小游戏端 (ctx 为 null): 播放整段循环的 WAV 资源, loop=true, 不依赖定时器
  startMusic() {
    if (!this.musicEnabled) return
    if (!this.ctx) {
      // 资源模式: 平台后端播放循环 BGM 资源
      this.stopMusic()
      if (typeof this.backend.playMusic === 'function') this.backend.playMusic()
      return
    }
    // 浏览器自动播放策略: AudioContext 在首次用户手势前处于 suspended,
    // 此时不能提前排音序 (否则恢复时所有音符会在同一时刻叠加爆音)。
    // 标记为待播, 等上下文解锁后由 onAudioUnlocked() 起播。
    if (this.ctx.state === 'suspended') {
      this.musicPending = true
      return
    }
    this.stopMusic()
    const M = MUSIC_DEF
    const { melody, bass, stepDur } = M
    this.musicStep = 0

    const playStep = () => {
      if (!this.ctx || !this.musicEnabled) return
      const step = this.musicStep
      const i = step % melody.length
      // 主旋律: 锯齿波短促连打 (E 弗里几亚战斗 riff)
      this.tone(melody[i], stepDur * M.melodyDurFactor, M.melodyType,
        M.melodyVol, 0, this.musicOut)
      // 低八度方波叠层, 让 riff 更厚更有压迫感
      this.tone(melody[i] / M.harmonyDiv, stepDur * M.melodyDurFactor, M.harmonyType,
        M.harmonyVol, 0, this.musicOut)
      // 八分低音: 每 2 步一次, 三角波保持低沉推进
      if (step % M.bassEvery === M.bassOffset) {
        const b = bass[Math.floor(step / M.bassEvery) % bass.length]
        this.tone(b, stepDur * M.bassDurFactor, M.bassType,
          M.bassVol, 0, this.musicOut)


      }
      // 持续低频底噪: 每 8 步换根音, 撑起战争压迫感
      if (step % M.droneEvery === M.droneOffset) {
        const d = M.droneNotes[Math.floor(step / M.droneEvery) % M.droneNotes.length]
        this.tone(d, stepDur * M.droneDurFactor, M.droneType, M.droneVol, 0, this.musicOut)
        this.tone(d, stepDur * M.droneDurFactor, M.droneLayerType, M.droneLayerVol, 0, this.musicOut)
      }
      // 底鼓: 低频扫频, 每 4 步一次, 提供战争推进力
      if (step % M.kickEvery === 0) {
        this.sweep(M.kickFrom, M.kickTo, M.kickDur, M.kickType, M.kickVol, this.musicOut)
      }
      // 军鼓: 中频噪声, 打在反拍
      if (step % M.snareEvery === M.snareOffset) {
        this.noise(M.snareDur, M.snareVol, M.snareFilter, this.musicOut)
      }
      // 踩镲: 高频短噪声, 保持速度感与紧张度
      if (step % M.hatEvery === M.hatOffset) {
        this.noise(M.hatDur, M.hatVol, M.hatFilter, this.musicOut)
      }
      this.musicStep++
      this.musicTimer = this.backend.setTimer(playStep, stepDur * 1000)
    }
    playStep()
  }

  // 浏览器音频上下文解锁后由平台层回调: 若有待播 BGM 则立即起播
  onAudioUnlocked() {
    if (!this.musicPending) return
    this.musicPending = false
    if (!this.ctx) {
      if (this.musicEnabled && typeof this.backend.playMusic === 'function') this.backend.playMusic()
      return
    }
    this.startMusic()
  }

  stopMusic() {
    if (this.musicTimer) {
      this.backend.clearTimer(this.musicTimer)
      this.musicTimer = null
    }
    this.musicPending = false
    if (!this.ctx && typeof this.backend.stopMusic === 'function') this.backend.stopMusic()
    // 浏览器端 stopMusic 为"完全停止", 复位暂停标记
    if (this.ctx) this.musicPaused = false
  }

  // 后台暂停:
  //   - 浏览器端 (ctx 存在): 停掉定时器音序链并记住"应播"状态, 恢复时重新起播
  //   - 小游戏端 (ctx 为 null): 交由平台后端暂停音频上下文 (保留循环状态)
  //
  // 注意顺序: 必须先 stopMusic() (它会把 musicPaused 复位为"完全停止"语义),
  //           再置 musicPaused=true, 否则暂停标记会被 stopMusic 覆盖。
  pauseMusic() {
    if (!this.ctx) {
      if (typeof this.backend.pauseMusic === 'function') this.backend.pauseMusic()
      return
    }
    this.stopMusic()
    this.musicPaused = true
  }

  // 前台恢复 (统一入口: 暂停面板继续 / Enter 继续 / onShow 恢复)
  //
  // 三态安全:
  //   1. 已暂停待续播 (musicPaused=true) → 复位标记并重新起播
  //   2. 未播放但应起播 (无定时器且音乐开关开启) → 起播
  //   3. 已在播 (musicTimer 非空) → no-op, 不叠 BGM
  //
  // musicEnabled=false 时一律不启动 (音乐开关关闭后恢复不误起)。
  resumeMusic() {
    if (!this.ctx) {
      if (typeof this.backend.resumeMusic === 'function') this.backend.resumeMusic()
      return
    }
    if (!this.musicEnabled) return
    if (this.musicPaused) {
      this.musicPaused = false
      this.startMusic()
      return
    }
    if (!this.musicTimer) {
      this.startMusic()
    }
  }

  // === 接应载具引擎循环声 (过关接送: 大声接近 → 小声怠机 → 大声离开) ===
  // 音量由外部逐帧调用 setVehicleLevel(0..1) 平滑控制 (电平曲线由 Extraction 给出)。
  //   - 浏览器端: Web Audio 实时合成 (音色定义见 VehicleEngine.js)
  //   - 小游戏端: 平台后端播放预渲染循环 WAV, 直接改 InnerAudioContext.volume
  // 类型对应: helicopter 旋翼 / submarine 潜艇螺旋桨 / walker 步行战车活塞
  startVehicle(type) {
    this.stopVehicle()
    if (!this.enabled) return
    const key = VEHICLE_SFX_NAMES[type] ? type : 'helicopter'
    if (!this.ctx) {
      if (typeof this.backend.startVehicleLoop === 'function') {
        this.backend.startVehicleLoop(VEHICLE_SFX_NAMES[key])
      }
      return
    }
    // 音频未解锁时不预建循环 (解锁后由 Extraction 下一帧仍会继续调用 setVehicleLevel;
    // 但节点不存在则无声, 这里仍尝试建图, suspended 状态下起播也不会叠加爆音)
    try {
      const ctx = this.ctx
      const spec = VEHICLE_ENGINES[VEHICLE_ENGINE_BY_TYPE[key] || 'helicopter']
      const gain = ctx.createGain()
      gain.gain.value = 0
      // 源级增益与离线预渲染端一致 (render-audio.mjs 的 VEHICLE_GAIN)
      const srcGain = ctx.createGain()
      srcGain.gain.value = VEHICLE_GAIN
      // 直连 master (不走 sfxBus 的 WaveShaper): 载具声浪需要大动态 ——
      // 进场/离开时接近满幅轰鸣, 怠机时仍能明显降下来。
      // 末端自建 tanh 软饱和 (与离线预渲染端 drive + tanh 参数一致), 防止叠加爆音。
      const sat = (typeof ctx.createWaveShaper === 'function') ? ctx.createWaveShaper() : null
      if (sat) {
        sat.curve = buildLimitCurve()
        sat.oversample = '2x'
        gain.connect(srcGain)
        srcGain.connect(sat)
        sat.connect(this.master || this.sfxOut)
      } else {
        gain.connect(srcGain)
        srcGain.connect(this.master || this.sfxOut)
      }
      const oscs = []
      const sources = []
      const mkOsc = (freq, wave, vol, node) => {
        const o = ctx.createOscillator()
        o.type = wave
        o.frequency.value = freq
        const g = ctx.createGain()
        g.gain.value = vol
        o.connect(g)
        g.connect(node)
        o.start()
        oscs.push(o)
        return o
      }
      // 机械节律: 锯齿 LFO → WaveShaper 拍击包络 (快起 + 指数衰减)
      // 与离线预渲染端共用 buildChopCurve, 两端节律形状完全一致
      //
      // **关键: WaveShaper 必须串在"调制路径"上, 不能串在"音频信号路径"上。**
      //   正确: LFO → WaveShaper → chop.gain   (WaveShaper 输出的是"增益值")
      //   错误: 音频信号 → WaveShaper → ...      (WaveShaper 会把波形整流成
      //         0.17~0.29 的近似直流, 引擎声被压成一层听不见的嗡)
      const chop = ctx.createGain()
      chop.gain.value = 1
      if (typeof ctx.createWaveShaper === 'function') {
        const shaper = ctx.createWaveShaper()
        shaper.curve = buildChopCurve(spec.chop.depth)
        shaper.oversample = '2x'
        const lfo = ctx.createOscillator()
        lfo.type = 'sawtooth'
        lfo.frequency.value = spec.chop.rate
        const lfoGain = ctx.createGain()
        lfoGain.gain.value = 1
        lfo.connect(lfoGain)
        lfoGain.connect(shaper)
        shaper.connect(chop.gain)
        lfo.start()
        oscs.push(lfo)
      }
      chop.connect(gain)
      // 引擎体: 每层可用 chopDepth 指定节律深度, vibrato 指定频率抖动,
      // dirty 指定混入噪声的比例。
      //
      // dirty 最关键: 任何纯振荡器都是极窄带源 (实测单独渲染时
      // 正弦/三角 Q≈140~149dB, 锯齿 Q≈57~81dB), 叠加后仍是尖锐单音高
      // -> 人耳听到的是"嗡嗡"。混入噪声把峰填宽, 才有真实机械的粗糙感。
      // **每层必须用独立的噪声 buffer** —— 若多层共用同一个 buffer,
      // 它们的噪声完全相关, 叠加后反而会形成窄带成分 (实测浏览器端
      // 最大 bin 占比 10.67%, 而离线端每层独立随机源只有 0.37%)。
      const dirtyBuffers = []
      const newDirtyBuffer = () => {
        const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate || 44100), ctx.sampleRate || 44100)
        const dd = b.getChannelData(0)
        for (let i = 0; i < dd.length; i++) dd[i] = Math.random() * 2 - 1
        dirtyBuffers.push(b)
        return b
      }
      const mixDirty = (layer, target) => {
        if (!(layer.dirty > 0)) return
        const dsrc = ctx.createBufferSource()
        dsrc.buffer = newDirtyBuffer()
        dsrc.loop = true
        const dg = ctx.createGain()
        dg.gain.value = layer.vol * layer.dirty
        dsrc.connect(dg)
        dg.connect(target)
        dsrc.start()
        sources.push(dsrc)
      }
      for (const layer of spec.body) {
        const target = (layer.chopDepth === undefined || layer.chopDepth > 0) ? chop : gain
        let osc = null
        if (layer.vibrato) {
          osc = ctx.createOscillator()
          osc.type = layer.type
          osc.frequency.value = layer.freq
          const vLfo = ctx.createOscillator()
          vLfo.type = 'sine'
          vLfo.frequency.value = layer.vibrato
          const vGain = ctx.createGain()
          vGain.gain.value = layer.freq * (layer.vibratoDepth || 0.01)
          vLfo.connect(vGain)
          vGain.connect(osc.frequency)
          vLfo.start()
          oscs.push(vLfo)
        }
        if (osc) {
          const g = ctx.createGain()
          g.gain.value = layer.vol
          osc.connect(g)
          g.connect(target)
          osc.start()
          oscs.push(osc)
        } else {
          mkOsc(layer.freq, layer.type, layer.vol, target)
        }
        mixDirty(layer, target)
      }
      // 涡轮啸叫 / 空化声: 以较浅深度参与节律 (保留持续感, 但不掩盖机械拍击)
      for (const layer of spec.whine) {
        const wd = layer.chopDepth || 0
        if (wd <= 0) {
          mkOsc(layer.freq, layer.type, layer.vol, gain)
          mixDirty(layer, gain)
          continue
        }
        // 同样是"调制路径": LFO → WaveShaper → wchop.gain
        const wchop = ctx.createGain()
        wchop.gain.value = 1
        if (typeof ctx.createWaveShaper === 'function') {
          const wshaper = ctx.createWaveShaper()
          wshaper.curve = buildChopCurve(wd)
          wshaper.oversample = '2x'
          const wlfo = ctx.createOscillator()
          wlfo.type = 'sawtooth'
          wlfo.frequency.value = spec.chop.rate
          const wlfoGain = ctx.createGain()
          wlfoGain.gain.value = 1
          wlfo.connect(wlfoGain)
          wlfoGain.connect(wshaper)
          wshaper.connect(wchop.gain)
          wlfo.start()
          oscs.push(wlfo)
        }
        wchop.connect(gain)
        mkOsc(layer.freq, layer.type, layer.vol, wchop)
        mixDirty(layer, wchop)
      }
      // 循环气流/水流噪声
      // **默认不接 chop**: 被斩波调制的宽带噪声会变成"周期性嘶-嘶脉冲",
      // 听感是电流而不是气流。spec 显式声明 chop: true 才参与调制。
      // **每层独立 buffer**: 多层共用同一 buffer 时噪声完全相关, 叠加后会
      // 形成窄带成分 (实测浏览器端最大 bin 占比 12%, 独立后接近离线端 0.4%)。
      const sr = ctx.sampleRate || 44100
      for (const nl of spec.noise) {
        const buf = ctx.createBuffer(1, Math.floor(sr), sr)
        const data = buf.getChannelData(0)
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.loop = true
        const filter = ctx.createBiquadFilter()
        filter.type = nl.type || 'lowpass'
        filter.frequency.value = nl.freq
        if (nl.q && filter.Q) filter.Q.value = nl.q
        const nGain = ctx.createGain()
        nGain.gain.value = nl.vol
        src.connect(filter)
        filter.connect(nGain)
        nGain.connect(nl.chop === true ? chop : gain)
        src.start()
        sources.push(src)
      }
      // 叶片拍击瞬态 (短促带通噪声, 让"啪"更突出)
      if (spec.slap) {
        const sBuf = ctx.createBuffer(1, Math.floor(sr * 0.12), sr)
        const sData = sBuf.getChannelData(0)
        for (let i = 0; i < sData.length; i++) sData[i] = Math.random() * 2 - 1
        const sSrc = ctx.createBufferSource()
        sSrc.buffer = sBuf
        sSrc.loop = true
        const sFilter = ctx.createBiquadFilter()
        sFilter.type = 'bandpass'
        sFilter.frequency.value = spec.slap.freq
        if (sFilter.Q) sFilter.Q.value = spec.slap.q
        const sGain = ctx.createGain()
        sGain.gain.value = spec.slap.vol
        sSrc.connect(sFilter)
        sFilter.connect(sGain)
        sGain.connect(gain)
        sSrc.start()
        sources.push(sSrc)
      }
      this.vehicle = { key, gain, oscs, src: sources[0] || null, srcs: sources, level: 0 }
      // 初始音量为 0 (随后由 setVehicleLevel 平滑拉起)
    } catch (e) {
      this.vehicle = null
    }
  }

  setVehicleLevel(level = 1) {
    const v = Math.max(0, Math.min(1, level))
    if (!this.ctx) {
      if (typeof this.backend.setVehicleVolume === 'function') this.backend.setVehicleVolume(v)
      return
    }
    const veh = this.vehicle
    if (!veh) return
    try {
      const t = this.ctx.currentTime
      const param = veh.gain.gain
      const prev = veh.level * 0.9
      const next = Math.max(0.0001, v * 0.9)
      if (typeof param.setValueAtTime === 'function' && typeof param.linearRampToValueAtTime === 'function') {
        param.setValueAtTime(prev, t)
        param.linearRampToValueAtTime(next, t + 0.08)
        // 同时写 .value: 部分实现 (及测试 mock) 的 AudioParam 只在
        // setValueAtTime 时排期, 不立即反映到 .value 上 —— 只写排期的话
        // 增益会停留在建图时的 0, 载具全程静音。
        param.value = next
      } else {
        param.value = next
      }
    } catch (e) { /* 静默 */ }
    veh.level = v
  }

  stopVehicle() {
    if (!this.ctx) {
      if (typeof this.backend.stopVehicleLoop === 'function') this.backend.stopVehicleLoop()
      return
    }
    const veh = this.vehicle
    this.vehicle = null
    if (!veh) return
    try {
      veh.gain.gain.value = 0
      for (const o of veh.oscs) {
        try { o.stop() } catch (e) { /* 已停止 */ }
      }
      const srcs = veh.srcs || (veh.src ? [veh.src] : [])
      for (const s of srcs) {
        try { s.stop() } catch (e) { /* 已停止 */ }
      }
      try { veh.gain.disconnect && veh.gain.disconnect() } catch (e) { /* 忽略 */ }
    } catch (e) { /* 静默 */ }
  }

  toggleMusic() {
    this.musicEnabled = !this.musicEnabled
    if (this.musicEnabled) this.startMusic()
    else this.stopMusic()
    if (typeof this.backend.setMusicEnabled === 'function') {
      this.backend.setMusicEnabled(this.musicEnabled)
    }
    return this.musicEnabled
  }

  toggleSound() {
    this.enabled = !this.enabled
    if (!this.enabled) {
      this.stopMusic()
      this.stopVehicle()
    }
    if (typeof this.backend.setSoundEnabled === 'function') {
      this.backend.setSoundEnabled(this.enabled)
    }
    return this.enabled
  }
}
