import type {
  OhlcPoint,
  SolanaGasTelemetry,
  SolanaPairConfig,
  SolanaPoolSnapshot,
} from '../types/clmm';

const CG_PUBLIC_BASE = 'https://api.coingecko.com/api/v3';
const CG_PRO_BASE = 'https://pro-api.coingecko.com/api/v3';
const DEFAULT_SOLANA_RPC = 'https://solana-rpc.publicnode.com';

export const SOLANA_LP_PAIRS: SolanaPairConfig[] = [
  {
    id: 'sol-usdc',
    label: 'SOL / USDC',
    baseSymbol: 'SOL',
    quoteSymbol: 'USDC',
    baseCgId: 'solana',
    quoteCgId: null,
    baseMint: 'So11111111111111111111111111111111111111112',
    quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    defaultFeeTierBps: 4, // 0.04% Orca/Raydium major pair tier
    defaultRangePct: 12,
  },
  {
    id: 'jup-usdc',
    label: 'JUP / USDC',
    baseSymbol: 'JUP',
    quoteSymbol: 'USDC',
    baseCgId: 'jupiter-exchange-solana',
    quoteCgId: null,
    baseMint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
    quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    defaultFeeTierBps: 25, // 0.25%
    defaultRangePct: 18,
  },
  {
    id: 'ray-usdc',
    label: 'RAY / USDC',
    baseSymbol: 'RAY',
    quoteSymbol: 'USDC',
    baseCgId: 'raydium',
    quoteCgId: null,
    baseMint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R',
    quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    defaultFeeTierBps: 25,
    defaultRangePct: 20,
  },
  {
    id: 'bonk-sol',
    label: 'BONK / SOL',
    baseSymbol: 'BONK',
    quoteSymbol: 'SOL',
    baseCgId: 'bonk',
    quoteCgId: 'solana',
    baseMint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    quoteMint: 'So11111111111111111111111111111111111111112',
    defaultFeeTierBps: 25,
    defaultRangePct: 22,
  },
  {
    id: 'jto-sol',
    label: 'JTO / SOL',
    baseSymbol: 'JTO',
    quoteSymbol: 'SOL',
    baseCgId: 'jito-governance-token',
    quoteCgId: 'solana',
    baseMint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL',
    quoteMint: 'So11111111111111111111111111111111111111112',
    defaultFeeTierBps: 25,
    defaultRangePct: 18,
  },
  {
    id: 'wif-usdc',
    label: 'WIF / USDC',
    baseSymbol: 'WIF',
    quoteSymbol: 'USDC',
    baseCgId: 'dogwifcoin',
    quoteCgId: null,
    baseMint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
    quoteMint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    defaultFeeTierBps: 25,
    defaultRangePct: 25,
  },
];

let runtimeCgKey = '';
let runtimeCgMode: 'demo' | 'pro' = 'demo';

export function setCoinGeckoKey(key: string, mode: 'demo' | 'pro') {
  runtimeCgKey = key.trim();
  runtimeCgMode = mode;
}

export function getCoinGeckoKey() {
  return { key: runtimeCgKey, mode: runtimeCgMode };
}

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
}

const memCache = new Map<string, CacheEntry<any>>();

