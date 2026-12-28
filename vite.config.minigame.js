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
//   └── assets/audio/*.wav  离线预渲染的音效与 BGM (阶段 3B)
//
// 关键约束:
//   - 输入 src/main.minigame.js, 该入口不引用 Vue, 不引用 document/window;
//   - 不使用 @vitejs/plugin-vue, 因此不会打包 Vue 运行时;
//   - build.target 设为 es2015, 配合微信小游戏基础库;
//   - 使用 'iife' 之外不做全局污染: 入口自身在检测到 wx/tt 时自动启动;
//   - publicDir: false, 因此浏览器端 public/ 资源不会进包; 小游戏音频资源
//     单独从 minigame/assets/ 拷贝 (不使用 import, 避免 base64 内联膨胀)。

const OUT_DIR = 'dist-minigame'
const SHELL_DIR = 'minigame'

// 拷贝整个目录 (递归)
function copyDir(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return 0
  fs.mkdirSync(destDir, { recursive: true })
  let count = 0
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name)
    const dest = path.join(destDir, entry.name)
    if (entry.isDirectory()) {
      count += copyDir(src, dest)
    } else {
      fs.copyFileSync(src, dest)
      count++
    }
  }
  return count
}

export default defineConfig({
  root: '.',
  base: './',
  // 不复制 public/ 下的浏览器端资源 (PWA manifest / service worker / 图标),
  // 小游戏包只需要 game.js / game.jsbundle / game.json / project.config.json + assets/
  publicDir: false,
  plugins: [
    {
      name: 'minigame-shell',
      // 构建完成后把工程壳文件与音频资源拷贝到产物目录
      closeBundle() {
        const out = path.resolve(__dirname, OUT_DIR)
        fs.mkdirSync(out, { recursive: true })
        for (const file of ['game.js', 'game.json', 'project.config.json']) {
          const src = path.resolve(__dirname, SHELL_DIR, file)
          if (fs.existsSync(src)) {
            fs.copyFileSync(src, path.join(out, file))
          }
        }
        // 阶段 3B: 离线预渲染的音效与 BGM (minigame/assets/ → dist-minigame/assets/)
        const assetsSrc = path.resolve(__dirname, SHELL_DIR, 'assets')
        const assetsDest = path.join(out, 'assets')
        const copied = copyDir(assetsSrc, assetsDest)
        if (copied > 0) {
          console.log(`[minigame] 已拷贝音频/资源文件: ${copied} 个 → ${path.relative(__dirname, assetsDest)}`)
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
