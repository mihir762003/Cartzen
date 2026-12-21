import { createContext, useContext } from "react";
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

  if (embedStatus.status === "enabled") {
    return null;
  }

  const isMissingScope = embedStatus.status === "missing_scope";
  const isError = embedStatus.status === "disabled";
  const isChecking = revalidator.state !== "idle";

  const themeLabel = embedStatus.themeName ? ` (${embedStatus.themeName})` : "";
  const title = isMissingScope
    ? "Grant theme permission to verify live app embed status"
    : isError
      ? `Cartzen Slide Cart app embed is turned off on your live theme${themeLabel}`
      : "Could not verify live theme app embed status";

  const description = isMissingScope
    ? "Re-approve permissions or open Theme App Settings below to turn on Cartzen Slide Cart on your live theme."
    : "Turn on and save Cartzen Slide Cart in Customize -> App embeds so shoppers see your cart drawer on your live store. Testing on a duplicate/unpublished theme with the embed enabled will continue working normally.";

  return (
    <div
      role="alert"
      className={`icart-embed-banner ${isError ? "is-error" : "is-warning"} ${compact ? "is-compact" : ""}`}
    >
      <div className="icart-embed-banner-body">
        <span className="icart-embed-banner-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
          </svg>
        </span>
        <div className="icart-embed-banner-text">
          <strong className="icart-embed-banner-title">{title}</strong>
          {!compact ? <p className="icart-embed-banner-desc">{description}</p> : null}
        </div>
      </div>
      <div className="icart-embed-banner-actions">
        <button
          type="button"
          className="icart-embed-banner-refresh"
          disabled={isChecking}
          onClick={() => revalidator.revalidate()}
        >
          {isChecking ? "Checking..." : "Refresh status"}
        </button>
        {embedStatus.deepLinkUrl ? (
          <a
            href={embedStatus.deepLinkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="icart-embed-banner-cta"
          >
            Turn on in App Settings
          </a>
        ) : null}
      </div>
    </div>
  );
}