async function cgFetchCached<T>(pathAndQuery: string, ttlMs = 300_000): Promise<T> {
  const key = `sr_cg:${runtimeCgMode}:${pathAndQuery}`;
  const now = Date.now();
  const hit = memCache.get(key);
  if (hit && hit.expiresAt > now) return hit.data as T;

  try {
    const raw = sessionStorage.getItem(key);
    if (raw) {
      const parsed: CacheEntry<T> = JSON.parse(raw);
      if (parsed.expiresAt > now) {
        memCache.set(key, parsed);
        return parsed.data;
      }
    }
  } catch {
    // ignore storage errors
  }

  const isPro = Boolean(runtimeCgKey && runtimeCgMode === 'pro');
  const base = isPro ? CG_PRO_BASE : CG_PUBLIC_BASE;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (runtimeCgKey) {
    headers[isPro ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key'] = runtimeCgKey;
  }

  const res = await fetch(`${base}${pathAndQuery}`, { headers });
  if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
  const data = (await res.json()) as T;

  const entry: CacheEntry<T> = { expiresAt: now + ttlMs, data };
  memCache.set(key, entry);
  try {
    sessionStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // ignore quota
  }
  return data;
}

async function fetchSingleCoinOhlc(cgId: string, days: 7 | 14 | 30): Promise<OhlcPoint[]> {
  const raw = await cgFetchCached<number[][]>(
    `/coins/${encodeURIComponent(cgId)}/ohlc?vs_currency=usd&days=${days}`,
    360_000
  );
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r) => Array.isArray(r) && r.length >= 5)
    .map((r) => ({
      timestamp: Number(r[0]),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
    }));
}

export async function fetchPairOhlc(pair: SolanaPairConfig, days: 7 | 14 | 30): Promise<OhlcPoint[]> {
  if (!pair.quoteCgId) {
    return fetchSingleCoinOhlc(pair.baseCgId, days);
  }
  // Cross-pair ratio OHLC (e.g. BONK/SOL or JTO/SOL) computed by aligning base & quote CoinGecko candles
  const [baseCandles, quoteCandles] = await Promise.all([
    fetchSingleCoinOhlc(pair.baseCgId, days),
    fetchSingleCoinOhlc(pair.quoteCgId, days),
  ]);
  if (baseCandles.length === 0 || quoteCandles.length === 0) return baseCandles;

  // Map quote candles by nearest timestamp
  const out: OhlcPoint[] = [];
  for (const bc of baseCandles) {
    let bestQ = quoteCandles[0];
    let bestDiff = Math.abs(bc.timestamp - bestQ.timestamp);
    for (const qc of quoteCandles) {
      const d = Math.abs(bc.timestamp - qc.timestamp);
      if (d < bestDiff) {
        bestDiff = d;
        bestQ = qc;
      }
    }
    if (bestQ.close > 0 && bestQ.open > 0) {
      out.push({
        timestamp: bc.timestamp,
        open: bc.open / bestQ.open,
        high: bc.high / Math.min(bestQ.low, bestQ.close),
        low: bc.low / Math.max(bestQ.high, bestQ.close),
        close: bc.close / bestQ.close,
      });
    }
  }
  return out;
}

export async function fetchSolUsdPrice(): Promise<number> {
  try {
    const res = await cgFetchCached<Record<string, { usd: number }>>(
      '/simple/price?ids=solana&vs_currencies=usd',
      120_000
    );
    return Number(res?.solana?.usd || 58);
  } catch {
    return 58;
  }
}

function prettyDexName(dexId: string): string {
  const d = dexId.toLowerCase();
  if (d.includes('raydium')) return 'Raydium CLMM';
  if (d.includes('orca')) return 'Orca Whirlpools';
  if (d.includes('meteora')) return 'Meteora DLMM';
  if (d.includes('phoenix')) return 'Phoenix';
  return dexId.toUpperCase();
}

