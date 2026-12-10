import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export function AnimatedNumber({ value, decimals = 1 }: { value: number; decimals?: number }) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 600);
      const cur = a + (value - a) * (1 - Math.pow(1 - k, 3));
      setV(cur);
      from.current = cur;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{v.toFixed(decimals)}</>;
}

export function Sparkline({ data, color }: { data: number[]; color: string }) {
  if (data.length < 2) return <div className="h-8" />;
  const min = Math.min(...data),
    max = Math.max(...data);
  const r = max - min || 1;
  const pts = data
    .map((d, i) => `${(i / (data.length - 1)) * 100},${30 - ((d - min) / r) * 26 - 2}`)
    .join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="h-8 w-full" aria-hidden>
      <polyline points={`0,30 ${pts} 100,30`} fill={color} opacity={0.12} />
      <polyline
        points={pts}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function KpiCard({
  icon,
  label,
  value,
  unit,
  decimals = 1,
  spark,
  color = "var(--ocean)",
  note,
  children,
}: {
  icon: ReactNode;
  label: string;
  value?: number;
  unit?: string;
  decimals?: number;
  spark?: number[];
  color?: string;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <motion.div layout className="rounded-2xl border bg-card p-4 shadow-soft">
      <div className="flex items-center justify-between text-muted-foreground">
        <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-secondary text-deep">
          {icon}
        </span>
      </div>
      {children ?? (
        <p className="mt-2 font-display text-2xl font-bold sm:text-3xl">
          <AnimatedNumber value={value ?? 0} decimals={decimals} />
          {unit && <span className="ml-1 text-sm font-medium text-muted-foreground">{unit}</span>}
        </p>
      )}
      {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
      {spark && (
        <div className="mt-2">
          <Sparkline data={spark} color={color} />
        </div>
      )}
    </motion.div>
  );
}

export function RadialGauge({ value }: { value: number }) {
  const R = 80,
    cx = 100,
    cy = 100;
  const start = -210,
    sweep = 240;
  const pt = (deg: number, r = R) => {
    const a = (deg * Math.PI) / 180;
    return [
      Math.round((cx + r * Math.cos(a)) * 100) / 100,
      Math.round((cy + r * Math.sin(a)) * 100) / 100,
    ];
  };
  const arc = (a0: number, a1: number) => {
    const [x0, y0] = pt(a0),
      [x1, y1] = pt(a1);
    return `M${x0} ${y0} A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}`;
  };
  const at = (p: number) => start + (sweep * p) / 100;
  const ang = at(Math.min(100, Math.max(0, value)));
  const [nx, ny] = pt(ang, R - 22);
  const color = value > 75 ? "var(--critical)" : value >= 40 ? "var(--warn)" : "var(--leaf)";
  return (
    <svg
      viewBox="0 0 200 170"
      className="w-full max-w-[280px]"
      role="img"
      aria-label={`Filter load ${value.toFixed(0)} percent`}
    >
      <path
        d={arc(at(0), at(40))}
        stroke="var(--leaf)"
        strokeWidth="14"
        fill="none"
        opacity="0.35"
        strokeLinecap="round"
      />
      <path
        d={arc(at(40), at(75))}
        stroke="var(--warn)"
        strokeWidth="14"
        fill="none"
        opacity="0.35"
      />
      <path
        d={arc(at(75), at(100))}
        stroke="var(--critical)"
        strokeWidth="14"
        fill="none"
        opacity="0.35"
        strokeLinecap="round"
      />
      <path
        d={arc(at(0), Math.max(at(0.5), ang))}
        stroke={color}
        strokeWidth="14"
        fill="none"
        strokeLinecap="round"
        style={{ transition: "all .6s" }}
      />
      {[40, 75].map((m) => {
        const [a, b] = pt(at(m), R + 12),
          [c, d] = pt(at(m), R - 12);
        return (
          <g key={m}>
            <line x1={a} y1={b} x2={c} y2={d} stroke="var(--foreground)" strokeWidth="2" />
            <text
              x={pt(at(m), R + 22)[0]}
              y={pt(at(m), R + 22)[1]}
              fontSize="9"
              textAnchor="middle"
              fill="var(--muted-foreground)"
            >
              {m}
            </text>
          </g>
        );
      })}
      <line
        x1={cx}
        y1={cy}
        x2={nx}
        y2={ny}
        stroke="var(--foreground)"
        strokeWidth="3"
        strokeLinecap="round"
        style={{ transition: "all .6s" }}
      />
      <circle cx={cx} cy={cy} r="6" fill="var(--foreground)" />
      <text
        x={cx}
        y={cy + 38}
        textAnchor="middle"
        fontSize="28"
        fontWeight="700"
        fill="var(--foreground)"
        fontFamily="var(--font-display)"
      >
        {value.toFixed(0)}%
      </text>
      <text x={cx} y={cy + 54} textAnchor="middle" fontSize="9" fill="var(--muted-foreground)">
        FILTER LOAD
      </text>
    </svg>
  );
}

export function Panel({
  title,
  icon,
  children,
  className,
  action,
}: {
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section className={cn("rounded-2xl border bg-card p-4 shadow-soft sm:p-5", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          {icon}
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}
