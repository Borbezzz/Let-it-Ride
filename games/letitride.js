const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { CONFIG } = require('../config');
const store = require('../data/store');

const activeRides = new Map();
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

function safePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

store.registerSessionMaps('session:letitride', { activeRides });

function persistLetItRideSessions() {
  store.setRuntimeState('session:letitride', { activeRides: Object.fromEntries(activeRides) });
}

function restoreLetItRideSessions() {
  const state = store.getRuntimeState('session:letitride', null);
  const hasModernState = state && typeof state === 'object';
  const source = hasModernState ? state : store.getRuntimeState('session:simple', null);
  if (!source || typeof source !== 'object' || !source.activeRides || typeof source.activeRides !== 'object') return;
  const restored = {};
  let migrated = false;
  store.transaction(() => {
    for (const [uid, ride] of Object.entries(source.activeRides)) {
      const stake = ride?.bet ?? ride?.original;
      if (!Number.isSafeInteger(stake) || stake <= 0) continue;
      if (ride.version === 2 && Number.isSafeInteger(ride.current) && typeof ride.sessionId === 'string') {
        restored[uid] = ride;
        continue;
      }
      // Old ride buttons lack session IDs. Return their exact held pot once and
      // atomically replace the saved state so a restart cannot pay it twice.
      const heldValue = Number.isSafeInteger(ride.current) && ride.current >= stake ? ride.current : stake;
      const balance = store.getBalance(uid);
      if (!Number.isSafeInteger(balance + heldValue)) continue;
      store.setBalance(uid, balance + heldValue);
      migrated = true;
    }
    for (const [uid, ride] of Object.entries(restored)) activeRides.set(uid, ride);
    if (migrated || hasModernState) {
      store.setRuntimeState('session:letitride', { activeRides: restored });
    }
  });
}

restoreLetItRideSessions();

