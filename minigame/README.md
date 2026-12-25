# 微信小游戏工程壳 (阶段 3A)

本目录是**微信小游戏的工程壳**（shell），真正的业务代码在 `src/`，由 Vite 打包后拷贝到本目录对应的产物位置。

## 目录说明

```
minigame/                     # 工程壳模板 (源)
├── game.js                   # 小游戏入口 (加载 game.jsbundle)
├── game.json                 # 小游戏配置 (横屏)
├── project.config.json       # 微信开发者工具工程配置
└── README.md                 # 本文件
```

构建产物目录 `dist-minigame/` 由 `npm run build:minigame` 生成，结构如下：

```
dist-minigame/
├── game.js                   # 从 minigame/ 拷贝
├── game.jsbundle             # Vite 打包的全部业务代码 (单文件)
├── game.json                 # 从 minigame/ 拷贝
└── project.config.json       # 从 minigame/ 拷贝
```

> **注意**：产物目录内**没有** PNG / 音频资源。所有角色、敌人、瓦片、特效均由 Canvas 路径代码实时绘制
> (见 `src/game/engine/Sprites.js`)，音频为程序化合成（浏览器端），小游戏端音频留待阶段 3B。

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
| `level=1\|2\|3` | 跳过菜单直接进入指定关卡 |
| `god=1` | 无敌模式 |
| `touch=1` | 强制显示虚拟按键 |

在微信开发者工具中可通过"编译模式 → 自定义编译条件 → 启动参数"填入 `level=2&god=1`。

## 阶段 3A 未完成项（留待后续阶段）

- **音频**：小游戏的 `AudioSystem` 目前走安全静默占位（`createAudio()` 返回 `ctx = null`，所有发声调用被跳过）。
  真实音频方案与资源清单见阶段 3B。
- **抖音小游戏**：`src/platform/douyin.js` 目前是安全空壳（不实现 `tt.*` 玩法逻辑），真机验证见阶段 3C。
- **`game.js` 的加载方式**：当前 `game.js` 用 `require('./game.jsbundle')`。若目标基础库要求
  CommonJS 风格，需要把 `vite.config.minigame.js` 的 `output.format` 改为 `'cjs'` 并在
  `game.jsbundle` 末尾补 `module.exports = ...`。当前产物为 ES 格式，已被 Vite 内联为单文件，
  无 import/export 残留。
