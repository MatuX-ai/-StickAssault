// 输入系统 - 统一处理键盘和触摸输入
import platform from '../../platform/index.js'

export class Input {
  constructor() {
    // 按键状态: left, right, up, down, jump, shoot, start, continue
    this.state = {
      left: false, right: false, up: false, down: false,
      jump: false, shoot: false, start: false,
      grenade: false,
      retry: false, menu: false,
      jumpPressed: false, shootPressed: false, startPressed: false,
      grenadePressed: false,
      retryPressed: false, menuPressed: false
    }
    this._prev = {}
    this._touchMap = {} // touchId -> action
    this._inputDisposer = null
    this.onPointer = null // Game 注入的 Canvas UI 指针回调
  }

  attach() {
    this._inputDisposer = platform.onInput((type, e) => {
      if (type === 'keydown') this._handleKey(e, true)
      else if (type === 'keyup') this._handleKey(e, false)
      else if (type === 'touch') {
        if (this.onPointer) this.onPointer(type, e)
      } else if (type === 'pointerdown' || type === 'pointerup' ||
                 type === 'pointermove' || type === 'pointercancel') {
        if (this.onPointer) this.onPointer(type, e)
      }
    })
  }

  detach() {
    platform.offInput(this._inputDisposer)
    this._inputDisposer = null
  }

  // 生命周期暂停时释放所有按键 (避免 onShow 后按键仍处于按下状态)
  releaseAll() {
    const s = this.state
    for (const key of ['left', 'right', 'up', 'down', 'jump', 'shoot', 'start', 'grenade', 'retry', 'menu']) {
      s[key] = false
    }
    for (const key of ['jumpPressed', 'shootPressed', 'startPressed', 'grenadePressed', 'retryPressed', 'menuPressed']) {
      s[key] = false
    }
    this._prev = {}
    this._touchMap = {}
  }

  _handleKey(e, val) {
    const k = e.key.toLowerCase()
    const s = this.state
    switch (k) {
      case 'arrowleft': case 'a': s.left = val; break
      case 'arrowright': case 'd': s.right = val; break
      case 'arrowup': case 'w': s.up = val; break
      case 'arrowdown': case 's': s.down = val; break
      case ' ': case 'z': case 'k': s.jump = val; break
      case 'x': case 'j': s.shoot = val; break
      case 'c': case 'v': s.grenade = val; break
      case 'r': s.retry = val; break
      case 'm': s.menu = val; break
      case 'enter': s.start = val; break
      default: break
    }
  }

  // 由触摸控制按钮调用
  setTouch(action, val) {
    if (this.state[action] === val) return
    this.state[action] = val
  }

  // 在每帧开始时调用, 计算边沿触发
  beginFrame() {
    const s = this.state
    const p = this._prev
    s.jumpPressed = s.jump && !p.jump
    s.shootPressed = s.shoot && !p.shoot
    s.startPressed = s.start && !p.start
    s.grenadePressed = s.grenade && !p.grenade
    s.retryPressed = s.retry && !p.retry
    s.menuPressed = s.menu && !p.menu
    p.jump = s.jump
    p.shoot = s.shoot
    p.start = s.start
    p.grenade = s.grenade
    p.retry = s.retry
    p.menu = s.menu
  }
}
