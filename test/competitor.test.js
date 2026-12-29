'use strict';

process.env.NODE_ENV = 'test';
const test = require('node:test');
const assert = require('node:assert/strict');
const store = require('../data/store');
const duel = require('../games/duel');
const blackjack = require('../games/blackjack');
const trades = require('../commands/trade');

function replyInteraction(id, extra = {}) {
  return {
    user: { id, username: id, bot: false },
    options: { getString: () => '100', getUser: () => ({ id: 'B', username: 'B', bot: false }) },
    reply: data => data,
    update: data => data,
    deferUpdate: async () => {},
    editReply: async data => data,
    ...extra,
  };
}

function card(value, suit = '♠') { return { value, suit }; }

// A repeated accept must see the already claimed session and cannot settle again.
test('duel acceptance is one-shot and conserves both players\' stake', async t => {
  const a = 'duel-a', b = 'duel-b';
  store.setBalance(a, 1000); store.setBalance(b, 1000);
  const random = t.mock.method(Math, 'random', () => 0);
  const challenge = replyInteraction(a, { options: { getString: () => '100', getUser: () => ({ id: b, username: 'B', bot: false }) } });
  await duel.handleDuel(challenge);
  const [challengeId] = [...duel.activeDuels.keys()].slice(-1);
  assert.ok(challengeId);
  assert.equal(store.getBalance(a), 900);
  const button = replyInteraction(b, { customId: `duel_accept_${challengeId}` });
  await duel.handleDuelButton(button, button.customId.split('_'));
  assert.equal(store.getBalance(a) + store.getBalance(b), 2000);
  const settled = [store.getBalance(a), store.getBalance(b)];
  await duel.handleDuelButton(button, button.customId.split('_'));
  assert.deepEqual([store.getBalance(a), store.getBalance(b)], settled);
  assert.equal(random.mock.callCount(), 1);
});

test('a second pending challenge for the same pair does not debit again', async () => {
  const a = 'duel-repeat-a', b = 'duel-repeat-b';
  store.setBalance(a, 500); store.setBalance(b, 500);
  const challenge = replyInteraction(a, { options: { getString: () => '100', getUser: () => ({ id: b, username: 'B', bot: false }) } });
  await duel.handleDuel(challenge);
  const before = store.getBalance(a);
  await duel.handleDuel(challenge);
  assert.equal(store.getBalance(a), before);
  assert.equal([...duel.activeDuels.values()].filter(d => d.challengerId === a && d.opponentId === b).length, 1);
  duel.expireSessions(0);
});

test('blackjack stand replays are stale and dealer natural beats a non-natural 21', async () => {
  const uid = 'bj-natural-dealer';
  store.setBalance(uid, 900);
  const game = { id: 'session-one', bet: 100, playerHand: [card('10'), card('A'), card('K')], dealerHand: [card('A', '♥'), card('K', '♦')], deck: [], createdAt: Date.now() };
  blackjack.activeGames.set(uid, game);
  const button = replyInteraction(uid, { customId: `bj_stand_${uid}_${game.id}` });
  await blackjack.handleButton(button, button.customId.split('_'));
  assert.equal(store.getBalance(uid), 900);
  await blackjack.handleButton(button, button.customId.split('_'));
  assert.equal(store.getBalance(uid), 900);
});

test('expired blackjack auto-stands instead of refunding a losing held wager', () => {
  const uid = 'bj-expired';
  store.setBalance(uid, 900);
  blackjack.activeGames.set(uid, { id: 'expiry', bet: 100, playerHand: [card('10'), card('6')], dealerHand: [card('10'), card('10')], deck: [], createdAt: Date.now() - 5000 });
  assert.equal(blackjack.expireSessions(1000), 1);
  assert.equal(store.getBalance(uid), 900);
  assert.equal(blackjack.activeGames.has(uid), false);
});

