/**
 * Host half of the sticky-wall bundle.
 *
 * Owns the user-scoped sticky-wall document behind `/api/sticky-wall`. The
 * browser half never touches the filesystem directly.
 *
 * @module dsh-plugin-sticky-wall
 */

import { handleNotesRequest, NotesStore, notesFilePath, ROUTE_PATH } from './lib/store.js';

/** Cordis plugin name. */
export const name = 'sticky-wall';

/** DSH services required for the owner-authenticated storage route. */
export const inject = ['connection'];

/**
 * Register the notes route, with one store per Host plugin instance.
 * @param {object} ctx - Host plugin context.
 */
export function apply(ctx) {
  const store = new NotesStore({ filePath: notesFilePath() });
  ctx.effect(
    () =>
      ctx.connection.fetch.register({
        path: ROUTE_PATH,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: (request) => handleNotesRequest(store, request),
      }),
    'sticky-wall: storage route',
  );
}

export {
  DEFAULT_NOTE_COLOR,
  DEFAULT_TILTS,
  GRID_COLUMNS,
  GRID_ROWS,
  handleNotesRequest,
  MAX_BODY_BYTES,
  MAX_BODY_LENGTH,
  MAX_NOTES,
  MAX_TILT,
  MAX_TITLE_LENGTH,
  MIN_TILT,
  NotesRequestError,
  NotesStore,
  notesFilePath,
  ROUTE_PATH,
  STORE_VERSION,
  validateNote,
} from './lib/store.js';
