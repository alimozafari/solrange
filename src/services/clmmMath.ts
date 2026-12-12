import type {
  ClmmBacktestResult,
  ClmmEquityPoint,
  OhlcPoint,
  StressScenarioRow,
} from '../types/clmm';

// Conservative active-liquidity share factor (accounts for competing in-range JIT/pro LPs on Solana CLMMs)
export const ACTIVE_COMPETITION_HAIRCUT = 0.65;
// Cap theoretical capital-efficiency multiplier so ultra-tight ±1% bands never display unrealistic APRs
export const MAX_EFFICIENCY_CAP = 12;

export interface ClmmInitState {
  L: number;
  x0: number;
  y0: number;
  baseSharePct: number;
  quoteSharePct: number;
  capitalEfficiencyX: number;
}

/**
 * Computes exact Uniswap v3 / Orca Whirlpools / Raydium CLMM liquidity L
 * and initial token quantities (x0 base, y0 quote) for a deposit V0 at price P0 in [Pa, Pb].
 */
export function computeClmmInitialPosition(
  depositUsd: number,
  p0: number,
  pa: number,
  pb: number
): ClmmInitState {
  if (depositUsd <= 0 || p0 <= 0 || pa <= 0 || pb <= pa) {
    throw new Error('Invalid CLMM position bounds or deposit.');
  }

  const sqrtPa = Math.sqrt(pa);
  const sqrtPb = Math.sqrt(pb);

  let L = 0;
  let x0 = 0;
  let y0 = 0;

  if (p0 <= pa) {
    // 100% base token
    x0 = depositUsd / p0;
    y0 = 0;
    L = x0 / (1 / sqrtPa - 1 / sqrtPb);
  } else if (p0 >= pb) {
    // 100% quote token
    x0 = 0;
    y0 = depositUsd;
    L = y0 / (sqrtPb - sqrtPa);
  } else {
    const sqrtP0 = Math.sqrt(p0);
    const denom = 2 * sqrtP0 - p0 / sqrtPb - sqrtPa;
    L = depositUsd / denom;
    x0 = L * (1 / sqrtP0 - 1 / sqrtPb);
    y0 = L * (sqrtP0 - sqrtPa);
  }

  const baseVal = x0 * p0;
  const quoteVal = y0;
  const total = baseVal + quoteVal || 1;

  // Capital efficiency multiplier relative to full-range constant-product AMM: M = 1 / (1 - sqrt(Pa/Pb))
  const rawMult = 1 / Math.max(1e-6, 1 - Math.sqrt(pa / pb));

  return {
    L,
    x0,
    y0,
    baseSharePct: (baseVal / total) * 100,
    quoteSharePct: (quoteVal / total) * 100,
    capitalEfficiencyX: Number(rawMult.toFixed(2)),
  };
}

/**
 * Evaluates exact CLMM inventory (x, y) and mark-to-market USD value at any price P.
 */
export function evaluateClmmAtPrice(
  L: number,
  price: number,
  pa: number,
  pb: number
): {
  baseQty: number;
  quoteQty: number;
  valueUsd: number;
  side: 'in' | 'below' | 'above';
} {
  const sqrtPa = Math.sqrt(pa);
  const sqrtPb = Math.sqrt(pb);

  if (price <= pa) {
    const baseQty = L * (1 / sqrtPa - 1 / sqrtPb);
    return { baseQty, quoteQty: 0, valueUsd: baseQty * price, side: 'below' };
  }
  if (price >= pb) {
    const quoteQty = L * (sqrtPb - sqrtPa);
    return { baseQty: 0, quoteQty, valueUsd: quoteQty, side: 'above' };
  }
  const sqrtP = Math.sqrt(price);
  const baseQty = L * (1 / sqrtP - 1 / sqrtPb);
  const quoteQty = L * (sqrtP - sqrtPa);
  return {
    baseQty,
    quoteQty,
    valueUsd: baseQty * price + quoteQty,
    side: 'in',
  };
}

/**
 * Fraction of a candle [low, high] that overlapped with active fee range [pa, pb].
 */
export function candleInRangeFraction(low: number, high: number, pa: number, pb: number): number {
  if (high < pa || low > pb) return 0;
  if (high <= low) return low >= pa && low <= pb ? 1 : 0;
  const overlapLow = Math.max(low, pa);
  const overlapHigh = Math.min(high, pb);
  if (overlapHigh <= overlapLow) return 0;
  return Math.max(0, Math.min(1, (overlapHigh - overlapLow) / (high - low)));
}

/**
 * Runs a full historical CLMM backtest across real CoinGecko OHLC candles + Solana DEX turnover.
 */
