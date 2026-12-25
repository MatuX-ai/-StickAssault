#!/usr/bin/env node
// 截图上传服务 (开发辅助工具, 不参与生产构建)
//
// 目的: 让浏览器把画好的 canvas 通过 POST 传回来, 由 Node 写成 PNG 文件。
//       浏览器自带的 canvas 光栅化是"权威"的 (与游戏里看到的一致),
//       避免自己实现光栅化带来的失真。
//
// 用法: node scripts/shot-server.mjs [port]
//   默认端口 4180, 接收 POST /shot?name=xxx.png, body 为 dataURL 或二进制。

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUT_DIR = path.resolve(ROOT, 'screenshots')
const PORT = parseInt(process.argv[2] || '4180', 10)

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
}

const server = http.createServer((req, res) => {
  cors(res)
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('shot-server ok')
    return
  }
  if (req.method !== 'POST') { res.writeHead(405); res.end('method not allowed'); return }

  const url = new URL(req.url, 'http://localhost')
  const name = path.basename(url.searchParams.get('name') || 'shot.png')
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('end', () => {
    try {
      fs.mkdirSync(OUT_DIR, { recursive: true })
      const raw = Buffer.concat(chunks)
      let buf = raw
      const text = raw.toString('utf8')
      if (text.startsWith('data:image')) {
        const b64 = text.slice(text.indexOf(',') + 1)
        buf = Buffer.from(b64, 'base64')
      }
      const file = path.join(OUT_DIR, name)
      fs.writeFileSync(file, buf)
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('saved ' + name + ' (' + buf.length + ' bytes)')
    } catch (e) {
      res.writeHead(500)
      res.end('error: ' + e.message)
    }
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[shot-server] listening on http://127.0.0.1:${PORT}`)
  console.log(`[shot-server] 输出目录: ${OUT_DIR}`)
})
