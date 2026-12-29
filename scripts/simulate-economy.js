'use strict';

// This entry point must never import the on-disk database or log into Discord.
process.env.NODE_ENV = 'test';
const assert = require('node:assert/strict');
const store = require('../data/store');
const { CONFIG, COLLECTIBLES } = require('../config');
const { simulateBlackjack } = require('./simulate-blackjack');
const { getMinesMultiplier } = require('../games/mines');
const { dailyReward, boxWeights } = require('../utils/economy');
const { allocateWeightedShares } = require('../utils/pools');

function maxedPlayer() {
  const uid = 'simulated';
  const w = store.getWallet(uid);
  w.interestLevel = w.cashbackLevel = w.spinMultLevel = w.universalIncomeMultLevel = CONFIG.economy.upgrades.maxLevel;
  w.stats.xp = Number.MAX_SAFE_INTEGER;
  w.inventory = [...COLLECTIBLES, ...COLLECTIBLES];
  w.stats.potions.lucky = { expiresAt: Date.now() + 1800000 };
  for (let i = 0; i < 12; i++) store.recordLoss(uid, 'flip', CONFIG.xp.minimumStake);
  return uid;
}

// Use full configured caps and ignore flooring for conservative upper bounds.
function returns() {
  const uid = maxedPlayer();
  const { limits } = CONFIG.economy;
  const { flip, letItRide, roulette, mines } = CONFIG.games;
  const cb = limits.cashbackRate;
  const p = flip.winChance * store.getWinChanceModifier(uid);
  const ride = letItRide.winChancePerRide * store.getWinChanceModifier(uid, Date.now(), 'letitride');
  const wheel = (numbers, profit) => {
    const win = numbers / roulette.wheelSize;
    return win * (1 + profit) + (1 - win) * cb;
  };
  const expected = {
    flip: p * (2 + 2 * limits.flipTripleChance) + (1 - p) * cb,
    ride: 0,
    red: wheel(roulette.redNumbers.length, roulette.payoutProfitMultipliers.redOrBlack),
    green: wheel(1, roulette.payoutProfitMultipliers.green),
    allIn17: wheel(1, roulette.payoutProfitMultipliers.allIn17),
    mines: 0,
  };
  for (let n = 1; n <= 53; n++) {
    const survival = ride ** n;
    expected.ride = Math.max(expected.ride, survival * 2 ** n + (1 - survival) * cb);
  }
  for (let count = 1; count <= CONFIG.commands.limits.minesCount.max; count++) {
    let survival = 1;
    for (let depth = 1; depth <= mines.total - count; depth++) {
      survival *= (mines.total - count - depth + 1) / (mines.total - depth + 1);
      const refund = limits.minesRefundChance;
      const gross = getMinesMultiplier(depth, count) * survival + (1 - survival) * (refund + (1 - refund) * cb);
      expected.mines = Math.max(expected.mines, gross);
    }
  }
  for (const [name, box] of Object.entries({ box: CONFIG.collectibles.mysteryBox, premium: CONFIG.collectibles.premiumMysteryBox })) {
    const weights = boxWeights(box, box.pity.maxLuckBonus);
    const total = weights.reduce((n, r) => n + r.weight, 0);
    const resale = weights.reduce((n, r) => n + r.weight * store.getDuplicateCompensation(null, r.rarity), 0);
    expected[name] = resale / total / box.cost;
  }
  return expected;
}

// Stress a more generous scenario than real play: give the grinder every
// bonus for all 500 rounds, without charging for the streak, potion or items.
function grind({ probability, cashback, triple }, players = 10000) {
  let seed = 2112;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  let net = 0;
  let turnover = 0;
  let broke = 0;
  for (let i = 0; i < players; i++) {
    let balance = 100000;
    const bet = 1000;
    for (let round = 0; round < 500 && balance >= bet; round++) {
      const win = random() < probability;
      const multiplier = random() < triple ? 3 : 1;
      balance += win ? bet * multiplier : -bet + Math.floor(bet * cashback);
      turnover += bet;
    }
    net += balance - 100000;
    if (balance < bet) broke++;
  }
  return { players, averageNet: net / players, netPercent: 100 * net / turnover, broke };
}

function main() {
  assert.equal(store.getDbFilePaths().db, ':memory:');
  const expected = returns();
  console.log('Upper bound on coins returned per 100 wagered or spent, including stake');
  for (const [name, rate] of Object.entries(expected)) {
    console.log(`${name.padEnd(12)} ${(rate * 100).toFixed(4)}`);
    assert.ok(rate > 0 && rate < 1, name);
  }
  // Frozen baseline from f5cbe29 with only the L100 upgrade for cashback.
  const before = grind({ probability: 0.5 * (1 + 0.0375 + 0.005), cashback: 0.005, triple: 0.02 });
  const { limits } = CONFIG.economy;
  const after = grind({
    probability: CONFIG.games.flip.winChance * limits.winChanceModifier,
    cashback: limits.cashbackRate, triple: limits.flipTripleChance,
  });
  console.table({ before, after });
  console.table(simulateBlackjack());
  const claims = Array.from({ length: 365 }, (_, i) => dailyReward(i + 1));
  console.log('365 consecutive daily claims:', claims.reduce((a, b) => a + b, 0));
  const result = allocateWeightedShares(10000, Array.from({ length: 100 }, (_, id) => ({ id, weight: 2 })));
  console.log('All 100 recipients boosted, 10,000 funded:', result.distributed, 'paid,', result.remainder, 'remaining');
  assert.equal(result.distributed + result.remainder, 10000);
}

if (require.main === module) main();
module.exports = { returns };
