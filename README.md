# SolRange — Solana Concentrated Liquidity (CLMM) Backtester & Impermanent Loss Planner

**Live App:** [https://alimozafari.github.io/solrange/](https://alimozafari.github.io/solrange/)  
**Repository:** [https://github.com/alimozafari/solrange](https://github.com/alimozafari/solrange)  
*Historical OHLC and price data provided by [CoinGecko API](https://www.coingecko.com/en/api).*

---

## Why SolRange?
Liquidity Providers (LPs) on Solana CLMMs (**Raydium CLMM**, **Orca Whirlpools**, **Meteora DLMM**) routinely get lured by headline APR numbers without seeing:
- How often their narrow `[P_min, P_max]` band actually stayed **in-range** over real 30-day volatility
- Whether collected **fee income** truly beat **Impermanent Loss (IL)** compared to simply HODLing the same initial token mix
- What happens to their inventory (`100% Base` vs `100% Quote`) under a `-30%` or `-50%` crash, and how many days of fees it takes to break even on a Solana rebalance transaction

**SolRange** answers **"Are the numbers right, and is the risk handled?"** using textbook concentrated-liquidity equations verified by automated unit tests (`npm test`), replayed across real **CoinGecko 30-day OHLC candles**, live Solana DEX pool turnover, and live Solana Mainnet priority fees.

---

## Screenshots

### 1. SOL / USDC 30-Day Backtest: Active Fee Band, LP vs. HODL Equity Curve & Risk Guardrails
![SOL/USDC 30-Day CLMM Backtest](docs/screenshots/01_sol_usdc_backtest.png)

### 2. Live Raydium / Orca / Meteora Pool Comparison & Downside Stress-Test Matrix
![Pool Comparison & Stress Test Matrix](docs/screenshots/02_pools_and_stress_matrix.png)

### 3. Cross-Pair Ratio Backtest (BONK / SOL) & Tight-Range Out-of-Range Risk Warning
![BONK/SOL Cross-Pair Tight Range Backtest](docs/screenshots/03_bonk_sol_tight_risk.png)

---

## How CoinGecko API Is Used

CoinGecko REST API v3 powers the entire historical pricing and cross-pair backtesting engine (`src/services/marketData.ts`):
- **`GET /api/v3/coins/{id}/ohlc?vs_currency=usd&days={7|14|30}`:** Supplies real historical OHLC candles for `SOL`, `JUP`, `RAY`, `BONK`, `JTO`, and `WIF`. For non-USD Solana pairs (`BONK/SOL`, `JTO/SOL`), SolRange timestamp-aligns both CoinGecko OHLC feeds to synthesize exact historical cross-pair ratio candles.
- **`GET /api/v3/simple/price?ids=solana&vs_currencies=usd`:** Prices live Solana Mainnet rebalance gas telemetry in USD.
- Includes multi-tier `memory + sessionStorage` TTL caching, optional runtime Demo (`x-cg-demo-api-key`) or Analyst/Pro (`x-cg-pro-api-key`) key support (zero keys committed), and visible CoinGecko attribution wherever market data is displayed.

---

## How Solana Is Used

- **Live Solana Mainnet Priority Fee & Execution Telemetry (`@solana/web3.js` / JSON-RPC):** Queries `getSlot`, `getRecentPerformanceSamples`, and `getRecentPrioritizationFees` against Solana Mainnet-Beta (`https://solana-rpc.publicnode.com`) to compute live P75 priority fees (`µLamports/CU`) and estimate real CLMM rebalance transaction gas + swap friction break-even days.
- **Live Solana CLMM Pool Discovery:** Fetches active **Raydium CLMM**, **Orca Whirlpools**, and **Meteora DLMM** pools for each Solana pair (`TVL`, `24h Volume`, `Vol/TVL Turnover`) so LPs can simulate the exact same price range across competing Solana venues side-by-side.

---

## Auditable CLMM Math (`src/services/clmmMath.ts` & `npm test`)

All liquidity, inventory, and Impermanent Loss calculations implement exact concentrated liquidity formulas:
- Initial liquidity: `L = V0 / (2 * sqrt(P0) - P0 / sqrt(Pb) - sqrt(Pa))`
- Capital efficiency vs full-range v2: `M = 1 / (1 - sqrt(Pa / Pb))` (capped at `12x` with a conservative `0.65x` active-LP competition haircut so headline fee APRs are never artificially inflated)
- Fees accrue strictly on the fraction of each CoinGecko OHLC candle `[low, high]` overlapping `[P_min, P_max]`

Run the mathematical invariant test suite anytime:
```bash
npm test
```

---

## Run Locally (Judge Quickstart)

```bash
git clone https://github.com/alimozafari/solrange.git
cd solrange
npm install
cp .env.example .env   # optional — works out of the box with zero API keys
npm test               # verifies all 5 CLMM mathematical invariants
npm run dev            # opens http://localhost:5174/
```
