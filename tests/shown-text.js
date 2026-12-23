// Text the game shows, found in the source, so a test of the control prompts cannot miss a new one.
import { readFileSync, readdirSync } from 'node:fs';
import * as script from '../src/story/script.js';

/** Every string written inside a `.banner(...)` or `.say(...)` call in src. One input.prompt() was given for each device is left out. */
export function writtenTexts() {
  const files = readdirSync('src', { recursive: true }).filter((f) => f.endsWith('.js'));
  return files.flatMap((f) => {
    const code = readFileSync(`src/${f}`, 'utf8'), out = [];
    for (const call of code.matchAll(/\.(?:banner|say)\(/g)) {
      const token = /input\.prompt\(|[()]|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
      token.lastIndex = call.index + call[0].length;
      let depth = 1, own = 0; // own: the depth at which an input.prompt() call began
      for (let m; depth && (m = token.exec(code));) {
        if (m[0].endsWith('(') && m[0].length <= 13) { depth++; if (m[0] !== '(') own ||= depth; }
        else if (m[0] === ')') { if (depth === own) own = 0; depth--; }
        else if (!own) out.push(m[0].slice(1, -1));
      }
    }
    return out;
  }).filter(Boolean);
}

/** Every string in src/story/script.js, however deep, but for the wooden signs: tests/touch-signs.test.js has those. */
export function scriptTexts(value = { ...script, L6_TEXT: { ...script.L6_TEXT, signs: [] } }) {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap((v) => scriptTexts(v)) : [];
}
