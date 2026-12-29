# Let It Ride player guide

## Your first 1,000 coins

`/balance` shows your **purse** and **bank**. Games use your purse. The shop spends purse coins first and can use savings for the difference. Use `/deposit` and `/withdraw` to move coins.

- Claim `/daily` every 24 hours. You start at 750 coins and earn another 75 for each extra day, reaching 1,500 on day 11. Your streak keeps counting. A gap longer than 48 hours resets it.
- Enter amounts like `100`, `4.7k` or `1.2m`. The bot rounds down to whole coins. Oversized amounts are rejected. Use `all` to spend the available balance.
- Check `/effects` for personal rates and `/stats` for your history. A win or loss on a stake of at least 25 coins earns 25 XP. Duels and ties give no XP. Every ten levels add passive bonuses.

## Games

Payout multiples include the original stake. A 2× payout on 100 coins returns 200, for 100 coins of profit.

| Command | How it works |
| --- | --- |
| `/flip` | Choose the stake **per flip** and a quantity from 1 to 10. A win pays 2×. The base chance is 48%. |
| `/roulette` | Choose red or black for 18 chances in 37 at 2×, or zero for 1 in 37 at 36×. The purse must still cover the bet when you choose. |
| `/allin17black` | Bet the quoted purse on 17 for a 36× payout. A changed purse requires new confirmation. |
| `/blackjack` | Six decks. The dealer stands on 17. A natural pays 3:2 profit, a regular win pays even money and a tie returns the bet. Doubling or splitting requires another stake. Split aces get one extra card each. Unfinished hands stand at timeout. |
| `/mines` | Choose 1–15 mines on a 20-tile board. Cash out after a safe pick. The payout is 97% of the stake divided by the probability of surviving that many picks, rounded down. Clearing the board pays automatically. Timeout returns only the initial stake. |
| `/letitride` | Each step has a 48% base chance of doubling the pot. Cash out after a win or risk the pot again. An expired ride pays the held pot. |
| `/duel` | The challenger puts up a stake. Accepting matches it. The winner gets both stakes. A decline, timeout or unaffordable match returns the challenger’s stake. |

Game sessions time out after about ten minutes.

### Bonuses

- Flip losses of at least 25 coins build luck. Losses 3–7 each add 0.1% to the multiplier and losses 8–12 each add 0.2%. Luck applies to flips for five minutes or until the next flip win.
- A Lucky Pot adds 0.5% to the win multiplier for 30 minutes. At maximum luck with the potion, the flip chance is 48% × 1.02 = **48.96%**. The Quantum Coin gives a 1% chance of tripling the profit on a winning flip.
- On a loss, cashback can return up to 1% of the original stake in Flip, Roulette, Let It Ride and Mines. A Mines save ends the round by returning the stake without additional cashback.
- Potions affect Flip, Let It Ride and Duel. Both players’ effects count in a duel.

## Savings and pools

The first tier earns **0.25% per day** before upgrades, XP and items, with an overall cap of **0.75% per day**. Interest accrues while coins are deposited and pays hourly. Use `/bank` for estimates.

For bank balances of at least 1,000 coins, a pool contribution accrues at **0.0075% per hour** on the first tier. Both rates scale down for higher tiers. Only the balance within each tier uses its rate. Contributions settle hourly and before spending savings.

| Balance tier | Fraction of the first-tier rate r |
|---------|------|
| 0 – 500 K | r |
| 500 K – 2 M | r × 0.70 |
| 2 M – 10 M | r × 0.45 |
| 10 M – 50 M | r × 0.25 |
| 50 M – 250 M | r × 0.12 |
| 250 M – 1 B | r × 0.05 |
| 1 B + | r × 0.02 |

For example, 100,000 banked for a day at the base rate earns about 250 gross coins and contributes about 180 to the pools, leaving about 70 plus your pool payouts. Fractional coins carry forward.

- Half of contributions fund hourly payouts to eligible wallets. A player gets one share, or two if the income bonus triggers. Each share draws from the same pool. Rounding leftovers stay in the pool.
- The other half funds a spin at 11:15 AM server time. One eligible player with a positive balance wins the entire pot. Spin weight sets the chance of winning. `/pool` shows the balance and an estimate of your odds.

## Shop and collectibles

Upgrades have 100 levels. The default cost of the next level is `floor(500 × 1.08^currentLevel)`.

| Upgrade | Gain per level |
| --- | --- |
| Interest | 0.0025 percentage points per day |
| Cashback | 0.005 percentage points |
| Spin weight | 0.01× |
| Hourly income | 0.6 percentage points toward a second share |

A standard mystery box costs **3,500** coins. A premium box costs **17,500** and guarantees at least Uncommon. Each result below Epic adds 2% box luck, up to 30%. An Epic or better resets luck immediately, even in a batch.

Each distinct collectible grants its effect once. Complete a rarity for its set bonus. Extra copies stay in `/inventory` until sold or traded. One selected item in `/trade` moves one copy. Both players must confirm the current offer.

| Rarity | Items | Coins per extra copy |
|--------|-------|-----------|
| ⬜ Common | 400 | 1,600 |
| 🟩 Uncommon | 300 | 3,500 |
| 🟦 Rare | 150 | 12,000 |
| 🟪 Epic | 80 | 30,000 |
| 🟨 Legendary | 40 | 100,000 |
| 🩷 Mythic | 20 | 300,000 |
| 🩵 Divine | 5 | 1,250,000 |
| 🔴 Special | 3 | 5,000,000 |
| 🟡 Godly | 2 | 10,000,000 |

Use `/give` to send coins directly or `/giveaway` to draw a winner. An empty giveaway returns its prize to the host. See `/leaderboard` for rankings and `/help` for the command list.
