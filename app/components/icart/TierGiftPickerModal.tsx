import { useMemo, useState } from "react";
import { createPortal } from "react-dom";

import { type CartUpsellProductSpec } from "../../modules/icart/shared";
import { formatMoneyCents } from "../shared/money";
import { useModalScrollLock } from "./EditorFields";

export interface SelectedGiftValue {
  giftProductId: string | null;
  giftVariantId: string | null;
  giftTitle: string | null;
  giftImageUrl: string | null;
}

interface TierGiftPickerModalProps {
  products: CartUpsellProductSpec[];
  currencyCode?: string;
  initialSelection: SelectedGiftValue;
  onClose: () => void;
  onSave: (selection: SelectedGiftValue) => void;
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

function isVariantSoldOut(variant: CartUpsellProductSpec["variants"][number]) {
  return variant.availableForSale === false;
}

function isProductSoldOut(prod: CartUpsellProductSpec) {
  return prod.variants.length > 0 && prod.variants.every((v) => isVariantSoldOut(v));
}

export function TierGiftPickerModal({
  products,
  currencyCode,
  initialSelection,
  onClose,
  onSave,
}: TierGiftPickerModalProps) {
  useModalScrollLock();
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<SelectedGiftValue>(initialSelection);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.variants.some((v) => v.title.toLowerCase().includes(q)),
    );
  }, [products, search]);

  const selectedIsSoldOut = useMemo(() => {
    if (!draft.giftVariantId && !draft.giftProductId) return false;
    const prod = products.find(
      (p) =>
        p.shopifyProductId === draft.giftProductId ||
        p.variants.some((v) => v.id === draft.giftVariantId),
    );
    if (!prod) return false;
    if (draft.giftVariantId) {
      const variant = prod.variants.find((v) => v.id === draft.giftVariantId);
      if (variant) return isVariantSoldOut(variant);
    }
    return isProductSoldOut(prod);
  }, [draft.giftProductId, draft.giftVariantId, products]);

  const toggleExpanded = (productId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [productId]: !prev[productId] }));
  };

  const selectVariant = (
    prod: CartUpsellProductSpec,
    variantId: string,
    variantTitle: string | undefined,
    variantImageUrl: string | null | undefined,
    soldOut = false,
  ) => {
    if (draft.giftVariantId === variantId) {
      setDraft({
        giftProductId: null,
        giftVariantId: null,
        giftTitle: null,
        giftImageUrl: null,
      });
      return;
    }
    if (soldOut) return;
    const cleanTitle =
      variantTitle && variantTitle !== "Default Title"
        ? `${prod.title} (${variantTitle})`
        : prod.title;
    setDraft({
      giftProductId: prod.shopifyProductId,
      giftVariantId: variantId,
      giftTitle: cleanTitle,
      giftImageUrl: variantImageUrl ?? prod.imageUrl ?? null,
    });
  };

  const handleParentSelect = (prod: CartUpsellProductSpec) => {
    const hasVariants = prod.variants.length > 0;
    const isThisProductSelected =
      draft.giftProductId === prod.shopifyProductId ||
      prod.variants.some((v) => v.id === draft.giftVariantId);

    if (isThisProductSelected) {
      setDraft({
        giftProductId: null,
        giftVariantId: null,
        giftTitle: null,
        giftImageUrl: null,
      });
      return;
    }

    if (isProductSoldOut(prod)) return;

    if (!hasVariants) {
      selectVariant(prod, prod.shopifyProductId, undefined, prod.imageUrl, false);
      return;
    }

    const firstAvail = prod.variants.find((v) => !isVariantSoldOut(v));
    if (!firstAvail) return;
    selectVariant(
      prod,
      firstAvail.id,
      firstAvail.title,
      firstAvail.imageUrl,
      false,
    );
  };

  const modal = (
    <div
      className="icart-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Select Product"
    >
      <div className="icart-modal icart-picker-modal">
        <div className="icart-picker-head">
          <div className="icart-picker-title-row">
            <strong className="icart-picker-title">Select Product</strong>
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
                aria-hidden="true"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
          <div className="icart-picker-search-wrap">
            <svg
              className="icart-picker-search-ico"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              className="icart-input icart-picker-search"
              placeholder="Search products or variants..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="icart-picker-body">
          {filteredProducts.length === 0 ? (
            <div className="icart-picker-empty">
              No matching products found.
            </div>
          ) : (
            filteredProducts.map((prod) => {
              const multiVariant = prod.variants.length > 1;
              const singleVariant = prod.variants.length === 1 ? prod.variants[0] : null;
              const variantCountLabel = `${Math.max(1, prod.variants.length)} ${
                prod.variants.length === 1 ? "variant" : "variants"
              }`;
              const allSoldOut = isProductSoldOut(prod);
              const parentThumb = prod.imageUrl ?? prod.variants[0]?.imageUrl ?? null;
              const selectedChildCount = prod.variants.filter(
                (v) => v.id === draft.giftVariantId,
              ).length;
              const isParentSelected = multiVariant
                ? selectedChildCount > 0
                : draft.giftVariantId === (singleVariant?.id ?? prod.shopifyProductId);
              const isExpanded = multiVariant && !collapsedIds[prod.shopifyProductId];

              return (
                <div key={prod.shopifyProductId} className="icart-picker-group">
                  <div
                    className={`icart-picker-row ${
                      isParentSelected ? "is-selected" : ""
                    } ${allSoldOut ? "is-disabled" : ""}`}
                  >
                    <label className="icart-picker-check-wrap">
                      <input
                        type="checkbox"
                        className="icart-picker-checkbox"
                        checked={isParentSelected}
                        disabled={allSoldOut && !isParentSelected}
                        onChange={() => handleParentSelect(prod)}
                      />
                      {parentThumb ? (
                        <img
                          src={parentThumb}
                          alt={prod.title}
                          className="icart-picker-thumb"
                        />
                      ) : (
                        <ImagePlaceholder size={38} />
                      )}
                      <span className="icart-picker-info">
                        <span className="icart-picker-name">
                          {prod.title}
                          {allSoldOut ? (
                            <span className="icart-picker-soldout">Sold out</span>
                          ) : null}
                        </span>
                        <span className="icart-picker-meta">{variantCountLabel}</span>
                      </span>
                    </label>
                    <div className="icart-picker-right">
                      <span className="icart-picker-price">
                        {formatMoneyCents(
                          singleVariant?.priceCents ?? prod.priceCents,
                          currencyCode,
                        )}
                      </span>
                      {multiVariant ? (
                        <button
                          type="button"
                          className="icart-picker-chevron"
                          aria-label={
                            isExpanded ? "Collapse variants" : "Expand variants"
                          }
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpanded(prod.shopifyProductId)}
                        >
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                              transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                              transition: "transform 0.15s ease",
                            }}
                          >
                            <path d="m6 9 6 6 6-6" />
                          </svg>
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {isExpanded ? (
                    <div className="icart-picker-variants">
                      {prod.variants.map((v) => {
                        const vSelected = draft.giftVariantId === v.id;
                        const vSoldOut = isVariantSoldOut(v);
                        const vDisabled = vSoldOut && !vSelected;
                        const vThumb = v.imageUrl ?? prod.imageUrl ?? null;
                        return (
                          <label
                            key={v.id}
                            className={`icart-picker-vrow ${
                              vSelected ? "is-selected" : ""
                            } ${vDisabled ? "is-disabled" : ""}`}
                          >
                            <span className="icart-picker-vleft">
                              <input
                                type="checkbox"
                                className="icart-picker-checkbox"
                                checked={vSelected}
                                disabled={vDisabled}
                                onChange={() =>
                                  selectVariant(prod, v.id, v.title, v.imageUrl, vSoldOut)
                                }
                              />
                              {vThumb ? (
                                <img
                                  src={vThumb}
                                  alt={`${prod.title} - ${v.title}`}
                                  className="icart-picker-vthumb"
                                />
                              ) : (
                                <ImagePlaceholder size={32} />
                              )}
                              <span className="icart-picker-vname">
                                {v.title}
                                {v.availableForSale === false ? (
                                  <span className="icart-picker-soldout">Sold out</span>
                                ) : null}
                              </span>
                            </span>
                            <span className="icart-picker-price">
                              {formatMoneyCents(v.priceCents, currencyCode)}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        <div className="icart-picker-foot">
          <div className="icart-picker-selection">
            {selectedIsSoldOut ? (
              <span className="icart-picker-soldout">
                Selected gift is sold out — choose an in-stock item
              </span>
            ) : draft.giftTitle ? (
              <>
                {draft.giftImageUrl ? (
                  <img
                    src={draft.giftImageUrl}
                    alt={draft.giftTitle}
                    className="icart-picker-foot-thumb"
                  />
                ) : (
                  <ImagePlaceholder size={26} />
                )}
                <span className="icart-picker-foot-label">{draft.giftTitle}</span>
              </>
            ) : (
              <span className="icart-picker-foot-muted">
                Sold out items cannot be chosen as free gifts
              </span>
            )}
          </div>
          <div className="icart-picker-actions">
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
              disabled={selectedIsSoldOut}
              onClick={() => {
                if (!selectedIsSoldOut) onSave(draft);
              }}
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
