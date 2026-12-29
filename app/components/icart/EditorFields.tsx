import { useEffect, useRef, useState, type ReactNode } from "react";

/** Prevent background page/pane scrolling while a modal dialog is open. */
export function useModalScrollLock() {
  useEffect(() => {
    const docEl = document.documentElement;
    const body = document.body;
    const prevDocOverflow = docEl.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevDocOverscroll = docEl.style.overscrollBehavior;
    docEl.style.overflow = "hidden";
    body.style.overflow = "hidden";
    docEl.style.overscrollBehavior = "none";
    return () => {
      docEl.style.overflow = prevDocOverflow;
      body.style.overflow = prevBodyOverflow;
      docEl.style.overscrollBehavior = prevDocOverscroll;
    };
  }, []);
}

interface RangeFieldProps {
  label: string;
  name: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

export function EditorRangeField({ label, name, value, min, max, onChange }: RangeFieldProps) {
  const [numberText, setNumberText] = useState<string | null>(null);
  return (
    <div className="icart-field cartzen-editor-range">
      <span>{label}</span>
      <div className="cartzen-editor-range-controls">
        <input type="range" aria-label={label} value={value} min={min} max={max} onChange={(event) => {
          setNumberText(null);
          onChange(event.currentTarget.valueAsNumber);
        }} />
        <label className="cartzen-editor-number">
          <input type="number" name={name} aria-label={`${label} in pixels`} min={min} max={max} value={numberText ?? value}
            onChange={(event) => {
              setNumberText(event.currentTarget.value);
              if (event.currentTarget.value && event.currentTarget.validity.valid) onChange(event.currentTarget.valueAsNumber);
            }}
            onBlur={() => setNumberText(null)} />
          <span aria-hidden="true">px</span>
        </label>
      </div>
    </div>
  );
}

export function EditorTokenField({
  label, name, value, token, onChange,
}: {
  label: string; name: string; value: string; token: string; onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="icart-field">
      <label>
        <span>{label}</span>
        <input ref={input} type="text" className="icart-input" name={name} value={value} onChange={(event) => onChange(event.currentTarget.value)} />
      </label>
      <button type="button" className="cartzen-editor-insert-token" aria-label={`Insert ${token}`} title={`Insert ${token}`} onClick={() => {
        const field = input.current;
        if (!field) return;
        const start = field.selectionStart ?? value.length;
        const end = field.selectionEnd ?? start;
        onChange(value.slice(0, start) + token + value.slice(end));
        field.focus();
        requestAnimationFrame(() => field.setSelectionRange(start + token.length, start + token.length));
      }}>{"{ }"}</button>
    </div>
  );
}

export function EditorChoices<T extends string>({
  label, name, value, choices, onChange, appearance = "cards",
}: {
  label: string; name: string; value: T; choices: Array<{ value: T; label: string; illustration?: ReactNode }>;
  onChange: (value: T) => void; appearance?: "cards" | "inline";
}) {
  return (
    <fieldset className="cartzen-editor-choices" data-appearance={appearance}>
      <legend>{label}</legend>
      <div>
        {choices.map((choice) => (
          <label key={choice.value}>
            <input type="radio" name={name} value={choice.value} checked={choice.value === value} onChange={() => onChange(choice.value)} />
            {choice.illustration ? <span className="cartzen-editor-choice-image" aria-hidden="true">{choice.illustration}</span> : null}
            <span>{choice.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
