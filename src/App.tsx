import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Gauge,
  KeyRound,
  Layers,
  Loader2,
  Scale,
  ShieldAlert,
  Sliders,
  Terminal,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  fetchPairOhlc,
  fetchSolanaDexPools,
  fetchSolanaGasTelemetry,
  getCoinGeckoKey,
  setCoinGeckoKey,
  SOLANA_LP_PAIRS,
} from './services/marketData';
import { ACTIVE_COMPETITION_HAIRCUT, runClmmBacktest } from './services/clmmMath';
import { LpVsHodlEquityChart, PriceRangeBandChart } from './components/RangeCharts';
import type {
  OhlcPoint,
  SolanaGasTelemetry,
  SolanaPairConfig,
  SolanaPoolSnapshot,
} from './types/clmm';

const FEE_TIERS = [
  { bps: 1, label: '0.01%' },
  { bps: 4, label: '0.04%' },
  { bps: 25, label: '0.25%' },
  { bps: 100, label: '1.00%' },
];

const RANGE_PRESETS = [
  { label: 'Tight (±6%)', min: -6, max: 6 },
  { label: 'Balanced (±15%)', min: -15, max: 15 },
  { label: 'Wide (±30%)', min: -30, max: 30 },
  { label: 'Bullish Skew (-10% / +28%)', min: -10, max: 28 },
];

