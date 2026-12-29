const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { CONFIG, MYSTERY_BOX_POOLS, RARITIES } = require('../config');
const store = require('../data/store');

const PAGE_TITLES = [
  'Economy Overview',
  'Games & Commands',
  'Effects & Modifiers',
  'Collectibles & Boxes',
  'XP, Ranks & Boosts',
  'Number Shorthands',
];

const TOTAL_PAGES = PAGE_TITLES.length;

function buildEconomyPage() {
  const { daily, bank, pools } = CONFIG.economy;
  const taxPct = (pools.netWorthTax.baseRate * 100).toFixed(4);
  return {
    title: PAGE_TITLES[0],
    color: 0x2b2d31,
    description: '> Here\'s how the economy works and the different ways you can earn coins.',
    fields: [
      {
        name: '💰 Your Money',
        value: '> Your **Purse** is spending money for bets, trades, and boxes. Your **Bank** earns interest over time. Move coins between them with `/deposit` and `/withdraw`.',
        inline: false,
      },
      {
        name: '📈 How to Earn',
        value: `> **/daily** pays ${daily.baseReward} coins plus ${daily.streakBonusPerDay} per extra day, up to ${daily.baseReward + daily.maxStreakBonus} coins. Claim every 24–48 hours to keep your streak.\n> Bank savings earn up to **${bank.maxDailyRate * 100}% per day** before contributions. Check **/bank** for your rate and tiers.`,
        inline: false,
      },
      {
        name: '🏦 How the pools work',
        value: `> Bank balances of ${store.formatNumber(pools.netWorthTax.minNetWorth)} or more contribute **${taxPct}% per hour** on the first tier. Contributions settle hourly and before spending savings.\n> Half funds hourly bank payouts. Each wallet has one share with a chance of two. Half funds the daily spin at 11:15 server time. Spin weight improves the chance to win the whole pool. See **/pool**.`,
        inline: false,
      },
      { name: '\u200b', value: '\u200b', inline: false },
      {
        name: '🛒 Shop - /shop',
        value: '> **/shop** has three sections:\n> \n> **Upgrades** - Permanently boost your passive stats:\n> ∑ Bank Interest, ↩ Cashback, ⟳× Spin Weight, ∀× Extra Share Chance\n> \n> **Potions** - Temporary effects lasting 30 min:\n> ☘⚱ Lucky Pot (100k) - boosts your win chance by +0.5% (1 at a time)\n> ✕⚱ Unlucky Pot (200k) - reduces another player\'s win chance by -25%\n> \n> **🎁 Mystery Boxes** - Buy boxes to get collectible items that passively boost your stats. Use **/shop** to buy, **/inventory** to view your collection.',
        inline: false,
      },
      {
        name: '📦 Collectibles',
        value: '> Collectibles from mystery boxes give **passive stat bonuses** automatically. Higher-rarity items give bigger bonuses. Completing a full rarity set gives an extra **set bonus** on top.\n> \n> Possible buffs: ∑ interest, ↩ cashback, ☘ luck, ⛁⌖ mines save, ⟳× spin weight, ∀× income chance\n> \n> Browse yours with **/inventory**, check the server with **/collection**, or swap with **/trade**.',
        inline: false,
      },
    ],
  };
}

function buildGamesCommandsPage() {
  return {
    title: PAGE_TITLES[1],
    color: 0x2b2d31,
    description: '> All the games available and what to expect from each one.',
    fields: [
      {
        name: '🎮 Games',
        value: `> **Flip** pays 2× at a base win chance of ${CONFIG.games.flip.winChance * 100}%.\n`
          + '> **Roulette** pays 2× on red or black and 36× on zero. All three return 36/37 of each bet on average before cashback.\n'
          + '> **All-In 17** bets your confirmed purse on a single number for a 36× payout.\n'
          + '> **Blackjack** uses six decks and pays 3:2 profit on a natural. Unfinished hands stand at timeout.\n'
          + `> **Mines** pays ${CONFIG.games.mines.returnRate * 100}% divided by the probability of reaching your safe tile count. Cash out after a safe pick.\n`
          + `> **Let It Ride** doubles the pot on each success with a base chance of ${CONFIG.games.letItRide.winChancePerRide * 100}% per step.\n`
          + '> **Duel** puts both stakes into a pot. The winner takes the entire pot.',
        inline: false,
      },
      { name: '\u200b', value: '\u200b', inline: false },
      {
        name: '💵 Money Commands',
        value: '> `/balance` `/daily` `/bank` `/pool`\n> `/deposit` `/invest` `/withdraw`\n> `/shop`',
        inline: true,
      },
      {
        name: '🎲 Game Commands',
        value: '> `/flip` `/roulette` `/allin17black`\n> `/blackjack` `/mines` `/letitride`\n> `/duel`',
        inline: true,
      },
      { name: '\u200b', value: '\u200b', inline: false },
      {
        name: '🤝 Social & Economy',
        value: '> `/give` `/trade` `/leaderboard`\n> `/stats` `/effects` `/giveaway`',
        inline: true,
      },
      {
        name: '📦 Collectibles',
        value: '> `/inventory` `/collection`',
        inline: true,
      },
    ],
    footer: { text: 'Amount formats: 100 \u2027 4.7k \u2027 1.2m \u2027 2b \u2027 all' },
  };
}

