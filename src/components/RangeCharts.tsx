import React, { useState } from 'react';
import type { ClmmBacktestResult } from '../types/clmm';

function fmtPrice(p: number, isRatio: boolean): string {
  if (!Number.isFinite(p)) return '—';
  const pre = isRatio ? '' : '$';
  if (p >= 100) return `${pre}${p.toFixed(2)}`;
  if (p >= 1) return `${pre}${p.toFixed(4)}`;
  if (p >= 0.001) return `${pre}${p.toFixed(6)}`;
  return `${pre}${p.toPrecision(4)}`;
}

export function PriceRangeBandChart({
  bt,
  pairLabel,
  isRatio,
}: {
  bt: ClmmBacktestResult;
  pairLabel: string;
  isRatio: boolean;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = bt.equityCurve;
  const w = 580;
  const h = 230;
  const padX = 14;
  const padY = 18;

  const allY = [...pts.map((p) => p.price), bt.minPrice, bt.maxPrice];
  const minY = Math.min(...allY) * 0.97;
  const maxY = Math.max(...allY) * 1.03;
  const spanY = maxY - minY || 1;
  const yFor = (v: number) => h - padY - ((v - minY) / spanY) * (h - padY * 2);
  const xFor = (i: number) => padX + (i / Math.max(1, pts.length - 1)) * (w - padX * 2);

  const yBandTop = yFor(bt.maxPrice);
  const yBandBot = yFor(bt.minPrice);
  const hp = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div>
      <div
        className="mono"
        style={{
          fontSize: 12,
          color: 'var(--text-sub)',
          minHeight: 20,
          marginBottom: 8,
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        {hp ? (
          <span>
            {new Date(hp.timestamp).toLocaleDateString()} · {pairLabel}:{' '}
            <strong style={{ color: '#f1f5f9' }}>{fmtPrice(hp.price, isRatio)}</strong> ·{' '}
            <span style={{ color: hp.outOfRangeSide === 'in' ? '#34d399' : '#fb7185' }}>
              {hp.outOfRangeSide === 'in'
                ? `In Range (${(hp.inRangeFraction * 100).toFixed(0)}%)`
                : `Out of Range (${hp.outOfRangeSide})`}
            </span>
          </span>
        ) : (
          <span>
            Active Band: [{fmtPrice(bt.minPrice, isRatio)} — {fmtPrice(bt.maxPrice, isRatio)}] ·
            Hover to inspect candles
          </span>
        )}
      </div>

      <div
        style={{
          background: '#04070d',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: 8,
        }}
      >
        <svg
          viewBox={`0 0 ${w} ${h}`}
          style={{ width: '100%', height: 225, display: 'block', cursor: 'crosshair' }}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setHoverIdx(Math.min(pts.length - 1, Math.floor(rel * pts.length)));
          }}
        >
          {/* Shaded Active CLMM Fee Band [P_min, P_max] */}
          <rect
            x={padX}
            y={Math.min(yBandTop, yBandBot)}
            width={w - padX * 2}
            height={Math.max(4, Math.abs(yBandBot - yBandTop))}
            fill="rgba(16, 185, 129, 0.13)"
          />
          <line
            x1={padX}
            x2={w - padX}
            y1={yBandTop}
            y2={yBandTop}
            stroke="#10b981"
            strokeWidth="1.2"
            strokeDasharray="5 4"
          />
          <line
            x1={padX}
            x2={w - padX}
            y1={yBandBot}
            y2={yBandBot}
            stroke="#f59e0b"
            strokeWidth="1.2"
            strokeDasharray="5 4"
          />

          {/* Price Line */}
          <polyline
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={pts.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.price).toFixed(1)}`).join(' ')}
          />

          {/* Out-of-range breach markers */}
          {pts.map((p, i) =>
            p.outOfRangeSide !== 'in' ? (
              <circle
                key={p.timestamp}
                cx={xFor(i)}
                cy={yFor(p.price)}
                r="2.8"
                fill="#f43f5e"
              />
            ) : null
          )}

          {hp && hoverIdx !== null && (
            <>
              <line
                x1={xFor(hoverIdx)}
                x2={xFor(hoverIdx)}
                y1={padY}
                y2={h - padY}
                stroke="rgba(255,255,255,0.22)"
                strokeDasharray="3 3"
              />
              <circle
                cx={xFor(hoverIdx)}
                cy={yFor(hp.price)}
                r="4.5"
                fill="#ffffff"
                stroke="#38bdf8"
                strokeWidth="2.5"
              />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}

export function LpVsHodlEquityChart({ bt }: { bt: ClmmBacktestResult }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const pts = bt.equityCurve;
  const w = 580;
  const h = 230;
  const padX = 14;
  const padY = 18;

  const allVals = pts.flatMap((p) => [p.netLpUsd, p.hodlUsd, p.lpPositionUsd]);
  const minY = Math.min(...allVals) * 0.985;
  const maxY = Math.max(...allVals) * 1.015;
  const spanY = maxY - minY || 1;
  const yFor = (v: number) => h - padY - ((v - minY) / spanY) * (h - padY * 2);
  const xFor = (i: number) => padX + (i / Math.max(1, pts.length - 1)) * (w - padX * 2);

  const hp = hoverIdx !== null ? pts[hoverIdx] : null;

  return (
    <div>
      <div
        className="mono"
        style={{
          fontSize: 12,
          color: 'var(--text-sub)',
          minHeight: 20,
          marginBottom: 8,
          display: 'flex',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        {hp ? (
          <span>
            {new Date(hp.timestamp).toLocaleDateString()} ·{' '}
            <strong style={{ color: '#10b981' }}>Net LP: ${hp.netLpUsd.toFixed(2)}</strong> ·{' '}
            <strong style={{ color: '#38bdf8' }}>HODL: ${hp.hodlUsd.toFixed(2)}</strong> ·{' '}
            <span style={{ color: '#f59e0b' }}>IL: ${hp.impermanentLossUsd.toFixed(2)}</span>
          </span>
        ) : (
          <span>
            <strong style={{ color: '#10b981' }}>━ Net CLMM LP (Pos + Fees)</strong> ·{' '}
            <strong style={{ color: '#38bdf8' }}>━ 50/50 HODL</strong> ·{' '}
            <strong style={{ color: '#f59e0b' }}>┅ LP No-Fee (IL)</strong>
          </span>
        )}
      </div>

      <div
        style={{
          background: '#04070d',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: 8,
        }}
      >
        <svg
          viewBox={`0 0 ${w} ${h}`}
          style={{ width: '100%', height: 225, display: 'block', cursor: 'crosshair' }}
          onMouseLeave={() => setHoverIdx(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const rel = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            setHoverIdx(Math.min(pts.length - 1, Math.floor(rel * pts.length)));
          }}
        >
          {/* Baseline Deposit Line */}
          <line
            x1={padX}
            x2={w - padX}
            y1={yFor(bt.depositUsd)}
            y2={yFor(bt.depositUsd)}
            stroke="rgba(148,163,184,0.22)"
            strokeDasharray="4 4"
          />

          {/* LP Without Fees (shows pure IL drag) */}
          <polyline
            fill="none"
            stroke="#f59e0b"
            strokeWidth="1.5"
            strokeDasharray="4 4"
            points={pts
              .map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.lpPositionUsd).toFixed(1)}`)
              .join(' ')}
          />

          {/* HODL Benchmark */}
          <polyline
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2"
            points={pts.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.hodlUsd).toFixed(1)}`).join(' ')}
          />

          {/* Net CLMM LP (Position + Accrued Fees) */}
          <polyline
            fill="none"
            stroke="#10b981"
            strokeWidth="2.6"
            points={pts.map((p, i) => `${xFor(i).toFixed(1)},${yFor(p.netLpUsd).toFixed(1)}`).join(' ')}
          />

          {hp && hoverIdx !== null && (
            <>
              <line
                x1={xFor(hoverIdx)}
                x2={xFor(hoverIdx)}
                y1={padY}
                y2={h - padY}
                stroke="rgba(255,255,255,0.22)"
                strokeDasharray="3 3"
              />
              <circle cx={xFor(hoverIdx)} cy={yFor(hp.netLpUsd)} r="4.5" fill="#10b981" />
              <circle cx={xFor(hoverIdx)} cy={yFor(hp.hodlUsd)} r="4" fill="#38bdf8" />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
