// 微信小游戏入口
//
// 打包产物说明:
//   构建命令: npm run build:minigame
//   产物目录: dist-minigame/
//   结构:
//     dist-minigame/
//     ├── game.js          # 入口 (加载 game.jsbundle)
//     ├── game.jsbundle    # 打包后的全部业务代码
//     ├── game.json        # 小游戏配置 (横屏)
//     ├── project.config.json
//     └── assets/          # 无战斗 PNG (全部图形由 Canvas 代码绘制)
//
// game.js 由 minigame/ 目录拷贝而来; game.jsbundle 由 Vite 构建产出。

require('./game.jsbundle')
