export interface OhlcPoint {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface SolanaPairConfig {
  id: string;
  label: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseCgId: string;
  quoteCgId: string | null; // null means USD/USDC peg (= 1.0)
  baseMint: string;
  quoteMint: string;
  defaultFeeTierBps: number; // e.g., 25 = 0.25%
  defaultRangePct: number; // e.g., 15 = ±15%
}

export interface SolanaPoolSnapshot {
  dexId: string;
  dexLabel: string;
  pairAddress: string;
  baseSymbol: string;
  quoteSymbol: string;
  priceUsd: number;
  liquidityUsd: number;
  volume24hUsd: number;
  turnoverRatio: number; // volume24hUsd / liquidityUsd
  estimatedFeeTierBps: number;
  url: string;
}

export interface SolanaGasTelemetry {
  slot: number;
  tps: number | null;
  medianPriorityMicroLamports: number;
  p75PriorityMicroLamports: number;
  estimatedRebalanceTxSol: number;
  estimatedRebalanceTxUsd: number;
  solUsdPrice: number;
  rpcLatencyMs: number;
  healthy: boolean;
}

export interface ClmmEquityPoint {
  timestamp: number;
  price: number;
  inRangeFraction: number;
  lpPositionUsd: number;
  cumulativeFeesUsd: number;
  netLpUsd: number;
  hodlUsd: number;
  impermanentLossUsd: number;
  impermanentLossPct: number;
  baseQty: number;
  quoteQty: number;
  outOfRangeSide: 'in' | 'below' | 'above';
}

export interface StressScenarioRow {
  label: string;
  priceShockPct: number;
  targetPrice: number;
  lpValueUsd: number;
  hodlValueUsd: number;
  ilUsd: number;
  ilPct: number;
  baseSharePct: number;
  quoteSharePct: number;
  status: 'In Range' | '100% Base (Below Min)' | '100% Quote (Above Max)';
}

export interface ClmmBacktestResult {
  entryPrice: number;
  finalPrice: number;
  minPrice: number;
  maxPrice: number;
  depositUsd: number;
  feeTierBps: number;
  liquidityL: number;
  initialBaseQty: number;
  initialQuoteQty: number;
  initialBaseSharePct: number;
  initialQuoteSharePct: number;
  capitalEfficiencyX: number;
  timeInRangePct: number;
  outOfRangePeriods: number;
  totalPeriods: number;
  totalFeesUsd: number;
  finalLpPositionUsd: number;
  finalNetLpUsd: number;
  finalHodlUsd: number;
  netReturnUsd: number;
  netReturnPct: number;
  hodlReturnPct: number;
  vsHodlAlphaUsd: number;
  vsHodlAlphaPct: number;
  finalIlUsd: number;
  finalIlPct: number;
  annualizedFeeAprPct: number;
  realizedVol30dPct: number;
  rangeZScore: number;
  maxDrawdownPct: number;
  rebalanceBreakEvenDays: number | null;
  riskVerdict: 'BALANCED' | 'ACTIVE REBALANCE NEEDED' | 'HIGH OUT-OF-RANGE RISK';
  riskSummary: string;
  equityCurve: ClmmEquityPoint[];
  stressScenarios: StressScenarioRow[];
}
