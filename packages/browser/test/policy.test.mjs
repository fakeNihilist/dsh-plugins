import test from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import {
  assertAllowedNetworkUrl,
  assertAllowedUrl,
  classifyHost,
  isWithin,
  normalizeBrowserUrl,
  resolveArtifactPath,
  resolveUserPath,
  sanitizeFilename,
} from '../src/policy.js'

test('bare hosts upgrade to the right protocol', () => {
  assert.equal(normalizeBrowserUrl('example.com'), 'https://example.com/')
  assert.equal(normalizeBrowserUrl('localhost:3000'), 'http://localhost:3000/')
  assert.equal(normalizeBrowserUrl('127.0.0.1:8080/x'), 'http://127.0.0.1:8080/x')
  assert.equal(normalizeBrowserUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(normalizeBrowserUrl('about:blank'), 'about:blank')
})

test('unsafe protocols and credentials are refused', () => {
  assert.throws(() => normalizeBrowserUrl('javascript:alert(1)'), /not allowed/)
  assert.throws(() => normalizeBrowserUrl('data:text/html,hi'), /not allowed/)
  assert.throws(() => normalizeBrowserUrl('file:///etc/passwd'), /file: URLs are disabled/)
  assert.throws(() => normalizeBrowserUrl('https://user:pass@example.com'), /credentials/)
  assert.throws(() => normalizeBrowserUrl('about:config'), /about:blank/)
})

test('file URLs can be enabled explicitly', () => {
  assert.equal(normalizeBrowserUrl('file:///tmp/a.html', { allowFileUrls: true }), 'file:///tmp/a.html')
})

test('address classification covers loopback, private, link-local and metadata', () => {
  assert.equal(classifyHost('127.0.0.1'), 'loopback')
  assert.equal(classifyHost('::1'), 'loopback')
  assert.equal(classifyHost('10.1.2.3'), 'private')
  assert.equal(classifyHost('172.20.1.1'), 'private')
  assert.equal(classifyHost('192.168.1.1'), 'private')
  assert.equal(classifyHost('169.254.1.1'), 'link-local')
  assert.equal(classifyHost('169.254.169.254'), 'metadata')
  assert.equal(classifyHost('metadata.google.internal'), 'metadata')
  assert.equal(classifyHost('example.com'), 'public')
  assert.equal(classifyHost('0.0.0.0'), 'blocked')
})

test('IPv4-mapped IPv6 hex and transition prefixes cannot masquerade as public', async () => {
  assert.equal(classifyHost('::ffff:a9fe:a9fe'), 'metadata')
  assert.equal(classifyHost('::ffff:7f00:1'), 'loopback')
  assert.equal(classifyHost('::ffff:a00:1'), 'private')
  assert.equal(classifyHost('64:ff9b::a9fe:a9fe'), 'metadata')
  assert.equal(classifyHost('2002:c0a8:0101::1'), 'private')
  assert.equal(classifyHost('::127.0.0.1'), 'loopback')
  await assert.rejects(assertAllowedUrl('http://[::ffff:a9fe:a9fe]/'), /metadata/)
  await assert.rejects(assertAllowedUrl('http://[::ffff:7f00:1]/', { allowPrivateNetwork: 'none' }), /loopback/)
})

test('WebSocket URLs go through the same network policy', async () => {
  await assert.doesNotReject(
    assertAllowedNetworkUrl('ws://127.0.0.1:3000/socket', { allowPrivateNetwork: 'loopback' }),
  )
  await assert.rejects(assertAllowedNetworkUrl('ws://169.254.169.254/latest'), /metadata/)
})

test('network policy allows loopback but refuses private and metadata', async () => {
  await assert.doesNotReject(assertAllowedUrl('http://127.0.0.1:3000/', { allowPrivateNetwork: 'loopback' }))
  await assert.doesNotReject(assertAllowedUrl('http://localhost:8080/', { allowPrivateNetwork: 'loopback' }))
  await assert.rejects(assertAllowedUrl('http://10.0.0.5/', { allowPrivateNetwork: 'loopback' }), /policy_denied|private/)
  await assert.rejects(assertAllowedUrl('http://169.254.169.254/', { allowPrivateNetwork: 'all' }), /policy_denied|metadata/)
  await assert.rejects(assertAllowedUrl('http://127.0.0.1/', { allowPrivateNetwork: 'none' }), /policy_denied|loopback/)
  await assert.doesNotReject(assertAllowedUrl('http://10.0.0.5/', { allowPrivateNetwork: 'all' }))
})

test('filenames are sanitized and path traversal is removed', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd')
  assert.equal(sanitizeFilename('a:b*c?.txt'), 'a-b-c-.txt')
  assert.equal(sanitizeFilename('CON'), '_CON')
  assert.equal(sanitizeFilename(''), 'download')
  assert.ok(sanitizeFilename('x'.repeat(300)).length <= 120)
})

test('artifact paths stay inside their root', () => {
  const root = 'D:/work/session'
  assert.equal(isWithin(root, 'D:/work/session/shots/a.png'), true)
  assert.equal(isWithin(root, 'D:/work/session-other/a.png'), false)
  assert.equal(isWithin(root, 'D:/work/a.png'), false)
  const destination = resolveArtifactPath(root, '.dsh-browser/shots', 'a.png')
  assert.match(destination.replace(/\\/g, '/'), /\/session\/\.dsh-browser\/shots\/a\.png$/)
})

test('artifact paths refuse a workspace symlink that escapes the workspace', () => {
  const root = mkdtempSync(join(tmpdir(), 'browser-policy-symlink-'))
  try {
    const outside = join(root, 'outside')
    const cwd = join(root, 'workspace')
    mkdirSync(outside, { recursive: true })
    mkdirSync(cwd, { recursive: true })
    symlinkSync(outside, join(cwd, '.dsh-browser'), process.platform === 'win32' ? 'junction' : 'dir')
    assert.throws(
      () => resolveArtifactPath(cwd, '.dsh-browser/shots', 'a.png'),
      /symbolic link|escapes/,
    )
    assert.throws(
      () => resolveUserPath(cwd, '.dsh-browser/shots/a.png', 'fallback.png'),
      /workspace/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
