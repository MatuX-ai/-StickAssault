# src/vendor — 第三方单文件 ESM 依赖

本目录存放**直接以单文件 ESM 形式引入**的第三方引擎源码 (不做 npm 安装, 不进
`node_modules`, 不增加构建步骤)。

---

## stickfigure-engine.mjs

| 项 | 值 |
| --- | --- |
| 来源仓库 | [GmasterPo/StickFigure-Animation-Engine](https://github.com/GmasterPo/StickFigure-Animation-Engine) |
| 文件来源 | `vendor/stickfigure-engine.mjs` (取自同生态的 StickFigure-Movement 仓库 —— 引擎主仓库本身不发布 vendor 目录, 但生态 README 明确说明三个配套仓库都携带同一份编译副本) |
| 版本 | v1.0.0 (文件头 `ENGINE_NAME` / `VERSION` 常量) |
| 许可证 | MIT (文件头保留原始版权声明) |
| 体积 | 85,108 字节 (原始) / 23,199 字节 (gzip -9) |
| 导出符号 | 100 个 (含 `Skeleton`, `HUMANOID_SKELETON`, `BASIC_POSE`, `restPose`, `buildRunPose`, `buildAirPose`, `buildIdlePose`, `CanvasRenderer`, `AnimationClip`, `AnimationStateMachine`, `AnimationMixer` 等) |
| 依赖 | 无 (零依赖, 纯 ESM, 不访问任何浏览器 API —— 仅 `SVGRenderer` 用到 `document`, 属于按需调用路径) |

### 用到的能力

本项目 (玩家视觉升级阶段) 只用到其中一小部分:

- `Skeleton` / `HUMANOID_SKELETON` —— 18 骨 `stick-humanoid` 骨架
  (骨盆 / 脊柱 / 胸 / 颈 / 头 + 双臂三节 + 双腿三节), 提供前向运动学 `resolve()`;
- `BASIC_POSE` / `restPose` —— 中性站姿;
- `buildRunPose` / `buildAirPose` —— 跑动与滞空程序化姿态。

其余导出 (SVG 渲染器、精灵图集、状态机、混合器、文件 I/O 等) 保留在文件里但**未被引用**,
Vite 的 tree-shaking 会把它们从生产构建里剔除 (见 README "引擎接入体积" 一节)。

### 骨架约定

- 角度单位:**度**。骨骼 rest 角与父骨骼角都是度, 动画 delta 也是度。
- 姿态空间:髋部为原点, `+x` 为面朝方向, `+y` 向下, 脚底约 `y = +41`。
- 换算到本项目游戏局部坐标: `localX = cx + scale * poseX`, `localY = rootY + scale * poseY`。

### 更新方式

```bash
# 从配套仓库取回最新编译副本 (需能访问 GitHub)
node -e "const https=require('https'),fs=require('fs');https.get('https://raw.githubusercontent.com/GmasterPo/StickFigure-Movement/main/vendor/stickfigure-engine.mjs',{rejectUnauthorized:false},r=>{const c=[];r.on('data',d=>c.push(d));r.on('end',()=>fs.writeFileSync('src/vendor/stickfigure-engine.mjs',Buffer.concat(c)))})"
```

更新后必须重跑全部回归:

```bash
npm run test:muzzle && npm run test:runpose && npm run test:flip && npm run test:collision && npm run snapshot
```
