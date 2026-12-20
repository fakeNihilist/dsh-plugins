/** Expected HTTP-facing failure with a stable, non-secret error code. */
export class QuickHttpError extends Error {
  /**
   * @param {number} status - HTTP status to return.
   * @param {string} code - short machine-readable error code.
   */
  constructor(status, code) {
    super(code);
    this.name = "QuickHttpError";
    this.status = status;
    this.code = code;
  }
}
