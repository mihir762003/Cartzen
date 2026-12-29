import { useNavigate } from "react-router";

interface ProFeatureGateProps {
  title: string;
  description: string;
  requiredPlan?: string;
  onUpgrade?: () => void;
}

export function ProFeatureGate({
  title,
  description,
  requiredPlan = "Pro",
  onUpgrade,
}: ProFeatureGateProps) {
  const navigate = useNavigate();

  const handleUpgrade = () => {
    if (onUpgrade) {
      onUpgrade();
      return;
    }
    navigate("/app/settings?section=plans");
  };

  return (
    <s-section accessibilityLabel={title}>
      <s-box padding="base" background="subdued" borderRadius="base">
        <s-stack gap="small">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-badge tone="info">{requiredPlan} feature</s-badge>
            <s-heading>{title}</s-heading>
          </s-stack>
          <s-text color="subdued">{description}</s-text>
          <div>
            <s-button type="button" onClick={handleUpgrade} variant="primary">
              Upgrade to {requiredPlan}
            </s-button>
          </div>
        </s-stack>
      </s-box>
    </s-section>
  );
}
