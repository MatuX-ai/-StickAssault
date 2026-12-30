# 微信小游戏工程壳 (阶段 3A)

本目录是**微信小游戏的工程壳**（shell），真正的业务代码在 `src/`，由 Vite 打包后拷贝到本目录对应的产物位置。

## 目录说明

```
minigame/                     # 工程壳模板 (源)
├── game.js                   # 小游戏入口 (加载 game.jsbundle)
├── game.json                 # 小游戏配置 (横屏)
├── project.config.json       # 微信开发者工具工程配置
├── assets/audio/             # 离线预渲染的音效与 BGM (14 音效 + 1 BGM)
└── README.md                 # 本文件
```

构建产物目录 `dist-minigame/` 由 `npm run build:minigame` 生成，结构如下：

```
dist-minigame/
├── game.js                   # 从 minigame/ 拷贝
├── game.jsbundle             # Vite 打包的全部业务代码 (单文件)
├── game.json                 # 从 minigame/ 拷贝
├── project.config.json       # 从 minigame/ 拷贝
└── assets/audio/*.wav        # 从 minigame/assets/ 拷贝 (15 个 WAV)
```

> **注意**：产物目录内**没有** PNG 图片资源。所有角色、敌人、瓦片、特效均由 Canvas 路径代码实时绘制
> (见 `src/game/engine/Sprites.js`)。音频则分两端：浏览器端为实时程序化合成，小游戏端为
> 离线预渲染的 WAV 资源（见下方「阶段 3B 音频」）。

## 构建命令

```bash
# 在仓库根目录执行
npm run build:minigame
```

该命令使用 `vite.config.minigame.js`：

| 配置项 | 值 | 说明 |
|---|---|---|
| 输入 | `src/main.minigame.js` | 无 Vue、无 DOM 的小游戏入口 |
| 输出 | `dist-minigame/game.jsbundle` | 单文件, `format: 'es'`, 内联所有依赖 |
| target | `es2015` | 兼容微信小游戏基础库 |
| publicDir | `false` | 不复制 PWA 资源 (manifest / sw.js / 图标) |
| 插件 | `minigame-shell` | 构建后把 `minigame/*.js|json` 拷贝到产物目录 |

浏览器构建 (`npm run dev` / `npm run build`) **完全不受影响**，使用独立的 `vite.config.js`。

## 在微信开发者工具中运行

1. 执行 `npm run build:minigame`
2. 打开**微信开发者工具** → 导入项目 → 选择 `dist-minigame/` 目录
3. AppID 选择"测试号"（`project.config.json` 中已预置 `touristappid`）
4. 工具会读取 `game.json` 的 `"deviceOrientation": "landscape"` 强制横屏

## 调试参数

小游戏端通过 `wx.getLaunchOptionsSync().query` 获取启动参数，与浏览器 URL 参数语义一致：

| 参数 | 说明 |
|---|---|
| `level=1..8` | 跳过菜单直接进入指定关卡 |
| `god=1` | 无敌模式 |
| `touch=1` | 强制显示虚拟按键 |

在微信开发者工具中可通过"编译模式 → 自定义编译条件 → 启动参数"填入 `level=2&god=1`。

## 阶段进度与遗留项

> 本节已于阶段 3B / 3C 更新，现状如下。

- **音频（阶段 3B 已完成）**：小游戏的 `AudioSystem` 走**资源播放**分支 ——
  `createAudio()` 返回 `ctx = null`（小游戏没有 Web Audio，无法实时合成），
  但 `playSfx()` / `playMusic()` 会用 `wx.createInnerAudioContext()` 播放
  `assets/audio/*.wav`（由 `scripts/render-audio.mjs` 从同一份 `AudioDefs.js` 离线预渲染）。
  音效走 8 实例池轮转复用，BGM 用独立上下文 `loop=true` 循环播放，
  设备不支持或播放出错时静默降级，绝不抛错打断游戏。
  资源清单与 `AudioDefs.js` 的一致性由 `npm run test:wechat` / `npm run test:douyin` 校验。
- **抖音小游戏（阶段 3C 未真机验证）**：`src/platform/douyin.js` 的**音频与生命周期**已与
  `wechat.js` 同构实现（`tt.createInnerAudioContext` / `tt.onShow` / `tt.onHide`，
  并做了多名称兜底探测），但**画布、触摸、存储仍是空实现**，无法真机运行。
  `tt.*` 的实际 API 名称需按抖音文档确认后再补齐（该文件是唯一允许出现 `tt.*` 的地方）。
- **`game.js` 的加载方式**：当前 `game.js` 用 `require('./game.jsbundle')`，产物为 ES 格式但
  Vite 已把全部 import/export 内联为单文件，**bundle 内无任何 import/export/require 残留**
  （`grep -c "import\|export" dist-minigame/game.jsbundle` 结果为 0），可直接被小游戏基础库加载。
  若目标基础库要求严格 CommonJS，需要把 `vite.config.minigame.js` 的 `output.format` 改为 `'cjs'`
  并在 `game.jsbundle` 末尾补 `module.exports = ...`。
