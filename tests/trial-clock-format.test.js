// R-07: the clock rounds before it splits off the minutes.
import { expect, it } from 'vitest';
import { fmtTime } from '../src/config/trials.js';

it.each([[0, '0:00.00'], [9.994, '0:09.99'], [59.994, '0:59.99'], [59.996, '1:00.00'], [119.999, '2:00.00'], [61.5, '1:01.50'], [600, '10:00.00']])(
  'R-07: %s s reads %s', (t, text) => { expect(fmtTime(t)).toBe(text); });
