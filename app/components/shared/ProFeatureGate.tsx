import { Link } from "react-router";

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
    <div className="upcart-pro-gate">
      <div>
        <span className="upcart-carts-pill upcart-carts-pill--active">
          {requiredPlan.toUpperCase()} FEATURE
        </span>
      </div>
      <h3 className="upcart-carts-section-title">{title}</h3>
      <p className="upcart-admin-sub">{description}</p>
      <div>
        <Link
          to="/app/settings"
          className="upcart-carts-btn-primary"
          style={{ textDecoration: "none" }}
        >
          Upgrade to {requiredPlan}
        </Link>
      </div>
    </div>
  );
}
