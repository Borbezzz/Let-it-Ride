const { CONFIG } = require('../config');

function dailyReward(streak) {
  const { baseReward, streakBonusPerDay, maxStreakBonus } = CONFIG.economy.daily;
  return baseReward + Math.min(maxStreakBonus, Math.max(0, streak - 1) * streakBonusPerDay);
}

// Both interest and the pool contribution use the same marginal rates.
// A new deposit changes only the portion of the balance in its own bracket.
function bankSlabs(balance) {
  const { slabs, finalScale } = CONFIG.economy.bank.tieredInterest;
  const rows = [];
  let from = 0;
  for (const { threshold, scale } of slabs) {
    if (balance <= from) break;
    rows.push({ from, to: threshold, scale, inSlab: Math.min(balance, threshold) - from });
    from = threshold;
  }
  if (balance > from) rows.push({ from, to: null, scale: finalScale, inSlab: balance - from });
  return rows;
}

function bankRates(balance, dailyRate) {
  const tax = CONFIG.economy.pools.netWorthTax;
  const taxable = balance >= tax.minNetWorth;
  const slabs = bankSlabs(balance);
  let dailyInterest = 0;
  let hourlyTax = 0;
  for (const row of slabs) {
    const basis = row.inSlab * row.scale;
    row.earn = basis * dailyRate;
    row.tax = taxable ? basis * tax.baseRate : 0;
    dailyInterest += row.earn;
    hourlyTax += row.tax;
  }
  return { slabs, dailyInterest, hourlyTax };
}

function boxWeights(config, luck) {
  const bonus = Math.max(0, Math.min(config.pity.maxLuckBonus, luck));
  return Object.entries(config.weightsByRarity).map(([rarity, weight]) => {
    const rules = config.luckWeightMultipliers[rarity];
    const factor = rules ? Math.max(rules.floor ?? 0, 1 + bonus * rules.slope) : 1;
    return { rarity, weight: weight * factor };
  });
}

module.exports = { dailyReward, bankRates, boxWeights };
