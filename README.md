<h1 align="center">Let It Ride</h1>

<p align="center">
  <strong>A Discord bot that gives every player 1,000 virtual coins.</strong><br>
  Double the pot, split a pair of eights or trade a spare collectible with a friend.
</p>

<p align="center">
  <a href="GUIDE.md"><strong>Player guide</strong></a>
  &nbsp; · &nbsp;
  <a href="#run-locally">Server setup</a>
  &nbsp; · &nbsp;
  <a href="DEV.md">Developer notes</a>
</p>

![Two decisions in Discord. Mira can take 400 coins or risk them for 800, and can split two eights against a dealer showing six.](.github/screenshots/games.png)

<p align="center">
  <a href="#your-first-round">First round</a> &nbsp; / &nbsp;
  <a href="#blackjack-and-mines">Games</a> &nbsp; / &nbsp;
  <a href="#upgrades-and-trading">Trading</a> &nbsp; / &nbsp;
  <a href="#server-leaderboard">Leaderboard</a> &nbsp; / &nbsp;
  <a href="#check-the-economy">Tests</a>
</p>

*Screenshots show real bot replies rendered in a local Discord-style preview with sample wallets.*

## Your first round

Mira has **400 coins** in the pot. Should she take them or risk the lot for 800? Each step of `/letitride` has a 48% base chance of doubling the pot. One loss ends the game.

<table>
  <tr>
    <th width="50%">01 &nbsp; Claim 750 coins</th>
    <th width="50%">02 &nbsp; Take the 400</th>
  </tr>
  <tr>
    <td><img src=".github/screenshots/daily.png" alt="Mira claims 750 daily coins and has 1,750 in her purse."></td>
    <td><img src=".github/screenshots/cashout.png" alt="Mira cashes out 400 after two wins. Her purse now holds 2,050 coins."></td>
  </tr>
  <tr>
    <td valign="top">Use <code>/daily</code> to add <strong>750</strong> to your first 1,000. Claim every 24 hours to build a streak. The reward reaches <strong>1,500</strong> on day 11.</td>
    <td valign="top">Mira stakes <strong>100</strong> with <code>/letitride</code>. Two wins take the pot to 200, then 400. She picks <strong>Cash Out</strong> for a profit of 300 coins.</td>
  </tr>
</table>

Mira uses `/deposit` to bank 1,000. Now `/balance` shows **1,050 in her purse** and **1,000 in the bank**. Games draw only from the purse. Use `/withdraw` to move coins back.

## Blackjack and Mines

<table>
  <tr>
    <th width="50%">Split the eights</th>
    <th width="50%">Stop after five safe tiles</th>
  </tr>
  <tr>
    <td><img src=".github/screenshots/split.png" alt="Blackjack after the split. Mira has 18 on the active hand and 11 on the other, with 100 coins on each."></td>
    <td><img src=".github/screenshots/mines.png" alt="Mines with three hidden mines and five safe picks. A 100-coin stake can now pay 243."></td>
  </tr>
  <tr>
    <td valign="top">In <code>/blackjack</code>, <strong>Split</strong> puts another 100 on the table. Mira plays the 18 first, then the 11. The dealer stands on 17. A natural blackjack pays 3:2 profit.</td>
    <td valign="top">In <code>/mines</code>, Mira chooses a board with three mines and 17 safe tiles. Five safe picks later, <strong>Cash Out</strong> returns her 100 coins plus <strong>143 in profit</strong>.</td>
  </tr>
</table>

<details>
<summary><strong>Coin flips, roulette and duels</strong></summary>

| Command | Default rules |
| --- | --- |
| `/flip` | Choose a stake per flip and play up to ten at once. Each flip starts at a 48% win chance and pays 2×. |
| `/roulette` | Red and black each cover 18 of 37 numbers and pay 2×. Zero pays 36×. |
| `/allin17black` | Confirm your full purse for a 1 in 37 chance of a 36× payout on black 17. |
| `/duel` | Challenge another player to match your stake. The winner takes both stakes. |

Payout multiples include your stake. Use `/effects` to check your own odds and bonuses.

</details>

## Upgrades and trading

<table>
  <tr>
    <th width="50%">Pick an upgrade</th>
    <th width="50%">Review a trade</th>
  </tr>
  <tr>
    <td><img src=".github/screenshots/shop.png" alt="The shop shows Kai’s interest, cashback, spin weight and hourly income upgrades with the price of each next level."></td>
    <td><img src=".github/screenshots/trade.png" alt="Mira offers Blazing Dice and 250 coins for Jules’s Scary Mask. Only Mira has confirmed."></td>
  </tr>
  <tr>
    <td valign="top">Use <code>/shop</code> to check the price of an upgrade and see how it changes your rate. The shop spends purse coins first and can use savings for the rest.</td>
    <td valign="top">In <code>/trade</code>, Mira offers <strong>Blazing Dice</strong> and 250 coins for a <strong>Scary Mask</strong>. Both players must confirm. Changing either offer clears both approvals.</td>
  </tr>
</table>

Open **Mystery Box** in `/shop` to find collectibles. Each distinct item grants its bonus once. Sell extra copies in `/inventory` or offer one at a time in `/trade`. The catalogue is still in development and most items have placeholder names.

## Server leaderboard

In a separate nine-minute run, three players each claimed the same daily reward and played 54 flips. Mira staked 50 coins per flip, Kai 25 and Jules 75. **Mira finished first** with 1,850 in her purse and 500 in the bank.

![The bot’s leaderboard and net worth chart after 54 flips each. Mira finishes with 2,350 coins, Kai with 1,850 and Jules with 1,150.](.github/screenshots/leaderboard.png)

Use `/leaderboard` to switch between net worth, XP and collections. Open `/stats` for your own history. The [player guide](GUIDE.md) explains how bank interest, hourly payouts and the daily spin affect your balance.

## Run locally

The bot uses `discord.js` v14 and saves wallets in SQLite with `better-sqlite3`. Install **Node.js 22 or 24**. Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications) and invite it to a test server with the `bot` and `applications.commands` scopes.

```bash
git clone https://github.com/Borbezzz/Let-it-Ride.git
cd Let-it-Ride
npm ci
cp .env.example .env
```

1. Set `TOKEN` to the bot token, `CLIENT_ID` to the application ID and `GUILD_ID` to the server ID. Keep `.env` private.
2. Fill in or remove the optional entries. `ANNOUNCE_CHANNEL_ID` sets the announcement channel. `ADMIN_IDS` accepts comma-separated user IDs. `STATS_RESET_ADMIN_IDS` defaults to `ADMIN_IDS` when omitted.
3. Set `CONFIG.bot.channels` in [config.js](config.js) to your daily events, hourly payout and live stats channels. Give the bot permission to view those channels, send messages, embed links and attach files.
4. Run `node bot.js`. Once the guild commands register, try `/help` and `/balance` in Discord.

## Check the economy

Both commands run offline with in-memory SQLite. You can run them after `npm ci` without a bot token.

```bash
npm test
npm run simulate
```

The tests cover wallet balances, game payouts, trades and Discord controls. The [simulator](scripts/simulate-economy.js) compares the old and current bonus rules across 10,000 sample wallets playing up to 500 flips each. See the [developer reference](DEV.md) for the assumptions, configuration and restart behaviour.
