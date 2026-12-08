// The "Something broke" panel: a small card over the game, shown when the crash guard halts the
// game (or boot fails). One button: RELOAD (a halted game) or RETRY (boot). Styles: .crash-panel
// in style.css. It lives on <body>, outside #ui, so screen changes never wipe it.

export const CRASH_PANEL_ID = 'crash-panel';

export const CRASH_TEXT = {
  title: 'Something broke',
  // A boot failure blames the connection only when the error was a network one (NOBU-ON-006):
  // blocked storage or a script error is not fixed by checking the connection.
  bootNetwork: 'Nobu could not start. Check your connection and try again.',
  boot: 'Nobu could not start in this browser. Try again.',
  halted: 'The game hit an error and paused. Reloading usually fixes it.',
};

// Browser fetch failures (Chrome, Firefox, Safari), failed module or chunk loads, and the hub SDK's
// network codes.
const NETWORK_MESSAGE = /failed to fetch|networkerror|network error|load failed|network request failed|err_internet_disconnected|err_network|importing a module script failed|error loading dynamically imported module|failed to fetch dynamically imported module|loading chunk \S+ failed/i;
const NETWORK_CODES = new Set(['rpc_failed', 'timeout', 'network', 'offline']);

/** True when `error` looks like a network failure, not a fault of the page or the browser. */
export function isNetworkError(error, online = globalThis.navigator?.onLine) {
  if (online === false) return true;
  if (!error || typeof error !== 'object') return typeof error === 'string' && NETWORK_MESSAGE.test(error);
  if (error.name === 'NetworkError' || error.name === 'ChunkLoadError') return true;
  if (typeof error.code === 'string' && NETWORK_CODES.has(error.code)) return true;
  // A ProgressEvent from an XHR or loader: the request itself failed.
  if (typeof error.type === 'string' && error.type === 'error' && 'loaded' in error && 'total' in error) return true;
  const message = typeof error.message === 'string' ? error.message : '';
  if (NETWORK_MESSAGE.test(message)) return true;
  return !!error.cause && error.cause !== error && isNetworkError(error.cause, online);
}

export class CrashPanel {
  constructor(doc, reload) {
    this.doc = doc;
    this.reload = reload;
    this.shown = false;
  }

  /** Shows the panel ('reload' | 'retry'), once; later calls do nothing. `error` picks the boot copy. */
  show(kind, error) {
    if (this.shown) return;
    this.shown = true;
    const doc = this.doc;
    const root = doc.createElement('div');
    root.id = CRASH_PANEL_ID;
    root.className = 'crash-panel';
    root.setAttribute('role', 'alertdialog');
    root.setAttribute('aria-label', CRASH_TEXT.title);
    const card = doc.createElement('div');
    card.className = 'crash-card';
    const title = doc.createElement('div');
    title.className = 'crash-title';
    title.textContent = CRASH_TEXT.title;
    const detail = doc.createElement('div');
    detail.className = 'crash-detail';
    detail.textContent = kind === 'retry'
      ? (isNetworkError(error) ? CRASH_TEXT.bootNetwork : CRASH_TEXT.boot)
      : CRASH_TEXT.halted;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'crash-button';
    button.textContent = kind === 'retry' ? 'RETRY' : 'RELOAD';
    button.addEventListener('click', () => this.reload());
    card.append(title, detail, button);
    root.append(card);
    doc.body.append(root);
    button.focus();
  }
}