function buildRideRow(uid, ride) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ride_ride_${ride.sessionId}_${ride.revision}_${uid}`).setLabel(`Ride (${store.formatNumberShort(ride.current * 2)})`).setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`ride_cashout_${ride.sessionId}_${ride.revision}_${uid}`).setLabel(`Cash Out (${store.formatNumberShort(ride.current)})`).setStyle(ButtonStyle.Primary),
  );
}

function getError(text) {
  return { embeds: [{ color: 0xed4245, description: text }] };
}

async function handleLetItRide(interaction) {
  const userId = interaction.user.id;
  if (activeRides.has(userId)) return interaction.reply(getError('Finish or let your current Let It Ride game expire first.'));

  const balance = store.getBalance(userId);
  if (!safePositiveInteger(balance)) return interaction.reply(getError(`Not enough coins. You only have **${store.formatNumber(balance)}**`));
  const bet = store.parseAmount(interaction.options.getString('amount'), balance);
  if (!safePositiveInteger(bet)) return interaction.reply(getError(CONFIG.commands.invalidAmountText));
  if (bet > Math.floor(MAX_SAFE / 2)) return interaction.reply(getError(CONFIG.commands.invalidAmountText));
  if (!Number.isSafeInteger(balance + bet)) return interaction.reply(getError(CONFIG.commands.invalidAmountText));

  const outcome = store.transaction(() => {
    const currentBalance = store.getBalance(userId);
    if (!safePositiveInteger(currentBalance) || bet > currentBalance || activeRides.has(userId)) return { error: true };
    store.setBalance(userId, currentBalance - bet);
    if (Math.random() >= CONFIG.games.letItRide.winChancePerRide * store.getWinChanceModifier(userId, Date.now(), 'letitride')) {
      store.recordLoss(userId, 'letitride', bet);
      const cashback = store.applyCashback(userId, bet);
      return { busted: true, cashback, balance: store.getBalance(userId) };
    }
    const ride = { version: 2, sessionId: randomUUID().replaceAll('-', ''), revision: 0, bet, current: bet * 2, wins: 1, createdAt: Date.now() };
    activeRides.set(userId, ride);
    persistLetItRideSessions();
    return { ride };
  });
  if (outcome.error) return interaction.reply(getError(`Not enough coins. You only have **${store.formatNumber(store.getBalance(userId))}**`));
  if (outcome.busted) {
    const cashback = outcome.cashback > 0 ? `\n+${store.formatNumber(outcome.cashback)} cashback` : '';
    return interaction.reply({ embeds: [{ color: 0xed4245, title: '🏇 Let It Ride', description: `Bust on first flip! -**${store.formatNumber(bet)}**${cashback}\nBalance: **${store.formatNumber(outcome.balance)}**` }] });
  }
  return interaction.reply({
    embeds: [{ color: 0x57f287, title: '🏇 Let It Ride', description: `**WIN!** Pot: **${store.formatNumber(outcome.ride.current)}**\n🔥 1 win` }],
    components: [buildRideRow(userId, outcome.ride)],
  });
}

async function handleRideButton(interaction, parts) {
  const action = parts[1];
  const sessionId = parts[2];
  const revision = Number(parts[3]);
  const uid = parts[4];
  if (interaction.user.id !== uid) return interaction.reply({ content: 'Not your game!', ephemeral: true });
  const ride = activeRides.get(uid);
  if (!ride || ride.sessionId !== sessionId || ride.version !== 2 || ride.revision !== revision) return interaction.reply({ content: 'Session expired. Start a new game.', ephemeral: true });
  if (action !== 'ride' && action !== 'cashout') return interaction.reply({ content: 'Invalid action.', ephemeral: true });

  const result = store.transaction(() => {
    if (activeRides.get(uid) !== ride || ride.sessionId !== sessionId || ride.revision !== revision) return { error: 'expired' };
    const balance = store.getBalance(uid);
    if (!Number.isSafeInteger(balance) || balance < 0) return { error: 'balance' };

    const limitCashout = !Number.isSafeInteger(balance + ride.current * 2);
    if (action === 'cashout' || limitCashout) {
      const payout = ride.current;
      if (!Number.isSafeInteger(payout) || !Number.isSafeInteger(balance + payout)) return { error: 'limit' };
      store.setBalance(uid, balance + payout);
      if (payout > ride.bet) store.recordWin(uid, 'letitride', payout - ride.bet, ride.bet);
      activeRides.delete(uid);
      persistLetItRideSessions();
      return { cashedOut: true, payout, wins: ride.wins, balance: store.getBalance(uid), limitCashout };
    }

    if (Math.random() < CONFIG.games.letItRide.winChancePerRide * store.getWinChanceModifier(uid, Date.now(), 'letitride')) {
      ride.current *= 2;
      ride.wins++;
      ride.revision++;
      ride.sessionId = randomUUID().replaceAll('-', '');
      persistLetItRideSessions();
      return { continued: true, ride };
    }

    store.recordLoss(uid, 'letitride', ride.bet);
    const cashback = store.applyCashback(uid, ride.bet);
    activeRides.delete(uid);
    persistLetItRideSessions();
    return { busted: true, cashback, balance: store.getBalance(uid), wins: ride.wins };
  });

  if (result.error === 'expired') return interaction.reply({ content: 'Session expired. Start a new game.', ephemeral: true });
  if (result.error === 'balance') return interaction.reply({ content: 'Could not settle this game. Contact an administrator.', ephemeral: true });
  if (result.error === 'limit') return interaction.reply({ content: 'This payout exceeds the safe coin limit. The game is still active.', ephemeral: true });
  if (result.cashedOut) {
    const cap = result.limitCashout ? '\nCashed out at the maximum safe payout.' : '';
    return interaction.update({ embeds: [{ color: 0x57f287, title: '🏇 Let It Ride - Cashed Out', description: `**${store.formatNumber(result.payout)}** coins after ${result.wins} wins!${cap}\nBalance: **${store.formatNumber(result.balance)}**` }], components: [] });
  }
  if (result.busted) {
    const cashback = result.cashback > 0 ? `\n+${store.formatNumber(result.cashback)} cashback` : '';
    return interaction.update({ embeds: [{ color: 0xed4245, title: '🏇 Let It Ride - Bust', description: `Lost **${store.formatNumber(ride.bet)}** after ${result.wins} wins${cashback}\nBalance: **${store.formatNumber(result.balance)}**` }], components: [] });
  }
  return interaction.update({ embeds: [{ color: 0x57f287, title: '🏇 Let It Ride', description: `**WIN!** Pot: **${store.formatNumber(result.ride.current)}**\n🔥 ${result.ride.wins} wins` }], components: [buildRideRow(uid, result.ride)] });
}

function expireSessions(ttlMs) {
  const now = Date.now();
  let expired = 0;
  store.transaction(() => {
    for (const [uid, ride] of activeRides) {
      if (ride.createdAt && now - ride.createdAt > ttlMs) {
        const balance = store.getBalance(uid);
        if (!Number.isSafeInteger(balance + ride.current)) continue;
        store.setBalance(uid, balance + ride.current);
        store.recordWin(uid, 'letitride', ride.current - ride.bet, ride.bet);
        activeRides.delete(uid);
        expired++;
      }
    }
    if (expired > 0) persistLetItRideSessions();
  });
  return expired;
}

module.exports = { activeRides, handleLetItRide, handleRideButton, expireSessions };
