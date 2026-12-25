/*
 * METHOD · the heart of your agent: what it does with the data.
 * This implementation calculates the wallet’s net USD value change over
 * the last 30 days, 90 days, and since the first transaction. It also
 * compares the wallet’s performance to the Fear & Greed index and
 * produces a concise report. Added: 30‑day price trend based on 20‑ and 50‑period
 * simple moving averages.
 */
import { fetchData } from "./data.js";
import { render, type Findings } from "./report.js";

/** Find the price closest to a given timestamp in a sorted price array */
function findClosestPrice(
  prices: { timestamp: number; priceUsd: number }[],
  ts: number
) {
  if (!prices.length) return null;
  let lo = 0;
  let hi = prices.length - 1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const midTs = prices[mid].timestamp;
    if (midTs === ts) return prices[mid];
    if (midTs < ts) lo = mid + 1;
    else hi = mid - 1;
  }
  // lo is the first price after ts, hi is before
  if (lo >= prices.length) return prices[hi];
  if (hi < 0) return prices[lo];
  const before = prices[hi];
  const after = prices[lo];
  return Math.abs(ts - before.timestamp) <= Math.abs(after.timestamp - ts)
    ? before
    : after;
}

/** Convert a token amount (string) to USD using the price history */
function amountToUsd(
  token: string,
  amountStr: string,
  ts: number,
  prices: Record<string, { timestamp: number; priceUsd: number }[]>
) {
  const priceArr = prices[token];
  if (!priceArr || !priceArr.length) return 0;
  const priceObj = findClosestPrice(priceArr, ts);
  if (!priceObj) return 0;
  const decimals = token === "0x0000000000000000000000000000000000000000" ? 18 : 18; // assume 18 for simplicity
  const amount = Number(amountStr) / Math.pow(10, decimals);
  return amount * priceObj.priceUsd;
}

/** Calculate net USD change over a period defined by a start timestamp */
function netChange(
  transactions: any[],
  startTs: number,
  prices: Record<string, { timestamp: number; priceUsd: number }[]>
) {
  let inflow = 0;
  let outflow = 0;
  for (const tx of transactions) {
    if (tx.timestamp < startTs) continue;
    const usd = amountToUsd(tx.token, tx.amount, tx.timestamp, prices);
    if (tx.to.toLowerCase() === tx.wallet.toLowerCase()) inflow += usd;
    else if (tx.from.toLowerCase() === tx.wallet.toLowerCase()) outflow += usd;
  }
  return { inflow, outflow, net: inflow - outflow };
}

/** Simple moving average for a series of price points */
function simpleMovingAverage(
  prices: { timestamp: number; priceUsd: number }[],
  period: number
) {
  if (prices.length < period) return null;
  const sum = prices
    .slice(-period)
    .reduce((acc, p) => acc + p.priceUsd, 0);
  return sum / period;
}

/** Determine 30‑day trend using 20‑ and 50‑period SMAs */
function trend30d(
  priceHistory: { timestamp: number; priceUsd: number }[]
) {
  // Ensure the array is sorted oldest → newest (fetchData provides this)
  const sma20 = simpleMovingAverage(priceHistory, 20);
  const sma50 = simpleMovingAverage(priceHistory, 50);
  if (sma20 === null || sma50 === null) return "insufficient data";
  if (sma20 > sma50) return "uptrend";
  if (sma20 < sma50) return "downtrend";
  return "sideways";
}

export async function run(request: string): Promise<string> {
  const data = await fetchData(request);
  const wallet = data.wallet;
  const txs = data.transactions.map((t) => ({ ...t, wallet }));

  const now = Math.floor(Date.now() / 1000);
  const periods = {
    "30 days": now - 30 * 24 * 60 * 60,
    "90 days": now - 90 * 24 * 60 * 60,
    inception: Math.min(...txs.map((t) => t.timestamp)),
  };

  const results: Record<
    string,
    { inflow: number; outflow: number; net: number }
  > = {};
  for (const [name, start] of Object.entries(periods)) {
    results[name] = netChange(txs, start, data.prices);
  }

  const fng = data.fearGreed;
  const points = [
    `Net USD change over 30 days: ${results["30 days"].net.toFixed(2)} USD`,
    `Net USD change over 90 days: ${results["90 days"].net.toFixed(2)} USD`,
    `Net USD change since inception: ${results["inception"].net.toFixed(2)} USD`,
    `Fear & Greed index: ${fng.value} (${fng.classification})`,
  ];

  // Add 30‑day trend information
  const btcPriceHistory = data.prices["BTC"] || [];
  const trend = trend30d(btcPriceHistory);
  points.push(`30‑day BTC trend (20/50 SMA): ${trend}`);

  const evidence = [
    `Inflow 30d: ${results["30 days"].inflow.toFixed(2)} USD`,
    `Outflow 30d: ${results["30 days"].outflow.toFixed(2)} USD`,
    `Inflow 90d: ${results["90 days"].inflow.toFixed(2)} USD`,
    `Outflow 90d: ${results["90 days"].outflow.toFixed(2)} USD`,
  ];

  const findings: Findings = {
    title: `Wallet performance for ${wallet}`,
    points,
    evidence,
    data,
  };
  return render(findings);
}
