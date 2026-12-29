# 火柴突击 Web 版 (Stick Assault Web)

原创简笔画横版射击游戏，使用 Vue 3 + HTML5 Canvas 实现，还原 8-bit 像素画风与经典音效，支持 PC 键盘与手机触屏双端游玩。

## 特性

- **三关完整流程**：丛林基地 → 沙漠战场 → 水下深渊，每关有独立主题、地形与敌人
- **纯代码生成素材**：所有精灵图、瓦片、背景均由 Canvas 像素绘制函数生成，无外部图片依赖
- **程序化音效**：基于 Web Audio API 的 OscillatorNode + 噪声合成，还原 NES 风格射击/爆炸/BGM 音效，无外部音频文件
- **小游戏音频（阶段 3B）**：同一份音频定义离线预渲染为 WAV 随包发布，小游戏端走资源播放，浏览器端仍为实时合成
- **双端适配**：PC 端键盘操控，移动端虚拟方向键 + 动作按钮，自适应屏幕缩放
- **多武器系统**：普通(N)、机枪(M)、激光(L)、火焰(F)、散弹(S)，拾取替换当前武器、死亡退回 N；无手动切枪；同屏弹数上限 N=4 / M=6 / L=单束 / F=4 / S=10
- **八向瞄准与平台下穿**：地面/空中八向瞄准，空翻为蜷身 360° 翻滚（仅视觉）；站在浮空平台按 ↓+跳 可向下穿过
- **下蹲 / 卧倒两段式**：轻按 ↓ 下蹲，长按约 0.3 秒切换卧倒（贴地匍匐），松开立即恢复站立
- **混合移动机制**：第三关水下场景中，平台区域为标准跳跃，深水区自动切换为八方向游泳物理（浮力/水阻力/气泡粒子）
- **8 关与多部位 Boss**：对齐 FC/NES 原版 8 关，各关 Boss 具备弱点顺序/状态机，HP 按 `FINISHED`/`GUN` 公式动态计算，每帧最多 1 点伤害
- **检查点与续关**：每关含检查点，死亡从最近检查点复活并退回 N 弹；失败可续关 3 次（从检查点重开）
- **得分与最高分**：原版 7 档 1UP 阈值 20000 / 40000 / 80000 / 120000 / 150000 / 170000 / 200000（无命数封顶），最高分经 platform 存储并在结算画面展示

## 技术栈

| 层面 | 技术 |
|------|------|
| 前端框架 | Vue 3.4 (Composition API) |
| 构建工具 | Vite 5.2 |
| 渲染引擎 | HTML5 Canvas 2D（禁用图像平滑，保持像素感） |
| 音频系统 | Web Audio API（OscillatorNode / 噪声缓冲） |
| 物理碰撞 | AABB（Axis-Aligned Bounding Box）检测 |

## 项目结构

