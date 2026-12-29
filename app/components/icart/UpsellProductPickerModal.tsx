import { useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { type CartUpsellProductSpec } from "../../modules/icart/shared";
import { formatMoneyCents } from "../shared/money";
import { useModalScrollLock } from "./EditorFields";

interface UpsellProductPickerModalProps {
  products: CartUpsellProductSpec[];
  currencyCode?: string;
  initialSelection: CartUpsellProductSpec[];
  onClose: () => void;
  onSave: (selected: CartUpsellProductSpec[]) => void;
}

function ImagePlaceholder({ size = 36 }: { size?: number }) {
  return (
    <span
      className="icart-picker-placeholder"
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.48)}
        height={Math.round(size * 0.48)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-5-5L5 21" />
      </svg>
    </span>
  );
}

export function UpsellProductPickerModal({
  products,
  currencyCode,
  initialSelection,
  onClose,
  onSave,
}: UpsellProductPickerModalProps) {
  useModalScrollLock();
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialSelection.map((p) => p.shopifyProductId),
  );

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.variants.some((v) => v.title.toLowerCase().includes(q)),
    );
  }, [products, search]);

  const toggleProduct = (productId: string) => {
    setSelectedIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId],
    );
  };

  const handleSave = () => {
    const byId = new Map<string, CartUpsellProductSpec>();
    for (const p of initialSelection) byId.set(p.shopifyProductId, p);
    for (const p of products) byId.set(p.shopifyProductId, p);
    const ordered = selectedIds
      .map((id) => byId.get(id))
      .filter((p): p is CartUpsellProductSpec => Boolean(p));
    onSave(ordered);
  };

  const modal = (
    <div
      className="icart-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Select Products"
    >
      <div className="icart-modal icart-picker-modal">
        <div className="icart-picker-head">
          <div className="icart-picker-title-row">
            <strong className="icart-picker-title">Select Products</strong>
            <button
              type="button"
              className="icart-picker-close"
              aria-label="Close"
              onClick={onClose}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
          <div className="icart-picker-search-wrap">
            <svg
              className="icart-picker-search-ico"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              className="icart-input icart-picker-search"
              placeholder="Search products"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="icart-picker-body">
          {filteredProducts.length === 0 ? (
            <div className="icart-picker-empty">
              {products.length === 0
                ? "No store products loaded yet."
                : `No products match "${search}".`}
            </div>
          ) : (
            filteredProducts.map((prod) => {
              const isSelected = selectedIds.includes(prod.shopifyProductId);
              const allSoldOut =
                prod.variants.length > 0 &&
                prod.variants.every((v) => v.availableForSale === false);
              const firstAvail =
                prod.variants.find((v) => v.availableForSale !== false) ?? prod.variants[0];
              const variantLabel =
                prod.variants.length > 1
                  ? `${prod.variants.length} variants`
                  : firstAvail?.title && firstAvail.title !== "Default Title"
                    ? firstAvail.title
                    : "Single item";

              return (
                <div key={prod.shopifyProductId} className="icart-picker-group">
                  <div className={`icart-picker-row ${isSelected ? "is-selected" : ""}`}>
                    <label className="icart-picker-check-wrap">
                      <input
                        type="checkbox"
                        className="icart-picker-checkbox"
                        checked={isSelected}
                        onChange={() => toggleProduct(prod.shopifyProductId)}
                      />
                      {prod.imageUrl ? (
                        <img
                          src={prod.imageUrl}
                          alt={prod.title}
                          className="icart-picker-thumb"
                        />
                      ) : (
                        <ImagePlaceholder size={36} />
                      )}
                      <span className="icart-picker-info">
                        <span className="icart-picker-name">
                          {prod.title}
                          {allSoldOut ? (
                            <span className="icart-picker-soldout">Sold out</span>
                          ) : null}
                        </span>
                        <span className="icart-picker-meta">{variantLabel}</span>
                      </span>
                    </label>
                    <div className="icart-picker-right">
                      <span className="icart-picker-price">
                        {formatMoneyCents(
                          firstAvail?.priceCents ?? prod.priceCents,
                          currencyCode,
                        )}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="icart-picker-foot">
          <div className="icart-picker-selection">
            <span className="icart-picker-foot-muted">
              {selectedIds.length} product{selectedIds.length === 1 ? "" : "s"} selected
            </span>
          </div>
          <div className="icart-picker-actions">
            {selectedIds.length > 0 ? (
              <button
                type="button"
                className="icart-picker-btn-close"
                onClick={() => setSelectedIds([])}
              >
                Clear
              </button>
            ) : null}
            <button
              type="button"
              className="icart-picker-btn-close"
              onClick={onClose}
            >
              Close
            </button>
            <button
              type="button"
              className="icart-picker-btn-save"
              onClick={handleSave}
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
