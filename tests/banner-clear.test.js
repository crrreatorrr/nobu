import { expect, test } from 'vitest';
import { UI } from '../src/ui/ui.js';

test('clearBanner takes a level banner down at once', () => {
  const ui = Object.create(UI.prototype);
  ui.bannerEl = document.createElement('div');
  ui.popup = document.createElement('div');
  ui.banner('RUN!', '', 3);
  expect(ui.bannerEl.classList.contains('show')).toBe(true);
  ui.clearBanner();
  expect(ui.bannerEl.classList.contains('show')).toBe(false);
  expect(ui.bannerT).toBe(0);
  expect(ui.popup.classList.contains('dodge')).toBe(false);
});