```
src/
├── App.vue                     # 根组件：浏览器画布宿主（缩放/旋转已下沉到 Canvas 层）
├── main.js                     # 浏览器入口（注册 web 平台适配器）
├── main.minigame.js            # 小游戏入口（无 Vue / 无 DOM）
├── platform/
│   ├── index.js                # 平台注册表：显式注册 + 选择当前平台
│   ├── web.js                  # 浏览器适配器：DOM / Web Audio / 存储 / 视图变换
│   ├── wechat.js               # 微信小游戏适配器：wx.* 核心接口 + InnerAudioContext 资源播放
│   ├── douyin.js               # 抖音小游戏适配器：tt.* 同构实现（⚠️ 未真机验证）
│   ├── ViewTransform.js        # 统一视图变换：逻辑 512x288 ↔ 屏幕（cover 缩放 + 竖屏旋转）
│   └── Query.js                # 轻量查询参数封装（各平台统一 get/has）
├── components/                 # 早期 Vue 组件（当前渲染链未引用，保留待清理）
└── game/
    ├── bootstrap.js            # 浏览器/小游戏共用的启动引导
    ├── constants.js            # 游戏常量（分辨率、物理参数、调色板、武器配置）
    ├── engine/
    │   ├── Game.js             # 游戏主循环：状态管理、实体更新、碰撞、渲染调度
    │   ├── Level.js            # 关卡管理：瓦片地图、碰撞查询、背景与水域渲染
    │   ├── Camera.js           # 摄像机：水平跟随玩家
    │   ├── Input.js            # 输入系统：键盘 + 触摸统一抽象
    │   ├── Audio.js            # 音效系统：程序化生成 8-bit 音效与 BGM
    │   ├── AudioDefs.js        # 音频定义单一真源（浏览器合成 + 离线预渲染共用）
    │   ├── CanvasUI.js         # Canvas 内 UI：菜单 / HUD / 覆盖层 / 虚拟按键 + 命中检测
    │   ├── PlayerRig.js        # 玩家 18 骨骼骨架：姿态工厂、两骨 IK、关节提取与渲染
    │   └── Sprites.js          # 像素绘制函数库（玩家、敌人、瓦片、背景、特效）
    ├── vendor/
    │   └── stickfigure-engine.mjs  # StickFigure-Animation-Engine v1.0.0 单文件 ESM（MIT）
    ├── entities/
    │   ├── Player.js           # 玩家：移动、跳跃、蹲伏、游泳、八方向瞄准、射击
    │   ├── Enemy.js            # 敌人：9 种类型 AI（步兵/炮台/机甲/青蛙兵/水雷/水母/鱼雷/章鱼/深海机甲）
    │   ├── Boss.js             # 多部位 Boss：8 关弱点状态机 + 原版 HP 公式 + 每帧 1 伤
    │   ├── Bullet.js           # 子弹：玩家与敌人子弹，多种类型与弹道
    │   ├── PowerUp.js          # 道具：武器升级 + 稀有 Falcon
    │   └── Explosion.js        # 爆炸特效
    └── levels/
        ├── level1.js           # 第一关 - 丛林（瓦片地图 + 敌人 + 道具配置）
        ├── level2.js           # 第二关 - 沙漠
        └── level3.js           # 第三关 - 水下（含 waterZones 深水区定义）

minigame/                       # 微信小游戏工程壳（game.js / game.json / project.config.json）
```

## 快速开始

### 环境要求

- Node.js >= 16
- npm >= 8

### 安装与运行

```bash
# 安装依赖
npm install

# 启动开发服务器 (默认 http://localhost:5173)
npm run dev

# 构建生产版本
npm run build

# 预览生产构建
npm run preview

# 构建微信小游戏包 (输出到 dist-minigame/)
npm run build:minigame

# 确定性快照校验 (240 帧, 与基线比对)
npm run snapshot

# 改造前后逐帧对比 (逻辑 + 绘制指令)
npm run snapshot:compare

# 微信小游戏平台适配器 mock 冒烟
npm run test:wechat

# 抖音小游戏平台适配器 mock 冒烟 (⚠️ 未真机验证)
npm run test:douyin

# 离线预渲染小游戏音频资源 (minigame/assets/audio/*.wav)
npm run audio:render

# 校验预渲染资源是否齐全 (不写文件)
npm run audio:check
```

## 操作说明

### PC 键盘

| 按键 | 功能 |
|------|------|
| ← → / A D | 左右移动 |
| ↑ / W | 向上 / 斜上瞄准（配合左右） |
| ↓ / S | 下蹲（长按切换卧倒）/ 空中向下瞄准；+ 跳跃可下穿浮空平台 |
| Z / 空格 | 跳跃 / 水中上浮 |
| X / J | 射击 |
| R | 失败时续关（从检查点重开，最多 3 次） |
| Enter | 暂停 / 继续 / 结算后重新开始 |

### 手机触屏

- 左下角虚拟方向键：移动 / 瞄准 / 蹲下
- 右下角动作按钮：跳跃 / 射击
- 顶部暂停按钮

### 水下关卡操作

进入深水区后自动切换为游泳模式：
- **左右键**：水平游动
- **跳跃键（Z/空格）**：上浮
- **下键（↓/S）**：下潜
- **组合方向**：八方向瞄准与移动（如 ↑+→ 为右上斜游）
- 无操作时受浮力影响缓慢上浮

## 关卡概览

