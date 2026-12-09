# Koyrax — analysis of the community server and plan (30-11-2026)

GIRA becomes the **Koyrax** bot. Koyrax teaches people to buy tickets, collectibles and sneakers to
resell. Output language: **English**. Test server = the old private GIRA server (now "Koyrax").
Tickets go live in the Koyrax community server (~1,060 members) once the owner approves the format.

## How Koyrax is built today (read-only analysis)

- Verticals, one category each: 🎟️ TICKETS EU · 🎫 TICKETS US - ASIA · ⚽ TICKETS FOOTBALL ·
  TICKET ENTRIES · 👟 SNEAKERS · RAFFLES · 🎮 LUCKY COLLECTIBLES; plus MARKETPLACE (WTB/WTS),
  GROUPBUY, MONITORS, VIP and "📁 ARCHIVADO n.0 <vertical>" archives per season.
- Per vertical: `Announcement-X`, `Releases-X` (one card per drop, role ping), `Upcoming`
  (sign-up links before the drop), and **one channel per item**: `🟢「DD-MM」Item-Name`
  (🟢 profitable, 🟡 risky, 🟢🟡 mixed), moved to the archive when done.
- Release card (embed): colour `#0D85C9`, thumbnail = Koyrax logo, image = banner gif, footer
  "Koyrax Community"; title `<Koyrax11> Name <Koyrax11>`; "<Koyrax8> Exclusive Koyrax <Koyrax8>" +
  link to the item channel; "<Koyrax2> **General Sale: <t:…:f>**"; bullets with Ticket Limit,
  `Risk: x / 5`, prices, `Resell Prices: xA - B`, capacity; "<Koyrax20> RESELL LINKS" + links.
- Sneakers card: date, SKU, Risk, Price, Resell Price, Best Sizes, StockX / GOAT links.
- Collectibles card: date, Risk, Retail, Resell, Buy Limit, multiplier, eBay / StockX links;
  item channel with "Drop Times" per product and "Drop Links" per store (Pokémon Center, Amazon…).
- Item channel posts: `# <Koyrax11> **REMEMBER TO SIGN UP - X** <Koyrax11>`, `<Koyrax20>**SIGN UP LINK**`,
  `<Koyrax16> [Sign Up X](url)`, `** <Koyrax8> Drop Times & Links <Koyrax8>**`, then the role ping.

## Not replicated (project limits)

FastPass (queue passes generated with tools and proxies), Cart-Check, proxy/account group buys and
anything that skips queues or automates checkout. The marketplace is never read or touched.

**Community assistant** (scope change requested by the owner, 09-12-2026; design in
`docs/plan/22-asistente.md`). Only while the `assistant` switch is on: Koyrax reads 「💬」GeneralCHAT
(mentions of the bot and clear questions about Koyrax) to answer with real D1 data; later
「✏️」Suggestions, and support tickets / promotion requests only as drafts the owner approves in the owner's
private channel. No usernames or conversation history are stored (30-min temporary context); logs carry
counts only; other bots are ignored. Every other chat stays unread.

## Phases

1. **Tickets in Koyrax format, in English** — build and show in the test server (same categories,
   Releases / Upcoming / item channels / archive), then switch to the community server.
2. **Sneakers** — only profitable drops (collabs: Travis Scott, Off-White, Fragment, Nigo… and
   anything with resale ≥ 1.3×). Release feeds + store/raffle pages + resale price (StockX/GOAT).
3. **Collectibles** — Pokémon TCG sealed (sets, Pokémon Center / Amazon drops), Pop Mart (Labubu),
   KAWS, Hot Wheels RLC, Funko exclusives; resale from eBay / Cardmarket / StockX.

## Status (01-12-2026)

- **Tickets (phase 1) — live in the test server.** English everywhere (channels, alerts, agenda,
  reminders, commands `/upcoming /tour /follow /unfollow /signup`). Koyrax card (`renderTicketCard`,
  embed #0D85C9) is the first message of each artist channel and goes with new tours in
  #releases-tickets. Channels `🟢「DD-MM」name` (risk from resale ×) in 🎟️ TICKETS EU / 🎫 TICKETS US - ASIA /
  ⚽ TICKETS SPORTS; archive 📁 ARCHIVED TICKETS. Sign-ups go to #upcoming-tickets as «REMEMBER TO SIGN UP».
  Old GIRA names were renamed in place (`CATEGORY_RENAMES`, `CHANNEL_NAME`); code keeps the old keys.
- **Sneakers / collectibles (phases 2-3) — first version.** `core/drops.ts` + job `drops.yml` (3×/day):
  public RSS (Sneaker News, SneakerFiles; Hypebeast answers 202 = antibot → skipped; collectibles blogs
  only where robots.txt allows). Only top collabs or resale ≥ 1.3×. Cards in #releases-sneakers /
  #releases-collectibles. Pending owner: APIFY_TOKEN (StockX/GOAT resale and best sizes), EBAY_APP_ID
  (eBay sold prices), and the go-ahead to copy the ticket format to the community server.
