(() => {
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const gid = (v) => { const s = String(v ?? ""), i = s.lastIndexOf("/"); return i >= 0 ? s.slice(i + 1) : s; };
  const activeCurr = (b, c) => c?.currency || window.Shopify?.currency?.active || b?.cartCurrency || b?.shopCurrency || "";
  const activeLocale = (b) => b?.locale || (typeof document !== "undefined" && document.documentElement?.lang) || (typeof navigator !== "undefined" && navigator.language) || undefined;

  const parseMoneyNum = (raw) => {
    const s = String(raw ?? "").replace(/[^0-9.,]/g, "");
    if (!s) return NaN;
    const ld = s.lastIndexOf("."), lc = s.lastIndexOf(",");
    if (ld >= 0 && lc >= 0) {
      return ld > lc ? Number.parseFloat(s.replace(/,/g, "")) : Number.parseFloat(s.replace(/\./g, "").replace(",", "."));
    }
    if (lc >= 0) {
      const after = s.length - lc - 1;
      return s.indexOf(",") === lc && after > 0 && after <= 2
        ? Number.parseFloat(s.replace(",", "."))
        : Number.parseFloat(s.replace(/,/g, ""));
    }
    if (ld >= 0) {
      return s.indexOf(".") !== ld ? Number.parseFloat(s.replace(/\./g, "")) : Number.parseFloat(s);
    }
    return Number.parseFloat(s);
  };

  const fxRate = (b, c) => {
    const act = activeCurr(b, c), base = b?.shopCurrency || act;
    if (!act || !base || act === base) return 1;
    const sr = Number(window.Shopify?.currency?.rate);
    if (window.Shopify?.currency?.active === act && Number.isFinite(sr) && sr > 0) return sr;
    if (b?.cartCurrency === act && b?.probeConverted) {
      const num = parseMoneyNum(b.probeConverted);
      if (Number.isFinite(num) && num > 0) return num / 1000;
    }
    return 1;
  };

  const decFor = (curr, loc) => {
    if (!curr) return 2;
    try {
      return new Intl.NumberFormat(loc, { style: "currency", currency: curr }).resolvedOptions().maximumFractionDigits ?? 2;
    } catch {
      return 2;
    }
  };

  const moneyFmt = (b, cents, cObj) => {
    const n = Number(cents || 0), act = activeCurr(b, cObj), base = b?.shopCurrency || act, loc = activeLocale(b);
    const fmt = b?.moneyFormat || "";
    const canUseShopFmt = act && act === base && fmt && !fmt.includes("<") && (!b?.cartCurrency || b.cartCurrency === act);
    if (canUseShopFmt) {
      const dec = decFor(act, loc), major = n / 100, fixed = major.toFixed(dec);
      const [intPart, fracPart] = fixed.split(".");
      const addSep = (sep) => intPart.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
      const noDec = String(Math.round(major));
      return fmt
        .replace(/\{\{\s*amount_no_decimals_with_comma_separator\s*\}\}/g, noDec.replace(/\B(?=(\d{3})+(?!\d))/g, "."))
        .replace(/\{\{\s*amount_no_decimals_with_space_separator\s*\}\}/g, noDec.replace(/\B(?=(\d{3})+(?!\d))/g, " "))
        .replace(/\{\{\s*amount_no_decimals\s*\}\}/g, noDec.replace(/\B(?=(\d{3})+(?!\d))/g, ","))
        .replace(/\{\{\s*amount_with_comma_separator\s*\}\}/g, `${addSep(".")}${fracPart ? `,${fracPart}` : ""}`)
        .replace(/\{\{\s*amount_with_space_separator\s*\}\}/g, `${addSep(" ")}${fracPart ? `,${fracPart}` : ""}`)
        .replace(/\{\{\s*amount_with_apostrophe_separator\s*\}\}/g, `${addSep("'")}${fracPart ? `.${fracPart}` : ""}`)
        .replace(/\{\{\s*amount\s*\}\}/g, `${addSep(",")}${fracPart ? `.${fracPart}` : ""}`);
    }
    if (act) {
      try {
        return new Intl.NumberFormat(loc, { style: "currency", currency: act }).format(n / 100);
      } catch (e) { window.__icartErr = e; }
    }
    try {
      return new Intl.NumberFormat(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n / 100);
    } catch {
      return (n / 100).toFixed(2);
    }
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
    if (!tiers.length) return { tiers: [], unlocked: [], pct: 100, msg: "", disc: 0, discItems: [], addG: [], remG: [], fx };
    let paidSub = 0, origPaidSub = 0, qty = 0;
    for (const it of cart.items || []) {
      const q = Number(it.quantity || 0);
      const lineFin = Number(it.final_line_price ?? (Number(it.price || 0) * q));
      const lineOrig = Number(it.original_line_price ?? (Number(it.price || 0) * q));
      if (!(it.properties?._icart_gift === "true" || it.properties?._icart_gift === true)) {
        paidSub += lineFin;
        origPaidSub += lineOrig;
        qty += q;
      }
    }
    const sub =
      pb.calculationMode === "SUBTOTAL_BEFORE_DISCOUNT"
        ? origPaidSub
        : paidSub;
    const threshOf = (t) => (t.thresholdType === "QUANTITY" ? Number(t.thresholdValue || 0) : Math.round(Number(t.thresholdValue || 0) * fx));
    const unlocked = [], addG = [], remG = [];
    let next = null, firstLockedIdx = -1;
    for (let i = 0; i < tiers.length; i++) {
      const t = tiers[i];
      const val = t.thresholdType === "QUANTITY" ? qty : sub, target = threshOf(t);
      const gId = t.rewardType === "FREE_GIFT" && pb.autoAddFreeGift !== false && t.giftVariantId ? gid(t.giftVariantId) : "";
      if (val >= target) { unlocked.push(t); if (gId && !addG.includes(gId)) addG.push(gId); }
      else { if (!next) { next = t; firstLockedIdx = i; } if (gId && !remG.includes(gId)) remG.push(gId); }
    }
    const nCnt = tiers.length;
    let pct = 100;
    if (firstLockedIdx !== -1) {
      const ct = tiers[firstLockedIdx];
      const cMet = ct.thresholdType === "QUANTITY" ? qty : sub;
      const cTgt = threshOf(ct);
      const pPos = firstLockedIdx === 0 ? 0 : ((firstLockedIdx - 1 + 0.5) / nCnt) * 100;
      const cPos = ((firstLockedIdx + 0.5) / nCnt) * 100;
      let ratio = 0;
      if (firstLockedIdx === 0) {
        ratio = cTgt > 0 ? Math.max(0, Math.min(1, cMet / cTgt)) : 0;
      } else {
        const pt = tiers[firstLockedIdx - 1];
        if (pt.thresholdType === ct.thresholdType) {
          const pTgt = threshOf(pt), span = cTgt - pTgt;
          ratio = span > 0 ? Math.max(0, Math.min(1, (cMet - pTgt) / span)) : 0;
        } else {
          ratio = cTgt > 0 ? Math.max(0, Math.min(1, cMet / cTgt)) : 0;
        }
      }
      pct = Math.round((pPos + ratio * (cPos - pPos)) * 100) / 100;
    }
    let disc = 0;
    const discItems = [];
    for (const t of unlocked) {
      let raw = 0;
      if (t.rewardType === "PERCENTAGE" && t.discountValue > 0) raw = Math.round((sub * Math.min(95, t.discountValue)) / 100);
      else if (t.rewardType === "FIXED_AMOUNT" && t.discountValue > 0) raw = Math.round(t.discountValue * fx);
      const amt = Math.max(0, Math.min(sub - disc, raw));
      if (amt > 0) {
        disc += amt;
        discItems.push({ id: t.id, title: t.title || (t.rewardType === "PERCENTAGE" ? `${t.discountValue}% Off` : "Discount"), amount: amt });
      }
    }
    let msg = "";
    if (next) {
      const rem = Math.max(1, threshOf(next) - (next.thresholdType === "QUANTITY" ? qty : sub));
      const amtOnly = next.thresholdType === "QUANTITY" ? `${rem} item${rem === 1 ? "" : "s"}` : moneyFmt(b, rem, cart);
      const remStr = next.thresholdType === "QUANTITY" ? `${rem} more item${rem === 1 ? "" : "s"}` : `${amtOnly} more`;
      const tmplMsg = next.titleBeforeAchieving ? next.titleBeforeAchieving.replace(/\{AMOUNT\}/gi, amtOnly) : "";
      msg = tmplMsg || (unlocked.length ? `🎉 Unlocked ${unlocked[unlocked.length - 1].title}. Add ${remStr} for ${next.title}.` : `Add ${remStr} to unlock ${next.title}`);
    } else msg = pb.completionText || `🎉 Unlocked: ${unlocked.map((t) => t.title).join(" + ")}`;
    return { tiers, unlocked, pct, msg, disc, discItems, addG, remG, fx };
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
    lk: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    sp: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4M22 5h-4"/></svg>',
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
    const tEl = c.titleMode === "logo" && c.brandLogoUrl ? `<img src="${esc(c.brandLogoUrl)}" alt="${esc(baseTxt)}" style="max-height:28px;object-fit:contain"/>` : `<${tag} class="ic-hd" style="${ctr ? "flex:1;justify-content:center" : ""}"><span class="ic-hd-ic">${ICO.bg}</span><span>${esc(baseTxt)}</span>${showCnt ? `<span class="ic-hd-cnt is-pill">${esc(qStr)}</span>` : ""}<span class="ic-spin" aria-hidden="true"></span></${tag}>`;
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

  const payIco3 = (k) => {
    const S = (w, b) => `<svg width="${w}" viewBox="0 0 ${w} 18">${b}</svg>`, P = (c, d) => `<path fill="${c}" d="${d}"/>`;
    if (k.includes("apple")) return S(40, P("#111", "M8.8 4.4c.5-.6.9-1.5.8-2.4-.8 0-1.7.5-2.3 1.2-.5.6-.9 1.5-.8 2.4.9.1 1.8-.5 2.3-1.2Zm1.9 5.9c0-1.6 1.3-2.3 1.3-2.4-.7-1-1.9-1.2-2.3-1.2-.9-.1-1.9.6-2.4.6-.5 0-1.3-.6-2.1-.6-1.1 0-2 .6-2.6 1.6-1.1 1.9-.3 4.8.8 6.4.5.8 1.2 1.6 2 1.6.8 0 1.1-.5 2.1-.5 1 0 1.3.5 2.1.5.9 0 1.4-.8 2-1.6.6-.9.9-1.8.9-1.8 0 0-1.8-.7-1.8-2.6Z") + '<text x="15" y="13" fill="#111" font-size="9.5">Pay</text>');
    if (k.includes("google") || k.includes("g pay")) return S(40, P("#4285F4", "M13.6 9.2v-1H9.1v2h2.5c-.2.6-.5 1.1-1 1.4v1.2h1.6c1-.9 1.4-2.2 1.4-3.6Z") + P("#34A853", "M9.1 13.7c1.3 0 2.3-.4 3.1-1.1l-1.5-1.2c-.4.3-1 .5-1.6.5-1.2 0-2.3-.8-2.7-2H4.8v1.2c.8 1.5 2.4 2.6 4.3 2.6Z") + P("#FBBC05", "M6.4 9.9a2.7 2.7 0 0 1 0-1.8V6.9H4.8a4.5 4.5 0 0 0 0 4.2z") + P("#EA4335", "M9.1 6.1c.7 0 1.3.2 1.8.7l1.4-1.4A4.5 4.5 0 0 0 4.8 6.9l1.6 1.2c.4-1.2 1.5-2 2.7-2Z") + '<text x="16" y="12.6" fill="#5F6368" font-size="9.2">Pay</text>');
    if (k.includes("meta")) return S(44, '<path fill="none" stroke="#0064E0" stroke-width="1.8" d="M4 11.8c0-2.7 1.6-5.3 3.4-5.3 1.4 0 2.3 1.3 3.3 3.2 1-1.9 1.9-3.2 3.3-3.2 1.8 0 3.4 2.6 3.4 5.3 0 1.4-.7 2.2-1.7 2.2-1.1 0-2-1-3-2.9l-.6-1-.6 1c-1 1.9-1.9 2.9-3 2.9-1 0-1.7-.8-1.7-2.2Z"/><text x="21" y="12.6" fill="#1C2B33" font-size="9">Pay</text>');
    return "";
  };

  const party = (ev, host) => {
    if (!ev || !host?.animate) return;
    const ids = (ev.unlocked || []).map((u) => String(u.id));
    let seen = [];
    try { seen = JSON.parse(window.sessionStorage.getItem("icart_party") || "[]"); } catch { seen = []; }
    const fresh = ids.some((id) => !seen.includes(id));
    try { window.sessionStorage.setItem("icart_party", JSON.stringify(ids)); } catch (e) { window.__icartErr = e; }
    if (!fresh) return;
    if (window.getComputedStyle(host).position === "static") host.style.position = "relative";
    const box = document.createElement("div");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:30";
    const cols = ["#008060", "#10b981", "#f59e0b", "#ec4899", "#3b82f6", "#8b5cf6", "#ef4444"];
    for (let i = 0; i < 42; i++) {
      const p = document.createElement("span"), L = i % 2 === 0;
      const w = 6 + (i % 4) * 2, h = i % 3 === 0 ? w : 10 + (i % 5) * 2;
      const dx1 = (L ? 1 : -1) * (35 + Math.random() * 190), dy1 = -(65 + Math.random() * 115);
      const dx2 = dx1 + (Math.random() - 0.5) * 110, dy2 = 170 + Math.random() * 220;
      const r1 = (Math.random() - 0.5) * 420, r2 = r1 + (Math.random() - 0.5) * 540;
      p.style.cssText = `position:absolute;top:115px;left:${L ? "16%" : "84%"};width:${w}px;height:${h}px;background:${cols[i % cols.length]};border-radius:${i % 3 === 0 ? "999px" : "2px"};opacity:0`;
      box.appendChild(p);
      p.animate([
        { transform: "translate3d(0,0,0) rotate(0deg) scale(.5)", opacity: 1, offset: 0 },
        { transform: `translate3d(${dx1}px,${dy1}px,0) rotate(${r1}deg) scale(1.05)`, opacity: 1, offset: 0.34 },
        { transform: `translate3d(${dx2}px,${dy2}px,0) rotate(${r2}deg) scale(.85)`, opacity: 0, offset: 1 },
      ], { duration: 1550 + Math.random() * 650, delay: (i % 6) * 35, easing: "cubic-bezier(.16,.84,.44,1)", fill: "forwards" });
    }
    host.appendChild(box);
    host.querySelector(".ic-pb")?.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.03)" }, { transform: "scale(1)" }],
      { duration: 480, easing: "ease-out" },
    );
    window.setTimeout(() => box.remove(), 2400);
  };

  window.__icartH = { esc, gid, fxRate, moneyFmt, timerFmt, applyCss, designOf, vars, evalProgress, renderBubble, ICO, btn, rHeader, rTrust, rPay2 };
  window.__icartPay = payIco3;
  window.__icartParty = party;
  window.__icartOnWidgetsReady?.();
})();
