/**
 * Loopback HTTP/CONNECT proxy used by the browser plugin as the final network
 * enforcement boundary. It resolves each target once, validates every address
 * with the shared policy, and opens the socket to that pinned address so DNS
 * rebinding cannot swap in a private/metadata endpoint after validation.
 *
 * @module dsh-plugin-browser/network-proxy
 */

import http from 'node:http'
import net from 'node:net'
import { resolveAllowedHost } from './policy.js'

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

function parseAuthority(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  if (raw.startsWith('[')) {
    const close = raw.indexOf(']')
    if (close === -1) return null
    const host = raw.slice(1, close)
    const port = Number(raw.slice(close + 2))
    return host && Number.isInteger(port) && port > 0 && port <= 65535 ? { host, port } : null
  }
  const split = raw.lastIndexOf(':')
  if (split <= 0) return null
  const host = raw.slice(0, split)
  const port = Number(raw.slice(split + 1))
  return host && Number.isInteger(port) && port > 0 && port <= 65535 ? { host, port } : null
}

function responseHeaders(headers) {
  const out = {}
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (value === undefined || HOP_BY_HOP.has(name.toLowerCase())) continue
    out[name] = value
  }
  return out
}

function requestHeaders(req, hostHeader, keepUpgrade = false) {
  const out = {}
  for (const [name, value] of Object.entries(req.headers ?? {})) {
    if (value === undefined) continue
    const lower = name.toLowerCase()
    if (lower === 'proxy-connection' || lower === 'proxy-authorization') continue
    if (!keepUpgrade && HOP_BY_HOP.has(lower)) continue
    out[name] = value
  }
  out.host = hostHeader
  return out
}

function rawHead(statusCode, statusMessage, headers) {
  const lines = [`HTTP/1.1 ${statusCode} ${statusMessage || ''}`.trimEnd()]
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (Array.isArray(value)) {
      for (const item of value) lines.push(`${name}: ${item}`)
    } else if (value !== undefined) {
      lines.push(`${name}: ${value}`)
    }
  }
  lines.push('', '')
  return lines.join('\r\n')
}

function reject(socket, status, code) {
  if (socket.destroyed) return
  try {
    socket.end(rawHead(status, code, { connection: 'close', 'content-type': 'text/plain' }))
  } catch {
    socket.destroy()
  }
}

/** Per-launch proxy bound to a random loopback port. */
export class NetworkPolicyProxy {
  constructor(config, log) {
    this.config = config
    this.log = log
    this.server = null
    this.origin = null
    this.sockets = new Set()
  }

  async start() {
    if (this.server !== null) return this.origin
    const server = http.createServer((req, res) => {
      void this.handleHttp(req, res)
    })
    server.on('connect', (req, socket, head) => {
      void this.handleConnect(req, socket, head)
    })
    server.on('upgrade', (req, socket, head) => {
      void this.handleUpgrade(req, socket, head)
    })
    server.on('connection', (socket) => {
      this.sockets.add(socket)
      socket.once('close', () => this.sockets.delete(socket))
    })
    server.on('clientError', (_error, socket) => socket.destroy())
    await new Promise((resolve, rejectStart) => {
      server.once('error', rejectStart)
      server.listen(0, '127.0.0.1', resolve)
    })
    this.server = server
    this.origin = `http://127.0.0.1:${server.address().port}`
    return this.origin
  }

  async close() {
    const server = this.server
    this.server = null
    this.origin = null
    if (server === null) return
    for (const socket of this.sockets) socket.destroy()
    this.sockets.clear()
    await new Promise((resolve) => server.close(() => resolve()))
  }

  async resolveTarget(host, port) {
    const address = await resolveAllowedHost(host, this.config)
    return { address, port }
  }

  async handleHttp(req, res) {
    res.on('error', () => {})
    let targetUrl
    try {
      targetUrl = new URL(req.url)
    } catch {
      try {
        targetUrl = new URL(req.url, `http://${req.headers.host ?? ''}`)
      } catch {
        res.writeHead(400, { connection: 'close' })
        res.end('Bad Request')
        return
      }
    }
    let target
    try {
      if (targetUrl.protocol !== 'http:') throw new Error('unsupported proxy protocol')
      const port = Number(targetUrl.port || 80)
      target = await this.resolveTarget(targetUrl.hostname, port)
    } catch (error) {
      this.log?.warn?.('browser proxy blocked request', {
        url: req.url,
        error: error instanceof Error ? error.message : String(error),
      })
      res.writeHead(403, { connection: 'close', 'content-type': 'text/plain' })
      res.end('Blocked by browser network policy')
      return
    }
    const upstream = http.request({
      host: target.address,
      port: target.port,
      method: req.method,
      path: `${targetUrl.pathname}${targetUrl.search}`,
      headers: requestHeaders(req, targetUrl.host),
      agent: false,
      setHost: false,
    })
    upstream.once('error', () => {
      if (!res.headersSent) res.writeHead(502, { connection: 'close' })
      res.destroy()
    })
    res.once('close', () => upstream.destroy())
    req.once('aborted', () => upstream.destroy())
    upstream.once('response', (upstreamResponse) => {
      if (res.destroyed) {
        upstreamResponse.destroy()
        return
      }
      res.writeHead(upstreamResponse.statusCode ?? 502, responseHeaders(upstreamResponse.headers))
      upstreamResponse.once('error', () => res.destroy())
      upstreamResponse.pipe(res)
    })
    req.pipe(upstream)
  }