function buildModifiersPage() {
  return {
    title: PAGE_TITLES[2],
    color: 0x2b2d31,
    description: '> Effects layer on top of base game math. See your current values with **/effects**.',
    fields: [
      {
        name: 'All Effects',
        value: '> **Cashback** returns up to 1% on losses in Flip, Roulette, Let It Ride and Mines.\n> **Mines Save** ends the game and refunds the original stake on a mine hit, up to a 2% chance.\n> **Quantum Coin** gives a 1% chance of triple profit on a winning flip. Extra copies do not increase the odds.',
        inline: false,
      },
      { name: '\u200b', value: '\u200b', inline: false },
      {
        name: '☘ How Luck Works',
        value: `> Flip losses of at least **${CONFIG.xp.minimumStake} coins** build luck. Losses 3–7 add 0.1% each and 8–12 add 0.2% each. The bonus multiplies the base flip chance and clears after five minutes or the next flip win. At maximum luck with a Lucky Pot, the win chance is **${(CONFIG.games.flip.winChance * CONFIG.economy.limits.winChanceModifier * 100).toFixed(2)}%**.`,
        inline: false,
      },
      {
        name: '∑ Bank Interest Slabs',
        value: '> Full rate **r** on first 500K, then reduced:\n> 500K-2M: ×0.70 · 2M-10M: ×0.45 · 10M-50M: ×0.25\n> 50M-250M: ×0.12 · 250M-1B: ×0.05 · 1B+: ×0.02\n> Rate **r** starts at 0.25% per day. Upgrades, XP and items raise it up to 0.75%. Details in `/bank`.',
        inline: false,
      },
    ],
  };
}

function buildCollectiblesPage() {
  const rarityOrder = CONFIG.ui.rarityOrder;
  const poolEntries = rarityOrder
    .map((rarity) => [rarity, MYSTERY_BOX_POOLS[rarity]])
    .filter(([, pool]) => !!pool);
  const totalWeight = poolEntries.reduce((s, [, p]) => s + p.weight, 0);
  const compensationTable = store.getDuplicateCompensationTable();

  let dropText = '';
  for (const [rarity, pool] of poolEntries) {
    const rawPct = (pool.weight / totalWeight) * 100;
    const dec = rawPct >= 1 ? 1 : rawPct >= 0.1 ? 2 : rawPct >= 0.01 ? 3 : 4;
    const pct = rawPct.toFixed(dec);
    const icon = RARITIES[rarity]?.emoji || '>';
    const label = rarity.charAt(0).toUpperCase() + rarity.slice(1);
    dropText += `> ${icon} ${label}: **${pct}%** (${pool.items.length} items)\n`;
  }

  let compText = '';
  for (const rarity of rarityOrder) {
    const amount = compensationTable[rarity];
    if (!amount) continue;
    const icon = RARITIES[rarity]?.emoji || '>';
    const label = rarity.charAt(0).toUpperCase() + rarity.slice(1);
    compText += `> ${icon} ${label}: **${store.formatNumber(amount)}**\n`;
  }
  if (!compText) compText = '> None configured';

  return {
    title: PAGE_TITLES[3],
    color: 0x2b2d31,
    description: '> Everything about mystery boxes, collectibles, drop rates, and how they boost your stats.',
    fields: [
      {
        name: '🎁 Mystery Boxes',
        value: `> Buy mystery boxes through **/shop** (Mystery Boxes section). Each box costs **${store.formatNumber(CONFIG.collectibles.mysteryBox.cost)}** coins. There are ${CONFIG.collectibles.totalPlaceholders} collectibles split across ${CONFIG.ui.rarityOrder.length} rarity tiers (see rarity breakdown below).`,
        inline: false,
      },
      {
        name: 'Base Drop Weights',
        value: dropText,
        inline: true,
      },
      {
        name: 'Dupe Compensation',
        value: compText,
        inline: true,
      },
      { name: '\u200b', value: '\u200b', inline: false },
      {
        name: '📦 Collectible Buffs',
        value: '> Each distinct common, uncommon and rare item boosts passive stats. Higher tiers unlock set bonuses and some have unique effects.\n> \n> ∑ **Bank Interest**, ↩ **Cashback**, ☘ **Luck**, ⟳× **Spin Weight**, ∀× **Universal Income Chance**, ⛁⌖ **Mines Save**\n> \n> Collecting **every item of a rarity tier** awards a **set completion bonus** on top. Sell duplicates in /shop or /inventory. Each miss below Epic adds 2% box luck, up to 30%. Epic or higher resets it immediately.\n> \n> Browse with **/inventory**, check the server with **/collection**, swap with **/trade**.',
        inline: false,
      },
    ],
  };
}

