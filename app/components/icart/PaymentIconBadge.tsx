/**
 * Crisp inline SVG payment brand badges for Express Payments (no plain text pills).
 */
export function PaymentIconBadge({ name }: { name: string }) {
  const key = name.toLowerCase();

  if (key.includes("apple")) {
    return (
      <span className="icart-pay-badge" title="Apple Pay" aria-label="Apple Pay">
        <svg width="42" height="18" viewBox="0 0 42 18" aria-hidden="true">
          <path
            fill="#111827"
            d="M8.8 4.4c.5-.6.9-1.5.8-2.4-.8 0-1.7.5-2.3 1.2-.5.6-.9 1.5-.8 2.4.9.1 1.8-.5 2.3-1.2Zm1.9 5.9c0-1.6 1.3-2.3 1.3-2.4-.7-1-1.9-1.2-2.3-1.2-.9-.1-1.9.6-2.4.6-.5 0-1.3-.6-2.1-.6-1.1 0-2 .6-2.6 1.6-1.1 1.9-.3 4.8.8 6.4.5.8 1.2 1.6 2 1.6.8 0 1.1-.5 2.1-.5 1 0 1.3.5 2.1.5.9 0 1.4-.8 2-1.6.6-.9.9-1.8.9-1.8 0 0-1.8-.7-1.8-2.6Z"
          />
          <text x="15.5" y="13" fill="#111827" fontSize="9.5" fontWeight="700" fontFamily="system-ui,-apple-system,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("paypal")) {
    return (
      <span className="icart-pay-badge" title="PayPal" aria-label="PayPal">
        <svg width="48" height="18" viewBox="0 0 48 18" aria-hidden="true">
          <path fill="#003087" d="M5.4 3.2h3.4c1.6 0 2.6.8 2.3 2.4-.3 1.9-1.6 2.8-3.4 2.8H6.5L5.7 13H3.6L5.4 3.2Z" />
          <path fill="#009CDE" d="M7.6 5.6h3c1.4 0 2.2.7 2 2.1-.3 1.6-1.4 2.4-2.9 2.4H8.6L7.9 14H6l1.6-8.4Z" />
          <text x="15" y="12.5" fill="#003087" fontSize="8.5" fontWeight="800" fontStyle="italic" fontFamily="system-ui,-apple-system,sans-serif">
            Pay<tspan fill="#009CDE">Pal</tspan>
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("shop")) {
    return (
      <span
        className="icart-pay-badge"
        style={{ background: "#5A31F4", borderColor: "#5A31F4" }}
        title="Shop Pay"
        aria-label="Shop Pay"
      >
        <svg width="46" height="18" viewBox="0 0 46 18" aria-hidden="true">
          <text x="3" y="12.5" fill="#FFFFFF" fontSize="9" fontWeight="800" fontFamily="system-ui,-apple-system,sans-serif">
            shop
          </text>
          <rect x="26.5" y="3.5" width="17" height="11" rx="2.5" fill="#FFFFFF" />
          <text x="28.5" y="11.5" fill="#5A31F4" fontSize="7.2" fontWeight="800" fontFamily="system-ui,-apple-system,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("google") || key.includes("g pay")) {
    return (
      <span className="icart-pay-badge" title="Google Pay" aria-label="Google Pay">
        <svg width="42" height="18" viewBox="0 0 42 18" aria-hidden="true">
          <path fill="#4285F4" d="M13.6 9.2c0-.4 0-.7-.1-1H9.1v2h2.5c-.1.6-.5 1.1-1 1.4v1.2h1.6c1-.9 1.4-2.2 1.4-3.6Z" />
          <path fill="#34A853" d="M9.1 13.7c1.3 0 2.3-.4 3.1-1.1l-1.5-1.2c-.4.3-1 .5-1.6.5-1.2 0-2.3-.8-2.7-2H4.8v1.2c.8 1.5 2.4 2.6 4.3 2.6Z" />
          <path fill="#FBBC05" d="M6.4 9.9c-.1-.3-.2-.6-.2-.9s.1-.6.2-.9V6.9H4.8C4.5 7.5 4.3 8.2 4.3 9s.2 1.5.5 2.1l1.6-1.2Z" />
          <path fill="#EA4335" d="M9.1 6.1c.7 0 1.3.2 1.8.7l1.4-1.4c-.8-.8-1.9-1.2-3.2-1.2-1.9 0-3.5 1.1-4.3 2.7l1.6 1.2c.4-1.2 1.5-2 2.7-2Z" />
          <text x="16.5" y="12.6" fill="#5F6368" fontSize="9.2" fontWeight="600" fontFamily="system-ui,-apple-system,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("meta")) {
    return (
      <span className="icart-pay-badge" title="Meta Pay" aria-label="Meta Pay">
        <svg width="46" height="18" viewBox="0 0 46 18" aria-hidden="true">
          <path
            fill="none"
            stroke="#0064E0"
            strokeWidth="1.8"
            d="M4.5 11.8c0-2.7 1.6-5.3 3.4-5.3 1.4 0 2.3 1.3 3.3 3.2 1-1.9 1.9-3.2 3.3-3.2 1.8 0 3.4 2.6 3.4 5.3 0 1.4-.7 2.2-1.7 2.2-1.1 0-2-1-3-2.9l-.6-1-.6 1c-1 1.9-1.9 2.9-3 2.9-1 0-1.7-.8-1.7-2.2Z"
          />
          <text x="22" y="12.6" fill="#1C2B33" fontSize="9" fontWeight="700" fontFamily="system-ui,-apple-system,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("amazon")) {
    return (
      <span className="icart-pay-badge" title="Amazon Pay" aria-label="Amazon Pay">
        <svg width="48" height="18" viewBox="0 0 48 18" aria-hidden="true">
          <text x="4" y="10.5" fill="#232F3E" fontSize="8.2" fontWeight="800" fontFamily="system-ui,-apple-system,sans-serif">
            amazon
          </text>
          <path fill="none" stroke="#FF9900" strokeWidth="1.6" strokeLinecap="round" d="M6 13.5q9 3.5 18 0m-2-1 2.2.8-.9 2" />
          <text x="33" y="11" fill="#FF9900" fontSize="7.5" fontWeight="800" fontFamily="system-ui,-apple-system,sans-serif">
            pay
          </text>
        </svg>
      </span>
    );
  }

  return (
    <span className="icart-pay-badge" title={name} aria-label={name}>
      <svg width="36" height="18" viewBox="0 0 36 18" aria-hidden="true">
        <text x="4" y="12.8" fill="#1A1F71" fontSize="9.5" fontWeight="900" fontStyle="italic" fontFamily="system-ui,-apple-system,sans-serif">
          {name.slice(0, 4).toUpperCase()}
        </text>
      </svg>
    </span>
  );
}
