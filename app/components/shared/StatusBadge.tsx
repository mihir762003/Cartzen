import type { CartStatusValue } from "../../modules/icart/shared";

const STATUS_LABELS: Record<CartStatusValue, string> = {
  ACTIVE: "Active",
  DRAFT: "Draft",
};

const STATUS_TONES: Record<CartStatusValue, "success" | "info"> = {
  ACTIVE: "success",
  DRAFT: "info",
};

export function StatusBadge({ status }: { status: CartStatusValue }) {
  return <s-badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</s-badge>;
}
