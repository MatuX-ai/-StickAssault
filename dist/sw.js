// Service Worker - 离线缓存 (网络优先, 失败回退缓存)
//
// 版本号由构建脚本自动注入 (见 vite.config.js 的 swVersion 插件):
//   CACHE_NAME = 'stick-assault-v<构建时间戳>'
// 为什么必须自动注入: 浏览器只在 sw.js **内容发生变化**时才会检测到 SW 更新。
// 若版本号写死, 发布新版本后浏览器仍由旧 SW 控制, 继续从旧缓存取旧 bundle ——
// 表现为"代码改了但功能没变" (曾导致接应载具声浪改完完全听不到:
// 页面加载的仍是几周前的旧 bundle, 里面根本没有 startVehicle 方法)。
// 自动递增版本号 => sw.js 内容必变 => 浏览器必定更新 SW => skipWaiting +
// clients.claim() 接管页面 => activate 阶段清掉所有旧缓存。
const CACHE_NAME = 'stick-assault-myecxuwc';

// SW 作用域 = 其所在目录, 因此 './' 即作用域根, 天然兼容子路径部署
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './manifest.json'
];

// 安装时缓存核心资源 (单个失败不阻断整体安装)
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS_TO_CACHE.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
        )
      )
    ).then(() => self.skipWaiting())
  );
});

// 激活时清理旧缓存 (含本 SW 的历史版本)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

// 网络优先, 失败则回退缓存
//
// 关键: JS/CSS 等带内容哈希的构建产物必须**永不**从缓存返回 ——
// 缓存命中旧 bundle 会让新代码不生效 (最典型的"改了没反应")。
// 这里对同源的非 HTML 请求强制走网络, 只在网络失败时才回退。
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isHtml = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');

  event.respondWith(
    fetch(req, isHtml ? { cache: 'reload' } : undefined)
      .then((response) => {
        // 仅缓存同源的成功响应; 带哈希的 JS/CSS 不缓存 (避免旧 bundle 命中)
        if (response && response.status === 200 && response.type === 'basic' && isHtml) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(req, responseClone);
          }).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});