| 关卡 | 主题 | 场景元素 | 敌人类型 | BOSS |
|------|------|----------|----------|------|
| 1 | 丛林 | 草地、木板平台、岩石、深渊坑 | 步兵、炮台 | 激震炮破坏者（先顶兵再炮最后门） |
| 2 | 沙漠 | 沙丘、仙人掌、油罐、金属平台、流沙坑 | 机甲兵、炮台 | 独炎眼加尔玛奇尔玛（先 4 能量核再独眼） |
| 3 | 水下 | 珊瑚礁、锈蚀金属、海藻平台、石柱、深海沟、深水区 | 青蛙兵、水雷、水母、鱼雷、章鱼炮台 | 阴兽魔神像格鲁梅迪斯（先触手再嘴） |
| 4 | 丛林遗迹 | 草地平台、岩石高地、深渊坑 | 步兵、炮台、机甲 | 分幻鬼格德姆加（幻影合并打核心开关） |
| 5 | 机械基地 | 沙丘、油罐、金属平台、流沙坑 | 机甲、炮台 | 重装甲扫讨车 + 格鲁塔夫（限时变色 / 悬浮隐身） |
| 6 | 要塞 | 草地平台、岩石高地 | 步兵、炮台、机甲 | 兜鬼巨神兵格鲁蒂亚（绕背，`64+8*GUN`） |
| 7 | 要塞内部 | 金属平台、流沙坑 | 机甲、炮台 | Wall（3 个能量核） |
| 8 | 天王鬼城 | 金属平台、岩石高地 | 机甲、炮台 | 加瓦（开墙）+ 格美拉莫斯王（先左下母体/孵化器） |

## 武器系统

| 代号 | 名称 | 特点 | 同屏弹数上限 |
|------|------|------|--------------|
| N | 普通弹 | 开局默认 / 死亡退回 | 4 |
| M | 机枪 | 射速更快 | 6 |
| L | 激光 | 沿瞄准方向瞬时穿透光束，遇地形截断，新光束取消旧光束 | 1 |
| F | 火焰 | 180° 扇形火焰，判定与绘制共用朝向与半角 | 4 |
| S | 散弹 | 三发对称散射 | 10 |
| X | Falcon | 极稀有清屏道具（第七关），对载具/机械与 Boss 仅 1 点伤害 | - |

拾取武器直接替换当前武器，死亡退回 N；无手动切枪。关卡切换保留当前武器。

## 伤害结算规则（对齐经典横版射击，FC/NES 风格）

| 规则 | 实现 |
|------|------|
| 每个敌人每帧最多受 1 点伤害 | `Enemy.takeHit(dmg, audio, frame)` 用 `lastHitFrame` 节流，同帧多弹只结算一次 |
| 单发激光 / 喷火对同一目标只结算一次 | `Bullet.hitOnce` 集合跨帧记录已命中目标，光束存活期不再重复扣血 |
| 新激光取消旧激光 | `Game` 发射回调中把既有 laser 标记 `dead`，只保留最新一道光束 |
| 普通弹一发一目标 | 命中即 `b.dead = true`，不穿透 |
| 敌人不向屏外玩家开火 | `ENEMY_FIRE_RANGE = 360`，各敌人开火条件附加水平距离上限 |
| Boss 每帧最多 1 伤 | `Boss.takeHit` 与 `Enemy.takeHit` 均按 `lastHitFrame` 节流；仅命中可击打弱点才占用该帧额度 |
| Boss HP 公式 | 第 6 关 `64+8*GUN`；第 8 关本体 `55+16*FINISHED+16*GUN`，嘴部 `4+2*FINISHED+GUN`，荚舱 `24+2*FINISHED+2*GUN` |
| 得分奖命阶梯 | `EXTRA_LIFE_THRESHOLDS = [20000, 40000, 80000, 120000, 150000, 170000, 200000]`，无命数封顶 |
| 敌人受击反馈 | `Enemy.hitFlash` 2 帧白色轮廓 + 提亮（仅视觉） |

Boss 按弱点状态机逐部位破坏，可击打部位带脉动描边；每关配置检查点，失败可续关 3 次。

关卡支持 `reinforcements` 配置：玩家推进到 `triggerX` 后在屏幕外刷出增援，用于填补空场跑图段，不改变关卡长度。

## 调试功能

通过 URL 查询参数快速测试（不在游戏界面中暴露）：

```bash
# 直接进入第二关
# http://localhost:5173/?level=2

# 直接进入第三关 + 无敌模式
# http://localhost:5173/?level=3&god=1
```

| 参数 | 说明 |
|------|------|
| `?level=N` | N=1..8，跳过菜单直接进入指定关卡 |
| `?god=1` | 无敌模式，玩家不受伤害，复活后仍保持 |
| `?p2=1` | 切换 2P 配色（蓝色实心剪影；默认 1P 红色实心剪影） |
| `?touch=1` | 强制显示 Canvas 虚拟按键（移动端默认按屏宽自动启用） |
| `?debug=1` | 暴露 `window.__stickAssault` 调试句柄（开发模式下始终暴露；`window.__contra` 保留为只读别名） |

