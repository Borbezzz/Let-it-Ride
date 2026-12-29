'use strict';

process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../data/store');
const { CONFIG, COLLECTIBLES } = require('../config');
const { bankRates, boxWeights, dailyReward } = require('../utils/economy');
const { settleUniversalPool, settleDailySpin, settleGiveaway } = require('../utils/pools');
const { handleDeposit, handleWithdraw } = require('../commands/balance');
const { handleUpgradeButton, handleShopButton } = require('../commands/shop');
const { handleGiveawayModal } = require('../commands/giveaway');
const HOUR = 3600000;

function clock(t) {
  let now = Date.UTC(2026, 6, 1);
  t.mock.method(Date, 'now', () => now);
  return delta => { now += delta; };
}

function interaction(id, amount = 'all') {
  return {
    user: { id }, options: { getString: () => amount },
    reply: data => data, update: data => data,
  };
}

test('wallet changes, pool data and escrow state roll back together in SQLite and memory', () => {
  assert.equal(store.getDbFilePaths().db, ':memory:');
  const before = store.getBalance('rollback');
  const pool = store.getPoolData().universalPool;
  assert.throws(() => store.transaction(() => {
    store.setBalance('rollback', 50);
    store.createGiveaway('rollback', 20, HOUR);
    store.getPoolData().universalPool += 100;
    store.savePool();
    throw Error('abort');
  }), /abort/);
  assert.equal(store.getBalance('rollback'), before);
  assert.equal(store.getPoolData().universalPool, pool);
  assert.equal(store.getAllGiveaways().length, 0);
});

test('amounts reject overspending and unsafe integers without turning them into all-in bets', () => {
  for (const raw of ['1001', '2k', '-10', '1e100', 'Infinity', '1qi', '9007199254740992']) {
    assert.equal(store.parseAmount(raw, 1000), null, raw);
  }
  assert.equal(store.parseAmount('1.001k'), 1001);
  assert.equal(store.parseAmount('all', 1000), 1000);
  assert.equal(store.parseAmount('all', 0), null);
  assert.equal(store.parseAmount('1.9'), 1);
});

test('daily streak is preserved, caps at day 11 and resets after the grace period', t => {
  const advance = clock(t);
  for (let day = 1; day <= 365; day++) {
    const result = store.claimDaily('daily');
    assert.equal(result.streak, day);
    assert.equal(result.reward, Math.min(750 + 75 * (day - 1), 1500));
    assert.equal(store.claimDaily('daily'), null);
    advance(24 * HOUR);
  }
  assert.equal(dailyReward(999999), 1500);
  advance(24 * HOUR);
  assert.equal(store.claimDaily('daily').streak, 366);
  advance(48 * HOUR + 1);
  assert.equal(store.claimDaily('daily').reward, 750);
});

test('an empty bank cannot accumulate interest on a future deposit, even across a minute boundary', async t => {
  const advance = clock(t);
  const id = 'deposit';
  store.setBalance(id, 500000);
  advance(365 * 24 * HOUR - 1);
  await handleDeposit(interaction(id));
  advance(1);
  assert.equal(store.processBank(id, { forceFlush: true }), 0);
  assert.equal(store.getWallet(id).bank, 500000);
  advance(HOUR);
  await handleWithdraw(interaction(id));
  const w = store.getWallet(id);
  assert.equal(w.bank, 0);
  assert.equal(w.balance, 500000 + 52 - 37);
  assert.equal(store.getPoolData().universalPool + store.getPoolData().lossPool, 37);
  advance(10 * HOUR);
  await handleDeposit(interaction(id));
  assert.equal(store.processBank(id, { forceFlush: true }), 0);
});

test('withdrawing before the hour and redepositing does not skip contributions or earn on absent principal', async t => {
  const advance = clock(t);
  const id = 'withdraw';
  const w = store.getWallet(id);
  w.bank = 200000;
  w.balance = 8000000;
  advance(HOUR / 2);
  await handleWithdraw(interaction(id));
  assert.equal(w.balance, 8200000 - 7);
  advance(HOUR / 2);
  assert.equal(store.processBank(id, { forceFlush: true }), 10);
  assert.equal(w.bank, 10);
  assert.equal(store.applyNetWorthPoolTax(id).taxed, 0);
  assert.equal(store.processBank(id, { forceFlush: true }), 0);
});