  handleConnect(req, clientSocket, head) {
    clientSocket.on('error', () => {})
    const authority = parseAuthority(req.url)
    if (authority === null) {
      reject(clientSocket, 400, 'Bad Request')
      return
    }
    this.resolveTarget(authority.host, authority.port).then((target) => {
      if (clientSocket.destroyed) return
      const upstream = net.connect({ host: target.address, port: target.port })
      upstream.setNoDelay?.(true)
      let connected = false
      upstream.once('connect', () => {
        if (clientSocket.destroyed) {
          upstream.destroy()
          return
        }
        connected = true
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        if (head.length > 0) upstream.write(head)
        clientSocket.pipe(upstream)
        upstream.pipe(clientSocket)
      })
      upstream.once('error', () => {
        if (connected) clientSocket.destroy()
        else reject(clientSocket, 502, 'Bad Gateway')
      })
      clientSocket.once('close', () => upstream.destroy())
      upstream.once('close', () => {
        if (!clientSocket.destroyed && !clientSocket.writableEnded) clientSocket.end()
      })
    }).catch((error) => {
      this.log?.warn?.('browser proxy blocked CONNECT', {
        authority: req.url,
        error: error instanceof Error ? error.message : String(error),
      })
      reject(clientSocket, 403, 'Blocked by browser network policy')
    })
  }

  async handleUpgrade(req, clientSocket, head) {
    clientSocket.on('error', () => {})
    let targetUrl
    try {
      targetUrl = new URL(req.url)
    } catch {
      try {
        targetUrl = new URL(req.url, `http://${req.headers.host ?? ''}`)
      } catch {
        reject(clientSocket, 400, 'Bad Request')
        return
      }
    }
    // TLS/WSS tunnels use CONNECT; an absolute-form plain HTTP Upgrade is
    // enough here for ws:// and legacy WebSocket-over-HTTP clients.
    const protocol = targetUrl.protocol === 'ws:' ? 'http:' : targetUrl.protocol
    if (protocol !== 'http:') {
      reject(clientSocket, 400, 'Bad Request')
      return
    }
    const port = Number(targetUrl.port || 80)
    let target
    try {
      target = await this.resolveTarget(targetUrl.hostname, port)
    } catch (error) {
      this.log?.warn?.('browser proxy blocked WebSocket', {
        url: req.url,
        error: error instanceof Error ? error.message : String(error),
      })
      reject(clientSocket, 403, 'Blocked by browser network policy')
      return
    }
    const headers = requestHeaders(req, targetUrl.host, true)
    const upstream = http.request({
      host: target.address,
      port: target.port,
      method: req.method,
      path: `${targetUrl.pathname}${targetUrl.search}`,
      headers,
      agent: false,
      setHost: false,
    })
    upstream.once('upgrade', (upstreamResponse, upstreamSocket, upstreamHead) => {
      clientSocket.write(rawHead(upstreamResponse.statusCode ?? 101, upstreamResponse.statusMessage, upstreamResponse.headers))
      if (upstreamHead.length > 0) clientSocket.write(upstreamHead)
      if (head.length > 0) upstreamSocket.write(head)
      clientSocket.pipe(upstreamSocket)
      upstreamSocket.pipe(clientSocket)
      clientSocket.on('error', () => upstreamSocket.destroy())
      upstreamSocket.on('error', () => clientSocket.destroy())
      clientSocket.once('close', () => upstreamSocket.destroy())
      upstreamSocket.once('close', () => clientSocket.destroy())
    })
    upstream.once('response', (upstreamResponse) => {
      clientSocket.write(rawHead(upstreamResponse.statusCode ?? 502, upstreamResponse.statusMessage, responseHeaders(upstreamResponse.headers)))
      upstreamResponse.pipe(clientSocket)
    })
    upstream.once('error', () => reject(clientSocket, 502, 'Bad Gateway'))
    clientSocket.once('close', () => upstream.destroy())
    upstream.end()
  }
}
