(() => {
  window.__icartRenderHtml = function (tmpl, isFull, ctx) {
    const H = window.__icartH;
    if (!H) return "";
    const { esc, gid, ICO, btn, rHeader, rTrust, rPay2 } = H;
    const { cart, cartLoading, pbEv, code, discOpen, terms, sel, cmp, money, timerStr, fx, trig, upIdx, upOpen, recs, showUpsells } = ctx;
    const widgets = (tmpl.widgets || []).filter((w) => w.enabled !== false).sort((a, b) => (a.position || 0) - (b.position || 0));
    const dsn = tmpl.design || {}, adW = widgets.find((w) => w.widgetType === "CHECKOUT_ADDONS"), adCfg = adW?.config || {};
    const subOn = cart.attributes?._icart_subscribe === "yes";
    const addonOn = cart.attributes?._icart_addon === "yes";
    const termsBlocked = Boolean(adW && adCfg.enableTermsCheckbox && !terms);
    const hasFreeShip = Boolean(pbEv?.unlocked?.some((u) => u.rewardType === "FREE_SHIPPING"));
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
    const extraDisc = paidShopifyDisc > 0 ? 0 : (pbEv ? pbEv.disc : 0);
    const disc = paidShopifyDisc + extraDisc;
    const subTotal = Math.max(0, cartTotal - extraDisc - giftFinalSum);
    const preTotal = Math.max(0, subTotal + disc);
    const tmW = widgets.find((w) => w.widgetType === "COUNTDOWN_TIMER"), tmCfg = tmW?.config || {};
    const renderTimer = () => {
      if (!tmW) return "";
      const tpl = tmCfg.messageTemplate || "Your products are reserved for {TIMER} minutes!";
      const hCls = tmCfg.height === "slim" ? "is-slim" : tmCfg.height === "thick" ? "is-thick" : "";
      const sty = `background:${esc(tmCfg.bgColor || "#ecfdf5")};border-color:${esc(tmCfg.borderColor || "#a7f3d0")};font-size:${Number(tmCfg.fontSizePx || 12)}px`;
      return `<div class="ic-tm ${hCls}" style="${sty}" data-icart-timer-mins="${esc(tmCfg.minutes ?? 10)}" data-icart-timer-tpl="${esc(tpl)}">${esc(tpl.replace(/\{\{time\}\}|\{TIMER\}/g, timerStr(tmCfg.minutes)))}</div>`;
    };

    const isEmptyCart = !cart.items?.length;
    const ciW = widgets.find((w) => w.widgetType === "CART_ITEMS"), ciCfg = ciW?.config || {};
    const empBanOn = ciCfg.showEmptyCartBanner !== false;
    const empBanTxt = ciCfg.emptyCartBannerText || (pbEv?.tiers?.length ? "FREE SHIPPING & GIFTS UNLOCK AS YOU SHOP!" : "");
    let hd = "", bd = "", ft = "", tbTop = "", tbBot = "";
    for (const w of widgets) {
      try {
        const c = w.config || {};
        if (w.widgetType === "HEADER") {
          hd += rHeader(c, isFull, cart.item_count || 0, isEmptyCart && empBanOn ? empBanTxt : "");
        } else if (w.widgetType === "PROGRESS_BAR" && pbEv && (!isEmptyCart || c.showOnEmptyCart)) {
          const ts = pbEv.tiers || [], allOk = ts.length > 0 && pbEv.unlocked.length >= ts.length;
          const barClr = c.barColor || "#144227", trkClr = c.trackColor || "#e6e9e7";
          const okIc = c.completeIconColor || barClr, noIc = c.incompleteIconColor || "#6b7280";
          const nodeIc = (rt) => rt === "FREE_GIFT" ? (ICO.gf || ICO.ok) : rt === "FREE_SHIPPING" ? (ICO.truck || ICO.ok) : (ICO.tag || ICO.ok);
          bd += `<div class="ic-pb"><div class="ic-pb-top"><span class="ic-pb-ic" style="color:${esc(allOk ? okIc : barClr)}">${ICO.seal || ICO.ok}</span><div class="ic-pb-msg">${esc(pbEv.msg)}</div></div><div class="ic-pb-step"><div class="ic-pb-t" style="display:block;background:${esc(trkClr)}"><span class="ic-pb-f" style="display:block;width:${pbEv.pct}%;background:${esc(barClr)}"></span></div><div class="ic-pb-nodes" style="grid-template-columns:repeat(${Math.max(1, ts.length)},minmax(0,1fr))">${ts.map((t) => {
            const ok = pbEv.unlocked.some((u) => u.id === t.id);
            const sub = t.thresholdType === "QUANTITY" ? `${t.thresholdValue} item${t.thresholdValue === 1 ? "" : "s"}` : money(Math.round(Number(t.thresholdValue || 0) * (pbEv.fx || 1)));
            const rawDesc = String(t.rewardDescription || "").trim();
            const isAutoMoneyDesc = t.thresholdType !== "QUANTITY" && /^Unlock at\s+(?:\$|[^\w\s]|USD|EUR|GBP|INR|CAD|AUD)/i.test(rawDesc);
            const descTxt = !rawDesc || isAutoMoneyDesc ? (rawDesc ? `Unlock at ${sub}` : sub) : rawDesc;
            return `<div class="ic-pb-node${ok ? " ok" : ""}"><span class="ic-pb-circle" style="background:${esc(ok ? okIc : noIc)}">${nodeIc(t.rewardType)}</span><span class="ic-pb-pt">${esc(t.title)}</span><span class="ic-pb-ps">${esc(descTxt)}</span></div>`;
          }).join("")}</div></div></div>`;
        } else if (w.widgetType === "COUNTDOWN_TIMER" && !isEmptyCart && tmCfg.position !== "after_products") {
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
            const ctaSty = `${c.emptyCartCtaBgColor ? `background:${esc(c.emptyCartCtaBgColor)};` : ""}${c.emptyCartCtaTextColor ? `color:${esc(c.emptyCartCtaTextColor)};` : ""}`;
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
            const qCnt = Number(cart.item_count || (cart.items || []).reduce((s, i) => s + Number(i.quantity || 1), 0));
            bd += `<div class="ic-items-hd"><span>IN YOUR CART</span><span class="ic-items-cnt">${qCnt} ${qCnt === 1 ? "item" : "items"}</span></div>`;
            bd += `<div class="ic-items">${cart.items.map((it, idx) => {
              const gift = Boolean(it.properties?._icart_gift), orig = Number(it.original_line_price || 0), fin = Number(it.final_line_price || 0);
              const cmpUnit = Number(cmp?.[String(it.variant_id)] || 0), cmpLine = Math.max(orig, cmpUnit > 0 ? cmpUnit * Number(it.quantity || 1) : 0);
              const img = it.image ? `<img class="ic-img" src="${esc(it.image)}" alt="${esc(it.product_title)}" />` : '<div class="ic-img"></div>';
              const showCmp = c.showCompareAtPrice !== false && dsn.showStrikethroughPrices !== false && cmpLine > fin;
              const lk = esc(it.key || "");
              return `<div class="ic-ln">${img}<div class="ic-lb"><div class="ic-lh"><div><a class="ic-lt" href="${esc(it.url || "#")}">${esc(it.product_title || it.title)}</a>${it.variant_title && it.variant_title !== "Default Title" ? `<div><span class="ic-lv">${esc(it.variant_title)}</span></div>` : ""}</div><div class="ic-pc">${gift ? `<span class="ic-free">Free</span>${cmpLine > 0 ? `<span class="ic-cmp">${money(cmpLine)}</span>` : ""}` : `<div class="ic-pr"><span>${money(fin)}</span>${showCmp ? `<span class="ic-cmp">${money(cmpLine)}</span>` : ""}</div>`}</div></div><div class="ic-lf">${gift ? '<span class="ic-comp">Complimentary</span>' : `<div class="ic-qc">${btn("ic-qb", `data-icart-line="${idx + 1}" data-icart-key="${lk}" data-icart-delta="-1" data-icart-qty="${Math.max(0, Number(it.quantity) - 1)}"`, ICO.minus || "&minus;")}<span class="ic-qv">${Number(it.quantity)}</span>${btn("ic-qb", `data-icart-line="${idx + 1}" data-icart-key="${lk}" data-icart-delta="1" data-icart-qty="${Number(it.quantity) + 1}"`, ICO.plus || "+")}</div>${btn("ic-rm", `data-icart-qty="0" data-icart-line="${idx + 1}" data-icart-key="${lk}" aria-label="Remove"`, ICO.tr)}`}</div></div></div>`;
            }).join("")}</div>`;
          }
          if (!isEmptyCart && tmCfg.position === "after_products") bd += renderTimer();
        } else if (w.widgetType === "PRODUCT_UPSELL") {
          if (isEmptyCart || showUpsells === false) continue;
          if (Number(cart.total_price || 0) < Math.round(Number(c.minCartCents || 0) * (fx || 1))) continue;
          const inCart = new Set((cart.items || []).map((i) => String(i.product_id)));
          const cap = Math.max(1, Math.min(12, Number(c.maxItemsToShow || 4)));
          const isAv = (v) => v && v.availableForSale !== false;
          const hideInCart = c.hideIfInCart !== false;
          const srcProds = Array.isArray(recs) ? recs : (c.products || []);
          const list = srcProds.filter((p) => (!hideInCart || !inCart.has(gid(p.shopifyProductId))) && (!(p.variants || []).length || (p.variants || []).some(isAv))).slice(0, cap);
          if (!list.length) continue;
          const isSl = c.layout === "carousel" || (c.autoplaySlider !== false && c.layout !== "grid");
          const idx = list.length ? (upIdx || 0) % list.length : 0, autoSec = c.autoplaySlider !== false ? Math.max(2, Number(c.autoplayIntervalSec || 3)) : 0;
          const items = isSl && list.length > 1 ? [...list, list[0], list[1 % list.length]] : list;
          const cards = items.map((p) => {
            const vs = (p.variants || []).filter(isAv), vid = sel[p.shopifyProductId] && vs.some((x) => x.id === sel[p.shopifyProductId]) ? sel[p.shopifyProductId] : vs[0]?.id || p.shopifyProductId, v = vs.find((x) => x.id === vid) || vs[0];
            const mMul = p._nativeFx ? 1 : (fx || 1);
            const img = v?.imageUrl || p.imageUrl || "", pr = Math.round(Number(v?.priceCents ?? p.priceCents ?? 0) * mMul), cmp = Math.round(Number(v?.compareAtPriceCents ?? p.compareAtPriceCents ?? 0) * mMul);
            const offPct = cmp > pr ? Math.round(((cmp - pr) / cmp) * 100) : 0;
            const varCtrl = vs.length > 1
              ? `<select class="ic-usel" data-icart-upsell-prod="${esc(p.shopifyProductId)}">${vs.map((o) => `<option value="${esc(o.id)}"${o.id === vid ? " selected" : ""}>${esc(o.title)}</option>`).join("")}</select>`
              : vs.length === 1 && vs[0].title && vs[0].title !== "Default Title"
                ? `<span class="ic-usel-static">${esc(vs[0].title)}</span>`
                : "";
            const card = `<div class="icart-upsell-card"><div class="ic-uwrap">${offPct > 0 ? `<span class="ic-ubdg">${offPct}% OFF</span>` : ""}${img ? `<img class="ic-uimg" src="${esc(img)}" alt="${esc(p.title)}" />` : '<div class="ic-uimg"></div>'}</div><div class="ic-uinfo"><div class="ic-un">${esc(p.title)}</div><div class="ic-upx"><span>${money(pr)}</span>${cmp > pr ? ` <span class="ic-cmp">${money(cmp)}</span>` : ""}</div><div class="ic-uact">${varCtrl}${btn("ic-uadd", `data-icart-add-variant="${esc(gid(vid))}"`, esc(c.ctaLabel || "+ Add"))}</div></div></div>`;
            return isSl ? `<div class="ic-up-sl${list.length <= 1 ? " is-single" : ""}">${card}</div>` : card;
          }).join("");
          const rawHd = c.heading;
          const hdTxt = esc(!rawHd || /^(complete the look|frequently bought together)$/i.test(String(rawHd).trim()) ? "You May Also Like" : rawHd);
          const slideW = list.length <= 1 ? "100%" : `${idx * 248}px`;
          const upBody = isSl ? `<div class="ic-up-vp" data-icart-slider="${list.length}" data-icart-auto="${autoSec}"><div class="ic-up-trk" style="transform:translateX(-${list.length <= 1 ? "0%" : slideW})">${cards}</div></div>` : `<div class="ic-ul ${c.layout === "grid" ? "is-grid" : ""}">${cards}</div>`;
          const isUOpen = upOpen !== false;
          const navArrows = isSl && list.length > 1
            ? `<div class="ic-up-nav">${btn("ic-up-arr", 'data-icart-slide-dir="-1" aria-label="Previous recommendation"', ICO.chL)}${btn("ic-up-arr", 'data-icart-slide-dir="1" aria-label="Next recommendation"', ICO.chR)}</div>`
            : btn("ic-up-chev", `data-icart-up-toggle="1" aria-expanded="${isUOpen}" aria-label="Toggle recommendations"`, ICO.ch);
          bd += `<div class="ic-up${isUOpen ? " is-open" : ""}"><div class="ic-up-hd-row">${btn("ic-up-hd", `data-icart-up-toggle="1" aria-expanded="${isUOpen}"`, `<span class="ic-up-title"><span class="ic-up-ic">${ICO.sp || ICO.tag}</span><h4 class="ic-uh">${hdTxt}</h4></span>`)}${navArrows}</div><div class="ic-up-body">${upBody}</div></div>`;
        } else if (w.widgetType === "CHECKOUT_ADDONS") {
          if (isEmptyCart) continue;
          const subTxt = (c.subscriptionLabel || "Upgrade to {{selling_plan_group_name}}").replace(/\{\{selling_plan_group_name\}\}/g, `Subscribe & Save ${c.subscriptionDiscountPct || 20}%`);
          const adPrice = money(Math.round(Number(c.productAddonPriceCents ?? 499) * (fx || 1)));
          const adRow = c.enableProductAddon ? `<label class="ic-tog"><span>${esc(c.productAddonTitle || "Priority Handling")} (${esc(adPrice)})</span><input type="checkbox" data-icart-addon="1"${addonOn ? " checked" : ""} /></label>` : "";
          bd += `${c.enableSubscriptionUpgrade || c.enableProductAddon || c.enableTermsCheckbox ? `<div class="ic-ad">${c.enableSubscriptionUpgrade ? `<label class="ic-tog"><span>${esc(subTxt)}</span><input type="checkbox" data-icart-sub="1"${subOn ? " checked" : ""}${subOn && c.preventDowngrades ? " disabled" : ""} /></label>` : ""}${adRow}${c.enableTermsCheckbox ? `<label class="ic-trm"><input type="checkbox" data-icart-terms="1"${terms ? " checked" : ""} /><span>${esc(c.termsLabel || "I agree to the Terms & Privacy Policy")}</span></label>` : ""}</div>` : ""}`;
        } else if (w.widgetType === "DISCOUNT_BOX") {
          if (isEmptyCart) continue;
          const isDOpen = Boolean(discOpen || code);
          bd += `<div class="icart-w-discount${isDOpen ? " is-open" : ""}">${btn("ic-dhd", `data-icart-disc-toggle="1" aria-expanded="${isDOpen}"`, `<span class="ic-dhd-l"><span class="ic-dhd-ic">${ICO.tag15 || ICO.tag}</span><span>Add a discount code</span></span><span class="ic-dhd-ch">${ICO.ch}</span>`)}<div class="ic-dbody"><div class="ic-dr"><input type="text" class="ic-inp" data-icart-discount-input="1" value="${esc(code)}" placeholder="${esc(c.placeholder || "Enter promo / discount code")}" />${btn("ic-db", 'data-icart-discount-apply="1"', esc(c.applyButtonText || "Apply"))}</div>${code ? `<div class="ic-da"><span>Code <strong>${esc(code)}</strong> applies at checkout</span>${btn("ic-rm", 'data-icart-discount-clear="1" aria-label="Clear"', "&times;")}</div>` : ""}</div></div>`;
        } else if (w.widgetType === "TRUST_BADGES") {
          if (isEmptyCart) continue;
          const gws = Array.isArray(c.paymentGateways) && c.paymentGateways.length ? c.paymentGateways : ["Apple Pay", "PayPal", "Shop Pay", "Google Pay"];
          const payHtml = c.showPaymentIcons === false ? "" : `<div class="ic-pp">${gws.map((g) => {
            const k = String(g || "").toLowerCase(), S = (wd, b) => `<svg width="${wd}" viewBox="0 0 ${wd} 18">${b}</svg>`;
            const svg = window.__icartPay?.(k) || rPay2?.(k) || (k.includes("paypal") ? S(46, '<path fill="#003087" d="M5.4 3.2h3.4c1.6 0 2.6.8 2.3 2.4-.3 1.9-1.6 2.8-3.4 2.8H6.5L5.7 13H3.6z"/><path fill="#009CDE" d="M7.6 5.6h3c1.4 0 2.2.7 2 2.1-.3 1.6-1.4 2.4-2.9 2.4H8.6L7.9 14H6z"/><text x="14.5" y="12.5" fill="#003087" font-size="8.5" font-style="italic">Pay<tspan fill="#009CDE">Pal</tspan></text>') : S(34, `<text x="3" y="12.8" fill="#1A1F71" font-size="9" font-style="italic">${esc(String(g).slice(0, 4).toUpperCase())}</text>`));
            return `<span class="ic-pi${k.includes("shop") ? " is-sp" : ""}" aria-label="${esc(g)}">${svg}</span>`;
          }).join("")}</div>`;
          const tbHtml = `${rTrust(c)}${payHtml}`;
          if (c.position === "bottom") tbBot += tbHtml;
          else tbTop += tbHtml;
        } else if (w.widgetType === "CHECKOUT_BUTTON") {
          if (isEmptyCart) continue;
          const lineDiscTitle = (cart.items || []).filter((it) => !isGiftItem(it)).flatMap((it) => it.line_level_discount_allocations || []).map((a) => a.discount_application?.title).find(Boolean) || "";
          const tierItems = pbEv?.discItems || [];
          const showStackedRows = tierItems.length > 1 && (extraDisc > 0 || Math.abs(paidShopifyDisc - (pbEv?.disc || 0)) <= 2);
          const singleTierTitle = tierItems.length === 1 ? tierItems[0].title : "";
          const activeCode = code || cart.cart_level_discount_applications?.[0]?.title || lineDiscTitle || (disc > 0 ? singleTierTitle || trig?.[0]?.code : "") || "";
          const discRowsHtml = showStackedRows
            ? tierItems.map((dIt) => `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(dIt.title)}</span></span><span class="ic-savtxt">-${money(dIt.amount)}</span></div>`).join("") + (code ? `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(code)}</span></span><span class="ic-savtxt">Code ready</span></div>` : "")
            : (disc > 0 || code ? `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag14 || ICO.tag}<span class="ic-disc-txt">${esc(activeCode || "Discount")}</span></span><span class="ic-savtxt">-${money(disc)}</span></div>` : "");
          const rawCont = c.continueShoppingText || "";
          const contTxt = !rawCont || /^continue shopping$/i.test(rawCont.trim()) ? "Continue Shopping" : rawCont;
          const rawCo = c.checkoutText || "";
          const coTxt = !rawCo || /^proceed to checkout$/i.test(rawCo.trim()) ? "Checkout" : rawCo;
          const rowsBlock = `${discRowsHtml}${hasFreeShip ? `<div class="ic-sr"><span>Shipping</span><span class="ic-free">Free</span></div>` : ""}`;
          const showCont = !isFull && c.showContinueShopping !== false;
          ft += `<div class="ic-co">${rowsBlock ? `<div class="ic-co-rows">${rowsBlock}</div>` : ""}${dsn.enableSubtotalLine !== false ? `<div class="ic-st-wrap${rowsBlock ? " has-top-bdr" : ""}"><div class="ic-st-row"><span class="ic-st-lbl">Subtotal</span><div class="ic-st-val">${preTotal > subTotal && dsn.showCmp !== false ? `<span class="ic-cmp">${money(preTotal)}</span>` : ""}<span>${money(subTotal)}</span></div></div><div class="ic-st-sub">Shipping and taxes calculated at checkout.</div></div>` : ""}<div class="ic-co-btns">${btn("ic-btn", `data-icart-checkout="1"${termsBlocked ? " disabled" : ""}`, `${ICO.lk}<span>${esc(coTxt)}</span>`)}${showCont ? btn("ic-cbtn", 'data-icart-close="1"', `${ICO.arrL || "<span>&larr;</span>"}<span>${esc(contTxt)}</span>`) : ""}</div></div>`;
        }
      } catch (e) { window.__icartErr = e; }
    }
    return `${hd}<div class="ic-ldr" aria-hidden="true"><span class="ic-ldr-bar"></span></div><div class="icart-scroll-body">${bd}</div>${tbTop}${ft}${tbBot}`;
  };

  window.__icartCmp = (st, fetchFn, onDone) => {
    const rootUrl = window.Shopify?.routes?.root || "/", { cart, cmp, hnd } = st;
    const list = [...new Set((cart?.items || []).map((i) => i.handle).filter((x) => x && !hnd[x]))];
    if (!list.length) return;
    for (const h of list) hnd[h] = true;
    void Promise.all(
      list.map((h) =>
        fetchFn(`${rootUrl}products/${encodeURIComponent(h)}.js`, { headers: { Accept: "application/json" } })
          .then((r) => (r.ok ? r.json() : null))
          .then((prod) => {
            let ch = false;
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
