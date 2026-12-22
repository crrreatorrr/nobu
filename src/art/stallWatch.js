// A limit for downloads that stop answering. It is shared by everything loading at the time and measures
// silence, not duration: any byte that arrives for any file starts it again, so a slow connection that
// still moves is never cut off, nor is a file waiting its turn behind the others.

/**
 * 20 s without a single byte. TCP resends a lost packet after about 1, 2, 4 and 8 s, so a connection
 * that loses four in a row (15 s) still gets through; the slowest mobile links answer within 2 to 3 s.
 */
export const LOAD_STALL_MS = 20000;
/** A timer this late means the computer slept or the page was frozen, not that the network was silent. */
const LATE_MS = 1000;

export class StallWatch {
  /** onStall runs after the pending jobs were given up (to abort their requests). */
  constructor(ms = LOAD_STALL_MS, onStall = () => {}) {
    this.ms = ms;
    this.onStall = onStall;
    this.jobs = new Set(); // reject functions of the downloads still pending
    this.timer = 0;
    this.beat = this.beat.bind(this);
  }

  /** Something arrived: the silence starts again. */
  beat() {
    clearTimeout(this.timer);
    this.timer = 0;
    if (!this.jobs.size) return;
    this.due = Date.now() + this.ms;
    this.timer = setTimeout(() => this._expire(), this.ms);
  }

  /** Settles like start(beat), or rejects once nothing has arrived for `ms`. A later result is dropped. */
  run(start) {
    return new Promise((resolve, reject) => {
      this.jobs.add(reject);
      this.beat();
      const end = (settle) => (value) => { if (this.jobs.delete(reject)) this.beat(); settle(value); };
      Promise.resolve().then(() => start(this.beat)).then(end(resolve), end(reject));
    });
  }

  _expire() {
    if (Date.now() - this.due > LATE_MS) { this.beat(); return; }
    this.timer = 0;
    const jobs = [...this.jobs];
    this.jobs.clear();
    for (const reject of jobs) reject(new Error('download stalled'));
    this.onStall();
  }
}