test('natural blackjack returns the stake plus 1.5x profit', async t => {
  const uid = 'bj-natural-payout';
  let win = false;
  for (let seed = 1; seed <= 500 && !win; seed++) {
    let state = seed;
    t.mock.method(Math, 'random', () => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return state / 0x100000000;
    });
    store.setBalance(uid, 1000);
    let title;
    const interaction = replyInteraction(uid, { options: { getString: () => '100' }, reply: data => { title = data.embeds[0].title; return data; } });
    await blackjack.handleCommand(interaction);
    if (title === '🃏 Blackjack!') win = true;
    else {
      blackjack.activeGames.delete(uid);
      store.setBalance(uid, 1000);
      store.setRuntimeState('session:blackjack', { version: 2, activeGames: {}, activeSplitGames: {} });
    }
    t.mock.reset();
  }
  assert.equal(win, true);
  assert.equal(store.getBalance(uid), 1150);
});

test('double pays the doubled stake correctly and cannot be replayed', async () => {
  const uid = 'bj-double';
  store.setBalance(uid, 900);
  const game = { id: 'double-session', bet: 100, playerHand: [card('10'), card('6')], dealerHand: [card('10'), card('6')], deck: [card('2'), card('4')], initialAction: true, createdAt: Date.now() };
  blackjack.activeGames.set(uid, game);
  const button = replyInteraction(uid, { customId: `bj_double_${uid}_${game.id}` });
  await blackjack.handleButton(button, button.customId.split('_'));
  assert.equal(store.getBalance(uid), 1200);
  await blackjack.handleButton(button, button.customId.split('_'));
  assert.equal(store.getBalance(uid), 1200);
});

test('a stale double button cannot add a second stake after hit', async () => {
  const uid = 'bj-double-after-hit';
  store.setBalance(uid, 900);
  const game = { id: 'hit-first', bet: 100, playerHand: [card('5'), card('6')], dealerHand: [card('10'), card('6')], deck: [card('2'), card('2')], initialAction: true, createdAt: Date.now() };
  blackjack.activeGames.set(uid, game);
  const hit = replyInteraction(uid, { customId: `bj_hit_${uid}_${game.id}` });
  await blackjack.handleButton(hit, hit.customId.split('_'));
  const before = store.getBalance(uid);
  const double = replyInteraction(uid, { customId: `bj_double_${uid}_${game.id}` });
  await blackjack.handleButton(double, double.customId.split('_'));
  assert.equal(store.getBalance(uid), before);
});

test('split aces receive one card each and settle without a second action', async () => {
  const uid = 'bj-split-aces';
  store.setBalance(uid, 900);
  const deck = [card('7', '♥'), card('8', '♦')];
  const game = { id: 'split-aces', bet: 100, playerHand: [card('A'), card('A', '♥')], dealerHand: [card('10'), card('7', '♥')], deck, initialAction: true, createdAt: Date.now() };
  blackjack.activeGames.set(uid, game);
  const button = replyInteraction(uid, { customId: `bj_split_${uid}_${game.id}` });
  await blackjack.handleButton(button, button.customId.split('_'));
  assert.equal(blackjack.activeSplitGames.has(uid), false);
  assert.equal(blackjack.activeGames.has(uid), false);
  assert.equal(store.getBalance(uid), 1200);
});

test('trade rejects a duplicated stale item selection and transfers one copy from a stack', async () => {
  const a = 'trade-stack-a', b = 'trade-stack-b', key = 'trade-stack-key';
  const wa = store.getWallet(a), wb = store.getWallet(b);
  wa.balance = 1000; wb.balance = 1000;
  wa.inventory = [{ id: 'stack-id', name: 'Stacked', rarity: 'common', emoji: '⬜', count: 3 }];
  wb.inventory = [];
  const trade = {
    initiatorId: a, targetId: b, initiatorUsername: a, targetUsername: b,
    initiatorOffer: { coins: 0, items: [{ id: 'stack-id', name: 'Stacked', rarity: 'common', emoji: '⬜', _idx: 0 }] },
    targetOffer: { coins: 0, items: [] }, initiatorConfirmed: true, targetConfirmed: false,
  };
  trades.activeTrades.set(key, trade);
  const freshKey = 'trade-select-fresh';
  trades.activeTrades.set(freshKey, {
    initiatorId: a, targetId: b,
    initiatorOffer: { coins: 0, items: [] }, targetOffer: { coins: 0, items: [] },
    initiatorConfirmed: false, targetConfirmed: false,
  });
  const staleMenu = replyInteraction(a, { customId: `trade_selectitem_${freshKey}_${a}`, values: ['0:stack-id'] });
  await trades.handleTradeSelectMenu(staleMenu);
  await trades.handleTradeSelectMenu(staleMenu);
  assert.equal(trades.activeTrades.get(freshKey).initiatorOffer.items.length, 1);
  trades.activeTrades.delete(freshKey);
  const unauthorized = replyInteraction('intruder', { customId: `trade_selectitem_${key}_intruder`, values: ['0:stack-id'] });
  await trades.handleTradeSelectMenu(unauthorized);
  assert.equal(trade.targetOffer.items.length, 0);
  const confirm = replyInteraction(b);
  await trades.handleTradeButton(confirm, ['trade', 'confirm', key]);
  assert.equal(wa.inventory[0].count, 2);
  assert.equal(wb.inventory[0].id, 'stack-id');
  assert.equal(wb.inventory[0].count, 1);
  assert.equal(trades.activeTrades.has(key), false);
});

