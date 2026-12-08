(() => {
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const gid = (v) => { const s = String(v ?? ""), i = s.lastIndexOf("/"); return i >= 0 ? s.slice(i + 1) : s; };
  const activeCurr = (b, c) => c?.currency || window.Shopify?.currency?.active || b?.cartCurrency || b?.shopCurrency || "USD";

  const fxRate = (b, c) => {
    const act = activeCurr(b, c), base = b?.shopCurrency || act;
    if (!act || act === base) return 1;
    const sr = Number(window.Shopify?.currency?.rate);
    if (window.Shopify?.currency?.active === act && Number.isFinite(sr) && sr > 0) return sr;
    const num = Number.parseFloat(String(b?.probeConverted || "").replace(/[^0-9.]/g, ""));
    return Number.isFinite(num) && num > 0 ? num / 1000 : 1;
  };

  const moneyFmt = (b, cents, cObj) => {
    const n = Number(cents || 0), act = activeCurr(b, cObj), base = b?.shopCurrency || act;
    if (act && act !== base) {
      try {
        return new Intl.NumberFormat(undefined, { style: "currency", currency: act, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n / 100);
      } catch (e) { window.__icartErr = e; }
    }
    const val = (n / 100).toFixed(2), fmt = b?.moneyFormat || "${{amount}}";
    return fmt
      .replace(/\{\{\s*amount_no_decimals\s*\}\}/g, String(Math.round(n / 100)))
      .replace(/\{\{\s*amount_with_comma_separator\s*\}\}/g, val.replace(".", ","))
      .replace(/\{\{\s*amount\s*\}\}/g, val);
  };

  const timerFmt = (mins) => {
    const key = "icart_timer_end", now = Date.now(), m = Math.max(0, Number(mins ?? 10));
    if (!m) return "00:00";
    let end = Number(window.sessionStorage.getItem(key) || "0");
    if (!end || end < now) {
      end = now + m * 60000;
      try { window.sessionStorage.setItem(key, String(end)); } catch (e) { window.__icartErr = e; }
    }
    const diff = Math.max(0, Math.floor((end - now) / 1000));
    return `${String(Math.floor(diff / 60)).padStart(2, "0")}:${String(diff % 60).padStart(2, "0")}`;
  };

  const applyCss = (cfg, t) => {
    const css = [cfg?.customCss, t?.customCss].filter(Boolean).join("\n");
    let el = document.getElementById("icart-custom-css");
    if (!css) return el?.remove();
    if (!el) { el = document.createElement("style"); el.id = "icart-custom-css"; document.head.appendChild(el); }
    el.textContent = css;
  };

  const designOf = (t) => {
    const d = (t && t.design) || {};
    return {
      w: d.desktopWidthMode === "default" && d.drawerWidthPx === 420 ? 460 : d.drawerWidthPx || 460, bg: d.backgroundColor || "#f4f6f9", card: d.cardColor || "#ffffff",
      txt: d.textColor || "#1f2937", hd: d.headingColor || "#111827", acc: d.accentColor || "#0052cc",
      sav: d.savingsTextColor || "#059669", font: d.inheritThemeFonts ? "inherit" : "",
      mMode: d.mobileWidthMode || "full", showCmp: d.showStrikethroughPrices !== false,
      subLine: d.enableSubtotalLine !== false,
      btnBg: d.buttonBgColor || "#0047b3", btnTxt: d.buttonTextColor || "#ffffff", bdr: d.borderColor || "#eaecef",
      autoOpen: d.autoOpenOnAdd !== false, sticky: d.stickyCartEnabled !== false,
      pos: d.stickyCartPosition || "bottom-right", sBg: d.stickyCartBgColor || "#0052cc",
      sIc: d.stickyCartIconStyle || "bag", sIcClr: d.stickyCartIconColor || "#ffffff",
      sBdgBg: d.stickyCartBadgeBgColor || "#111827", sBdgTxt: d.stickyCartBadgeTextColor || "#ffffff",
      sDev: d.stickyCartDevice || "all",
    };
  };

  const vars = (d) =>
    `--icart-width:${d.w}px;--icart-bg:${d.bg};--icart-card:${d.card};--icart-text:${d.txt};--icart-heading:${d.hd};--icart-accent:${d.acc};--icart-sav:${d.sav};--icart-btn-bg:${d.btnBg};--icart-btn-text:${d.btnTxt};--icart-border:${d.bdr}${d.font ? `;--icart-font:${d.font}` : ""}`;

  const evalProgress = (b, cart, pb) => {
    const tiers = (pb.tiers || []).slice().sort((a, b2) => (a.thresholdValue || 0) - (b2.thresholdValue || 0));
    const fx = fxRate(b, cart);
    if (!tiers.length) return { tiers: [], unlocked: [], pct: 100, msg: "", disc: 0, addG: [], remG: [], fx };
    const gifts = new Set(tiers.filter((t) => t.rewardType === "FREE_GIFT" && t.giftVariantId).map((t) => gid(t.giftVariantId)));
    let sub = 0, qty = 0;
    for (const it of cart.items || []) {
      if (!gifts.has(String(it.variant_id))) {
        sub += pb.calculationMode === "SUBTOTAL_BEFORE_DISCOUNT" ? Number(it.original_line_price || it.price * it.quantity || 0) : Number(it.final_line_price || it.price * it.quantity || 0);
        qty += Number(it.quantity || 0);
      }
    }
    const threshOf = (t) => (t.thresholdType === "QUANTITY" ? Number(t.thresholdValue || 0) : Math.round(Number(t.thresholdValue || 0) * fx));
    const unlocked = [], addG = [], remG = [];
    let next = null;
    for (const t of tiers) {
      const val = t.thresholdType === "QUANTITY" ? qty : sub, target = threshOf(t);
      const gId = t.rewardType === "FREE_GIFT" && pb.autoAddFreeGift !== false && t.giftVariantId ? gid(t.giftVariantId) : "";
      if (val >= target) { unlocked.push(t); if (gId) addG.push(gId); }
      else { if (!next) next = t; if (gId) remG.push(gId); }
    }
    const last = tiers[tiers.length - 1], metric = last.thresholdType === "QUANTITY" ? qty : sub;
    const pct = Math.min(100, Math.round((metric / Math.max(1, threshOf(last))) * 100));
    let disc = 0;
    for (const t of unlocked) {
      if (t.rewardType === "PERCENTAGE" && t.discountValue > 0) disc = Math.max(disc, Math.round((sub * Math.min(95, t.discountValue)) / 100));
      else if (t.rewardType === "FIXED_AMOUNT" && t.discountValue > 0) disc = Math.max(disc, Math.min(sub, Math.round(t.discountValue * fx)));
    }
    let msg = "";
    if (next) {
      const rem = Math.max(1, threshOf(next) - (next.thresholdType === "QUANTITY" ? qty : sub));
      const remStr = next.thresholdType === "QUANTITY" ? `${rem} more item${rem === 1 ? "" : "s"}` : `${moneyFmt(b, rem, cart)} more`;
      const tmplMsg = next.titleBeforeAchieving ? next.titleBeforeAchieving.replace(/\{AMOUNT\}/gi, remStr) : "";
      msg = tmplMsg || (unlocked.length ? `🎉 Unlocked ${unlocked[unlocked.length - 1].title}. Add ${remStr} for ${next.title}.` : `Add ${remStr} to unlock ${next.title}`);
    } else msg = pb.completionText || `🎉 Unlocked: ${unlocked.map((t) => t.title).join(" + ")}`;
    return { tiers, unlocked, pct, msg, disc, addG, remG, fx };
  };

  const renderBubble = (ov, cart, isOpen) => {
    const bubble = document.getElementById("icart-sticky-bubble");
    if (!bubble || !ov) return;
    const d = designOf(ov), hide = !d.sticky || isOpen;
    bubble.hidden = hide;
    bubble.style.display = hide ? "none" : "";
    bubble.style.background = d.sBg;
    bubble.style.color = d.sIcClr;
    const pCls = d.pos === "bottom-left" ? " is-bottom-left" : d.pos === "top-right" ? " is-top-right" : d.pos === "top-left" ? " is-top-left" : d.pos === "middle-right" ? " is-middle-right" : "";
    const dCls = d.sDev === "desktop" ? " is-d-desktop" : d.sDev === "mobile" ? " is-d-mobile" : "";
    bubble.className = `icart-sticky-bubble${pCls}${dCls}`;
    const bIcon = bubble.querySelector("svg");
    if (bIcon) bIcon.innerHTML = d.sIc === "cart" ? '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>' : d.sIc === "tote" ? '<path d="M5 7h14l-1 14H6L5 7Z"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/>' : '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>';
    const cnt = document.getElementById("icart-sticky-count");
    if (cnt) { cnt.textContent = String(cart?.item_count || 0); cnt.style.background = d.sBdgBg; cnt.style.color = d.sBdgTxt; }
  };

  const svg = (d, sz = 14) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${d}</svg>`;
  const ICO = {
    x: svg('<path d="M18 6 6 18M6 6l12 12"/>', 16),
    ch: svg('<path d="m6 9 6 6 6-6"/>', 15),
    tr: svg('<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M10 11v6M14 11v6"/>', 18),
    gf: svg('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>', 14),
    ok: svg('<path d="M20 6 9 17l-5-5"/>', 12),
    tag: svg('<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/>', 12),
    sh: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
    lk: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M7 11V7a5 5 0 0 1 10 0v4"/><rect x="4" y="11" width="16" height="10" rx="2.5" fill="currentColor"/><circle cx="12" cy="15.3" r="1.4" fill="var(--icart-btn-bg,#111827)"/><rect x="11.3" y="15.3" width="1.4" height="2.7" rx="0.6" fill="var(--icart-btn-bg,#111827)"/></svg>',
    bg: svg('<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>', 15),
    cart: svg('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>', 22),
    truck: svg('<rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/>', 14),
    ret: svg('<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>', 14),
    sv: svg('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
  };

  const btn = (cls, attrs, txt) => `<button type="button" class="${cls}" ${attrs}>${txt}</button>`;
  const rHeader = (c, isFull, itemCount) => {
    const rawH = c.heading || "Your Cart", qStr = String(itemCount || 0);
    const hasCount = rawH.includes("{{cart_quantity}}");
    const baseTxt = hasCount ? rawH.replace(/\s*\(?\{\{cart_quantity\}\}\)?/g, "").trim() || "Your Cart" : rawH;
    const showCnt = hasCount || c.showItemCount !== false;
    const xBtn = !isFull ? btn("ic-x", `data-icart-close="1" aria-label="Close" style="background:${esc(c.closeBgColor || "#ffffff")};color:${esc(c.closeIconColor || "#4b5563")}"`, ICO.x) : "";
    const ctr = c.alignment === "center", tag = c.headingElement === "h2" || c.headingElement === "h4" ? c.headingElement : "h3";
    const tEl = c.titleMode === "logo" && c.brandLogoUrl ? `<img src="${esc(c.brandLogoUrl)}" alt="${esc(baseTxt)}" style="max-height:28px;object-fit:contain"/>` : `<${tag} class="ic-hd" style="${ctr ? "flex:1;justify-content:center" : ""}"><span class="ic-hd-ic">${ICO.bg}</span><span>${esc(baseTxt)}</span>${showCnt ? `<span class="ic-hd-cnt">(${esc(qStr)})</span>` : ""}</${tag}>`;
    const hPad = c.height === "slim" ? "10px 16px" : "13px 16px", hBdr = c.bottomBorder === "none" ? "border-bottom:0;" : "";
    const hBg = c.headerBgColor ? `background:${esc(c.headerBgColor)};` : "";
    return `<div class="icart-w-header" style="${hBdr}${hBg}"><div class="icart-w-header-top" style="padding:${hPad}">${c.closeButtonLocation === "left" ? xBtn : ""}${tEl}${c.closeButtonLocation !== "left" ? xBtn : ""}</div>${c.announcementText ? `<div class="ic-ann">${esc(c.announcementText)}</div>` : ""}</div>`;
  };
  const rTrust = (c) => {
    if (c.showTrustBar === false) return "";
    if (c.badgeImageUrl) return `<div class="ic-tr"><img class="ic-tb-img" src="${esc(c.badgeImageUrl)}" alt="Trust badges" /></div>`;
    if (c.presetStyle === "payment_pills") return `<div class="ic-tr"><div class="ic-trl">${ICO.sh}<span>${esc(c.badgesText || "30-Day Returns Guarantee")}</span></div></div>`;
    return `<div class="ic-tb-grid"><div class="ic-tb-cell">${ICO.truck}<span>Free Shipping</span></div><div class="ic-tb-cell">${ICO.ret}<span>Easy Returns</span></div><div class="ic-tb-cell">${ICO.sh}<span>Best Price</span></div></div>`;
  };

  const rPay2 = (k) => {
    const S = (w, b) => `<svg width="${w}" viewBox="0 0 ${w} 18">${b}</svg>`;
    if (k.includes("shop")) return S(44, '<text x="2" y="12.5" fill="#fff" font-size="9">shop</text><rect x="25.5" y="3.5" width="17" height="11" rx="2.5" fill="#fff"/><text x="27.5" y="11.5" fill="#5A31F4" font-size="7.2">Pay</text>');
    if (k.includes("amazon")) return S(46, '<text x="2" y="10.5" fill="#232F3E" font-size="8.2">amazon</text><path fill="none" stroke="#F90" stroke-width="1.6" stroke-linecap="round" d="M4 13.5q9 3.5 18 0m-2-1 2.2.8-.9 2"/><text x="32" y="11" fill="#F90" font-size="7.5">pay</text>');
    return "";
  };

  window.__icartH = { esc, gid, fxRate, moneyFmt, timerFmt, applyCss, designOf, vars, evalProgress, renderBubble, ICO, btn, rHeader, rTrust, rPay2 };
  window.__icartOnWidgetsReady?.();
})();
