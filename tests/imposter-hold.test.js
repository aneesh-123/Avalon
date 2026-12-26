/**
 * One-phone Imposter: "Reveal the Answer" must be pressed and held (issue #37).
 * Letting go early keeps the answer hidden; a plain tap never reveals it.
 */
const fs = require('fs');
const path = require('path');
const { holdToConfirm } = require('../public/imposter-hold');

function fakeButton() {
  const handlers = {};
  const classes = new Set();
  return {
    style: { setProperty() {} },
    classList: { add: c => classes.add(c), remove: c => classes.delete(c), has: c => classes.has(c) },
    addEventListener: (t, fn) => { (handlers[t] = handlers[t] || []).push(fn); },
    fire: (t, e = {}) => (handlers[t] || []).forEach(fn => fn({ preventDefault() {}, ...e })),
    has: t => !!handlers[t],
  };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('hold to reveal', () => {
  test('holding long enough reveals', () => {
    const btn = fakeButton(); const done = jest.fn();
    holdToConfirm(btn, done, 1500);
    btn.fire('pointerdown', { button: 0, pointerId: 1 });
    expect(btn.classList.has('holding')).toBe(true);
    jest.advanceTimersByTime(1499);
    expect(done).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(btn.classList.has('holding')).toBe(false);
  });

  test('letting go early keeps it hidden', () => {
    const btn = fakeButton(); const done = jest.fn();
    holdToConfirm(btn, done, 1500);
    btn.fire('pointerdown', { button: 0, pointerId: 1 });
    jest.advanceTimersByTime(1000);
    btn.fire('pointerup');
    jest.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
    expect(btn.classList.has('holding')).toBe(false);
  });

  test('a cancelled touch (e.g. scrolling) keeps it hidden', () => {
    const btn = fakeButton(); const done = jest.fn();
    holdToConfirm(btn, done, 1500);
    btn.fire('pointerdown', { button: 0, pointerId: 1 });
    btn.fire('pointercancel');
    jest.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
  });

  test('a plain click never reveals', () => {
    const btn = fakeButton(); const done = jest.fn();
    holdToConfirm(btn, done, 1500);
    btn.fire('click');
    jest.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
  });

  test('keyboard: holding Space reveals, releasing early does not', () => {
    const btn = fakeButton(); const done = jest.fn();
    holdToConfirm(btn, done, 1500);
    btn.fire('keydown', { key: ' ' });
    jest.advanceTimersByTime(500);
    btn.fire('keyup', { key: ' ' });
    jest.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
    btn.fire('keydown', { key: ' ' });
    btn.fire('keydown', { key: ' ', repeat: true });
    jest.advanceTimersByTime(1500);
    expect(done).toHaveBeenCalledTimes(1);
  });

  test('right-click does not start a hold', () => {
    const btn = fakeButton(); const done = jest.fn();
    holdToConfirm(btn, done, 1500);
    btn.fire('pointerdown', { button: 2, pointerId: 1 });
    jest.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
  });

  test('the one-phone reveal button is wired as a hold, not a tap', () => {
    const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const js = fs.readFileSync(path.join(__dirname, '../public/imposter.js'), 'utf8');
    expect(html).toMatch(/<script src="imposter-hold.js"><\/script>\s*<script src="imposter.js">/);
    expect(html).toMatch(/id="imp-solo-reveal-btn"[^>]*>.*Hold to Reveal/);
    expect(js).toMatch(/holdToConfirm\(soloRevealBtn/);
    expect(js).not.toMatch(/imp-solo-reveal-btn'\)\?\.addEventListener\('click'/);
  });
});
