(() => {
  window.__icartRenderHtml = function (tmpl, isFull, ctx) {
    const H = window.__icartH;
    if (!H) return "";
    const { esc, gid, ICO, btn, rHeader, rTrust, rPay2 } = H;
    const { cart, cartLoading, pbEv, code, discOpen, terms, sel, cmp, money, timerStr, fx, trig, upIdx, upOpen, recs, showUpsells, addonErr, err, variants, codeBad, strings, acceptedPayments, soldOutUpsells } = ctx;
    const tStr = (customVal, key, fallback) => {
      const cVal = customVal !== undefined && customVal !== null ? String(customVal).trim() : "";
      if (cVal) return cVal;
      const locVal = strings && strings[key] ? String(strings[key]).trim() : "";
      return locVal || fallback;
    };
    const fmtCode = (key, fallback, codeVal, amtVal) =>
      esc(tStr(null, key, fallback))
        .replace(/\{\{\s*code\s*\}\}/gi, `<strong>${esc(codeVal || "")}</strong>`)
        .replace(/\{\{\s*amount\s*\}\}/gi, `${esc(amtVal || "")}`);
    const widgets = (tmpl.widgets || []).filter((w) => w.enabled !== false).sort((a, b) => (a.position || 0) - (b.position || 0));
    const dsn = tmpl.design || {}, adW = widgets.find((w) => w.widgetType === "CHECKOUT_ADDONS"), adCfg = adW?.config || {};
    const adVid = adCfg.productAddonVariantId ? gid(adCfg.productAddonVariantId) : "";
    const isAddonItem = (it) => (H.isAddon ? H.isAddon(it, adVid) : Boolean(it?.properties?._icart_addon === "true" || it?.properties?._icart_addon === true || (adVid && String(it.variant_id) === adVid)));
    let addonLineSum = 0, addonLineQty = 0;
    for (const it of cart.items || []) {
      if (!isAddonItem(it)) continue;
      addonLineQty += Number(it.quantity || 0);
      addonLineSum += Number(it.final_line_price ?? (Number(it.price || 0) * Number(it.quantity || 1)));
    }
    const visItems = (cart.items || []).filter((it) => !isAddonItem(it));
    const isEmptyCart = !visItems.length;
    const addonOn = addonLineQty > 0 || (cart.attributes?._icart_addon === "yes" && !isEmptyCart);
    const termsBlocked = Boolean(adW && adCfg.enableTermsCheckbox && !terms);
    const isGiftItem = (it) => it?.properties?._icart_gift === "true" || it?.properties?._icart_gift === true;
    let giftOrigSum = 0, giftFinalSum = 0;
    for (const it of cart.items || []) {
      if (!isGiftItem(it)) continue;
      const qty = Number(it.quantity || 0);
      const origLine = Number(it.original_line_price ?? (Number(it.price || 0) * qty));
      const finLine = Number(it.final_line_price ?? origLine);
      giftOrigSum += origLine;
      giftFinalSum += finLine;
    }
    const giftAppliedDisc = Math.max(0, giftOrigSum - giftFinalSum);
    const cartTotal = Number(cart.total_price || 0), origTotal = Number(cart.original_total_price || cartTotal);
    const shopifyTotalDisc = Math.max(0, Number(cart.total_discount || 0), origTotal - cartTotal);
    const paidShopifyDisc = Math.max(0, shopifyTotalDisc - giftAppliedDisc);
    let linePaidSub = 0, lineFinAll = 0;
    for (const it of cart.items || []) {
      const q = Number(it.quantity || 0);
      const lf = Number(it.final_line_price ?? (Number(it.price || 0) * q));
      lineFinAll += lf;
      if (!isGiftItem(it) && !isAddonItem(it)) linePaidSub += lf;
    }
    const orderLevelShopifyDisc = Math.max(0, lineFinAll - cartTotal);
    const paidSub = Math.max(0, pbEv && typeof pbEv.paidSub === "number" ? pbEv.paidSub : linePaidSub);
    const effectivePaidSub = paidShopifyDisc > 0 ? Math.max(0, paidSub - orderLevelShopifyDisc) : paidSub;
    const normCode = String(code || "").trim().toUpperCase();
    const shopifyAppTitles = [
      ...(cart.cart_level_discount_applications || []).map((a) => String(a?.title || a?.code || "").trim().toUpperCase()),
      ...(cart.items || []).filter((it) => !isGiftItem(it)).flatMap((it) => (it.line_level_discount_allocations || []).map((a) => String(a.discount_application?.title || "").trim().toUpperCase())),
    ].filter(Boolean);
    const codeAppliedInShopify = Boolean(normCode && shopifyAppTitles.includes(normCode));
    const trigEv = H.evalTriggered ? H.evalTriggered(trig, effectivePaidSub, codeAppliedInShopify ? "" : code, fx || 1, paidShopifyDisc > 0 ? 0 : (pbEv ? pbEv.disc : 0)) : null;
    const hasFreeShip = Boolean(pbEv?.unlocked?.some((u) => u.rewardType === "FREE_SHIPPING") || trigEv?.freeShip);
    const extraPbDisc = paidShopifyDisc > 0 ? 0 : (pbEv ? pbEv.disc : 0);
    const extraAutoDisc = paidShopifyDisc > 0 ? 0 : (trigEv ? trigEv.autoDisc : 0);
    const extraCodeDisc = codeAppliedInShopify ? 0 : (trigEv ? trigEv.codeDisc : 0);
    const extraDisc = extraPbDisc + extraAutoDisc + extraCodeDisc;
    const disc = paidShopifyDisc + extraDisc;
    const addonExtraCents = addonLineSum === 0 && addonOn && adCfg.enableProductAddon && !isEmptyCart
      ? Math.round(Number(adCfg.productAddonPriceCents ?? 499) * (fx || 1))
      : 0;
    const addonDisplayCents = addonLineSum > 0 ? addonLineSum : addonExtraCents;
    const subTotal = Math.max(0, cartTotal - extraDisc - giftFinalSum + addonExtraCents);
    const preTotal = Math.max(0, subTotal + disc);
    const tmW = widgets.find((w) => w.widgetType === "COUNTDOWN_TIMER"), tmCfg = tmW?.config || {};
    const renderTimer = () => {
      if (!tmW) return "";
      const tpl = tmCfg.messageTemplate || "Your cart is reserved for {{time}}";
      const hCls = tmCfg.height === "slim" ? "is-slim" : tmCfg.height === "thick" ? "is-thick" : "";
      const sty = `${tmCfg.bgColor ? `background:${esc(tmCfg.bgColor)};` : ""}${tmCfg.borderColor ? `border-color:${esc(tmCfg.borderColor)};` : ""}font-size:${Number(tmCfg.fontSizePx || 12.5)}px;${/^#[0-9a-f]{6}$/i.test(tmCfg.textColor || "") ? `--ic-timer-text:${esc(tmCfg.textColor)};` : ""}`;
      const parts = tpl.split(/\{\{timer?\}\}|\{TIMER\}/);
      const leadTxt = (parts.length > 1 ? parts[0] : tpl).trim() || "Your cart is reserved for";
      const pct = H.timerPct ? H.timerPct(tmCfg.minutes) : 85;
      return `<div class="ic-tm ${hCls}${tmCfg.appearance === "flip" ? " is-flip" : ""}" style="${sty}"><div class="ic-tm-row"><div class="ic-tm-l"><span class="ic-tm-ic" aria-hidden="true">${ICO.clk}</span><span class="ic-tm-txt">${esc(leadTxt)}</span></div><span class="ic-tm-pill" data-icart-timer-mins="${esc(tmCfg.minutes ?? 10)}" data-icart-timer-tpl="{TIMER}">${esc(timerStr(tmCfg.minutes))}</span>${parts[1]?.trim() ? `<span>${esc(parts[1].trim())}</span>` : ""}</div><div class="ic-tm-trk" aria-hidden="true"><div class="ic-tm-bar" data-icart-timer-bar="${esc(tmCfg.minutes ?? 10)}" style="width:${pct}%"></div></div></div>`;
    };

    const rawItemCnt = Number(cart.item_count || (cart.items || []).reduce((s, i) => s + Number(i.quantity || 1), 0));
    const hdrItemCnt = adCfg.includeAddonsInCount ? rawItemCnt : Math.max(0, rawItemCnt - addonLineQty);
    const ciW = widgets.find((w) => w.widgetType === "CART_ITEMS"), ciCfg = ciW?.config || {};
    const empBanOn = ciCfg.showEmptyCartBanner !== false;
    const empBanTxt = ciCfg.emptyCartBannerText || (pbEv?.tiers?.length ? "FREE SHIPPING & GIFTS UNLOCK AS YOU SHOP!" : "");
    const renderUpCards = (list, isSl, idx, ctaLbl, showBadge) => {
      const isAv = (v) => v && v.availableForSale !== false;
      const items = isSl && list.length > 1 ? [...list, list[0], list[1 % list.length]] : list;
      return items.map((p) => {
        const vs = (p.variants || []).filter(isAv), vid = sel[p.shopifyProductId] && vs.some((x) => x.id === sel[p.shopifyProductId]) ? sel[p.shopifyProductId] : vs[0]?.id || p.shopifyProductId, v = vs.find((x) => x.id === vid) || vs[0];
        const mMul = p._nativeFx ? 1 : (fx || 1);
        const img = v?.imageUrl || p.imageUrl || "", pr = Math.round(Number(v?.priceCents ?? p.priceCents ?? 0) * mMul), cmpP = Math.round(Number(v?.compareAtPriceCents ?? p.compareAtPriceCents ?? 0) * mMul);
        const offPct = cmpP > pr ? Math.round(((cmpP - pr) / cmpP) * 100) : 0;
        const varCtrl = vs.length > 1
          ? `<select class="ic-usel" data-icart-upsell-prod="${esc(p.shopifyProductId)}">${vs.map((o) => `<option value="${esc(o.id)}"${o.id === vid ? " selected" : ""}>${esc(o.title)}</option>`).join("")}</select>`
          : vs.length === 1 && vs[0].title && vs[0].title !== "Default Title"
            ? `<span class="ic-usel-static">${esc(vs[0].title)}</span>`
            : "";
        const isSold = Boolean(soldOutUpsells?.[gid(vid)] || soldOutUpsells?.[String(vid)]);
        const btnLbl = isSold ? tStr(null, "soldOut", "Sold out") : (ctaLbl || "+ Add");
        const card = `<div class="icart-upsell-card"><div class="ic-uwrap">${offPct > 0 && showBadge ? `<span class="ic-ubdg">${offPct}% OFF</span>` : ""}${img ? `<img class="ic-uimg" src="${esc(img)}" alt="${esc(p.title)}" />` : '<div class="ic-uimg"></div>'}</div><div class="ic-uinfo"><div class="ic-un">${esc(p.title)}</div><div class="ic-upx"><span>${money(pr)}</span>${cmpP > pr ? ` <span class="ic-cmp">${money(cmpP)}</span>` : ""}</div><div class="ic-uact">${varCtrl}${btn("ic-uadd", `data-icart-add-variant="${esc(gid(vid))}"${isSold ? " disabled" : ""}`, esc(btnLbl))}</div></div></div>`;
        return isSl ? `<div class="ic-up-sl${list.length <= 1 ? " is-single" : ""}">${card}</div>` : card;
      }).join("");
    };
    const orderNote = (placement) =>
      !isEmptyCart && adCfg.enableOrderNote === true && (adCfg.notePlacement || "top_footer") === placement
        ? `<label class="icart-order-note is-${placement}"><span class="icart-note-hd"><span class="icart-note-ic" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M11.333 2a1.886 1.886 0 1 1 2.667 2.667L5.333 13.333 1.333 14.667l1.334-4L11.333 2Z" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span>${esc(adCfg.noteTitle || "Order notes")}</span></span><textarea data-icart-note aria-label="${esc(adCfg.noteTitle || "Order notes")}" rows="2" placeholder="${esc(adCfg.orderNotePlaceholder || "Add delivery instructions or gift message...")}">${esc(cart.note || "")}</textarea></label>`
        : "";
    let hd = "", bd = "", ft = "", tbTop = "", tbBot = "";
    for (const w of widgets) {
      try {
        const c = w.config || {};
        if (w.widgetType === "HEADER") {
          hd += rHeader(c, isFull, hdrItemCnt, isEmptyCart && empBanOn ? empBanTxt : "");
        } else if (w.widgetType === "PROGRESS_BAR" && pbEv && (!isEmptyCart || c.showOnEmptyCart)) {
          const ts = pbEv.tiers || [], allOk = ts.length > 0 && pbEv.unlocked.length >= ts.length;
          const barClr = c.barColor || "#144227", trkClr = c.trackColor || "#e6e9e7";
          const okIc = c.completeIconColor || barClr, noIc = c.incompleteIconColor || "#6b7280";
          const nodeIc = (rt) => rt === "FREE_GIFT" ? (ICO.pbGift || ICO.gf || ICO.ok) : rt === "FREE_SHIPPING" ? (ICO.pbTruck || ICO.truck15 || ICO.truck || ICO.ok) : (ICO.pbTag || ICO.tag15 || ICO.tag || ICO.ok);
          const icSz = Number(c.iconSizePx);
          const icStyle = Number.isFinite(icSz) && icSz !== 34 ? ` style="--ic-pb-size:${Math.min(56, Math.max(20, icSz))}px"` : "";
          bd += `<div class="ic-pb"${icStyle}${c.appearance ? ` data-progress-style="${esc(c.appearance)}"` : ""}><div class="ic-pb-top"><span class="ic-pb-ic" style="color:${esc(allOk ? okIc : barClr)}">${ICO.seal || ICO.ok}</span><div class="ic-pb-msg">${esc(pbEv.msg)}</div></div><div class="ic-pb-step"><div class="ic-pb-t" style="display:block;background:${esc(trkClr)}"><span class="ic-pb-f" style="display:block;width:${pbEv.pct}%;background:${esc(barClr)}"></span></div><div class="ic-pb-nodes" style="grid-template-columns:repeat(${Math.max(1, ts.length)},minmax(0,1fr))">${ts.map((t) => {
            const ok = pbEv.unlocked.some((u) => u.id === t.id);
            const sub = t.thresholdType === "QUANTITY" ? `${t.thresholdValue} item${t.thresholdValue === 1 ? "" : "s"}` : money(Math.round(Number(t.thresholdValue || 0) * (pbEv.fx || 1)));
            const rawDesc = String(t.rewardDescription || "").trim();
            const normTitle = String(t.title || "").trim().toLowerCase();
            const isAutoMoneyDesc = t.thresholdType !== "QUANTITY" && /^Unlock at\s+(?:\$|[^\w\s]|USD|EUR|GBP|INR|CAD|AUD)/i.test(rawDesc);
            const isDupTitle = Boolean(rawDesc && normTitle && rawDesc.toLowerCase() === normTitle);
            const descTxt = !rawDesc || isDupTitle || isAutoMoneyDesc ? (isAutoMoneyDesc ? `Unlock at ${sub}` : sub) : rawDesc;
            return `<div class="ic-pb-node${ok ? " ok" : ""}"><span class="ic-pb-circle" style="background:${esc(ok ? okIc : noIc)}">${c.showIcons !== false ? nodeIc(t.rewardType) : ""}</span><span class="ic-pb-pt">${c.showEmojis ? `<span class="ic-pb-em">${t.rewardType === "FREE_GIFT" ? "🎁" : t.rewardType === "FREE_SHIPPING" ? "🚚" : "🏷️"}</span> ` : ""}${esc(t.title)}</span><span class="ic-pb-ps">${esc(descTxt)}</span></div>`;
          }).join("")}</div></div></div>`;
        } else if (w.widgetType === "COUNTDOWN_TIMER" && !isEmptyCart && (dsn.drawerWidgetOrder || tmCfg.position !== "after_products")) {
          bd += renderTimer();
        } else if (w.widgetType === "CART_ITEMS") {
          const upW = widgets.find((x) => x.widgetType === "PRODUCT_UPSELL");
          const anyUpW = (tmpl.widgets || []).find((x) => x.widgetType === "PRODUCT_UPSELL");
          const rCfg = (upW || anyUpW)?.config || {};
          if (cartLoading) {
            bd += '<div class="ic-emp-wrap"><div class="ic-emp" style="padding:28px 20px"><span class="ic-spin" style="display:inline-block;width:22px;height:22px"></span><p class="ic-emp-sub" style="margin:12px auto 0">Updating your cart...</p></div></div>';
          } else if (isEmptyCart) {
            const rawCta = c.emptyCartCta || (upW && rCfg.shopNowText) || "";
            const ctaLbl = esc(!rawCta || /^(continue shopping|shop now)$/i.test(rawCta.trim()) ? "Shop Now" : rawCta);
            const arrIcon = `<span class="ic-emp-arr" aria-hidden="true">${ICO.arrR || "&rarr;"}</span>`;
            const ctaRad = typeof c.emptyCartCtaRadiusPx === "number" ? `border-radius:${Math.max(0, Math.min(99, Number(c.emptyCartCtaRadiusPx)))}px;` : "";
            const ctaBdr = c.emptyCartCtaBorderColor ? `border:1.5px solid ${esc(c.emptyCartCtaBorderColor)};` : "";
            const ctaSty = `${c.emptyCartCtaBgColor ? `background:${esc(c.emptyCartCtaBgColor)};` : ""}${c.emptyCartCtaTextColor ? `color:${esc(c.emptyCartCtaTextColor)};` : ""}${ctaBdr}${ctaRad}`;
            const ctaHref = c.emptyCartCtaUrl || (upW && rCfg.shopNowUrl) || "/collections";
            const useLink = c.emptyCartCtaAction !== "close" && (c.emptyCartCtaUrl || !upW || rCfg.enableShopNowButton || c.emptyCartCtaAction === "link");
            const cta = c.showEmptyCta === false
              ? ""
              : useLink
                ? `<a class="ic-emp-cta" href="${esc(ctaHref)}"${ctaSty ? ` style="${ctaSty}"` : ""}><span>${ctaLbl}</span>${arrIcon}</a>`
                : `<button type="button" class="ic-emp-cta" data-icart-close="1"${ctaSty ? ` style="${ctaSty}"` : ""}><span>${ctaLbl}</span>${arrIcon}</button>`;
            const rawTitle = c.emptyCartText || "";
            const empTitle = esc(!rawTitle || /^your cart is currently empty\.?$/i.test(rawTitle.trim()) ? "Your cart is empty" : rawTitle);
            const empSub = esc(c.emptyCartSubtext || rCfg.emptyHeaderText || "Add your favourite items to your cart.");
            const showOrb = c.showEmptyOrbitalDecor !== false;
            const boxSty = `${showOrb ? "" : "width:76px;height:76px;background:transparent;"}${showOrb && c.emptyCartIconBgColor ? `background:${esc(c.emptyCartIconBgColor)};` : ""}${c.emptyCartIconColor ? `color:${esc(c.emptyCartIconColor)};` : ""}`;
            const bdgSty = `${c.emptyCartBadgeBgColor ? `background:${esc(c.emptyCartBadgeBgColor)};` : ""}${c.emptyCartIconColor ? `color:${esc(c.emptyCartIconColor)};` : ""}`;
            const ik = c.emptyCartIcon || "bag";
            const centerIc = ik === "custom" && c.emptyCartCustomIconUrl
              ? `<img src="${esc(c.emptyCartCustomIconUrl)}" alt="${empTitle}" style="width:26px;height:26px;object-fit:contain;display:block" />`
              : ik === "cart" ? (ICO.empCart || ICO.bg20)
              : ik === "gift" ? (ICO.empGift || ICO.bg20)
              : ik === "sparkles" ? (ICO.empSpark || ICO.bg20)
              : ik === "heart" ? (ICO.empHeart || ICO.bg20)
              : ik === "package" ? (ICO.empPkg || ICO.bg20)
              : ik === "tag" ? (ICO.empTag || ICO.bg20)
              : (ICO.bg20 || ICO.bg || "");
            const orbSvg = showOrb ? '<svg class="ic-emp-orb" viewBox="0 0 128 128" width="128" height="128" fill="none"><circle cx="64" cy="64" r="51.5" stroke="currentColor" stroke-opacity="0.18"/><circle cx="64" cy="64" r="39.5" stroke="currentColor" stroke-opacity="0.12"/><path d="M98 22v8M94 26h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M26 94v8M22 98h8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-opacity="0.7"/><circle cx="109" cy="59" r="3" fill="currentColor"/><circle cx="86" cy="110" r="2" fill="currentColor" fill-opacity="0.5"/></svg>' : "";
            const empArt = `<div class="ic-emp-art" aria-hidden="true"${boxSty ? ` style="${boxSty}"` : ""}>${orbSvg}<span class="ic-emp-badge"${bdgSty ? ` style="${bdgSty}"` : ""}>${centerIc}</span></div>`;
            bd += `<div class="ic-emp-wrap"><div class="ic-emp">${empArt}<h4 class="ic-emp-t">${empTitle}</h4><p class="ic-emp-sub">${empSub}</p>${cta}</div></div>`;
            const isAvEmp = (v) => v && v.availableForSale !== false;
            const empProds = (Array.isArray(c.emptyCartProducts) ? c.emptyCartProducts : []).filter((p) => !(p.variants || []).length || (p.variants || []).some(isAvEmp));
            if (empProds.length) {
              const eIdx = (upIdx || 0) % empProds.length;
              const eAutoSec = c.emptyCartAutoplay !== false ? Math.max(2, Math.min(15, Number(c.emptyCartAutoplayIntervalSec || 3))) : 0;
              const eCards = renderUpCards(empProds, true, eIdx, "+ Add", true);
              const eSlideW = empProds.length <= 1 ? "100%" : `${eIdx * 248}px`;
              const eHd = esc(c.emptyCartProductsHeading && String(c.emptyCartProductsHeading).trim() ? c.emptyCartProductsHeading : "You May Also Like");
              const eArrows = empProds.length > 1
                ? `<div class="ic-up-nav">${btn("ic-up-arr is-prev", 'data-icart-slide-dir="-1" aria-label="Previous recommendation"', ICO.chL)}${btn("ic-up-arr is-next", 'data-icart-slide-dir="1" aria-label="Next recommendation"', ICO.chR)}</div>`
                : "";
              bd += `<div class="ic-up is-open"><div class="ic-up-hd-row"><div class="ic-up-hd"><span class="ic-up-title"><span class="ic-up-ic">${ICO.sp || ICO.tag}</span><h4 class="ic-uh">${eHd}</h4></span></div>${eArrows}</div><div class="ic-up-body"><div class="ic-up-vp" data-icart-slider="${empProds.length}" data-icart-auto="${eAutoSec}"><div class="ic-up-trk" style="transform:translateX(-${empProds.length <= 1 ? "0%" : eSlideW})">${eCards}</div></div></div></div>`;
            }
            const pbTs = pbEv?.tiers || [];
            if (c.showEmptyPerks !== false && pbTs.length) {
              const perksHd = esc(c.emptyPerksHeading || "CART PERKS");
              ft += `<div class="ic-emp-perks"><div class="ic-emp-perks-hd">${perksHd}</div><div class="ic-emp-tiers${pbTs.length === 1 ? " is-single" : ""}">${pbTs.map((t) => {
                const ic = t.rewardType === "FREE_GIFT" ? (ICO.gf || ICO.ok) : t.rewardType === "FREE_SHIPPING" ? (ICO.truck15 || ICO.truck || ICO.ok) : (ICO.tag15 || ICO.tag || ICO.ok);
                const valStr = t.thresholdType === "QUANTITY" ? `${t.thresholdValue}+ item${t.thresholdValue === 1 ? "" : "s"}` : `${money(Math.round(Number(t.thresholdValue || 0) * (pbEv.fx || 1)))}+`;
                return `<div class="ic-perk"><span class="ic-perk-ic">${ic}</span><span class="ic-perk-txt"><span class="ic-perk-t">${esc(t.title)}</span><span class="ic-perk-v">${esc(valStr)}</span></span></div>`;
              }).join("")}</div></div>`;
            }
          } else {
            const qCnt = adCfg.includeAddonsInCount ? rawItemCnt : visItems.reduce((s, i) => s + Number(i.quantity || 1), 0);
            const itemsHeading = esc(tStr(c.itemsHeadingText, "inYourCart", "IN YOUR CART"));
            const itemUnitTxt = esc(qCnt === 1 ? tStr(null, "itemSingular", "item") : tStr(null, "itemPlural", "items"));
            const freeLabelTxt = esc(tStr(c.freeLabel, "free", "Free"));
            const compLabelTxt = esc(tStr(c.complimentaryLabel, "complimentary", "Complimentary"));
            bd += `<div class="ic-items-hd"><span>${itemsHeading}</span><span class="ic-items-cnt">${qCnt} ${itemUnitTxt}</span></div>`;
            bd += `<div class="ic-items" style="${Number.isFinite(c.itemSpacingPx) ? `gap:${Math.max(0, Math.min(60, c.itemSpacingPx))}px;` : ""}${Number.isFinite(c.imageSizePx) ? `--ic-item-image:${Math.max(40, Math.min(120, c.imageSizePx))}px;` : ""}${/^#[0-9a-f]{6}$/i.test(c.itemTextColor || "") ? `--ic-item-text:${esc(c.itemTextColor)};` : ""}${/^#[0-9a-f]{6}$/i.test(c.itemSecondaryColor || "") ? `--ic-item-secondary:${esc(c.itemSecondaryColor)};` : ""}">${visItems.map((it) => {
              const idx = (cart.items || []).indexOf(it);
              const gift = Boolean(it.properties?._icart_gift), orig = Number(it.original_line_price || 0), fin = Number(it.final_line_price || 0);
              const cmpUnit = Number(cmp?.[String(it.variant_id)] || 0), cmpLine = Math.max(orig, cmpUnit > 0 ? cmpUnit * Number(it.quantity || 1) : 0);
              const img = it.image ? `<img class="ic-img" src="${esc(it.image)}" alt="${esc(it.product_title)}" />` : '<div class="ic-img"></div>';
              const unit = c.showUnitPrice === true ? Math.max(1, Number(it.quantity || 1)) : 1;
              const showCmp = c.showCompareAtPrice !== false && dsn.showStrikethroughPrices !== false && cmpLine > fin;
              const lk = esc(it.key || "");
              const opts = c.allowVariantChange !== false && !gift ? variants?.[it.handle] : null;
              const varHtml = opts?.some((v) => String(v.id) === String(it.variant_id))
                ? `<div><select class="ic-usel ic-lvs" data-icart-line-variant="1" data-icart-key="${lk}" aria-label="Change variant">${opts.map((v) => `<option value="${esc(v.id)}"${String(v.id) === String(it.variant_id) ? " selected" : ""}${v.available === false ? " disabled" : ""}>${esc(v.title)}</option>`).join("")}</select></div>`
                : it.variant_title && it.variant_title !== "Default Title" ? `<div><span class="ic-lv">${esc(it.variant_title)}</span></div>` : "";
              return `<div class="ic-ln">${img}<div class="ic-lb"><div class="ic-lh"><div><a class="ic-lt" href="${esc(it.url || "#")}">${esc(it.product_title || it.title)}</a>${varHtml}</div><div class="ic-pc">${gift ? `<span class="ic-free">${freeLabelTxt}</span>${cmpLine > 0 ? `<span class="ic-cmp">${money(cmpLine)}</span>` : ""}` : `<div class="ic-pr"><span>${money(Math.round(fin / unit))}</span>${showCmp ? `<span class="ic-cmp">${money(Math.round(cmpLine / unit))}</span>` : ""}</div>`}</div></div><div class="ic-lf">${gift ? `<span class="ic-comp">${compLabelTxt}</span>` : `${c.showQuantitySelector === false ? "" : `<div class="ic-qc">${btn("ic-qb", `data-icart-line="${idx + 1}" data-icart-key="${lk}" data-icart-delta="-1" data-icart-qty="${Math.max(0, Number(it.quantity) - 1)}" aria-label="Decrease quantity"`, ICO.minus || "&minus;")}<span class="ic-qv">${Number(it.quantity)}</span>${btn("ic-qb", `data-icart-line="${idx + 1}" data-icart-key="${lk}" data-icart-delta="1" data-icart-qty="${Number(it.quantity) + 1}" aria-label="Increase quantity"`, ICO.plus || "+")}</div>`}${btn("ic-rm", `data-icart-qty="0" data-icart-line="${idx + 1}" data-icart-key="${lk}" aria-label="Remove"`, ICO.tr)}`}</div></div></div>`;
            }).join("")}</div>`;
          }
          bd += orderNote("below_items");
          if (!isEmptyCart && !dsn.drawerWidgetOrder && tmCfg.position === "after_products") bd += renderTimer();
        } else if (w.widgetType === "PRODUCT_UPSELL") {
          const isManual = c.sourceMode === "manual";
          const allowEmpty = isManual && Boolean(c.showInEmptyCart);
          const hasEmpSlider = Array.isArray(ciCfg.emptyCartProducts) && ciCfg.emptyCartProducts.length > 0;
          if (showUpsells === false) continue;
          if (isEmptyCart && (hasEmpSlider || !allowEmpty)) continue;
          if (!(isEmptyCart && allowEmpty) && Number(cart.total_price || 0) < Math.round(Number(c.minCartCents || 0) * (fx || 1))) continue;
          const inCart = new Set((cart.items || []).map((i) => String(i.product_id)));
          const cap = Math.max(1, Math.min(12, Number((!isManual && c.recsMaxItems) || c.maxItemsToShow || 4)));
          const isAv = (v) => v && v.availableForSale !== false;
          const hideInCart = c.hideIfInCart !== false;
          const srcProds = isManual ? (c.products || []) : (Array.isArray(recs) ? recs : (c.products || []));
          const list = srcProds.filter((p) => (!hideInCart || !inCart.has(gid(p.shopifyProductId))) && (!(p.variants || []).length || (p.variants || []).some(isAv))).slice(0, cap);
          if (!list.length) continue;
          const upLayout = c.layout === "grid" || c.layout === "list" || c.layout === "carousel" ? c.layout : "carousel";
          // Full-page cart is wide enough to show a short list at once; a looping slider would show the same product twice.
          const isSl = upLayout === "carousel" && !(isFull && list.length <= 3 && window.innerWidth >= 768);
          const idx = list.length ? (upIdx || 0) % list.length : 0, autoSec = c.autoplaySlider !== false ? Math.max(2, Number(c.autoplayIntervalSec || 3)) : 0;
          const cards = renderUpCards(list, isSl, idx, c.ctaLabel || "+ Add", c.showSavingsBadge !== false);
          const rawHd = (!isManual && c.recsHeading && c.recsHeading !== "You may also like" ? c.recsHeading : "") || c.heading;
          const hdTxt = esc(rawHd && String(rawHd).trim() ? rawHd : "You May Also Like");
          const slideW = list.length <= 1 ? "100%" : `${idx * 248}px`;
          const upBody = isSl ? `<div class="ic-up-vp" data-icart-slider="${list.length}" data-icart-auto="${autoSec}"><div class="ic-up-trk" style="transform:translateX(-${list.length <= 1 ? "0%" : slideW})">${cards}</div></div>` : `<div class="ic-ul ${upLayout === "grid" ? "is-grid" : ""}">${cards}</div>`;
          const isUOpen = typeof upOpen === "boolean" ? upOpen : c.defaultOpen !== false;
          const navArrows = isSl && list.length > 1
            ? `<div class="ic-up-nav">${btn("ic-up-arr is-prev", 'data-icart-slide-dir="-1" aria-label="Previous recommendation"', ICO.chL)}${btn("ic-up-arr is-next", 'data-icart-slide-dir="1" aria-label="Next recommendation"', ICO.chR)}</div>`
            : btn("ic-up-chev", `data-icart-up-toggle="1" aria-expanded="${isUOpen}" aria-label="Toggle recommendations"`, ICO.ch);
          const upsellStyles = [];
          for (const key of ["titleColor", "backgroundColor", "textColor", "secondaryColor", "arrowsColor", "buttonColor", "buttonTextColor", "badgeColor", "badgeTextColor"]) {
            const color = c.colors?.[key];
            if (/^#[0-9a-f]{6}$/i.test(color)) upsellStyles.push(`--ic-upsell-${key}:${color}`);
          }
          if (["left", "center", "right"].includes(c.titleAlignment)) upsellStyles.push(`--ic-upsell-align:${c.titleAlignment}`);
          if (Number.isFinite(c.titleSizePx)) upsellStyles.push(`--ic-upsell-size:${c.titleSizePx}px`);
          bd += `<div class="ic-up${isUOpen ? " is-open" : ""}"${upsellStyles.length ? ` style="${esc(upsellStyles.join(";"))}"` : ""}><div class="ic-up-hd-row">${btn("ic-up-hd", `data-icart-up-toggle="1" aria-expanded="${isUOpen}"`, `<span class="ic-up-title"><span class="ic-up-ic">${ICO.sp || ICO.tag}</span><h4 class="ic-uh">${hdTxt}</h4></span>`)}${navArrows}</div><div class="ic-up-body">${upBody}</div></div>`;
        } else if (w.widgetType === "CHECKOUT_ADDONS") {
          if (isEmptyCart) continue;
          const adUnitCents = addonLineQty > 0 && addonLineSum > 0
            ? Math.round(addonLineSum / addonLineQty)
            : Math.round(Number(c.productAddonPriceCents ?? 499) * (fx || 1));
          const adPrice = money(adUnitCents);
          const sw = (inp) => `<span class="ic-sw-wrap">${inp}<span class="ic-sw" aria-hidden="true"><span class="ic-sw-knob"></span></span></span>`;
          const adSub = esc(tStr(c.productAddonSubtitle, "addonSubtitle", "Expedited dispatch & insured care"));
          const adRow = c.enableProductAddon ? `<label class="ic-tog"><span class="ic-tog-ic" aria-hidden="true">${ICO.bolt}</span><span class="ic-tog-body"><span class="ic-tog-top"><span class="ic-tog-t">${esc(c.productAddonTitle || "Priority Handling")}</span><span class="ic-tog-p">+${esc(adPrice)}</span></span><span class="ic-tog-sub">${adSub}</span></span>${sw(`<input type="checkbox" class="ic-sw-inp" data-icart-addon="1"${addonOn ? " checked" : ""} />`)}</label>` : "";
          const subRow = ""; // Subscribe & Save stays hidden until a selling plan is applied.
          bd += `${subRow || c.enableProductAddon || c.enableTermsCheckbox ? `<div class="ic-ad">${subRow}${adRow}${addonErr ? `<div class="ic-ad-err" role="alert">${esc(addonErr)}</div>` : ""}${c.enableTermsCheckbox ? `<label class="ic-trm"><input type="checkbox" data-icart-terms="1"${terms ? " checked" : ""} /><span>${esc(c.termsLabel || "I agree to the Terms & Privacy Policy")}</span></label>` : ""}</div>` : ""}`;
        } else if (w.widgetType === "DISCOUNT_BOX") {
          if (isEmptyCart) continue;
          const isDOpen = Boolean((typeof discOpen === "boolean" ? discOpen : Boolean(c.defaultOpen)) || code);
          const codeStatusHtml = code
            ? (trigEv?.matchedCodeRule
                ? (trigEv.matchedCodeUnlocked
                    ? (trigEv.matchedCodeRule.rewardType === "FREE_SHIPPING"
                        ? fmtCode("codeUnlockedFreeShipping", "Code {{code}} unlocked Free Shipping", code)
                        : trigEv.matchedCodeAmountCents > 0
                          ? fmtCode("codeAppliedAmount", "Code {{code}} applied (-{{amount}})", code, money(trigEv.matchedCodeAmountCents))
                          : fmtCode("codeAppliesAtCheckout", "Code {{code}} applies at checkout", code))
                    : fmtCode("codeShortfall", "Add {{amount}} more to unlock {{code}}", code, money(trigEv.shortfallCents)))
                : codeBad === code
                  ? fmtCode("codeInvalid", "Code {{code}} is not valid for this cart", code)
                  : codeAppliedInShopify
                  ? fmtCode("codeApplied", "Code {{code}} applied", code)
                  : fmtCode("codeAppliesAtCheckout", "Code {{code}} applies at checkout", code))
            : "";
          const dHeading = esc(tStr(c.headingText, "addDiscountCode", "Add a discount code"));
          bd += `<div class="icart-w-discount${isDOpen ? " is-open" : ""}">${btn("ic-dhd", `data-icart-disc-toggle="1" aria-expanded="${isDOpen}"`, `<span class="ic-dhd-l"><span class="ic-dhd-ic">${ICO.tag15 || ICO.tag}</span><span>${dHeading}</span></span><span class="ic-dhd-ch">${ICO.ch}</span>`)}<div class="ic-dbody"><div class="ic-dr"><input type="text" class="ic-inp" data-icart-discount-input="1" value="${esc(code)}" placeholder="${esc(c.placeholder || "Enter promo / discount code")}" />${btn("ic-db", 'data-icart-discount-apply="1"', esc(c.applyButtonText || "Apply"))}</div>${code ? `<div class="ic-da"><span>${codeStatusHtml}</span>${btn("ic-rm", 'data-icart-discount-clear="1" aria-label="Clear"', "&times;")}</div>` : ""}</div></div>`;
        } else if (w.widgetType === "TRUST_BADGES") {
          if (isEmptyCart) continue;
          const payTokenMap = {
            shopify_pay: "Shop Pay",
            shop_pay: "Shop Pay",
            apple_pay: "Apple Pay",
            google_pay: "Google Pay",
            paypal: "PayPal",
            amazon_payments: "Amazon Pay",
            facebook_pay: "Meta Pay",
            meta_pay: "Meta Pay",
            visa: "Visa",
            master: "Mastercard",
            mastercard: "Mastercard",
            american_express: "Amex",
          };
          const normAccepted = Array.isArray(acceptedPayments)
            ? [...new Set(acceptedPayments.map((p) => payTokenMap[String(p || "").toLowerCase()] || "").filter(Boolean))]
            : null;
          const cfgGws = Array.isArray(c.paymentGateways) ? c.paymentGateways : [];
          let gws = [];
          if (normAccepted !== null) {
            if (cfgGws.length > 0) {
              gws = c.onlyAcceptedPayments !== false
                ? cfgGws.filter((g) => normAccepted.includes(g))
                : cfgGws;
            } else {
              gws = normAccepted;
            }
          } else {
            gws = cfgGws;
          }
          const badgesHtml = gws.map((g) => {
            const k = String(g || "").toLowerCase(), S = (wd, b) => `<svg width="${wd}" height="20" viewBox="0 0 ${wd} 22" aria-hidden="true">${b}</svg>`;
            const svg = window.__icartPay?.(k) || rPay2?.(k) || (k.includes("paypal") ? S(64, '<path fill="#003087" d="M6.8 4.2h4.1c1.9 0 3.1 1 2.7 2.9-.4 2.2-1.9 3.3-4.1 3.3H8.1l-.9 5.5H4.7L6.8 4.2Z"/><path fill="#009CDE" d="M9.4 7h3.6c1.7 0 2.7.9 2.4 2.6-.3 1.9-1.7 2.9-3.5 2.9h-1.3l-.8 4.6H7.6L9.4 7Z"/><text x="19.5" y="15.1" fill="#003087" font-size="10.8" font-weight="800" font-style="italic">Pay<tspan fill="#009CDE">Pal</tspan></text>') : S(48, `<text x="5" y="15.2" fill="#1A1F71" font-size="11" font-weight="900" font-style="italic">${esc(String(g).slice(0, 4).toUpperCase())}</text>`));
            const cls = k.includes("apple") ? " is-ap" : k.includes("shop") ? " is-sp" : (k.includes("amex") || k.includes("american")) ? " is-ax" : "";
            return `<span class="ic-pi${cls}" aria-label="${esc(g)}" title="${esc(g)}">${svg}</span>`;
          }).join("");
          const mqMode = c.paymentMarqueeMode || "auto";
          const useMq = c.autoplayPaymentSlider !== false && (mqMode === "marquee" || (mqMode === "auto" && gws.length > 4));
          const mqDur = Math.max(6, Math.min(40, Number(c.paymentMarqueeSpeedSec || 14)));
          const payInner = useMq
            ? `<div class="ic-pp-mq" style="--ic-mq-dur:${mqDur}s"><div class="ic-pp-track"><div class="ic-pp-grp">${badgesHtml}</div><div class="ic-pp-grp" aria-hidden="true">${badgesHtml}</div></div></div>`
            : `<div class="ic-pp${gws.length <= 4 ? ` is-cols-${gws.length}` : ""}">${badgesHtml}</div>`;
          const expHd = esc(tStr(c.expressCheckoutHeading, "expressCheckout", "EXPRESS CHECKOUT"));
          const payHtml = c.showPaymentIcons === false || !gws.length ? "" : `<div class="ic-exp-card"><div class="ic-exp-hd">${expHd}</div>${payInner}</div>`;
          const trustHtml = rTrust(c, pbEv, money, strings);
          const tbHtml = dsn.drawerWidgetOrder || c.belowCheckout === true ? payHtml : `${trustHtml}${payHtml}`;
          if (c.belowCheckout === true) tbBot += `<div class="ic-tb-bot">${trustHtml}</div>`;
          else if (dsn.drawerWidgetOrder) bd += trustHtml;
          if (c.position === "bottom") tbBot += `<div class="ic-tb-bot">${tbHtml}</div>`;
          else tbTop += tbHtml;
        } else if (w.widgetType === "CHECKOUT_BUTTON") {
          if (isEmptyCart) continue;
          const lineDiscTitle = (cart.items || []).filter((it) => !isGiftItem(it)).flatMap((it) => it.line_level_discount_allocations || []).map((a) => a.discount_application?.title).find(Boolean) || "";
          const tierItems = extraPbDisc > 0 ? (pbEv?.discItems || []) : [];
          const autoItems = extraAutoDisc > 0 ? (trigEv?.autoItems || []) : [];
          const codeItems = extraCodeDisc > 0 ? (trigEv?.codeItems || []) : [];
          const allExtraItems = [...tierItems, ...autoItems, ...codeItems];
          const activeCode = code || cart.cart_level_discount_applications?.[0]?.title || lineDiscTitle || (disc > 0 ? (pbEv?.discItems?.[0]?.title || trigEv?.autoItems?.[0]?.title || trig?.[0]?.code) : "") || "";
          let discRowsHtml = "";
          if (paidShopifyDisc > 0) {
            discRowsHtml += `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(cart.cart_level_discount_applications?.[0]?.title || lineDiscTitle || "Shopify Discount")}</span></span><span class="ic-savtxt">-${money(paidShopifyDisc)}</span></div>`;
            discRowsHtml += codeItems.map((cIt) => `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(cIt.title)}</span></span><span class="ic-savtxt">-${money(cIt.amount)}</span></div>`).join("");
          } else if (allExtraItems.length > 0) {
            discRowsHtml += allExtraItems.map((dIt) => `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(dIt.title)}</span></span><span class="ic-savtxt">-${money(dIt.amount)}</span></div>`).join("");
          } else if (disc > 0 || code) {
            discRowsHtml += `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(activeCode || "Discount")}</span></span><span class="ic-savtxt">-${money(disc)}</span></div>`;
          }
          if (code && codeBad !== code && !codeAppliedInShopify && !codeItems.length && !(paidShopifyDisc > 0 && normCode === String(cart.cart_level_discount_applications?.[0]?.title || lineDiscTitle || "").trim().toUpperCase()) && !trigEv?.shortfallCents) {
            discRowsHtml += `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(code)}</span></span><span class="ic-savtxt">${esc(tStr(null, "codeReady", "Code ready"))}</span></div>`;
          }
          const rawCont = c.continueShoppingText || "";
          const contTxt = !rawCont || /^continue shopping$/i.test(rawCont.trim()) ? "Continue Shopping" : rawCont;
          const rawCo = c.checkoutText || "";
          const coTxt = !rawCo || /^proceed to checkout$/i.test(rawCo.trim()) ? "Checkout" : rawCo;
          const shipLabelTxt = esc(tStr(c.shippingLabel, "shippingLabel", "Shipping"));
          const freeShipValTxt = esc(tStr(null, "free", "Free"));
          const subtotalLblTxt = esc(tStr(c.subtotalLabel, "subtotal", "Subtotal"));
          const shipTaxTxt = esc(tStr(c.shippingTaxesNote, "shippingTaxesNote", "Shipping and taxes calculated at checkout."));
          const termsHintTxt = esc(tStr(adCfg.termsBlockedHint, "termsHint", "Accept the terms to continue to checkout."));
          const rowsBlock = `${dsn.showDiscountRows === false ? "" : discRowsHtml}${hasFreeShip ? `<div class="ic-sr"><span>${shipLabelTxt}</span><span class="ic-free">${freeShipValTxt}</span></div>` : ""}${addonOn && addonDisplayCents > 0 ? `<div class="ic-sr"><span>${esc(adCfg.productAddonTitle || "Priority Handling")}</span><span class="ic-addon-amt">+${money(addonDisplayCents)}</span></div>` : ""}`;
          const showCont = !isFull && c.showContinueShopping !== false;
          const viewCart = !isFull && c.showViewCartLink === true ? `<a class="ic-viewcart" href="${esc(window.Shopify?.routes?.root || "/")}cart">View cart</a>` : "";
          ft += `<div class="ic-co" style="${/^#[0-9a-f]{6}$/i.test(dsn.footerBgColor || "") ? `background:${esc(dsn.footerBgColor)};` : ""}${/^#[0-9a-f]{6}$/i.test(dsn.footerTextColor || "") ? `--ic-footer-text:${esc(dsn.footerTextColor)};` : ""}${Number.isFinite(dsn.footerSpacingPx) ? `--ic-footer-gap:${Math.max(0, Math.min(50, dsn.footerSpacingPx))}px;` : ""}">${orderNote("top_footer")}${rowsBlock ? `<div class="ic-co-rows">${rowsBlock}</div>` : ""}${dsn.enableSubtotalLine !== false ? `<div class="ic-st-wrap${rowsBlock ? " has-top-bdr" : ""}"><div class="ic-st-row"><span class="ic-st-lbl">${subtotalLblTxt}</span><div class="ic-st-val">${preTotal > subTotal && dsn.showCmp !== false ? `<span class="ic-cmp">${money(preTotal)}</span>` : ""}<span>${money(subTotal)}</span></div></div><div class="ic-st-sub">${shipTaxTxt}</div></div>` : ""}<div class="ic-co-btns">${termsBlocked ? `<div class="ic-trm-hint">${termsHintTxt}</div>` : ""}${btn("ic-btn", `data-icart-checkout="1"${termsBlocked ? " disabled" : ""}`, `${ICO.lk}<span>${esc(coTxt)}</span>`)}${showCont ? btn("ic-cbtn", 'data-icart-close="1"', `${ICO.arrL || "<span>&larr;</span>"}<span>${esc(contTxt)}</span>`) : ""}${viewCart}</div>${orderNote("bottom_footer")}</div>`;
        }
      } catch (e) { window.__icartErr = e; }
    }
    return `${hd}<div class="ic-ldr" aria-hidden="true"><span class="ic-ldr-bar"></span></div><div class="icart-scroll-body">${bd}${tbTop}</div>${err ? `<div class="ic-err" role="alert">${esc(err)}</div>` : ""}${ft}${tbBot}`;
  };

  window.__icartCmp = (st, fetchFn, onDone) => {
    const rootUrl = window.Shopify?.routes?.root || "/", { cart, cmp, hnd, variants } = st;
    const list = [...new Set((cart?.items || []).map((i) => i.handle).filter((x) => x && !hnd[x]))];
    if (!list.length) return;
    for (const h of list) hnd[h] = true;
    void Promise.all(
      list.map((h) =>
        fetchFn(`${rootUrl}products/${encodeURIComponent(h)}.js`, { headers: { Accept: "application/json" } })
          .then((r) => (r.ok ? r.json() : null))
          .then((prod) => {
            let ch = false;
            if (prod?.variants?.length > 1) { variants[h] = prod.variants; ch = true; }
            for (const v of prod?.variants || []) {
              const cp = Number(v.compare_at_price || 0);
              if (cp > 0 && cmp[String(v.id)] !== cp) { cmp[String(v.id)] = cp; ch = true; }
            }
            return ch;
          })
          .catch(() => false),
      ),
    ).then((flags) => { if (flags.some(Boolean)) onDone(); });
  };

  window.__icartOnWidgetsReady?.();
})();
