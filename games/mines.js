const { randomUUID } = require('node:crypto');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { CONFIG } = require('../config');
const store = require('../data/store');

const MINES_ROWS = CONFIG.games.mines.rows;
const MINES_COLS = CONFIG.games.mines.cols;
const MINES_TOTAL = CONFIG.games.mines.total || MINES_ROWS * MINES_COLS;
const activeMines = new Map();
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

function safePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

store.registerSessionMaps('session:mines', { activeMines });

function persistMinesSessions() {
  store.setRuntimeState('session:mines', { activeMines: Object.fromEntries(activeMines) });
}

function restoreMinesSessions() {
  const state = store.getRuntimeState('session:mines', null);
  if (!state || typeof state !== 'object' || !state.activeMines || typeof state.activeMines !== 'object') return;
  const restored = {};
  let migrated = false;
  store.transaction(() => {
    for (const [uid, game] of Object.entries(state.activeMines)) {
      if (!game || !Number.isSafeInteger(game.bet) || game.bet <= 0) continue;
      if (game.version === 2 && typeof game.sessionId === 'string' && Array.isArray(game.grid)) {
        restored[uid] = game;
        continue;
      }
      // Old mine buttons do not carry a session identity. Refund their escrowed
      // stake once, then replace the saved session record in the same DB tx.
      const balance = store.getBalance(uid);
      if (!Number.isSafeInteger(balance + game.bet)) continue;
      store.setBalance(uid, balance + game.bet);
      migrated = true;
    }
    for (const [uid, game] of Object.entries(restored)) activeMines.set(uid, game);
    if (migrated) store.setRuntimeState('session:mines', { activeMines: restored });
  });
}

restoreMinesSessions();

function createMinesGrid(mineCount) {
  const grid = Array(MINES_TOTAL).fill(false);
  // Partial Fisher–Yates samples unique tiles in a bounded number of draws.
  const positions = grid.map((_, i) => i);
  for (let i = 0; i < mineCount; i++) {
    const j = i + Math.floor(Math.random() * (MINES_TOTAL - i));
    [positions[i], positions[j]] = [positions[j], positions[i]];
    grid[positions[i]] = true;
  }
  return grid;
}

function getMinesMultiplier(revealed, mineCount) {
  if (revealed <= 0) return 1;
  const safeTiles = MINES_TOTAL - mineCount;
  if (!Number.isInteger(revealed) || revealed > safeTiles) return 0;
  let survivalProbability = 1;
  for (let i = 0; i < revealed; i++) survivalProbability *= (safeTiles - i) / (MINES_TOTAL - i);
  const returnRate = CONFIG.games.mines.returnRate;
  return Number.isFinite(returnRate) && returnRate >= 0 ? returnRate / survivalProbability : 0;
}

function grossPayout(game) {
  const raw = game.bet * game.multiplier;
  if (!Number.isFinite(raw) || raw < 0 || raw > MAX_SAFE) return null;
  return Math.floor(raw);
}

function renderMinesGrid(game) {
  const rows = [];
  for (let r = 0; r < MINES_ROWS; r++) {
    const row = new ActionRowBuilder();
    for (let c = 0; c < MINES_COLS; c++) {
      const idx = r * MINES_COLS + c;
      const button = new ButtonBuilder()
        .setCustomId(`mines_${idx}_${game.sessionId}_${game.revision}_${game.oddsUserId}`)
        .setStyle(game.revealed[idx] ? ButtonStyle.Success : ButtonStyle.Secondary);
      if (game.revealed[idx]) button.setLabel(CONFIG.games.mines.symbols.revealedSafe).setDisabled(true);
      else button.setLabel(CONFIG.games.mines.symbols.hidden);
      row.addComponents(button);
    }
    rows.push(row);
  }
  const payout = grossPayout(game);
  rows.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mines_cashout_${game.sessionId}_${game.revision}_${game.oddsUserId}`)
      .setLabel(`Cash Out (+${store.formatNumber((payout ?? game.bet) - game.bet)})`)
      .setStyle(ButtonStyle.Primary)
      .setDisabled(game.revealedCount === 0)
  ));
  return rows;
}

function gridToString(game, hitIdx) {
  let output = '';
  for (let r = 0; r < MINES_ROWS; r++) {
    for (let c = 0; c < MINES_COLS; c++) {
      const i = r * MINES_COLS + c;
      if (hitIdx !== undefined && i === hitIdx) output += `${CONFIG.games.mines.symbols.explodedMine} `;
      else if (game.grid[i]) output += `${CONFIG.games.mines.symbols.mine} `;
      else if (game.revealed[i]) output += `${CONFIG.games.mines.symbols.revealedSafe} `;
      else output += `${CONFIG.games.mines.symbols.hidden} `;
    }
    output += '\n';
  }
  return output;
}

function buildFullGrid(game) {
  let output = '';
  for (let r = 0; r < MINES_ROWS; r++) {
    for (let c = 0; c < MINES_COLS; c++) {
      const i = r * MINES_COLS + c;
      output += game.grid[i] ? `${CONFIG.games.mines.symbols.mine} ` : `${CONFIG.games.mines.symbols.revealedSafe} `;
    }
    output += '\n';
  }
  return output;
}

function buildMinesEmbed({ title, grid, color, description, fields = [] }) {
  return { title: `💣 ${title}`, description: grid ? `\`\`\`\n${grid}\`\`\`\n${description || ''}` : (description || ''), color, fields };
}

