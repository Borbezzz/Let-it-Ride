process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  allocateWeightedShares,
  pickWeightedEntry,
  settleUniversalPool,
  settleDailySpin,
  settleGiveaway,
} = require('../utils/pools');

function makeStore({ universalPool = 0, lossPool = 0, wallets = {}, giveaways = {} } = {}) {
  const pool = { universalPool, lossPool, lastHourlyPayout: 0, lastDailySpin: 0 };
  const events = [];
  return {
    pool, events,
    transaction(fn) { return fn(); },
    getPoolData() { return pool; },
    getWallet(id) { return (wallets[id] ||= { balance: 0, bank: 0 }); },
    savePool() {}, saveWallets() {}, saveWallet() {}, saveTwoWallets() {},
    processBank() { return 0; }, applyNetWorthPoolTax() { return { taxed: 0 }; },
    trackUniversalIncome(id, amount) { events.push(['income', id, amount]); },
    trackDailySpinWin(id, amount) { events.push(['spin', id, amount]); },
    trackGiveawayWin(id, amount) { events.push(['giveaway-win', id, amount]); },
    trackGiveawayCreated(id, amount) { events.push(['giveaway-created', id, amount]); },
    getGiveaway(id) { return giveaways[id] || null; },
    removeGiveaway(id) { delete giveaways[id]; },
  };
}

test('weighted allocation pays only from budget and retains floor remainder', () => {
  const result = allocateWeightedShares(10, [
    { id: 'a', weight: 1 }, { id: 'b', weight: 2 }, { id: 'c', weight: 1 },
  ]);
  assert.deepEqual(result.shares.map((s) => s.amount), [2, 5, 2]);
  assert.equal(result.distributed, 9);
  assert.equal(result.remainder, 1);
});

test('hourly settlement decrements the live pool by exactly credited shares', () => {
  const store = makeStore({ universalPool: 11 });
  const result = settleUniversalPool(store, [
    { id: 'a', weight: 1 }, { id: 'b', weight: 2 },
  ], 1234);
  const credited = store.events.filter((e) => e[0] === 'income').reduce((n, e) => n + e[2], 0);
  assert.equal(credited, result.distributed);
  assert.equal(store.pool.universalPool, result.remainder);
  assert.equal(store.pool.universalPool + credited, 11);
  assert.equal(store.pool.lastHourlyPayout, 1234);
});

test('daily spin uses weight for odds and pays the exact pool once', () => {
  const store = makeStore({ lossPool: 12345 });
  const entries = [{ id: 'normal', weight: 1 }, { id: 'boosted', weight: 9 }];
  assert.equal(pickWeightedEntry(entries, () => 0.5).id, 'boosted');
  const result = settleDailySpin(store, entries, () => 0.5, 5678);
  assert.equal(result.winner.id, 'boosted');
  assert.equal(result.prize, 12345);
  assert.equal(store.getWallet('boosted').balance, 12345);
  assert.equal(store.pool.lossPool, 0);
  assert.equal(store.pool.lastDailySpin, 5678);
  assert.equal(settleDailySpin(store, entries, () => 0.5), null);
  assert.equal(store.getWallet('boosted').balance, 12345);
});

test('giveaway settlement is idempotent and refunds an empty giveaway', () => {
  const now = 1000;
  const store = makeStore({ giveaways: {
    joined: { id: 'joined', initiatorId: 'host', amount: 700, expiresAt: 999, participants: ['p1', 'p2'] },
    empty: { id: 'empty', initiatorId: 'host', amount: 300, expiresAt: 999, participants: [] },
  } });
  const winner = settleGiveaway(store, 'joined', () => 0.75, now);
  assert.equal(winner.winnerId, 'p2');
  assert.equal(store.getWallet('p2').balance, 700);
  assert.equal(settleGiveaway(store, 'joined', () => 0, now), null);
  const refunded = settleGiveaway(store, 'empty', () => 0, now);
  assert.equal(refunded.refunded, true);
  assert.equal(store.getWallet('host').balance, 300);
  assert.equal(settleGiveaway(store, 'empty', () => 0, now), null);
});
