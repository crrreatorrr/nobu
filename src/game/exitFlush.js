// Exit to Hub waits this long at most for the cloud save before leaving the page.
export const EXIT_FLUSH_MS = 800;

/** Resolves when `flush()` settles or after `ms`, whichever is first. Never rejects. */
export function flushBeforeExit(flush, ms = EXIT_FLUSH_MS) {
  let timer;
  const sent = Promise.resolve().then(flush).catch((err) => console.warn('[save] flush before exit failed', err));
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, ms); });
  return Promise.race([sent, timeout]).finally(() => clearTimeout(timer));
}
