/**
 * Secret redaction for the Router's own derived data.
 *
 * Sidecar briefs and dispatch history are derived from session text that may
 * contain pasted credentials. The user's task text that is actually delivered
 * to a target session is never rewritten; only the Router's stored/derived
 * copies (briefs and dispatch rows) are.
 */

/** Full PEM private key blocks, including a truncated block without an END. */
const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----|$)/g;

/**
 * Secret-named key/value pairs in JSON, YAML, `.env` and headers.
 *
 * - The key must end with a secret word (or its compound form), so
 *   `max_tokens`, `input_tokens`, `total_tokens` and `maxToken` counters are
 *   never treated as secrets.
 * - Quoted keys and values are matched as units, so a quoted value with
 *   spaces, commas or escaped quotes is masked without spilling into the next
 *   field.
 * - The key may be quoted (`"api_key": "..."`, `'password': '...'`) or bare
 *   (`password: '...'`, `GITHUB_TOKEN=...`, `NPM_TOKEN=...`).
 */
const SECRET_KEY_VALUE =
  /(?<![A-Za-z0-9_.-])(["']?)([A-Za-z0-9_.-]{0,80}(?:api[_-]?key|private[_-]?key|secret[_-]?key|access[_-]?key|token|secret|password|passwd|authorization|credentials?))\1(\s*[:=]\s*)((?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?:Bearer|Basic|Token)\s+[^\s,;}\]"']+|[^\s,;}\]"'{\[]+))/gi;

function normalizeKeyName(raw) {
  return String(raw)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

/** Token counts such as `max_tokens`, `input_tokens`, `maxToken` are not secrets. */
function isTokenCounterKey(rawKey) {
  const key = normalizeKeyName(rawKey);
  if (!/(?:^|_)tokens?$/.test(key)) return false;
  return /(?:^|_)(?:max|min|total|input|output|prompt|completion|context|budget|reserved|available|used|remaining)(?:_|$)/.test(
    key.replace(/_?tokens?$/, ''),
  );
}

/** Mask one secret-named key/value pair while keeping key and separator intact. */
function replaceSecretPair(match, quote, rawKey, separator, rawValue) {
  if (isTokenCounterKey(rawKey)) return match;
  let value = rawValue;
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1);
  }
  const trimmed = value.trim();
  if (!trimmed || /^\*+$/.test(trimmed)) return match;
  // Keep the auth scheme for the dedicated token rules below so
  // `Authorization: Bearer ***` / `Basic ***` stays readable.
  if (
    /authorization$/.test(normalizeKeyName(rawKey)) &&
    /^(?:Bearer|Basic)\s+\S+$/i.test(trimmed)
  ) {
    return match;
  }
  return `${quote}${rawKey}${quote}${separator}***`;
}

/** Basic credentials are base64; require base64-ish signs so prose stays intact. */
function looksLikeBasicCredential(token) {
  if (/[0-9+/=]/.test(token)) return true;
  return (token.match(/[A-Z]/g) ?? []).length >= 2;
}

const PATTERNS = [
  // PEM private key blocks: RSA/EC/OPENSSH/ENCRYPTED/PGP, plus truncated blocks.
  { pattern: PRIVATE_KEY_BLOCK, replace: '***' },
  // Secret-named key/value pairs in JSON, YAML, .env and headers.
  { pattern: SECRET_KEY_VALUE, replace: replaceSecretPair },
  // sk-… API keys (DeepSeek, OpenAI, Anthropic-compatible providers).
  { pattern: /\bsk-[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g, replace: 'sk-***' },
  // GitHub classic (ghp_/gho_/ghu_/ghs_/ghr_) and fine-grained tokens.
  {
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{6,}|github_pat_[A-Za-z0-9_]{6,})(?![A-Za-z0-9_])/g,
    replace: '***',
  },
  // Slack tokens: xoxb-, xoxp-, xoxa-, xoxr-, xoxs- and friends.
  { pattern: /\bxox[a-z]?-[A-Za-z0-9-]{6,}(?![A-Za-z0-9-])/gi, replace: '***' },
  // AWS access key ids (AKIA/ASIA prefix; real ids carry 16 uppercase chars).
  { pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{12,}\b/g, replace: '***' },
  // Google API keys.
  { pattern: /\bAIza[0-9A-Za-z_-]{8,}(?![0-9A-Za-z_-])/g, replace: '***' },
  // Authorization headers and standalone Bearer tokens.
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, replace: 'Bearer ***' },
  // Basic auth: require a base64-looking payload so "basic authentication"
  // prose is not redacted.
  {
    pattern: /\bBasic\s+([A-Za-z0-9+/]{4,}={0,2})(?![A-Za-z0-9+/=])/g,
    replace: (match, token) => (looksLikeBasicCredential(token) ? 'Basic ***' : match),
  },
  // Standalone JWTs (header.payload.signature, base64url).
  {
    pattern: /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}={0,2}(?![A-Za-z0-9_-])/g,
    replace: '***',
  },
];

/**
 * Mask credential-looking spans in one string.
 *
 * @param {unknown} value Input text.
 * @returns {string} Redacted text (`''` for non-strings).
 */
export function redactSecrets(value) {
  if (typeof value !== 'string' || value.length === 0) return '';
  let out = value;
  for (const { pattern, replace } of PATTERNS) out = out.replace(pattern, replace);
  return out;
}

/**
 * Redact every user-visible text field of a brief before it is persisted or
 * handed to the Router Agent.
 *
 * @param {object} brief Brief produced by the pipeline.
 * @returns {object} the same brief shape with redacted text.
 */
export function redactBrief(brief) {
  return {
    ...brief,
    title: redactSecrets(brief.title),
    nativeTitle: typeof brief.nativeTitle === 'string' ? redactSecrets(brief.nativeTitle) : brief.nativeTitle,
    overview: redactSecrets(brief.overview),
    decisions: (brief.decisions ?? []).map((line) => redactSecrets(line)),
    topics: (brief.topics ?? []).map((line) => redactSecrets(line)),
    files: (brief.files ?? []).map((line) => redactSecrets(line)),
    manual: {
      ...(brief.manual ?? {}),
      title: brief.manual?.title ? redactSecrets(brief.manual.title) : null,
      overview: brief.manual?.overview ? redactSecrets(brief.manual.overview) : null,
    },
    boundaries: (brief.boundaries ?? []).map((boundary) => ({
      ...boundary,
      label: redactSecrets(boundary.label),
    })),
  };
}
