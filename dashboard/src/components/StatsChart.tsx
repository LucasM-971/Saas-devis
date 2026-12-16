import { useId, useRef, useState, useLayoutEffect, type PointerEvent } from 'react';
import { formatCurrency } from '@/lib/format';

type Props = {
  chart: 'barres' | 'ligne' | 'camembert' | 'tableau';
  buckets: [string, number][];
  segments: [string, number][];
  unit: 'currency' | 'count' | 'percent';
  label: string;
  compact?: boolean;
};

const palette = ['var(--color-brand-500)', '#0d9488', '#e59a29', '#9f5474', '#5496d8', '#725ba3', '#64748b'];
const compactNumber = new Intl.NumberFormat('fr-FR', {
  notation: 'compact',
  maximumFractionDigits: 2,
});
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

function dateLabel(key: string, full = true, year = false) {
  const day = key.length > 7;
  const date = new Date((day ? key : key + '-01') + 'T12:00:00');
  return date
    .toLocaleDateString('fr-FR', {
      day: day ? 'numeric' : undefined,
      month: full ? 'long' : 'short',
      year: full ? 'numeric' : year ? '2-digit' : undefined,
    })
    .replace('.', '');
}

function axis(max: number, unit: Props['unit'], target: number) {
  if (unit === 'percent') return { step: 25, count: 4 };
  const raw = (max || 1) / target;
  const base = 10 ** Math.floor(Math.log10(raw));
  const nice = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((n) => n * base >= raw) ?? 10;
  const step = unit === 'count' ? Math.ceil(nice * base) : Math.max(0.01, nice * base);
  return { step, count: Math.ceil((max || 1) / step) };
}

