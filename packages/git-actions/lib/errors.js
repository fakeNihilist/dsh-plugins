/**
 * Stable Host error vocabulary shared by the Git runner, Host service, and
 * Fetch route. Messages are technical details; the Client maps codes to
 * localized copy and never depends on Host wording.
 */

/** HTTP status for each stable error code. */
const STATUS_BY_CODE = Object.freeze({
  invalid_request: 400,
  method_not_allowed: 405,
  cancelled: 499,
  session_not_found: 404,
  session_busy: 409,
  remote_session_unsupported: 409,
  not_git_repo: 409,
  git_missing: 503,
  git_unavailable: 502,
  no_changes: 409,
  no_model: 409,
  no_commits: 409,
  detached_head: 409,
  no_remote: 409,
  no_upstream: 409,
  plan_stale: 409,
  staged_only_changes: 409,
  invalid_message: 400,
  commit_failed: 422,
  push_failed: 502,
  llm_failed: 502,
  empty_generation: 502,
  plan_invalid: 502,
  too_many_files: 422,
  llm_timeout: 504,
  status_timeout: 504,
  commit_timeout: 504,
  push_timeout: 504,
  upload_timeout: 504,
  repo_too_large: 422,
  unavailable: 503,
  internal: 500,
});

/**
 * An expected, client-actionable failure. `message` carries a short,
 * sanitized technical detail when one exists; `code` is the stable contract.
 */
export class GitActionsError extends Error {
  /**
   * @param {string} code - stable machine code.
   * @param {string} [message] - optional short technical detail.
   * @param {{ status?: number, cause?: unknown }} [options] - HTTP override and cause.
   */
  constructor(code, message = '', options = {}) {
    super(message.length > 0 ? message : code, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'GitActionsError';
    this.code = code;
    this.status = options.status ?? STATUS_BY_CODE[code] ?? 500;
  }
}

/**
 * Remove terminal control sequences, URL credentials, common token shapes,
 * and excess whitespace from text that may reach the browser.
 * @param {unknown} value - raw diagnostic text.
 * @param {number} [maxLength] - character cap including the ellipsis.
 * @returns {string} sanitized single-paragraph detail.
 */
export function sanitizeDetail(value, maxLength = 320) {
  let text = String(value ?? '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, ' ')
    .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s@]+)@/giu, '$1***@')
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-[A-Za-z0-9_-]{12,})\b/gu, '***')
    .replace(/\s+/gu, ' ')
    .trim();
  if (text.length > maxLength) text = `${text.slice(0, Math.max(0, maxLength - 1))}…`;
  return text;
}

/**
 * Convert one failure into the wire envelope shared by every route response.
 * @param {unknown} error - failure thrown by a Host operation.
 * @returns {{ status: number, body: { ok: false, error: { code: string, message: string } } }} wire shape.
 */
export function toErrorEnvelope(error) {
  if (error instanceof GitActionsError) {
    const message = sanitizeDetail(error.message);
    return {
      status: error.status,
      body: { ok: false, error: { code: error.code, message: message === error.code ? '' : message } },
    };
  }
  return {
    status: 500,
    body: { ok: false, error: { code: 'internal', message: '' } },
  };
}

/**
 * Test whether a thrown value is an abort caused by cancellation.
 * @param {unknown} error - thrown value.
 * @returns {boolean} true for an AbortError-like failure.
 */
export function isAbortError(error) {
  return error instanceof Error && (error.name === 'AbortError' || error.code === 'ABORT_ERR');
}