export async function fetchSolanaDexPools(pair: SolanaPairConfig): Promise<SolanaPoolSnapshot[]> {
  try {
    const res = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${pair.baseMint}`);
    if (!res.ok) return [];
    const raw: any[] = await res.json();
    if (!Array.isArray(raw)) return [];

    // Filter active Solana pools matching this pair (Raydium, Orca, Meteora)
    const matching = raw.filter((p) => {
      if (p?.chainId !== 'solana') return false;
      const bAddr = p?.baseToken?.address;
      const qAddr = p?.quoteToken?.address;
      const matchesPair =
        (bAddr === pair.baseMint && qAddr === pair.quoteMint) ||
        (bAddr === pair.quoteMint && qAddr === pair.baseMint);
      const hasLiq = Number(p?.liquidity?.usd) > 10_000;
      return matchesPair && hasLiq;
    });

    matching.sort((a, b) => (Number(b?.volume?.h24) || 0) - (Number(a?.volume?.h24) || 0));

    return matching.slice(0, 6).map((p) => {
      const liq = Number(p?.liquidity?.usd || 0);
      const vol = Number(p?.volume?.h24 || 0);
      const turnover = liq > 0 ? vol / liq : 0;
      const dexId = String(p?.dexId || 'solana-dex');
      const estFee =
        pair.baseSymbol === 'SOL' && pair.quoteSymbol === 'USDC'
          ? dexId.includes('orca')
            ? 4
            : 5
          : 25;

      return {
        dexId,
        dexLabel: prettyDexName(dexId),
        pairAddress: String(p?.pairAddress || ''),
        baseSymbol: pair.baseSymbol,
        quoteSymbol: pair.quoteSymbol,
        priceUsd: Number(p?.priceUsd || 0),
        liquidityUsd: liq,
        volume24hUsd: vol,
        turnoverRatio: Number(turnover.toFixed(3)),
        estimatedFeeTierBps: estFee,
        url: String(p?.url || `https://solscan.io/account/${p?.pairAddress}`),
      };
    });
  } catch {
    return [];
  }
}

async function solanaRpc<T = any>(endpoint: string, method: string, params: unknown[] = []): Promise<T> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || `RPC error ${method}`);
  return j.result as T;
}

export async function fetchSolanaGasTelemetry(
  endpoint = DEFAULT_SOLANA_RPC
): Promise<SolanaGasTelemetry> {
  const t0 = performance.now();
  try {
    const [slot, perfSamples, prioFees, solUsd] = await Promise.all([
      solanaRpc<number>(endpoint, 'getSlot', []),
      solanaRpc<any[]>(endpoint, 'getRecentPerformanceSamples', [2]).catch(() => []),
      solanaRpc<any[]>(endpoint, 'getRecentPrioritizationFees', [[]]).catch(() => []),
      fetchSolUsdPrice(),
    ]);

    const latencyMs = Math.round(performance.now() - t0);
    let tps: number | null = null;
    if (Array.isArray(perfSamples) && perfSamples[0]?.numTransactions && perfSamples[0]?.samplePeriodSecs) {
      tps = Math.round(perfSamples[0].numTransactions / perfSamples[0].samplePeriodSecs);
    }

    const fees = Array.isArray(prioFees)
      ? prioFees
          .map((x) => Number(x?.prioritizationFee ?? 0))
          .filter((n) => Number.isFinite(n) && n >= 0)
          .sort((a, b) => a - b)
      : [];

    const medianMicro = fees.length > 0 ? fees[Math.floor(fees.length * 0.5)] : 5_000;
    const p75Micro = fees.length > 0 ? fees[Math.floor(fees.length * 0.75)] : 25_000;

    // Realistic CLMM rebalance = ~350,000 Compute Units (decreaseLiquidity + collect + swap + reopen) + 2 base sigs
    const computeUnits = 350_000;
    const prioLamports = (computeUnits * Math.max(p75Micro, 10_000)) / 1_000_000;
    const totalLamports = 10_000 + prioLamports;
    const txSol = totalLamports / 1e9;

    return {
      slot,
      tps,
      medianPriorityMicroLamports: medianMicro,
      p75PriorityMicroLamports: p75Micro,
      estimatedRebalanceTxSol: txSol,
      estimatedRebalanceTxUsd: txSol * solUsd,
      solUsdPrice: solUsd,
      rpcLatencyMs: latencyMs,
      healthy: true,
    };
  } catch {
    return {
      slot: 0,
      tps: null,
      medianPriorityMicroLamports: 0,
      p75PriorityMicroLamports: 0,
      estimatedRebalanceTxSol: 0.00015,
      estimatedRebalanceTxUsd: 0.01,
      solUsdPrice: 58,
      rpcLatencyMs: Math.round(performance.now() - t0),
      healthy: false,
    };
  }
}
