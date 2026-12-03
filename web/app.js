/* Check Before You Buy — pre-swap token check for Solana.
   Live data, in the browser, no key needed:
   - CoinGecko onchain (GeckoTerminal) public API: token, pools, trades.
   - Solana mainnet JSON-RPC: mint authority, freeze authority, largest holders.
   No wallet, no signing, no backend. */
"use strict";

const GT = "https://api.geckoterminal.com/api/v2";
// Public Solana RPCs, in order. api.mainnet-beta.solana.com refuses browser
// requests (HTTP 403 "Access forbidden" — it works from curl, not from a
// page), so publicnode is primary and mainnet-beta is the fallback.
const RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];

const $ = (id) => document.getElementById(id);
const fmtUsd = (n) => {
  if (n === null || n === undefined || isNaN(n)) return "–";
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  return "$" + n.toFixed(2);
};
const fmtNum = (n) => (n === null || n === undefined || isNaN(n) ? "–" : Number(n).toLocaleString("en-US"));
const fmtPct = (n) => (n === null || n === undefined || isNaN(n) ? "–" : (n > 0 ? "+" : "") + n.toFixed(1) + "%");
const fmtPrice = (n) => {
  if (n === null || n === undefined || isNaN(n)) return "–";
  if (n >= 1) return "$" + n.toFixed(4);
  return "$" + n.toPrecision(4);
};
const timeAgo = (iso) => {
  const d = (Date.now() - new Date(iso).getTime()) / 86400000;
  if (d < 1) return Math.max(1, Math.round(d * 24)) + "h ago";
  if (d < 30) return Math.round(d) + " days ago";
  if (d < 365) return Math.round(d / 30) + " months ago";
  return (d / 365).toFixed(1) + " years ago";
};
const shortAddr = (a) => a.slice(0, 6) + "…" + a.slice(-4);

