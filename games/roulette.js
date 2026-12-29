const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { CONFIG } = require('../config');
const store = require('../data/store');

const activeGames = new Map();
const pendingAllIns = new Map();
const REDS = CONFIG.games.roulette.redNumbers;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

function safePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

store.registerSessionMaps('session:roulette', { activeGames, pendingAllIns });

function persistRouletteSessions() {
  store.setRuntimeState('session:roulette', {
    activeGames: Object.fromEntries(activeGames),
    pendingAllIns: Object.fromEntries(pendingAllIns),
  });
}

function restoreRouletteSessions() {
  const state = store.getRuntimeState('session:roulette', null);
  if (!state || typeof state !== 'object') return;
  if (state.activeGames && typeof state.activeGames === 'object') {
    for (const [uid, game] of Object.entries(state.activeGames)) {
      if (game && game.version === 2 && typeof game.sessionId === 'string' && Number.isSafeInteger(game.bet)) activeGames.set(uid, game);
    }
  }
  if (state.pendingAllIns && typeof state.pendingAllIns === 'object') {
    for (const [uid, pending] of Object.entries(state.pendingAllIns)) {
      if (pending && pending.version === 2 && typeof pending.sessionId === 'string' && Number.isSafeInteger(pending.quotedBalance)) pendingAllIns.set(uid, pending);
    }
  }
}

restoreRouletteSessions();

function getColor(num) {
  return num === CONFIG.games.roulette.greenNumber ? 'green' : (REDS.includes(num) ? 'red' : 'black');
}

function error(text) {
  return { embeds: [{ color: 0xed4245, description: text }] };
}

async function handleRoulette(interaction) {
  const uid = interaction.user.id;
  if (activeGames.has(uid) || pendingAllIns.has(uid)) return interaction.reply(error('Finish or cancel your current roulette game first.'));
  const balance = store.getBalance(uid);
  if (!safePositiveInteger(balance)) return interaction.reply(error(`Not enough coins. You only have **${store.formatNumber(balance)}**`));
  const bet = store.parseAmount(interaction.options.getString('amount'), balance);
  if (!safePositiveInteger(bet)) return interaction.reply(error(CONFIG.commands.invalidAmountText));
  const maxProfit = bet * Math.max(
    CONFIG.games.roulette.payoutProfitMultipliers.redOrBlack,
    CONFIG.games.roulette.payoutProfitMultipliers.green,
  );
  if (!Number.isSafeInteger(maxProfit) || !Number.isSafeInteger(balance + maxProfit)) {
    return interaction.reply(error(CONFIG.commands.invalidAmountText));
  }

  const game = store.transaction(() => {
    const currentBalance = store.getBalance(uid);
    if (activeGames.has(uid) || pendingAllIns.has(uid) || bet > currentBalance) return null;
    const created = { version: 2, sessionId: randomUUID().replaceAll('-', ''), bet, createdAt: Date.now() };
    activeGames.set(uid, created);
    persistRouletteSessions();
    return created;
  });
  if (!game) return interaction.reply(error(`Not enough coins. You only have **${store.formatNumber(store.getBalance(uid))}**`));

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`roulette_red_${game.sessionId}_${uid}`).setLabel(CONFIG.games.roulette.labels.red).setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`roulette_black_${game.sessionId}_${uid}`).setLabel(CONFIG.games.roulette.labels.black).setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`roulette_green_${game.sessionId}_${uid}`).setLabel(CONFIG.games.roulette.labels.green).setStyle(ButtonStyle.Success),
  );
  return interaction.reply({ embeds: [{ color: 0x5865f2, title: '🎡 Roulette', description: `Bet: **${store.formatNumber(bet)}**\nPick your color below.` }], components: [row] });
}

