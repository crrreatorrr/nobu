import { Game } from './game/game.js';
import { audio } from './audio/audio.js';
import { save } from './core/save.js';
import { crashGuard } from './core/crashGuard.js';
import { CrashPanel } from './ui/crashPanel.js';
import { installGameFeedback } from './hub/feedback.js';

// Crash safety net: uncaught errors and rejections feed the crash guard; when it halts the game
// (a streak of failing frames, or a failed boot) the "Something broke" panel offers a reload.
// crashGuard.onCrash(fn) is where an opt-in crash reporter can attach later. Nothing is sent.
// index.html loads the web fonts' stylesheet as media="print" so it does not block the first paint.
for (const link of document.querySelectorAll('link[data-nobu-fonts]')) link.media = 'all';

const crashPanel = new CrashPanel(document, () => window.location.reload());
crashGuard.installGlobal(window);
// Errors while the tab was hidden (no frames ran) must not count toward a halt once it is back.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') crashGuard.resetStreak();
  // Music (and sound) stops in a hidden tab and picks up where it was when the tab returns.
  audio.setHidden(document.visibilityState === 'hidden');
});
crashGuard.onHalt((info) => {
  try { audio.stopMusic(); } catch { /* audio may be what broke; the panel matters more */ }
  // A boot failure names the connection only for a network error (src/ui/crashPanel.js).
  crashPanel.show(info.source === 'boot' ? 'retry' : 'reload', info.error);
});

// Audio starts inside the first gesture (pointer, key, touch or click), never from a frame.
audio.installUnlock(window);
const game = new Game(document.getElementById('game'), document.getElementById('ui'));
// N twice, or SEND FEEDBACK in the pause menu: the hub SDK's feedback window (src/hub/feedback.js).
try { game.feedback = installGameFeedback(game); } catch (err) { console.warn('[feedback] not installed', err); }
if (import.meta.env.DEV) {
  window.__nobu = game;
  // audio.stats() and audio.director.log for the browser playtest (SOUND_ARCHITECTURE.md §10).
  Object.defineProperty(game, 'audio', { value: audio, configurable: true });
  import('./dev.js').then((m) => m.installDevTools(game));
}
game.boot().then(
  // Loading is over: whatever went wrong during it does not count toward a halt.
  () => {
    crashGuard.resetStreak();
    // The engine tick (listener, loops, ducks, director) and the saved volumes and mute.
    try { audio.attach(game, save); } catch (err) { console.warn('[audio] attach failed', err); }
  },
  (err) => crashGuard.report(err, 'boot'),
);
