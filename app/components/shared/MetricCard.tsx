interface MetricCardProps {
  label: string;
  value: string | number;
  hint?: string;
}

export function MetricCard({ label, value, hint }: MetricCardProps) {
  return (
    <div className="cfg-metric-card">
      <div className="cfg-metric-label">{label}</div>
      <div className="cfg-metric-value">{value}</div>
      {hint ? <div className="cfg-metric-hint">{hint}</div> : null}
    </div>
  );
}
