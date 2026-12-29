# Let It Ride

> ⚠️ Still under development — some features may not work properly.

Discord economy + gambling bot built on `discord.js` v14 and `better-sqlite3`.

---

## Setup

**Requirements:** Node.js 22 or 24 · Discord application with bot token · Bot invited with `applications.commands` scope.

```bash
npm ci
cp .env.example .env   # fill in your values
node bot.js
```

### `.env`

```env
TOKEN=your_bot_token          # required
CLIENT_ID=your_app_client_id  # required
GUILD_ID=your_server_id       # required
ANNOUNCE_CHANNEL_ID=           # optional
ADMIN_IDS=id1,id2              # optional
STATS_RESET_ADMIN_IDS=         # falls back to ADMIN_IDS
```

---

## Playing

Each player starts with 1,000 coins. Use `/daily` to collect a reward, `/deposit` to save coins and `/effects` to check your current odds. The [player guide](GUIDE.md) covers the games, pool contributions, upgrades, trading and collectibles.

| Game | Default rules |
| --- | --- |
| `/flip` | 48% base chance, 2× payout, up to 10 flips |
| `/roulette` | 2× on red or black, 36× on zero |
| `/allin17black` | Confirm your purse for a 1 in 37 shot at 36× |
| `/blackjack` | A natural pays 3:2 profit. Six decks. The dealer stands on 17 |
| `/mines` | Pick safe tiles on a 4×5 board. Cash out after a safe pick |
| `/letitride` | A successful step doubles the pot. Each step starts at 48% |
| `/duel` | Two players stake equal amounts. The winner receives both stakes |

## Checking the economy

Run `npm test` for wallet, game, shop and Discord message tests. Run `npm run simulate` to compare 10,000 synthetic players under the old and new bonus rules. Both commands use in-memory SQLite and run without a Discord token.

See [DEV.md](DEV.md) for the calculation assumptions, restart behavior and configuration.
