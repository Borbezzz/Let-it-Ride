process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../data/store');
const flip = require('../games/flip');
const letItRide = require('../games/letitride');
const mines = require('../games/mines');
const roulette = require('../games/roulette');
const { CONFIG } = require('../config');

let sequence = 0;

function makeInteraction(uid, { amount = '100', quantity = 1, mineCount = 1 } = {}) {
  const replies = [];
  return {
    user: { id: uid },
    options: {
      getString: () => amount,
      getInteger: name => name === 'quantity' ? quantity : mineCount,
    },
    replies,
    reply: async payload => { replies.push(payload); return payload; },
    update: async payload => { replies.push(payload); return payload; },
  };
}

function newUser(prefix) {
  const uid = `grinder-${prefix}-${++sequence}`;
  store.setBalance(uid, 1000);
  return uid;
}

function customId(button) {
  return button.data.custom_id;
}

function firstButtonId(interaction, row = 0, button = 0) {
  return customId(interaction.replies.at(-1).components[row].components[button]);
}

function withRandom(value, run) {
  const original = Math.random;
  Math.random = typeof value === 'function' ? value : () => value;
  return Promise.resolve().then(run).finally(() => { Math.random = original; });
}

test('flip batch settles without throwing and matches per-loss cashback rounding', async () => {
  const uid = newUser('flip');
  const wallet = store.getWallet(uid);
  wallet.cashbackLevel = CONFIG.economy.upgrades.maxLevel;
  store.saveWallet(uid);
  const interaction = makeInteraction(uid, { amount: '100', quantity: 2 });
  // Two losses; each individual 100 coin loss floors 0.5% cashback to zero.
  await withRandom(0.99, () => flip.handleFlip(interaction));
  assert.equal(store.getBalance(uid), 800);
  assert.match(interaction.replies[0].embeds[0].description, /Net: \*\*-200\*\*/);
  assert.equal(interaction.replies[0].embeds[0].description.includes('undefined'), false);
});

test('Let It Ride blocks a second session and rejects stale buttons', async () => {
  const uid = newUser('ride');
  const start = makeInteraction(uid, { amount: '100' });
  await withRandom(0.1, () => letItRide.handleLetItRide(start));
  const ride = letItRide.activeRides.get(uid);
  assert.ok(ride);
  assert.equal(store.getBalance(uid), 900);

  const repeated = makeInteraction(uid, { amount: '100' });
  await letItRide.handleLetItRide(repeated);
  assert.equal(store.getBalance(uid), 900);
  assert.match(repeated.replies[0].embeds[0].description, /current Let It Ride/);

  const oldSessionId = ride.sessionId;
  await withRandom(0.1, () => letItRide.handleRideButton(makeInteraction(uid), ['ride', 'ride', oldSessionId, String(ride.revision), uid]));
  assert.notEqual(ride.sessionId, oldSessionId);
  const stale = makeInteraction(uid);
  await letItRide.handleRideButton(stale, ['ride', 'ride', oldSessionId, '0', uid]);
  assert.equal(store.getBalance(uid), 900);
  assert.equal(letItRide.activeRides.get(uid), ride);
});

test('Let It Ride scopes chance modifiers to its own game', async () => {
  const uid = newUser('ride-scope');
  const original = store.getWinChanceModifier;
  let calledWithGame = null;
  store.getWinChanceModifier = (id, now, gameName) => { calledWithGame = gameName; return 1; };
  try {
    await withRandom(0.1, () => letItRide.handleLetItRide(makeInteraction(uid, { amount: '25' })));
    assert.equal(calledWithGame, 'letitride');
  } finally {
    store.getWinChanceModifier = original;
  }
});

test('Mines blocks zero-tile cashout and uses floor of configured return multiplier', async () => {
  const uid = newUser('mines');
  const start = makeInteraction(uid, { amount: '100', mineCount: 1 });
  await mines.handleCommand(start);
  const game = mines.activeMines.get(uid);
  assert.ok(game);
  assert.equal(store.getBalance(uid), 900);

  const noAttempt = makeInteraction(uid);
  await mines.handleButton(noAttempt, ['mines', 'cashout', game.sessionId, game.revision, uid]);
  assert.equal(store.getBalance(uid), 900);
  assert.equal(mines.activeMines.get(uid), game);

  game.grid.fill(false);
  game.grid[19] = true;
  const firstSessionId = game.sessionId;
  const firstRevision = game.revision;
  await mines.handleButton(makeInteraction(uid), ['mines', '0', firstSessionId, firstRevision, uid]);
  assert.notEqual(game.sessionId, firstSessionId);
  const staleReveal = makeInteraction(uid);
  await mines.handleButton(staleReveal, ['mines', '1', firstSessionId, firstRevision, uid]);
  assert.equal(store.getBalance(uid), 900);
  assert.match(staleReveal.replies[0].content, /Expired/);
  const theoretical = Math.floor(100 * CONFIG.games.mines.returnRate / (19 / 20));
  const cashout = makeInteraction(uid);
  await mines.handleButton(cashout, ['mines', 'cashout', game.sessionId, game.revision, uid]);
  assert.equal(store.getBalance(uid), 900 + theoretical);
  assert.match(cashout.replies[0].embeds[0].description, new RegExp(`Won \\*\\*\\+${theoretical - 100}\\*\\*`));
});

