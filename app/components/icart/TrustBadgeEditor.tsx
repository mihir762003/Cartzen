import { useState } from "react";
import { DEFAULT_TRUST_BADGES, type TrustBadge } from "../../modules/icart/shared";
import { reorderWidgets } from "../../modules/icart/editor-draft";
import { EditorIcon } from "./EditorIcons";
import { useWidgetReorder } from "./useWidgetReorder";

export const BADGE_ICONS = {
  truck: "truck",
  returns: "subscriptions",
  shield: "trust_badges",
  payment: "express_payments",
} as const;

export function TrustBadgeEditor({
  badges = DEFAULT_TRUST_BADGES, onChange,
}: {
  badges?: TrustBadge[];
  onChange: (badges: TrustBadge[]) => void;
}) {
  const [openBadge, setOpenBadge] = useState<string | undefined>(badges[0]?.id);
  const order = badges.map((badge) => badge.id);
  const move = (source: string, target: string, after: boolean) => {
    const next = reorderWidgets(order, source, target, after);
    if (next !== order) onChange(next.map((id) => badges.find((badge) => badge.id === id)!));
  };
  const drag = useWidgetReorder(order, move);
  const update = (id: string, patch: Partial<TrustBadge>) =>
    onChange(badges.map((badge) => badge.id === id ? { ...badge, ...patch } : badge));

  return (
    <div className="cartzen-editor-style-group">
      <h3>Badges</h3>
      <div className="cartzen-editor-widget-list cartzen-editor-badge-list">
        {badges.map((badge, index) => (
          <section key={badge.id} className="cartzen-editor-module cartzen-editor-badge" data-movable>
            <button type="button" className="cartzen-editor-drag-handle" aria-label={`Reorder badge ${index + 1}`}
              aria-keyshortcuts="ArrowUp ArrowDown"
              onPointerDown={(event) => drag.start(event, badge.id)} onPointerMove={drag.move}
              onPointerUp={(event) => drag.finish(true, event.pointerId, event.clientY)}
              onPointerCancel={(event) => drag.finish(false, event.pointerId)}
              onLostPointerCapture={(event) => drag.finish(false, event.pointerId)}
              onKeyDown={(event) => {
                if (event.key === "Escape") drag.finish(false);
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                const after = event.key === "ArrowDown";
                const target = order[index + (after ? 1 : -1)];
                if (target) move(badge.id, target, after);
              }}><span aria-hidden="true">⠿</span></button>
            <div className="cartzen-editor-module-header">
              <h3><button type="button" className="cartzen-editor-module-trigger" aria-expanded={openBadge === badge.id}
                onClick={() => setOpenBadge(openBadge === badge.id ? undefined : badge.id)}>
                <span className="cartzen-editor-chevron" aria-hidden="true" /> Badge {index + 1} {badge.title ? `– ${badge.title}` : ""}
              </button></h3>
              <button type="button" className="cartzen-editor-pill" aria-label={`Remove badge ${index + 1}`}
                onClick={() => onChange(badges.filter((entry) => entry.id !== badge.id))}><EditorIcon name="trash" /></button>
            </div>
            <div className="icart-grid-2 cartzen-editor-module-body" hidden={openBadge !== badge.id}>
              <label className="icart-field">Title
                <input className="icart-input" value={badge.title} maxLength={100} onChange={(event) => update(badge.id, { title: event.currentTarget.value })} />
              </label>
              <label className="icart-field">Icon
                <select className="icart-select" value={badge.icon} onChange={(event) => update(badge.id, { icon: event.currentTarget.value as TrustBadge["icon"] })}>
                  <option value="truck">Shipping</option><option value="returns">Returns</option><option value="shield">Shield</option><option value="payment">Payment</option>
                </select>
              </label>
              {badge.subtitle ? <span className="cartzen-editor-badge-subtitle"><EditorIcon name={BADGE_ICONS[badge.icon]} />{badge.subtitle}</span> : null}
            </div>
          </section>
        ))}
      </div>
      <button type="button" className="cartzen-editor-pill" disabled={badges.length >= 6} onClick={() => {
        const id = crypto.randomUUID();
        onChange([...badges, { id, title: "", icon: "shield" }]);
        setOpenBadge(id);
      }}>Add badge</button>
    </div>
  );
}
