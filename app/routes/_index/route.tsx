import { useEffect } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { redirect, useNavigate } from "react-router";

import { CartzenLogo } from "../../components/shared/CartzenLogo";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const referer = request.headers.get("referer") ?? "";

  const isShopifyEmbedded =
    url.searchParams.has("shop") ||
    url.searchParams.has("host") ||
    url.searchParams.has("embedded") ||
    url.searchParams.has("id_token") ||
    request.headers.has("authorization") ||
    request.headers.get("sec-fetch-dest") === "iframe" ||
    referer.includes("shopify.com") ||
    referer.includes("/app");

  if (isShopifyEmbedded) {
    throw redirect(`/app${url.search}`);
  }

  return null;
};

// Redirect embedded or framed loads automatically; unembedded root shows launch instructions.
export default function Landing() {
  const navigate = useNavigate();

  useEffect(() => {
    if (window.self !== window.top || window.location.search.length > 0) {
      navigate(`/app${window.location.search}`, { replace: true });
    }
  }, [navigate]);

  return (
    <main style={{ padding: "24px", fontFamily: "system-ui, sans-serif", display: "flex", alignItems: "center", gap: "14px" }}>
      <CartzenLogo size={40} />
      <div>
        <h1 style={{ margin: 0, fontSize: "20px" }}>Cartzen — Cart Drawer &amp; Upsell</h1>
        <p style={{ margin: "4px 0 0", color: "#4b5563" }}>Open Cartzen from the Apps section of your Shopify admin.</p>
      </div>
    </main>
  );
}