test('Mines charm ends the round with only the original stake returned', async () => {
  const uid = newUser('charm');
  const start = makeInteraction(uid, { amount: '100', mineCount: 1 });
  await mines.handleCommand(start);
  const game = mines.activeMines.get(uid);
  game.grid.fill(false);
  game.grid[0] = true;
  const original = store.tryTriggerMinesReveal;
  store.tryTriggerMinesReveal = () => true;
  try {
    const result = makeInteraction(uid);
    await mines.handleButton(result, ['mines', '0', game.sessionId, game.revision, uid]);
    assert.equal(store.getBalance(uid), 1000);
    assert.equal(mines.activeMines.has(uid), false);
    assert.match(result.replies[0].embeds[0].description, /returned your original stake/);
  } finally {
    store.tryTriggerMinesReveal = original;
  }
});

test('roulette settles a button once and validates stake when rolled', async () => {
  const uid = newUser('roulette');
  const start = makeInteraction(uid, { amount: '100' });
  await roulette.handleRoulette(start);
  const id = firstButtonId(start, 0, 0);
  await withRandom(0.1, () => roulette.handleRouletteButton(makeInteraction(uid), id.split('_')));
  assert.equal(store.getBalance(uid), 1100);
  await roulette.handleRouletteButton(makeInteraction(uid), id.split('_'));
  assert.equal(store.getBalance(uid), 1100);

  const second = makeInteraction(uid, { amount: '100' });
  await roulette.handleRoulette(second);
  const secondId = firstButtonId(second, 0, 0);
  store.setBalance(uid, 50);
  const staleFunds = makeInteraction(uid);
  await roulette.handleRouletteButton(staleFunds, secondId.split('_'));
  assert.equal(store.getBalance(uid), 50);
  assert.match(staleFunds.replies[0].embeds[0].description, /no longer covers/);
});

test('all-in confirmation requires the exact quoted purse', async () => {
  const uid = newUser('allin');
  const start = makeInteraction(uid);
  await roulette.handleAllIn17(start);
  const id = firstButtonId(start, 0, 0);
  store.setBalance(uid, 999);
  const confirm = makeInteraction(uid);
  await roulette.handleAllIn17Button(confirm, id.split('_'));
  assert.equal(store.getBalance(uid), 999);
  assert.match(confirm.replies[0].embeds[0].description, /changed from/);
});

test('legacy escrowed ride and mine sessions migrate to one-time safe settlements', () => {
  const rideUid = newUser('legacy-ride');
  const mineUid = newUser('legacy-mine');
  store.setBalance(rideUid, 900);
  store.setBalance(mineUid, 900);
  store.setRuntimeState('session:letitride', { activeRides: { [rideUid]: { original: 100, current: 200, wins: 2, createdAt: Date.now() } } });
  store.setRuntimeState('session:mines', { activeMines: { [mineUid]: { bet: 100, mineCount: 1, createdAt: Date.now() } } });

  const ridePath = require.resolve('../games/letitride');
  const minesPath = require.resolve('../games/mines');
  delete require.cache[ridePath];
  delete require.cache[minesPath];
  require('../games/letitride');
  require('../games/mines');
  assert.equal(store.getBalance(rideUid), 1100); // held pot paid out once
  assert.equal(store.getBalance(mineUid), 1000); // original escrow refunded once

  delete require.cache[ridePath];
  delete require.cache[minesPath];
  require('../games/letitride');
  require('../games/mines');
  assert.equal(store.getBalance(rideUid), 1100);
  assert.equal(store.getBalance(mineUid), 1000);
});

test('ride timeout settles the winning pot exactly once and invalidates the cashout button', async () => {
  const uid = newUser('timeout');
  const start = makeInteraction(uid, { amount: '100' });
  await withRandom(0, () => letItRide.handleLetItRide(start));
  const cashout = firstButtonId(start, 0, 1);
  letItRide.activeRides.get(uid).createdAt -= 660000;
  letItRide.expireSessions(600000);
  letItRide.expireSessions(600000);
  await letItRide.handleRideButton(makeInteraction(uid), cashout.split('_'));
  assert.equal(store.getBalance(uid), 1100);
});
