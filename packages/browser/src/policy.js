/**
 * URL, network, and artifact-path policy for the browser plugin.
 *
 * The model may navigate anywhere the user can reach, but this module keeps the
 * plugin from becoming a confused deputy: only HTTP(S) (and optionally file:)
 * targets are navigable, cloud metadata endpoints are always refused, and
 * artifact paths stay inside the session workspace unless an absolute output
 * directory was configured on purpose.
 *
 * @module dsh-plugin-browser/policy
 */

import { existsSync, realpathSync } from 'node:fs'
import { promises as dns } from 'node:dns'
import { isIP } from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'

/** Error carrying a stable machine-readable code for tool failures. */
export class BrowserPolicyError extends Error {
  /**
   * @param {string} code - stable failure code.
   * @param {string} message - model-facing explanation.
   */
  constructor(code, message) {
    super(message)
    this.name = 'BrowserPolicyError'
    this.code = code
  }
}

/** Hosts that only resolve to a loopback address. */
const LOOPBACK_NAMES = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost'])

/** Cloud metadata endpoints are refused under every private-network policy. */
const METADATA_HOSTS = new Set([
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'metadata.azure.internal',
])

/** Exact metadata addresses (IPv4 and IPv6). */
const METADATA_ADDRESSES = new Set([
  '169.254.169.254',
  '169.254.170.2',
  '100.100.100.200',
  'fd00:ec2::254',
])

/** Windows device names that cannot be used as a file basename. */
const RESERVED_FILENAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i

/** Strip a trailing dot and surrounding brackets from a hostname. */
function normalizeHostname(hostname) {
  let host = String(hostname).trim().toLowerCase()
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  if (host.endsWith('.')) host = host.slice(0, -1)
  return host
}

/** Whether a hostname is a literal loopback name rather than an IP. */
function isLoopbackName(hostname) {
  const host = normalizeHostname(hostname)
  return LOOPBACK_NAMES.has(host) || host.endsWith('.localhost')
}

/** Parse one IPv4 dotted quad into four octets, or null. */
function parseIPv4(address) {
  const parts = address.split('.')
  if (parts.length !== 4) return null
  const octets = parts.map((part) => Number(part))
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null
  return octets
}

/**
 * Parse an IPv6 literal into eight 16-bit groups, including compressed
 * (`::`) and embedded dotted-quad forms. Returns null for malformed input.
 */
function parseIPv6(address) {
  const host = normalizeHostname(address)
  if (host.indexOf('::') !== host.lastIndexOf('::')) return null
  const parseSide = (part) => {
    if (!part) return []
    const groups = []
    const pieces = part.split(':')
    for (let index = 0; index < pieces.length; index += 1) {
      const piece = pieces[index]
      if (piece.includes('.')) {
        if (index !== pieces.length - 1) return null
        const octets = parseIPv4(piece)
        if (!octets) return null
        groups.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3])
        continue
      }
      if (!/^[0-9a-f]{1,4}$/i.test(piece)) return null
      groups.push(Number.parseInt(piece, 16))
    }
    return groups
  }
  const compressed = host.indexOf('::')
  if (compressed >= 0) {
    const head = parseSide(host.slice(0, compressed))
    const tail = parseSide(host.slice(compressed + 2))
    if (!head || !tail) return null
    const missing = 8 - head.length - tail.length
    if (missing < 1) return null
    return [...head, ...Array(missing).fill(0), ...tail]
  }
  const groups = parseSide(host)
  return groups && groups.length === 8 ? groups : null
}

/** Classify four IPv4 octets into the policy vocabulary. */
function classifyIPv4Octets(octets) {
  if (!octets) return 'blocked'
  const [a, b] = octets
  const dotted = octets.join('.')
  if (METADATA_ADDRESSES.has(dotted)) return 'metadata'
  if (a === 127) return 'loopback'
  if (a === 0) return 'blocked'
  if (a === 10) return 'private'
  if (a === 172 && b >= 16 && b <= 31) return 'private'
  if (a === 192 && b === 168) return 'private'
  if (a === 169 && b === 254) return 'link-local'
  if (a === 100 && b >= 64 && b <= 127) return 'private'
  if (a >= 224) return 'blocked'
  return 'public'
}

