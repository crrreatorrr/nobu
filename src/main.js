import { Game } from './game/game.js';
import { audio } from './audio/audio.js';
import { save } from './core/save.js';
import { crashGuard } from './core/crashGuard.js';
import { CrashPanel } from './ui/crashPanel.js';
import { installGameFeedback } from './hub/feedback.js';
import { TouchControls } from './ui/touchControls.js';
import { install as installPageGuards } from './ui/pageGuards.js';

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

// Audio starts inside the first gesture (pointer, key, touch or click), never from a frame. The
// listeners stay, so the next gesture also resumes a context the browser stopped (iOS after a call
// or the lock screen). A tab opened in the background starts hidden: audio stays quiet until shown.
audio.setHidden(document.visibilityState === 'hidden');
audio.installUnlock(window);
// Back from the back/forward cache (or a hub hand-off): the same checks as a visibility change.
window.addEventListener('pagehide', () => audio.setHidden(true));
window.addEventListener('pageshow', () => audio.setHidden(document.visibilityState === 'hidden'));
// Gamepad-only players: when a pad press could not start audio (the browser wants a key, click or
// tap), a quiet note says so until audio runs.
const soundHint = document.createElement('div');
soundHint.className = 'sound-hint';
soundHint.setAttribute('role', 'status');
soundHint.textContent = 'Press any key or tap to turn on sound';
Object.assign(soundHint.style, {
  position: 'fixed', left: '50%', bottom: '12px', transform: 'translateX(-50%)', zIndex: '50', pointerEvents: 'none',
  padding: '4px 10px', borderRadius: '4px', background: 'rgba(0,0,0,0.55)', color: '#f4ecd8',
  font: '12px/1.4 system-ui, sans-serif', opacity: '0.85', display: 'none',
});
document.body.appendChild(soundHint);
audio.onNeedsGesture = (on) => { soundHint.style.display = on ? 'block' : 'none'; };
installPageGuards(); // no zoom, no long-press menu
const game = new Game(document.getElementById('game'), document.getElementById('ui'));
game.touch = new TouchControls(game, document.getElementById('ui'));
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
