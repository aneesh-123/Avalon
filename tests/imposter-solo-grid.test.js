/**
 * One-phone "Tap your name" grid with a big table (issue #35).
 *
 * At 11 players the grid went four across, the square tiles got too small,
 * and the tile's overflow:hidden clipped every name away — players saw only
 * fingerprints. There is no browser in the jest run, so these check the
 * client source and stylesheets for the three things that fixed it.
 */
const fs = require('fs');
const path = require('path');

const read = f => fs.readFileSync(path.join(__dirname, '../public', f), 'utf8');
const clientSrc = read('imposter.js');
const baseCss = read('style.css');
const noirCss = read('imposter-noir.css');

function loadSoloGridColumns() {
  const m = /function soloGridColumns\(n\) \{[\s\S]*?\n  \}/.exec(clientSrc);
  if (!m) throw new Error('soloGridColumns not found in imposter.js');
  return new Function(`${m[0]}; return soloGridColumns;`)();
}

// Every declaration block whose selector list is exactly `selector`.
const blocks = (css, selector) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`, 'g'))].map(x => x[1]);
};

describe('Imposter one-phone grid with many players', () => {
  test('never more than three tiles across, at any table size', () => {
    const cols = loadSoloGridColumns();
    for (let n = 3; n <= 20; n++) expect(cols(n)).toBeLessThanOrEqual(3);
    expect(cols(11)).toBe(3);
    expect(cols(4)).toBe(2);   // small tables keep their big tiles
  });

  test('tiles do not clip their content (that hid the names)', () => {
    const tileRules = [...blocks(baseCss, '.imp-solo-tile'), ...blocks(noirCss, 'body.imp-noir .imp-solo-tile')];
    expect(tileRules.length).toBeGreaterThan(0);
    for (const r of tileRules) expect(r).not.toMatch(/overflow\s*:\s*hidden/);
    const nameRules = blocks(baseCss, '.imp-solo-tile-name');
    for (const r of nameRules) expect(r).not.toMatch(/white-space\s*:\s*nowrap/);
  });

  test('a three-across grid lets tiles grow taller than square', () => {
    expect(clientSrc).toMatch(/classList\.toggle\('dense', cols >= 3\)/);
    const dense = blocks(baseCss, '.imp-solo-grid.dense .imp-solo-tile');
    expect(dense.join('')).toMatch(/aspect-ratio\s*:\s*auto/);
  });
});
