interface ProFeatureGateProps {
  title: string;
  description: string;
  requiredPlan?: string;
}

export function ProFeatureGate({
  title,
  description,
  requiredPlan = "Pro",
}: ProFeatureGateProps) {
  return (
    <div className="cfg-pro-lock">
      <div className="cfg-inline-actions">
        <span className="cfg-pill cfg-pill-pro">
          {requiredPlan.toUpperCase()} FEATURE
        </span>
      </div>
      <h3 className="cfg-card-title">{title}</h3>
      <p className="cfg-card-desc">{description}</p>
      <div>
        <s-button href="/app/settings" variant="primary">
          Upgrade to {requiredPlan}
        </s-button>
      </div>
    </div>
  );
}
