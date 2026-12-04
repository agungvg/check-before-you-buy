# Consumer Apps — Submission Pack (Long Tail Hackathon)

**Track:** Long Tail: Consumer Apps with Coingecko Data
**Listing:** https://superteam.fun/earn/listing/long-tail-consumer-apps-with-coingecko-data/
**Deadline:** 15 Dec 2026 23:59 UTC (16 Dec 06:59 WIB) · Results: 22 Dec 2026
**Prizes:** 1st $3,000 / 2nd $2,000 / 3rd $1,250 USDC + 1-year CoinGecko API Lite plan; 4th/5th Analyst plan only.

> This is a **standalone project** — a different repo/product from the
> LongTail SOL Screener (AI Agents entry) and the Launchpad Survival Study
> (Analytics entry). It answers a different question (is this token safe
> to buy, right now?) for a different user (someone about to swap) with its
> own app, repo, live deployment and video.

## Copy-paste fields

**Link to Your Submission (live app):**
https://check-before-you-buy-omega.vercel.app/

**Public GitHub repository:**
https://github.com/agungvg/check-before-you-buy

**Project name:**
Check Before You Buy

**One-line pitch:**
Paste a Solana token address, get a plain-language safety verdict in seconds — liquidity, pool age, mint & freeze authority, holder concentration and sell pressure — before you swap.

**Description (consumer-framed):**
Check Before You Buy is a pre-swap token check for Solana. Anyone can paste a token address into a swap and buy in seconds — but nothing on the swap screen tells a normal person whether the token is safe. This app does: paste a Solana token mint address (or tap an example: USDC, BONK, USDT) and it runs 7 transparent checks — top-pool liquidity, pool age, mint authority renounced?, freeze authority disabled?, top-10 holder share, 24h sell pressure, 24h volume — and gives a straight verdict: SAFE (≥75), CAUTION (45–74) or RISKY (<45), with every check shown as pass / warn / fail / not-verified in one plain sentence each, plus the raw numbers, the top pool, recent trades and a GeckoTerminal link. Verified live: BONK scores SAFE 84/100 (mint renounced, freeze disabled, pool 7 months old); USDC scores 44–52/100, CAUTION/RISKY borderline (its mint and freeze authorities are active — normal for a regulated stablecoin, and the app says so in plain language instead of hiding it). Data is live in the browser: CoinGecko onchain (GeckoTerminal) for prices, pools and trades, plus Solana mainnet RPC reading the mint account on-chain for mint/freeze authority. A Python CLI (check.py) runs the same check through the CoinGecko Pro Analyst API, including the token-info security endpoint (mint/freeze authority, honeypot flag, holder top-10 distribution). No wallet, no sign-in, no private keys, no trading — a tool for deciding, not for trading. Unknown data is shown as "not verified", never guessed.

**What role does CoinGecko API play:**
CoinGecko data is core — every number on the page comes from it. The web app uses CoinGecko's onchain public API (api.geckoterminal.com, no key): token price / market cap / FDV, top pools (reserve, 24h volume, 24h buys/sells, price change, pool age), recent trades. The CLI uses the CoinGecko Pro Analyst API (pro-api.coingecko.com): GET /onchain/networks/solana/tokens/{address}/info (mint / freeze authority, honeypot flag, holder top-10 distribution, GT score), token detail, top pool, pool detail, recent trades. The key reaches requests only through the registered connection and is never in the repo.

**How does your project use Solana:**
It analyses Solana onchain data and reads the chain directly: token pools on Solana DEXes (PumpSwap, Raydium, Meteora, Orca, …) discovered through CoinGecko's Solana onchain endpoints, and the mint account read live from Solana mainnet JSON-RPC to verify mint authority and freeze authority on-chain. Read-only — no wallet, no signing, no transaction.

**Team members' X handles:**
@Agv992

**Demo video (≤3 min, YouTube / Loom / X link):**
TODO — Lyso posts demo-video-consumer.mp4 on X himself and pastes the tweet URL here. File: ~/workspace/hackenproof/long-tail/consumer/demo-video-consumer.mp4 (kept out of git; do NOT upload it anywhere without his say-so).
> ⚠️ REDESIGN 2026-12-04: the site was redesigned after this video was recorded (new hero, stat strip, How-it-works, history, copy/share, expandable raw numbers). The video shows the OLD design — re-record it before submitting so the demo matches the live site.

**Tweet Link (optional):**
Same X post as the demo video, once posted.

**Feedback on building with CoinGecko API (optional):**
Building with the CoinGecko API was smooth — the onchain endpoints return everything a pre-swap check needs in a few calls (token, pools, trades), and the Pro token-info endpoint adds exactly the security fields a consumer check needs (mint/freeze authority, honeypot flag, holder distribution). One gotcha worth documenting: the public GeckoTerminal API is rate-limited to 30 calls/min, so a browser app that fires token + pools + trades in parallel can hit 429s under rapid repeated checks — the app surfaces the rate-limit message plainly instead of failing silently.

**Anything Else? (optional):**
—

**Confirmation checkbox:** tick "I confirm that I have reviewed the scope of this track..." at submit time.

## Checklist before submitting

- [ ] Live app shows a real check (verify on https://check-before-you-buy-omega.vercel.app/ — BONK: SAFE 84/100)
- [ ] demo-video-consumer.mp4 recorded (≤3 min) and posted on X by Lyso; URL pasted above
- [ ] README has "How CoinGecko API is used" + "How Solana is used" + screenshots
- [ ] No secrets in repo (grep: no API key; .env.example placeholders only)
- [ ] Lyso has logged in to Superteam with the right account before submitting

## Notes

- The Vercel domain is `check-before-you-buy-omega.vercel.app`, NOT `check-before-you-buy.vercel.app` — that bare name is already taken by an unrelated project (a shopping companion app). Our project's own domain is the `-omega` one; verified 200 with the real app.
- The video (demo-video-consumer.mp4, 1:41.5, 1280×720, English voiceover) was recorded against the live Vercel URL (real interaction footage: BONK chip → verdict → scroll → USDC typed → verdict → mobile view). The two live checks take ~60–70s each through the VM's proxy, so the loading waits are sped up 6× in the edit and the verdict scrolls run at 0.7× — no footage is staged; the verdicts shown are the real ones (BONK SAFE 84, USDC RISKY 44).
