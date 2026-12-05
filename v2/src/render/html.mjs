/**
 * 静态 HTTP 服务：把项目目录挂到 http://127.0.0.1:<随机端口>。
 *
 * v4 渲染链路（lib/html/render.js / v2 stream.mjs / lemo-demo.mjs）只复用这一层：
 *   静态服务 → headless Chrome CDP 逐帧截图 → ffmpeg 直出 MP4。
 *
 * 早期 v2 的 template/generated 计划与「逐 scene 编码 + concat」渲染器已删除：
 * 它们没有调用方，且与 v4 的单 MP4 直出管线重复。这里只保留 startStaticServer
 * （页面要能加载相对 css/js/字体资源，并保证所有请求都走回环）。
 */
import { createServer } from 'node:http'
import { existsSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
}

/**
 * MIME type by extension (defaults to octet-stream).
 * @param {string} filePath
 * @returns {string}
 */
export function mimeFor(filePath) {
  return MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * Serve a project directory over http://127.0.0.1:<random port>.
 * Needed so pages can load relative css/js/font assets and use fetch/modules.
 *
 * @param {string} rootDir
 * @param {{host?:string, port?:number}} [opts]
 * @returns {Promise<{url:string, port:number, root:string, close:()=>Promise<void>}>}
 */
export async function startStaticServer(rootDir, opts = {}) {
  const root = resolve(rootDir)
  if (!existsSync(root)) throw new Error(`静态服务根目录不存在：${root}`)
  const host = opts.host ?? '127.0.0.1'
  const sockets = new Set()

  const server = createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('405 method not allowed')
        return
      }
      const url = new URL(req.url ?? '/', 'http://localhost')
      let pathname
      try {
        pathname = decodeURIComponent(url.pathname)
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('400 bad url')
        return
      }
      let target = resolve(root, `.${pathname}`)
      if (target !== root && !target.startsWith(root + sep)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('403 forbidden')
        return
      }
      if (existsSync(target) && statSync(target).isDirectory()) target = join(target, 'index.html')
      if (!existsSync(target) || !statSync(target).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(`404 not found: ${pathname}`)
        return
      }
      const data = await readFile(target)
      res.writeHead(200, {
        'Content-Type': mimeFor(target),
        'Content-Length': String(data.byteLength),
        'Cache-Control': 'no-store',
      })
      res.end(req.method === 'HEAD' ? undefined : data)
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(`500 ${error.message}`)
    }
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })

  await new Promise((resolvePromise, rejectPromise) => {
    const onError = (error) => {
      server.off('error', onError)
      rejectPromise(new Error(`静态服务启动失败：${error.message}`))
    }
    server.on('error', onError)
    server.listen(opts.port ?? 0, host, () => {
      server.off('error', onError)
      resolvePromise()
    })
  })

  const address = server.address()
  const port = typeof address === 'object' && address ? address.port : (opts.port ?? 0)
  return {
    url: `http://${host}:${port}`,
    port,
    root,
    close: async () => {
      const done = new Promise((resolvePromise) => server.close(() => resolvePromise()))
      for (const socket of sockets) socket.destroy()
      await done
    },
  }
}