async function gt(path) {
  const r = await fetch(GT + path, { headers: { Accept: "application/json" } });
  if (r.status === 404) { const e = new Error("not found"); e.code = 404; throw e; }
  if (r.status === 429) { const e = new Error("CoinGecko rate limit — wait a minute and try again"); e.code = 429; throw e; }
  if (!r.ok) throw new Error("CoinGecko request failed (HTTP " + r.status + ")");
  return r.json();
}
async function rpc(method, params) {
  let lastErr = null;
  for (const RPC of RPCS) {
    try {
      const r = await fetch(RPC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      if (!r.ok) throw new Error("Solana RPC failed (HTTP " + r.status + ")");
      const j = await r.json();
      if (j.error) { const e = new Error(j.error.message || "RPC error"); e.code = j.error.code; throw e; }
      return j.result.value;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("Solana RPC failed");
}

function checkRow(title, detail, state, pts) {
  const mark = { pass: "✓", warn: "!", fail: "✕", unknown: "?" }[state];
  return `<div class="check ${state}"><div class="mark">${mark}</div>` +
    `<div><div class="t">${title}</div><div class="d">${detail}</div></div>` +
    `<div class="pts">${pts}</div></div>`;
}

async function runCheck(addr) {
  const status = $("status"), go = $("go");
  go.disabled = true;
  $("result").classList.add("hidden");
  status.className = "status";
  status.textContent = "Fetching live data… token, pools, trades, on-chain authorities.";

  try {
    // 1. CoinGecko onchain: token + top pools (in parallel)
    const [tok, poolsJson] = await Promise.all([
      gt("/networks/solana/tokens/" + addr),
      gt("/networks/solana/tokens/" + addr + "/pools?page=1"),
    ]);
    const t = tok.data.attributes;
    const pools = poolsJson.data || [];
    if (!pools.length) throw new Error("No pools found for this token yet — it may be too new to trade.");

    // Top pool = largest reserve
    let top = pools[0];
    for (const p of pools) {
      if (parseFloat(p.attributes.reserve_in_usd || 0) > parseFloat(top.attributes.reserve_in_usd || 0)) top = p;
    }
    const pa = top.attributes;
    const poolAddr = pa.address;
    const reserve = parseFloat(pa.reserve_in_usd || 0);
    const vol24 = parseFloat((pa.volume_usd || {}).h24 || 0);
    const tx24 = (pa.transactions || {}).h24 || { buys: 0, sells: 0 };
    const chg24 = parseFloat(((pa.price_change_percentage || {}).h24) || 0);
    const poolAgeDays = (Date.now() - new Date(pa.pool_created_at).getTime()) / 86400000;

    // 2. Solana RPC: mint authority + freeze authority (on-chain truth)
    // undefined = could not be read; null = renounced/disabled on-chain.
    let mintAuth = undefined, freezeAuth = undefined, holdersTop10 = null, holdersNote = null;
    try {
      const acct = await rpc("getAccountInfo", [addr, { encoding: "jsonParsed" }]);
      const info = acct && acct.data && acct.data.parsed && acct.data.parsed.info;
      if (info) {
        mintAuth = ("mintAuthority" in info) ? info.mintAuthority : undefined;
        freezeAuth = ("freezeAuthority" in info) ? info.freezeAuthority : undefined;
      }
    } catch (e) { holdersNote = "On-chain authority read failed (" + e.message + ")."; }
    try {
      const largest = await rpc("getTokenLargestAccounts", [addr]);
      const supply = parseFloat(t.normalized_total_supply || t.total_supply || 0);
      if (largest && largest.length && supply > 0) {
        const top10 = largest.slice(0, 10).reduce((s, h) => s + parseFloat(h.uiAmount || 0), 0);
        holdersTop10 = (top10 / supply) * 100;
      }
    } catch (e) { holdersNote = (holdersNote ? holdersNote + " " : "") + "Holder list refused by the public RPC (rate limit) — run the CLI check for the full holder breakdown."; }

    // 3. Recent trades (top pool)
    let tradesHtml = '<p class="hint">No recent trades found.</p>';
    try {
      const tr = await gt("/networks/solana/pools/" + poolAddr + "/trades");
      const list = (tr.data || []).slice(0, 8);
      if (list.length) {
        tradesHtml = list.map((x) => {
          const a = x.attributes;
          const isBuy = a.kind === "buy";
          let usd = null;
          if (a.from_token_address === addr) usd = parseFloat(a.from_token_amount) * parseFloat(a.price_from_in_usd || 0);
          else usd = parseFloat(a.to_token_amount) * parseFloat(a.price_to_in_usd || 0);
          const when = new Date(a.block_timestamp).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
          return `<div class="trade"><span class="${isBuy ? "buy" : "sell"}">${isBuy ? "BUY" : "SELL"}</span><span>${fmtUsd(usd)}</span><span class="t">${when}</span></div>`;
        }).join("");
      }
    } catch (e) { tradesHtml = '<p class="hint">Trades could not be loaded (' + e.message + ').</p>'; }

    // 4. Score the 7 checks
    let score = 0;
    const rows = [];
    // 1 liquidity
    if (reserve >= 100000) { score += 20; rows.push(checkRow("Liquidity looks deep", "Top pool holds " + fmtUsd(reserve) + " — a sale is unlikely to move the price much.", "pass", "+20")); }
    else if (reserve >= 10000) { score += 10; rows.push(checkRow("Liquidity is thin", "Top pool holds only " + fmtUsd(reserve) + ". Even a modest sale can move the price a lot.", "warn", "+10")); }
    else rows.push(checkRow("Liquidity is very low", "Top pool holds just " + fmtUsd(reserve) + ". This token is hard to sell without a big price drop.", "fail", "+0"));
    // 2 pool age
    if (poolAgeDays > 90) { score += 15; rows.push(checkRow("Pool has been around a while", "Top pool created " + timeAgo(pa.pool_created_at) + " — it survived more than 3 months.", "pass", "+15")); }
    else if (poolAgeDays >= 7) { score += 7; rows.push(checkRow("Pool is still young", "Top pool created " + timeAgo(pa.pool_created_at) + ". New pools carry more risk.", "warn", "+7")); }
    else rows.push(checkRow("Pool is brand new", "Top pool created " + timeAgo(pa.pool_created_at) + ". Most new pools die within a week.", "fail", "+0"));
    // 3 mint authority
    if (mintAuth === undefined) rows.push(checkRow("Mint authority: could not verify", "The on-chain mint account could not be read. Treat this as unknown, not as safe.", "unknown", "+7")), score += 7;
    else if (!mintAuth) { score += 15; rows.push(checkRow("No one can mint more tokens", "Mint authority is renounced on-chain — the supply cannot be inflated.", "pass", "+15")); }
    else rows.push(checkRow("Someone can still mint more tokens", "Mint authority is active (" + shortAddr(mintAuth) + "). New tokens can be created, diluting holders.", "fail", "+0"));
    // 4 freeze authority
    if (freezeAuth === undefined) rows.push(checkRow("Freeze authority: could not verify", "The on-chain mint account could not be read.", "unknown", "+5")), score += 5;
    else if (!freezeAuth) { score += 10; rows.push(checkRow("No one can freeze your tokens", "Freeze authority is disabled on-chain.", "pass", "+10")); }
    else rows.push(checkRow("Someone can freeze tokens", "Freeze authority is active (" + shortAddr(freezeAuth) + "). The holder of that key can freeze accounts. Normal for regulated stablecoins — a red flag for a memecoin.", "warn", "+0"));
    // 5 holders
    if (holdersTop10 === null) { score += 7; rows.push(checkRow("Holder concentration: not verified", (holdersNote || "The public RPC did not return holder data.") + " The CLI check reads it from the CoinGecko Pro API.", "unknown", "+7")); }
    else if (holdersTop10 < 30) { score += 15; rows.push(checkRow("Holdings are spread out", "Top 10 holders own " + holdersTop10.toFixed(1) + "% of supply — no small group can dump on everyone.", "pass", "+15")); }
    else if (holdersTop10 <= 50) { score += 7; rows.push(checkRow("Holdings are fairly concentrated", "Top 10 holders own " + holdersTop10.toFixed(1) + "% of supply. A few wallets selling could hurt the price.", "warn", "+7")); }
    else rows.push(checkRow("Holdings are very concentrated", "Top 10 holders own " + holdersTop10.toFixed(1) + "% of supply. A small group controls most of the token.", "fail", "+0"));
    // 6 sell pressure
    const buys = tx24.buys || 0, sells = tx24.sells || 0;
    if (buys + sells === 0) { score += 7; rows.push(checkRow("No trades in the last 24h", "Nobody bought or sold in the top pool in 24h — this token is quiet, maybe dead.", "unknown", "+7")); }
    else if (sells <= buys) { score += 15; rows.push(checkRow("Buyers outnumber sellers", buys + " buys vs " + sells + " sells in the last 24h.", "pass", "+15")); }
    else if (sells <= 2 * buys) { score += 7; rows.push(checkRow("More sellers than buyers", sells + " sells vs " + buys + " buys in the last 24h — selling pressure is building.", "warn", "+7")); }
    else rows.push(checkRow("Heavy selling", sells + " sells vs " + buys + " buys in the last 24h — sellers dominate.", "fail", "+0"));
    // 7 volume
    if (vol24 >= 10000) { score += 10; rows.push(checkRow("Trading is active", "24h volume in the top pool is " + fmtUsd(vol24) + ".", "pass", "+10")); }
    else if (vol24 >= 1000) { score += 5; rows.push(checkRow("Trading is slow", "24h volume in the top pool is only " + fmtUsd(vol24) + ".", "warn", "+5")); }
    else rows.push(checkRow("Almost no trading", "24h volume in the top pool is just " + fmtUsd(vol24) + ". Hard to buy or sell at a fair price.", "fail", "+0"));

    // 5. Render
    const verdict = score >= 75 ? ["SAFE", "Looks OK", "v-safe", "#3ecf6f", "Nothing in these 7 checks looks bad. That is not a guarantee — but there is no hard flag here."]
      : score >= 45 ? ["CAUTION", "Proceed carefully", "v-caution", "#f5b83d", "Something here deserves a second look before you buy. Read the flagged checks below."]
      : ["RISKY", "Better to skip this one", "v-risky", "#ff5d5d", "At least one hard flag. Do not buy on a promise — check the flagged rows first."];
    $("verdictCard").className = "card verdict " + verdict[2];
    $("verdictWord").textContent = verdict[0] + " — " + verdict[1];
    $("verdictWhy").textContent = verdict[4];
    $("scoreNum").textContent = score;
    $("ringFg").style.stroke = verdict[3];
    $("ringFg").style.strokeDashoffset = String(289 * (1 - score / 100));

    $("tokenImg").src = t.image_url || "";
    $("tokenImg").alt = (t.symbol || "") + " logo";
    $("tokenName").textContent = t.name || "Unknown token";
    $("tokenSymbol").textContent = t.symbol || "?";
    $("tokenAddr").textContent = addr;
    $("fPrice").textContent = fmtPrice(parseFloat(t.price_usd));
    $("fMcap").textContent = fmtUsd(parseFloat(t.market_cap_usd));
    $("fFdv").textContent = fmtUsd(parseFloat(t.fdv_usd));
    $("fVol").textContent = fmtUsd(parseFloat((t.volume_usd || {}).h24));
    $("fReserve").textContent = fmtUsd(parseFloat(t.total_reserve_in_usd));
    $("fPool").textContent = pa.name || poolAddr;

    $("checks").innerHTML = rows.join("");
    $("pName").textContent = pa.name || poolAddr;
    $("pAge").textContent = new Date(pa.pool_created_at).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" }) + " (" + timeAgo(pa.pool_created_at) + ")";
    $("pReserve").textContent = fmtUsd(reserve);
    $("pVol").textContent = fmtUsd(vol24);
    $("pTx").textContent = buys + " buys / " + sells + " sells";
    $("pChg").textContent = fmtPct(chg24);
    const gl = $("gtLink");
    gl.href = "https://www.geckoterminal.com/solana/pools/" + poolAddr;
    gl.textContent = "Open " + (pa.name || "this pool") + " on GeckoTerminal ↗";
    $("trades").innerHTML = tradesHtml;

    $("result").classList.remove("hidden");
    status.textContent = "Checked just now — live data from CoinGecko + Solana.";
    $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    status.className = "status err";
    if (e.code === 404) status.textContent = "Token not found on CoinGecko. Check the address — it must be a Solana token mint address.";
    else status.textContent = "Could not check this token: " + e.message;
  } finally {
    go.disabled = false;
  }
}

function isAddress(s) {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
}

$("go").addEventListener("click", () => {
  const addr = $("addr").value.trim();
  if (!isAddress(addr)) {
    $("status").className = "status err";
    $("status").textContent = "That does not look like a Solana token address (base58, 32–44 characters).";
    return;
  }
  history.replaceState(null, "", "?token=" + addr);
  runCheck(addr);
});
$("addr").addEventListener("keydown", (e) => { if (e.key === "Enter") $("go").click(); });
document.querySelectorAll(".chip").forEach((c) => c.addEventListener("click", () => {
  $("addr").value = c.dataset.addr;
  $("go").click();
}));

// Deep link: ?token=<address>&auto=1 — used for demos and screenshots.
const q = new URLSearchParams(location.search);
if (q.get("token") && isAddress(q.get("token"))) {
  $("addr").value = q.get("token");
  runCheck(q.get("token"));
}
