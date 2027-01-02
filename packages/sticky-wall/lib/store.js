/**
 * Durable, user-scoped storage for the sticky wall.
 *
 * One validated JSON document per DSH user lives under
 * `<DSH_HOME>/storages/sticky-wall/wall.json`. The wall is a 4 × 4 grid:
 * every note stores its top-left cell, a 1×1 or 2×2 footprint, and a small
 * tilt. The whole document is replaced atomically, so a failed write leaves
 * the previous wall intact. Layout-only edits such as dragging or resizing
 * touch several notes together and therefore go through `saveNotes`.
 *
 * Legacy version-1 documents (floating notes with HTML, pixel positions and
 * sizes) are converted into 1×1 wall notes on first read. The original file is
 * copied to `wall.json.v1.bak` before the first v2 write can replace it.
 *
 * @module dsh-plugin-sticky-wall/store
 */

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** On-disk document version. Version 1 is migrated on read. */
export const STORE_VERSION = 2;
export const LEGACY_STORE_VERSION = 1;

/** Route path used by the Host connection and the browser half. */
export const ROUTE_PATH = '/api/sticky-wall';

/** Wall shape and hard limits shared by storage validation and the UI. */
export const GRID_COLUMNS = 4;
export const GRID_ROWS = 4;
export const MAX_NOTES = GRID_COLUMNS * GRID_ROWS;
export const MAX_TITLE_LENGTH = 80;
export const MAX_BODY_LENGTH = 4_000;
export const MAX_BODY_BYTES = 128 * 1024;
export const DEFAULT_NOTE_COLOR = '#ffe6a3';
export const MIN_TILT = -6;
export const MAX_TILT = 6;
export const DEFAULT_TILTS = Object.freeze([-1.5, 1, -1, 1.5, -0.5, 0.5, 2, -2]);
export const NOTE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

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

function nonNegativeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function roundTilt(value) {
  return Math.round(clamp(value, MIN_TILT, MAX_TILT) * 10) / 10;
}

/**
 * Absolute path of the user's sticky-wall document.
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
  return join(home, 'storages', 'sticky-wall', 'wall.json');
}

/** Whether two note rectangles share at least one grid cell. */
export function notesOverlap(a, b) {
  return (
    a.col < b.col + b.w &&
    a.col + a.w > b.col &&
    a.row < b.row + b.h &&
    a.row + a.h > b.row
  );
}

/** Whether a note rectangle sits inside the 4 × 4 wall. */
export function isWithinGrid(note) {
  return (
    Number.isInteger(note.col) &&
    Number.isInteger(note.row) &&
    Number.isInteger(note.w) &&
    Number.isInteger(note.h) &&
    note.w >= 1 &&
    note.w <= 2 &&
    note.h >= 1 &&
    note.h <= 2 &&
    note.col >= 0 &&
    note.row >= 0 &&
    note.col + note.w <= GRID_COLUMNS &&
    note.row + note.h <= GRID_ROWS
  );
}