function error(text) {
  return { embeds: [{ description: text, color: 0xed4245 }], ephemeral: true };
}

function settleGame(uid, game, amount, recordWin = false) {
  const balance = store.getBalance(uid);
  if (!Number.isSafeInteger(balance + amount)) return false;
  if (recordWin && amount > game.bet) store.recordWin(uid, 'mines', amount - game.bet, game.bet);
  store.setBalance(uid, balance + amount);
  activeMines.delete(uid);
  persistMinesSessions();
  return store.getBalance(uid);
}

async function handleCommand(interaction) {
  const uid = interaction.user.id;
  if (activeMines.has(uid)) return interaction.reply(error('Finish or let your current Mines game expire first.'));
  const balance = store.getBalance(uid);
  if (!safePositiveInteger(balance)) return interaction.reply(error(`You don't have enough coins. Balance: **${store.formatNumber(balance)}**`));
  const bet = store.parseAmount(interaction.options.getString('amount'), balance);
  if (!safePositiveInteger(bet)) return interaction.reply({ content: CONFIG.commands.invalidAmountText, ephemeral: true });
  const mineCount = interaction.options.getInteger('mines');
  const safeCount = MINES_TOTAL - mineCount;
  const mineLimits = CONFIG.commands.limits.minesCount;
  if (!Number.isInteger(mineCount) || mineCount < mineLimits.min || mineCount > mineLimits.max || safeCount < 1) {
    return interaction.reply({ content: `Choose between ${mineLimits.min} and ${mineLimits.max} mines.`, ephemeral: true });
  }
  const maxMultiplier = getMinesMultiplier(safeCount, mineCount);
  const maxPayout = Math.floor(bet * maxMultiplier);
  if (!Number.isSafeInteger(maxPayout) || !Number.isSafeInteger(balance - bet + maxPayout)) {
    return interaction.reply({ content: CONFIG.commands.invalidAmountText, ephemeral: true });
  }

  const game = store.transaction(() => {
    const currentBalance = store.getBalance(uid);
    if (activeMines.has(uid) || !safePositiveInteger(currentBalance) || bet > currentBalance || !Number.isSafeInteger(currentBalance - bet + maxPayout)) return null;
    store.setBalance(uid, currentBalance - bet);
    const created = {
      version: 2,
      sessionId: randomUUID().replaceAll('-', ''),
      revision: 0,
      bet,
      mineCount,
      grid: createMinesGrid(mineCount),
      revealed: Array(MINES_TOTAL).fill(false),
      revealedCount: 0,
      multiplier: 1,
      oddsUserId: uid,
      createdAt: Date.now(),
    };
    activeMines.set(uid, created);
    persistMinesSessions();
    return created;
  });
  if (!game) return interaction.reply(error(`Not enough coins. You only have **${store.formatNumber(store.getBalance(uid))}**`));
  return interaction.reply({
    embeds: [{ title: '💣 Mines', description: `${mineCount} mines, ${safeCount} safe tiles\nRevealed: **0** | **1.00x**`, color: 0x5865f2, footer: { text: `Bet: ${store.formatNumber(bet)}` } }],
    components: renderMinesGrid(game),
  });
}

