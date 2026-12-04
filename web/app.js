/* Check Before You Buy — pre-swap token check for Solana.
   Live data, in the browser, no key needed:
   - CoinGecko onchain (GeckoTerminal) public API: token, pools, trades.
   - Solana mainnet JSON-RPC: mint authority, freeze authority.
     (Largest holders are CLI-only — the public RPC blocks that method.)
   No wallet, no signing, no backend.
   Scoring (7 checks, 100 points, SAFE >= 75 / CAUTION 45-74 / RISKY < 45)
   is unchanged — this file only adds presentation: expandable raw numbers,
   recent-check history, copy/share, animated verdict, and a provenance
   panel (checked-at stamp, per-source fetch times, exact endpoints + RPC
   methods used, per-number source lines in every raw panel), plus an
   auto-retry with backoff when CoinGecko rate-limits a fetch (429, or a
   CORS-less 429 that surfaces as "Failed to fetch"). */
"use strict";

const GT = "https://api.geckoterminal.com/api/v2";
// Public Solana RPCs, in order. api.mainnet-beta.solana.com refuses browser
// requests (HTTP 403 "Access forbidden" — it works from curl, not from a
// page), so publicnode is primary and mainnet-beta is the fallback.
const RPCS = ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"];
const CHECK_MAX = [20, 15, 15, 10, 15, 15, 10]; // max points per check, in order
const HIST_KEY = "cbub-history-v1";
const HIST_MAX = 8;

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
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

async function gt(path) {
  const r = await fetch(GT + path, { headers: { Accept: "application/json" } });
  if (r.status === 404) { const e = new Error("not found"); e.code = 404; throw e; }
  if (r.status === 429) { const e = new Error("CoinGecko rate limit — wait a minute and try again"); e.code = 429; throw e; }
  if (!r.ok) throw new Error("CoinGecko request failed (HTTP " + r.status + ")");
  return r.json();
}
// --- CoinGecko rate-limit auto-retry -------------------------------------
// Two checks back-to-back can trip the GeckoTerminal free tier: a 429,
// often WITHOUT CORS headers — so fetch rejects with "Failed to fetch"
// and no status is visible at all. Retry up to 2 times with backoff
// before giving up, and show the countdown in the status line so someone
// clicking twice quickly sees "retrying…" instead of a bare error.
// Never invents a verdict: after the last retry the honest error shows.
const RETRY_BACKOFFS_MS = [20000, 45000];
const FETCHING_MSG = "Fetching live data… token, pools, trades, on-chain authorities.";
let retryTimer = null;
let retryWaitResolve = null;
function stopRetryCountdown() {
  if (retryTimer) { clearInterval(retryTimer); retryTimer = null; }
  if (retryWaitResolve) { const r = retryWaitResolve; retryWaitResolve = null; r(); }
}
function isRetryableGtError(e) {
  if (e && e.code === 429) return true;
  if (e instanceof TypeError) return true; // network failure / CORS-less 429
  if (e && /HTTP 5\d\d/.test(e.message || "")) return true;
  return false;
}
async function waitWithCountdown(seconds) {
  const status = $("status");
  let left = seconds;
  status.textContent = "CoinGecko is rate-limiting, retrying in " + left + "s…";
  await new Promise((resolve) => {
    retryWaitResolve = resolve;
    retryTimer = setInterval(() => {
      left -= 1;
      if (left <= 0) stopRetryCountdown();
      else status.textContent = "CoinGecko is rate-limiting, retrying in " + left + "s…";
    }, 1000);
  });
}
async function withRetry(fn) {
  let lastErr = null;
  for (let attempt = 0; attempt <= RETRY_BACKOFFS_MS.length; attempt++) {
    try {
      stopRetryCountdown();
      const out = await fn();
      if (attempt > 0) $("status").textContent = FETCHING_MSG;
      return out;
    } catch (e) {
      lastErr = e;
      if (!isRetryableGtError(e) || attempt === RETRY_BACKOFFS_MS.length) break;
      await waitWithCountdown(RETRY_BACKOFFS_MS[attempt] / 1000);
    }
  }
  lastErr.rateLimited = true;
  throw lastErr;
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
      lastRpcHost = RPC; // which endpoint actually answered, for the provenance panel
      return j.result.value;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("Solana RPC failed");
}
let lastRpcHost = null; // host that answered the last successful RPC call

