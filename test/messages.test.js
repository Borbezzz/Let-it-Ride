'use strict';

process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../data/store');
const { CONFIG, COLLECTIBLES } = require('../config');
const bank = require('../commands/bank');
const inventory = require('../commands/inventory');
const effects = require('../commands/effects');
const help = require('../commands/help');
const pool = require('../commands/pool');
const shop = require('../commands/shop');

const id = '10000000000000001';

function checkMessage({ embeds, components = [] }) {
  assert.ok(embeds?.length, 'Expected a player message');
  assert.doesNotMatch(JSON.stringify(embeds), /NaN|undefined|Infinity/);
  let length = 0;
  for (const embed of embeds) {
    length += (embed.title || '').length + (embed.description || '').length + (embed.footer?.text || '').length;
    assert.ok((embed.description || '').length <= 4096, embed.title);
    for (const { name, value } of embed.fields || []) {
      assert.ok(value.length > 0 && value.length <= 1024, `${embed.title} / ${name} (${value.length})`);
      length += name.length + value.length;
    }
  }
  assert.ok(length <= 6000, `Oversized embed (${length})`);
  assert.ok(components.length <= 5);
  for (const row of components) {
    const { components: buttons } = row.toJSON();
    assert.ok(buttons.length && buttons.length <= 5);
    for (const button of buttons) assert.ok(button.custom_id.length <= 100);
  }
  return JSON.stringify(embeds);
}

function event(customId) {
  return {
    user: { id, username: 'Player' }, customId,
    reply: checkMessage, update: checkMessage,
    options: { getInteger: () => null, getUser: () => null },
  };
}

test('help, bank, shop, effects and inventories fit Discord messages for a fully upgraded wallet', async () => {
  const w = store.getWallet(id);
  w.bank = 2000000000;
  w.stats.xp = Number.MAX_SAFE_INTEGER;
  w.interestLevel = w.spinMultLevel = w.cashbackLevel = w.universalIncomeMultLevel = 100;
  w.inventory = COLLECTIBLES.map(item => ({ ...item, count: 2 }));
  await help.handleHelp(event());
  for (let i = 0; i < 5; i++) await help.handleHelpButton(event(`help_next_${i}`));
  await bank.handleBank(event());
  await bank.handleBankButton(event(), ['bank', 'tab', 'breakdown', id]);
  await pool.handlePool(event());
  await pool.handlePoolButton(event(`pool_breakdown_${id}`));
  await shop.handleShop(event());
  await inventory.handleInventory(event());
  for (const rarity of CONFIG.ui.rarityOrder) {
    const e = event(`inv_${rarity}_0_${id}`);
    await inventory.handleInventoryButton(e, e.customId.split('_'));
  }
  for (const tab of ['gameplay', 'passive', 'flip', 'letitride', 'blackjack', 'roulette', 'duel', 'mines']) {
    const e = event(`effects_tab_${id}_${id}`);
    e.values = [tab];
    const message = await effects.handleEffectsSelectMenu(e);
    if (tab === 'roulette') assert.match(message, /36x/);
    if (tab === 'flip') assert.match(message, /48\.00%/);
  }
  await shop.handleShopButton(event(), ['shop', 'buybox', id, '25']);
  await shop.handleShopButton(event(), ['shop', 'selldups', id]);
});
