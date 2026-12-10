(() => {
  window.__icartRenderHtml = function (tmpl, isFull, ctx) {
    const H = window.__icartH;
    if (!H) return "";
    const { esc, gid, ICO, btn, rHeader, rTrust, rPay2 } = H;
    const { cart, cartLoading, pbEv, code, terms, sel, cmp, money, timerStr, fx, trig, upIdx, upOpen } = ctx;
    const widgets = (tmpl.widgets || []).filter((w) => w.enabled !== false).sort((a, b) => (a.position || 0) - (b.position || 0));
    const dsn = tmpl.design || {}, adW = widgets.find((w) => w.widgetType === "CHECKOUT_ADDONS"), adCfg = adW?.config || {};
    const subOn = cart.attributes?._icart_subscribe === "yes";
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
    let hd = "", bd = "", ft = "", tbTop = "", tbBot = "";
    for (const w of widgets) {
      try {
        const c = w.config || {};
        if (w.widgetType === "HEADER") {
          hd += rHeader(c, isFull, cart.item_count || 0);
        } else if (w.widgetType === "PROGRESS_BAR" && pbEv && (!isEmptyCart || c.showOnEmptyCart)) {
          const ts = pbEv.tiers || [], unCnt = pbEv.unlocked.length;
          const barClr = c.barColor || "#047857", trkClr = c.trackColor || "#e5e7eb";
          const okIc = c.completeIconColor || barClr, noIc = c.incompleteIconColor || "#4d4949";
          const nodeIc = (rt) => rt === "FREE_GIFT" ? (ICO.gf || ICO.ok) : rt === "FREE_SHIPPING" ? (ICO.truck || ICO.ok) : (ICO.tag || ICO.ok);
          bd += `<div class="ic-pb"><div class="ic-pb-top"><div class="ic-pb-msg">${esc(pbEv.msg)}</div><span class="ic-pb-cnt">${unCnt} / ${ts.length}</span></div><div class="ic-pb-step"><div class="ic-pb-t" style="display:block;background:${esc(trkClr)}"><span class="ic-pb-f" style="display:block;width:${pbEv.pct}%;background:${esc(barClr)}"></span></div><div class="ic-pb-nodes" style="grid-template-columns:repeat(${Math.max(1, ts.length)},minmax(0,1fr))">${ts.map((t) => {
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
          const upW = widgets.find((x) => x.widgetType === "PRODUCT_UPSELL"), rCfg = upW?.config || {};
          if (cartLoading) {
            bd += '<div class="ic-items"><div class="ic-emp" style="padding:28px 20px"><span class="ic-spin" style="display:inline-block;width:22px;height:22px"></span><p class="ic-emp-sub" style="margin:10px auto 0">Updating your cart...</p></div></div>';
          } else if (isEmptyCart) {
            const ctaLbl = esc((upW && rCfg.shopNowText) || c.emptyCartCta || "Shop now");
            const cta = upW && rCfg.enableShopNowButton
              ? `<a class="ic-emp-cta" href="${esc(rCfg.shopNowUrl || "/collections")}"><span>${ctaLbl}</span><span>&rarr;</span></a>`
              : `<button type="button" class="ic-emp-cta" data-icart-close="1"><span>${ctaLbl}</span><span>&rarr;</span></button>`;
            const empTitle = esc(c.emptyCartText || "Your cart is empty");
            const empSub = esc((upW && rCfg.emptyHeaderText) || "Add your favourite items to unlock free shipping and complimentary gifts.");
            const pbTs = pbEv?.tiers || [];
            const chips = pbTs.length
              ? `<div class="ic-emp-div"></div><div class="ic-emp-tiers">${pbTs.map((t) => {
                  const ic = t.rewardType === "FREE_GIFT" ? (ICO.gf || ICO.ok) : t.rewardType === "FREE_SHIPPING" ? (ICO.truck || ICO.ok) : (ICO.tag || ICO.ok);
                  const valStr = t.thresholdType === "QUANTITY" ? `${t.thresholdValue}+` : `${money(Math.round(Number(t.thresholdValue || 0) * (pbEv.fx || 1))).replace(/\.00$/, "")}+`;
                  const shortT = t.rewardType === "FREE_SHIPPING" ? "Free ship" : t.title;
                  return `<div class="ic-emp-chip">${ic}<span>${esc(`${shortT} ${valStr}`)}</span></div>`;
                }).join("")}</div>`
              : "";
            bd += `<div class="ic-items is-empty"><div class="ic-emp"><div class="ic-emp-ico">${ICO.cart || ICO.bg}</div><h4 class="ic-emp-t">${empTitle}</h4><p class="ic-emp-sub">${empSub}</p>${cta}${chips}</div></div>`;
          } else {
            bd += `<div class="ic-items">${cart.items.map((it, idx) => {
              const gift = Boolean(it.properties?._icart_gift), orig = Number(it.original_line_price || 0), fin = Number(it.final_line_price || 0);
              const cmpUnit = Number(cmp?.[String(it.variant_id)] || 0), cmpLine = Math.max(orig, cmpUnit > 0 ? cmpUnit * Number(it.quantity || 1) : 0);
              const img = it.image ? `<img class="ic-img" src="${esc(it.image)}" alt="${esc(it.product_title)}" />` : '<div class="ic-img"></div>';
              const showCmp = c.showCompareAtPrice !== false && dsn.showStrikethroughPrices !== false && cmpLine > fin;
              const lk = esc(it.key || "");
              return `<div class="ic-ln">${img}<div class="ic-lb"><div class="ic-lh"><div><a class="ic-lt" href="${esc(it.url || "#")}">${esc(it.product_title || it.title)}</a>${it.variant_title && it.variant_title !== "Default Title" ? `<div class="ic-lv">${esc(it.variant_title)}</div>` : ""}</div><div class="ic-pc">${gift ? `<span class="ic-free">Free</span>${cmpLine > 0 ? `<span class="ic-cmp">${money(cmpLine)}</span>` : ""}` : `<div class="ic-pr"><span>${money(fin)}</span>${showCmp ? `<span class="ic-cmp">${money(cmpLine)}</span>` : ""}</div>`}</div></div><div class="ic-lf">${gift ? '<span class="ic-comp">Complimentary</span>' : `<div class="ic-qc">${btn("ic-qb", `data-icart-line="${idx + 1}" data-icart-key="${lk}" data-icart-delta="-1" data-icart-qty="${Math.max(0, Number(it.quantity) - 1)}"`, "&minus;")}<span class="ic-qv">${Number(it.quantity)}</span>${btn("ic-qb", `data-icart-line="${idx + 1}" data-icart-key="${lk}" data-icart-delta="1" data-icart-qty="${Number(it.quantity) + 1}"`, "+")}</div>${btn("ic-rm", `data-icart-qty="0" data-icart-line="${idx + 1}" data-icart-key="${lk}" aria-label="Remove"`, ICO.tr)}`}</div></div></div>`;
            }).join("")}</div>`;
          }
          if (!isEmptyCart && tmCfg.position === "after_products") bd += renderTimer();
        } else if (w.widgetType === "PRODUCT_UPSELL") {
          if (isEmptyCart) continue;
          const isEmpty = !cart.items?.length;
          if (!isEmpty && Number(cart.total_price || 0) < Math.round(Number(c.minCartCents || 0) * (fx || 1))) continue;
          const inCart = new Set((cart.items || []).map((i) => String(i.product_id)));
          const cap = Math.max(1, Math.min(12, Number(isEmpty ? c.recsMaxItems || 3 : c.maxItemsToShow || 4)));
          const isAv = (v) => v && v.availableForSale !== false;
          const list = (c.products || []).filter((p) => (!c.hideIfInCart || !inCart.has(gid(p.shopifyProductId))) && (!(p.variants || []).length || (p.variants || []).some(isAv))).slice(0, cap);
          if (!list.length) continue;
          const isSl = c.layout === "carousel" || (c.autoplaySlider !== false && c.layout !== "grid");
          const idx = list.length ? (upIdx || 0) % list.length : 0, autoSec = c.autoplaySlider !== false ? Math.max(2, Number(c.autoplayIntervalSec || 3)) : 0;
          const items = isSl && list.length > 1 ? [...list, list[0], list[1 % list.length]] : list;
          const cards = items.map((p) => {
            const vs = (p.variants || []).filter(isAv), vid = sel[p.shopifyProductId] && vs.some((x) => x.id === sel[p.shopifyProductId]) ? sel[p.shopifyProductId] : vs[0]?.id || p.shopifyProductId, v = vs.find((x) => x.id === vid) || vs[0];
            const img = v?.imageUrl || p.imageUrl || "", pr = Math.round(Number(v?.priceCents ?? p.priceCents ?? 0) * (fx || 1)), cmp = Math.round(Number(v?.compareAtPriceCents ?? p.compareAtPriceCents ?? 0) * (fx || 1));
            const offPct = cmp > pr ? Math.round(((cmp - pr) / cmp) * 100) : 0;
            const card = `<div class="icart-upsell-card"><div class="ic-utop"><div class="ic-uwrap">${offPct > 0 ? `<span class="ic-ubdg">${offPct}% OFF</span>` : ""}${img ? `<img class="ic-uimg" src="${esc(img)}" alt="${esc(p.title)}" />` : '<div class="ic-uimg"></div>'}</div><div class="ic-ui"><div class="ic-un">${esc(p.title)}</div><div class="ic-upx"><strong>${money(pr)}</strong>${cmp > pr ? ` <span class="ic-cmp">${money(cmp)}</span>` : ""}</div></div></div><div class="ic-ubot">${vs.length > 1 ? `<select class="ic-usel" data-icart-upsell-prod="${esc(p.shopifyProductId)}">${vs.map((o) => `<option value="${esc(o.id)}"${o.id === vid ? " selected" : ""}>${esc(o.title)}</option>`).join("")}</select>` : ""}${btn("ic-uadd", `data-icart-add-variant="${esc(gid(vid))}"`, esc(c.ctaLabel || "+ Add"))}</div></div>`;
            return isSl ? `<div class="ic-up-sl">${card}</div>` : card;
          }).join("");
          const hdTxt = esc(isEmpty ? c.recsHeading || "You may also like" : c.heading || "Complete the look");
          const dots = isSl && list.length > 1 ? `<div class="ic-up-dots">${list.map((_, i) => btn(`ic-up-dot${i === idx ? " ok" : ""}`, `data-icart-slide-to="${i}" aria-label="Slide ${i + 1}"`, "")).join("")}</div>` : "";
          const step = typeof window !== "undefined" && window.innerWidth <= 420 ? 100 : 45;
          const upBody = isSl ? `<div class="ic-up-vp" data-icart-slider="${list.length}" data-icart-auto="${autoSec}"><div class="ic-up-trk" style="transform:translateX(-${idx * step}%)">${cards}</div></div>${dots}` : `<div class="ic-ul ${c.layout === "grid" ? "is-grid" : ""}">${cards}</div>`;
          bd += `<div class="ic-up${upOpen ? " is-open" : ""}">${btn("ic-up-hd", `data-icart-up-toggle="1" aria-expanded="${Boolean(upOpen)}"`, `<h4 class="ic-uh">${hdTxt}</h4><span class="ic-up-chev">${ICO.ch}</span>`)}<div class="ic-up-body">${upBody}</div></div>`;
        } else if (w.widgetType === "CHECKOUT_ADDONS") {
          if (isEmptyCart) continue;
          const subTxt = (c.subscriptionLabel || "Upgrade to {{selling_plan_group_name}}").replace(/\{\{selling_plan_group_name\}\}/g, `Subscribe & Save ${c.subscriptionDiscountPct || 20}%`);
          bd += `${c.enableSubscriptionUpgrade || c.enableTermsCheckbox ? `<div class="ic-ad">${c.enableSubscriptionUpgrade ? `<label class="ic-tog"><span>${esc(subTxt)}</span><input type="checkbox" data-icart-sub="1"${subOn ? " checked" : ""}${subOn && c.preventDowngrades ? " disabled" : ""} /></label>` : ""}${c.enableTermsCheckbox ? `<label class="ic-trm"><input type="checkbox" data-icart-terms="1"${terms ? " checked" : ""} /><span>${esc(c.termsLabel || "I agree to the Terms & Privacy Policy")}</span></label>` : ""}</div>` : ""}`;
        } else if (w.widgetType === "DISCOUNT_BOX") {
          if (isEmptyCart) continue;
          bd += `<div class="icart-w-discount"><div class="ic-dr"><input type="text" class="ic-inp" data-icart-discount-input="1" value="${esc(code)}" placeholder="${esc(c.placeholder || "Have a coupon code?")}" />${btn("ic-db", 'data-icart-discount-apply="1"', esc(c.applyButtonText || "Apply"))}</div>${code ? `<div class="ic-da"><span>Code <strong>${esc(code)}</strong> applies at checkout</span>${btn("ic-rm", 'data-icart-discount-clear="1" aria-label="Clear"', "&times;")}</div>` : ""}</div>`;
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
          const activeCode = code || cart.cart_level_discount_applications?.[0]?.title || lineDiscTitle || (disc > 0 ? trig?.[0]?.code : "") || "";
          const contTxt = c.continueShoppingText || "Continue shopping";
          ft += `<div class="ic-co">${disc > 0 || code ? `<div class="ic-sr"><span class="ic-disc-lbl">${ICO.tag}<span class="ic-disc-txt">${esc(activeCode || "Discount")}</span></span><span class="ic-savtxt">-${money(disc)}</span></div>` : ""}${hasFreeShip ? `<div class="ic-sr"><span>Shipping</span><span class="ic-free">Free</span></div>` : ""}${dsn.enableSubtotalLine !== false ? `<div class="ic-st"><span>Estimated total</span><span>${preTotal > subTotal ? `<span class="ic-cmp" style="margin-right:6px">${money(preTotal)}</span>` : ""}${money(subTotal)}</span></div>` : ""}${btn("ic-btn", `data-icart-checkout="1"${termsBlocked ? " disabled" : ""}`, `${ICO.lk}<span>${esc(c.checkoutText || "Proceed to Checkout")}</span><span>&rarr;</span>`)}${!isFull ? btn("ic-cbtn", 'data-icart-close="1"', esc(contTxt)) : ""}</div>`;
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
