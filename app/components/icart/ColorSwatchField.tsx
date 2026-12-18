import { useState } from "react";

interface ColorSwatchFieldProps {
  label: string;
  name: string;
  defaultValue: string;
  onChange?: (hex: string) => void;
}

function toFullHex(raw: string): string {
  const clean = (raw || "#000000").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`.toUpperCase();
  }
  return "#000000";
}

/**
 * Clean swatch + hex pill color picker matching SaaS cart customizer UI.
 */
export function ColorSwatchField({ label, name, defaultValue, onChange }: ColorSwatchFieldProps) {
  const normalizedDefault = toFullHex(defaultValue);
  const [prevDefault, setPrevDefault] = useState(normalizedDefault);
  const [hex, setHex] = useState(normalizedDefault);

  if (prevDefault !== normalizedDefault) {
    setPrevDefault(normalizedDefault);
    setHex(normalizedDefault);
  }

  return (
    <div className="icart-field">
      <span>{label}</span>
      <label className="icart-color-pill">
        <span className="icart-color-chip" style={{ backgroundColor: hex }}>
          <input
            type="color"
            name={name}
            value={hex}
            onChange={(e) => {
              const next = e.target.value.toUpperCase();
              setHex(next);
              onChange?.(next);
            }}
            className="icart-color-native"
            aria-label={label}
          />
        </span>
        <span className="icart-color-hex">{hex}</span>
        <span className="icart-color-arrows" aria-hidden="true">⌄</span>
      </label>
    </div>
  );
}
