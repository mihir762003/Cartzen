import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteError,
} from "react-router";

import { googleFontsCssHref } from "./modules/icart/shared";
import appCss from "./styles/app.css?inline";

export default function App() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <link rel="icon" type="image/svg+xml" href="/cartzen-icon.svg" />
        <link rel="preconnect" href="https://cdn.shopify.com/" />
        <link
          rel="stylesheet"
          href="https://cdn.shopify.com/static/fonts/inter/v4/styles.css"
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href={googleFontsCssHref()}
        />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600&family=Red+Hat+Text:wght@500;600;700&family=Spline+Sans+Mono:wght@400;500&display=swap"
        />
        <Meta />
        <Links />
        <style
          id="cfg-app-styles"
          dangerouslySetInnerHTML={{ __html: appCss }}
        />
      </head>
      <body>
        <Outlet />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const detail = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "Unexpected navigation error.";
  const isNetworkFetch =
    /failed to fetch|networkerror|load failed|loading chunk|dynamically imported module/i.test(
      detail,
    );

  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <title>Cartzen</title>
        <style
          id="cfg-app-styles"
          dangerouslySetInnerHTML={{ __html: appCss }}
        />
      </head>
      <body>
        <div className="upcart-admin-shell">
          <main className="upcart-admin-main" style={{ maxWidth: "680px" }}>
            <section className="upcart-support-card">
              <h1 className="upcart-admin-h1" style={{ fontSize: "20px", lineHeight: "26px" }}>
                {isNetworkFetch ? "Connection interrupted" : "Unable to load Cartzen"}
              </h1>
              <p className="upcart-admin-sub" style={{ marginTop: 0 }}>
                {isNetworkFetch
                  ? "The browser could not reach the Cartzen server (for example, if the local dev server restarted or disconnected). Make sure `shopify app dev` is running and click Reload Page."
                  : detail}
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
        <Scripts />
      </body>
    </html>
  );
}