function fmtUsd(v: number): string {
  const abs = Math.abs(v);
  const s = v < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${s}$${(abs / 1_000_000).toFixed(2)}M`;
  return `${s}$${abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtSignedUsd(v: number): string {
  return `${v >= 0 ? '+' : ''}${fmtUsd(v)}`;
}

function fmtPct(v: number): string {
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function CoinGeckoBadge({ text = 'Data provided by CoinGecko' }: { text?: string }) {
  return (
    <a
      href="https://www.coingecko.com/en/api"
      target="_blank"
      rel="noreferrer"
      className="ext-link"
      style={{
        fontSize: 11.5,
        fontWeight: 600,
        color: '#8cc63f',
        background: 'rgba(140, 198, 63, 0.1)',
        border: '1px solid rgba(140, 198, 63, 0.28)',
        padding: '3px 9px',
        borderRadius: 999,
      }}
    >
      🦎 {text} <ExternalLink size={10} />
    </a>
  );
}

export default function App() {
  const [selectedPair, setSelectedPair] = useState<SolanaPairConfig>(SOLANA_LP_PAIRS[0]);
  const [windowDays, setWindowDays] = useState<7 | 14 | 30>(30);
  const [depositUsd, setDepositUsd] = useState<number>(5000);
  const [rangeMinPct, setRangeMinPct] = useState<number>(-15);
  const [rangeMaxPct, setRangeMaxPct] = useState<number>(15);
  const [feeTierBps, setFeeTierBps] = useState<number>(SOLANA_LP_PAIRS[0].defaultFeeTierBps);
  const [selectedPoolIdx, setSelectedPoolIdx] = useState<number>(0);

  const [candles, setCandles] = useState<OhlcPoint[]>([]);
  const [pools, setPools] = useState<SolanaPoolSnapshot[]>([]);
  const [gas, setGas] = useState<SolanaGasTelemetry | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedPlan, setCopiedPlan] = useState<boolean>(false);

  const [showKeyBox, setShowKeyBox] = useState<boolean>(false);
  const [cgKey, setCgKey] = useState<string>(getCoinGeckoKey().key);
  const [cgMode, setCgMode] = useState<'demo' | 'pro'>(getCoinGeckoKey().mode);

  const loadPairData = async (pair: SolanaPairConfig, days: 7 | 14 | 30) => {
    setLoading(true);
    setError(null);
    try {
      const [ohlcData, poolData, gasData] = await Promise.all([
        fetchPairOhlc(pair, days),
        fetchSolanaDexPools(pair),
        fetchSolanaGasTelemetry(),
      ]);
      if (!ohlcData || ohlcData.length < 3) {
        throw new Error('CoinGecko OHLC returned insufficient historical candles for this pair.');
      }
      setCandles(ohlcData);
      setPools(poolData);
      setGas(gasData);
      setSelectedPoolIdx(0);
      if (poolData[0]) {
        setFeeTierBps(poolData[0].estimatedFeeTierBps);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load CoinGecko historical data or Solana pools.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPairData(selectedPair, windowDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPair.id, windowDays]);

  const activePool = pools[selectedPoolIdx] || null;
  const effectiveTurnover = activePool?.turnoverRatio ?? 0.85;
  // Rebalance cost = Solana priority tx gas + ~0.15% swap fee on 30% inventory re-centering
  const swapRebalanceFrictionUsd = depositUsd * 0.3 * (feeTierBps / 10_000);
  const totalRebalanceCostUsd =
    (gas?.estimatedRebalanceTxUsd ?? 0.01) + swapRebalanceFrictionUsd;

  const backtest = useMemo(() => {
    if (candles.length < 3) return null;
    try {
      return runClmmBacktest({
        candles,
        depositUsd: Math.max(100, depositUsd),
        rangeMinPct,
        rangeMaxPct,
        feeTierBps,
        poolTurnover24h: effectiveTurnover,
        rebalanceCostUsd: totalRebalanceCostUsd,
      });
    } catch {
      return null;
    }
  }, [candles, depositUsd, rangeMinPct, rangeMaxPct, feeTierBps, effectiveTurnover, totalRebalanceCostUsd]);

  // Compare all live Raydium / Orca / Meteora pools using the exact same range & deposit
  const venueComparisons = useMemo(() => {
    if (candles.length < 3 || pools.length === 0) return [];
    return pools.map((p, idx) => {
      const sim = runClmmBacktest({
        candles,
        depositUsd: Math.max(100, depositUsd),
        rangeMinPct,
        rangeMaxPct,
        feeTierBps: p.estimatedFeeTierBps,
        poolTurnover24h: p.turnoverRatio,
        rebalanceCostUsd:
          (gas?.estimatedRebalanceTxUsd ?? 0.01) + depositUsd * 0.3 * (p.estimatedFeeTierBps / 10_000),
      });
      return { pool: p, idx, sim };
    });
  }, [candles, pools, depositUsd, rangeMinPct, rangeMaxPct, gas]);

  const exportPlanMarkdown = () => {
    if (!backtest) return;
    const md = [
      `# SolRange CLMM LP Backtest Plan — ${selectedPair.label}`,
      `- Backtest Horizon: ${windowDays} Days (Historical OHLC provided by CoinGecko)`,
      `- Venue: ${activePool ? `${activePool.dexLabel} (${activePool.pairAddress})` : 'Solana CLMM'}`,
      `- Deposit: $${depositUsd.toLocaleString()} | Fee Tier: ${(feeTierBps / 100).toFixed(2)}%`,
      `- Range Bounds: [${rangeMinPct}%, +${rangeMaxPct}%] -> Capital Efficiency: ${backtest.capitalEfficiencyX}x`,
      `- Time In-Range: ${backtest.timeInRangePct.toFixed(1)}% | Realized Vol: ${backtest.realizedVol30dPct}% (${backtest.rangeZScore}σ buffer)`,
      `- Estimated Fee Income: ${fmtSignedUsd(backtest.totalFeesUsd)} (${backtest.annualizedFeeAprPct.toFixed(1)}% Fee APR)`,
      `- Impermanent Loss: ${fmtSignedUsd(backtest.finalIlUsd)} (${fmtPct(backtest.finalIlPct)})`,
      `- Net LP Value: ${fmtUsd(backtest.finalNetLpUsd)} vs HODL: ${fmtUsd(backtest.finalHodlUsd)} (Alpha: ${fmtSignedUsd(backtest.vsHodlAlphaUsd)})`,
      `- Risk Verdict: ${backtest.riskVerdict} — ${backtest.riskSummary}`,
    ].join('\n');
    navigator.clipboard?.writeText(md);
    setCopiedPlan(true);
    setTimeout(() => setCopiedPlan(false), 1800);
  };

  const isRatioPair = Boolean(selectedPair.quoteCgId);

  return (
    <div className="shell">
      {/* Live Solana Mainnet Gas & CoinGecko Telemetry Strip */}
      <div className="top-strip">
        <div className="strip-group">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span className="dot-live" />
            <strong style={{ color: '#f1f5f9' }}>Solana Mainnet Execution Feed</strong>
          </span>
          {gas && gas.slot > 0 && (
            <>
              <span className="mono">Slot #{gas.slot.toLocaleString()}</span>
              {gas.tps && (
                <span className="mono" style={{ color: '#34d399' }}>
                  <Zap size={12} style={{ verticalAlign: 'middle', marginRight: 2 }} />
                  {gas.tps.toLocaleString()} TPS
                </span>
              )}
              <span className="mono">
                P75 Priority: {(gas.p75PriorityMicroLamports / 1000).toFixed(1)}k µL/CU
              </span>
              <span className="mono" style={{ color: '#7dd3fc' }}>
                Rebalance Gas: ~${gas.estimatedRebalanceTxUsd.toFixed(4)}
              </span>
            </>
          )}
          <CoinGeckoBadge text="OHLC & price data by CoinGecko" />
        </div>

        <div className="strip-group">
          <button
            type="button"
            className={`btn ${cgKey ? 'active' : ''}`}
            onClick={() => setShowKeyBox((v) => !v)}
          >
            <KeyRound size={13} />
            {cgKey ? 'CG Key Active' : 'CG API Key'}
          </button>
          <a
            className="btn"
            href="https://github.com/alimozafari/solrange"
            target="_blank"
            rel="noreferrer"
            style={{ textDecoration: 'none' }}
          >
            <Terminal size={13} />
            GitHub
          </a>
        </div>
      </div>

      {showKeyBox && (
        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: 'var(--text-sub)', marginBottom: 8 }}>
            Optional runtime CoinGecko Demo or Analyst API key (browser session only, never committed).
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <select
              value={cgMode}
              onChange={(e) => setCgMode(e.target.value as 'demo' | 'pro')}
              className="btn"
              style={{ background: '#060a13' }}
            >
              <option value="demo">Demo Key</option>
              <option value="pro">Analyst / Pro Key</option>
            </select>
            <input
              type="password"
              className="input-box"
              style={{ flex: 1 }}
              placeholder="Paste optional CoinGecko key..."
              value={cgKey}
              onChange={(e) => setCgKey(e.target.value)}
            />
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                setCoinGeckoKey(cgKey, cgMode);
                setShowKeyBox(false);
                loadPairData(selectedPair, windowDays);
              }}
            >
              Apply
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="header-bar">
        <div className="brand-box">
          <div className="brand-mark">
            <Sliders size={22} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-0.02em' }}>SolRange</h1>
              <span className="pill">Solana CLMM Backtester</span>
              <span className="pill sky">Raydium · Orca · Meteora</span>
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-dim)' }}>
              Concentrated Liquidity Fee Income vs. Impermanent Loss Backtester &amp; Risk Planner
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {SOLANA_LP_PAIRS.map((pair) => (
            <button
              key={pair.id}
              type="button"
              className={`btn mono ${selectedPair.id === pair.id ? 'active' : ''}`}
              onClick={() => {
                setSelectedPair(pair);
                setRangeMinPct(-pair.defaultRangePct);
                setRangeMaxPct(pair.defaultRangePct);
                setFeeTierBps(pair.defaultFeeTierBps);
              }}
            >
              {pair.label}
            </button>
          ))}
        </div>
      </header>

      {/* Interactive Position Parameters Panel */}
      <section className="card">
        <div className="card-head">
          <div className="card-title">
            <Gauge size={18} color="#10b981" />
            Configure CLMM LP Range &amp; Capital Parameters ({selectedPair.label})
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {RANGE_PRESETS.map((rp) => (
              <button
                key={rp.label}
                type="button"
                className={`btn ${rangeMinPct === rp.min && rangeMaxPct === rp.max ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => {
                  setRangeMinPct(rp.min);
                  setRangeMaxPct(rp.max);
                }}
              >
                {rp.label}
              </button>
            ))}
            <button type="button" className="btn" style={{ padding: '5px 11px', fontSize: 11.5 }} onClick={exportPlanMarkdown}>
              <Copy size={12} />
              {copiedPlan ? 'Plan Copied!' : 'Copy Plan'}
            </button>
          </div>
        </div>

        <div className="controls-grid">
          <div>
            <div className="field-label">
              <span>Deposit Size (USD)</span>
              <span className="mono" style={{ color: '#34d399' }}>
                ${depositUsd.toLocaleString()}
              </span>
            </div>
            <input
              type="number"
              min={100}
              step={500}
              className="input-box"
              value={depositUsd}
              onChange={(e) => setDepositUsd(Math.max(100, Number(e.target.value) || 1000))}
            />
          </div>

          <div>
            <div className="field-label">
              <span>Backtest Window &amp; Fee Tier</span>
              <span className="mono">{(feeTierBps / 100).toFixed(2)}%</span>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {([7, 14, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`btn mono ${windowDays === d ? 'active' : ''}`}
                  style={{ padding: '7px 10px' }}
                  onClick={() => setWindowDays(d)}
                >
                  {d}D
                </button>
              ))}
              {FEE_TIERS.map((ft) => (
                <button
                  key={ft.bps}
                  type="button"
                  className={`btn mono ${feeTierBps === ft.bps ? 'active' : ''}`}
                  style={{ padding: '7px 9px', fontSize: 11.5 }}
                  onClick={() => setFeeTierBps(ft.bps)}
                >
                  {ft.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="field-label">
              <span>Lower Bound (P_min)</span>
              <span className="mono" style={{ color: '#fbbf24' }}>
                {rangeMinPct}%
              </span>
            </div>
            <input
              type="range"
              min={-55}
              max={-2}
              step={1}
              value={rangeMinPct}
              onChange={(e) => setRangeMinPct(Number(e.target.value))}
            />
          </div>

          <div>
            <div className="field-label">
              <span>Upper Bound (P_max)</span>
              <span className="mono" style={{ color: '#34d399' }}>
                +{rangeMaxPct}%
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={75}
              step={1}
              value={rangeMaxPct}
              onChange={(e) => setRangeMaxPct(Number(e.target.value))}
            />
          </div>
        </div>
      </section>

      {error && (
        <div
          className="card"
          style={{ borderColor: 'rgba(244,63,94,0.45)', color: '#fda4af', fontSize: 13.5 }}
        >
          <strong>Data Notice:</strong> {error}
        </div>
      )}

      {loading || !backtest ? (
        <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Loader2 size={18} /> Replaying real CoinGecko {windowDays}D OHLC &amp; Solana DEX pool
          turnover...
        </div>
      ) : (
        <>
          {/* Risk Verdict & Sizing Guardrail Banner */}
          <section
            className="card"
            style={{
              borderColor:
                backtest.riskVerdict === 'BALANCED'
                  ? 'rgba(16,185,129,0.45)'
                  : backtest.riskVerdict === 'ACTIVE REBALANCE NEEDED'
                    ? 'rgba(245,158,11,0.45)'
                    : 'rgba(244,63,94,0.5)',
            }}
          >
            <div className="card-head" style={{ marginBottom: 8 }}>
              <div className="card-title">
                {backtest.riskVerdict === 'BALANCED' ? (
                  <CheckCircle2 size={19} color="#10b981" />
                ) : backtest.riskVerdict === 'ACTIVE REBALANCE NEEDED' ? (
                  <AlertTriangle size={19} color="#f59e0b" />
                ) : (
                  <ShieldAlert size={19} color="#f43f5e" />
                )}
                Risk Guardrail Verdict:{' '}
                <span
                  className={`pill ${
                    backtest.riskVerdict === 'BALANCED'
                      ? ''
                      : backtest.riskVerdict === 'ACTIVE REBALANCE NEEDED'
                        ? 'amber'
                        : 'rose'
                  }`}
                >
                  {backtest.riskVerdict}
                </span>
                <span className="pill sky">
                  Efficiency: {backtest.capitalEfficiencyX}x vs v2
                </span>
                <span className="pill amber">
                  Volatility Buffer: {backtest.rangeZScore}σ (30D Vol: {backtest.realizedVol30dPct}%)
                </span>
              </div>
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-sub)' }}>
                Est. Rebalance Cost: ~${totalRebalanceCostUsd.toFixed(2)} (
                {backtest.rebalanceBreakEvenDays !== null
                  ? `Break-even: ${backtest.rebalanceBreakEvenDays}d of fees`
                  : 'Low fee velocity'}
                )
              </span>
            </div>
            <p style={{ fontSize: 14, color: '#f1f5f9', lineHeight: 1.55 }}>
              {backtest.riskSummary}
            </p>
          </section>

          {/* 4 Quant KPI Cards */}
          <div className="kpi-grid">
            <div className="kpi-card emphasis">
              <div className="kpi-label">
                <span>Net CLMM Return ({windowDays}D)</span>
                <TrendingUp size={15} color="#10b981" />
              </div>
              <div
                className="kpi-val mono"
                style={{ color: backtest.netReturnUsd >= 0 ? '#34d399' : '#fb7185' }}
              >
                {fmtSignedUsd(backtest.netReturnUsd)}
              </div>
              <div className="kpi-sub mono">
                End Value: {fmtUsd(backtest.finalNetLpUsd)} ({fmtPct(backtest.netReturnPct)}) · Max
                DD: -{backtest.maxDrawdownPct.toFixed(1)}%
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Est. Fee Income (Conservative)</span>
                <Flame size={15} color="#38bdf8" />
              </div>
              <div className="kpi-val mono" style={{ color: '#34d399' }}>
                +{fmtUsd(backtest.totalFeesUsd)}
              </div>
              <div className="kpi-sub mono">
                ~{backtest.annualizedFeeAprPct.toFixed(1)}% Fee APR ·{' '}
                {(ACTIVE_COMPETITION_HAIRCUT * 100).toFixed(0)}% competition factor
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Impermanent Loss vs. HODL</span>
                <Scale size={15} color="#f59e0b" />
              </div>
              <div className="kpi-val mono" style={{ color: '#fbbf24' }}>
                {fmtSignedUsd(backtest.finalIlUsd)}
              </div>
              <div className="kpi-sub mono">
                IL: {fmtPct(backtest.finalIlPct)} · Net Alpha vs HODL:{' '}
                <strong style={{ color: backtest.vsHodlAlphaUsd >= 0 ? '#34d399' : '#fb7185' }}>
                  {fmtSignedUsd(backtest.vsHodlAlphaUsd)}
                </strong>
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">
                <span>Time In-Range &amp; Mix</span>
                <Activity size={15} color="#10b981" />
              </div>
              <div className="kpi-val mono">{backtest.timeInRangePct.toFixed(1)}%</div>
              <div className="kpi-sub mono">
                Init Mix: {backtest.initialBaseSharePct.toFixed(0)}% {selectedPair.baseSymbol} /{' '}
                {backtest.initialQuoteSharePct.toFixed(0)}% {selectedPair.quoteSymbol}
              </div>
            </div>
          </div>

          {/* Dual Interactive SVG Charts */}
          <div className="two-col">
            <div className="card" style={{ marginBottom: 0 }}>
              <div className="card-head">
                <div className="card-title">
                  <BarChart3 size={17} color="#38bdf8" />
                  {windowDays}D Price Path vs. Shaded CLMM Fee Band
                </div>
                <CoinGeckoBadge />
              </div>
              <PriceRangeBandChart
                bt={backtest}
                pairLabel={selectedPair.label}
                isRatio={isRatioPair}
              />
            </div>

            <div className="card" style={{ marginBottom: 0 }}>
              <div className="card-head">
                <div className="card-title">
                  <TrendingUp size={17} color="#10b981" />
                  Cumulative Equity: Net CLMM LP vs. HODL
                </div>
                <span className="pill sky">
                  HODL: {fmtUsd(backtest.finalHodlUsd)} ({fmtPct(backtest.hodlReturnPct)})
                </span>
              </div>
              <LpVsHodlEquityChart bt={backtest} />
            </div>
          </div>

          {/* Two-Column Bottom: Live Raydium/Orca/Meteora Venue Comparison + Stress Test Matrix */}
          <div className="two-col">
            <div className="card" style={{ marginBottom: 0 }}>
              <div className="card-head">
                <div className="card-title">
                  <Layers size={17} color="#10b981" />
                  Live Solana Pool Comparison ({selectedPair.label})
                </div>
                <span className="pill">Click any pool to simulate</span>
              </div>

              {venueComparisons.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>
                  Using baseline turnover ({effectiveTurnover.toFixed(2)}x) — no active pools matched.
                </div>
              ) : (
                <div className="tbl-wrap">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>DEX Pool</th>
                        <th>TVL</th>
                        <th>24h Vol</th>
                        <th>Turnover</th>
                        <th>Est. {windowDays}D Fees</th>
                        <th>Net vs HODL</th>
                      </tr>
                    </thead>
                    <tbody>
                      {venueComparisons.map(({ pool, idx, sim }) => (
                        <tr
                          key={pool.pairAddress}
                          onClick={() => {
                            setSelectedPoolIdx(idx);
                            setFeeTierBps(pool.estimatedFeeTierBps);
                          }}
                          style={{
                            cursor: 'pointer',
                            background:
                              selectedPoolIdx === idx ? 'rgba(16, 185, 129, 0.1)' : undefined,
                          }}
                        >
                          <td>
                            <div style={{ fontWeight: 700 }}>{pool.dexLabel}</div>
                            <div className="mono" style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                              {(pool.estimatedFeeTierBps / 100).toFixed(2)}% tier
                            </div>
                          </td>
                          <td className="mono">{fmtUsd(pool.liquidityUsd)}</td>
                          <td className="mono">{fmtUsd(pool.volume24hUsd)}</td>
                          <td className="mono" style={{ color: '#7dd3fc' }}>
                            {pool.turnoverRatio.toFixed(2)}x
                          </td>
                          <td className="mono" style={{ color: '#34d399' }}>
                            +{fmtUsd(sim.totalFeesUsd)}
                          </td>
                          <td
                            className="mono"
                            style={{
                              color: sim.vsHodlAlphaUsd >= 0 ? '#34d399' : '#fb7185',
                              fontWeight: 700,
                            }}
                          >
                            {fmtSignedUsd(sim.vsHodlAlphaUsd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card" style={{ marginBottom: 0 }}>
              <div className="card-head">
                <div className="card-title">
                  <ShieldAlert size={17} color="#f59e0b" />
                  Downside &amp; Upside Stress-Test Matrix
                </div>
                <span className="pill amber">Exact CLMM Inventory Math</span>
              </div>

              <div className="tbl-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Shock</th>
                      <th>LP Value</th>
                      <th>IL ($)</th>
                      <th>Inventory Mix</th>
                      <th>Range Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backtest.stressScenarios.map((row) => (
                      <tr key={row.label}>
                        <td className="mono" style={{ fontWeight: 700 }}>
                          {row.label}
                        </td>
                        <td className="mono">{fmtUsd(row.lpValueUsd)}</td>
                        <td className="mono" style={{ color: '#fbbf24' }}>
                          {fmtSignedUsd(row.ilUsd)}
                        </td>
                        <td className="mono" style={{ fontSize: 11.5 }}>
                          {row.baseSharePct.toFixed(0)}% {selectedPair.baseSymbol} /{' '}
                          {row.quoteSharePct.toFixed(0)}% {selectedPair.quoteSymbol}
                        </td>
                        <td>
                          <span
                            className={`pill ${
                              row.status === 'In Range'
                                ? ''
                                : row.status.includes('Below')
                                  ? 'rose'
                                  : 'sky'
                            }`}
                          >
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Transparent Methodology Footer */}
          <section className="card" style={{ marginTop: 18 }}>
            <div className="card-head" style={{ marginBottom: 8 }}>
              <div className="card-title">
                <CheckCircle2 size={16} color="#10b981" />
                Auditable CLMM Math &amp; Conservative Modeling Disclosure
              </div>
              <CoinGeckoBadge />
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-sub)', lineHeight: 1.6 }}>
              Position value and Impermanent Loss use exact concentrated liquidity equations{' '}
              <code className="mono">L = V0 / (2√P0 − P0/√Pb − √Pa)</code> verified via automated
              unit tests (<code className="mono">npm test</code>). Historical fees accrue strictly
              during candle intervals overlapping <code className="mono">[P_min, P_max]</code>{' '}
              using real Solana pool turnover (<code className="mono">24h Vol / TVL</code>) with a
              conservative <strong style={{ color: '#f1f5f9' }}>65% active-LP competition haircut</strong>{' '}
              and a 12x multiplier cap to avoid inflated paper APRs.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
