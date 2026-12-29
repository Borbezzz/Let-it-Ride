'use strict';

process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client, Events } = require('discord.js');
const store = require('../data/store');

// Register real Discord event handlers on an offline client. Do not start the
// ready event, job schedulers, backups or Discord API calls.
test('bot builds its command definitions and routes real button IDs offline', async t => {
  for (const key of ['TOKEN', 'CLIENT_ID', 'GUILD_ID']) process.env[key] = 'test';
  t.mock.method(require('dotenv'), 'config', () => ({}));
  let client;
  t.mock.method(Client.prototype, 'login', async function () { client = this; });
  require('../bot');
  const [route] = client.listeners(Events.InteractionCreate);
  const id = '10000000000000002';
  let reply;
  async function send(commandName, customId) {
    reply = undefined;
    await route({
      user: { id, username: 'Player' }, commandName, customId,
      isModalSubmit: () => false, isStringSelectMenu: () => false, isUserSelectMenu: () => false,
      isChatInputCommand: () => !customId, isButton: () => !!customId,
      options: { getString: () => '100', getInteger: () => null, getUser: () => null },
      reply: async data => { reply = data; }, update: async data => { reply = data; },
    });
    assert.ok(reply?.embeds, `Missing reply to ${commandName || customId}`);
    return reply;
  }
  await send('daily');
  await send('deposit');
  assert.equal(store.getWallet(id).bank, 100);
  await send('withdraw');
  assert.equal(store.getBalance(id), 1750);
  t.mock.method(Math, 'random', () => 0);
  const roulette = await send('roulette');
  const green = roulette.components[0].toJSON().components[2].custom_id;
  await send(null, green);
  assert.equal(store.getBalance(id), 5250);
  const ride = await send('letitride');
  const collect = ride.components[0].toJSON().components[1].custom_id;
  await send(null, collect);
  assert.equal(store.getBalance(id), 5350);
});