// "Dec 4, 2026, 09:24:31 WIB (02:24:31 UTC)" — local time + UTC, for the
// checked-at stamp. Uses the browser's own timezone, never a hardcoded one.
const fmtTime = (d) => {
  const local = d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZoneName: "short" });
  const utc = d.toISOString().slice(0, 19).replace("T", " ") + " UTC";
  return local + " (" + utc + ")";
};
const fmtTimeShort = (d) => d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZoneName: "short" });

// Per-run bookkeeping for the score bar + copy/share (presentation only).
let lastPts = [];
let lastChecksMeta = [];
let lastResult = null;

function checkRow(title, detail, state, pts, raw) {
  const mark = { pass: "✓", warn: "!", fail: "✕", unknown: "?" }[state];
  lastPts.push(parseInt(pts, 10) || 0);
  lastChecksMeta.push({ title, state, pts });
  const rawHtml = raw ? `<div class="raw">${raw}</div>` : "";
  return `<div class="check ${state}" tabindex="0" role="button" aria-expanded="false"><div class="check-main"><div class="mark">${mark}</div>` +
    `<div><div class="t">${title}</div><div class="d">${detail}</div></div>` +
    `<div class="pts">${pts}</div><div class="chev">▾</div></div>${rawHtml}</div>`;
}

/* ---------- recent-check history (localStorage, corrupt-safe) ---------- */
function loadHistory() {
  try {
    const raw = localStorage.getItem(HIST_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((h) => h && typeof h.addr === "string" && typeof h.score === "number"
      && typeof h.symbol === "string" && typeof h.name === "string" && typeof h.verdict === "string");
  } catch (e) {
    try { localStorage.removeItem(HIST_KEY); } catch (_) {}
    return [];
  }
}
function saveHistory(entry) {
  try {
    const list = loadHistory().filter((h) => h.addr !== entry.addr);
    list.unshift(entry);
    localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, HIST_MAX)));
  } catch (e) { /* storage full or unavailable — history is a nice-to-have */ }
}
function verdictClass(score) { return score >= 75 ? "safe" : score >= 45 ? "caution" : "risky"; }
function renderHistory() {
  const card = $("historyCard"), listEl = $("historyList");
  const list = loadHistory();
  if (!list.length) { card.classList.add("hidden"); listEl.innerHTML = ""; return; }
  card.classList.remove("hidden");
  listEl.innerHTML = list.map((h) => {
    const when = new Date(h.ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
    return `<button class="hist-row" type="button" data-addr="${esc(h.addr)}">` +
      `<span><span class="sym">${esc(h.symbol)}</span> <span class="meta">${esc(h.name)} · ${esc(when)}</span></span>` +
      `<span class="score-badge ${verdictClass(h.score)}">${esc(h.verdict)} ${h.score}</span></button>`;
  }).join("");
}
$("clearHistory").addEventListener("click", () => {
  try { localStorage.removeItem(HIST_KEY); } catch (e) {}
  renderHistory();
});
$("historyList").addEventListener("click", (e) => {
  const row = e.target.closest(".hist-row");
  if (!row) return;
  $("addr").value = row.dataset.addr;
  $("go").click();
});

/* ---------- copy / share ---------- */
async function copyText(text, btn, doneLabel) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch (e) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      ok = document.execCommand("copy");
      ta.remove();
    } catch (_) { ok = false; }
  }
  const old = btn.textContent;
  btn.textContent = ok ? doneLabel : "Copy failed — select the text manually";
  setTimeout(() => { btn.textContent = old; }, 2000);
}
$("copyResult").addEventListener("click", (e) => {
  if (!lastResult) return;
  const lines = lastResult.checks.map((c) => {
    const mark = { pass: "✓", warn: "!", fail: "✕", unknown: "?" }[c.state];
    return `${mark} ${c.title} ${c.pts}`;
  });
  const text = `Check Before You Buy — ${lastResult.name} (${lastResult.symbol})\n` +
    `Verdict: ${lastResult.verdict} — ${lastResult.score}/100 (${lastResult.sub})\n` +
    `Checked at: ${lastResult.checkedAt || "unknown"}\n` +
    lines.join("\n") + `\nChecked live: ${lastResult.url}\nNot financial advice.`;
  copyText(text, e.currentTarget, "✓ Copied");
});
$("copyLink").addEventListener("click", (e) => {
  if (!lastResult) return;
  copyText(lastResult.url, e.currentTarget, "✓ Link copied");
});