test('each tier earns more than it contributes and net gains taper above the first tier', () => {
  const { slabs } = bankRates(2000000000, CONFIG.economy.bank.baseInvestRate);
  assert.equal(slabs.length, 7);
  for (const row of slabs) assert.ok(row.earn > 24 * row.tax);
  assert.equal(bankRates(999, 0.01).hourlyTax, 0);
  assert.equal(bankRates(2000000, 0.01).dailyInterest, 15500);
});

test('hourly and daily settlements pay the exact combined funded amount, including deposits and rounding', t => {
  const advance = clock(t);
  const ids = ['normal', 'double'];
  const wallets = ids.map(id => store.getWallet(id));
  wallets[0].bank = 100000;
  const total = () => wallets.reduce((s, w) => s + w.balance + w.bank, 0)
    + store.getPoolData().universalPool + store.getPoolData().lossPool;
  const initial = total();
  advance(HOUR);
  const result = settleUniversalPool(store, ids.map((id, i) => ({ id, weight: i + 1 })));
  assert.equal(result.totalTaxCollected, 7);
  assert.equal(total(), initial + 10);
  assert.equal(store.processBank('double', { forceFlush: true }), 0);
  const winner = settleDailySpin(store, ids.map(id => ({ id, weight: 2 })), () => 0.5);
  assert.equal(winner.winner.id, 'double');
  assert.equal(total(), initial + 10);
});

test('tiny losses and player-funded duels cannot farm XP or transferable luck', t => {
  clock(t);
  const id = 'tiny';
  for (let i = 0; i < 12; i++) {
    store.recordLoss(id, 'flip', 1);
    store.recordLoss(id, 'duel', 1000);
    store.recordWin(id, 'roulette', 35, 1);
  }
  assert.equal(store.getXpInfo(id).totalXp, 0);
  assert.equal(store.getWinChanceModifier(id), 1);
  for (let i = 0; i < 12; i++) store.recordLoss(id, 'flip', 25);
  assert.equal(store.getXpInfo(id).totalXp, 300);
  assert.equal(store.getWinChanceModifier(id), 1.015);
  assert.equal(store.getWinChanceModifier(id, Date.now(), 'letitride'), 1);
  assert.equal(store.getWinChanceModifier(id, Date.now(), 'duel'), 1);
  store.recordWin(id, 'flip', 100);
  assert.equal(store.getWinChanceModifier(id), 1);
});

test('full collections, old buffs, XP and duplicates stay inside the payout limits', () => {
  const id = 'maxed';
  const w = store.getWallet(id);
  w.inventory = [...COLLECTIBLES];
  w.interestLevel = w.cashbackLevel = w.spinMultLevel = w.universalIncomeMultLevel = 100;
  w.stats.xp = Number.MAX_SAFE_INTEGER;
  w.stats.bonuses.luck.buff = { boost: 0.0375, streak: 12, expiresAt: Date.now() + HOUR };
  w.stats.potions.lucky = { expiresAt: Date.now() + HOUR };
  const b = store.getUserBonuses(id);
  assert.ok(b.interestRate <= 0.0075 && b.interestRate > 0.005);
  assert.ok(b.cashbackRate <= 0.01 && b.cashbackRate > 0.005);
  assert.ok(b.universalIncomeDoubleChance <= 1);
  assert.ok(b.minesRevealChance <= 0.02);
  assert.ok(store.getSpinWeight(id) > 2);
  assert.ok(store.getWinChanceModifier(id) <= 1.02);
  w.inventory.push(...COLLECTIBLES);
  assert.deepEqual(store.getUserBonuses(id).items, b.items);
  assert.equal(store.getItemEffects(id).duelWinBoost, 0.01);
  assert.equal(store.getUserBonuses(id).gameBuffs.flipTripleChance, 0.01);
});

