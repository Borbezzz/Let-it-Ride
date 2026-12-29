const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { CONFIG } = require('../config');
const store = require('../data/store');

const activeDuels = new Map();

store.registerSessionMaps('session:duel', { activeDuels });

function persistDuelSessions() {
  store.setRuntimeState('session:duel', { activeDuels: Object.fromEntries(activeDuels) });
}

function restoreDuelSessions() {
  const state = store.getRuntimeState('session:duel', null);
  if (state && state.activeDuels) {
    for (const [k, v] of Object.entries(state.activeDuels)) {
      if (!v || !Number.isSafeInteger(v.bet) || v.bet <= 0) continue;
      const [legacyChallenger, legacyOpponent] = k.split('_');
      if (!v.challengerId && legacyChallenger && legacyOpponent) {
        v.challengerId = legacyChallenger;
        v.opponentId = legacyOpponent;
      }
      if (v.challengerId && v.opponentId) activeDuels.set(k, v);
    }
  } else {
    // One-time migration for funded duels saved in the older combined key.
    const oldState = store.getRuntimeState('session:simple', null);
    if (oldState && oldState.activeDuels) {
      for (const [k, v] of Object.entries(oldState.activeDuels)) {
        if (!v || !Number.isSafeInteger(v.bet) || v.bet <= 0) continue;
        const [challengerId, opponentId] = k.split('_');
        if (challengerId && opponentId) activeDuels.set(k, { ...v, challengerId, opponentId });
      }
    }
  }
  // Keep funded legacy pending challenges addressable by their old button IDs.
  if (activeDuels.size) persistDuelSessions();
}

restoreDuelSessions();

async function handleDuel(interaction) {
  const userId = interaction.user.id, username = interaction.user.username;
  const opp = interaction.options.getUser('opponent');
  const rawAmount = interaction.options.getString('amount');
  const balance = store.getBalance(userId);

  if (balance <= 0) {
    return interaction.reply({ embeds: [{ color: 0xed4245, description: `Not enough coins. You only have **${store.formatNumber(balance)}**` }] });
  }

  const bet = store.parseAmount(rawAmount, balance);
  if (!bet || bet <= 0) {
    return interaction.reply({ embeds: [{ color: 0xed4245, description: CONFIG.commands.invalidAmountText }] });
  }

  if (opp.id === userId) return interaction.reply({ embeds: [{ color: 0xed4245, description: "Can't duel yourself." }] });
  if (opp.bot) return interaction.reply({ embeds: [{ color: 0xed4245, description: "Can't duel a bot." }] });
  if (!Number.isSafeInteger(balance + bet)) return interaction.reply({ content: CONFIG.commands.invalidAmountText, ephemeral: true });
  if ([...activeDuels.values()].some(d => d.challengerId === userId && d.opponentId === opp.id)) {
    return interaction.reply({ content: 'You already have a pending duel with this player.', ephemeral: true });
  }

  const challengeId = randomUUID();
  store.transaction(() => {
    store.setBalance(userId, balance - bet);
    activeDuels.set(challengeId, {
      challengerId: userId, opponentId: opp.id,
      bet, challengerName: username, opponentName: opp.username,
      createdAt: Date.now(),
    });
    persistDuelSessions();
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`duel_accept_${challengeId}`).setLabel('Accept').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`duel_decline_${challengeId}`).setLabel('Decline').setStyle(ButtonStyle.Danger),
  );
  return interaction.reply({
    embeds: [{
      color: 0x5865f2,
      title: '⚔️ Duel Challenge',
      description: `**${username}** challenges **${opp.username}** for **${store.formatNumber(bet)}**!\n${opp}, accept?`,
    }],
    components: [row],
  });
}

async function handleDuelButton(interaction, parts) {
  const action = parts[1], dk = parts.slice(2).join('_'), duel = activeDuels.get(dk);
  if (!duel) return interaction.reply({ content: 'Session expired.', ephemeral: true });
  if (interaction.user.id !== duel.opponentId) return interaction.reply({ content: 'Not your duel!', ephemeral: true });

  if (action === 'decline') {
    store.transaction(() => {
      activeDuels.delete(dk);
      store.setBalance(duel.challengerId, store.getBalance(duel.challengerId) + duel.bet);
      persistDuelSessions();
    });
    return interaction.update({
      embeds: [{ color: 0xed4245, title: '⚔️ Duel Declined', description: `**${duel.opponentName}** declined the challenge.` }],
      components: [],
    });
  }

  if (action === 'accept') {
    const cid = duel.challengerId, oid = duel.opponentId;
    const oppBal = store.getBalance(oid);
    if (!Number.isSafeInteger(oppBal + duel.bet) || !Number.isSafeInteger(store.getBalance(cid) + 2 * duel.bet)) {
      return interaction.reply({ content: 'This pot exceeds the wallet limit. Decline to return the stake.', ephemeral: true });
    }
    if (oppBal < duel.bet) {
      store.transaction(() => {
        activeDuels.delete(dk);
        store.setBalance(cid, store.getBalance(cid) + duel.bet);
        persistDuelSessions();
      });
      return interaction.update({
        embeds: [{ color: 0xed4245, description: "Opponent can't afford the duel!" }],
        components: [],
      });
    }

    const winChance = CONFIG.games.duel.winChance * store.getWinChanceModifier(cid, Date.now(), 'duel');
    const challengerItems = store.getItemEffects(cid), opponentItems = store.getItemEffects(oid);
    const challengerPower = Math.max(0, winChance + (challengerItems.duelWinBoost || 0));
    const opponentPower = Math.max(0, CONFIG.games.duel.winChance * store.getWinChanceModifier(oid, Date.now(), 'duel') + (opponentItems.duelWinBoost || 0));
    const totalPower = challengerPower + opponentPower;
    const challengerProbability = totalPower > 0 ? challengerPower / totalPower : 0.5;
    const w = Math.random() < challengerProbability ? cid : oid;
    const wn = w === cid ? duel.challengerName : duel.opponentName;
    const ln = w === cid ? duel.opponentName : duel.challengerName;
    store.transaction(() => {
      activeDuels.delete(dk);
      store.setBalance(oid, store.getBalance(oid) - duel.bet);
      store.setBalance(w, store.getBalance(w) + duel.bet * 2);
      store.recordWin(w, 'duel', duel.bet, duel.bet);
      store.recordLoss(w === cid ? oid : cid, 'duel', duel.bet, duel.bet);
      persistDuelSessions();
    });

    return interaction.update({
      embeds: [{
        color: 0x57f287,
        title: '⚔️ Duel Result',
        description: `**${wn}** beats **${ln}** and wins **${store.formatNumber(duel.bet)}**!`,
      }],
      components: [],
    });
  }
}

function expireSessions(ttlMs) {
  const now = Date.now();
  let expired = 0;
  for (const [dk, duel] of activeDuels) {
    if (duel.createdAt && now - duel.createdAt > ttlMs) {
      store.transaction(() => {
        store.setBalance(duel.challengerId, store.getBalance(duel.challengerId) + duel.bet);
        activeDuels.delete(dk);
        persistDuelSessions();
      });
      expired++;
    }
  }
  return expired;
}

module.exports = {
  activeDuels,
  handleDuel, handleDuelButton,
  expireSessions,
};