浏览器控制台也可通过 `window.__stickAssault` 访问游戏实例进行调试
（例如 `__stickAssault.togglePlayerVariant()` 在红/蓝实心剪影间切换）。

小游戏端使用**同名启动参数**，通过 `wx.getLaunchOptionsSync().query` 获取（见 `minigame/README.md`）。

## Web 端部署（Vercel / 静态托管）

纯静态前端，无后端依赖，`npm run build` 产物在 `dist/`，可直接托管。

| 配置项 | 值 |
|--------|-----|
| Framework Preset | Vite |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Node 版本 | 任意（项目未固定 `engines`） |

- 路径全部相对化（`vite.config.js` 的 `base: './'`、manifest 与 Service Worker 均用 `./`），
  部署在域名根目录或子路径（如 `https://example.com/game/`）都能正常加载与离线缓存。
- Service Worker 采用「网络优先 + 缓存兜底」，缓存名见 `public/sw.js` 的 `CACHE_NAME`。
  **发布新版本时递增该值**（当前 `stick-assault-v3`），否则旧缓存会继续供应旧 JS，
  表现为「代码已更新但页面行为没变」。
- PWA 资源：`public/manifest.json`、`public/sw.js`、`public/icon-192.png`。

## 视图变换（阶段 3A）

游戏内部统一使用 **512×288 逻辑坐标**，与屏幕的换算集中在 `src/platform/ViewTransform.js`：

| 场景 | 规则 |
|------|------|
| 横屏 | cover 缩放 `scale = max(w/512, h/288)`，居中 |
| 竖屏 | 画面顺时针旋转 90°，`scale = max(w/288, h/512)`，`screenX = offsetX - logicalY*scale`，`screenY = offsetY + logicalX*scale` |

- 渲染：`platform.beginFrame()` 在每帧绘制前写入 `ctx.setTransform(...)`，**绘制代码始终按逻辑坐标书写**
- 指针：触摸/鼠标坐标经同一个 `ViewTransform.toLogical()` 反向映射回 512×288，虚拟按键命中与横屏一致
- 浏览器端画布后备存储为 **屏幕尺寸 × devicePixelRatio**，画面原生分辨率渲染（不再靠 CSS 放大 512×288）
- 竖屏旋转完全由 Canvas 变换实现，`App.vue` 不再使用 CSS `rotate(90deg)`，避免双重缩放

## 玩家视觉升级（18 骨骼引擎）

