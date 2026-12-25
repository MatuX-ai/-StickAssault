// 音效系统 - 使用 Web Audio API 程序化生成经典 8-bit 音效
// 上下文创建、resume、音序定时器由 platform 提供；合成逻辑保留在本类
//
// 总线结构 (音效 / 音乐分离, 避免 BGM 盖住武器音效):
//   sfxBus  ---> master ---> destination   武器/爆炸/拾取等一次性音效
//   musicBus --> master ---> destination   背景音乐 (可单独压低音量)
// 两者都接 master, 但各自独立增益, 便于分别调节。
import platform from '../../platform/index.js'

export class AudioSystem {
  constructor() {
    this.backend = platform.createAudio()
    this.ctx = null
    this.master = null
    this.sfxBus = null      // 音效总线
    this.musicBus = null    // 音乐总线
    this.enabled = true
    this.musicEnabled = true
    this.musicTimer = null
    this.musicStep = 0
    platform.registerAudioBackend(this)
  }

  init() {
    if (this.ctx) return
    try {
      this.backend.init()
      this.ctx = this.backend.ctx
      this.master = this.backend.master
      if (this.ctx && this.master) {
        // 建立独立总线 (若平台未提供 master, 直接用 destination)
        const dest = this.master
        this.sfxBus = this.ctx.createGain()
        this.sfxBus.gain.value = 1.0
        this.sfxBus.connect(dest)
        this.musicBus = this.ctx.createGain()
        this.musicBus.gain.value = 0.55   // BGM 压低, 保证音效清晰可辨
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

  // 通用方波音 (8-bit 风格)
  // bus: 输出目标 (默认音效总线); when: 延迟秒数
  tone(freq, dur, type = 'square', vol = 0.3, when = 0, bus = null) {
    if (!this.ctx || !this.enabled) return
    const t = this.ctx.currentTime + when
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    osc.connect(gain)
    gain.connect(bus || this.sfxOut)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  // 扫频音 (跳跃/激光)
  sweep(from, to, dur, type = 'square', vol = 0.3, bus = null) {
    if (!this.ctx || !this.enabled) return
    const t = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur)
    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    osc.connect(gain)
    gain.connect(bus || this.sfxOut)
    osc.start(t)
    osc.stop(t + dur + 0.02)
  }

  // 噪声 (爆炸)
  noise(dur, vol = 0.4, filterFreq = 1000, bus = null) {
    if (!this.ctx || !this.enabled) return
    const t = this.ctx.currentTime
    const bufferSize = Math.floor(this.ctx.sampleRate * dur)
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize)
    }
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = filterFreq
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(vol, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(bus || this.sfxOut)
    src.start(t)
    src.stop(t + dur + 0.02)
  }

  // === 武器音效 ===
  // 每种武器使用**明显不同**的音色/音高走向, 便于在 BGM 上听出区分:
  //   普通弹 N : 短促中频方波下滑 "啵"
  //   机关枪 M : 极短高频方波脆响 "嗒"
  //   散弹   S : 双层升调方波 "啪"
  //   激光   L : 高频锯齿波急速下滑 "嘶——"
  //   喷火   F : 低频三角波持续轰鸣 "呼"
  //   闪光弹 B : 极高频正弦脆响 + 混响尾巴 "叮！"

  shoot() {
    this.sweep(880, 440, 0.08, 'square', 0.24)
    this.sparkle(1760, 0.03, 0.07)
  }

  machineGun() {
    this.tone(720, 0.035, 'square', 0.16)
    this.sparkle(2400, 0.02, 0.05)
  }

  // 散弹: 两个错开的升调短音, 听感"啪"
  spread() {
    this.sweep(620, 1150, 0.09, 'square', 0.22)
    this.tone(880, 0.05, 'square', 0.12, 0.02)
    this.sparkle(1500, 0.04, 0.08)
  }

  // 激光: 锯齿波从极高频急速下滑, 尖锐"嘶"
  laser() {
    this.sweep(1900, 260, 0.13, 'sawtooth', 0.22)
    this.tone(2400, 0.05, 'square', 0.09)
    this.sparkle(3600, 0.04, 0.07)
  }

  // 喷火: 低频三角波轰鸣 + 噪声气流声
  fireball() {
    this.sweep(220, 420, 0.16, 'triangle', 0.24)
    this.noise(0.14, 0.18, 900)
  }

  // 闪光弹: 极高频正弦"叮" + 下行扫频尾音
  flash() {
    this.tone(2600, 0.22, 'sine', 0.28)
    this.tone(3300, 0.16, 'sine', 0.15, 0.03)
    this.sweep(3200, 400, 0.22, 'square', 0.1)
  }

  jump() { this.sweep(300, 760, 0.18, 'square', 0.22) }

  // 水花/潜水音效 (出入水时播放)
  splash() {
    this.noise(0.18, 0.3, 1200)
    this.sweep(800, 200, 0.15, 'sine', 0.18)
  }

  hit() { this.noise(0.12, 0.3, 800) }

  explosion() {
    this.noise(0.35, 0.45, 600)
    this.tone(120, 0.35, 'sawtooth', 0.2)
  }

  powerUp() {
    const notes = [523, 659, 784, 1047]
    notes.forEach((n, i) => this.tone(n, 0.1, 'square', 0.22, i * 0.08))
  }

  // 换弹音效 (咔哒两声)
  swapWeapon() {
    this.tone(700, 0.05, 'square', 0.18)
    this.tone(440, 0.07, 'square', 0.18, 0.06)
  }

  playerDie() {
    const notes = [523, 440, 349, 262, 196]
    notes.forEach((n, i) => this.tone(n, 0.18, 'square', 0.25, i * 0.14))
  }

  enemyDie() { this.noise(0.18, 0.28, 900) }

  // 简单背景音乐 (循环旋律, 经典进行曲风格)
  // 走独立的 musicBus, 音量压低, 不与武器音效抢频段
  startMusic() {
    if (!this.ctx || !this.musicEnabled) return
    this.stopMusic()
    // 旋律 (C大调进行曲风格)
    const melody = [
      330, 330, 330, 392, 440, 392, 330, 294,
      262, 262, 294, 330, 330, 294, 294, 330,
      392, 392, 440, 494, 440, 392, 330, 294,
      330, 392, 330, 262, 262, 330, 294, 262
    ]
    const bass = [131, 131, 165, 165, 196, 196, 165, 165]
    const stepDur = 0.16
    const bus = this.musicOut
    this.musicStep = 0

    const playStep = () => {
      if (!this.ctx || !this.musicEnabled) return
      const i = this.musicStep % melody.length
      const note = melody[i]
      // 旋律用三角波 (比方波柔和, 给武器音效留出辨识空间)
      this.tone(note, stepDur * 1.1, 'triangle', 0.16, 0, bus)
      // 低音每两拍 (正弦, 更低沉)
      if (this.musicStep % 4 === 0) {
        const b = bass[(this.musicStep / 4) % bass.length]
        this.tone(b, stepDur * 2, 'sine', 0.2, 0, bus)
      }
      // 鼓点 (噪声, 走音乐总线)
      if (this.musicStep % 2 === 0) this.noise(0.04, 0.1, 400, bus)
      this.musicStep++
      this.musicTimer = this.backend.setTimer(playStep, stepDur * 1000)
    }
    playStep()
  }

  stopMusic() {
    if (this.musicTimer) {
      this.backend.clearTimer(this.musicTimer)
      this.musicTimer = null
    }
  }

  toggleMusic() {
    this.musicEnabled = !this.musicEnabled
    if (this.musicEnabled) this.startMusic()
    else this.stopMusic()
    return this.musicEnabled
  }

  toggleSound() {
    this.enabled = !this.enabled
    if (!this.enabled) this.stopMusic()
    return this.enabled
  }
}
