/**
 * Cartzen app brand mark rendered cleanly inside embedded Shopify Admin surfaces.
 */
export function CartzenLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-label="Cartzen"
      style={{ flexShrink: 0, display: "block" }}
    >
      <rect width="64" height="64" rx="16" fill="#008060" />
      <path
        d="M19 23.5h26l-2.3 21.2a4 4 0 0 1-3.98 3.56H25.28a4 4 0 0 1-3.98-3.56L19 23.5Z"
        fill="#ffffff"
        fillOpacity="0.18"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M25.5 23.5v-3.8a6.5 6.5 0 0 1 13 0v3.8"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M27.5 34.5h9l-7.5 7h8"
        stroke="#ffffff"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
