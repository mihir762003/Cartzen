import { createContext, useContext, useState } from "react";
import { useRevalidator } from "react-router";

import type { LiveThemeEmbedStatus } from "../../modules/icart/theme-embed.server";

const DEFAULT_STATUS: LiveThemeEmbedStatus = {
  status: "disabled",
  enabled: false,
  themeId: null,
  themeName: null,
  deepLinkUrl: "",
  checkedAt: "",
  error: null,
};

const ThemeEmbedContext = createContext<LiveThemeEmbedStatus>(DEFAULT_STATUS);

export const ThemeEmbedProvider = ThemeEmbedContext.Provider;

export function useThemeEmbedStatus(): LiveThemeEmbedStatus {
  return useContext(ThemeEmbedContext);
}

interface ThemeEmbedBannerProps {
  compact?: boolean;
}

export function ThemeEmbedBanner({ compact = false }: ThemeEmbedBannerProps) {
  const embedStatus = useThemeEmbedStatus();
  const revalidator = useRevalidator();
  const [checkedCount, setCheckedCount] = useState(0);

  if (embedStatus.status === "enabled") {
    return null;
  }

  const isMissingScope = embedStatus.status === "missing_scope";
  const isDisabled = embedStatus.status === "disabled";
  const themeLabel = embedStatus.themeName ? ` (${embedStatus.themeName})` : "";
  const title = isMissingScope
    ? "Grant theme permission to verify live app embed status"
    : isDisabled
      ? `Cartzen Slide Cart app embed is turned off on your live theme${themeLabel}`
      : "Could not verify live theme app embed status";

  if (compact) {
    return (
      <div className="icart-embed-banner">
        <div className="icart-embed-banner-body" role="status">
          <span aria-hidden="true">
            <s-icon type="alert-triangle" tone="warning" />
          </span>
          <strong className="icart-embed-banner-title">{title}</strong>
        </div>
        {embedStatus.deepLinkUrl ? (
          <s-button
            href={embedStatus.deepLinkUrl}
            target="_blank"
            variant="primary"
          >
            Turn on in App Settings
          </s-button>
        ) : null}
      </div>
    );
  }

  const isChecking = revalidator.state !== "idle";
  const handleRefreshStatus = () => {
    setCheckedCount((c) => c + 1);
    revalidator.revalidate();
  };

  const checkedFeedback =
    checkedCount > 0 && !isChecking
      ? ` Last check completed: still turned off on${themeLabel || " your live theme"}. Save changes inside Shopify Theme Editor first.`
      : "";

  const description = isMissingScope
    ? `Re-approve permissions or open Theme App Settings below to turn on Cartzen Slide Cart on your live theme.${checkedFeedback}`
    : `Turn on and save Cartzen Slide Cart in Customize -> App embeds so shoppers see your cart drawer on your live store. Testing on a duplicate/unpublished theme with the embed enabled will continue working normally.${checkedFeedback}`;

  return (
    <s-banner tone={isDisabled ? "critical" : "warning"} heading={title}>
      <s-stack gap="small">
        <s-text>{description}</s-text>
        <s-stack direction="inline" gap="small" alignItems="center">
          <s-button
            variant="secondary"
            disabled={isChecking || undefined}
            loading={isChecking || undefined}
            onClick={handleRefreshStatus}
          >
            {isChecking ? "Checking..." : "Refresh status"}
          </s-button>
          {embedStatus.deepLinkUrl ? (
            <s-button
              href={embedStatus.deepLinkUrl}
              target="_blank"
              icon="external"
              variant="primary"
            >
              Turn on in App Settings
            </s-button>
          ) : null}
        </s-stack>
      </s-stack>
    </s-banner>
  );
}