async function handleButton(interaction, parts) {
  const uid = parts[parts.length - 1];
  const revision = Number(parts[parts.length - 2]);
  const sessionId = parts[parts.length - 3];
  if (interaction.user.id !== uid) return interaction.reply({ content: 'Not your game!', ephemeral: true });
  const game = activeMines.get(uid);
  if (!game || game.sessionId !== sessionId || game.revision !== revision || game.version !== 2) return interaction.reply({ content: 'Expired!', ephemeral: true });

  if (parts[1] === 'cashout') {
    if (game.revealedCount === 0) return interaction.reply({ content: 'Reveal at least one safe tile before cashing out.', ephemeral: true });
    const result = store.transaction(() => {
      if (activeMines.get(uid) !== game || game.sessionId !== sessionId || game.revision !== revision) return null;
      const payout = grossPayout(game);
      if (payout === null) return null;
      const balance = settleGame(uid, game, payout, true);
      if (balance === false) return false;
      return { payout, balance };
    });
    if (result === null || result === false) return interaction.reply({ content: 'This game could not be settled safely.', ephemeral: true });
    return interaction.update({ content: '', embeds: [buildMinesEmbed({
      title: 'Mines - Cashed Out', grid: gridToString(game), color: 0x57f287,
      description: `${game.revealedCount} tiles at **${game.multiplier.toFixed(2)}x**\nWon **+${store.formatNumber(result.payout - game.bet)}**\nBalance: **${store.formatNumber(result.balance)}**`,
    })], components: [] });
  }

  const tileIndex = Number(parts[1]);
  if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex >= MINES_TOTAL) return interaction.reply({ content: 'Invalid tile.', ephemeral: true });
  if (game.revealed[tileIndex]) return interaction.reply({ content: 'Already revealed!', ephemeral: true });

  const outcome = store.transaction(() => {
    if (activeMines.get(uid) !== game || game.sessionId !== sessionId || game.revision !== revision) return { error: 'expired' };
    if (game.grid[tileIndex]) {
      if (store.tryTriggerMinesReveal(uid)) {
        const balance = store.getBalance(uid);
        if (!Number.isSafeInteger(balance + game.bet)) return { error: 'limit' };
        store.setBalance(uid, balance + game.bet);
        activeMines.delete(uid);
        persistMinesSessions();
        return { charm: true, balance: store.getBalance(uid) };
      }
      store.recordLoss(uid, 'mines', game.bet);
      const cashback = store.applyCashback(uid, game.bet);
      const balance = store.getBalance(uid);
      activeMines.delete(uid);
      persistMinesSessions();
      return { busted: true, cashback, balance };
    }

    game.revealed[tileIndex] = true;
    game.revealedCount++;
    game.multiplier = getMinesMultiplier(game.revealedCount, game.mineCount);
    if (game.revealedCount >= MINES_TOTAL - game.mineCount) {
      const payout = grossPayout(game);
      if (payout === null) return { error: 'limit' };
      const balance = settleGame(uid, game, payout, true);
      if (balance === false) return { error: 'limit' };
      return { cleared: true, payout, balance };
    }
    game.revision++;
    game.sessionId = randomUUID().replaceAll('-', '');
    persistMinesSessions();
    return { safe: true };
  });

  if (outcome.error === 'expired') return interaction.reply({ content: 'Expired!', ephemeral: true });
  if (outcome.error === 'limit') return interaction.reply({ content: 'This payout exceeds the safe coin limit. The game is still active.', ephemeral: true });
  if (outcome.charm) return interaction.update({ content: '', embeds: [buildMinesEmbed({
    title: 'Mines - Charm Save', grid: gridToString(game, tileIndex), color: 0x57f287,
    description: `✨ Mines Charm ended the round and returned your original stake of **${store.formatNumber(game.bet)}**.\nBalance: **${store.formatNumber(outcome.balance)}**`,
  })], components: [] });
  if (outcome.busted) {
    const cashback = outcome.cashback > 0 ? `\n+${store.formatNumber(outcome.cashback)} cashback` : '';
    return interaction.update({ content: '', embeds: [buildMinesEmbed({
      title: 'Mines - BOOM', grid: gridToString(game, tileIndex), color: 0xed4245,
      description: `Lost **${store.formatNumber(game.bet)}**${cashback}\nBalance: **${store.formatNumber(outcome.balance)}**`,
    })], components: [] });
  }
  if (outcome.cleared) return interaction.update({ content: '', embeds: [buildMinesEmbed({
    title: 'Mines - PERFECT CLEAR', grid: buildFullGrid(game), color: 0x57f287,
    description: `Won **+${store.formatNumber(outcome.payout - game.bet)}**\nBalance: **${store.formatNumber(outcome.balance)}**`,
  })], components: [] });
  return interaction.update({ embeds: [{
    title: '💣 Mines',
    description: `${game.mineCount} mines\nRevealed: **${game.revealedCount}** | **${game.multiplier.toFixed(2)}x**\nPotential payout: **${store.formatNumber(grossPayout(game))}**`,
    color: 0x5865f2, footer: { text: `Bet: ${store.formatNumber(game.bet)}` },
  }], components: renderMinesGrid(game) });
}

function expireSessions(ttlMs) {
  const now = Date.now();
  let expired = 0;
  store.transaction(() => {
    for (const [uid, game] of activeMines) {
      if (game.createdAt && now - game.createdAt > ttlMs) {
        const balance = store.getBalance(uid);
        if (!Number.isSafeInteger(balance + game.bet)) continue;
        store.setBalance(uid, balance + game.bet);
        activeMines.delete(uid);
        expired++;
      }
    }
    if (expired > 0) persistMinesSessions();
  });
  return expired;
}

module.exports = { handleCommand, handleButton, activeMines, expireSessions, createMinesGrid, getMinesMultiplier };
