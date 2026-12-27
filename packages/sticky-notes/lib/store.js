/**
 * Durable, user-scoped storage for sticky notes.
 *
 * Notes deliberately live outside workspaces and sessions: one JSON document
 * per DSH user under `<DSH_HOME>/storages/sticky-notes/notes.json`. The whole
 * document is validated and replaced atomically, so a crash during a write
 * leaves the previous notes intact.
 * Each note carries a server-incremented `version` for optimistic concurrency
 * and a `z` index for stacking; the array itself stays in creation order.
 *
 * @module dsh-plugin-sticky-notes/store
 */

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** On-disk document version. Bump only when a migration is supplied. */
export const STORE_VERSION = 1;

/** Route path used by the Host connection and the browser half. */
export const ROUTE_PATH = '/api/sticky-notes';

/** Hard limits shared by storage validation and the HTTP handler. */
export const MAX_NOTES = 50;
export const MAX_HTML_LENGTH = 20_000;
export const MAX_BODY_BYTES = 128 * 1024;
export const MIN_NOTE_WIDTH = 240;
export const MAX_NOTE_WIDTH = 480;
export const MIN_NOTE_HEIGHT = 220;
export const MAX_NOTE_HEIGHT = 640;
export const DEFAULT_NOTE_WIDTH = 300;
export const DEFAULT_NOTE_HEIGHT = 330;
export const DEFAULT_NOTE_COLOR = '#fff6bf';
export const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

const COORDINATE_LIMIT = 100_000;
const NO_STORE = { 'Cache-Control': 'no-store' };