async function handleRouletteButton(interaction, parts) {
  const choice = parts[1];
  const sessionId = parts[2];
  const uid = parts[3];
  if (interaction.user.id !== uid) return interaction.reply({ content: 'Not your game!', ephemeral: true });
  if (!['red', 'black', 'green'].includes(choice)) return interaction.reply({ content: 'Invalid choice.', ephemeral: true });
  const game = activeGames.get(uid);
  if (!game || game.sessionId !== sessionId || game.version !== 2) return interaction.reply({ content: 'Session expired.', ephemeral: true });

  const outcome = store.transaction(() => {
    if (activeGames.get(uid) !== game || game.sessionId !== sessionId) return { error: 'expired' };
    const balance = store.getBalance(uid);
    if (!safePositiveInteger(balance) || balance < game.bet) {
      activeGames.delete(uid);
      persistRouletteSessions();
      return { error: 'funds' };
    }

    const profitMultiplier = choice === 'green'
      ? CONFIG.games.roulette.payoutProfitMultipliers.green
      : CONFIG.games.roulette.payoutProfitMultipliers.redOrBlack;
    const profit = game.bet * profitMultiplier;
    if (!Number.isSafeInteger(profit) || !Number.isSafeInteger(balance + profit)) return { error: 'limit' };

    const num = Math.floor(Math.random() * CONFIG.games.roulette.wheelSize);
    const color = getColor(num);
    const won = choice === color;
    if (!won) {
      store.setBalance(uid, balance - game.bet);
      store.recordLoss(uid, 'roulette', game.bet);
      const cashback = store.applyCashback(uid, game.bet);
      activeGames.delete(uid);
      persistRouletteSessions();
      return { num, color, won: false, cashback, balance: store.getBalance(uid) };
    }

    store.recordWin(uid, 'roulette', profit, game.bet);
    store.setBalance(uid, balance + profit);
    activeGames.delete(uid);
    persistRouletteSessions();
    return { num, color, won: true, profit, balance: store.getBalance(uid) };
  });

  if (outcome.error === 'expired') return interaction.reply({ content: 'Session expired.', ephemeral: true });
  if (outcome.error === 'funds') return interaction.update({ embeds: [{ color: 0xed4245, title: '🎡 Roulette', description: 'Your balance changed and no longer covers this bet. No coins were charged.' }], components: [] });
  if (outcome.error === 'limit') return interaction.reply({ content: 'This payout exceeds the safe coin limit. The game is still active.', ephemeral: true });
  if (outcome.won) return interaction.update({ embeds: [{
    color: 0x57f287, title: '🎡 Roulette',
    description: `Ball: **${outcome.num} (${outcome.color.toUpperCase()})**\nWon **${store.formatNumber(outcome.profit)}**\nBalance: **${store.formatNumber(outcome.balance)}**`,
  }], components: [] });
  const cashback = outcome.cashback > 0 ? ` (+${store.formatNumber(outcome.cashback)} back)` : '';
  return interaction.update({ embeds: [{
    color: 0xed4245, title: '🎡 Roulette',
    description: `Ball: **${outcome.num} (${outcome.color.toUpperCase()})**\nLost **${store.formatNumber(game.bet)}**${cashback}\nBalance: **${store.formatNumber(outcome.balance)}**`,
  }], components: [] });
}

async function handleAllIn17(interaction) {
  const uid = interaction.user.id;
  const purse = store.getBalance(uid);
  if (!safePositiveInteger(purse)) return interaction.reply(error('Your purse is empty. This command uses purse coins only.'));
  if (purse > Math.floor(MAX_SAFE / (CONFIG.games.roulette.payoutProfitMultipliers.allIn17 + 1))) {
    return interaction.reply(error(CONFIG.commands.invalidAmountText));
  }
  if (activeGames.has(uid) || pendingAllIns.has(uid)) return interaction.reply(error('Finish or cancel your current roulette game first.'));

  const pending = store.transaction(() => {
    const currentBalance = store.getBalance(uid);
    if (currentBalance !== purse || activeGames.has(uid) || pendingAllIns.has(uid)) return null;
    const created = { version: 2, sessionId: randomUUID().replaceAll('-', ''), quotedBalance: purse, createdAt: Date.now() };
    pendingAllIns.set(uid, created);
    persistRouletteSessions();
    return created;
  });
  if (!pending) return interaction.reply(error('Your balance changed. Start the confirmation again.'));
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`allin17_yes_${pending.sessionId}_${uid}`).setLabel('Yes, send it').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`allin17_no_${pending.sessionId}_${uid}`).setLabel("No, I'm scared").setStyle(ButtonStyle.Danger),
  );
  return interaction.reply({ embeds: [{ color: 0xfee75c, title: '🎰 ALL IN 17 BLACK', description: `Are you sure you want to risk everything?\nThis bet uses **purse only** (bank is safe).\n\nQuoted purse: **${store.formatNumber(purse)}**` }], components: [row] });
}

