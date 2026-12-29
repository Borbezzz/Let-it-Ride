const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { createDeck, getHandValue, formatCard, formatHand, canSplit } = require('./cards');
const { CONFIG } = require('../config');
const store = require('../data/store');

const activeGames = new Map();
const activeSplitGames = new Map();

store.registerSessionMaps('session:blackjack', { activeGames, activeSplitGames });

function persistBlackjackSessions() {
  store.setRuntimeState('session:blackjack', {
    version: 2,
    activeGames: Object.fromEntries(activeGames),
    activeSplitGames: Object.fromEntries(activeSplitGames),
  });
}

function restoreBlackjackSessions() {
  const state = store.getRuntimeState('session:blackjack', null);
  if (!state || typeof state !== 'object') return;
  let migrated = false;
  if (state.activeGames && typeof state.activeGames === 'object') {
    for (const [uid, game] of Object.entries(state.activeGames)) {
      if (!game || !Number.isSafeInteger(game.bet) || game.bet <= 0) continue;
      if (!game.id) { game.id = randomUUID(); migrated = true; }
      if (game.initialAction === undefined) game.initialAction = game.playerHand && game.playerHand.length === 2;
      activeGames.set(uid, game);
    }
  }
  if (state.activeSplitGames && typeof state.activeSplitGames === 'object') {
    for (const [uid, game] of Object.entries(state.activeSplitGames)) {
      if (!game || !Array.isArray(game.hands) || !game.hands.length) continue;
      if (!game.id) { game.id = randomUUID(); migrated = true; }
      activeSplitGames.set(uid, game);
    }
  }
  // Keep old funded sessions so they can be settled by their new auto-stand
  // expiry path instead of silently abandoning their already-debited wagers.
  if (migrated || state.version !== 2) persistBlackjackSessions();
}

restoreBlackjackSessions();

/* ── UI helpers ─────────────────────────────────────────── */

function bjButtons(userId, gameId, canDbl, canSplt, handIdx) {
  const pfx = handIdx !== undefined ? `bjsplit_${handIdx}` : 'bj';
  const btns = [
    new ButtonBuilder().setCustomId(`${pfx}_hit_${userId}_${gameId}`).setLabel('Hit').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`${pfx}_stand_${userId}_${gameId}`).setLabel('Stand').setStyle(ButtonStyle.Secondary),
  ];
  if (canDbl) btns.push(new ButtonBuilder().setCustomId(`${pfx}_double_${userId}_${gameId}`).setLabel('Double').setStyle(ButtonStyle.Danger));
  if (canSplt) btns.push(new ButtonBuilder().setCustomId(`${pfx}_split_${userId}_${gameId}`).setLabel('Split').setStyle(ButtonStyle.Success));
  return new ActionRowBuilder().addComponents(btns);
}

/** Build an in-progress embed (blue) showing player/dealer hands. */
function buildHandEmbed(title, playerCards, dealerStr, bet, extra) {
  const pv = getHandValue(playerCards);
  const fields = [
    { name: 'Your Hand', value: `${formatHand(playerCards)} (${pv})`, inline: true },
    { name: 'Dealer', value: dealerStr, inline: true },
  ];
  if (extra) fields.push({ name: '\u200b', value: extra, inline: false });
  return {
    title: `🃏 ${title}`,
    color: 0x5865f2,
    fields,
    footer: { text: `Bet: ${store.formatNumber(bet)}` },
  };
}

/** Build a result embed with color-coded outcome. */
function buildResultEmbed({ title, playerCards, pv, dealerCards, dv, outcome, color, details }) {
  const fields = [
    { name: 'Your Hand', value: `${formatHand(playerCards)} (${pv})`, inline: true },
    { name: 'Dealer', value: `${formatHand(dealerCards)} (${dv})`, inline: true },
    { name: '\u200b', value: '\u200b', inline: false },
  ];
  if (details) {
    for (const d of details) {
      fields.push({ name: d.name, value: d.value, inline: d.inline ?? true });
    }
  }
  return {
    title: `🃏 ${title}`,
    description: outcome,
    color,
    fields,
  };
}

function renderSplitStatus(game) {
  const fields = [];
  for (let h = 0; h < game.hands.length; h++) {
    const hand = game.hands[h], val = getHandValue(hand.cards);
    const st = hand.done ? (val > 21 ? ' BUST' : ' ✓') : (h === game.activeHand ? ' ◀' : '');
    fields.push({
      name: `Hand ${h + 1}${st}`,
      value: `${formatHand(hand.cards)} (${val})`,
      inline: true,
    });
  }
  fields.push({ name: '\u200b', value: '\u200b', inline: false });
  fields.push({
    name: 'Dealer',
    value: `${formatCard(game.dealerHand[0])} + ?`,
    inline: false,
  });
  return {
    title: CONFIG.games.blackjack.labels.splitTitle,
    color: 0x5865f2,
    fields,
    footer: { text: `${store.formatNumber(game.betPerHand)} per hand` },
  };
}

