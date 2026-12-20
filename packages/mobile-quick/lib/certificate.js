/**
 * Persistent self-signed HTTPS certificate for the current LAN IPv4 address.
 *
 * The certificate and private key live under the plugin's private state
 * directory, never in the repository. A certificate is reused only while it
 * matches the selected address, its private key, and its validity window.
 */

import { createPrivateKey, X509Certificate } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { generate as defaultGenerate } from "selfsigned";

const CERT_FILE = "server-cert.pem";
const KEY_FILE = "server-key.pem";
const VALIDITY_MS = 365 * 24 * 60 * 60 * 1000;
const MIN_REMAINING_MS = 7 * 24 * 60 * 60 * 1000;

async function restrictFile(file) {
  try {
    await chmod(file, 0o600);
  } catch {
    // Windows does not expose POSIX modes through chmod.
  }
}

function certificateUsable(certPem, keyPem, address, now) {
  try {
    const certificate = new X509Certificate(certPem);
    const validFrom = Date.parse(certificate.validFrom);
    const validTo = Date.parse(certificate.validTo);
    return (
      certificate.checkIP(address) !== undefined &&
      certificate.checkPrivateKey(createPrivateKey(keyPem)) &&
      validFrom <= now + 5 * 60 * 1000 &&
      validTo > now + MIN_REMAINING_MS
    );
  } catch {
    return false;
  }
}

/**
 * Load a matching certificate or generate and persist a new self-signed leaf.
 *
 * @param {object} options
 * @param {string} options.directory - private directory for the pair.
 * @param {string} options.address - LAN IPv4 literal to place in the SAN.
 * @param {() => number} [options.now]
 * @param {Function} [options.generateImpl] - test seam for selfsigned.generate.
 */
export async function ensureCertificate(options) {
  const { directory, address } = options;
  const now = (options.now ?? Date.now)();
  const generate = options.generateImpl ?? defaultGenerate;
  const certFile = join(directory, CERT_FILE);
  const keyFile = join(directory, KEY_FILE);

  try {
    const [cert, key] = await Promise.all([readFile(certFile, "utf8"), readFile(keyFile, "utf8")]);
    if (certificateUsable(cert, key, address, now)) return { cert, key, reused: true };
  } catch {
    // Missing, unreadable, or partial material is replaced below.
  }

  const generated = await generate(
    [{ name: "commonName", value: address }],
    {
      keyType: "ec",
      curve: "P-256",
      algorithm: "sha256",
      notBeforeDate: new Date(now - 5 * 60 * 1000),
      notAfterDate: new Date(now + VALIDITY_MS),
      extensions: [
        { name: "basicConstraints", cA: false, critical: true },
        { name: "keyUsage", digitalSignature: true, critical: true },
        { name: "extKeyUsage", serverAuth: true },
        { name: "subjectAltName", altNames: [{ type: 7, ip: address }] },
      ],
    },
  );
  if (
    typeof generated?.cert !== "string" ||
    typeof generated?.private !== "string" ||
    !certificateUsable(generated.cert, generated.private, address, now)
  ) {
    throw new Error("certificate generation did not produce usable TLS material");
  }

  await mkdir(directory, { recursive: true, mode: 0o700 });
  await Promise.all([
    writeFile(keyFile, generated.private, { encoding: "utf8", mode: 0o600 }),
    writeFile(certFile, generated.cert, { encoding: "utf8", mode: 0o644 }),
  ]);
  await restrictFile(keyFile);
  return { cert: generated.cert, key: generated.private, reused: false };
}
