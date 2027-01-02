import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import fs from 'node:fs'
import path from 'node:path'

// Service Worker 版本号自动注入
//
// 背景: 浏览器只在 sw.js **内容发生变化**时才会检测到 Service Worker 更新。
// 若 CACHE_NAME 写死, 发布新版本后浏览器仍由旧 SW 控制, 继续从旧缓存取旧
// bundle —— 表现为"代码改了但功能完全没变"。
// (实测踩坑: 接应载具声浪改完完全听不到, 根因是页面加载的是几周前的旧
//  bundle, 里面根本没有 startVehicle 方法。)
//
// 做法: 每次构建用时间戳生成唯一版本号, 注入到产出的 dist/sw.js。
// public/sw.js 是模板 (含 __SW_CACHE_NAME__ 占位符), 保持干净便于入库;
// 构建时生成 dist/sw.js -> sw.js 内容必变 -> 浏览器必定更新 SW ->
// skipWaiting + clients.claim() 接管页面 -> activate 阶段清空所有旧缓存。
function swVersionPlugin() {
  let version = null
  const getVersion = () => {
    if (!version) version = `stick-assault-${Date.now().toString(36)}`
    return version
  }
  return {
    name: 'sw-cache-version',
    apply: 'build',
    // 构建产物全部写盘后, 生成带唯一版本号的 dist/sw.js
    // 注意: public/sw.js 保持"模板"状态 (含占位符), 不回写 ——
    // 否则下次构建就找不到占位符了。部署的是 dist/sw.js。
    closeBundle() {
      const tpl = path.resolve(process.cwd(), 'public/sw.js')
      const out = path.resolve(process.cwd(), 'dist/sw.js')
      if (!fs.existsSync(tpl)) return
      const code = fs.readFileSync(tpl, 'utf-8')
      const next = code.replace(/'__SW_CACHE_NAME__'/, `'${getVersion()}'`)
      if (next === code) {
        console.warn('[sw] public/sw.js 缺少 __SW_CACHE_NAME__ 占位符, 跳过版本注入')
        return
      }
      fs.mkdirSync(path.dirname(out), { recursive: true })
      fs.writeFileSync(out, next)
    }
  }
}

// 浏览器构建 (npm run dev / npm run build)
export default defineConfig({
  // 相对路径, 兼容 GitHub Pages 子路径部署 (/<repo-name>/)
  base: './',
  plugins: [vue(), swVersionPlugin()],
  server: {
    port: 5173,
    host: true
  }
})