/** Classify one IP address into the policy vocabulary. */
export function classifyAddress(address) {
  const host = normalizeHostname(address)
  if (METADATA_ADDRESSES.has(host)) return 'metadata'

  const version = isIP(host)
  if (version === 6) {
    const groups = parseIPv6(host)
    if (!groups) return 'blocked'
    const bytes = groups.flatMap((group) => [group >> 8, group & 0xff])
    if (bytes.every((byte) => byte === 0)) return 'blocked'
    if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return 'loopback'
    const ipv4At = (offset) => classifyIPv4Octets(bytes.slice(offset, offset + 4))
    // IPv4-mapped (::ffff:0:0/96) and deprecated IPv4-compatible (::/96).
    if (bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff) {
      return ipv4At(12)
    }
    if (bytes.slice(0, 12).every((byte) => byte === 0)) return ipv4At(12)
    // NAT64, 6to4 and Teredo embed an IPv4 destination; classify that too so
    // transition prefixes cannot smuggle private/metadata addresses through.
    if (groups[0] === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((group) => group === 0)) {
      return ipv4At(12)
    }
    if (groups[0] === 0x2002) return ipv4At(2)
    if (groups[0] === 0x2001 && groups[1] === 0) {
      return classifyIPv4Octets(bytes.slice(12, 16).map((byte) => byte ^ 0xff))
    }
    if ((bytes[0] & 0xfe) === 0xfc) return 'private'
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return 'link-local'
    if (bytes[0] === 0xff) return 'blocked'
    return 'public'
  }

  if (version === 4) return classifyIPv4Octets(parseIPv4(host))
  return 'public'
}

/** Classify a hostname that may be an IP, a loopback name, or a DNS name. */
export function classifyHost(hostname) {
  const host = normalizeHostname(hostname)
  if (!host) return 'blocked'
  if (isLoopbackName(host)) return 'loopback'
  if (METADATA_HOSTS.has(host) || host.endsWith('.internal')) return 'metadata'
  if (host.endsWith('.local')) return 'private'
  if (isIP(host)) return classifyAddress(host)
  return 'public'
}

/**
 * Whether a classified destination is allowed by the configured policy.
 *
 * `all` still refuses metadata; `loopback` allows only loopback; `none`
 * refuses every non-public destination.
 */
function allowsClass(classification, allowPrivateNetwork) {
  if (classification === 'metadata' || classification === 'blocked') return false
  if (classification === 'public') return true
  if (allowPrivateNetwork === 'all') return true
  if (allowPrivateNetwork === 'loopback') return classification === 'loopback'
  return false
}

/** Resolve a DNS name to every address, with a bounded wait. */
async function resolveAddresses(hostname) {
  let timer
  try {
    const lookup = dns.lookup(hostname, { all: true, verbatim: true })
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('dns lookup timeout')), 3000)
    })
    const results = await Promise.race([lookup, timeout])
    const addresses = results.map((entry) => entry.address)
    return addresses.length > 0 ? addresses : null
  } catch {
    // Fail closed. A temporary DNS failure must not turn into permission to
    // let Chromium resolve the same hostname again without policy review.
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Normalize user/model input into an absolute navigable URL.
 *
 * A bare host is upgraded to HTTPS, except loopback names which default to
 * HTTP because local dev servers rarely serve TLS.
 *
 * @param {string} input - URL or bare host.
 * @param {{ allowFileUrls?: boolean }} [options]
 * @returns {string} normalized absolute URL.
 */
export function normalizeBrowserUrl(input, options = {}) {
  const raw = String(input ?? '').trim()
  if (!raw) throw new BrowserPolicyError('invalid_url', 'A URL is required')

  if (/^about:/i.test(raw)) {
    if (raw.toLowerCase() === 'about:blank') return 'about:blank'
    throw new BrowserPolicyError('invalid_url', 'Only about:blank is navigable')
  }

  if (/^(javascript|data|blob|chrome|devtools|view-source|chrome-extension):/i.test(raw)) {
    throw new BrowserPolicyError('invalid_url', 'That protocol is not allowed')
  }
  if (/^file:/i.test(raw)) {
    if (!options.allowFileUrls) throw new BrowserPolicyError('invalid_url', 'file: URLs are disabled')
    return new URL(raw).href
  }

  const schemeMatch = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw)
  const scheme = schemeMatch?.[1]?.toLowerCase()
  if (scheme && !['http', 'https'].includes(scheme)) {
    throw new BrowserPolicyError('invalid_url', `Protocol ${scheme}: is not allowed`)
  }

  let candidate = raw
  if (!scheme) {
    if (raw.startsWith('//')) {
      candidate = `https:${raw}`
    } else {
      const hostPart = raw.split('/')[0]
      const hostname = hostPart.replace(/:\d+$/, '').replace(/^\[|\]$/g, '')
      const protocol = isLoopbackName(hostname) || classifyHost(hostname) === 'loopback' ? 'http' : 'https'
      candidate = `${protocol}://${raw}`
    }
  }

  let url
  try {
    url = new URL(candidate)
  } catch {
    throw new BrowserPolicyError('invalid_url', `Cannot parse URL: ${input}`)
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new BrowserPolicyError('invalid_url', `Protocol ${url.protocol} is not allowed`)
  }
  if (url.username || url.password) {
    throw new BrowserPolicyError('invalid_url', 'URLs with embedded credentials are not allowed')
  }
  return url.href
}

