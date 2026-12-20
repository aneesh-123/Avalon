/**
 * The host's role picker (public/client.js) no longer offers the Brute
 * (issue #32). The Brute is still a real role on the server, so games that
 * already include it keep working.
 */
const fs = require('fs');
const path = require('path');
const { validateRoleConfig, buildRoleList, isEvil } = require('../server/roles');

const clientSrc = fs.readFileSync(path.join(__dirname, '../public/client.js'), 'utf8');
const listFrom = name => {
  const m = new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(clientSrc);
  if (!m) throw new Error(`${name} not found in client.js`);
  return [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
};

describe('Avalon role picker', () => {
  test('the host cannot pick the Brute', () => {
    expect(listFrom('EVIL_SPECIALS')).not.toContain('Brute');
    expect(listFrom('GOOD_SPECIALS')).not.toContain('Brute');
  });

  test('the other evil specials are still offered', () => {
    expect(listFrom('EVIL_SPECIALS')).toEqual(
      ['Morgana', 'Mordred', 'Oberon', 'Lunatic', 'Trickster', 'Revealer']);
  });

  test('every role the picker offers is accepted by the server', () => {
    listFrom('EVIL_SPECIALS').forEach(r =>
      expect(validateRoleConfig(7, { evilCount: 3, goodSpecials: [], evilSpecials: [r] })).toBeNull());
  });

  test('a game that already has the Brute still deals it as evil', () => {
    expect(validateRoleConfig(7, { evilCount: 3, goodSpecials: [], evilSpecials: ['Brute'] })).toBeNull();
    const list = buildRoleList(7, { evilCount: 3, goodSpecials: [], evilSpecials: ['Brute'] });
    expect(list).toContain('Brute');
    expect(isEvil('Brute')).toBe(true);
  });
});