export function runClmmBacktest(params: {
  candles: OhlcPoint[];
  depositUsd: number;
  rangeMinPct: number; // e.g., -15
  rangeMaxPct: number; // e.g., +15
  feeTierBps: number; // e.g., 25 (= 0.25%)
  poolTurnover24h: number; // 24h Pool Volume / Pool TVL
  rebalanceCostUsd: number;
}): ClmmBacktestResult {
  const {
    candles,
    depositUsd,
    rangeMinPct,
    rangeMaxPct,
    feeTierBps,
    poolTurnover24h,
    rebalanceCostUsd,
  } = params;

  if (!candles || candles.length < 3) {
    throw new Error('At least 3 historical OHLC candles are required to run a backtest.');
  }

  const entryPrice = candles[0].open > 0 ? candles[0].open : candles[0].close;
  const minPrice = Math.max(entryPrice * (1 + rangeMinPct / 100), entryPrice * 0.05);
  const maxPrice = Math.max(entryPrice * (1 + rangeMaxPct / 100), minPrice * 1.02);

  const init = computeClmmInitialPosition(depositUsd, entryPrice, minPrice, maxPrice);
  const effectiveMultiplier = Math.min(init.capitalEfficiencyX, MAX_EFFICIENCY_CAP);

  // Compute exact total span in days from candle timestamps
  const firstTs = candles[0].timestamp;
  const lastTs = candles[candles.length - 1].timestamp;
  const totalDays = Math.max(1, (lastTs - firstTs) / (1000 * 3600 * 24));
  const daysPerCandle = totalDays / candles.length;

  // Daily baseline full-range fee yield = Pool Turnover (Vol/TVL) * Fee Rate
  const feeRate = feeTierBps / 10_000;
  const fullRangeDailyYield = Math.max(0.0001, poolTurnover24h * feeRate);
  const inRangeDailyYield = fullRangeDailyYield * effectiveMultiplier * ACTIVE_COMPETITION_HAIRCUT;

  let cumulativeFeesUsd = 0;
  let totalInRangeSum = 0;
  let outOfRangePeriods = 0;
  let peakNetLp = depositUsd;
  let maxDrawdownPct = 0;

  const logReturns: number[] = [];
  const equityCurve: ClmmEquityPoint[] = [];

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i > 0 && candles[i - 1].close > 0 && c.close > 0) {
      logReturns.push(Math.log(c.close / candles[i - 1].close));
    }

    const inRangeFrac = candleInRangeFraction(c.low, c.high, minPrice, maxPrice);
    totalInRangeSum += inRangeFrac;
    if (inRangeFrac < 0.05) outOfRangePeriods++;

    const evalState = evaluateClmmAtPrice(init.L, c.close, minPrice, maxPrice);
    const periodFeeUsd = depositUsd * inRangeDailyYield * daysPerCandle * inRangeFrac;
    cumulativeFeesUsd += periodFeeUsd;

    const netLpUsd = evalState.valueUsd + cumulativeFeesUsd;
    const hodlUsd = init.x0 * c.close + init.y0;
    const ilUsd = evalState.valueUsd - hodlUsd;
    const ilPct = hodlUsd > 0 ? (ilUsd / hodlUsd) * 100 : 0;

    if (netLpUsd > peakNetLp) peakNetLp = netLpUsd;
    const ddPct = peakNetLp > 0 ? ((peakNetLp - netLpUsd) / peakNetLp) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    equityCurve.push({
      timestamp: c.timestamp,
      price: c.close,
      inRangeFraction: inRangeFrac,
      lpPositionUsd: evalState.valueUsd,
      cumulativeFeesUsd,
      netLpUsd,
      hodlUsd,
      impermanentLossUsd: ilUsd,
      impermanentLossPct: ilPct,
      baseQty: evalState.baseQty,
      quoteQty: evalState.quoteQty,
      outOfRangeSide: evalState.side,
    });
  }

  const last = equityCurve[equityCurve.length - 1];
  const timeInRangePct = (totalInRangeSum / candles.length) * 100;
  const netReturnUsd = last.netLpUsd - depositUsd;
  const netReturnPct = (netReturnUsd / depositUsd) * 100;
  const hodlReturnPct = ((last.hodlUsd - depositUsd) / depositUsd) * 100;
  const vsHodlAlphaUsd = last.netLpUsd - last.hodlUsd;
  const vsHodlAlphaPct = last.hodlUsd > 0 ? (vsHodlAlphaUsd / last.hodlUsd) * 100 : 0;
  const annualizedFeeAprPct = (cumulativeFeesUsd / depositUsd) * (365 / totalDays) * 100;

  // Realized 30-day window volatility (% standard deviation scaled over backtest horizon)
  let realizedVol30dPct = 15;
  if (logReturns.length >= 4) {
    const mean = logReturns.reduce((a, b) => a + b, 0) / logReturns.length;
    const variance =
      logReturns.reduce((acc, r) => acc + Math.pow(r - mean, 2), 0) / logReturns.length;
    realizedVol30dPct = Number((Math.sqrt(variance * logReturns.length) * 100).toFixed(2));
  }

  const avgHalfWidthPct = (Math.abs(rangeMinPct) + Math.abs(rangeMaxPct)) / 2;
  const rangeZScore = realizedVol30dPct > 0 ? Number((avgHalfWidthPct / realizedVol30dPct).toFixed(2)) : 1;

  const avgDailyFees = cumulativeFeesUsd / totalDays;
  const rebalanceBreakEvenDays =
    avgDailyFees > 0.0001 ? Number((rebalanceCostUsd / avgDailyFees).toFixed(2)) : null;

  const riskVerdict: ClmmBacktestResult['riskVerdict'] =
    timeInRangePct >= 75 && rangeZScore >= 0.75
      ? 'BALANCED'
      : timeInRangePct >= 45
        ? 'ACTIVE REBALANCE NEEDED'
        : 'HIGH OUT-OF-RANGE RISK';

  const riskSummary =
    riskVerdict === 'BALANCED'
      ? `Well-sized range: stayed active ${timeInRangePct.toFixed(1)}% of the period with a ${rangeZScore}σ buffer against realized ${realizedVol30dPct}% volatility. ${
          vsHodlAlphaUsd >= 0
            ? `Collected fees beat Impermanent Loss by +$${vsHodlAlphaUsd.toFixed(2)} vs HODL.`
            : `Fees offset part of IL, trailing HODL by -$${Math.abs(vsHodlAlphaUsd).toFixed(2)}.`
        }`
      : riskVerdict === 'ACTIVE REBALANCE NEEDED'
        ? `Tight range warning: position sat idle out-of-range ${(100 - timeInRangePct).toFixed(1)}% of the window (half-width is only ${rangeZScore}σ of realized ${realizedVol30dPct}% volatility). Budget for periodic rebalancing.`
        : `High out-of-range risk: price breached [${minPrice.toPrecision(4)}, ${maxPrice.toPrecision(4)}] frequently (${(100 - timeInRangePct).toFixed(1)}% idle). Widen bounds to at least ±${Math.ceil(realizedVol30dPct)}% to stay fee-active.`;

  // Stress-test table relative to current final spot price
  const spot = last.price;
  const shocks = [-50, -30, -15, 0, 20, 50];
  const stressScenarios: StressScenarioRow[] = shocks.map((shockPct) => {
    const targetPrice = spot * (1 + shockPct / 100);
    const ev = evaluateClmmAtPrice(init.L, targetPrice, minPrice, maxPrice);
    const hodlVal = init.x0 * targetPrice + init.y0;
    const ilUsd = ev.valueUsd - hodlVal;
    const ilPct = hodlVal > 0 ? (ilUsd / hodlVal) * 100 : 0;
    const baseVal = ev.baseQty * targetPrice;
    const baseShare = ev.valueUsd > 0 ? (baseVal / ev.valueUsd) * 100 : 0;

    return {
      label: shockPct === 0 ? 'Current Spot' : `${shockPct > 0 ? '+' : ''}${shockPct}% Shock`,
      priceShockPct: shockPct,
      targetPrice,
      lpValueUsd: ev.valueUsd,
      hodlValueUsd: hodlVal,
      ilUsd,
      ilPct,
      baseSharePct: baseShare,
      quoteSharePct: 100 - baseShare,
      status:
        ev.side === 'in'
          ? 'In Range'
          : ev.side === 'below'
            ? '100% Base (Below Min)'
            : '100% Quote (Above Max)',
    };
  });

  return {
    entryPrice,
    finalPrice: last.price,
    minPrice,
    maxPrice,
    depositUsd,
    feeTierBps,
    liquidityL: init.L,
    initialBaseQty: init.x0,
    initialQuoteQty: init.y0,
    initialBaseSharePct: init.baseSharePct,
    initialQuoteSharePct: init.quoteSharePct,
    capitalEfficiencyX: init.capitalEfficiencyX,
    timeInRangePct,
    outOfRangePeriods,
    totalPeriods: candles.length,
    totalFeesUsd: cumulativeFeesUsd,
    finalLpPositionUsd: last.lpPositionUsd,
    finalNetLpUsd: last.netLpUsd,
    finalHodlUsd: last.hodlUsd,
    netReturnUsd,
    netReturnPct,
    hodlReturnPct,
    vsHodlAlphaUsd,
    vsHodlAlphaPct,
    finalIlUsd: last.impermanentLossUsd,
    finalIlPct: last.impermanentLossPct,
    annualizedFeeAprPct,
    realizedVol30dPct,
    rangeZScore,
    maxDrawdownPct,
    rebalanceBreakEvenDays,
    riskVerdict,
    riskSummary,
    equityCurve,
    stressScenarios,
  };
}
