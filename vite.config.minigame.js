import { defineConfig } from 'vite'
import fs from 'node:fs'
import path from 'node:path'

// 小游戏构建 (npm run build:minigame)
//
// 产物: dist-minigame/
//   ├── game.js             入口 (从 minigame/ 拷贝)
//   ├── game.jsbundle       打包后的全部业务代码 (单文件, CommonJS 风格模块运行时)
//   ├── game.json           小游戏配置 (横屏)
//   ├── project.config.json 微信开发者工具工程配置
//
// 关键约束:
//   - 输入 src/main.minigame.js, 该入口不引用 Vue, 不引用 document/window;
//   - 不使用 @vitejs/plugin-vue, 因此不会打包 Vue 运行时;
//   - build.target 设为 es2015, 配合微信小游戏基础库;
//   - 使用 'iife' 之外不做全局污染: 入口自身在检测到 wx/tt 时自动启动。

const OUT_DIR = 'dist-minigame'
const SHELL_DIR = 'minigame'

export default defineConfig({
  root: '.',
  base: './',
  // 不复制 public/ 下的浏览器端资源 (PWA manifest / service worker / 图标),
  // 小游戏包只需要 game.js / game.jsbundle / game.json / project.config.json
  publicDir: false,
  plugins: [
    {
      name: 'minigame-shell',
      // 构建完成后把工程壳文件拷贝到产物目录
      closeBundle() {
        const out = path.resolve(__dirname, OUT_DIR)
        fs.mkdirSync(out, { recursive: true })
        for (const file of ['game.js', 'game.json', 'project.config.json']) {
          const src = path.resolve(__dirname, SHELL_DIR, file)
          if (fs.existsSync(src)) {
            fs.copyFileSync(src, path.join(out, file))
          }
        }
      }
    }
  ],
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    target: 'es2015',
    // 单文件产物, 便于小游戏加载
    rollupOptions: {
      input: path.resolve(__dirname, 'src/main.minigame.js'),
      output: {
        format: 'es',
        entryFileNames: 'game.jsbundle',
        chunkFileNames: '[name].js',
        assetFileNames: 'assets/[name][extname]',
        inlineDynamicImports: true
      }
    },
    // 小游戏无 DOM, 关闭会注入浏览器垫片的插件
    minify: 'esbuild',
    sourcemap: false
  },
  define: {
    'process.env.NODE_ENV': '"production"'
  }
})