/**
 * Refuse a normalized URL whose destination violates the network policy.
 *
 * @param {string} urlString - normalized absolute URL.
 * @param {{ allowPrivateNetwork?: 'all'|'loopback'|'none', allowFileUrls?: boolean }} [options]
 * @returns {Promise<void>} resolves when the destination is allowed.
 */
export async function assertAllowedUrl(urlString, options = {}) {
  const allowPrivateNetwork = options.allowPrivateNetwork ?? 'loopback'
  if (urlString === 'about:blank') return
  const url = new URL(urlString)

  if (url.protocol === 'file:') {
    if (!options.allowFileUrls) throw new BrowserPolicyError('policy_denied', 'file: URLs are disabled')
    return
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new BrowserPolicyError('invalid_url', `Protocol ${url.protocol} is not allowed`)
  }

  const host = normalizeHostname(url.hostname)
  const literal = classifyHost(host)
  if (literal !== 'public') {
    if (!allowsClass(literal, allowPrivateNetwork)) {
      throw new BrowserPolicyError(
        'policy_denied',
        `Destination ${host} is ${literal} and allowPrivateNetwork=${allowPrivateNetwork}`,
      )
    }
    return
  }

  // A DNS name: resolve it so a public-looking hostname cannot point at the
  // loopback interface or a metadata service.
  const addresses = await resolveAddresses(host)
  if (addresses === null || addresses.length === 0) {
    throw new BrowserPolicyError('dns_failed', `DNS lookup failed for ${host}; navigation refused`)
  }
  for (const address of addresses) {
    const classification = classifyAddress(address)
    if (!allowsClass(classification, allowPrivateNetwork)) {
      throw new BrowserPolicyError(
        'policy_denied',
        `Destination ${host} resolves to ${address} (${classification}), which allowPrivateNetwork=${allowPrivateNetwork} refuses`,
      )
    }
  }
}

/**
 * Apply the HTTP(S) network policy to an HTTP, HTTPS, WebSocket, or file URL.
 * WebSocket schemes are normalized to their HTTP transport for classification.
 *
 * @param {string} urlString - absolute request URL.
 * @param {{ allowPrivateNetwork?: 'all'|'loopback'|'none', allowFileUrls?: boolean }} [options]
 * @returns {Promise<void>}
 */
export async function assertAllowedNetworkUrl(urlString, options = {}) {
  let target = String(urlString ?? '')
  try {
    const url = new URL(target)
    if (url.protocol === 'ws:') url.protocol = 'http:'
    else if (url.protocol === 'wss:') url.protocol = 'https:'
    target = url.toString()
  } catch {
    // assertAllowedUrl reports the malformed URL below.
  }
  return assertAllowedUrl(target, options)
}

/**
 * Resolve one hostname to a single pinned address that satisfies the network
 * policy. The proxy connects to this exact address, removing the DNS-rebinding
 * window between policy validation and Chromium's own connection.
 *
 * @param {string} hostname - host without port or brackets.
 * @param {{ allowPrivateNetwork?: 'all'|'loopback'|'none' }} [options]
 * @returns {Promise<string>} pinned IP literal (or loopback literal).
 */
