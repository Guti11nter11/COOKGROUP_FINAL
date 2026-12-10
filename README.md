# Koyrax: release radar for tickets, sneakers and collectibles

**Koyrax** is an open-source Discord information bot for a resale community of about
1,000 members. It tracks what is going on sale, **when, where to sign up, official prices
and resale value** for concert and sports tickets, sneakers and collectibles. It then posts
clean, structured release cards so members never miss a drop.

> Information only. Koyrax never buys automatically, skips queues, uses proxies or shared
> accounts, or bypasses anti-bot protection. See [Project limits](#project-limits).

## What it does

| Vertical | Sources | Output in Discord |
|---|---|---|
| 🎟️ **Tickets** (EU, US, LatAm, Asia) | Ticketmaster Discovery API, Live Nation, DICE, official ticketer pages, artist fan clubs, press | One channel per tour (`🟢「DD-MM」Artist`), release cards with general-sale time, ticket limit, prices, risk score and resale range, sign-up reminders |
| ⚽ **Sports** | Official club and league ticket pages | Per-sport channels and agenda |
| 👟 **Sneakers** | Public release RSS feeds and store raffle pages, StockX and GOAT resale | Profitable drops only (resale ≥ 1.3×): SKU, price, best sizes, links |
| 🎮 **Collectibles** | Pokémon TCG, Pop Mart, KAWS, Hot Wheels RLC, Funko | Drop times and store links, eBay and StockX resale |

Members interact with slash commands: `/upcoming`, `/tour`, `/follow`, `/unfollow`, `/signup`.
They also get reminders 1 hour and 10 minutes before each sale, a daily summary and a weekly
"this week" digest. A small PWA and Web Push channel mirror the alerts.

## Architecture

```
            ┌────────────────────────────── Cloudflare ──────────────────────────────┐
 Discord ◀──│ Worker (cron every 5 min) ── D1 (SQLite) ── PWA / Web Push / /inbox      │
            │   cycle · sweep · cards · reminders · slash-command interactions        │
            └───────────────┬─────────────────────────────────────────────────────────┘
                            │ dispatches (workflow_dispatch)  
            ┌───────────────▼──────────── GitHub Actions (27 workflows) ───────────────┐
            │ feed-radar · enrich (venues, prices, limits, sign-ups, resale) · drops   │
            │ news-radar · sports · ticketers · livenation/DICE · social · maintenance │
            └──────────────────────────────────────────────────────────────────────────┘
```

| Path | What lives there |
|---|---|
| `packages/core` | Pure TypeScript domain logic (Vitest): release sheets and the single `actionableSales` rule, branding, Ticketmaster, DICE, Live Nation, presales, scheduling, quiet hours |
| `apps/worker` | Cloudflare Worker: sweep cycle, Discord cards, alerts, interactions, PWA, D1 maintenance SQL |
| `apps/jobs` | Heavier jobs run on GitHub Actions and triggered by the Worker: catalogue radar, enrichment, news, prices, drops |
| `data/` | Curated seeds: artists, fan clubs, presale programmes, news sources, sports pages, collectibles |
| `docs/` | Plans, architecture decisions (ADRs), operations runbook and glossary (Spanish) |

The scheduling is cost-aware: the sweep runs every 10 minutes during European daytime
windows, less often in the evening and not at all overnight. Everything runs on free tiers,
except an optional, capped Apify budget for social sources.

## Development

```bash
npm ci
npm run typecheck
npx vitest run packages/core apps/jobs   # core + jobs tests
(cd apps/worker && npx vitest run)        # worker tests
```

Requires Node.js 22+. Deployment to Cloudflare and the job workflows run from GitHub Actions.
Secrets live only in GitHub Secrets and Cloudflare, never in the repository.

## Security

- Every push runs type checks and the test suite (`ci.yml`).
- The [supply-chain scan](.github/workflows/supply-chain.yml) runs
  [ULTRAMEN](https://github.com/Guti11nter11/ULTRAMEN) on every push and pull request. It checks
  for typosquatted npm packages, malicious install scripts, leaked Discord and Telegram tokens or
  webhooks, and unsafe workflow patterns.
- Sensitive output (private Discord content, sign-up links) leaves Actions only encrypted
  (`tools/discord/`).

## Project limits

- **Information only:** no automatic checkout, queue skipping, `queueittoken` passes, proxies,
  shared accounts or anti-bot evasion.
- **Respectful collection:** sites without an API are read only through public pages, at a
  moderate rate, with an identified User-Agent, and only where robots.txt allows. Never through
  internal APIs or searches.
- **Community privacy:** in the community server the bot only posts in its own channels. Chats,
  marketplace and support tickets are never read.

## Documentation

Operations runbook: [`docs/OPERACION.md`](docs/OPERACION.md) · Glossary:
[`docs/GLOSARIO.md`](docs/GLOSARIO.md) · Koyrax plan: [`docs/plan/20-koyrax.md`](docs/plan/20-koyrax.md)
· Full reference: [`docs/plan/21-referencia.md`](docs/plan/21-referencia.md)

## Contributing

Contributions are welcome: new sources, data fixes, code and translations. Read
[CONTRIBUTING.md](CONTRIBUTING.md) first. Report security problems privately as described in
[SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