/** A request-level validation failure with an HTTP status and stable code. */
export class NotesRequestError extends Error {
  /**
   * @param {number} status - HTTP status to return.
   * @param {string} code - Stable, non-sensitive error code.
   */
  constructor(status, code, details) {
    super(code);
    this.name = 'NotesRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function nonNegativeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Absolute path of the user's sticky-notes document.
 *
 * `DSH_HOME` wins when set, matching the rest of DSH's user state. An explicit
 * `fallbackHome` lets tests avoid reading the real user profile.
 *
 * @param {Record<string, string | undefined>} [env] - environment to inspect.
 * @param {string} [fallbackHome] - home directory used when DSH_HOME is absent.
 * @returns {string} path of the notes document.
 */
export function notesFilePath(env = process.env, fallbackHome = homedir()) {
  const configured = typeof env.DSH_HOME === 'string' ? env.DSH_HOME : '';
  const home = configured.length > 0 ? configured : join(env.USERPROFILE ?? env.HOME ?? fallbackHome, '.dsh');
  return join(home, 'storages', 'sticky-notes', 'notes.json');
}

/**
 * Validate a note sent by a client and strip it to known fields.
 *
 * @param {unknown} input - candidate note.
 * @returns {object} normalized note.
 * @throws {NotesRequestError} when any field is invalid.
 */
export function validateNote(input) {
  if (!isRecord(input)) throw new NotesRequestError(400, 'invalid_note');
  if (typeof input.id !== 'string' || !NOTE_ID_PATTERN.test(input.id)) {
    throw new NotesRequestError(400, 'invalid_note_id');
  }
  if (typeof input.html !== 'string') throw new NotesRequestError(400, 'invalid_note_html');
  if (input.html.length > MAX_HTML_LENGTH) throw new NotesRequestError(400, 'note_too_long');
  if (typeof input.color !== 'string' || !HEX_COLOR_PATTERN.test(input.color)) {
    throw new NotesRequestError(400, 'invalid_note_color');
  }
  if (
    !finiteNumber(input.x) ||
    !finiteNumber(input.y) ||
    Math.abs(input.x) > COORDINATE_LIMIT ||
    Math.abs(input.y) > COORDINATE_LIMIT
  ) {
    throw new NotesRequestError(400, 'invalid_note_position');
  }
  if (
    !finiteNumber(input.width) ||
    input.width < MIN_NOTE_WIDTH ||
    input.width > MAX_NOTE_WIDTH ||
    !finiteNumber(input.height) ||
    input.height < MIN_NOTE_HEIGHT ||
    input.height > MAX_NOTE_HEIGHT
  ) {
    throw new NotesRequestError(400, 'invalid_note_size');
  }
  const now = Date.now();
  const createdAt = nonNegativeInteger(input.createdAt) ? input.createdAt : now;
  const updatedAt = nonNegativeInteger(input.updatedAt) ? input.updatedAt : now;
  const z = input.z === undefined ? 0 : input.z;
  if (!nonNegativeInteger(z)) throw new NotesRequestError(400, 'invalid_note_z');
  return {
    id: input.id,
    html: input.html,
    color: input.color.toLowerCase(),
    x: Math.round(input.x),
    y: Math.round(input.y),
    width: Math.round(input.width),
    height: Math.round(input.height),
    z,
    createdAt,
    updatedAt,
  };
}

/** Lenient normalization for records read from disk; invalid records are skipped. */
function coerceStoredNote(raw, fallbackZ) {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !NOTE_ID_PATTERN.test(raw.id)) return null;
  const html = typeof raw.html === 'string' ? raw.html.slice(0, MAX_HTML_LENGTH) : '';
  const color =
    typeof raw.color === 'string' && HEX_COLOR_PATTERN.test(raw.color)
      ? raw.color.toLowerCase()
      : DEFAULT_NOTE_COLOR;
  const x = finiteNumber(raw.x) ? Math.round(clamp(raw.x, -COORDINATE_LIMIT, COORDINATE_LIMIT)) : 24;
  const y = finiteNumber(raw.y) ? Math.round(clamp(raw.y, -COORDINATE_LIMIT, COORDINATE_LIMIT)) : 24;
  const width = finiteNumber(raw.width)
    ? Math.round(clamp(raw.width, MIN_NOTE_WIDTH, MAX_NOTE_WIDTH))
    : DEFAULT_NOTE_WIDTH;
  const height = finiteNumber(raw.height)
    ? Math.round(clamp(raw.height, MIN_NOTE_HEIGHT, MAX_NOTE_HEIGHT))
    : DEFAULT_NOTE_HEIGHT;
  const z = nonNegativeInteger(raw.z) ? raw.z : fallbackZ;
  const version = nonNegativeInteger(raw.version) ? raw.version : 0;
  return {
    id: raw.id,
    html,
    color,
    x,
    y,
    width,
    height,
    z,
    version,
    createdAt: nonNegativeInteger(raw.createdAt) ? raw.createdAt : 0,
    updatedAt: nonNegativeInteger(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

/** Parse the persisted document; throws on corrupt JSON or an unsupported shape. */
function parseStoredDocument(raw) {
  if (!isRecord(raw) || raw.version !== STORE_VERSION || !Array.isArray(raw.notes)) {
    throw new Error('sticky-notes: unsupported store document');
  }
  const notes = [];
  const seen = new Set();
  for (const item of raw.notes) {
    const note = coerceStoredNote(item, notes.length);
    if (note === null || seen.has(note.id)) continue;
    seen.add(note.id);
    notes.push(note);
    if (notes.length >= MAX_NOTES) break;
  }
  const revision = nonNegativeInteger(raw.revision) ? raw.revision : 0;
  return { revision, notes };
}

function cloneNote(note) {
  return { ...note };
}

/**
 * Single-document note store. All reads and writes go through one instance so
 * mutations from multiple browser views cannot interleave inside the process.
 */
export class NotesStore {
  /**
   * @param {object} [options]
   * @param {string} [options.filePath] - override the document path.
   * @param {() => number} [options.now] - clock seam.
   * @param {{ warn?: Function }} [options.logger] - warning sink.
   */
  constructor(options = {}) {
    this.filePath = options.filePath ?? notesFilePath();
    this.now = options.now ?? (() => Date.now());
    this.logger = options.logger ?? console;
    this.revision = 0;
    this.notes = [];
    this.loaded = false;
    this.loading = null;
    this.queue = Promise.resolve();
  }

  async loadFromDisk() {
    let text;
    try {
      text = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if (error?.code === 'ENOENT') return { revision: 0, notes: [] };
      throw error;
    }
    try {
      return parseStoredDocument(JSON.parse(text));
    } catch {
      await this.setAsideUnreadableFile();
      return { revision: 0, notes: [] };
    }
  }

  async setAsideUnreadableFile() {
    const target = `${this.filePath}.corrupt-${this.now()}`;
    try {
      await rename(this.filePath, target);
    } catch (error) {
      this.logger?.warn?.('sticky-notes: unreadable notes file could not be backed up', error);
    }
  }

  async ensureLoaded() {
    if (this.loaded) return;
    if (this.loading === null) {
      this.loading = this.loadFromDisk()
        .then((state) => {
          this.revision = state.revision;
          this.notes = state.notes;
          this.loaded = true;
        })
        .finally(() => {
          this.loading = null;
        });
    }
    await this.loading;
  }

  /** Serialize a mutation behind earlier mutations and the initial load. */
  enqueue(task) {
    const run = this.queue.then(async () => {
      await this.ensureLoaded();
      return task();
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /**
   * Atomically replace the on-disk document, then commit it in memory.
   * A failed write leaves both disk and memory at the previous revision.
   */
  async persist(nextNotes, nextRevision) {
    const directory = dirname(this.filePath);
    await mkdir(directory, { recursive: true });
    const body = `${JSON.stringify({ version: STORE_VERSION, revision: nextRevision, notes: nextNotes }, null, 2)}\n`;
    const temporary = `${this.filePath}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`;
    try {
      await writeFile(temporary, body, { encoding: 'utf8', flag: 'wx' });
      await rename(temporary, this.filePath);
    } catch (error) {
      await rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
  }

  /**
   * Read a consistent snapshot. Returned notes are copies.
   * @returns {Promise<{ revision: number, notes: object[] }>} snapshot.
   */
  async snapshot() {
    await this.ensureLoaded();
    return { revision: this.revision, notes: this.notes.map(cloneNote) };
  }

  /**
   * Insert or replace a note at its stable creation-order position.
   * `baseVersion` guards against overwriting another view's edit.
   * @param {unknown} input - candidate note.
   * @param {number} [baseVersion] - version the caller last observed.
   * @returns {Promise<{ revision: number, note: object }>} committed revision and note.
   */
  async saveNote(input, baseVersion = 0) {
    if (!nonNegativeInteger(baseVersion)) throw new NotesRequestError(400, 'invalid_base_version');
    const candidate = validateNote(input);
    return this.enqueue(async () => {
      const index = this.notes.findIndex((note) => note.id === candidate.id);
      const existing = index === -1 ? undefined : this.notes[index];
      if (existing === undefined && this.notes.length >= MAX_NOTES) {
        throw new NotesRequestError(409, 'too_many_notes');
      }
      const expectedVersion = existing?.version ?? 0;
      if (baseVersion !== expectedVersion) {
        throw new NotesRequestError(409, 'conflict', {
          note: existing === undefined ? null : cloneNote(existing),
          revision: this.revision,
        });
      }
      const note = {
        ...candidate,
        version: expectedVersion + 1,
        createdAt: existing?.createdAt ?? candidate.createdAt,
        updatedAt: this.now(),
      };
      const nextNotes =
        index === -1
          ? [...this.notes, note]
          : this.notes.map((item, itemIndex) => (itemIndex === index ? note : item));
      const nextRevision = this.revision + 1;
      await this.persist(nextNotes, nextRevision);
      this.notes = nextNotes;
      this.revision = nextRevision;
      return { revision: this.revision, note: cloneNote(note) };
    });
  }

  /**
   * Delete a note by id. Deleting an already absent note is idempotent.
   * @param {unknown} rawId - candidate note id.
   * @param {number} [baseVersion] - version the caller last observed.
   * @returns {Promise<{ revision: number, id: string, deleted: boolean }>} result.
   */
  async deleteNote(rawId, baseVersion = 0) {
    if (typeof rawId !== 'string' || !NOTE_ID_PATTERN.test(rawId)) {
      throw new NotesRequestError(400, 'invalid_note_id');
    }
    if (!nonNegativeInteger(baseVersion)) throw new NotesRequestError(400, 'invalid_base_version');
    return this.enqueue(async () => {
      const existing = this.notes.find((note) => note.id === rawId);
      if (existing === undefined) {
        return { revision: this.revision, id: rawId, deleted: false };
      }
      if (baseVersion !== existing.version) {
        throw new NotesRequestError(409, 'conflict', {
          note: cloneNote(existing),
          revision: this.revision,
        });
      }
      const nextNotes = this.notes.filter((note) => note.id !== rawId);
      const nextRevision = this.revision + 1;
      await this.persist(nextNotes, nextRevision);
      this.notes = nextNotes;
      this.revision = nextRevision;
      return { revision: this.revision, id: rawId, deleted: true };
    });
  }
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...NO_STORE,
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/**
 * Owner-authenticated Fetch handler for reading and mutating sticky notes.
 * Registered behind `ctx.connection.fetch`, so DSH owns transport admission.
 *
 * @param {NotesStore} store - store used by this Host instance.
 * @param {Request} request - incoming authenticated request.
 * @param {{ error?: Function }} [logger] - unexpected-error sink.
 * @returns {Promise<Response>} JSON response.
 */
export async function handleNotesRequest(store, request, logger = console) {
  try {
    if (request.method === 'GET') {
      return jsonResponse(await store.snapshot());
    }
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'method_not_allowed' }, 405);
    }

    const declaredLength = Number(request.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: 'payload_too_large' }, 413);
    }
    let text;
    try {
      text = await request.text();
    } catch {
      return jsonResponse({ error: 'invalid_body' }, 400);
    }
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) {
      return jsonResponse({ error: 'payload_too_large' }, 413);
    }

    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      return jsonResponse({ error: 'invalid_json' }, 400);
    }
    if (!isRecord(payload)) return jsonResponse({ error: 'invalid_request' }, 400);

    if (payload.op === 'save') {
      if (!nonNegativeInteger(payload.baseVersion)) {
        return jsonResponse({ error: 'invalid_base_version' }, 400);
      }
      return jsonResponse(await store.saveNote(payload.note, payload.baseVersion));
    }
    if (payload.op === 'delete') {
      if (!nonNegativeInteger(payload.baseVersion)) {
        return jsonResponse({ error: 'invalid_base_version' }, 400);
      }
      return jsonResponse(await store.deleteNote(payload.id, payload.baseVersion));
    }
    return jsonResponse({ error: 'invalid_operation' }, 400);
  } catch (error) {
    if (error instanceof NotesRequestError) {
      const body = { error: error.code };
      if (error.details !== undefined) {
        body.note = error.details.note ?? null;
        body.revision = error.details.revision;
      }
      return jsonResponse(body, error.status);
    }
    logger?.error?.('sticky-notes: request failed', error);
    return jsonResponse({ error: 'internal_error' }, 500);
  }
}
