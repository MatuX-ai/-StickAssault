// 统一的查询参数封装 (阶段 3A)
// 浏览器用 URLSearchParams, 小游戏环境未必提供该类, 因此统一用本模块的轻量实现,
// 保证 platform.getQuery() 在各平台返回一致的接口: get(name) / has(name) / toString()

export class QueryMap {
  constructor(source = {}) {
    this.map = new Map()
    if (typeof source === 'string') {
      const raw = source.startsWith('?') ? source.slice(1) : source
      if (raw) {
        for (const part of raw.split('&')) {
          if (!part) continue
          const eq = part.indexOf('=')
          const key = decodeURIComponent(eq >= 0 ? part.slice(0, eq) : part)
          const value = eq >= 0 ? decodeURIComponent(part.slice(eq + 1).replace(/\+/g, ' ')) : ''
          this.map.set(key, value)
        }
      }
    } else if (source && typeof source === 'object') {
      for (const key of Object.keys(source)) {
        const value = source[key]
        if (value === undefined || value === null) continue
        this.map.set(String(key), String(value))
      }
    }
  }

  // 未命中时返回 null (与 URLSearchParams 一致)
  get(name) {
    const v = this.map.get(String(name))
    return v === undefined ? null : v
  }

  has(name) {
    return this.map.has(String(name))
  }

  get size() {
    return this.map.size
  }

  forEach(fn) {
    this.map.forEach((v, k) => fn(v, k))
  }

  toString() {
    const parts = []
    this.map.forEach((v, k) => {
      parts.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    })
    return parts.join('&')
  }
}

// source 可以是查询字符串 (?a=1) 或普通对象 ({ a: '1' })
export function createQuery(source = {}) {
  return new QueryMap(source)
}

export default createQuery