test('duplicate resale cannot bankroll more boxes at any pity level', () => {
  for (const box of [CONFIG.collectibles.mysteryBox, CONFIG.collectibles.premiumMysteryBox]) {
    for (let streak = 0; streak <= 30; streak++) {
      const weights = boxWeights(box, streak * box.pity.luckPerStreakStep);
      const total = weights.reduce((sum, e) => sum + e.weight, 0);
      const expected = weights.reduce((sum, e) => sum + e.weight * store.getDuplicateCompensation(null, e.rarity), 0) / total;
      assert.ok(expected < box.cost, `${streak} misses: ${expected} vs ${box.cost}`);
    }
  }
});

test('bulk box draws update pity immediately, reject invalid quantities and charge the quoted total', async t => {
  const id = 'buyer';
  store.setBalance(id, 100000);
  const w = store.getWallet(id);
  w.stats.mysteryBox.pityStreak = 20;
  const observed = [];
  t.mock.method(store, 'rollMysteryBox', () => {
    observed.push(w.stats.mysteryBox.pityStreak);
    return { ...COLLECTIBLES[0], _isHighRarity: observed.length === 1 };
  });
  const click = q => handleShopButton(interaction(id), ['shop', 'buybox', id, q]);
  await click('-5');
  assert.equal(w.balance, 100000);
  await click('5');
  assert.deepEqual(observed, [20, 0, 1, 2, 3]);
  assert.equal(w.balance, 100000 - 5 * CONFIG.collectibles.mysteryBox.cost);
  assert.equal(w.inventory[0].count, 5);
  assert.equal(store.sellAllDuplicates(id).totalItemsSold, 4);
  assert.equal(store.sellAllDuplicates(id).totalCoins, 0);
});

test('shop replays cannot charge the next upgrade price or move bank funds for an active potion', async () => {
  const id = 'shop';
  const w = store.getWallet(id);
  w.bank = 500000;
  const click = () => handleUpgradeButton(interaction(id), ['upgrade', 'interest', id, '0']);
  await Promise.all([click(), click()]);
  assert.equal(w.interestLevel, 1);
  assert.equal(w.balance, 500);
  assert.ok(store.buyLuckyPot(id).success);
  const bank = w.bank;
  assert.equal(store.buyLuckyPot(id).reason, 'already_active');
  assert.equal(w.bank, bank);
  assert.equal(w.balance, 0);
});

test('a failed giveaway post refunds escrow, and a resolved giveaway cannot pay again', async t => {
  const advance = clock(t);
  const id = 'host';
  const event = interaction(id);
  event.fields = { getTextInputValue: key => ({ giveaway_amount: '500', giveaway_minutes: '5' })[key] || '' };
  event.client = { channels: { fetch: async () => ({ send: async () => { throw Error('offline'); } }) } };
  await handleGiveawayModal(event);
  assert.equal(store.getBalance(id), 1000);
  assert.equal(store.getAllGiveaways().length, 0);
  event.client.channels.fetch = async () => ({ send: async () => ({ id: 'post' }) });
  await handleGiveawayModal(event);
  const g = store.getAllGiveaways()[0];
  assert.equal(store.getBalance(id), 500);
  assert.equal(store.joinGiveaway(g.id, 'winner'), true);
  advance(HOUR);
  assert.equal(store.joinGiveaway(g.id, 'late'), false);
  assert.equal(settleGiveaway(store, g.id).winnerId, 'winner');
  assert.equal(settleGiveaway(store, g.id), null);
  assert.equal(store.getBalance('winner'), 1500);
});

test('maximum boosts do not produce positive returns at any fixed ride or Mines cash-out depth', () => {
  const { returns } = require('../scripts/simulate-economy');
  for (const [name, rate] of Object.entries(returns())) {
    assert.ok(rate > 0 && rate < 1, `${name} expected gross return ${rate}`);
  }
});