function dealerPlay(hand, deck) {
  let value = getHandValue(hand);
  while (value < CONFIG.games.blackjack.dealerStandValue) {
    hand.push(deck.pop());
    value = getHandValue(hand);
  }
  return value;
}

// Every hand already has its stake deducted. Both timeouts and explicit stands
// use the same settlement and remove the saved game in the wallet transaction.
function settle(uid, game) {
  const split = !!game.hands;
  const hands = game.hands || [{ cards: game.playerHand, bet: game.bet }];
  const natural = !split && game.playerHand.length === 2 && getHandValue(game.playerHand) === 21;
  const dealerNatural = game.dealerHand.length === 2 && getHandValue(game.dealerHand) === 21;
  const dealerValue = natural || hands.every(h => getHandValue(h.cards) > 21)
    ? getHandValue(game.dealerHand) : dealerPlay(game.dealerHand, game.deck);

  let stake = 0;
  let payout = 0;
  const results = hands.map(({ cards, bet }) => {
    const value = getHandValue(cards);
    let profit;
    if (natural) profit = dealerNatural ? 0 : Math.floor(bet * CONFIG.games.blackjack.naturalBlackjackProfitMultiplier);
    else if (value > 21 || dealerNatural) profit = -bet;
    else if (dealerValue > 21 || value > dealerValue) profit = bet;
    else profit = value === dealerValue ? 0 : -bet;
    stake += bet;
    payout += bet + profit;
    return { cards, value, profit };
  });
  const net = payout - stake;
  if (payout) store.setBalance(uid, store.getBalance(uid) + payout);
  if (net > 0) store.recordWin(uid, 'blackjack', net, stake);
  if (net < 0) store.recordLoss(uid, 'blackjack', -net, stake);
  (split ? activeSplitGames : activeGames).delete(uid);
  persistBlackjackSessions();
  return { results, net, natural, dealerNatural, dealerValue };
}

function outcomeLabel({ value, profit }) {
  if (!profit) return 'Push • Stake returned';
  if (profit > 0) return `Won +${store.formatNumber(profit)}`;
  return `${value > 21 ? 'Bust' : 'Lost'} −${store.formatNumber(-profit)}`;
}

function finish(uid, game, doubled = false) {
  const { results, net, natural, dealerNatural, dealerValue } = settle(uid, game);
  const balance = `Balance **${store.formatNumber(store.getBalance(uid))}**`;
  const color = net > 0 ? 0x57f287 : net < 0 ? 0xed4245 : 0x5865f2;
  let embed;
  if (game.hands) {
    const fields = results.map((result, i) => ({
      name: `Hand ${i + 1}`, inline: true,
      value: `${formatHand(result.cards)} (${result.value})\n${outcomeLabel(result)}`,
    }));
    fields.push({ name: 'Dealer', value: `${formatHand(game.dealerHand)} (${dealerValue})` });
    embed = {
      title: '🃏 Blackjack Split Results', fields, color,
      description: `**Net ${net >= 0 ? '+' : ''}${store.formatNumber(net)}**\n${balance}`,
    };
  } else {
    let title = doubled ? CONFIG.games.blackjack.labels.resultDoubled : CONFIG.games.blackjack.labels.resultBase;
    if (natural && !dealerNatural) title = 'Blackjack!';
    const label = dealerNatural ? 'Dealer blackjack • ' : '';
    embed = buildResultEmbed({
      title, playerCards: game.playerHand, pv: results[0].value, dealerCards: game.dealerHand, dv: dealerValue,
      outcome: label + outcomeLabel(results[0]), color, details: [{ name: '\u200b', value: balance }],
    });
  }
  return { content: '', embeds: [embed], components: [] };
}

function showHand(uid, game) {
  // A control identifies one decision only, even after a hit on the same hand.
  game.id = randomUUID();
  persistBlackjackSessions();
  if (game.hands) {
    const current = game.hands[game.activeHand];
    const canDouble = current.cards.length === 2 && store.getBalance(uid) >= current.bet;
    return {
      embeds: [renderSplitStatus(game)],
      components: [bjButtons(uid, game.id, canDouble, false, game.activeHand)],
    };
  }
  const first = game.initialAction && game.playerHand.length === 2 && store.getBalance(uid) >= game.bet;
  return {
    embeds: [buildHandEmbed('Blackjack', game.playerHand, `${formatCard(game.dealerHand[0])} + ?`, game.bet)],
    components: [bjButtons(uid, game.id, first, first && canSplit(game.playerHand))],
  };
}

