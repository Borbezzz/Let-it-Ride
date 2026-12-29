const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { CONFIG } = require('../config');
const store = require('../data/store');

function buildSlabLines() {
  const netWorthTax = CONFIG.economy.pools.netWorthTax || {};
  const contSlabs = netWorthTax.slabs || [];
  const contFinal = netWorthTax.finalScale ?? 0;
  let slabLines = '';
  let prevThreshold = 0;
  for (let i = 0; i < contSlabs.length; i++) {
    const s = contSlabs[i];
    const pct = (s.scale * 100).toFixed(0);
    slabLines += `> Slab ${i + 1}: ${store.formatNumber(prevThreshold)}–${store.formatNumber(s.threshold)} - **${pct}%** of base rate\n`;
    prevThreshold = s.threshold;
  }
  const finalPct = contFinal * 100;
  const finalFmt = finalPct >= 0.1 ? finalPct.toFixed(1) : finalPct.toFixed(2);
  slabLines += `> Slab ${contSlabs.length + 1}: ${store.formatNumber(prevThreshold)}+ - **${finalFmt}%** of tax`;
  return { slabLines, contSlabs, contFinal };
}

function buildMainEmbed(userId) {
  const poolData = store.getPoolData();
  const nextHourly = (Math.floor(Date.now() / 3600000) + 1) * 3600000;
  const minsH = Math.max(0, Math.floor((nextHourly - Date.now()) / 60000));
  const players = store.getPlayerCount();
  const share = players > 0 ? Math.floor(poolData.universalPool / players) : 0;

  const netWorthTax = CONFIG.economy.pools.netWorthTax || {};
  const taxMin = netWorthTax.minNetWorth || 0;
  const baseRate = netWorthTax.baseRate || 0;
  const basePct = (baseRate * 100).toFixed(4);
  const wallets = store.getAllWallets();
  const eligible = Object.keys(wallets).filter(id => /^\d{17,20}$/.test(id) && wallets[id].balance + wallets[id].bank > 0);
  const totalWeight = eligible.reduce((sum, id) => sum + store.getSpinWeight(id), 0);
  const odds = eligible.includes(userId) && totalWeight ? store.getSpinWeight(userId) / totalWeight : 0;
  const { dailySpinHourLocal, dailySpinMinuteLocal } = CONFIG.bot.scheduler;
  const splitToLossPool = Math.max(0, Math.min(1, netWorthTax.splitToLossPool ?? 0.5));
  const splitToUniversal = 1 - splitToLossPool;
  const { slabLines } = buildSlabLines();

  return {
    title: '🏦 Universal Pool',
    color: 0x2b2d31,
    description: `> Hourly bank contribution: **${basePct}% base** (applies at **${store.formatNumber(taxMin)}+** in savings)`,
    fields: [
      { name: 'Pool Balance', value: `**${store.formatNumber(poolData.universalPool)}** coins`, inline: true },
      { name: 'Average share', value: `~**${store.formatNumber(share)}** coins`, inline: true },
      { name: 'Next Payout', value: `**${minsH}m**`, inline: true },
      {
        name: 'Bank contribution tiers',
        value: `> Contributions accrue while deposited. They settle hourly or when spending savings.\n> Split: **${Math.round(splitToUniversal * 100)}%** to Universal Pool, **${Math.round(splitToLossPool * 100)}%** to Daily Spin Pool.\n${slabLines}`,
        inline: false,
      },
      {
        name: '🎰 Daily Spin Pool',
        value: `> Total: **${store.formatNumber(poolData.lossPool)}** coins\n> Funded by the same hourly bank tax\n> Spins at ${dailySpinHourLocal}:${String(dailySpinMinuteLocal).padStart(2, "0")} server time. Estimated chance **${(odds * 100).toFixed(2)}%** based on current wallets.\n> The winner takes the entire pool.`,
        inline: false,
      },
    ],
    footer: { text: 'Hourly income perks weight your share (1x or 2x). The rounding remainder stays in the pool. Use 📊 Breakdown for tax totals.' },
  };
}

function buildBreakdownEmbed() {
  const poolData = store.getPoolData();
  const slabStats = store.getPoolSlabStats();
  const { contSlabs, contFinal } = buildSlabLines();

  const totalContributed = slabStats._totalContributed || 0;
  let slabLines = '';
  let prevThreshold = 0;
  for (let i = 0; i < contSlabs.length; i++) {
    const s = contSlabs[i];
    const pct = (s.scale * 100).toFixed(0);
    const contributed = slabStats[`slab_${i}`] || 0;
    slabLines += `> Slab ${i + 1}: ${store.formatNumber(prevThreshold)}–${store.formatNumber(s.threshold)} (**${pct}%** of base rate)\n`;
    slabLines += `> ↳ Total sent to pool: **${store.formatNumber(Math.round(contributed))}**\n`;
    prevThreshold = s.threshold;
  }
  const finalIdx = contSlabs.length;
  const finalPct = contFinal * 100;
  const finalFmt = finalPct >= 0.1 ? finalPct.toFixed(1) : finalPct.toFixed(2);
  const finalContributed = slabStats[`slab_${finalIdx}`] || 0;
  slabLines += `> Slab ${finalIdx + 1}: ${store.formatNumber(prevThreshold)}+ (**${finalFmt}%** of base rate)\n`;
  slabLines += `> ↳ Total sent to pool: **${store.formatNumber(Math.round(finalContributed))}**`;

  return {
    title: '📊 Pool Contribution Breakdown',
    color: 0x2b2d31,
    description: `Total bank contributions by tier since the new rates took effect.`,
    fields: [
      {
        name: 'Per-Slab Contributions',
        value: slabLines || '> No data yet',
        inline: false,
      },
      {
        name: 'Totals',
        value: `> Total ever contributed: **${store.formatNumber(Math.round(totalContributed))}**\n> Current pool balance: **${store.formatNumber(poolData.universalPool)}**`,
        inline: false,
      },
    ],
    footer: { text: 'Use 🏦 Main to go back' },
  };
}

async function handlePool(interaction) {
  const userId = interaction.user.id;
  const embed = buildMainEmbed(userId);
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`pool_breakdown_${userId}`)
      .setLabel('📊 Breakdown')
      .setStyle(ButtonStyle.Secondary)
  );
  return interaction.reply({ embeds: [embed], components: [row] });
}

async function handlePoolButton(interaction) {
  const parts = interaction.customId.split('_');
  // pool_breakdown_userId  or  pool_main_userId
  const action = parts[1];
  const userId = interaction.user.id;

  if (action === 'breakdown') {
    const embed = buildBreakdownEmbed();
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`pool_main_${userId}`)
        .setLabel('🏦 Main')
        .setStyle(ButtonStyle.Secondary)
    );
    return interaction.update({ embeds: [embed], components: [row] });
  }

  if (action === 'main') {
    const embed = buildMainEmbed(userId);
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`pool_breakdown_${userId}`)
        .setLabel('📊 Breakdown')
        .setStyle(ButtonStyle.Secondary)
    );
    return interaction.update({ embeds: [embed], components: [row] });
  }
}

module.exports = { handlePool, handlePoolButton };
