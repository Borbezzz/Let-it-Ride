const { CONFIG } = require('../config');
const store = require('../data/store');
const { maybeAnnouncePityTrigger } = require('./shared');

function safePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function getError(text) {
  return { embeds: [{ color: 0xed4245, description: text }] };
}

// Coin flip settles all flips and cashback in one synchronous wallet transaction.
async function handleFlip(interaction) {
  const userId = interaction.user.id;
  const rawAmount = interaction.options.getString('amount');
  const balance = store.getBalance(userId);
  if (!safePositiveInteger(balance)) {
    return interaction.reply(getError(`You don't have any coins. Balance: **${store.formatNumber(balance)}**`));
  }

  const bet = store.parseAmount(rawAmount, balance);
  if (!safePositiveInteger(bet)) {
    return interaction.reply(getError(CONFIG.commands.invalidAmountText));
  }

  const qty = interaction.options.getInteger('quantity') ?? 1;
  if (!Number.isSafeInteger(qty) || qty < 1 || qty > CONFIG.commands.limits.flipQuantity.max || !Number.isSafeInteger(bet * qty)) {
    return interaction.reply(getError(CONFIG.commands.invalidAmountText));
  }

  const wagerTotal = bet * qty;
  if (wagerTotal > balance) {
    return interaction.reply(getError(`Not enough coins. You only have **${store.formatNumber(balance)}**`));
  }
  if (!Number.isSafeInteger(balance + 3 * wagerTotal)) return interaction.reply(getError(CONFIG.commands.invalidAmountText));
  const allIn = wagerTotal === balance;

  const settled = store.transaction(() => {
    let wins = 0;
    let cashback = 0;
    const results = [];
    const effects = [];
    let lastPity = null;

    for (let i = 0; i < qty; i++) {
      const winChance = CONFIG.games.flip.winChance * store.getWinChanceModifier(userId);
      if (Math.random() < winChance) {
        wins++;
        const boosted = store.applyProfitBoost(userId, 'flip', bet);
        store.setBalance(userId, store.getBalance(userId) + boosted.profit);
        lastPity = null;
        if (boosted.effects && boosted.effects.length) effects.push(...boosted.effects);
        store.recordWin(userId, 'flip', boosted.profit, bet);
        results.push(CONFIG.games.flip.winMarker);
      } else {
        store.setBalance(userId, store.getBalance(userId) - bet);
        const pity = store.recordLoss(userId, 'flip', bet);
        if (pity.triggered) lastPity = pity;
        cashback += store.applyCashback(userId, bet);
        results.push(CONFIG.games.flip.lossMarker);
      }
    }

    return {
      wins, results, effects, lastPity, cashback,
      net: store.getBalance(userId) - balance,
      balance: store.getBalance(userId),
    };
  });

  const allInLine = allIn ? '\n‼️ **ALL IN!**' : '';
  const cashbackLine = settled.cashback > 0 ? ` (${store.formatNumber(settled.cashback)} cashback)` : '';
  const effectsLine = settled.effects.length ? `\n${settled.effects.join('\n')}` : '';
  const color = settled.net > 0 ? 0x57f287 : settled.net < 0 ? 0xed4245 : 0x5865f2;
  await interaction.reply({ embeds: [{
    color,
    title: qty === 1 ? '🪙 Coin Flip' : `🪙 Coin Flip x${qty}`,
    description: `${qty > 1 ? `${settled.results.join(' ')}\n**${settled.wins}**W **${qty - settled.wins}**L | ` : ''}Net: **${settled.net >= 0 ? '+' : ''}${store.formatNumber(settled.net)}**${cashbackLine}${allInLine}${effectsLine}\nBalance: **${store.formatNumber(settled.balance)}**`,
  }] });
  if (settled.lastPity) await maybeAnnouncePityTrigger(interaction, userId, settled.lastPity);
}

module.exports = { handleFlip };
