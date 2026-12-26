/**
 * Trivia Night on one shared phone: the deal (pure) and the socket event.
 */
const http = require('http');
const { Server } = require('socket.io');
const { io: ioClient } = require('socket.io-client');
const registerTriviaHandlers = require('../server/trivia/handlers');
const { trivRooms } = require('../server/trivia/rooms');
const { soloDeal, SOLO_MAX_PLAYERS } = require('../server/trivia/solo');
const { questionsIn } = require('../server/trivia/questions');

jest.mock('../server/db', () => ({
  saveRoom:   () => Promise.resolve(),
  deleteRoom: () => Promise.resolve(),
  loadRooms:  () => Promise.resolve([]),
}));

describe('soloDeal', () => {
  test('gives every player the same number of questions, no repeats', () => {
    const d = soloDeal(['Sam', 'Alex', 'Jo'], { each: 5, categories: ['geography'] });
    expect(d.error).toBeUndefined();
    expect(d.players.map(p => p.name)).toEqual(['Sam', 'Alex', 'Jo']);
    expect(d.questions).toHaveLength(15);
    expect(new Set(d.questions.map(q => q.text)).size).toBe(15);
    d.questions.forEach(q => {
      expect(q.choices).toHaveLength(4);
      expect(q.choices[q.correctIndex]).toBe(q.answer);
      expect(q.category.id).toBe('geography');
    });
  });

  test('cleans names: trims, drops blanks and duplicates', () => {
    const d = soloDeal(['  Sam ', '', 'sam', 42, 'Alex'], {});
    expect(d.players.map(p => p.name)).toEqual(['Sam', 'Alex']);
    expect(d.each).toBe(5);   // default
    expect(d.questions).toHaveLength(10);
  });

  test('one player is allowed; none or too many is refused', () => {
    expect(soloDeal(['Sam'], { each: 3 }).questions).toHaveLength(3);
    expect(soloDeal([], {}).error).toBeTruthy();
    expect(soloDeal('nope', {}).error).toBeTruthy();
    const many = Array.from({ length: SOLO_MAX_PLAYERS + 1 }, (_, i) => `P${i}`);
    expect(soloDeal(many, {}).error).toBeTruthy();
  });

  test('an odd "each" falls back to the default', () => {
    expect(soloDeal(['A', 'B'], { each: 999 }).questions).toHaveLength(10);
  });

  test('tops up from other categories when the pick runs dry', () => {
    const small = questionsIn('geography').length;
    const players = Array.from({ length: SOLO_MAX_PLAYERS }, (_, i) => `P${i}`);
    const d = soloDeal(players, { each: 10, categories: ['geography'] });
    expect(d.questions).toHaveLength(SOLO_MAX_PLAYERS * 10);
    expect(d.questions.filter(q => q.category.id === 'geography')).toHaveLength(Math.min(small, 80));
  });
});

describe('triv:solo-deal over the wire', () => {
  let httpServer, ioServer, port, client;
  beforeAll(done => {
    httpServer = http.createServer();
    ioServer = new Server(httpServer);
    registerTriviaHandlers(ioServer);
    httpServer.listen(0, () => { port = httpServer.address().port; done(); });
  });
  afterAll(done => { ioServer.close(done); });
  beforeEach(done => {
    client = ioClient(`http://127.0.0.1:${port}`, { transports: ['websocket'], forceNew: true });
    client.on('connect', done);
  });
  afterEach(() => client.disconnect());

  test('deals back to the asking phone and stores no room', done => {
    client.once('triv:solo-dealt', d => {
      expect(d.players).toHaveLength(2);
      expect(d.questions).toHaveLength(6);
      expect(Object.keys(trivRooms)).toHaveLength(0);
      done();
    });
    client.emit('triv:solo-deal', { names: ['Sam', 'Alex'], config: { each: 3 } });
  });

  test('a bad request gets an error, and a junk payload does not crash', done => {
    client.once('triv:solo-error', msg => {
      expect(typeof msg).toBe('string');
      client.emit('triv:solo-deal', null);
      client.once('triv:solo-error', () => done());
    });
    client.emit('triv:solo-deal', { names: [] });
  });
});
