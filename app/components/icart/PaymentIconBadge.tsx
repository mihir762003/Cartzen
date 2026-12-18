/**
 * Crisp inline SVG authentic payment card/brand artwork for Express Payments.
 */
export function PaymentIconBadge({ name, variant = "chip" }: { name: string; variant?: "chip" | "card" }) {
  const key = name.toLowerCase();
  const isCard = variant === "card";
  const cls = isCard ? "icart-pay-badge is-card" : "icart-pay-badge";

  if (key.includes("apple")) {
    return (
      <span
        className={cls}
        style={{ background: "#000000", borderColor: "#000000" }}
        title="Apple Pay"
        aria-label="Apple Pay"
      >
        <svg width="56" height="20" viewBox="0 0 60 22" aria-hidden="true">
          <path
            fill="#FFFFFF"
            d="M15.4 5.7c.5-.6.9-1.5.8-2.4-.8 0-1.7.5-2.3 1.2-.5.6-.9 1.5-.8 2.4.9.1 1.8-.5 2.3-1.2Zm1.9 5.9c0-1.6 1.3-2.3 1.3-2.4-.7-1-1.9-1.2-2.3-1.2-.9-.1-1.9.6-2.4.6-.5 0-1.3-.6-2.1-.6-1.1 0-2 .6-2.6 1.6-1.1 1.9-.3 4.8.8 6.4.5.8 1.2 1.6 2 1.6.8 0 1.1-.5 2.1-.5 1 0 1.3.5 2.1.5.9 0 1.4-.8 2-1.6.6-.9.9-1.8.9-1.8 0 0-1.8-.7-1.8-2.6Z"
          />
          <text x="23" y="15.2" fill="#FFFFFF" fontSize="11.5" fontWeight="600" fontFamily="-apple-system,BlinkMacSystemFont,system-ui,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("google") || key.includes("g pay")) {
    return (
      <span className={cls} title="Google Pay" aria-label="Google Pay">
        <svg width="54" height="20" viewBox="0 0 58 22" aria-hidden="true">
          <path fill="#4285F4" d="M18.8 11.2c0-.4 0-.8-.1-1.2h-4.9v2.2h2.8c-.1.7-.5 1.3-1.1 1.7v1.4h1.8c1.1-1 1.5-2.5 1.5-4.1Z" />
          <path fill="#34A853" d="M13.8 16.4c1.5 0 2.7-.5 3.6-1.3l-1.8-1.4c-.5.3-1.1.5-1.8.5-1.4 0-2.6-.9-3-2.2H9v1.4c.9 1.8 2.8 3 4.8 3Z" />
          <path fill="#FBBC05" d="M10.8 12c-.1-.3-.2-.7-.2-1s.1-.7.2-1V8.6H9c-.4.7-.6 1.5-.6 2.4s.2 1.7.6 2.4l1.8-1.4Z" />
          <path fill="#EA4335" d="M13.8 7.8c.8 0 1.5.3 2.1.8l1.6-1.6c-1-.9-2.2-1.4-3.7-1.4-2 0-3.9 1.2-4.8 3l1.8 1.4c.4-1.3 1.6-2.2 3-2.2Z" />
          <text x="22" y="15.2" fill="#3C4043" fontSize="11.5" fontWeight="600" fontFamily="system-ui,-apple-system,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("shop")) {
    return (
      <span
        className={cls}
        style={{ background: "#5A31F4", borderColor: "#5A31F4" }}
        title="Shop Pay"
        aria-label="Shop Pay"
      >
        <svg width="62" height="20" viewBox="0 0 64 22" aria-hidden="true">
          <text x="4" y="14.8" fill="#FFFFFF" fontSize="11.5" fontWeight="800" letterSpacing="-0.3" fontFamily="system-ui,-apple-system,sans-serif">
            shop
          </text>
          <rect x="34.5" y="4.2" width="24" height="13.5" rx="3.2" fill="#FFFFFF" />
          <text x="37.8" y="13.8" fill="#5A31F4" fontSize="9.2" fontWeight="800" fontFamily="system-ui,-apple-system,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("paypal")) {
    return (
      <span className={cls} title="PayPal" aria-label="PayPal">
        <svg width="60" height="20" viewBox="0 0 64 22" aria-hidden="true">
          <path fill="#003087" d="M6.8 4.2h4.1c1.9 0 3.1 1 2.7 2.9-.4 2.2-1.9 3.3-4.1 3.3H8.1l-.9 5.5H4.7L6.8 4.2Z" />
          <path fill="#009CDE" d="M9.4 7h3.6c1.7 0 2.7.9 2.4 2.6-.3 1.9-1.7 2.9-3.5 2.9h-1.3l-.8 4.6H7.6L9.4 7Z" />
          <text x="19.5" y="15.1" fill="#003087" fontSize="10.8" fontWeight="800" fontStyle="italic" fontFamily="system-ui,-apple-system,sans-serif">
            Pay<tspan fill="#009CDE">Pal</tspan>
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("visa")) {
    return (
      <span className={cls} title="Visa" aria-label="Visa">
        <svg width="50" height="20" viewBox="0 0 56 22" aria-hidden="true">
          <polygon fill="#F7B600" points="7,6 13.5,6 11,9.2" />
          <text x="12" y="15.8" fill="#1A1F71" fontSize="12.5" fontWeight="900" fontStyle="italic" letterSpacing="0.4" fontFamily="system-ui,-apple-system,sans-serif">
            VISA
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("master")) {
    return (
      <span className={cls} title="Mastercard" aria-label="Mastercard">
        <svg width="46" height="20" viewBox="0 0 48 22" aria-hidden="true">
          <circle cx="18.5" cy="11" r="7.5" fill="#EB001B" />
          <circle cx="29.5" cy="11" r="7.5" fill="#F79E1B" fillOpacity="0.92" />
          <path fill="#FF5F00" d="M24 5.2a7.5 7.5 0 0 0 0 11.6 7.5 7.5 0 0 0 0-11.6Z" />
        </svg>
      </span>
    );
  }

  if (key.includes("amex") || key.includes("american")) {
    return (
      <span className={cls} style={{ background: "#016FD0", borderColor: "#016FD0" }} title="American Express" aria-label="American Express">
        <svg width="52" height="20" viewBox="0 0 54 22" aria-hidden="true">
          <text x="7" y="15" fill="#FFFFFF" fontSize="10.5" fontWeight="900" letterSpacing="0.6" fontFamily="system-ui,-apple-system,sans-serif">
            AMEX
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("meta")) {
    return (
      <span className={cls} title="Meta Pay" aria-label="Meta Pay">
        <svg width="56" height="20" viewBox="0 0 58 22" aria-hidden="true">
          <path
            fill="none"
            stroke="#0064E0"
            strokeWidth="2.1"
            d="M6.5 14.3c0-3.2 1.9-6.3 4-6.3 1.7 0 2.7 1.6 3.9 3.8 1.2-2.2 2.2-3.8 3.9-3.8 2.1 0 4 3.1 4 6.3 0 1.7-.8 2.6-2 2.6-1.3 0-2.4-1.2-3.6-3.4l-.7-1.2-.7 1.2c-1.2 2.2-2.3 3.4-3.6 3.4-1.2 0-2-.9-2-2.6Z"
          />
          <text x="27" y="15.2" fill="#1C2B33" fontSize="11" fontWeight="700" fontFamily="system-ui,-apple-system,sans-serif">
            Pay
          </text>
        </svg>
      </span>
    );
  }

  if (key.includes("amazon")) {
    return (
      <span className={cls} title="Amazon Pay" aria-label="Amazon Pay">
        <svg width="60" height="20" viewBox="0 0 62 22" aria-hidden="true">
          <text x="4" y="12.5" fill="#232F3E" fontSize="10" fontWeight="800" fontFamily="system-ui,-apple-system,sans-serif">
            amazon
          </text>
          <path fill="none" stroke="#FF9900" strokeWidth="1.9" strokeLinecap="round" d="M7 16q11 4.2 22 0m-2.3-1.1 2.5.9-1 2.3" />
          <text x="42" y="13" fill="#FF9900" fontSize="9.2" fontWeight="800" fontFamily="system-ui,-apple-system,sans-serif">
            pay
          </text>
        </svg>
      </span>
    );
  }

  return (
    <span className={cls} title={name} aria-label={name}>
      <svg width="46" height="20" viewBox="0 0 48 22" aria-hidden="true">
        <text x="5" y="15.2" fill="#1A1F71" fontSize="11" fontWeight="900" fontStyle="italic" fontFamily="system-ui,-apple-system,sans-serif">
          {name.slice(0, 4).toUpperCase()}
        </text>
      </svg>
    </span>
  );
}