test('the confirmation button on an old trade offer cannot transfer changed amounts', async () => {
  const a = '10000000000000010', b = '10000000000000011';
  let posted;
  const start = replyInteraction(a, {
    options: { getUser: () => ({ id: b, username: 'B' }) },
    reply: data => { posted = data; return { id: 'notice' }; },
  });
  await trades.handleTrade(start);
  const old = posted.components[1].toJSON().components[0].custom_id.split('_');
  const key = old[2];
  const trade = trades.activeTrades.get(key);
  await trades.handleTradeButton(start, old);
  assert.equal(trade.initiatorConfirmed, true);
  await trades.handleTradeModal(replyInteraction(b, {
    customId: `trade_coinmodal_${key}_${b}`,
    fields: { getTextInputValue: () => '200' },
    followUp: async data => data,
  }));
  assert.equal(trade.initiatorConfirmed, false);
  await trades.handleTradeButton(start, old);
  assert.equal(trade.initiatorConfirmed, false);
  const latest = [...old.slice(0, 3), '1'];
  await trades.handleTradeButton(start, latest);
  await trades.handleTradeButton(replyInteraction(b), latest);
  await trades.handleTradeButton(replyInteraction(b), latest);
  assert.equal(store.getBalance(a), 1200);
  assert.equal(store.getBalance(b), 800);
});

test('blackjack hit consumes the previous controls, including across a restart', async () => {
  const id = 'bj-hit-test';
  store.setBalance(id, 900);
  const game = {
    id: 'initial', playerHand: [card('3'), card('3')], dealerHand: [card('10'), card('8')],
    deck: [card('9'), card('2')], initialAction: true, bet: 100, createdAt: Date.now(),
  };
  blackjack.activeGames.set(id, game);
  const hit = replyInteraction(id, { customId: `bj_hit_${id}_initial` });
  const result = await blackjack.handleButton(hit, hit.customId.split('_'));
  await blackjack.handleButton(hit, hit.customId.split('_'));
  assert.equal(game.playerHand.length, 3);
  const stand = result.components[0].toJSON().components[1].custom_id;
  delete require.cache[require.resolve('../games/blackjack')];
  const reopened = require('../games/blackjack');
  assert.equal(reopened.activeGames.get(id).playerHand.length, 3);
  await reopened.handleButton(replyInteraction(id, { customId: stand }), stand.split('_'));
  assert.equal(reopened.activeGames.has(id), false);
  assert.equal(store.getBalance(id), 900);
});

test('failed game persistence rolls the wallet and the outstanding duel back together', async t => {
  const a = 'rollback-a', b = 'rollback-b';
  store.setBalance(a, 1000);
  store.setBalance(b, 1000);
  const posted = await duel.handleDuel(replyInteraction(a, {
    options: { getString: () => '100', getUser: () => ({ id: b, username: b }) },
  }));
  const accept = posted.components[0].toJSON().components[0].custom_id.split('_');
  const failure = t.mock.method(store, 'setRuntimeState', () => { throw Error('write failed'); });
  await assert.rejects(duel.handleDuelButton(replyInteraction(b), accept), /write failed/);
  failure.mock.restore();
  assert.ok(duel.activeDuels.has(accept[2]));
  assert.equal(store.getBalance(a), 900);
  assert.equal(store.getBalance(b), 1000);
  await duel.handleDuelButton(replyInteraction(b), accept);
  assert.equal(store.getBalance(a) + store.getBalance(b), 2000);
});