export async function resolveAllowedHost(hostname, options = {}) {
  const allowPrivateNetwork = options.allowPrivateNetwork ?? 'loopback';
  const host = normalizeHostname(hostname);
  if (!host) throw new BrowserPolicyError('blocked', 'Destination host is empty');
  if (isIP(host)) {
    const classification = classifyAddress(host);
    if (!allowsClass(classification, allowPrivateNetwork)) {
      throw new BrowserPolicyError(
        'policy_denied',
        `Destination ${host} is ${classification} and allowPrivateNetwork=${allowPrivateNetwork}`,
      );
    }
    return host;
  }
  if (isLoopbackName(host)) {
    if (!allowsClass('loopback', allowPrivateNetwork)) {
      throw new BrowserPolicyError(
        'policy_denied',
        `Destination ${host} is loopback and allowPrivateNetwork=${allowPrivateNetwork}`,
      );
    }
    return host === 'localhost' || host.endsWith('.localhost') ? '127.0.0.1' : '::1';
  }
  const literal = classifyHost(host);
  if (literal !== 'public' && !allowsClass(literal, allowPrivateNetwork)) {
    throw new BrowserPolicyError(
      'policy_denied',
      `Destination ${host} is ${literal} and allowPrivateNetwork=${allowPrivateNetwork}`,
    )
  }
  if (literal === 'metadata' || literal === 'blocked') {
    throw new BrowserPolicyError('policy_denied', `Destination ${host} is ${literal}`)
  }
  const addresses = await resolveAddresses(host);
  if (addresses === null || addresses.length === 0) {
    throw new BrowserPolicyError('dns_failed', `DNS lookup failed for ${host}; navigation refused`);
  }
  let pinnedV4 = null;
  let pinned = null;
  for (const address of addresses) {
    const classification = classifyAddress(address);
    if (!allowsClass(classification, allowPrivateNetwork)) {
      throw new BrowserPolicyError(
        'policy_denied',
        `Destination ${host} resolves to ${address} (${classification}), which allowPrivateNetwork=${allowPrivateNetwork} refuses`,
      );
    }
    if (pinned === null) pinned = address;
    if (pinnedV4 === null && isIP(address) === 4) pinnedV4 = address;
  }
  // Prefer IPv4 for compatibility on hosts with a broken IPv6 route; every
  // returned address already passed the policy above.
  return pinnedV4 ?? pinned;
}

/**
 * Make one filename safe on every supported platform without changing its
 * extension when one is present.
 */
export function sanitizeFilename(name, fallback = 'download') {
  const flattened = String(name ?? '').replace(/[\\/]+/g, '/')
  const raw = flattened.slice(flattened.lastIndexOf('/') + 1).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
  const collapsed = raw.replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '')
  const candidate = collapsed.slice(0, 120)
  if (!candidate) return fallback
  return RESERVED_FILENAMES.test(candidate) ? `_${candidate}` : candidate
}

/** Resolve the nearest existing ancestor to collapse symlinks in existing segments. */
function realishPath(input) {
  let current = resolve(input)
  const suffix = []
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) break
    suffix.unshift(basename(current))
    current = parent
  }
  try {
    return join(realpathSync(current), ...suffix)
  } catch {
    return resolve(input)
  }
}

/** Whether `candidate` is the root itself or lives under it. */
export function isWithin(root, candidate) {
  const rootPath = resolve(root)
  const candidatePath = resolve(candidate)
  const rel = relative(rootPath, candidatePath)
  if (rel === '') return true
  return !rel.startsWith('..') && !isAbsolute(rel)
}

/**
 * Resolve an artifact destination inside a configured output directory.
 *
 * @param {string} cwd - session workspace.
 * @param {string} configuredDir - relative to the workspace, or absolute.
 * @param {string} name - file basename.
 * @returns {string} absolute destination path; the directory is not created.
 */
export function resolveArtifactPath(cwd, configuredDir, name) {
  const root = isAbsolute(configuredDir) ? resolve(configuredDir) : resolve(cwd, configuredDir)
  const destination = resolve(root, sanitizeFilename(name))
  if (!isWithin(root, destination)) {
    throw new BrowserPolicyError('policy_denied', `Artifact path escapes ${root}`)
  }
  const realDestination = realishPath(destination)
  if (!isWithin(realishPath(root), realDestination)) {
    throw new BrowserPolicyError('policy_denied', `Artifact path escapes ${root} through a symbolic link`)
  }
  if (!isAbsolute(configuredDir) && !isWithin(realishPath(cwd), realDestination)) {
    throw new BrowserPolicyError('policy_denied', 'Artifact path escapes the workspace through a symbolic link')
  }
  return destination
}

/**
 * Resolve a model/consumer-provided output path. Absolute paths are accepted
 * only when they stay inside the workspace; relative paths resolve against it.
 */
export function resolveUserPath(cwd, input, fallbackName) {
  const value = String(input ?? '').trim()
  if (!value) return resolveArtifactPath(cwd, '.dsh-browser', fallbackName)
  const destination = isAbsolute(value) ? resolve(value) : resolve(cwd, value)
  if (!isWithin(cwd, destination) || !isWithin(realishPath(cwd), realishPath(destination))) {
    throw new BrowserPolicyError('policy_denied', 'Output path must stay inside the workspace')
  }
  return destination
}