function buildXpRanksPage() {
  const xpCfg = CONFIG.xp;
  const titles = xpCfg.titles;
  const bonusPer10 = xpCfg.bonusPerTenLevels;

  let ranksText = '';
  for (const entry of titles) {
    ranksText += `> **Lv ${entry.minLevel}** — ${entry.title}\n`;
  }

  return {
    title: PAGE_TITLES[4],
    color: 0x2b2d31,
    description: '> Level up by playing games. Higher levels unlock titles and permanent stat boosts.',
    fields: [
      {
        name: '⭐ How XP Works',
        value: `> You earn **${xpCfg.perGame} XP** for a win or loss on a stake of at least **${xpCfg.minimumStake} coins**. Duels and ties give no XP.\n> XP requirements grow exponentially — early levels are fast, later levels take more games.\n> Max level: **${xpCfg.maxLevel}**. Use **/stats** → XP tab to see your progress and chart.`,
        inline: false,
      },
      {
        name: '🏅 Ranks & Titles',
        value: ranksText,
        inline: true,
      },
      {
        name: '📈 Level Bonuses',
        value: `> Every **10 levels**, you earn permanent stat boosts:\n> \n> ∑ **Bank Interest**: **+${(bonusPer10.interestRate * 100).toFixed(4)}%** per 10 levels\n> ↩ **Loss Cashback**: **+${(bonusPer10.cashbackRate * 100).toFixed(3)}%** per 10 levels\n> ∀× **Income Double Chance**: **+${(bonusPer10.universalDoubleChance * 100).toFixed(1)}%** per 10 levels\n> \n> These bonuses stack with upgrades and collectible bonuses.`,
        inline: true,
      },
      { name: '\u200b', value: '\u200b', inline: false },
      {
        name: '🔄 How Stats & Boosts Stack',
        value: '> Your base rate, upgrade levels, XP and unique collectible bonuses add up to the cap for each effect. Check **/effects** for your current rates, **/bank** for the tiers and **/stats** for XP.',
        inline: false,
      },
    ],
  };
}

function buildNumberShorthandsPage() {
  return {
    title: PAGE_TITLES[5],
    color: 0x2b2d31,
    description: '> Large numbers get shortened automatically. The full value is always shown in parentheses when space allows.',
    fields: [
      {
        name: 'Display Format',
        value: '> Large numbers show as e.g. **1.34m (1,340,000)**.\n> 2 decimal places in the short form with the full number in parentheses.',
        inline: false,
      },
      {
        name: 'Suffixes',
        value: [
          '> **k**: Thousand (1,000)',
          '> **m**: Million (1,000,000)',
          '> **b**: Billion (1,000,000,000)',
          '> **t**: Trillion (1,000,000,000,000)',
          '> **qa**: Quadrillion (1,000,000,000,000,000)',
        ].join('\n'),
        inline: false,
      },
      { name: '\u200b', value: '\u200b', inline: false },
      {
        name: 'Input Examples',
        value: '> You can type these when entering amounts:\n> `100` `4.7k` `1.2m` `2b` `500t` `1qa` `all`\n> \n> Everything rounds down to the nearest whole coin.',
        inline: false,
      },
    ],
    footer: { text: 'Amount formats: 100 \u2027 4.7k \u2027 1.2m \u2027 2b \u2027 500t \u2027 1qa \u2027 all' },
  };
}

const PAGE_BUILDERS = [buildEconomyPage, buildGamesCommandsPage, buildModifiersPage, buildCollectiblesPage, buildXpRanksPage, buildNumberShorthandsPage];

function getNavRow(pageIndex) {
  const row = new ActionRowBuilder();
  row.addComponents(
    new ButtonBuilder()
      .setCustomId(`help_prev_${pageIndex}`)
      .setLabel('Prev')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(pageIndex === 0),
    new ButtonBuilder()
      .setCustomId(`help_indicator_${pageIndex}`)
      .setLabel(`${pageIndex + 1} / ${TOTAL_PAGES}`)
      .setStyle(ButtonStyle.Primary)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`help_next_${pageIndex}`)
      .setLabel('Next')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(pageIndex === TOTAL_PAGES - 1),
  );
  return row;
}

function renderHelpPage(pageIndex) {
  const embed = PAGE_BUILDERS[pageIndex]();
  const components = [getNavRow(pageIndex)];
  return { embed, components };
}

async function handleHelp(interaction) {
  const { embed, components } = renderHelpPage(0);
  return interaction.reply({ content: '', embeds: [embed], components });
}

async function handleHelpButton(interaction) {
  const parts = interaction.customId.split('_');
  const direction = parts[1];
  const currentPage = parseInt(parts[2], 10);

  let targetPage = currentPage;
  if (direction === 'prev') targetPage = Math.max(0, currentPage - 1);
  if (direction === 'next') targetPage = Math.min(TOTAL_PAGES - 1, currentPage + 1);

  const { embed, components } = renderHelpPage(targetPage);
  return interaction.update({ content: '', embeds: [embed], components });
}

module.exports = { handleHelp, handleHelpButton };
