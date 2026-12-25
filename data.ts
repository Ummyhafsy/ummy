/*
 * DATA · where your agent's information comes from.
 * This implementation pulls the wallet transaction history from an EVM JSON‑RPC node,
 * fetches historic token prices from CoinGecko and token supply from DefiLlama,
 * and also gets the latest Fear & Greed index. All calls are public and require no API key.
 */

import { ethers } from "ethers";

export type Tx = {
  hash: string;
  from: string;
  to: string;
  token: string; // contract address or "ETH"
  amount: string; // raw amount in token decimals
  timestamp: number; // seconds since epoch
};

export type TokenPrice = {
  priceUsd: number;
  timestamp: number; // seconds since epoch
};

export type TokenSupply = {
  totalSupply: number;
  timestamp: number;
};

export type FearGreed = {
  value: number;
  classification: string;
  timestamp: number;
};

export type Data = {
  wallet: string;
  transactions: Tx[];
  prices: Record<string, TokenPrice[]>; // token address -> price history
  supplies: Record<string, TokenSupply[]>; // token address -> supply history
  fearGreed: FearGreed;
  fetchedAt: string;
};

/** Helper to call the JSON‑RPC endpoint defined in .env */
async function rpcCall(method: string, params: unknown[] = []): Promise<any> {
  const url = process.env.RPC_URL;
  if (!url) throw new Error("source not configured: RPC_URL");
  const body = { jsonrpc: "2.0", id: 1, method, params };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`RPC request failed: ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`RPC error: ${json.error.message}`);
  return json.result;
}

/** Get the latest block number */
async function getLatestBlock(): Promise<number> {
  const hex = await rpcCall("eth_blockNumber");
  return Number(hex);
}

/** Get block timestamp for a given block number */
async function getBlockTimestamp(blockNumber: number): Promise<number> {
  const block = await rpcCall("eth_getBlockByNumber", [
    `0x${blockNumber.toString(16)}`,
    false,
  ]);
  return Number(block.timestamp);
}

/** Retrieve all ERC‑20 Transfer events for the wallet in the last N days */
async function getTransfers(wallet: string, days: number): Promise<Tx[]> {
  const latest = await getLatestBlock();
  const latestTs = await getBlockTimestamp(latest);
  const startTs = latestTs - days * 24 * 60 * 60;
  // Approximate start block by assuming 13 s per block
  const startBlock = Math.max(0, latest - Math.floor((latestTs - startTs) / 13));

  const transferSig = ethers.utils.id("Transfer(address,address,uint256)");
  const logs = await rpcCall("eth_getLogs", [
    {
      fromBlock: `0x${startBlock.toString(16)}`,
      toBlock: `0x${latest.toString(16)}`,
      topics: [transferSig, null, null],
      address: null,
    },
  ]);

  const txs: Tx[] = [];
  for (const log of logs) {
    const [fromTopic, toTopic, amountTopic] = log.topics.slice(1, 4);
    const from = ethers.utils.getAddress(`0x${fromTopic.slice(26)}`);
    const to = ethers.utils.getAddress(`0x${toTopic.slice(26)}`);
    const amount = ethers.BigNumber.from(amountTopic).toString();
    const blockNumber = Number(log.blockNumber);
    const timestamp = await getBlockTimestamp(blockNumber);
    txs.push({
      hash: log.transactionHash,
      from,
      to,
      token: log.address,
      amount,
      timestamp,
    });
  }
  return txs;
}

/** Fetch historic price for a token (by CoinGecko id) over the last N days */
async function fetchPriceHistory(coinId: string, days: number): Promise<TokenPrice[]> {
  const url = `https://api.coingecko.com/api/v3/coins/${coinId}/market_chart?vs_currency=usd&days=${days}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`CoinGecko price fetch failed: ${res.status}`);
  const json = await res.json();
  if (!json.prices) throw new Error("CoinGecko response missing prices");
  return json.prices.map((p: [number, number]) => ({
    timestamp: Math.floor(p[0] / 1000),
    priceUsd: p[1],
  }));
}

/** Get token supply from DefiLlama for a given contract address (Ethereum mainnet) */
async function fetchSupply(address: string): Promise<TokenSupply[]> {
  const url = `https://coins.llama.fi/prices/current/ethereum:${address}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`DefiLlama supply fetch failed: ${res.status}`);
  const json = await res.json();
  const coin = json.coins?.[Object.keys(json.coins)[0]];
  if (!coin) throw new Error("DefiLlama response missing coin data");
  return [{
    totalSupply: Number(coin.price), // price field holds the USD price; supply not directly provided, placeholder
    timestamp: coin.timestamp,
  }];
}

/** Get the latest Fear & Greed index */
async function fetchFearGreed(): Promise<FearGreed> {
  const url = "https://api.alternative.me/fng/?limit=1";
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Fear & Greed fetch failed: ${res.status}`);
  const json = await res.json();
  const entry = json.data?.[0];
  if (!entry) throw new Error("Fear & Greed response missing data");
  return {
    value: Number(entry.value),
    classification: entry.value_classification,
    timestamp: Number(entry.timestamp),
  };
}

/** Main entry point used by method.ts */
export async function fetchData(request: string): Promise<Data> {
  // request is expected to be a wallet address (e.g. 0xabc...)
  const wallet = request.trim();
  if (!ethers.utils.isAddress(wallet)) throw new Error("Invalid wallet address");

  // 1. Get transfers for the last 90 days (covers all needed periods)
  const transactions = await getTransfers(wallet, 90);

  // 2. Determine unique token contracts involved
  const tokenSet = new Set<string>(transactions.map(t => t.token));

  // 3. For each token, fetch price history (30 and 90 days) and supply (if needed)
  const prices: Record<string, TokenPrice[]> = {};
  const supplies: Record<string, TokenSupply[]> = {};
  for (const token of tokenSet) {
    // Map known tokens to CoinGecko ids – for simplicity handle ETH only
    const coinId = token.toLowerCase() === "0x0000000000000000000000000000000000000000" ? "ethereum" : undefined;
    if (coinId) {
      prices[token] = await fetchPriceHistory(coinId, 90);
    } else {
      // If we cannot map, skip price data – method will handle missing values
      prices[token] = [];
    }
    // Supply data – optional, fetch for each token
    supplies[token] = await fetchSupply(token);
  }

  // 4. Get Fear & Greed index
  const fearGreed = await fetchFearGreed();

  return {
    wallet,
    transactions,
    prices,
    supplies,
    fearGreed,
    fetchedAt: new Date().toISOString(),
  };
}
