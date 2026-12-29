'use strict';

/** Allocate a pool using integer weights. Flooring each proportional share
 * keeps any indivisible remainder in the pool for the next payout. */
function allocateWeightedShares(amount, weightedEntries) {
  const budget = Math.max(0, Math.floor(Number(amount) || 0));
  const entries = (weightedEntries || []).map((entry) => ({
    id: entry.id,
    weight: Math.max(0, Math.floor(Number(entry.weight) || 0)),
  })).filter((entry) => entry.weight > 0);
  const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  if (!budget || !totalWeight) return { shares: [], totalWeight, distributed: 0, remainder: budget };

  const shares = entries.map((entry) => ({
    id: entry.id,
    weight: entry.weight,
    amount: Math.floor((budget * entry.weight) / totalWeight),
  }));
  const distributed = shares.reduce((sum, share) => sum + share.amount, 0);
  return { shares, totalWeight, distributed, remainder: budget - distributed };
}

function pickWeightedEntry(entries, random = Math.random) {
  const valid = (entries || []).filter((entry) => Number.isFinite(entry.weight) && entry.weight > 0);
  const total = valid.reduce((sum, entry) => sum + entry.weight, 0);
  if (!total) return null;
  let roll = Math.max(0, Math.min(1 - Number.EPSILON, Number(random()) || 0)) * total;
  for (const entry of valid) {
    roll -= entry.weight;
    if (roll < 0) return entry;
  }
  return valid[valid.length - 1] || null;
}

/** Pay weighted hourly shares from the live pool snapshot. */
function settleUniversalPool(store, weightedEntries, now = Date.now()) {
  return store.transaction(() => {
    const poolData = store.getPoolData();
    const interestRows = [];
    let contributors = 0;
    let totalTaxCollected = 0;
    for (const { id } of weightedEntries) {
      const interest = store.processBank(id, { forceFlush: true });
      interestRows.push({ id, interest });
      const { taxed } = store.applyNetWorthPoolTax(id);
      if (taxed) contributors++;
      totalTaxCollected += taxed;
    }
    const result = allocateWeightedShares(poolData.universalPool, weightedEntries);
    for (const share of result.shares) {
      if (share.amount <= 0) continue;
      store.getWallet(share.id).bank += share.amount;
      store.trackUniversalIncome(share.id, share.amount);
    }
    poolData.universalPool -= result.distributed;
    poolData.lastHourlyPayout = now;
    store.savePool();
    store.saveWallets();
    return { ...result, interestRows, contributors, totalTaxCollected };
  });
}

/** Pay the daily pool exactly once; weight changes odds, never prize size. */
function settleDailySpin(store, entries, random = Math.random, now = Date.now()) {
  return store.transaction(() => {
    const poolData = store.getPoolData();
    const basePrize = Math.max(0, Math.floor(Number(poolData.lossPool) || 0));
    if (!basePrize) return null;
    const winner = pickWeightedEntry(entries, random);
    if (!winner) return null;
    store.getWallet(winner.id).balance += basePrize;
    store.trackDailySpinWin(winner.id, basePrize);
    poolData.lossPool = 0;
    poolData.lastDailySpin = now;
    store.savePool();
    store.saveWallet(winner.id);
    return { winner, prize: basePrize };
  });
}

/** Settle an expired giveaway once, with prize/refund and removal in one
 * synchronous store transaction. Removing first is the idempotency lock. */
function settleGiveaway(store, giveawayId, random = Math.random, now = Date.now()) {
  return store.transaction(() => {
    const giveaway = store.getGiveaway(giveawayId);
    if (!giveaway || giveaway.expiresAt > now) return null;
    const participants = Array.isArray(giveaway.participants) ? giveaway.participants : [];
    const winnerId = participants.length
      ? participants[Math.floor(Math.max(0, Math.min(1 - Number.EPSILON, Number(random()) || 0)) * participants.length)]
      : null;

    // Delete before crediting so competing resolvers cannot settle it twice.
    store.removeGiveaway(giveaway.id);
    const recipientId = winnerId || giveaway.initiatorId;
    const recipient = store.getWallet(recipientId);
    recipient.balance += giveaway.amount;
    if (winnerId) {
      store.trackGiveawayWin(winnerId, giveaway.amount);
      store.trackGiveawayCreated(giveaway.initiatorId, giveaway.amount);
    }
    store.saveTwoWallets(giveaway.initiatorId, recipientId);
    return { giveaway, winnerId, refunded: !winnerId };
  });
}

module.exports = {
  allocateWeightedShares, pickWeightedEntry,
  settleUniversalPool, settleDailySpin, settleGiveaway,
};