/* ---------- expandable check rows (event delegation) ---------- */
$("checks").addEventListener("click", (e) => {
  const row = e.target.closest(".check");
  if (!row) return;
  row.classList.toggle("open");
  row.setAttribute("aria-expanded", row.classList.contains("open") ? "true" : "false");
});
$("checks").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const row = e.target.closest(".check");
  if (!row) return;
  e.preventDefault();
  row.classList.toggle("open");
  row.setAttribute("aria-expanded", row.classList.contains("open") ? "true" : "false");
});

function animateScore(score) {
  const ring = $("ringFg");
  const num = $("scoreNum");
  const target = 377 * (1 - score / 100);
  if (reduceMotion) {
    ring.style.strokeDashoffset = String(target);
    num.textContent = score;
    return;
  }
  ring.style.strokeDashoffset = "377";
  num.textContent = "0";
  requestAnimationFrame(() => requestAnimationFrame(() => {
    ring.style.strokeDashoffset = String(target);
  }));
  const t0 = performance.now();
  const tick = (t) => {
    const p = Math.min(1, (t - t0) / 700);
    num.textContent = Math.round(score * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function renderScoreBar() {
  const colors = { pass: "#3ecf6f", warn: "#f5b83d", fail: "#ff5d5d", unknown: "#9aa3b8" };
  $("scoreBar").innerHTML = lastChecksMeta.map((c, i) => {
    const earned = lastPts[i] || 0, max = CHECK_MAX[i] || 0;
    const w = max ? (max / 100) * 100 : 0;
    return `<span class="${earned > 0 ? "earned" : "missed"}" style="width:${w}%;${earned > 0 ? `background:${colors[c.state]};` : "background:rgba(154,163,184,.25);"}" title="${esc(c.title)}: ${earned}/${max} points"></span>`;
  }).join("");
  const counts = { pass: 0, warn: 0, fail: 0, unknown: 0 };
  lastChecksMeta.forEach((c) => { counts[c.state] = (counts[c.state] || 0) + 1; });
  const total = lastPts.reduce((s, n) => s + n, 0);
  $("scoreBarNote").textContent = `${total} of 100 points — ${counts.pass} passed · ${counts.warn} warnings · ${counts.fail} failed${counts.unknown ? ` · ${counts.unknown} not verified` : ""}.`;
}

async function runCheck(addr) {
  const status = $("status"), go = $("go");
  go.disabled = true;
  stopRetryCountdown();
  lastPts = [];
  lastChecksMeta = [];
  lastResult = null;
  $("result").classList.add("hidden");
  status.className = "status";
  status.textContent = FETCHING_MSG;

  try {
    // Provenance: when each source answered, for the "checked at" stamp and
    // the Data sources panel. All times are real fetch times, never invented.
    let gtAt = null, rpcAt = null, tradesAt = null;

    // 1. CoinGecko onchain: token + top pools (in parallel, auto-retried
    // as a pair — a 429 on either one retries both after the backoff).
    const [tok, poolsJson] = await withRetry(() => Promise.all([
      gt("/networks/solana/tokens/" + addr),
      gt("/networks/solana/tokens/" + addr + "/pools?page=1"),
    ]));
    gtAt = new Date();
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
    let mintAuth = undefined, freezeAuth = undefined, holdersTop10 = null, holdersNote = null, supplyNum = 0, largestTop3 = [];
    try {
      const acct = await rpc("getAccountInfo", [addr, { encoding: "jsonParsed" }]);
      const info = acct && acct.data && acct.data.parsed && acct.data.parsed.info;
      if (info) {
        mintAuth = ("mintAuthority" in info) ? info.mintAuthority : undefined;
        freezeAuth = ("freezeAuthority" in info) ? info.freezeAuthority : undefined;
      }
    } catch (e) { holdersNote = "On-chain authority read failed (" + e.message + ")."; }
    // Holder concentration is NOT attempted from the browser: the public
    // RPC blocks getTokenLargestAccounts (HTTP 403 / "Request blocked" on
    // publicnode, HTTP 403 on mainnet-beta — verified 2026-12-04), and
    // every blocked attempt logs a console error even though it is handled.
    // The check stays "not verified" (+7 neutral, never guessed); the CLI
    // reads the real distribution from the CoinGecko Pro API instead.
    holdersNote = (holdersNote ? holdersNote + " " : "") + "The browser does not query holder data — the public RPC blocks getTokenLargestAccounts. Run the CLI check for the full holder breakdown.";
    rpcAt = new Date();

    // 3. Recent trades (top pool)
    let tradesHtml = '<p class="hint">No recent trades found.</p>';
    let tradesShown = 0;
    try {
      const tr = await withRetry(() => gt("/networks/solana/pools/" + poolAddr + "/trades"));
      tradesAt = new Date();
      const list = (tr.data || []).slice(0, 8);
      tradesShown = list.length;
      if (list.length) {
        tradesHtml = list.map((x) => {
          const a = x.attributes;
          const isBuy = a.kind === "buy";
          const priceFrom = parseFloat(a.price_from_in_usd), priceTo = parseFloat(a.price_to_in_usd);
          let usd = null;
          if (a.from_token_address === addr && !isNaN(priceFrom)) usd = parseFloat(a.from_token_amount) * priceFrom;
          else if (!isNaN(priceTo)) usd = parseFloat(a.to_token_amount) * priceTo;
          const when = new Date(a.block_timestamp).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
          const txLink = a.tx_hash ? ` <a class="tx" href="https://solscan.io/tx/${esc(a.tx_hash)}" target="_blank" rel="noopener" title="View transaction on Solscan">↗</a>` : "";
          return `<div class="trade"><span class="${isBuy ? "buy" : "sell"}">${isBuy ? "BUY" : "SELL"}</span><span>${fmtUsd(usd)}${txLink}</span><span class="t">${when}</span></div>`;
        }).join("");
      }
    } catch (e) { tradesHtml = '<p class="hint">Trades could not be loaded (' + esc(e.rateLimited ? "CoinGecko rate-limited this request — wait about a minute and try again" : e.message) + ').</p>'; }

    // 4. Score the 7 checks — thresholds and points UNCHANGED.
    // Shared provenance lines for the expandable raw panels: every number
    // names its source and the time it was fetched.
    const totalReserveAll = parseFloat(t.total_reserve_in_usd || 0);
    const volAll24 = parseFloat((t.volume_usd || {}).h24 || 0);
    const topShare = totalReserveAll > 0 ? (reserve / totalReserveAll) * 100 : null;
    const srcGTPools = `<br><span class="raw-src">Source: GeckoTerminal — GET /networks/solana/tokens/${esc(addr)}/pools (page 1, ${pools.length} pool${pools.length === 1 ? "" : "s"} found), fetched ${fmtTimeShort(gtAt)}.</span>`;
    const srcGTTok = `<br><span class="raw-src">Source: GeckoTerminal — GET /networks/solana/tokens/${esc(addr)}, fetched ${fmtTimeShort(gtAt)}.</span>`;
    const srcRPCAcct = lastRpcHost
      ? `<br><span class="raw-src">Source: Solana RPC getAccountInfo via ${esc(lastRpcHost)}, read ${fmtTimeShort(rpcAt)}.</span>`
      : `<br><span class="raw-src">Source: Solana RPC getAccountInfo — no endpoint answered.</span>`;
    const srcRPCHolders = lastRpcHost
      ? `<br><span class="raw-src">Source: Solana RPC getTokenLargestAccounts via ${esc(lastRpcHost)}, read ${fmtTimeShort(rpcAt)}.</span>`
      : `<br><span class="raw-src">Source: Solana RPC getTokenLargestAccounts — no endpoint answered.</span>`;
    let score = 0;
    const rows = [];
    const poolDate = new Date(pa.pool_created_at).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
    // 1 liquidity
    const liqCtx = (topShare !== null ? ` This pool is ${topShare.toFixed(1)}% of ${fmtUsd(totalReserveAll)} total reserve across ${pools.length} pool${pools.length === 1 ? "" : "s"}.` : "");
    if (reserve >= 100000) { score += 20; rows.push(checkRow("Liquidity looks deep", "Top pool holds " + fmtUsd(reserve) + " — a sale is unlikely to move the price much.", "pass", "+20", "<b>Raw:</b> top-pool reserve " + fmtUsd(reserve) + " · full points at ≥ $100,000 · partial at ≥ $10,000." + liqCtx + srcGTPools)); }
    else if (reserve >= 10000) { score += 10; rows.push(checkRow("Liquidity is thin", "Top pool holds only " + fmtUsd(reserve) + ". Even a modest sale can move the price a lot.", "warn", "+10", "<b>Raw:</b> top-pool reserve " + fmtUsd(reserve) + " · full points at ≥ $100,000 · partial at ≥ $10,000." + liqCtx + srcGTPools)); }
    else rows.push(checkRow("Liquidity is very low", "Top pool holds just " + fmtUsd(reserve) + ". This token is hard to sell without a big price drop.", "fail", "+0", "<b>Raw:</b> top-pool reserve " + fmtUsd(reserve) + " · full points at ≥ $100,000 · partial at ≥ $10,000." + liqCtx + srcGTPools));
    // 2 pool age
    const ageCtx = " Pool: " + esc(pa.name || poolAddr) + " (" + shortAddr(poolAddr) + ").";
    if (poolAgeDays > 90) { score += 15; rows.push(checkRow("Pool has been around a while", "Top pool created " + timeAgo(pa.pool_created_at) + " — it survived more than 3 months.", "pass", "+15", "<b>Raw:</b> top pool created " + poolDate + " (" + timeAgo(pa.pool_created_at) + ") · full points after 90 days · partial after 7 days." + ageCtx + srcGTPools)); }
    else if (poolAgeDays >= 7) { score += 7; rows.push(checkRow("Pool is still young", "Top pool created " + timeAgo(pa.pool_created_at) + ". New pools carry more risk.", "warn", "+7", "<b>Raw:</b> top pool created " + poolDate + " (" + timeAgo(pa.pool_created_at) + ") · full points after 90 days · partial after 7 days." + ageCtx + srcGTPools)); }
    else rows.push(checkRow("Pool is brand new", "Top pool created " + timeAgo(pa.pool_created_at) + ". Most new pools die within a week.", "fail", "+0", "<b>Raw:</b> top pool created " + poolDate + " (" + timeAgo(pa.pool_created_at) + ") · full points after 90 days · partial after 7 days." + ageCtx + srcGTPools));
    // 3 mint authority
    if (mintAuth === undefined) rows.push(checkRow("Mint authority: could not verify", "The on-chain mint account could not be read. Treat this as unknown, not as safe.", "unknown", "+7", "<b>Raw:</b> getAccountInfo did not return the mint account — the public RPC may be rate-limiting. The CLI check reads it via the CoinGecko Pro API." + srcRPCAcct)), score += 7;
    else if (!mintAuth) { score += 15; rows.push(checkRow("No one can mint more tokens", "Mint authority is renounced on-chain — the supply cannot be inflated.", "pass", "+15", "<b>Raw:</b> mint authority: none (renounced) · read on-chain from the mint account." + srcRPCAcct)); }
    else rows.push(checkRow("Someone can still mint more tokens", "Mint authority is active (" + shortAddr(mintAuth) + "). New tokens can be created, diluting holders.", "fail", "+0", "<b>Raw:</b> mint authority: " + esc(mintAuth) + " · this key can create new tokens." + srcRPCAcct));
    // 4 freeze authority
    if (freezeAuth === undefined) rows.push(checkRow("Freeze authority: could not verify", "The on-chain mint account could not be read.", "unknown", "+5", "<b>Raw:</b> getAccountInfo did not return the mint account — the public RPC may be rate-limiting." + srcRPCAcct)), score += 5;
    else if (!freezeAuth) { score += 10; rows.push(checkRow("No one can freeze your tokens", "Freeze authority is disabled on-chain.", "pass", "+10", "<b>Raw:</b> freeze authority: none (disabled) · read on-chain from the mint account." + srcRPCAcct)); }
    else rows.push(checkRow("Someone can freeze tokens", "Freeze authority is active (" + shortAddr(freezeAuth) + "). The holder of that key can freeze accounts. Normal for regulated stablecoins — a red flag for a memecoin.", "warn", "+0", "<b>Raw:</b> freeze authority: " + esc(freezeAuth) + " · active freeze keys are normal for regulated stablecoins, a red flag for a memecoin." + srcRPCAcct));
    // 5 holders
    const top3Html = largestTop3.length
      ? "<br><b>Largest holders:</b> " + largestTop3.map((h, i) => (i + 1) + ") " + shortAddr(h.addr) + " — " + fmtNum(h.amt) + " (" + h.pct.toFixed(1) + "%)").join(" · ")
      : "";
    if (holdersTop10 === null) { score += 7; rows.push(checkRow("Holder concentration: not verified", holdersNote || "The public RPC did not return holder data. The CLI check reads it from the CoinGecko Pro API.", "unknown", "+7", "<b>Raw:</b> getTokenLargestAccounts is blocked on the public RPC (HTTP 403 / 'Request blocked', verified 2026-12-04), so the browser does not attempt it — no holder data, marked not verified, never guessed.")); }
    else if (holdersTop10 < 30) { score += 15; rows.push(checkRow("Holdings are spread out", "Top 10 holders own " + holdersTop10.toFixed(1) + "% of supply — no small group can dump on everyone.", "pass", "+15", "<b>Raw:</b> top 10 holders own " + holdersTop10.toFixed(1) + "% of " + fmtNum(supplyNum) + " total supply · full points below 30% · partial below 50%." + top3Html + srcRPCHolders)); }
    else if (holdersTop10 <= 50) { score += 7; rows.push(checkRow("Holdings are fairly concentrated", "Top 10 holders own " + holdersTop10.toFixed(1) + "% of supply. A few wallets selling could hurt the price.", "warn", "+7", "<b>Raw:</b> top 10 holders own " + holdersTop10.toFixed(1) + "% of " + fmtNum(supplyNum) + " total supply · full points below 30% · partial below 50%." + top3Html + srcRPCHolders)); }
    else rows.push(checkRow("Holdings are very concentrated", "Top 10 holders own " + holdersTop10.toFixed(1) + "% of supply. A small group controls most of the token.", "fail", "+0", "<b>Raw:</b> top 10 holders own " + holdersTop10.toFixed(1) + "% of " + fmtNum(supplyNum) + " total supply · full points below 30% · partial below 50%." + top3Html + srcRPCHolders));
    // 6 sell pressure
    const buys = tx24.buys || 0, sells = tx24.sells || 0;
    const ratio = buys > 0 ? (sells / buys).toFixed(2) + "×" : "–";
    if (buys + sells === 0) { score += 7; rows.push(checkRow("No trades in the last 24h", "Nobody bought or sold in the top pool in 24h — this token is quiet, maybe dead.", "unknown", "+7", "<b>Raw:</b> top pool, last 24h: 0 buys / 0 sells." + srcGTPools)); }
    else if (sells <= buys) { score += 15; rows.push(checkRow("Buyers outnumber sellers", buys + " buys vs " + sells + " sells in the last 24h.", "pass", "+15", "<b>Raw:</b> top pool, last 24h: " + buys + " buys / " + sells + " sells · sell/buy ratio " + ratio + " · full points when sells ≤ buys." + srcGTPools)); }
    else if (sells <= 2 * buys) { score += 7; rows.push(checkRow("More sellers than buyers", sells + " sells vs " + buys + " buys in the last 24h — selling pressure is building.", "warn", "+7", "<b>Raw:</b> top pool, last 24h: " + buys + " buys / " + sells + " sells · sell/buy ratio " + ratio + " · full points when sells ≤ buys." + srcGTPools)); }
    else rows.push(checkRow("Heavy selling", sells + " sells vs " + buys + " buys in the last 24h — sellers dominate.", "fail", "+0", "<b>Raw:</b> top pool, last 24h: " + buys + " buys / " + sells + " sells · sell/buy ratio " + ratio + " · full points when sells ≤ buys." + srcGTPools));
    // 7 volume
    if (vol24 >= 10000) { score += 10; rows.push(checkRow("Trading is active", "24h volume in the top pool is " + fmtUsd(vol24) + ".", "pass", "+10", "<b>Raw:</b> top-pool 24h volume " + fmtUsd(vol24) + " · all pools combined " + fmtUsd(volAll24) + " in 24h · full points at ≥ $10,000 · partial at ≥ $1,000." + srcGTPools)); }
    else if (vol24 >= 1000) { score += 5; rows.push(checkRow("Trading is slow", "24h volume in the top pool is only " + fmtUsd(vol24) + ".", "warn", "+5", "<b>Raw:</b> top-pool 24h volume " + fmtUsd(vol24) + " · all pools combined " + fmtUsd(volAll24) + " in 24h · full points at ≥ $10,000 · partial at ≥ $1,000." + srcGTPools)); }
    else rows.push(checkRow("Almost no trading", "24h volume in the top pool is just " + fmtUsd(vol24) + ". Hard to buy or sell at a fair price.", "fail", "+0", "<b>Raw:</b> top-pool 24h volume " + fmtUsd(vol24) + " · all pools combined " + fmtUsd(volAll24) + " in 24h · full points at ≥ $10,000 · partial at ≥ $1,000." + srcGTPools));

    // 5. Render
    const verdict = score >= 75 ? ["SAFE", "Looks OK", "v-safe", "#3ecf6f", "Nothing in these 7 checks looks bad. That is not a guarantee — but there is no hard flag here."]
      : score >= 45 ? ["CAUTION", "Proceed carefully", "v-caution", "#f5b83d", "Something here deserves a second look before you buy. Read the flagged checks below."]
      : ["RISKY", "Better to skip this one", "v-risky", "#ff5d5d", "At least one hard flag. Do not buy on a promise — check the flagged rows first."];
    $("verdictCard").className = "card verdict " + verdict[2];
    $("verdictBadge").textContent = verdict[0] + " · " + score + "/100";
    $("verdictWord").textContent = verdict[0] + " — " + verdict[1];
    $("verdictWhy").textContent = verdict[4];
    $("ringFg").style.stroke = verdict[3];

    const img = $("tokenImg");
    // Only reveal the logo once it has actually loaded: coin-images is
    // slow through some proxies, and a half-loaded <img> renders as a
    // blank dark circle. Error (or a never-arriving image) stays hidden.
    img.onload = () => { img.style.display = ""; };
    img.onerror = () => { img.style.display = "none"; };
    if (t.image_url) { img.style.display = "none"; img.src = t.image_url; if (img.complete && img.naturalWidth > 0) img.style.display = ""; } else { img.removeAttribute("src"); img.style.display = "none"; }
    img.alt = (t.symbol || "") + " logo";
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
    renderScoreBar();
    const checkedAt = new Date();
    const gtTokenUrl = "https://www.geckoterminal.com/solana/tokens/" + addr;
    $("checkedAt").textContent = "Checked " + fmtTime(checkedAt) + " — live data, fetched in your browser at check time.";
    $("tokenGtLink").href = gtTokenUrl;
    $("tokenPoolsLink").href = gtTokenUrl;
    $("factsAt").textContent = "fetched " + fmtTimeShort(gtAt);
    $("poolAt").textContent = "fetched " + fmtTimeShort(gtAt);
    $("tradesAt").textContent = tradesAt ? "fetched " + fmtTimeShort(tradesAt) : "could not be loaded";
    $("pName").textContent = pa.name || poolAddr;
    $("pAddr").textContent = poolAddr;
    $("pAge").textContent = poolDate + " (" + timeAgo(pa.pool_created_at) + ")";
    $("pReserve").textContent = fmtUsd(reserve);
    $("pVol").textContent = fmtUsd(vol24);
    $("pTx").textContent = buys + " buys / " + sells + " sells";
    $("pChg").textContent = fmtPct(chg24);
    const gl = $("gtLink");
    gl.href = "https://www.geckoterminal.com/solana/pools/" + poolAddr;
    gl.textContent = "Open " + (pa.name || "this pool") + " on GeckoTerminal ↗";
    $("trades").innerHTML = tradesHtml;

    // Data sources panel — the exact calls behind every number above.
    $("dsCheckedAt").textContent = fmtTime(checkedAt);
    $("dsPools").textContent = pools.length + " pools (top = largest reserve: " + (pa.name || shortAddr(poolAddr)) + ")";
    $("dsTrades").textContent = tradesShown + " latest trades in the top pool";
    $("dsRpc").textContent = lastRpcHost || "none answered — authority reads failed";
    $("dsEndpoints").textContent =
      "GET api.geckoterminal.com/api/v2/networks/solana/tokens/" + addr + "\n" +
      "  token — price, market cap, FDV, 24h volume, total reserve · fetched " + fmtTimeShort(gtAt) + "\n" +
      "GET api.geckoterminal.com/api/v2/networks/solana/tokens/" + addr + "/pools?page=1\n" +
      "  pools — reserve, 24h volume, 24h buys/sells, price change, pool age · " + pools.length + " pools\n" +
      "GET api.geckoterminal.com/api/v2/networks/solana/pools/" + poolAddr + "/trades\n" +
      "  trades — latest trades in the top pool" + (tradesAt ? " · fetched " + fmtTimeShort(tradesAt) : " · failed to load") + "\n" +
      "Solana JSON-RPC getAccountInfo(" + addr + ") — mint + freeze authority\n" +
      "  " + (lastRpcHost || "no endpoint answered") + (rpcAt ? " · read " + fmtTimeShort(rpcAt) : "") + "\n" +
      "Solana JSON-RPC getTokenLargestAccounts(" + addr + ") — top-10 holder share\n" +
      "  not attempted in the browser — the public RPC blocks this method (HTTP 403 / 'Request blocked'); run the CLI check for the CoinGecko Pro holder breakdown";

    lastResult = {
      addr, name: t.name || "Unknown token", symbol: t.symbol || "?",
      score, verdict: verdict[0], sub: verdict[1],
      checks: lastChecksMeta.slice(),
      url: location.origin + location.pathname + "?token=" + addr,
      checkedAt: fmtTime(checkedAt),
    };
    saveHistory({ addr, name: lastResult.name, symbol: lastResult.symbol, score, verdict: verdict[0], ts: Date.now() });
    renderHistory();

    $("result").classList.remove("hidden");
    status.className = "status ok";
    status.textContent = "Checked " + fmtTimeShort(checkedAt) + " — live data from CoinGecko + Solana.";
    animateScore(score);
    $("result").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    stopRetryCountdown();
    status.className = "status err";
    if (e.code === 404) status.textContent = "Token not found on CoinGecko. Check the address — it must be a Solana token mint address.";
    else if (e.rateLimited) status.textContent = "CoinGecko rate-limited this check — wait about a minute and try again.";
    else status.textContent = "Could not check this token: " + e.message;
  } finally {
    stopRetryCountdown();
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

renderHistory();
