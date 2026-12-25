/**
 * LAN address selection and source-network checks.
 *
 * Only RFC1918 IPv4 interfaces are eligible. A route probe (UDP connect, which
 * sends no packet) prefers the interface the host uses for its default route;
 * physical Wi-Fi/Ethernet names break ties ahead of common virtual adapters.
 * Incoming peers may be on another private subnet routed through the local
 * network; public, link-local, CGNAT and loopback-only ranges stay excluded
 * (loopback itself is always allowed for the local health check).
 */

import { createSocket } from "node:dgram";

export function parseIpv4(value) {
  if (typeof value !== "string") return undefined;
  const parts = value.split(".");
  if (parts.length !== 4) return undefined;
  const octets = [];
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/u.test(part)) return undefined;
    const number = Number(part);
    if (number > 255) return undefined;
    octets.push(number);
  }
  return octets;
}

export function isPrivateIpv4(value) {
  const octets = parseIpv4(value);
  if (octets === undefined) return false;
  return (
    octets[0] === 10 ||
    (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
    (octets[0] === 192 && octets[1] === 168)
  );
}

/** Remove IPv4-mapped IPv6 prefix and brackets for source comparisons. */
export function normalizePeerAddress(address) {
  let value = String(address ?? "").trim().toLowerCase();
  if (value.startsWith("::ffff:")) value = value.slice(7);
  if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1);
  return value;
}

export function isLoopbackAddress(address) {
  const value = normalizePeerAddress(address);
  return value === "::1" || value.startsWith("127.");
}

function ipv4ToInt(value) {
  const octets = parseIpv4(value);
  if (octets === undefined) return undefined;
  return (((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0);
}

/** Whether an IPv4 literal falls inside a CIDR such as 192.168.1.20/24. */
export function ipv4InCidr(address, cidr) {
  if (typeof cidr !== "string") return false;
  const [network, prefixText, extra] = cidr.split("/");
  if (extra !== undefined || prefixText === undefined || !/^\d{1,2}$/u.test(prefixText)) return false;
  const prefix = Number(prefixText);
  if (prefix < 0 || prefix > 32) return false;
  const addressInt = ipv4ToInt(normalizePeerAddress(address));
  const networkInt = ipv4ToInt(network);
  if (addressInt === undefined || networkInt === undefined) return false;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return ((addressInt & mask) >>> 0) === ((networkInt & mask) >>> 0);
}

/**
 * Loopback, direct peers in the selected interface's subnet, and peers on
 * other RFC1918 subnets. The latter are supported when the local router routes
 * between the phone's LAN segment and this computer's segment.
 */
export function isAllowedPeer(address, cidr) {
  const peer = normalizePeerAddress(address);
  if (isLoopbackAddress(peer)) return true;
  return ipv4InCidr(peer, cidr) || isPrivateIpv4(peer);
}

function isVirtualInterface(name) {
  return /(vethernet|wsl|docker|hyper-v|virtualbox|vmware|vmnet|vboxnet|loopback|tailscale|zerotier|wireguard|radmin|hamachi|npcap|bluetooth)/iu.test(
    name,
  );
}

function isPhysicalInterface(name) {
  return /(wi-?fi|wlan|wireless|ethernet|以太网|本地连接|^en\d|^eth\d|^wl|^enp|^wlp|^eno|^ens)/iu.test(name);
}

/**
 * Choose one private IPv4 LAN interface.
 *
 * @param {ReturnType<import("node:os").networkInterfaces>} interfaces
 * @param {{preferredAddress?: string}} [options]
 * @returns {{name: string, address: string, cidr: string} | undefined}
 */
export function pickLanAddress(interfaces, options = {}) {
  const candidates = [];
  let index = 0;
  for (const [name, entries] of Object.entries(interfaces ?? {})) {
    for (const entry of entries ?? []) {
      const family = entry.family === 4 ? "IPv4" : entry.family;
      if (family !== "IPv4" || entry.internal === true || !isPrivateIpv4(entry.address)) continue;
      const virtual = isVirtualInterface(name);
      if (virtual) continue;
      let score = 0;
      if (entry.address === options.preferredAddress) score += 100;
      if (isPhysicalInterface(name)) score += 20;
      if (entry.address.startsWith("192.168.")) score += 5;
      candidates.push({
        name,
        address: entry.address,
        cidr: typeof entry.cidr === "string" && entry.cidr.includes("/") ? entry.cidr : `${entry.address}/24`,
        score,
        index: index++,
      });
    }
  }
  candidates.sort((left, right) => right.score - left.score || left.index - right.index);
  const selected = candidates[0];
  if (selected === undefined) return undefined;
  return { name: selected.name, address: selected.address, cidr: selected.cidr };
}

/** Ask the OS which local IPv4 it would use for a default route (no packets sent). */
export function probeDefaultAddress(timeoutMs = 250) {
  return new Promise((resolve) => {
    let socket;
    let settled = false;
    const finish = (address) => {
      if (settled) return;
      settled = true;
      try {
        socket?.close();
      } catch {
        // Already closed.
      }
      resolve(address);
    };
    try {
      socket = createSocket("udp4");
      socket.once("error", () => finish(undefined));
      socket.setTimeout(timeoutMs, () => finish(undefined));
      socket.connect(53, "8.8.8.8", () => {
        try {
          finish(socket.address().address);
        } catch {
          finish(undefined);
        }
      });
    } catch {
      finish(undefined);
    }
  });
}