async function handleCommand(interaction) {
  const uid = interaction.user.id;
  if (activeGames.has(uid) || activeSplitGames.has(uid)) {
    return interaction.reply({ content: 'Finish your current blackjack hand first.', ephemeral: true });
  }
  const balance = store.getBalance(uid);
  const bet = store.parseAmount(interaction.options.getString('amount'), balance);
  // A split and two doubles can win four times the original stake in profit.
  if (!bet || !Number.isSafeInteger(balance + 4 * bet)) {
    return interaction.reply({ content: CONFIG.commands.invalidAmountText, ephemeral: true });
  }
  const deck = createDeck(CONFIG.games.blackjack.decks);
  const game = {
    bet, deck, playerHand: [deck.pop(), deck.pop()], dealerHand: [deck.pop(), deck.pop()],
    initialAction: true, createdAt: Date.now(),
  };
  const message = store.transaction(() => {
    store.setBalance(uid, balance - bet);
    // Check both hands before offering a double or split.
    if (getHandValue(game.playerHand) === 21 || getHandValue(game.dealerHand) === 21) return finish(uid, game);
    activeGames.set(uid, game);
    return showHand(uid, game);
  });
  return interaction.reply(message);
}

function playSplit(uid, game, hand, action) {
  if (action === 'double') {
    store.setBalance(uid, store.getBalance(uid) - hand.bet);
    hand.bet *= 2;
  }
  if (action !== 'stand') hand.cards.push(game.deck.pop());
  const value = getHandValue(hand.cards);
  hand.done = action !== 'hit' || value >= 21;
  game.activeHand = game.hands.findIndex(h => !h.done);
  return game.activeHand < 0 ? finish(uid, game) : showHand(uid, game);
}

function playStandard(uid, game, action) {
  if (action === 'stand') return finish(uid, game);
  if (action === 'split') {
    const splitAces = game.playerHand[0].value === 'A';
    const split = {
      betPerHand: game.bet, createdAt: game.createdAt, dealerHand: game.dealerHand,
      deck: game.deck, activeHand: 0,
      hands: game.playerHand.map(card => ({
        cards: [card, game.deck.pop()], bet: game.bet, done: splitAces,
      })),
    };
    store.setBalance(uid, store.getBalance(uid) - game.bet);
    activeGames.delete(uid);
    if (splitAces) return finish(uid, split);
    activeSplitGames.set(uid, split);
    return showHand(uid, split);
  }
  if (action === 'double') {
    store.setBalance(uid, store.getBalance(uid) - game.bet);
    game.bet *= 2;
  }
  game.initialAction = false;
  game.playerHand.push(game.deck.pop());
  if (action === 'double' || getHandValue(game.playerHand) >= 21) return finish(uid, game, action === 'double');
  return showHand(uid, game);
}

async function handleButton(interaction, parts) {
  const uid = interaction.user.id;
  const split = parts[0] === 'bjsplit';
  const [action, owner, token] = parts.slice(split ? 2 : 1);
  const game = (split ? activeSplitGames : activeGames).get(uid);
  const reject = content => interaction.reply({ content, ephemeral: true });
  if (owner !== uid) return reject('Not your game!');
  if (!game || game.id !== token) return reject('This hand has changed or expired.');
  const hand = split ? game.hands[Number(parts[1])] : null;
  if (split && (!hand || hand.done || game.activeHand !== Number(parts[1]))) return reject('That hand is no longer active.');
  if (!['hit', 'stand', 'double', 'split'].includes(action)) return reject('Unknown action.');
  if (action === 'split' && (split || !canSplit(game.playerHand))) return reject('Cannot split this hand.');
  if (action === 'double' || action === 'split') {
    const first = split ? hand.cards.length === 2 : game.initialAction && game.playerHand.length === 2;
    if (!first) return reject('Only available on the first two cards.');
    if (store.getBalance(uid) < (split ? hand.bet : game.bet)) return reject('Not enough coins to match the stake.');
  }
  const result = store.transaction(() => split
    ? playSplit(uid, game, hand, action)
    : playStandard(uid, game, action));
  return interaction.update(result);
}

function expireSessions(ttlMs) {
  const now = Date.now();
  let expired = 0;
  for (const sessions of [activeGames, activeSplitGames]) {
    for (const [uid, game] of sessions) {
      if (now - (game.createdAt || 0) < ttlMs) continue;
      store.transaction(() => settle(uid, game));
      expired++;
    }
  }
  return expired;
}

module.exports = { handleCommand, handleButton, activeGames, activeSplitGames, expireSessions };