/** Whether every note fits inside the wall and no two rectangles overlap. */
export function layoutIsValid(notes) {
  if (!Array.isArray(notes) || notes.length > MAX_NOTES) return false;
  for (let index = 0; index < notes.length; index += 1) {
    const note = notes[index];
    if (!isWithinGrid(note)) return false;
    for (let other = 0; other < index; other += 1) {
      if (notesOverlap(note, notes[other])) return false;
    }
  }
  return true;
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
  if (typeof input.title !== 'string') throw new NotesRequestError(400, 'invalid_note_title');
  if (typeof input.body !== 'string') throw new NotesRequestError(400, 'invalid_note_body');
  const title = input.title.trim();
  const body = input.body.replace(/\r\n?/g, '\n');
  if (title.length > MAX_TITLE_LENGTH) throw new NotesRequestError(400, 'title_too_long');
  if (body.length > MAX_BODY_LENGTH) throw new NotesRequestError(400, 'body_too_long');
  if (typeof input.color !== 'string' || !HEX_COLOR_PATTERN.test(input.color)) {
    throw new NotesRequestError(400, 'invalid_note_color');
  }
  if (!finiteNumber(input.tilt) || input.tilt < MIN_TILT || input.tilt > MAX_TILT) {
    throw new NotesRequestError(400, 'invalid_note_tilt');
  }
  const layout = { col: input.col, row: input.row, w: input.w, h: input.h };
  if (
    !Number.isInteger(layout.col) ||
    !Number.isInteger(layout.row) ||
    !Number.isInteger(layout.w) ||
    !Number.isInteger(layout.h) ||
    layout.w < 1 ||
    layout.w > 2 ||
    layout.h < 1 ||
    layout.h > 2 ||
    !isWithinGrid(layout)
  ) {
    throw new NotesRequestError(400, 'invalid_note_placement');
  }
  const now = Date.now();
  const createdAt = nonNegativeInteger(input.createdAt) ? input.createdAt : now;
  const updatedAt = nonNegativeInteger(input.updatedAt) ? input.updatedAt : now;
  return {
    id: input.id,
    title,
    body,
    color: input.color.toLowerCase(),
    col: layout.col,
    row: layout.row,
    w: layout.w,
    h: layout.h,
    tilt: roundTilt(input.tilt),
    createdAt,
    updatedAt,
  };
}

/** Lenient normalization for v2 records read from disk. */
function coerceStoredNote(raw, fallbackTilt) {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !NOTE_ID_PATTERN.test(raw.id)) return null;
  if (!isWithinGrid(raw)) return null;
  if (!Number.isInteger(raw.w) || raw.w < 1 || raw.w > 2) return null;
  if (!Number.isInteger(raw.h) || raw.h < 1 || raw.h > 2) return null;
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, MAX_TITLE_LENGTH) : '';
  const body =
    typeof raw.body === 'string' ? raw.body.replace(/\r\n?/g, '\n').slice(0, MAX_BODY_LENGTH) : '';
  const color =
    typeof raw.color === 'string' && HEX_COLOR_PATTERN.test(raw.color)
      ? raw.color.toLowerCase()
      : DEFAULT_NOTE_COLOR;
  return {
    id: raw.id,
    title,
    body,
    color,
    col: raw.col,
    row: raw.row,
    w: raw.w,
    h: raw.h,
    tilt: finiteNumber(raw.tilt) ? roundTilt(raw.tilt) : fallbackTilt,
    version: nonNegativeInteger(raw.version) ? raw.version : 0,
    createdAt: nonNegativeInteger(raw.createdAt) ? raw.createdAt : 0,
    updatedAt: nonNegativeInteger(raw.updatedAt) ? raw.updatedAt : 0,
  };
}