async function handleAllIn17Button(interaction, parts) {
  const action = parts[1];
  const sessionId = parts[2];
  const uid = parts[3];
  if (interaction.user.id !== uid) return interaction.reply({ content: 'This confirmation is not yours.', ephemeral: true });
  const pending = pendingAllIns.get(uid);
  if (!pending || pending.sessionId !== sessionId || pending.version !== 2) return interaction.reply({ content: 'This confirmation expired. Start again.', ephemeral: true });
  if (action === 'no') {
    pendingAllIns.delete(uid);
    persistRouletteSessions();
    return interaction.update({ embeds: [{ color: 0x5865f2, description: 'Cancelled. Your purse and bank are unchanged.' }], components: [] });
  }
  if (action !== 'yes') return interaction.reply({ content: 'Invalid choice.', ephemeral: true });

  const outcome = store.transaction(() => {
    if (pendingAllIns.get(uid) !== pending || pending.sessionId !== sessionId) return { error: 'expired' };
    const purse = store.getBalance(uid);
    if (purse !== pending.quotedBalance || activeGames.has(uid)) {
      pendingAllIns.delete(uid);
      persistRouletteSessions();
      return { error: 'changed', purse };
    }
    const num = Math.floor(Math.random() * CONFIG.games.roulette.wheelSize);
    pendingAllIns.delete(uid);
    if (num === CONFIG.games.roulette.allIn.luckyNumber) {
      const profit = purse * CONFIG.games.roulette.payoutProfitMultipliers.allIn17;
      const payout = purse + profit;
      if (!Number.isSafeInteger(payout)) return { error: 'limit' };
      store.recordWin(uid, 'roulette', profit, purse);
      store.setBalance(uid, payout);
      persistRouletteSessions();
      return { won: true, num, payout };
    }
    store.setBalance(uid, 0);
    store.recordLoss(uid, 'roulette', purse);
    const cashback = store.applyCashback(uid, purse);
    persistRouletteSessions();
    return { won: false, num, cashback, balance: store.getBalance(uid) };
  });

  if (outcome.error === 'expired') return interaction.reply({ content: 'This confirmation expired. Start again.', ephemeral: true });
  if (outcome.error === 'changed') return interaction.update({ embeds: [{ color: 0xed4245, title: '🎰 ALL IN 17 BLACK', description: `Your purse changed from **${store.formatNumber(pending.quotedBalance)}** to **${store.formatNumber(outcome.purse)}**. Nothing was wagered. Confirm the new amount again.` }], components: [] });
  if (outcome.error === 'limit') return interaction.update({ embeds: [{ color: 0xed4245, description: 'This payout exceeds the safe coin limit. No coins were wagered.' }], components: [] });
  if (outcome.won) return interaction.update({ embeds: [{ color: 0x57f287, title: '🎰 ALL IN 17 BLACK', description: `Ball: **17 (BLACK)**\n\n🎉🎉🎉 **HIT!!!** 🎉🎉🎉\nPurse: ${store.formatNumber(pending.quotedBalance)} -> **${store.formatNumber(outcome.payout)}**\nBank was not touched.` }], components: [] });
  const cashback = outcome.cashback > 0 ? `\nCashback: +${store.formatNumber(outcome.cashback)} to purse` : '';
  return interaction.update({ embeds: [{ color: 0xed4245, title: '🎰 ALL IN 17 BLACK', description: `Ball: **${outcome.num} (${getColor(outcome.num).toUpperCase()})**\n\n💀 Lost **${store.formatNumber(pending.quotedBalance)}** from purse.${cashback}\nBank was not touched.` }], components: [] });
}

function expireSessions(ttlMs) {
  const now = Date.now();
  let expired = 0;
  store.transaction(() => {
    for (const [uid, game] of activeGames) {
      if (game.createdAt && now - game.createdAt > ttlMs) {
        activeGames.delete(uid);
        expired++;
      }
    }
    for (const [uid, pending] of pendingAllIns) {
      if (pending.createdAt && now - pending.createdAt > ttlMs) {
        pendingAllIns.delete(uid);
        expired++;
      }
    }
    if (expired > 0) persistRouletteSessions();
  });
  return expired;
}

module.exports = { activeGames, pendingAllIns, handleRoulette, handleRouletteButton, handleAllIn17, handleAllIn17Button, expireSessions };