玩家角色已从**手绘关节**换成 [StickFigure-Animation-Engine](https://github.com/GmasterPo/StickFigure-Animation-Engine)
的 18 骨 `stick-humanoid` 骨架渲染。引擎以**单文件 ESM** 形式引入
（`src/vendor/stickfigure-engine.mjs`，MIT，零依赖，不进 `node_modules`），
详见 [`src/vendor/README.md`](src/vendor/README.md)。

### 接入方式与体积影响

| 项 | 值 |
| --- | --- |
| 引入方式 | vendor 单文件 ESM（`src/vendor/stickfigure-engine.mjs`），**不 npm 安装** |
| vendor 原始体积 | 85,108 B（gzip 23,199 B） |
| 引擎仓库原始体积 | 82,677 B |
| 生产包 JS（改造前 → 返工后） | 147,027 B → 161,340 B（**+14.3 kB**，gzip 48,696 B → 54,040 B，+5.3 kB） |

> 引擎文件里有 100 个导出符号，但本项目只引用骨架 / 姿态 / 数学几个；
> Vite 的 tree-shaking 把 SVG 渲染器、精灵图集、状态机、文件 I/O 等未引用代码
> 从生产构建里剔除了，所以净增约 11 kB 而不是 82 kB。

### 骨架与比例

玩家角色使用**自定义的侧视骨架**（`SIDE_SKELETON`，基于引擎 `Skeleton` 类的前向运动学），
而不是引擎默认的 `stick-humanoid` —— 后者对侧视 2D 有三个硬伤：

1. 两条腿的 `thigh` 都挂在 `root` 且**无 offset** → 双腿同点伸出，屈膝只能"圆规摆动"；
2. `thigh rest = 90` + `shin rest = 0` → 小腿恒与大腿同向，向前弯膝必出反向关节（Z 字）；
3. 默认骨架是 112 单位世界尺度，与本项目 44px 视觉尺寸不匹配。

自定义骨架的约定：

- **像素单位**，面朝 `+x`，`y` 向下；
- 姿态一律用**绝对角度**表达（`上 = -90°`、`下 = +90°`、`前 = 0°`）；
- 小腿角 = 大腿角 + **正的**弯曲角 → 膝盖**只可能向前弯**，物理上排除反向关节；
- 双髋锚点分开 `±1px`；纯色实心剪影下远近肢体同色不透明，交叠处自然融合。

| 项 | 数值 |
| --- | --- |
| 站立视觉高 | 44.2px（目标 44） |
| 实心头半径 | 5.8px（目标 5.2–6.4） |
| 颈 → 髋 | 15.5px（目标 14–15） |
| 腿长 | 22.9px（目标 22–23） |
| 髋部左右锚点间距 | 2.0px（目标 1–2） |
| 肢体粗管宽 | 6.6px（目标 6.0–7.2，约身高 15%） |
| 上臂 / 前臂 | 11px / 11px（保证肘部能弯，不变成直棍） |

### 姿态映射

| 游戏状态 | 表现 |
| --- | --- |
| `stand` | 微屈膝（前 10° / 后 12°）、双脚分开 6px、肩微不对称、站姿稳定（漂移 0.0000px） |
| `run` | 躯干大幅前倾 **29°–35°**、垂直弹跳 **3.59px**、四段式冲刺步态（落地微屈 → 下压 → 蹬地后伸 → 提膝前摆 → 前伸落地）、两膝高差最大 **7.96px**、双脚前后跨距最大 **36.07px**、肩部相位弹动 **4.42px**、双手持枪且副臂仅随步频做小幅对侧弹性 |
| `jump` | **蜷身**：骨盆前翻、双膝收到胸前（膝弯曲 141°–145°）、躯干前弓、头颈低垂，身体收成紧凑团（包围盒约 28×26px） |
| `crouch` | **深蹲**：躯干保持直立微前倾、髋部下沉、双腿深折（膝弯曲 120°）、脚掌平贴地面、头在髋正上方，视觉高 **28.0px = 站立的 63%** |
| `prone` | **卧倒（匍匐）**：躯干贴地略抬、头朝前、双臂向前下方撑地扶枪、双腿屈膝后拖，视觉高 **15.5px = 站立的 35%**；碰撞盒 14×10 |
| `die` | 绕髋逆时针 90° **向后**倒地，四肢随 `deathTimer` 张开 + 淡出，保留倒下过程 |
| 8 向瞄准 | 手臂 IK 指向对应角度，躯干同步微调，手臂不穿头 |

> **蹲 / 卧倒 两段式**：轻按 `↓` 为下蹲（碰撞盒 14×14），继续按住 18 帧（约 0.3 秒）切换为卧倒（碰撞盒 14×10），
> 松开 `↓` 立刻恢复站立。卧倒时不能移动、不能跳跃，且只能水平瞄准（身体贴地无法举枪向上）。

> **水平速度与跳距**：`PLAYER_SPEED = 2.1 px/帧`（地面 / 空中同速、每帧直接赋值无加速度），
> `JUMP_POWER = 8.2`、`GRAVITY = 0.5` → 32 帧滞空、跳距约 **67px（4.2 格）**；
> 跨越各关 3 格（48px）致命沟后仍有约 **19px（1 格）** 落地余量。

### 空翻（360° 蜷身翻滚）

- 起跳后身体**整体绕自身包围盒中心**旋转，`FLIP_SPEED = 2π/31 ≈ 0.2027 rad/帧`，
  32 帧滞空内**正好转满 360°**（实测累计 360°）。
- 空翻姿势用 `jump` 的蜷身姿态，**头 / 躯干 / 四肢 / 头带一起转**，
  视觉参考见 `screenshots/player-somersault-360.png`（12 帧一整圈）。
- **枪管不随身体旋转**：仍沿 `aim` 方向指向固定锚点，子弹生成点与绘制的枪口始终重合
  （原版规则：空翻是视觉动作，射击方向由输入决定）。

### 手臂 IK

采用"**前臂指向优先 + 肘部必须弯**"求解：由肩 S、握把 G、上臂 L1、前臂 L2 解出前臂方向 ψ
（`cos(ψ - angle(S-G)) = (L1² - |S-G|² - L2²) / (2·L2·|S-G|)`），在两个解中选**肘折角更小**
的那个，于是手臂始终有可见的肘部折角（主臂 ≥ 47.7°、副臂 ≥ 20°），而不是伸直的直棍。

副手目标点落在"肩 → 握把"连线的 60% 处，保证一定在臂长之内（否则手臂被迫伸直）。

### 枪口与姿态的联动（关键约束）

枪口**锚定在碰撞盒基准上**（`computeAimAnchor()` 与旧实现公式逐字一致 → 子弹生成点不变 →
碰撞判定逐帧等价），而**身体**由骨架自由前倾 / 弹跳 / 双手持枪的肘部弹性。手臂 IK 自动补偿肩部位移，
让枪口始终指住锚点。

```
computeAimAnchor()   ← 逻辑枪口 (锚定碰撞盒, 与旧实现一致)
        │
        ├── computePlayerRig() ──→ 姿态 + IK + 关节 + 枪口   (唯一真源)
        │            │
        │            ├── drawPlayer()     画出的枪管末端 ≡ 枪口
        │            └── getGunGeometry() 子弹生成点     ≡ 枪口
```

> 上半身**不再冻结**：跑动时躯干前倾、上下弹跳、肩部摆动都真实存在，
> 手臂 IK 的屈伸变化提供了"弹性"观感，而弹道依旧稳定（跑动全程枪口偏移 0.0000px）。

### 视觉约束（全部保持不变）

- 碰撞盒 **14×22**（蹲 14×14，卧倒 14×10），不变；
- 站立视觉总高 **44.2px**（≈ 2× 碰撞盒高），蹲姿 **28.0px**，卧倒 **15.5px**，脚底居中锚定在碰撞盒底边；
- 只取现有 `COLORS`：主角身体 `COLORS.mineBody`、头带 `COLORS.player` / `COLORS.playerBlue`，
  枪管 `COLORS.playerHair`，敌人士兵 `COLORS.playerHair`、青蛙兵 `COLORS.seaweed`，**未引入新色板**。

### 实心剪影火柴人风格

参照《袭击!!!【火柴人动画】》的纯色块火柴人风格：**实心圆头 + 粗圆管四肢、
无五官、无描边**，远近肢体同色不透明，交叠处融为连贯剪影；主角额外佩戴
红/蓝头带（一条直直横过额头绑到后脑的水平带，脑后打结并拖两条细飘带，`drawHeadband`），用于区分 1P / 2P。
四肢粗管宽 **6.6px**（约站立身高 44.2px 的 15%），头半径 **5.8px**（直径约占身高 26%）。

| 角色 | 实心色 | 常量 | 启用方式 |
| --- | --- | --- | --- |
| 1P 主角（默认） | 深灰身体 `#383838` + 亮红头带 `#fc2848` | `COLORS.mineBody` / `COLORS.player` | 默认 |
| 2P 主角 | 深灰身体 `#383838` + 蓝头带 `#2860c8` | `COLORS.mineBody` / `COLORS.playerBlue` | URL `?p2=1`，或 `game.setPlayerVariant('blue')` / `game.togglePlayerVariant()` |
| 敌人士兵 | 近黑 `#1a1a2a` | `COLORS.playerHair` | 默认，配实心头盔 + 深色步枪 |
| 青蛙兵 | 绿 `#2c7c3c` | `COLORS.seaweed` | 水下关卡，配实心蛙眼 + 脚蹼 |

> 所有姿态下主/副持枪臂均肘向下，避免实心剪影下在头旁顶出第二个"圆头"凸起；
> 奔跑时**双手持枪**（副臂不甩开），仅随步频做小幅对侧弹性，主臂通过 IK 锁住枪口（弹道不抖）；
> 菜单里的 3 个敌人剪影同样改用实心粗管 + 实心帽子，以灰 / 青 / 橙三色区分。

### 回归脚本

| 命令 | 作用 |
| --- | --- |
| `npm run test:runpose` | 姿态质量 78 项：关节解剖（无反向膝盖）/ 比例 / 跑动 / 蜷身跳跃 / 深蹲 / 卧倒双臂支撑 / 双手持枪与对侧弹性 / 头带直绑 / 枪口恒定 / 镜像 |
| `npm run test:collision` | 240 帧确定性输入脚本，逐帧比对**游戏状态摘要**（碰撞/物理/AI/射击等价） |
| `npm run test:uihit` | UI 命中 18 项：菜单/暂停/结算按钮命中 + 区外不误触 + 底部按键说明条"不再显示" + 竖屏虚拟按键 + 竖屏旋转反向映射 |
| `npm run test:muzzle` | 枪口 / 子弹起点 / 空翻旋转一致性 |
| `npm run test:flip` | 34 项：跳跃空翻生命周期、一次跳跃转满 360°、旋转后枪口方向、全 8 关跨沟跳距与落地余量 |
| `npm run shots` | 导出 `screenshots/player-*.png` 视觉核对图 |
| `npm run shots:ui` | 启动截图接收服务（配合 `scripts/ui-shots.html` 导出菜单/结算/暂停/HUD 验收图） |

> `npm run snapshot` 的绘制指令基线在视觉改造后**已刷新**（状态部分逐帧未变，
> 仅绘制指令数因骨架化而变化）。

## UI 视觉系统

菜单 / 结算 / 暂停 / HUD 全部由 `src/game/engine/CanvasUI.js` 绘制，遵循统一规范：

| 项 | 规范 |
| --- | --- |
| 全屏蒙版 | `rgba(8,10,18,0.78)`，先压暗游戏画面再叠面板 |
| 面板 | `rgba(14,18,30,0.92)` + **切角细双线**边框（外线 1px + 内线 1px，间距 4px），不用粗红大框 |
| 主文字 | `#fcfcfc` |
| 强调红 | `#fc2848`（标题、失败态、射击键） |
| 辅助青 | `#28e8fc`（副标题、成功态、跳跃键） |
| 次要文字 | `#a8b0c8` |
| 按钮 | 160×30 逻辑像素；深色底 `rgba(10,14,24,0.95)` + 红/白描边 + 白字；主按钮为红底白字 |
| 按下反馈 | 按钮整体下沉 1px，并记录 `pressed` 状态 |
| 字体 | 统一粗体 sans-serif / monospace；层级 **标题 > 分数 > 按钮 > 提示** |

### 各画面文案

| 画面 | 内容 |
| --- | --- |
| 菜单 | `STICK ASSAULT` / `REDLINE SQUAD` / `—— 火柴突击 ——`；2 行说明；按钮 `START MISSION` + `Enter / 点击开始` |
| 暂停 | `PAUSED` / `暂停`；按钮 `继续 / RESUME` + `Enter / 点击继续` |
| 失败 | `MISSION FAILED` / `任务失败` → `FINAL SCORE` → 按钮 `重新开始 / RETRY` |
| 胜利 | `MISSION COMPLETE` / `任务完成` → `FINAL SCORE` → 按钮 `再玩一次 / PLAY AGAIN` |
| HUD | `SCORE` / `LIVES` / `STAGE` / `WPN` 四块深色半透明小面板 + 细线，互不重叠 |

菜单主视觉复用玩家骨架绘制（实心红色火柴人），
左侧配 3 个不同帽子/颜色的敌人剪影；深色主线在暗背景上靠聚光衬底保证可读。

> 验收截图见 `screenshots/ui-{menu,hud,pause,gameover,victory}.png`，
> 均为 512×288 逻辑画布 2× 放大的 **1024×576 横屏** 图（非竖屏旋转裁切）。

### 网页端底部按键说明条

网页端 + 键盘操作（非触摸模式）时，画布底部显示一行功能按键说明：
`← → 移动`、`↑ 瞄准`、`↓ 蹲下/卧倒`、`Z 跳跃`、`X 射击`、`Enter 暂停`。
右侧 `× 不再显示` 按钮命中区为逻辑坐标 `(444, 263, 60, 20)`，点击后通过
`platform.setStorage('stick-assault.keyguide.hidden', '1')` 持久化隐藏，刷新页面仍不显示；
触摸模式与小游戏平台不显示该条。

## 小游戏音频与生命周期（阶段 3B）

### 音频资源预渲染

音频参数集中定义在 `src/game/engine/AudioDefs.js`（14 个音效 + BGM 音序 + 混音增益），
两条链路共用同一份定义：

| 链路 | 实现 | 说明 |
|---|---|---|
| 浏览器 | `Audio.js` Web Audio 实时合成 | 保持原有实现，音效走 `sfxBus`、BGM 走 `musicBus` |
| 小游戏 | `scripts/render-audio.mjs` 离线渲染 WAV | 22050Hz / 16bit / 单声道，输出到 `minigame/assets/audio/` |

```bash
npm run audio:render   # 生成/刷新 15 个 WAV (14 音效 + bgm_loop.wav)
npm run audio:check    # 校验资源齐全
```

| 资源 | 体积 | 时长 | 资源 | 体积 | 时长 |
|---|---|---|---|---|---|
| shoot.wav | 5.6 KB | 0.13s | explosion.wav | 17.3 KB | 0.40s |
| machineGun.wav | 3.7 KB | 0.09s | powerUp.wav | 16.8 KB | 0.39s |
| spread.wav | 6.1 KB | 0.14s | swapWeapon.wav | 7.8 KB | 0.18s |
| laser.wav | 7.8 KB | 0.18s | playerDie.wav | 34.1 KB | 0.79s |
| fireball.wav | 9.1 KB | 0.21s | enemyDie.wav | 9.9 KB | 0.23s |
| flash.wav | 11.7 KB | 0.27s | jump.wav | 9.9 KB | 0.23s |
| splash.wav | 9.9 KB | 0.23s | hit.wav | 7.4 KB | 0.17s |
| **bgm_loop.wav** | **222.7 KB** | **5.17s** | **合计** | **379.9 KB** | — |

BGM 渲染为**整段循环**单文件（32 步 × 0.16s），平台层用 `loop=true` 循环播放，
不依赖 `setTimeout` 音序链（避免后台失控）。

### 平台层音频实现

`src/platform/wechat.js` / `douyin.js`（**唯一允许出现 `wx.*` / `tt.*` 的文件**）：

| 能力 | 实现 |
|---|---|
| 音效播放 | `wx.createInnerAudioContext()` 实例池（8 个）+ 轮转复用，**连续播放不增长实例** |
| BGM | 独立上下文，`loop = true` 播放 `bgm_loop.wav` |
| 首次手势恢复 | 绑定 `onTouchStart`，首次触摸后恢复音频播放 |
| 后台暂停 | `onHide` → `Game.pause()` → 停 raf + 释放按键 + `audio.pauseMusic()` |
| 前台恢复 | `onShow` → `Game.resume()` → 复位 `lastTime`/`accumulator` + 重启 raf + `audio.resumeMusic()` |
| 静默降级 | 设备不支持 / 无 `createInnerAudioContext` 时不抛错、无发声，其余逻辑不受影响 |

`AudioSystem` 的对外签名保持不变（`init/resume/tone/sweep/noise/sparkle` +
14 个音效方法 + `startMusic/stopMusic/pauseMusic/resumeMusic/toggleSound/toggleMusic`）。
`ctx` 存在时走实时合成，`ctx` 为 null 时自动切换到资源播放。

### 包体

| 产物 | 体积 | 说明 |
|---|---|---|
| `dist/`（浏览器） | 228.6 KB | index.html + css + js + PWA 图标 |
| `dist-minigame/`（小游戏） | 498.6 KB | 代码 118.8 KB + 音频 379.9 KB |
| `dist-minigame/assets/audio/` | 379.9 KB / 15 文件 | 预渲染 WAV |

两个包体内**均无战斗 PNG**（所有角色与瓦片由 Canvas 代码绘制）。
`src/assets/sprites/*.png` 为历史遗留、未被任何代码引用，也不进包。

## 技术要点

- **固定时间步长游戏循环**：60 FPS 逻辑更新，`requestAnimationFrame` 驱动渲染
- **平台适配层**：`src/platform/` 收敛所有宿主 API；`platform/index.js` 采用显式注册，浏览器实现不会打进小游戏包
- **实体池化**：子弹与爆炸特效复用对象，减少 GC 压力
- **视口裁剪渲染**：仅绘制摄像机可见范围内的瓦片，支持超长关卡（200+ 瓦片列）
- **像素精确绘制**：自定义 `px()` 函数逐块绘制，`image-rendering: pixelated` 确保缩放后像素清晰
- **输入边沿检测**：`jumpPressed` / `shootPressed` 区分按住与按下，支持跳跃和单发射击
- **状态机管理**：menu / playing / paused / levelclear / gameover / victory 六种状态切换
- **音频双链路**：`AudioDefs.js` 单一真源 → 浏览器实时合成 / 小游戏离线 WAV 资源

## 许可

本项目为原创作品（角色、关卡、美术与音效均由代码生成），仅用于学习与技术研究，不用于商业用途。