/** Convert the v1 rich-text HTML into plain text without executing anything. */
function legacyHtmlToText(html) {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*(?:p|div|li|h[1-6]|blockquote)\b[^>]*>/gi, '\n')
    .replace(/<\/\s*(?:p|div|li|h[1-6]|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Split legacy note text into a short title and the remaining body. */
export function splitLegacyText(html) {
  const text = legacyHtmlToText(html);
  if (text === '') return { title: '', body: '' };
  const lineBreak = text.indexOf('\n');
  if (lineBreak === -1) {
    return {
      title: text.slice(0, MAX_TITLE_LENGTH),
      body: text.slice(MAX_TITLE_LENGTH, MAX_TITLE_LENGTH + MAX_BODY_LENGTH),
    };
  }
  return {
    title: text.slice(0, lineBreak).trim().slice(0, MAX_TITLE_LENGTH),
    body: text.slice(lineBreak + 1).trim().slice(0, MAX_BODY_LENGTH),
  };
}

function legacyNotesToWall(rawNotes) {
  const notes = [];
  const seen = new Set();
  for (let index = 0; index < rawNotes.length && notes.length < MAX_NOTES; index += 1) {
    const raw = rawNotes[index];
    if (!isRecord(raw)) continue;
    if (typeof raw.id !== 'string' || !NOTE_ID_PATTERN.test(raw.id) || seen.has(raw.id)) continue;
    seen.add(raw.id);
    const slot = notes.length;
    const color =
      typeof raw.color === 'string' && HEX_COLOR_PATTERN.test(raw.color)
        ? raw.color.toLowerCase()
        : DEFAULT_NOTE_COLOR;
    const text = splitLegacyText(typeof raw.html === 'string' ? raw.html.slice(0, 20_000) : '');
    notes.push({
      id: raw.id,
      title: text.title,
      body: text.body,
      color,
      col: slot % GRID_COLUMNS,
      row: Math.floor(slot / GRID_COLUMNS),
      w: 1,
      h: 1,
      tilt: DEFAULT_TILTS[slot % DEFAULT_TILTS.length],
      version: nonNegativeInteger(raw.version) ? raw.version : 0,
      createdAt: nonNegativeInteger(raw.createdAt) ? raw.createdAt : 0,
      updatedAt: nonNegativeInteger(raw.updatedAt) ? raw.updatedAt : 0,
    });
  }
  return notes;
}

/** Parse the persisted document; throws on corrupt JSON or an unsupported shape. */
function parseStoredDocument(raw) {
  if (
    isRecord(raw) &&
    Number.isInteger(raw.version) &&
    raw.version !== LEGACY_STORE_VERSION &&
    raw.version !== STORE_VERSION
  ) {
    const error = new Error('sticky-wall: unsupported store version');
    error.code = 'unsupported_store_version';
    throw error;
  }
  if (!isRecord(raw) || !Array.isArray(raw.notes)) {
    throw new Error('sticky-wall: unsupported store document');
  }
  const revision = nonNegativeInteger(raw.revision) ? raw.revision : 0;
  if (raw.version === LEGACY_STORE_VERSION) {
    return { revision, notes: legacyNotesToWall(raw.notes), migrated: true };
  }
  if (raw.version !== STORE_VERSION) throw new Error('sticky-wall: unsupported store document');
  const notes = [];
  const seen = new Set();
  for (const item of raw.notes) {
    if (notes.length >= MAX_NOTES) break;
    const note = coerceStoredNote(item, DEFAULT_TILTS[notes.length % DEFAULT_TILTS.length]);
    if (note === null || seen.has(note.id)) continue;
    if (notes.some((existing) => notesOverlap(existing, note))) continue;
    seen.add(note.id);
    notes.push(note);
  }
  return { revision, notes, migrated: false };
}

function cloneNote(note) {
  return { ...note };
}

function conflictError(existing, revision) {
  return new NotesRequestError(409, 'conflict', {
    note: existing === undefined ? null : cloneNote(existing),
    revision,
  });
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
    let parsed;
    try {
      parsed = parseStoredDocument(JSON.parse(text));
    } catch (error) {
      if (error?.code === 'unsupported_store_version') {
        this.logger?.warn?.('sticky-wall: wall file uses a newer store version', error);
        throw error;
      }
      await this.setAsideUnreadableFile();
      return { revision: 0, notes: [] };
    }
    if (parsed.migrated) await this.backupLegacyFile(text);
    return { revision: parsed.revision, notes: parsed.notes };
  }

  /** Keep a byte-for-byte copy of the v1 document before it can be replaced. */
  async backupLegacyFile(text) {
    const target = `${this.filePath}.v1.bak`;
    try {
      await writeFile(target, text, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
      if (error?.code === 'EEXIST') return;
      this.logger?.warn?.('sticky-wall: legacy wall file could not be backed up', error);
      throw error;
    }
  }

  async setAsideUnreadableFile() {
    const target = `${this.filePath}.corrupt-${this.now()}`;
    try {
      await rename(this.filePath, target);
    } catch (error) {
      this.logger?.warn?.('sticky-wall: unreadable wall file could not be backed up', error);
      throw error;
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
   * Insert or replace one note. The resulting wall must stay inside 4 × 4 with
   * no overlapping rectangles; `baseVersion` guards concurrent edits.
   *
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
      if (baseVersion !== expectedVersion) throw conflictError(existing, this.revision);
      const nextNote = {
        ...candidate,
        version: expectedVersion + 1,
        createdAt: existing?.createdAt ?? candidate.createdAt,
        updatedAt: this.now(),
      };
      const nextNotes =
        index === -1
          ? [...this.notes, nextNote]
          : this.notes.map((item, itemIndex) => (itemIndex === index ? nextNote : item));
      if (!layoutIsValid(nextNotes)) throw new NotesRequestError(409, 'cell_occupied');
      const nextRevision = this.revision + 1;
      await this.persist(nextNotes, nextRevision);
      this.notes = nextNotes;
      this.revision = nextRevision;
      return { revision: this.revision, note: cloneNote(nextNote) };
    });
  }

  /**
   * Atomically save several notes, used for drag/reorder and resize where
   * displaced cards and the edited card must move in one revision.
   *
   * @param {unknown} changes - array of `{ note, baseVersion }`.
   * @returns {Promise<{ revision: number, notes: object[] }>} committed revision and changed notes.
   */
  async saveNotes(changes) {
    if (!Array.isArray(changes) || changes.length === 0 || changes.length > MAX_NOTES) {
      throw new NotesRequestError(400, 'invalid_changes');
    }
    const parsed = [];
    const ids = new Set();
    for (const change of changes) {
      if (!isRecord(change)) throw new NotesRequestError(400, 'invalid_changes');
      if (!nonNegativeInteger(change.baseVersion)) {
        throw new NotesRequestError(400, 'invalid_base_version');
      }
      const note = validateNote(change.note);
      if (ids.has(note.id)) throw new NotesRequestError(400, 'duplicate_note');
      ids.add(note.id);
      parsed.push({ note, baseVersion: change.baseVersion });
    }
    return this.enqueue(async () => {
      const original = this.notes.map(cloneNote);
      const nextNotes = this.notes.map(cloneNote);
      const positions = new Map(nextNotes.map((note, index) => [note.id, index]));
      const updated = [];
      for (const item of parsed) {
        const index = positions.get(item.note.id);
        const existing = index === undefined ? undefined : nextNotes[index];
        const expectedVersion = existing?.version ?? 0;
        if (expectedVersion !== item.baseVersion) {
          const originalNote = original.find((note) => note.id === item.note.id);
          throw conflictError(originalNote, this.revision);
        }
        const nextNote = {
          ...item.note,
          version: expectedVersion + 1,
          createdAt: existing?.createdAt ?? item.note.createdAt,
          updatedAt: this.now(),
        };
        if (existing === undefined) {
          if (nextNotes.length >= MAX_NOTES) throw new NotesRequestError(409, 'too_many_notes');
          positions.set(nextNote.id, nextNotes.length);
          nextNotes.push(nextNote);
        } else {
          nextNotes[index] = nextNote;
        }
        updated.push(nextNote);
      }
      if (!layoutIsValid(nextNotes)) throw new NotesRequestError(409, 'cell_occupied');
      const nextRevision = this.revision + 1;
      await this.persist(nextNotes, nextRevision);
      this.notes = nextNotes;
      this.revision = nextRevision;
      return { revision: this.revision, notes: updated.map(cloneNote) };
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
      if (baseVersion !== existing.version) throw conflictError(existing, this.revision);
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
 * Owner-authenticated Fetch handler for reading and mutating the sticky wall.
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
    if (payload.op === 'saveMany') {
      return jsonResponse(await store.saveNotes(payload.changes));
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
    logger?.error?.('sticky-wall: request failed', error);
    return jsonResponse({ error: 'internal_error' }, 500);
  }
}
