# Pre-Swap Token Check — Scope Note

Built 2026-12-03 for the Long Tail hackathon, **Consumer Apps** track.
Standalone project — separate repo/product from the LongTail SOL Screener
(AI Agents entry) and the Launchpad Survival Study (Analytics entry).

## Idea (track idea #1)
**Pre-swap token check.** Paste a Solana token address and get, in plain
language, whether it looks safe to buy — before you swap. The listing's
lens: "could someone new to crypto use it without help?" So: one input,
one button, one verdict, every check explained in one sentence.

## What the app does
1. User pastes a Solana token mint address (or taps an example: USDC, BONK, WIF).
2. The app fetches, live, in the browser:
   - **CoinGecko onchain (GeckoTerminal) data** — token price, market cap,
     FDV, top pools (reserve, 24h volume, 24h buys/sells, price change),
     pool age, recent trades.
   - **Solana RPC, on-chain** — the mint account's mint authority and
     freeze authority, read directly from the chain. Holder concentration
     is NOT attempted in the browser (the public RPC blocks
     `getTokenLargestAccounts` — HTTP 403 / "Request blocked" — and each
     blocked attempt logs a console error, so the call was removed
     2026-12-04); the check stays "not verified" and the CLI covers it
     via the Pro API.
3. It scores 7 transparent checks (100 points total) and shows a verdict:
   **SAFE (≥75) / CAUTION (45–74) / RISKY (<45)**, with each check as a
   pass / warn / fail row in plain English, plus the raw numbers and a
   GeckoTerminal link. The result carries a "checked at" timestamp, every
   number names its source and fetch time, and a Data sources panel lists
   the exact CoinGecko endpoints and Solana RPC methods used — the same
   provenance standard as the LongTail Backtester.
4. A Python CLI (`check.py`) does the same check server-side through the
   CoinGecko **Pro Analyst API** (token info security endpoint: mint /
   freeze authority, honeypot flag, holder top-10 distribution, GT score)
   for judges who run it from the README.

## The 7 checks (all shown on the page with their thresholds)
| # | Check | Pass | Warn | Fail |
|---|-------|------|------|------|
| 1 | Top-pool liquidity (reserve) | ≥ $100k (+20) | $10k–100k (+10) | < $10k (0) |
| 2 | Pool age (top pool created) | > 90 days (+15) | 7–90 days (+7) | < 7 days (0) |
| 3 | Mint authority renounced | renounced (+15) | — | still active (0) |
| 4 | Freeze authority | none (+10) | — | active (0) |
| 5 | Top-10 holder share | < 30% (+15) | 30–50% (+7) | > 50% (0) |
| 6 | Sell pressure (24h sells vs buys) | sells ≤ buys (+15) | ≤ 2× buys (+7) | > 2× buys (0) |
| 7 | 24h volume (top pool) | ≥ $10k (+10) | $1k–10k (+5) | < $1k (0) |

Unknown data (e.g. holder call rate-limited) scores neutral (+7) and is
labelled "not verified" — never invented, never counted as a pass.

## What it cannot do
- **Not a guarantee.** A SAFE verdict means "nothing in these 7 checks
  looks bad" — it cannot prove a token is honest. A RISKY verdict means
  "at least one hard flag" — not proof of a scam.
- **No trading, no wallet, no swap.** Read-only check; it never asks for a
  private key, never signs, never swaps. (That is deliberate: the track
  asks for something people use to decide, not a trading bot.)
- **No holder data in the browser** — the public RPC blocks
  `getTokenLargestAccounts`, so the browser does not attempt it and the
  check is always "not verified" there (the CLI covers it via the Pro
  API's holder distribution).
- **One token at a time**, top pool only. Multi-pool aggregation is out of
  scope for this build.
- **USDC scores CAUTION/RISKY borderline (44–52), on purpose.** Its mint
  and freeze authorities are active (normal for a regulated stablecoin —
  the issuer can mint and freeze). The app explains that in plain language
  instead of hiding it. The exact score moves with the live 24h buy/sell
  balance of its largest-reserve pool.

## Data sources
- Browser: `api.geckoterminal.com` (CoinGecko onchain public API, no key)
  + Solana JSON-RPC (no key): `solana-rpc.publicnode.com` primary,
  `api.mainnet-beta.solana.com` fallback. Verified 2026-12-03: mainnet-beta
  refuses browser requests (HTTP 403) but publicnode answers getAccountInfo
  fine; `getTokenLargestAccounts` is BLOCKED on publicnode's free tier
  (JSON-RPC -32602 "Request blocked", later HTTP 403 — verified again
  2026-12-04) and 403 on mainnet-beta, so the browser does not call it at
  all — holder concentration there is always "not verified", and the
  attempt was removed 2026-12-04 because each blocked call logged a
  console error. The CLI covers holders via the Pro API.
- CLI: `pro-api.coingecko.com` (Analyst plan, key via the registered
  `custom.coingecko` connector only — never in the repo, never in a file).
- No other API. No backend server: the live app is a static site.
