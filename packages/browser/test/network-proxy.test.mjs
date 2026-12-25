import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import test from 'node:test'

import { NetworkPolicyProxy } from '../src/network-proxy.js'

async function startTarget() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' })
    res.end(`ok:${req.url}`)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { server, port: server.address().port }
}

function proxyGet(proxyOrigin, absoluteUrl) {
  const proxy = new URL(proxyOrigin)
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        host: '127.0.0.1',
        port: proxy.port,
        path: absoluteUrl,
        headers: { host: new URL(absoluteUrl).host },
      },
      (response) => {
        let body = ''
        response.on('data', (chunk) => { body += chunk })
        response.on('end', () => resolve({ status: response.statusCode, body }))
      },
    )
    request.on('error', reject)
    request.end()
  })
}

test('proxy pins allowed loopback HTTP and refuses metadata destinations', async () => {
  const { server, port } = await startTarget()
  const proxy = new NetworkPolicyProxy({ allowPrivateNetwork: 'loopback' }, { warn() {} })
  try {
    const origin = await proxy.start()
    const allowed = await proxyGet(origin, `http://127.0.0.1:${port}/hello`)
    assert.equal(allowed.status, 200)
    assert.equal(allowed.body, 'ok:/hello')
    const blocked = await proxyGet(origin, 'http://169.254.169.254/latest/meta-data/')
    assert.equal(blocked.status, 403)
  } finally {
    await proxy.close()
    server.close()
  }
})

test('proxy CONNECT tunnels loopback traffic and refuses metadata CONNECT', async () => {
  const { server, port } = await startTarget()
  const proxy = new NetworkPolicyProxy({ allowPrivateNetwork: 'loopback' }, { warn() {} })
  try {
    const origin = await proxy.start()
    const proxyPort = Number(new URL(origin).port)
    const exchange = (authority) => new Promise((resolve, reject) => {
      const socket = net.connect(proxyPort, '127.0.0.1', () => {
        socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`)
      })
      let buffer = ''
      let requested = false
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8')
        if (!requested && buffer.includes('HTTP/1.1 200')) {
          requested = true
          socket.write('GET /tunnel HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n')
        }
        if (buffer.includes('ok:/tunnel')) {
          socket.destroy()
          resolve('ok')
        } else if (!buffer.includes('HTTP/1.1 200') && buffer.includes('\r\n')) {
          socket.destroy()
          resolve(buffer.split('\r\n')[0])
        }
      })
      socket.on('error', reject)
    })
    assert.equal(await exchange(`127.0.0.1:${port}`), 'ok')
    assert.match(await exchange('169.254.169.254:80'), /^HTTP\/1\.1 403/)
  } finally {
    await proxy.close()
    server.close()
  }
})