export function StatsChart(props: Props) {
  const { chart, buckets, segments, unit, label, compact } = props;
  const moneyOrCount = (value: number) =>
    unit === 'currency' ? formatCurrency(value) : number.format(value);
  const format = (value: number) => moneyOrCount(value) + (unit === 'percent' ? ' %' : '');
  const height = compact ? 155 : 245;
  const total = segments.reduce((sum, [, v]) => sum + v, 0);
  if (!buckets.length || (chart === 'camembert' && total <= 0))
    return (
      <div
        className="grid place-items-center text-center text-sm text-slate-500"
        style={{ height }}
      >
        Aucune donnée à afficher sur cette période.
      </div>
    );
  if (chart === 'tableau')
    return (
      <div className="overflow-auto rounded-lg border border-slate-200" style={{ height }}>
        <table className="w-full text-left text-sm tabular-nums">
          <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600">
            <tr>
              <th className="px-4 py-2.5 font-medium">
                {buckets[0][0].length > 7 ? 'Jour' : 'Mois'}
              </th>
              <th className="px-4 py-2.5 text-right font-medium">{label}</th>
            </tr>
          </thead>
          <tbody>
            {buckets.map(([key, value]) => (
              <tr key={key} className="hover:bg-brand-50/50 border-t border-slate-100">
                <td className="px-4 py-2 capitalize">{dateLabel(key)}</td>
                <td className="px-4 py-2 text-right font-medium">{format(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  if (chart === 'camembert')
    return <Breakdown segments={segments} format={moneyOrCount} total={total} />;
  return (
    <Timeline
      key={label + chart + buckets[0][0] + buckets.length}
      {...props}
      format={format}
      height={height}
    />
  );
}

function Timeline({
  buckets,
  unit,
  label,
  compact,
  chart,
  height,
  format,
}: Props & { height: number; format: (v: number) => string }) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<number | null>(null);
  const gradient = useId();
  useLayoutEffect(() => {
    const element = container.current!;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const n = buckets.length;
  const last = n - 1;
  const max = buckets.reduce((m, [, v]) => Math.max(m, v), 0);
  const { step, count } = axis(max, unit, compact ? 3 : 4);
  const tickLabel = (v: number) =>
    compactNumber.format(v) + (unit === 'currency' ? ' €' : unit === 'percent' ? ' %' : '');
  const ticks = Array.from({ length: count + 1 }, (_, i) => tickLabel(step * i));
  const left = Math.max(...ticks.map((t) => t.length)) * 7 + 13;
  const bottom = height - 28;
  const right = width - 8;
  const plot = Math.max(1, right - left);
  const column = plot / n;
  const barWidth = Math.min(compact ? 24 : 46, column * 0.62);
  const x = (i: number) => left + (i + 0.5) * column;
  const y = (value: number) => bottom - (value / (step * count)) * (bottom - 14);
  const year = buckets[0][0].slice(0, 4) !== buckets[last][0].slice(0, 4) && !compact;
  const labelWidth = year ? 74 : buckets[0][0].length > 7 ? 53 : 38;
  const tickCount = Math.min(n, Math.max(2, Math.floor(plot / labelWidth)));
  const indices = Array.from({ length: tickCount }, (_, i) =>
    Math.round((i * last) / Math.max(1, tickCount - 1)),
  );
  const points = buckets.map(([, v], i) => x(i) + ',' + y(v)).join(' ');
  const inspect = (event: PointerEvent<HTMLDivElement>) => {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    setActive(px < left || px > right ? null : Math.min(last, Math.floor((px - left) / column)));
  };
  const selected = active ?? last;
  const [date, value] = buckets[selected];
  const tipWidth = Math.min(176, width);
  return (
    <div
      ref={container}
      style={{ height }}
      className="relative w-full touch-pan-y rounded-lg tabular-nums select-none"
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={selected}
      aria-valuetext={dateLabel(date) + ' · ' + format(value)}
      tabIndex={0}
      onFocus={() => setActive((a) => a ?? last)}
      onBlur={() => setActive(null)}
      onPointerMove={inspect}
      onPointerDown={inspect}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'touch') setActive(null);
      }}
      onKeyDown={(e) => {
        const next: Record<string, number> = {
          ArrowLeft: selected - 1,
          ArrowDown: selected - 1,
          ArrowRight: selected + 1,
          ArrowUp: selected + 1,
          Home: 0,
          End: last,
        };
        if (e.key in next) {
          e.preventDefault();
          setActive(Math.max(0, Math.min(last, next[e.key])));
        }
      }}
    >
      {width > 0 && (
        <svg
          aria-hidden="true"
          width="100%"
          height={height}
          className="cursor-crosshair overflow-visible text-[11px]"
        >
          <defs>
            <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="var(--color-brand-500)" stopOpacity=".16" />
              <stop offset="1" stopColor="var(--color-brand-500)" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {ticks.map((tick, i) => (
            <g key={i}>
              <line
                x1={left}
                x2={right}
                y1={y(i * step)}
                y2={y(i * step)}
                stroke={i ? '#e2e8f0' : '#cbd5e1'}
                strokeDasharray={i ? '4 4' : undefined}
              />
              <text x={left - 9} y={y(i * step) + 4} textAnchor="end" fill="#52627a">
                {tick}
              </text>
            </g>
          ))}
          <line x1={left} x2={left} y1={14} y2={bottom} stroke="#cbd5e1" />
          {indices.map((i) => (
            <text
              key={i}
              x={Math.max(left + 8, Math.min(x(i), width - labelWidth / 2))}
              y={height - 7}
              textAnchor="middle"
              fill="#52627a"
            >
              {dateLabel(buckets[i][0], false, year)}
            </text>
          ))}
          {active !== null && (
            <line
              x1={x(active)}
              x2={x(active)}
              y1={14}
              y2={bottom}
              stroke="#94a3b8"
              strokeDasharray="3 3"
            />
          )}
          {chart === 'barres' ? (
            buckets.map(([key, v], i) => (
              <rect
                key={key}
                x={x(i) - barWidth / 2}
                y={y(v)}
                height={bottom - y(v)}
                width={barWidth}
                rx={Math.min(4, barWidth / 4)}
                className={
                  active === i
                    ? 'fill-brand-700'
                    : active === null
                      ? 'fill-brand-500'
                      : 'fill-brand-300'
                }
              />
            ))
          ) : (
            <>
              <polygon
                points={x(0) + ',' + bottom + ' ' + points + ' ' + x(last) + ',' + bottom}
                fill={'url(#' + gradient + ')'}
              />
              <polyline
                points={points}
                fill="none"
                stroke="var(--color-brand-500)"
                strokeWidth={2.5}
                strokeLinejoin="round"
              />
              {buckets.map(([key, v], i) =>
                column > 19 || i === active ? (
                  <circle
                    key={key}
                    cx={x(i)}
                    cy={y(v)}
                    r={active === i ? 5 : 3.5}
                    stroke="var(--color-brand-500)"
                    strokeWidth={2.2}
                    fill="white"
                  />
                ) : null,
              )}
            </>
          )}
        </svg>
      )}
      {active !== null && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-10 rounded-lg bg-slate-900 px-3 py-2 text-center text-white shadow-lg"
          style={{
            width: tipWidth,
            left: Math.min(width - tipWidth, Math.max(0, x(active) - tipWidth / 2)),
            top: Math.max(0, y(value) - 71),
          }}
        >
          <div className="text-xs text-slate-300 first-letter:uppercase">{dateLabel(date)}</div>
          <div className="text-sm font-semibold">{format(value)}</div>
        </div>
      )}
    </div>
  );
}

function Breakdown({
  segments,
  total,
  format,
}: {
  segments: Props['segments'];
  total: number;
  format: (v: number) => string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const current = segments.find(([label]) => selected === label);
  const share = (v: number) => number.format((v / total) * 100) + ' %';
  return (
    <div className="flex flex-col items-center justify-center gap-3 sm:h-[245px] sm:flex-row sm:gap-12">
      <div className="relative size-44 shrink-0 sm:size-52">
        <svg
          viewBox="0 0 100 100"
          className="-rotate-90"
          aria-hidden="true"
          onPointerLeave={(e) => {
            if (e.pointerType !== 'touch') setSelected(null);
          }}
        >
          {segments.map(([label, v], i) => {
            const offset =
              (segments.slice(0, i).reduce((s, [, amount]) => s + amount, 0) / total) * 100;
            return (
              <circle
                key={label}
                cx="50"
                cy="50"
                r="40"
                fill="none"
                stroke={palette[i % palette.length]}
                strokeWidth={label === selected ? 17 : 14}
                opacity={current && label !== selected ? 0.46 : 1}
                pathLength={100}
                strokeDasharray={(v / total) * 100 + ' 100'}
                strokeDashoffset={-offset}
                onPointerEnter={() => setSelected(label)}
                onPointerDown={() => setSelected(label)}
              />
            );
          })}
        </svg>
        <div
          className="pointer-events-none absolute inset-[18%] flex flex-col items-center justify-center text-center tabular-nums"
          role={current ? 'tooltip' : undefined}
        >
          <span className="text-xs text-slate-500">{current?.[0] ?? 'Total'}</span>
          <strong className="mt-1 text-sm tracking-tight">{format(current?.[1] ?? total)}</strong>
        </div>
      </div>
      <div className="w-full sm:max-w-sm">
        {segments.map(([label, v], i) => (
          <button
            key={label}
            type="button"
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-xs tabular-nums hover:bg-slate-50 aria-pressed:bg-slate-100"
            aria-pressed={selected === label}
            onFocus={() => setSelected(label)}
            onBlur={() => setSelected(null)}
            onPointerEnter={() => setSelected(label)}
            onPointerLeave={() => setSelected(null)}
            onClick={() => setSelected(label)}
          >
            <span
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: palette[i % palette.length] }}
            />
            {label}
            <strong className="ml-auto font-semibold">{format(v)}</strong>
            <span className="w-16 text-right text-slate-500">{share(v)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
