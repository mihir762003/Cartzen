import { useEffect } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import {
  isRouteErrorResponse,
  Outlet,
  useLoaderData,
  useRevalidator,
  useRouteError,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { ThemeEmbedProvider } from "../components/icart/ThemeEmbedStatus";
import { fetchLiveThemeEmbedStatus } from "../modules/icart/theme-embed.server";
import { requireShop } from "../modules/shops/require-shop.server";

// App Bridge supports rel="home", which the Polaris link typings omit.
const dashboardHomeLink = { href: "/app", rel: "home" };

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, shop } = await requireShop(request);
  const apiKey = process.env.SHOPIFY_API_KEY || "";
  const embedStatus = await fetchLiveThemeEmbedStatus(admin, shop.domain, apiKey);

  return { apiKey, embedStatus };
};

export default function App() {
  const { apiKey, embedStatus } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();

  useEffect(() => {
    const refreshOnReturn = () => {
      if (document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      if (revalidator.state === "idle") {
        revalidator.revalidate();
      }
    };
    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", refreshOnReturn);
    return () => {
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", refreshOnReturn);
    };
  }, [revalidator]);

  return (
    <AppProvider apiKey={apiKey}>
      <ThemeEmbedProvider value={embedStatus}>
        <s-app-nav>
          <s-link {...dashboardHomeLink}>Dashboard</s-link>
          <s-link href="/app/offers">Discounts</s-link>
          <s-link href="/app/sticky-cart">Sticky cart</s-link>
          <s-link href="/app/analytics">Analytics</s-link>
          <s-link href="/app/plan">Plan</s-link>
          <s-link href="/app/support">Support</s-link>
        </s-app-nav>
        <Outlet />
      </ThemeEmbedProvider>
    </AppProvider>
  );
}

function isShopifyBoundaryError(error: unknown): boolean {
  if (isRouteErrorResponse(error)) return true;
  if (!error || typeof error !== "object") return false;
  const ctorName = (error as { constructor?: { name?: string } }).constructor?.name;
  return ctorName === "ErrorResponse" || ctorName === "ErrorResponseImpl";
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  const error = useRouteError();
  if (isShopifyBoundaryError(error)) {
    return boundary.error(error);
  }
  const message =
    error instanceof Error ? error.message : "Unable to load this view right now.";
  const isNetworkFetch =
    /failed to fetch|networkerror|load failed|loading chunk|dynamically imported module/i.test(
      message,
    );

  return (
    <div className="upcart-admin-shell">
      <main className="upcart-admin-main" style={{ maxWidth: "680px" }}>
        <section className="upcart-support-card">
          <h1 className="upcart-admin-h1" style={{ fontSize: "20px", lineHeight: "26px" }}>
            {isNetworkFetch ? "Connection interrupted" : "Something went wrong"}
          </h1>
          <p className="upcart-admin-sub" style={{ marginTop: 0 }}>
            {isNetworkFetch
              ? "The browser could not reach the Cartzen app server while loading this page (for example if the local dev server restarted or disconnected)."
              : message}
          </p>
          <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", paddingTop: "4px" }}>
            <button
              type="button"
              className="upcart-support-submit-btn"
              onClick={() => window.location.reload()}
            >
              Reload Page
            </button>
            <a
              href="/app"
              className="upcart-support-mini-btn"
              style={{ height: "38px", textDecoration: "none" }}
            >
              Back to Dashboard
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
