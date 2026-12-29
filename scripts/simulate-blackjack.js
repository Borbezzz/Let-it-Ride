'use strict';

const { CONFIG } = require('../config');

// A fixed basic strategy for comparing shoe sizes. Model cards numerically
// (ace = 1) so millions of trials do not allocate Discord messages or wallets.
function points(total, hasAce) {
  return total + (hasAce && total <= 11 ? 10 : 0);
}

function split(pair, dealer) {
  if (pair === 1 || pair === 8) return true;
  if (pair === 9) return dealer <= 9 && dealer !== 7;
  if (pair === 7 || pair === 3 || pair === 2) return dealer <= 7;
  if (pair === 6) return dealer <= 6;
  return pair === 4 && (dealer === 5 || dealer === 6);
}

function hit(value, soft, dealer) {
  if (soft) return value < 18 || (value === 18 && dealer >= 9);
  return value < 12 || (value === 12 && dealer < 4) || (value <= 16 && dealer >= 7);
}

function double(value, soft, dealer) {
  if (soft) {
    return dealer <= 6 && ((value <= 14 && dealer >= 5)
      || ([15, 16].includes(value) && dealer >= 4)
      || ([17, 18].includes(value) && dealer >= 3));
  }
  return (value === 11 && dealer !== 11) || (value === 10 && dealer <= 9)
    || (value === 9 && dealer >= 3 && dealer <= 6);
}

function simulateBlackjack(rounds = 5000000) {
  let seed = 5050;
  const results = [];
  const rules = CONFIG.games.blackjack;
  for (const decks of [1, rules.decks]) {
    const shoe = Array.from({ length: 52 * decks }, (_, k) => Math.min(k % 13 + 1, 10));
    let remaining, gross = 0, cost = 0;
    function draw() {
      seed = (1664525 * seed + 1013904223) >>> 0;
      const index = Math.floor(seed / 2 ** 32 * remaining);
      const card = shoe[index];
      shoe[index] = shoe[--remaining];
      shoe[remaining] = card;
      return card;
    }
    for (let i = 0; i < rounds; i++) {
      remaining = shoe.length;
      const a = draw(), b = draw(), up = draw(), hole = draw();
      const shown = up === 1 ? 11 : up;
      let dealer = up + hole;
      let ace = up === 1 || hole === 1;
      const dealerNatural = points(dealer, ace) === 21;
      if (points(a + b, a === 1 || b === 1) === 21) {
        cost++;
        gross += dealerNatural ? 1 : 1 + rules.naturalBlackjackProfitMultiplier;
        continue;
      }
      if (dealerNatural) { cost++; continue; }

      const hands = a === b && split(a, shown) ? [[a, draw()], [b, draw()]] : [[a, b]];
      for (const hand of hands) {
        const [x, y] = hand;
        let sum = x + y, hasAce = x === 1 || y === 1;
        let value = points(sum, hasAce), wager = 1;
        if (!(hands.length === 2 && x === 1)) {
          if (double(value, value !== sum, shown)) {
            wager = 2;
            const card = draw();
            value = points(sum + card, hasAce || card === 1);
          } else {
            while (hit(value, value !== sum, shown)) {
              const card = draw();
              sum += card;
              hasAce ||= card === 1;
              value = points(sum, hasAce);
            }
          }
        }
        hand[0] = value;
        hand[1] = wager;
        cost += wager;
      }
      while (points(dealer, ace) < rules.dealerStandValue) {
        const card = draw();
        dealer += card;
        ace ||= card === 1;
      }
      const dealerValue = points(dealer, ace);
      for (const [value, wager] of hands) {
        if (value > 21) continue;
        if (dealerValue > 21 || value > dealerValue) gross += 2 * wager;
        else if (value === dealerValue) gross += wager;
      }
    }
    results.push({ decks, rounds, netPercentOfWagers: 100 * (gross / cost - 1) });
  }
  return results;
}

module.exports = { simulateBlackjack };
