#!/usr/bin/env python3
"""Pre-swap token check (CLI) — same 7 checks as the web app, via the
CoinGecko Pro Analyst API.

Usage:
  python3 check.py <solana-token-address>
  python3 check.py EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v

The API key reaches requests only as a surrogate through the registered
custom.coingecko connection; it is never in this file, in args, or in logs.
Requires COINGECKO_API_KEY only as a concept — the helper handles auth.
Set up: cp .env.example .env (the helper reads the registered connection,
no real key is ever written to .env).

Endpoints used (all pro-api.coingecko.com, Analyst plan):
  GET /onchain/networks/solana/tokens/{address}/info   (security: mint /
      freeze authority, honeypot flag, holder top-10 distribution, GT score)
  GET /onchain/networks/solana/tokens/{address}        (price, FDV, reserve,
      top pools)
  GET /onchain/networks/solana/pools/{pool}            (reserve, volume,
      24h buys/sells, price change, pool age)
  GET /onchain/networks/solana/pools/{pool}/trades     (recent trades)
"""
import json
import re
import sys
from datetime import datetime, timezone

sys.path.insert(0, "/home/hatch/workspace/custom-connectors/custom.coingecko/bin")
from coingecko import call  # noqa: E402

BASE58 = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")


def usd(n):
    try:
        n = float(n)
    except (TypeError, ValueError):
        return "-"
    if n >= 1e9:
        return f"${n / 1e9:.2f}B"
    if n >= 1e6:
        return f"${n / 1e6:.2f}M"
    if n >= 1e3:
        return f"${n / 1e3:.1f}K"
    return f"${n:.2f}"


