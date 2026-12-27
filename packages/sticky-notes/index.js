/**
 * Host half of the sticky-notes bundle.
 *
 * Owns the user-scoped notes document and two authenticated Fetch routes under
 * `/api/sticky-notes`. The browser half never touches the filesystem directly.
 *
 * @module dsh-plugin-sticky-notes
 */

import { handleNotesRequest, NotesStore, notesFilePath, ROUTE_PATH } from './lib/store.js';

/** Cordis plugin name. */
export const name = 'sticky-notes';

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
    'sticky-notes: storage route',
  );
}

export {
  handleNotesRequest,
  MAX_BODY_BYTES,
  MAX_HTML_LENGTH,
  MAX_NOTES,
  NotesRequestError,
  NotesStore,
  notesFilePath,
  ROUTE_PATH,
  STORE_VERSION,
  validateNote,
} from './lib/store.js';
