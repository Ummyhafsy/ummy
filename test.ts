/*
 * TEST · runs your method on real example wallet addresses, without Elyra.
 * Run it with: npm test
 * This script calls the main `run` function with a few realistic wallet
 * addresses and prints the Markdown report returned by the agent.
 * Add or replace addresses below to try other wallets.
 */
import { run } from "./method.js";

// Example wallet addresses – replace with any address you want to analyse.
const examples = [
  // A well‑known DeFi whale address (example only, not guaranteed to have activity)
  "0x742d35Cc6634C0532925a3b844Bc454e4438f44e",
  // A typical user wallet with mixed ERC‑20 activity
  "0x5Aeda56215b167893e80B4fE645BA6d5Bab767DE",
  // A fresh address (likely little history, useful for edge case testing)
  "0x000000000000000000000000000000000000dead",
];

for (const wallet of examples) {
  console.log(`\n=== Report for wallet ${wallet} ===\n`);
  try {
    const result = await run(wallet);
    console.log(result);
  } catch (e) {
    console.error(`Error processing ${wallet}:`, e);
  }
}