def check(addr):
    info = call(f"/onchain/networks/solana/tokens/{addr}/info")["data"]["attributes"]
    tok_full = call(f"/onchain/networks/solana/tokens/{addr}")["data"]
    tok = tok_full["attributes"]
    top_pools = tok_full["relationships"]["top_pools"]["data"]
    pool_id = top_pools[0]["id"].split("_", 1)[1]
    pool = call(f"/onchain/networks/solana/pools/{pool_id}")["data"]["attributes"]
    try:
        trades = call(f"/onchain/networks/solana/pools/{pool_id}/trades")["data"][:5]
    except Exception:
        trades = []

    reserve = float(pool.get("reserve_in_usd") or 0)
    vol24 = float((pool.get("volume_usd") or {}).get("h24") or 0)
    tx24 = (pool.get("transactions") or {}).get("h24") or {}
    buys, sells = int(tx24.get("buys") or 0), int(tx24.get("sells") or 0)
    created = pool.get("pool_created_at")
    age_days = (datetime.now(timezone.utc) - datetime.fromisoformat(created.replace("Z", "+00:00"))).days if created else -1
    top10 = info.get("holders", {}).get("distribution_percentage", {}).get("top_10")
    top10 = float(top10) if top10 is not None else None

    score, rows = 0, []

    def row(title, detail, state, pts):
        rows.append((title, detail, state, pts))

    if reserve >= 100000:
        score += 20; row("Liquidity looks deep", f"Top pool holds {usd(reserve)}.", "PASS", "+20")
    elif reserve >= 10000:
        score += 10; row("Liquidity is thin", f"Top pool holds only {usd(reserve)}.", "WARN", "+10")
    else:
        row("Liquidity is very low", f"Top pool holds just {usd(reserve)}.", "FAIL", "+0")

    if age_days > 90:
        score += 15; row("Pool has been around a while", f"Top pool created {created[:10]} ({age_days} days ago).", "PASS", "+15")
    elif age_days >= 7:
        score += 7; row("Pool is still young", f"Top pool created {created[:10]} ({age_days} days ago).", "WARN", "+7")
    else:
        row("Pool is brand new", f"Top pool created {created[:10]} ({age_days} days ago).", "FAIL", "+0")

    mint = info.get("mint_authority")
    if mint == "no":
        score += 15; row("No one can mint more tokens", "Mint authority renounced (CoinGecko Pro token info).", "PASS", "+15")
    elif mint == "yes":
        row("Someone can still mint more tokens", "Mint authority is active — supply can be inflated.", "FAIL", "+0")
    else:
        score += 7; row("Mint authority: unknown", "CoinGecko reports no mint-authority data for this token.", "UNKNOWN", "+7")

    freeze = info.get("freeze_authority")
    if freeze == "no":
        score += 10; row("No one can freeze your tokens", "Freeze authority disabled.", "PASS", "+10")
    elif freeze == "yes":
        row("Someone can freeze tokens", "Freeze authority active — normal for regulated stablecoins, a red flag for a memecoin.", "WARN", "+0")
    else:
        score += 5; row("Freeze authority: unknown", "No freeze-authority data reported.", "UNKNOWN", "+5")

    if top10 is None:
        score += 7; row("Holder concentration: not verified", "No holder distribution reported.", "UNKNOWN", "+7")
    elif top10 < 30:
        score += 15; row("Holdings are spread out", f"Top 10 holders own {top10:.1f}% of supply.", "PASS", "+15")
    elif top10 <= 50:
        score += 7; row("Holdings are fairly concentrated", f"Top 10 holders own {top10:.1f}% of supply.", "WARN", "+7")
    else:
        row("Holdings are very concentrated", f"Top 10 holders own {top10:.1f}% of supply.", "FAIL", "+0")

    if buys + sells == 0:
        score += 7; row("No trades in the last 24h", "Nobody traded in the top pool in 24h.", "UNKNOWN", "+7")
    elif sells <= buys:
        score += 15; row("Buyers outnumber sellers", f"{buys} buys vs {sells} sells in 24h.", "PASS", "+15")
    elif sells <= 2 * buys:
        score += 7; row("More sellers than buyers", f"{sells} sells vs {buys} buys in 24h.", "WARN", "+7")
    else:
        row("Heavy selling", f"{sells} sells vs {buys} buys in 24h.", "FAIL", "+0")

    if vol24 >= 10000:
        score += 10; row("Trading is active", f"24h volume {usd(vol24)}.", "PASS", "+10")
    elif vol24 >= 1000:
        score += 5; row("Trading is slow", f"24h volume only {usd(vol24)}.", "WARN", "+5")
    else:
        row("Almost no trading", f"24h volume just {usd(vol24)}.", "FAIL", "+0")

    verdict = "SAFE" if score >= 75 else "CAUTION" if score >= 45 else "RISKY"
    print(f"\n{tok.get('name')} ({tok.get('symbol')}) — {addr}")
    print(f"Price {usd(tok.get('price_usd'))}  |  Market cap {usd(tok.get('market_cap_usd'))}  |  FDV {usd(tok.get('fdv_usd'))}")
    print(f"Top pool: {pool.get('name')} ({pool_id})  |  GT score {info.get('gt_score')}  |  Honeypot: {info.get('is_honeypot')}")
    print(f"\nVERDICT: {verdict}  —  {score}/100\n")
    for title, detail, state, pts in rows:
        print(f"  [{state:7}] {pts:>4}  {title}\n          {detail}")
    if trades:
        print("\nRecent trades (top pool):")
        for tr in trades:
            a = tr["attributes"]
            kind = a.get("kind", "?").upper()
            val = None
            if a.get("from_token_address") == addr:
                val = float(a.get("from_token_amount") or 0) * float(a.get("price_from_in_usd") or 0)
            else:
                val = float(a.get("to_token_amount") or 0) * float(a.get("price_to_in_usd") or 0)
            print(f"  {kind:4} {usd(val):>12}  {a.get('block_timestamp', '')[:19]}Z")
    print("\nNot financial advice. A SAFE verdict means no hard flag in these 7 checks.")
    return score


def main(argv):
    if len(argv) != 2 or not BASE58.match(argv[1]):
        print("usage: python3 check.py <solana-token-address>", file=sys.stderr)
        return 2
    try:
        check(argv[1])
    except Exception as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
