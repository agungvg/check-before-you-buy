# Check Before You Buy

**Paste a Solana token address. Get a plain-language safety check before you swap.**

A consumer web app built for the Long Tail hackathon (CoinGecko API × Superteam), **Consumer Apps** track. Standalone project — separate repo/product from the LongTail SOL Screener (AI Agents entry) and the Launchpad Survival Study (Analytics entry).

**Live demo:** https://check-before-you-buy-omega.vercel.app/
**Demo video:** `demo-video-consumer.mp4` (in the workdir, kept out of git — Lyso posts it on X himself; see `SUBMISSION.md`).

## The problem

Anyone can paste a token address into a swap and buy in seconds — but nothing in the swap screen tells a normal person whether the token is safe: can someone mint more of it? Can your tokens be frozen? Do ten wallets own half the supply? Is anyone actually trading it? This app answers those questions in plain English, in one screen, before you buy.

## What it does

1. Paste a Solana token mint address (or tap an example: USDC, BONK, USDT).
2. The app fetches live data in your browser and scores **7 transparent checks** (100 points):
   - Top-pool liquidity (reserve)
   - Pool age (top pool created)
   - Mint authority renounced?
   - Freeze authority disabled?
   - Top-10 holder share
   - Sell pressure (24h sells vs buys)
   - 24h volume
3. Verdict: **SAFE (≥75) / CAUTION (45–74) / RISKY (<45)**, with every check shown as pass / warn / fail / not-verified, plus the raw numbers, the top pool, recent trades, and a GeckoTerminal link. Tap any check to see the raw numbers behind it. Copy the verdict as text, or copy a link to the check, and your recent checks are saved in the browser (localStorage only) so you can re-run one with a tap. Every result is stamped with its check time, every number names its source and fetch time, and a Data sources panel lists the exact CoinGecko endpoints and Solana RPC methods used.

Verified live 2026-12-04: **BONK — SAFE 92/100** in the redesign audit (score moves with live data — the 2026-12-03 run was 84/100); **USDC — CAUTION 56/100** this run, RISKY 44/100 in an earlier run (mint and freeze authorities active — normal for a regulated stablecoin, and the app says so in plain language instead of hiding it; the exact score moves with the live 24h buy/sell balance and with whether the public RPC answers the authority read).

## How CoinGecko API is used

CoinGecko data is core — every number on the page comes from it:

- **Web app (live, in the browser):** CoinGecko's onchain public API (`api.geckoterminal.com`, no key needed) — token price / market cap / FDV, top pools (reserve, 24h volume, 24h buys/sells, price change, pool age), recent trades.
- **CLI (`check.py`):** the CoinGecko **Pro Analyst API** (`pro-api.coingecko.com`) — `GET /onchain/networks/solana/tokens/{address}/info` (mint / freeze authority, honeypot flag, holder top-10 distribution, GT score), token detail, top pool, pool detail, recent trades. The key reaches requests only through the registered `custom.coingecko` connection; it is never in the repo, in args, or in logs.

## How Solana is used

The app analyses Solana onchain data and reads the chain directly:

- Token pools on Solana DEXes (PumpSwap, Raydium, Meteora, Orca, …) discovered through CoinGecko's Solana onchain endpoints.
- The mint account is read live from Solana mainnet JSON-RPC (`solana-rpc.publicnode.com`, fallback `api.mainnet-beta.solana.com`) to verify mint authority and freeze authority on-chain — not from a third-party label. Read-only: no wallet, no signing, no transaction, no trading.

## Setup

```bash
# 1. View the app (static site, no build step)
python3 -m http.server --directory web 8000
# open http://localhost:8000/

# 2. Run the same check from the CLI (CoinGecko Pro API)
cp .env.example .env   # no real key is ever written here; auth comes from the registered connection
python3 check.py EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
```

## Deploy

Static site, root directory `web`:

```bash
cd web && vercel --prod
```

## Screenshots

- `docs/screenshots/desktop-home.png` — the check screen
- `docs/screenshots/desktop-bonk.png` — BONK verdict: SAFE 84/100
- `docs/screenshots/desktop-usdc.png` — USDC verdict: CAUTION 52/100
- `docs/screenshots/mobile.png` — mobile layout

## Attribution

Data: [CoinGecko](https://www.coingecko.com/) Onchain API (GeckoTerminal). Pool links go to [GeckoTerminal](https://www.geckoterminal.com/solana). Solana data: Solana mainnet JSON-RPC.

## What it is not

No trading, no wallet, no swap, no price predictions. A SAFE verdict means "nothing in these 7 checks looks bad" — it cannot prove a token is honest. A RISKY verdict means at least one hard flag — not proof of a scam. Not financial advice.

Known limits, stated on the page too: the public Solana RPC blocks the `getTokenLargestAccounts` method, so the browser does not attempt it and holder concentration is "not verified" there (the CLI reads it from the CoinGecko Pro API instead); the top pool is the largest-reserve pool on the first page of pools; the public GeckoTerminal API is rate-limited (30 calls/min), so heavy use may ask you to wait a minute.
