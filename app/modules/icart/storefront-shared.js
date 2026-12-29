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

  const timerRem = (mins) => {
    const key = "icart_timer_end", now = Date.now(), m = Math.max(0, Number(mins ?? 10));
    if (!m) return { diff: 0, total: 1 };
    let end = Number(window.sessionStorage.getItem(key) || "0");
    if (!end || end < now) {
      end = now + m * 60000;
      try { window.sessionStorage.setItem(key, String(end)); } catch (e) { window.__icartErr = e; }
    }
    return { diff: Math.max(0, Math.floor((end - now) / 1000)), total: Math.max(1, Math.round(m * 60)) };
  };
  const timerFmt = (mins) => {
    const { diff } = timerRem(mins);
    return `${String(Math.floor(diff / 60)).padStart(2, "0")}:${String(diff % 60).padStart(2, "0")}`;
  };
  const timerPct = (mins) => {
    const { diff, total } = timerRem(mins);
    return Math.max(0, Math.min(100, Math.round((diff / total) * 100)));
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
      w: d.desktopWidthMode === "default" && d.drawerWidthPx === 420 ? 460 : d.drawerWidthPx || 460, bg: d.backgroundColor || "#f8faf8", card: d.cardColor || "#ffffff",
      txt: d.textColor || "#414942", hd: d.headingColor || "#191c1b", acc: d.accentColor || "#144227",
      sav: d.savingsTextColor || "#144227", font: d.inheritThemeFonts ? "inherit" : "",
      fontFam: String(d.fontFamily || "Poppins").replace(/[^a-zA-Z0-9\s-]/g, "").trim() || "Poppins",
      mMode: d.mobileWidthMode || "full", mPos: d.mobileDrawerPosition === "bottom" ? "bottom" : "drawer", showCmp: d.showStrikethroughPrices !== false,
      subLine: d.enableSubtotalLine !== false,
      btnBg: d.buttonBgColor || "#144227", btnTxt: d.buttonTextColor || "#ffffff", bdr: d.borderColor || "#e2e7e1",
      autoOpen: d.autoOpenOnAdd !== false, sticky: d.stickyCartEnabled !== false,
      pos: d.stickyCartPosition || "bottom-right", sBg: d.stickyCartBgColor || "#144227",
      sIc: d.stickyCartIconStyle || "bag", sIcUrl: d.stickyCartCustomIconUrl || "",
      sIcClr: d.stickyCartIconColor || "#ffffff",
      sBdgBg: d.stickyCartBadgeBgColor || "#191c1b", sBdgTxt: d.stickyCartBadgeTextColor || "#ffffff",
      sDev: d.stickyCartDevice || "all",
    };
  };

  const vars = (d) => {
    const f = d.font || `'${d.fontFam || "Poppins"}',-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif`;
    return `--icart-width:${d.w}px;--icart-bg:${d.bg};--icart-card:${d.card};--icart-text:${d.txt};--icart-heading:${d.hd};--icart-accent:${d.acc};--icart-sav:${d.sav};--icart-btn-bg:${d.btnBg};--icart-btn-text:${d.btnTxt};--icart-border:${d.bdr};--icart-font:${f};--icart-heading-font:${f}`;
  };

  const unlockedText = (pb, unlocked) => {
    const title = unlocked[unlocked.length - 1]?.title;
    return title && pb.unlockedMessage?.trim() ? pb.unlockedMessage.replace(/\{\{unlocked_promo_title\}\}/g, () => title) : "";
  };

  const evalProgress = (b, cart, pb) => {
    const tiers = (pb.tiers || []).slice().sort((a, b2) => (a.thresholdValue || 0) - (b2.thresholdValue || 0));
    const fx = fxRate(b, cart);
    if (!tiers.length) return { tiers: [], unlocked: [], pct: 100, msg: "", disc: 0, discItems: [], addG: [], remG: [], fx };
    let paidSub = 0, origPaidSub = 0, qty = 0;
    for (const it of cart.items || []) {
      const q = Number(it.quantity || 0);
      const lineFin = Number(it.final_line_price ?? (Number(it.price || 0) * q));
      const lineOrig = Number(it.original_line_price ?? (Number(it.price || 0) * q));
      if (!(it.properties?._icart_gift === "true" || it.properties?._icart_gift === true || it.properties?._icart_addon === "true" || it.properties?._icart_addon === true)) {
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
      const custom = next.titleBeforeAchieving?.trim() || pb.defaultMessage?.trim();
      const got = unlockedText(pb, unlocked);
      if (custom || got) {
        const nextMsg = custom
          ? custom.replace(/\{AMOUNT\}|\{\{progress_needed\}\}/gi, () => amtOnly).replace(/\{\{next_promo_title\}\}/g, () => next.title)
          : `Add ${remStr} to unlock ${next.title}`;
        msg = [got, nextMsg].filter(Boolean).join(" ");
      } else msg = unlocked.length ? `Unlocked ${unlocked[unlocked.length - 1].title}. Add ${remStr} for ${next.title}.` : `Add ${remStr} to unlock ${next.title}`;
    } else msg = pb.completionText?.trim() || unlockedText(pb, unlocked) || `${unlocked.map((t) => t.title).join(" & ")} Unlocked`;
    return { tiers, unlocked, pct, msg, disc, discItems, addG, remG, fx, paidSub };
  };

  const evalTriggered = (trigList, paidSub, enteredCode, fx, existingDisc) => {
    const active = (Array.isArray(trigList) ? trigList : []).filter((d) => d && d.status === "ACTIVE");
    const normCode = String(enteredCode || "").trim().toUpperCase();
    const rate = Number(fx || 1) || 1;
    let runningDisc = Math.max(0, Math.round(Number(existingDisc || 0)));
    let autoDisc = 0, codeDisc = 0, freeShip = false;
    const autoItems = [], codeItems = [];
    const methodOf = (d) => (d.applicationMethod === "AUTOMATIC" || d.applicationMethod === "CODE" ? d.applicationMethod : (d.rewardType === "FREE_GIFT" ? "AUTOMATIC" : "CODE"));
    const calcAmt = (rule) => {
      const rem = Math.max(0, paidSub - runningDisc);
      if (rem <= 0) return 0;
      let raw = 0;
      if (rule.rewardType === "PERCENTAGE" && Number(rule.rewardValue) > 0) raw = Math.round((rem * Math.min(95, Number(rule.rewardValue))) / 100);
      else if (rule.rewardType === "FIXED_AMOUNT" && Number(rule.rewardValue) > 0) raw = Math.round(Number(rule.rewardValue) * rate);
      return Math.max(0, Math.min(rem, raw));
    };
    for (const rule of active) {
      if (methodOf(rule) !== "AUTOMATIC") continue;
      const minC = Math.round(Math.max(0, Number(rule.triggerMinCents || 0)) * rate);
      if (paidSub <= 0 || paidSub < minC) continue;
      if (rule.rewardType === "FREE_SHIPPING") { freeShip = true; continue; }
      const amt = calcAmt(rule);
      if (amt > 0) {
        runningDisc += amt;
        autoDisc += amt;
        autoItems.push({ id: `trig-${rule.id}`, title: rule.title || rule.code || "Cart Discount", amount: amt, code: rule.code || "" });
      }
    }
    let matchedCodeRule = null, matchedCodeUnlocked = false, shortfallCents = 0, matchedCodeAmountCents = 0;
    if (normCode) {
      matchedCodeRule = active.find((d) => methodOf(d) === "CODE" && String(d.code || "").trim().toUpperCase() === normCode) || null;
      if (matchedCodeRule) {
        const minC = Math.round(Math.max(0, Number(matchedCodeRule.triggerMinCents || 0)) * rate);
        if (paidSub > 0 && paidSub >= minC) {
          matchedCodeUnlocked = true;
          if (matchedCodeRule.rewardType === "FREE_SHIPPING") freeShip = true;
          else {
            matchedCodeAmountCents = calcAmt(matchedCodeRule);
            if (matchedCodeAmountCents > 0) {
              runningDisc += matchedCodeAmountCents;
              codeDisc += matchedCodeAmountCents;
              codeItems.push({ id: `code-${matchedCodeRule.id}`, title: matchedCodeRule.code || matchedCodeRule.title || normCode, amount: matchedCodeAmountCents, code: matchedCodeRule.code || normCode });
            }
          }
        } else {
          shortfallCents = Math.max(0, minC - paidSub);
        }
      }
    }
    return { autoDisc, codeDisc, disc: autoDisc + codeDisc, autoItems, codeItems, freeShip, matchedCodeRule, matchedCodeUnlocked, shortfallCents, matchedCodeAmountCents };
  };

  const renderBubble = (ov, cart, isOpen) => {
    const bubble = document.getElementById("icart-sticky-bubble");
    if (!bubble || !ov) return;
    // On a page that already shows the full cart, the floating button only covers it.
    const d = designOf(ov), hide = !d.sticky || isOpen || Boolean(document.querySelector?.('[data-icart-full-cart="true"]'));
    bubble.hidden = hide;
    bubble.style.display = hide ? "none" : "";
    bubble.style.background = d.sBg;
    bubble.style.color = d.sIcClr;
    const pCls = d.pos === "bottom-left" ? " is-bottom-left" : d.pos === "top-right" ? " is-top-right" : d.pos === "top-left" ? " is-top-left" : d.pos === "middle-right" ? " is-middle-right" : "";
    const dCls = d.sDev === "desktop" ? " is-d-desktop" : d.sDev === "mobile" ? " is-d-mobile" : "";
    bubble.className = `icart-sticky-bubble${pCls}${dCls}`;
    const customUrl = String(d.sIcUrl || "").trim();
    const customOk = d.sIc === "custom" && customUrl && /^(https?:\/\/|\/)/i.test(customUrl);
    const svgInner = d.sIc === "cart" ? '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>' : d.sIc === "tote" ? '<path d="M5 7h14l-1 14H6L5 7Z"/><path d="M9 10V6a3 3 0 0 1 6 0v4"/>' : '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>';
    const bSvg = bubble.querySelector("svg"), bImg = bubble.querySelector("img");
    if (customOk) {
      const imgMarkup = `<img src="${esc(customUrl)}" alt="" style="width:24px;height:24px;object-fit:contain;display:block;pointer-events:none" />`;
      if (bImg) bImg.src = customUrl;
      else if (typeof bubble.insertAdjacentHTML === "function") { bSvg?.remove?.(); bubble.insertAdjacentHTML("afterbegin", imgMarkup); }
      else bubble.innerHTML = `${imgMarkup}<span id="icart-sticky-count" class="icart-sticky-count">${String(cart?.item_count || 0)}</span>`;
    } else if (bSvg) {
      bSvg.innerHTML = svgInner;
    } else if (bImg && typeof bubble.insertAdjacentHTML === "function") {
      bImg.remove?.();
      bubble.insertAdjacentHTML("afterbegin", `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svgInner}</svg>`);
    }
    const cnt = document.getElementById("icart-sticky-count");
    if (cnt) { cnt.textContent = String(cart?.item_count || 0); cnt.style.background = d.sBdgBg; cnt.style.color = d.sBdgTxt; }
  };

  const svg = (d, sz = 14) => `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">${d}</svg>`;
  const fsvg = (vb, sz, d) => `<svg width="${sz}" height="${sz}" viewBox="0 0 ${vb} ${vb}" fill="none" aria-hidden="true"><path d="${d}" fill="currentColor"/></svg>`;
  const ICO = {
    x: fsvg(15, 15, "M4 12.1576L2.84238 11L6.34238 7.5L2.84238 4L4 2.84238L7.5 6.34238L11 2.84238L12.1576 4L8.65762 7.5L12.1576 11L11 12.1576L7.5 8.65762L4 12.1576Z"),
    ch: fsvg(15, 15, "M4.625 9.88317L3.46738 8.72554L7.5 4.69292L11.5326 8.72554L10.375 9.88317L7.5 7.00817L4.625 9.88317Z"),
    chL: svg('<path d="m15 18-6-6 6-6"/>', 14),
    chR: svg('<path d="m9 18 6-6-6-6"/>', 14),
    tr: fsvg(24, 20, "M7 21C6.45 21 5.97917 20.8042 5.5875 20.4125C5.19583 20.0208 5 19.55 5 19V6H4V4H9V3H15V4H20V6H19V19C19 19.55 18.8042 20.0208 18.4125 20.4125C18.0208 20.8042 17.55 21 17 21H7ZM17 6H7V19H17V6ZM9 17H11V8H9V17ZM13 17H15V8H13V17Z"),
    gf: svg('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/>', 12),
    pbGift: '<svg width="18" height="18" viewBox="1.5 1.5 21 21" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5A4.8 8 0 0 1 12 8a4.8 8 0 0 1 4.5-5 2.5 2.5 0 0 1 0 5"/></svg>',
    pbTruck: '<svg width="18" height="18" viewBox="0 1.5 15 12" fill="none" aria-hidden="true"><path d="M3.82066 12.7738C3.28805 12.7738 2.82767 12.5944 2.43954 12.2357C2.0514 11.8771 1.84556 11.4314 1.82201 10.8988H0.351209V3.88248C0.351209 3.42097 0.511876 3.02955 0.833212 2.70821C1.15455 2.38688 1.54597 2.22621 2.00748 2.22621H10.7575V4.59373H12.5442L14.6488 7.40285V10.8988H13.2486C13.2251 11.4314 13.0193 11.8771 12.6311 12.2357C12.243 12.5944 11.7826 12.7738 11.25 12.7738C10.7174 12.7738 10.257 12.5944 9.86888 12.2357C9.48075 11.8771 9.2749 11.4314 9.25135 10.8988H5.81047C5.78692 11.4255 5.58255 11.8697 5.19736 12.2313C4.81217 12.593 4.35327 12.7738 3.82066 12.7738ZM3.82066 11.3825C3.99774 11.3825 4.14618 11.3226 4.26597 11.2028C4.38576 11.083 4.44566 10.9346 4.44566 10.7575C4.44566 10.5804 4.38576 10.432 4.26597 10.3122C4.14618 10.1924 3.99774 10.1325 3.82066 10.1325C3.64357 10.1325 3.49514 10.1924 3.37534 10.3122C3.25555 10.432 3.19566 10.5804 3.19566 10.7575C3.19566 10.9346 3.25555 11.083 3.37534 11.2028C3.49514 11.3226 3.64357 11.3825 3.82066 11.3825ZM2.00748 9.24252H2.55164C2.72872 9.09624 2.92302 8.97758 3.13452 8.88655C3.34602 8.79552 3.57473 8.75 3.82066 8.75C4.06658 8.75 4.29669 8.79515 4.51099 8.88544C4.72529 8.97574 4.91524 9.09476 5.08084 9.24252H9.10121V3.88248H2.00748V9.24252ZM11.25 11.3825C11.4271 11.3825 11.5755 11.3226 11.6953 11.2028C11.8151 11.083 11.875 10.9346 11.875 10.7575C11.875 10.5804 11.8151 10.432 11.6953 10.3122C11.5755 10.1924 11.4271 10.1325 11.25 10.1325C11.0729 10.1325 10.9245 10.1924 10.8047 10.3122C10.6849 10.432 10.625 10.5804 10.625 10.7575C10.625 10.9346 10.6849 11.083 10.8047 11.2028C10.9245 11.3226 11.0729 11.3825 11.25 11.3825ZM10.7575 8.125H13.1223L11.716 6.25H10.7575V8.125Z" fill="currentColor"/></svg>',
    pbTag: '<svg width="18" height="18" viewBox="0.5 0.5 14 14" fill="none" aria-hidden="true"><path d="M13.5693 9.18004L9.18004 13.5693C9.01803 13.7296 8.83577 13.8499 8.63326 13.93C8.43074 14.0102 8.22487 14.0503 8.01562 14.0503C7.80638 14.0503 7.60051 14.0102 7.39799 13.93C7.19548 13.8499 7.01322 13.7296 6.85121 13.5693L1.43274 8.15083C1.28282 8.00092 1.16484 7.82578 1.07879 7.62541C0.992739 7.42504 0.949713 7.2143 0.949713 6.99321V2.59715C0.949713 2.14411 1.11102 1.75627 1.43365 1.43365C1.75627 1.11102 2.14411 0.949713 2.59715 0.949713H6.99321C7.21107 0.949713 7.42213 0.992399 7.62638 1.07777C7.83063 1.16314 8.00771 1.28373 8.15762 1.43953L13.5693 6.84917C13.7355 7.01539 13.8576 7.20017 13.9355 7.40352C14.0134 7.60688 14.0523 7.81288 14.0523 8.02152C14.0523 8.23016 14.0134 8.43533 13.9355 8.63702C13.8576 8.83871 13.7355 9.01971 13.5693 9.18004ZM8.01562 12.394L12.3872 8.02242L6.96875 2.60598H2.60598V6.97758L8.01562 12.394ZM4.14978 5.07066C4.405 5.07066 4.62229 4.98133 4.80163 4.80267C4.98098 4.62402 5.07066 4.40708 5.07066 4.15186C5.07066 3.89664 4.98133 3.67935 4.80267 3.50001C4.62402 3.32066 4.40708 3.23098 4.15186 3.23098C3.89664 3.23098 3.67935 3.32031 3.50001 3.49897C3.32066 3.67762 3.23098 3.89456 3.23098 4.14978C3.23098 4.405 3.32031 4.62229 3.49897 4.80163C3.67762 4.98098 3.89456 5.07066 4.14978 5.07066Z" fill="currentColor"/></svg>',
    ok: svg('<path d="M20 6 9 17l-5-5"/>', 12),
    seal: fsvg(15, 15, "M5.25135 14.4423L4.00203 12.3186L1.61072 11.7921L1.84713 9.34715L0.236393 7.5L1.84713 5.65285L1.61072 3.20787L4.00203 2.68137L5.25135 0.557725L7.5 1.51697L9.74865 0.557725L10.998 2.68137L13.3893 3.20787L13.1529 5.65285L14.7636 7.5L13.1529 9.34715L13.3893 11.7921L10.998 12.3186L9.74865 14.4423L7.5 13.483L5.25135 14.4423ZM6.84375 9.8159L10.4722 6.1875L9.49117 5.19293L6.84375 7.84035L5.50883 6.51902L4.52785 7.5L6.84375 9.8159Z"),
    tag: fsvg(12, 12, "M10.7 7.125L7.125 10.7C7.025 10.8 6.9125 10.875 6.7875 10.925C6.6625 10.975 6.5375 11 6.4125 11C6.2875 11 6.1625 10.975 6.0375 10.925C5.9125 10.875 5.8 10.8 5.7 10.7L1.2875 6.2875C1.19583 6.19583 1.125 6.08958 1.075 5.96875C1.025 5.84792 1 5.72083 1 5.5875V2C1 1.725 1.09792 1.48958 1.29375 1.29375C1.48958 1.09792 1.725 1 2 1H5.5875C5.72083 1 5.85 1.02708 5.975 1.08125C6.1 1.13542 6.20833 1.20833 6.3 1.3L10.7 5.7125C10.8 5.8125 10.8729 5.925 10.9187 6.05C10.9646 6.175 10.9875 6.3 10.9875 6.425C10.9875 6.55 10.9646 6.67292 10.9187 6.79375C10.8729 6.91458 10.8 7.025 10.7 7.125ZM6.4125 10L9.9875 6.425L5.575 2H2V5.575L6.4125 10ZM3.25 4C3.45833 4 3.63542 3.92708 3.78125 3.78125C3.92708 3.63542 4 3.45833 4 3.25C4 3.04167 3.92708 2.86458 3.78125 2.71875C3.63542 2.57292 3.45833 2.5 3.25 2.5C3.04167 2.5 2.86458 2.57292 2.71875 2.71875C2.57292 2.86458 2.5 3.04167 2.5 3.25C2.5 3.45833 2.57292 3.63542 2.71875 3.78125C2.86458 3.92708 3.04167 4 3.25 4Z"),
    tag14: fsvg(14, 14, "M12.4833 8.3125L8.3125 12.4833C8.19583 12.6 8.06458 12.6875 7.91875 12.7458C7.77292 12.8042 7.62708 12.8333 7.48125 12.8333C7.33542 12.8333 7.18958 12.8042 7.04375 12.7458C6.89792 12.6875 6.76667 12.6 6.65 12.4833L1.50208 7.33542C1.39514 7.22847 1.3125 7.10451 1.25417 6.96354C1.19583 6.82257 1.16667 6.67431 1.16667 6.51875V2.33333C1.16667 2.0125 1.2809 1.73785 1.50937 1.50937C1.73785 1.2809 2.0125 1.16667 2.33333 1.16667H6.51875C6.67431 1.16667 6.825 1.19826 6.97083 1.26146C7.11667 1.32465 7.24306 1.40972 7.35 1.51667L12.4833 6.66458C12.6 6.78125 12.6851 6.9125 12.7385 7.05833C12.792 7.20417 12.8188 7.35 12.8188 7.49583C12.8188 7.64167 12.792 7.78507 12.7385 7.92604C12.6851 8.06701 12.6 8.19583 12.4833 8.3125ZM7.48125 11.6667L11.6521 7.49583L6.50417 2.33333H2.33333V6.50417L7.48125 11.6667ZM3.79167 4.66667C4.03472 4.66667 4.24132 4.5816 4.41146 4.41146C4.5816 4.24132 4.66667 4.03472 4.66667 3.79167C4.66667 3.54861 4.5816 3.34201 4.41146 3.17188C4.24132 3.00174 4.03472 2.91667 3.79167 2.91667C3.54861 2.91667 3.34201 3.00174 3.17188 3.17188C3.00174 3.34201 2.91667 3.54861 2.91667 3.79167C2.91667 4.03472 3.00174 4.24132 3.17188 4.41146C3.34201 4.5816 3.54861 4.66667 3.79167 4.66667Z"),
    sh: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
    lk: fsvg(15, 15, "M3.85598 14.0238C3.40051 14.0238 3.0106 13.8616 2.68624 13.5373C2.36189 13.2129 2.19971 12.823 2.19971 12.3675V6.32949C2.19971 5.87401 2.36189 5.4841 2.68624 5.15975C3.0106 4.83539 3.40051 4.67322 3.85598 4.67322H4.24252V3.67934C4.24252 2.76766 4.55898 1.99241 5.19191 1.35359C5.82484 0.714776 6.5942 0.395369 7.5 0.395369C8.4058 0.395369 9.17516 0.714776 9.80809 1.35359C10.441 1.99241 10.7575 2.76766 10.7575 3.67934V4.67322H11.144C11.5995 4.67322 11.9894 4.83539 12.3138 5.15975C12.6381 5.4841 12.8003 5.87401 12.8003 6.32949V12.3675C12.8003 12.823 12.6381 13.2129 12.3138 13.5373C11.9894 13.8616 11.5995 14.0238 11.144 14.0238H3.85598ZM3.85598 12.3675H11.144V6.32949H3.85598V12.3675ZM7.5 10.5985C7.84375 10.5985 8.13802 10.4761 8.38281 10.2313C8.6276 9.98652 8.75 9.69225 8.75 9.3485C8.75 9.00475 8.6276 8.71048 8.38281 8.46569C8.13802 8.2209 7.84375 8.0985 7.5 8.0985C7.15625 8.0985 6.86198 8.2209 6.61719 8.46569C6.3724 8.71048 6.25 9.00475 6.25 9.3485C6.25 9.69225 6.3724 9.98652 6.61719 10.2313C6.86198 10.4761 7.15625 10.5985 7.5 10.5985ZM5.89879 4.67322H9.10121V3.67934C9.10121 3.2272 8.94689 2.84288 8.63824 2.52639C8.32959 2.20989 7.95018 2.05164 7.5 2.05164C7.04982 2.05164 6.67041 2.20989 6.36176 2.52639C6.05311 2.84288 5.89879 3.2272 5.89879 3.67934V4.67322Z"),
    sp: fsvg(15, 15, "M11.8927 5.88113L11.0231 3.98574L9.1277 3.125L11.0231 2.26426L11.8927 0.368873L12.7534 2.26426L14.6488 3.125L12.7534 3.98574L11.8927 5.88113ZM11.8927 14.6311L11.0231 12.7357L9.1277 11.875L11.0231 11.0143L11.8927 9.11887L12.7534 11.0143L14.6488 11.875L12.7534 12.7357L11.8927 14.6311ZM5.67799 12.8268L4.00951 9.16848L0.351209 7.5L4.00951 5.83152L5.67799 2.17322L7.34648 5.83152L11.0048 7.5L7.34648 9.16848L5.67799 12.8268ZM5.67799 9.46875L6.30299 8.125L7.64674 7.5L6.30299 6.875L5.67799 5.53125L5.05299 6.875L3.70924 7.5L5.05299 8.125L5.67799 9.46875Z"),
    bg: fsvg(15, 15, "M3.85598 14.0503C3.39447 14.0503 3.00305 13.8896 2.68172 13.5683C2.36038 13.2469 2.19971 12.8555 2.19971 12.394V5.2473C2.19971 4.78579 2.36038 4.39436 2.68172 4.07303C3.00305 3.75169 3.39447 3.59102 3.85598 3.59102H4.79686C4.81453 2.85642 5.0853 2.23255 5.60916 1.71942C6.13303 1.20628 6.76279 0.949713 7.49844 0.949713C8.23408 0.949713 8.86436 1.20628 9.38927 1.71942C9.91418 2.23255 10.1855 2.85642 10.2031 3.59102H11.144C11.6055 3.59102 11.9969 3.75169 12.3183 4.07303C12.6396 4.39436 12.8003 4.78579 12.8003 5.2473V12.394C12.8003 12.8555 12.6396 13.2469 12.3183 13.5683C11.9969 13.8896 11.6055 14.0503 11.144 14.0503H3.85598ZM3.85598 12.394H11.144V5.2473H10.2031V6.29416C10.2031 6.52424 10.1226 6.71978 9.96162 6.88078C9.80062 7.04179 9.60507 7.1223 9.375 7.1223C9.14493 7.1223 8.94938 7.04179 8.78838 6.88078C8.62737 6.71978 8.54686 6.52424 8.54686 6.29416V5.2473H6.45314V6.29416C6.45314 6.52424 6.37263 6.71978 6.21162 6.88078C6.05062 7.04179 5.85508 7.1223 5.625 7.1223C5.39492 7.1223 5.19938 7.04179 5.03838 6.88078C4.87737 6.71978 4.79686 6.52424 4.79686 6.29416V5.2473H3.85598V12.394ZM6.46197 3.59102H8.53803C8.52037 3.31793 8.41241 3.08548 8.21415 2.89368C8.01588 2.70188 7.77755 2.60598 7.49914 2.60598C7.22073 2.60598 6.98268 2.70188 6.785 2.89368C6.58731 3.08548 6.47963 3.31793 6.46197 3.59102Z"),
    cart: svg('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>', 22),
    truck: fsvg(12, 12, "M3 10C2.58333 10 2.22917 9.85417 1.9375 9.5625C1.64583 9.27083 1.5 8.91667 1.5 8.5H0.5V3C0.5 2.725 0.597917 2.48958 0.79375 2.29375C0.989583 2.09792 1.225 2 1.5 2H8.5V4H10L11.5 6V8.5H10.5C10.5 8.91667 10.3542 9.27083 10.0625 9.5625C9.77083 9.85417 9.41667 10 9 10C8.58333 10 8.22917 9.85417 7.9375 9.5625C7.64583 9.27083 7.5 8.91667 7.5 8.5H4.5C4.5 8.91667 4.35417 9.27083 4.0625 9.5625C3.77083 9.85417 3.41667 10 3 10ZM3 9C3.14167 9 3.26042 8.95208 3.35625 8.85625C3.45208 8.76042 3.5 8.64167 3.5 8.5C3.5 8.35833 3.45208 8.23958 3.35625 8.14375C3.26042 8.04792 3.14167 8 3 8C2.85833 8 2.73958 8.04792 2.64375 8.14375C2.54792 8.23958 2.5 8.35833 2.5 8.5C2.5 8.64167 2.54792 8.76042 2.64375 8.85625C2.73958 8.95208 2.85833 9 3 9ZM1.5 7.5H1.9C2.04167 7.35 2.20417 7.22917 2.3875 7.1375C2.57083 7.04583 2.775 7 3 7C3.225 7 3.42917 7.04583 3.6125 7.1375C3.79583 7.22917 3.95833 7.35 4.1 7.5H7.5V3H1.5V7.5ZM9 9C9.14167 9 9.26042 8.95208 9.35625 8.85625C9.45208 8.76042 9.5 8.64167 9.5 8.5C9.5 8.35833 9.45208 8.23958 9.35625 8.14375C9.26042 8.04792 9.14167 8 9 8C8.85833 8 8.73958 8.04792 8.64375 8.14375C8.54792 8.23958 8.5 8.35833 8.5 8.5C8.5 8.64167 8.54792 8.76042 8.64375 8.85625C8.73958 8.95208 8.85833 9 9 9ZM8.5 6.5H10.625L9.5 5H8.5V6.5Z"),
    minus: fsvg(14, 14, "M2.91667 7.58333V6.41667H11.0833V7.58333H2.91667Z"),
    plus: fsvg(14, 14, "M6.41667 7.58333H2.91667V6.41667H6.41667V2.91667H7.58333V6.41667H11.0833V7.58333H7.58333V11.0833H6.41667V7.58333Z"),
    arrR: fsvg(15, 15, "M9.62362 8.32814H2.19971V6.67186H9.62362L6.31792 3.36617L7.5 2.19971L12.8003 7.5L7.5 12.8003L6.31792 11.6338L9.62362 8.32814Z"),
    truck15: fsvg(15, 15, "M3.82066 12.7738C3.28805 12.7738 2.82767 12.5944 2.43954 12.2357C2.0514 11.8771 1.84556 11.4314 1.82201 10.8988H0.351209V3.88248C0.351209 3.42097 0.511876 3.02955 0.833212 2.70821C1.15455 2.38688 1.54597 2.22621 2.00748 2.22621H10.7575V4.59373H12.5442L14.6488 7.40285V10.8988H13.2486C13.2251 11.4314 13.0193 11.8771 12.6311 12.2357C12.243 12.5944 11.7826 12.7738 11.25 12.7738C10.7174 12.7738 10.257 12.5944 9.86888 12.2357C9.48075 11.8771 9.2749 11.4314 9.25135 10.8988H5.81047C5.78692 11.4255 5.58255 11.8697 5.19736 12.2313C4.81217 12.593 4.35327 12.7738 3.82066 12.7738ZM3.82066 11.3825C3.99774 11.3825 4.14618 11.3226 4.26597 11.2028C4.38576 11.083 4.44566 10.9346 4.44566 10.7575C4.44566 10.5804 4.38576 10.432 4.26597 10.3122C4.14618 10.1924 3.99774 10.1325 3.82066 10.1325C3.64357 10.1325 3.49514 10.1924 3.37534 10.3122C3.25555 10.432 3.19566 10.5804 3.19566 10.7575C3.19566 10.9346 3.25555 11.083 3.37534 11.2028C3.49514 11.3226 3.64357 11.3825 3.82066 11.3825ZM2.00748 9.24252H2.55164C2.72872 9.09624 2.92302 8.97758 3.13452 8.88655C3.34602 8.79552 3.57473 8.75 3.82066 8.75C4.06658 8.75 4.29669 8.79515 4.51099 8.88544C4.72529 8.97574 4.91524 9.09476 5.08084 9.24252H9.10121V3.88248H2.00748V9.24252ZM11.25 11.3825C11.4271 11.3825 11.5755 11.3226 11.6953 11.2028C11.8151 11.083 11.875 10.9346 11.875 10.7575C11.875 10.5804 11.8151 10.432 11.6953 10.3122C11.5755 10.1924 11.4271 10.1325 11.25 10.1325C11.0729 10.1325 10.9245 10.1924 10.8047 10.3122C10.6849 10.432 10.625 10.5804 10.625 10.7575C10.625 10.9346 10.6849 11.083 10.8047 11.2028C10.9245 11.3226 11.0729 11.3825 11.25 11.3825ZM10.7575 8.125H13.1223L11.716 6.25H10.7575V8.125Z"),
    tag15: fsvg(15, 15, "M13.5693 9.18004L9.18004 13.5693C9.01803 13.7296 8.83577 13.8499 8.63326 13.93C8.43074 14.0102 8.22487 14.0503 8.01562 14.0503C7.80638 14.0503 7.60051 14.0102 7.39799 13.93C7.19548 13.8499 7.01322 13.7296 6.85121 13.5693L1.43274 8.15083C1.28282 8.00092 1.16484 7.82578 1.07879 7.62541C0.992739 7.42504 0.949713 7.2143 0.949713 6.99321V2.59715C0.949713 2.14411 1.11102 1.75627 1.43365 1.43365C1.75627 1.11102 2.14411 0.949713 2.59715 0.949713H6.99321C7.21107 0.949713 7.42213 0.992399 7.62638 1.07777C7.83063 1.16314 8.00771 1.28373 8.15762 1.43953L13.5693 6.84917C13.7355 7.01539 13.8576 7.20017 13.9355 7.40352C14.0134 7.60688 14.0523 7.81288 14.0523 8.02152C14.0523 8.23016 14.0134 8.43533 13.9355 8.63702C13.8576 8.83871 13.7355 9.01971 13.5693 9.18004ZM8.01562 12.394L12.3872 8.02242L6.96875 2.60598H2.60598V6.97758L8.01562 12.394ZM4.14978 5.07066C4.405 5.07066 4.62229 4.98133 4.80163 4.80267C4.98098 4.62402 5.07066 4.40708 5.07066 4.15186C5.07066 3.89664 4.98133 3.67935 4.80267 3.50001C4.62402 3.32066 4.40708 3.23098 4.15186 3.23098C3.89664 3.23098 3.67935 3.32031 3.50001 3.49897C3.32066 3.67762 3.23098 3.89456 3.23098 4.14978C3.23098 4.405 3.32031 4.62229 3.49897 4.80163C3.67762 4.98098 3.89456 5.07066 4.14978 5.07066Z"),
    bg20: fsvg(20, 20, "M5 20C4.45 20 3.97917 19.8042 3.5875 19.4125C3.19583 19.0208 3 18.55 3 18V7C3 6.45 3.19583 5.97917 3.5875 5.5875C3.97917 5.19583 4.45 5 5 5H6.5C6.5 3.75 6.9375 2.6875 7.8125 1.8125C8.6875 0.9375 9.75 0.5 11 0.5C12.25 0.5 13.3125 0.9375 14.1875 1.8125C15.0625 2.6875 15.5 3.75 15.5 5H17C17.55 5 18.0208 5.19583 18.4125 5.5875C18.8042 5.97917 19 6.45 19 7V18C19 18.55 18.8042 19.0208 18.4125 19.4125C18.0208 19.8042 17.55 20 17 20H5ZM5 18H17V7H15.5V9H13.5V7H8.5V9H6.5V7H5V18ZM8.5 5H13.5C13.5 4.3 13.2583 3.70833 12.775 3.225C12.2917 2.74167 11.7 2.5 11 2.5C10.3 2.5 9.70833 2.74167 9.225 3.225C8.74167 3.70833 8.5 4.3 8.5 5Z"),
    arrL: fsvg(13, 13, "M4.65953 7.21772L7.52447 10.0827L6.5 11.0936L1.90642 6.5L6.5 1.90642L7.52447 2.91735L4.65953 5.78228H11.0936V7.21772H4.65953Z"),
    ret: svg('<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>', 14),
    ret2: svg('<path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M8 16H3v5"/>', 14),
    shOk: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>', 14),
    clk: svg('<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>', 14),
    bolt: '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/></svg>',
    sv: svg('<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
    empCart: svg('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>', 20),
    empGift: svg('<path d="M20 12v10H4V12M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>', 20),
    empSpark: svg('<path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>', 20),
    empHeart: svg('<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>', 20),
    empPkg: svg('<path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/>', 20),
    empTag: fsvg(20, 20, "M18.0924 12.2401L12.2401 18.0924C12.024 18.3061 11.781 18.4665 11.511 18.5734C11.241 18.6803 10.9665 18.7337 10.6875 18.7337C10.4085 18.7337 10.134 18.6803 9.86399 18.5734C9.59397 18.4665 9.35096 18.3061 9.13494 18.0924L1.91032 10.8678C1.71042 10.6679 1.55312 10.4344 1.43839 10.1672C1.32365 9.90005 1.26628 9.61907 1.26628 9.32428V3.46287C1.26628 2.85881 1.48136 2.3417 1.91153 1.91153C2.3417 1.48136 2.85881 1.26628 3.46287 1.26628H9.32428C9.61476 1.26628 9.89617 1.3232 10.1685 1.43703C10.4408 1.55086 10.677 1.71164 10.8768 1.91937L18.0924 9.13222C18.314 9.35385 18.4768 9.60023 18.5806 9.87137C18.6845 10.1425 18.7364 10.4172 18.7364 10.6954C18.7364 10.9735 18.6845 11.2471 18.5806 11.516C18.4768 11.785 18.314 12.0263 18.0924 12.2401ZM10.6875 16.5254L16.5163 10.6966L9.29167 3.47464H3.47464V9.30344L10.6875 16.5254ZM5.53304 6.76087C5.87333 6.76087 6.16305 6.64177 6.40218 6.40356C6.64131 6.16535 6.76087 5.8761 6.76087 5.53581C6.76087 5.19552 6.64177 4.9058 6.40356 4.66667C6.16535 4.42754 5.8761 4.30797 5.53581 4.30797C5.19552 4.30797 4.9058 4.42707 4.66667 4.66528C4.42754 4.90349 4.30797 5.19274 4.30797 5.53304C4.30797 5.87333 4.42707 6.16305 4.66528 6.40218C4.90349 6.64131 5.19274 6.76087 5.53304 6.76087Z"),
  };

  const btn = (cls, attrs, txt) => `<button type="button" class="${cls}" ${attrs}>${txt}</button>`;
  const rHeader = (c, isFull, itemCount, fallbackAnn = "") => {
    const rawH = c.heading || "Your Shopping Cart", qStr = String(itemCount || 0);
    const hasCount = rawH.includes("{{cart_quantity}}");
    const baseTxt = hasCount ? rawH.replace(/\s*\(?\{\{cart_quantity\}\}\)?/g, "").trim() || "Your Shopping Cart" : rawH;
    const showCnt = hasCount || c.showItemCount !== false;
    const xStyle = c.closeBgColor || c.closeIconColor ? ` style="${c.closeBgColor ? `background:${esc(c.closeBgColor)};` : ""}${c.closeIconColor ? `color:${esc(c.closeIconColor)};` : ""}"` : "";
    const xBtn = !isFull ? btn("ic-x", `data-icart-close="1" aria-label="Close"${xStyle}`, ICO.x) : "";
    const ctr = c.alignment === "center", tag = c.headingElement === "h2" || c.headingElement === "h4" ? c.headingElement : "h3";
    const hCustomSty = c.titleMode === "custom" ? `${c.headerTitleSizePx ? `font-size:${Number(c.headerTitleSizePx)}px;` : ""}${c.headerTitleColor ? `color:${esc(c.headerTitleColor)};` : ""}` : "";
    const tEl = c.titleMode === "logo" && c.brandLogoUrl ? `<img src="${esc(c.brandLogoUrl)}" alt="${esc(baseTxt)}" style="max-height:28px;object-fit:contain"/>` : `<${tag} class="ic-hd" style="${ctr ? "flex:1;justify-content:center;" : ""}${hCustomSty}"><span class="ic-hd-ic">${ICO.bg}</span><span>${esc(baseTxt)}</span>${showCnt ? `<span class="ic-hd-cnt is-pill">${esc(qStr)}</span>` : ""}<span class="ic-spin" aria-hidden="true"></span></${tag}>`;
    const hPad = c.height === "slim" ? "12px 16px" : "16px 16px 17px", hBdr = c.bottomBorder === "none" ? "border-bottom:0;" : "";
    const hBg = c.headerBgColor ? `background:${esc(c.headerBgColor)};` : "";
    const ann = String(c.announcementText || fallbackAnn || "").trim();
    return `<div class="icart-w-header" style="${hBdr}${hBg}"><div class="icart-w-header-top" style="padding:${hPad}">${c.closeButtonLocation === "left" ? xBtn : ""}${tEl}${c.closeButtonLocation !== "left" ? xBtn : ""}</div>${ann ? `<div class="ic-ann">${esc(ann)}</div>` : ""}</div>`;
  };
  const rTrust = (c, pbEv, moneyFn, strings) => {
    if (c.showTrustBar === false) return "";
    const hex = (v) => (/^#[0-9a-f]{3,8}$/i.test(v || "") ? v : "");
    const px = (v) => (Number(v) > 0 ? Math.min(48, Number(v)) : 0);
    const rules = [hex(c.badgeBackgroundColor) && `background:${c.badgeBackgroundColor}`, hex(c.badgeTextColor) && `--ic-badge-text:${c.badgeTextColor}`, px(c.badgeTextSizePx) && `--ic-badge-text-size:${px(c.badgeTextSizePx)}px`, px(c.badgeIconSizePx) && `--ic-badge-icon-size:${px(c.badgeIconSizePx)}px`].filter(Boolean).join(";");
    const sty = rules ? ` style="${rules}"` : "";
    if (c.badgeImageUrl) return `<div class="ic-tb-card"${sty}><div class="ic-tr"><img class="ic-tb-img" src="${esc(c.badgeImageUrl)}" alt="Trust badges" /></div></div>`;
    if (c.presetStyle === "payment_pills") return `<div class="ic-tb-card"${sty}><div class="ic-tr"><div class="ic-trl">${ICO.shOk}<span>${esc(c.badgesText || strings?.secureCheckout || "Verified & Secure Checkout")}</span></div></div></div>`;
    const cell = (ic, ttl, sub) => `<div class="ic-tb-cell"><span class="ic-tb-ic">${ic}</span><span class="ic-tb-t">${ttl}</span><span class="ic-tb-s">${sub}</span></div>`;
    const defaultList = [
      { id: "shipping", icon: "truck", title: "Fast Shipping", subtitle: "Tracked delivery" },
      { id: "returns", icon: "returns", title: "Easy Returns", subtitle: "Hassle-free support" },
      { id: "guarantee", icon: "shield", title: "Secure Checkout", subtitle: "Protected checkout" },
    ];
    let list = Array.isArray(c.badges) ? c.badges.slice() : defaultList;
    const freeShipTier = (pbEv?.tiers || []).find((t) => t.rewardType === "FREE_SHIPPING");
    if (freeShipTier) {
      const threshAmt = moneyFn ? String(moneyFn(Math.round(Number(freeShipTier.thresholdValue || 0) * (pbEv?.fx || 1)))).replace(/\.00(?=\s*$)/, "") : "";
      const threshSub = freeShipTier.thresholdType === "QUANTITY"
        ? `${freeShipTier.thresholdValue}+ ${Number(freeShipTier.thresholdValue) === 1 ? (strings?.itemSingular || "item") : (strings?.itemPlural || "items")}`
        : `Orders ${threshAmt}+`;
      list = list.map((b) => {
        if (!b || b.id !== "shipping") return b;
        const autoSub = !b.subtitle || b.subtitle === "Tracked delivery" || /^Orders\s+/i.test(String(b.subtitle));
        if (!autoSub) return b;
        return {
          ...b,
          title: !b.title || b.title === "Fast Shipping" ? "Free Shipping" : b.title,
          subtitle: threshSub,
        };
      });
    }
    if (!list.length) return "";
    const icons = { truck: ICO.truck15, returns: ICO.ret2, shield: ICO.shOk, payment: ICO.lk };
    const cells = list.map((b) => cell(icons[b?.icon] || ICO.shOk, esc(b?.title || ""), esc(b?.subtitle || ""))).join("");
    return `<div class="ic-tb-card"${sty}><div class="ic-tb-grid" style="grid-template-columns:repeat(${Math.min(3, list.length)},minmax(0,1fr))">${cells}</div></div>`;
  };

  const rPay2 = (k) => {
    const S = (w, b) => `<svg width="${w}" height="20" viewBox="0 0 ${w} 22" aria-hidden="true">${b}</svg>`;
    if (k.includes("shop")) return S(64, '<text x="4" y="14.8" fill="#fff" font-size="11.5" font-weight="800" letter-spacing="-0.3">shop</text><rect x="34.5" y="4.2" width="24" height="13.5" rx="3.2" fill="#fff"/><text x="37.8" y="13.8" fill="#5A31F4" font-size="9.2" font-weight="800">Pay</text>');
    if (k.includes("amazon")) return S(62, '<text x="4" y="12.5" fill="#232F3E" font-size="10" font-weight="800">amazon</text><path fill="none" stroke="#FF9900" stroke-width="1.9" stroke-linecap="round" d="M7 16q11 4.2 22 0m-2.3-1.1 2.5.9-1 2.3"/><text x="42" y="13" fill="#FF9900" font-size="9.2" font-weight="800">pay</text>');
    if (k.includes("visa")) return S(56, '<polygon fill="#F7B600" points="7,6 13.5,6 11,9.2"/><text x="12" y="15.8" fill="#1A1F71" font-size="12.5" font-weight="900" font-style="italic" letter-spacing="0.4">VISA</text>');
    if (k.includes("master")) return S(48, '<circle cx="18.5" cy="11" r="7.5" fill="#EB001B"/><circle cx="29.5" cy="11" r="7.5" fill="#F79E1B" fill-opacity=".92"/><path fill="#FF5F00" d="M24 5.2a7.5 7.5 0 0 0 0 11.6 7.5 7.5 0 0 0 0-11.6Z"/>');
    if (k.includes("amex") || k.includes("american")) return S(54, '<text x="7" y="15" fill="#fff" font-size="10.5" font-weight="900" letter-spacing="0.6">AMEX</text>');
    return "";
  };

  const payIco3 = (k) => {
    const S = (w, b) => `<svg width="${w}" height="20" viewBox="0 0 ${w} 22" aria-hidden="true">${b}</svg>`, P = (c, d) => `<path fill="${c}" d="${d}"/>`;
    if (k.includes("apple")) return S(60, P("#fff", "M15.4 5.7c.5-.6.9-1.5.8-2.4-.8 0-1.7.5-2.3 1.2-.5.6-.9 1.5-.8 2.4.9.1 1.8-.5 2.3-1.2Zm1.9 5.9c0-1.6 1.3-2.3 1.3-2.4-.7-1-1.9-1.2-2.3-1.2-.9-.1-1.9.6-2.4.6-.5 0-1.3-.6-2.1-.6-1.1 0-2 .6-2.6 1.6-1.1 1.9-.3 4.8.8 6.4.5.8 1.2 1.6 2 1.6.8 0 1.1-.5 2.1-.5 1 0 1.3.5 2.1.5.9 0 1.4-.8 2-1.6.6-.9.9-1.8.9-1.8 0 0-1.8-.7-1.8-2.6Z") + '<text x="23" y="15.2" fill="#fff" font-size="11.5" font-weight="600">Pay</text>');
    if (k.includes("google") || k.includes("g pay")) return S(58, P("#4285F4", "M18.8 11.2c0-.4 0-.8-.1-1.2h-4.9v2.2h2.8c-.1.7-.5 1.3-1.1 1.7v1.4h1.8c1.1-1 1.5-2.5 1.5-4.1Z") + P("#34A853", "M13.8 16.4c1.5 0 2.7-.5 3.6-1.3l-1.8-1.4c-.5.3-1.1.5-1.8.5-1.4 0-2.6-.9-3-2.2H9v1.4c.9 1.8 2.8 3 4.8 3Z") + P("#FBBC05", "M10.8 12c-.1-.3-.2-.7-.2-1s.1-.7.2-1V8.6H9c-.4.7-.6 1.5-.6 2.4s.2 1.7.6 2.4l1.8-1.4Z") + P("#EA4335", "M13.8 7.8c.8 0 1.5.3 2.1.8l1.6-1.6c-1-.9-2.2-1.4-3.7-1.4-2 0-3.9 1.2-4.8 3l1.8 1.4c.4-1.3 1.6-2.2 3-2.2Z") + '<text x="22" y="15.2" fill="#3C4043" font-size="11.5" font-weight="600">Pay</text>');
    if (k.includes("meta")) return S(58, '<path fill="none" stroke="#0064E0" stroke-width="2.1" d="M6.5 14.3c0-3.2 1.9-6.3 4-6.3 1.7 0 2.7 1.6 3.9 3.8 1.2-2.2 2.2-3.8 3.9-3.8 2.1 0 4 3.1 4 6.3 0 1.7-.8 2.6-2 2.6-1.3 0-2.4-1.2-3.6-3.4l-.7-1.2-.7 1.2c-1.2 2.2-2.3 3.4-3.6 3.4-1.2 0-2-.9-2-2.6Z"/><text x="27" y="15.2" fill="#1C2B33" font-size="11" font-weight="700">Pay</text>');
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
    const mountHost = host.parentElement || host;
    const existing = mountHost.querySelector?.(".ic-party-layer");
    if (existing) existing.remove();
    const box = document.createElement("div");
    box.className = "ic-party-layer";
    box.setAttribute("aria-hidden", "true");
    const hostRect = host.getBoundingClientRect?.();
    if (hostRect && hostRect.width > 40 && hostRect.height > 40) {
      box.style.cssText = `position:fixed;top:${Math.round(hostRect.top)}px;left:${Math.round(hostRect.left)}px;width:${Math.round(hostRect.width)}px;height:${Math.round(hostRect.height)}px;overflow:hidden;pointer-events:none;z-index:2147483600`;
    } else {
      if (window.getComputedStyle?.(mountHost).position === "static") mountHost.style.position = "relative";
      box.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:2147483600";
    }
    const pbEl = host.querySelector?.(".ic-pb");
    const pbRect = pbEl?.getBoundingClientRect?.();
    const startY = pbRect && hostRect && pbRect.height > 0
      ? Math.max(60, Math.round(pbRect.top - hostRect.top + pbRect.height * 0.45))
      : 135;
    const cols = ["#144227", "#10b981", "#f59e0b", "#ec4899", "#f43f5e", "#8b5cf6", "#3b82f6", "#eab308"];
    const shapeSvg = (kind, col, sz) => {
      if (kind === 0) return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="${col}"><path d="M12 2l2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z"/></svg>`;
      if (kind === 1) return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="${col}"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>`;
      if (kind === 2) return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="${col}"><path d="M12 1l2.6 8.4L23 12l-8.4 2.6L12 23l-2.6-8.4L1 12l8.4-2.6L12 1z"/></svg>`;
      if (kind === 3) return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="${col}" stroke-width="3.2" stroke-linecap="round"><path d="M5 19C7 11 15 13 19 5"/></svg>`;
      return `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="${col}"><path d="M12 2L20 12L12 22L4 12Z"/></svg>`;
    };
    const origins = ["20%", "50%", "80%"];
    for (let i = 0; i < 48; i++) {
      const p = document.createElement("span");
      const lane = i % 3;
      const sz = 10 + (i % 4) * 2.5;
      const col = cols[i % cols.length];
      p.innerHTML = shapeSvg(i % 5, col, sz);
      const dir = lane === 0 ? 1 : lane === 2 ? -1 : (i % 2 === 0 ? 0.6 : -0.6);
      const dx1 = dir * (25 + Math.random() * 145) + (Math.random() - 0.5) * 45;
      const dy1 = -(70 + Math.random() * 125);
      const dx2 = dx1 + (Math.random() - 0.5) * 110;
      const dy2 = 165 + Math.random() * 220;
      const r1 = (Math.random() - 0.5) * 420;
      const r2 = r1 + (Math.random() - 0.5) * 540;
      p.style.cssText = `position:absolute;top:${startY}px;left:${origins[lane]};width:${sz}px;height:${sz}px;margin-left:-${sz / 2}px;line-height:0;opacity:0`;
      box.appendChild(p);
      p.animate([
        { transform: "translate3d(0,0,0) rotate(0deg) scale(.45)", opacity: 1, offset: 0 },
        { transform: `translate3d(${dx1}px,${dy1}px,0) rotate(${r1}deg) scale(1.15)`, opacity: 1, offset: 0.3 },
        { transform: `translate3d(${Math.round((dx1 + dx2) / 2)}px,${Math.round((dy1 + dy2) * 0.42)}px,0) rotate(${Math.round((r1 + r2) * 0.5)}deg) scale(1)`, opacity: 1, offset: 0.68 },
        { transform: `translate3d(${dx2}px,${dy2}px,0) rotate(${r2}deg) scale(.85)`, opacity: 0, offset: 1 },
      ], { duration: 2100 + Math.random() * 800, delay: (i % 10) * 55, easing: "cubic-bezier(.22,.61,.36,1)", fill: "forwards" });
    }
    mountHost.appendChild(box);
    pbEl?.animate?.(
      [{ transform: "scale(1)" }, { transform: "scale(1.03)" }, { transform: "scale(1)" }],
      { duration: 500, easing: "ease-out" },
    );
    window.setTimeout(() => box.remove(), 3500);
  };

  const isAddon = (it, adVid) => Boolean(it?.properties?._icart_addon === "true" || it?.properties?._icart_addon === true || (adVid && String(it.variant_id) === String(adVid)));

  let lastCnt = null, lastCart = null, secReqSeq = 0, driftTimer = null, driftTimer2 = null;
  const hidState = new WeakMap();
  const HIDE_CLS = ["hidden", "hide", "is-hidden", "d-none", "visually-hidden", "is-empty", "empty", "opacity-0", "invisible", "is-invisible", "cart-count--empty", "header__cart-count--empty"];
  const ATTR_KEYS = ["data-cart-count", "data-count", "data-item-count", "data-cart-item-count", "data-items-count", "data-cart-items-count", "data-cart-quantity", "data-qty", "data-quantity", "data-badge", "data-items", "data-bubble-count", "data-header-cart-count"];
  const COUNT_Q = '[data-cart-count],[data-cart-item-count],[data-item-count],[data-items-count],[data-cart-items-count],[data-cart-render="item_count"],[data-header-cart-count],[data-cart-badge],[data-cart-total-items],[data-cart-quantity],[data-cart-count-number],[data-cart-qty],cart-count,.count-bubble,.cart-bubble__count,.cart-bubble__text-count,[ref="cartBubbleCount"],.cart-count,.cart__count,.cart_count,#CartCount,#cart-count,#cart-number,.cart-number,.cartCount,.header__cart-count,.site-header__cart-count,.header-cart-count,.header__cart-quantity,.header__cart__status,.header-cart__badge,.cart-link__badge,.cart-link__bubble-num,.cart-link__count,.js-cart-count,.js-cart-count-number,.cart-count__text,.mini-cart-count,.cart-item-count,.cart-items-count,.cart-quantity,.cart-qty,.cart-count-number,.header-cart__count,.cart-drawer-count,.cart-badge,.cart-count-badge,.badge-cart,.header-cart-badge,.header-cart-badge-count,.cart__badge,.cart-counter,.cart-total-items,.header__cart-number,.cart-btn-count,.t4s-count-box,.cart-icon-count,.cart-bubble-count,.nav__cart__count,.site-header-cart--count';
  const HDR_SCOPE = 'header,[role="banner"],[id*="header" i],[class*="site-header" i],[class*="header-wrapper" i],[class*="header-bar" i],[class*="main-header" i],[class*="top-header" i],sticky-header,header-component,header-actions,.header,.site-header,.navbar';
  const TRIG_REL = 'a[href*="/cart"],a[href*="/bag"],a[href="#cart"],a[href="#cart-drawer"],a[href="#CartDrawer"],.header__icon--cart,.header-actions__cart-icon,.site-header__cart,.site-header-cart--button,.site-nav__link--cart,.cart-link,.mini_cart,.header-cart-btn,.js-drawer-open-cart,.cart-drawer-trigger,.cart-drawer-open,.header__cart-toggle,cart-drawer-component button,cart-drawer-component summary,cart-drawer-component [role="button"],cart-icon button,cart-icon a,cart-drawer button,[data-cart-drawer-trigger],[data-cart-trigger],[data-cart-toggle],[data-open-cart],[data-action="open-cart"],[data-action="open-mini-cart"],[data-drawer-trigger*="cart" i],[data-open-drawer*="cart" i],[data-testid*="cart" i],[aria-controls*="cart" i]:not([name="add"]),button[aria-label*="cart" i]:not([name="add"]),a[aria-label*="cart" i],button[aria-label*="bag" i]:not([name="add"]),a[aria-label*="bag" i]';
  const HDR_LINK_Q = 'header a[href*="/cart"],header a[href="#cart"],header .header__icon--cart,header .header-actions__cart-icon,header .site-header__cart,header .site-header-cart--button,header .site-nav__link--cart,header .cart-link,header .mini_cart,header .header-cart-btn,header .js-drawer-open-cart,header .cart-drawer-trigger,header .cart-drawer-open,header .header__cart-toggle,header cart-drawer-component button,header cart-icon button,header [data-cart-drawer-trigger],header [data-cart-trigger],header [data-cart-toggle],header [data-open-cart],header [data-action="open-cart"],header [data-action="open-mini-cart"],header [data-drawer-trigger*="cart" i],header [data-open-drawer*="cart" i],header [data-testid*="cart" i],header button[aria-controls*="cart" i]:not([name="add"]),header button[aria-label*="cart" i]:not([name="add"]),header a[aria-label*="cart" i],[role="banner"] a[href*="/cart"],[class*="site-header" i] a[href*="/cart"],[class*="site-header" i] [data-action="open-cart"],[class*="site-header" i] .js-drawer-open-cart,nav a[href*="/cart"]';
  const SEC_ICON_Q = '#cart-icon-bubble,cart-icon,.header-actions__cart-icon,.header__icon--cart,.site-header__cart,.site-header-cart--button,.site-nav__link--cart,.cart-link,.mini_cart,.header-cart-btn,.js-drawer-open-cart,.cart-drawer-trigger,.cart-drawer-open,.header__cart-toggle,cart-drawer-component button,cart-drawer-component summary,[data-cart-drawer-trigger],[data-cart-trigger],[data-cart-toggle],[data-open-cart],[data-action="open-cart"],[data-action="open-mini-cart"],[data-drawer-trigger*="cart" i],[data-open-drawer*="cart" i],[data-testid*="cart" i],a[href$="/cart"],a[href*="/cart?"],a[href*="/cart#"],a[href="#cart"],button[aria-controls*="cart" i]:not([name="add"]),[aria-label*="cart" i]:not([name="add"])';

  window.addEventListener?.("pageshow", (ev) => {
    if (ev?.persisted) { lastCnt = null; secReqSeq += 1; }
  });

  const isOwn = (el) => Boolean(el.closest?.("#icart-root,#icart-sticky-bubble,.icart-full-cart-mount"));
  const inThemeDrawer = (el) => {
    if (!el) return false;
    if (el.closest?.('dialog,[role="dialog"],.cart-drawer__dialog,.cart-drawer__inner,.drawer__inner,.cart-drawer__content,#CartDrawer,#cart-drawer')) return true;
    const wrap = el.closest?.("cart-drawer,cart-drawer-component,.cart-drawer");
    if (!wrap) return false;
    return !el.closest?.('header,[role="banner"],[class*="site-header" i],[class*="header-actions" i],header-component,sticky-header,nav,cart-icon,button[aria-controls],a[href*="/cart"]');
  };
  const inHdr = (el) => Boolean(el?.closest?.(HDR_SCOPE) || el?.closest?.("nav") || el?.id === "cart-icon-bubble" || el?.id === "CartCount");

  const setVis = (el, show, forceHideWhenZero = false, depth = 0) => {
    if (!el) return;
    if (!hidState.has(el)) {
      const cls = HIDE_CLS.filter((c) => el.classList?.contains(c));
      hidState.set(el, { cls, attr: el.hasAttribute("hidden"), disp: el.style?.display === "none" });
    }
    const orig = hidState.get(el);
    if (show) {
      el.hidden = false;
      el.removeAttribute("hidden");
      for (const c of HIDE_CLS) el.classList?.remove(c);
      if (el.style) el.style.display = "";
      if (depth < 2 && el.parentElement && !el.parentElement.matches?.("header,nav,body,html,[role='banner']")) {
        const p = el.parentElement;
        if (HIDE_CLS.some((c) => p.classList?.contains(c)) || p.hasAttribute?.("hidden") || p.style?.display === "none") {
          setVis(p, true, false, depth + 1);
        }
      }
    } else if (forceHideWhenZero) {
      el.hidden = true;
      el.classList?.add("hidden", "visually-hidden");
      if (el.style) el.style.display = "none";
    } else {
      if (orig.attr) el.hidden = true;
      for (const c of orig.cls) el.classList?.add(c);
      if (orig.disp && el.style) el.style.display = "none";
      if (depth < 2 && el.parentElement && hidState.has(el.parentElement)) {
        setVis(el.parentElement, false, false, depth + 1);
      }
    }
  };

  const formatLeafMatch = (cur, n, txt) => {
    if (/^\s*\(\s*(?:\d+|99\+)\s*\)\s*$/.test(cur)) return `(${txt})`;
    if (/^\s*(?:\d+|99\+)\s+items?\s*$/i.test(cur)) return `${n} ${n === 1 ? "item" : "items"}`;
    return txt;
  };

  const syncAttrs = (el, n) => {
    let hit = false;
    for (const a of ATTR_KEYS) {
      if (el?.hasAttribute?.(a)) { el.setAttribute(a, String(n)); hit = true; }
    }
    if (el?.attributes) {
      for (const attr of [...el.attributes]) {
        if (/^data-(?:cart|header-cart|item|items|qty|quantity|badge|bubble).*(?:count|qty|quantity|items|num)$/i.test(attr.name) && /^\d+$/.test(String(attr.value || "").trim())) {
          el.setAttribute(attr.name, String(n));
          hit = true;
        }
      }
    }
    return hit;
  };

  const queryDeep = (root, sel) => {
    if (!root?.querySelectorAll) return [];
    const res = [...root.querySelectorAll(sel)];
    for (const node of root.querySelectorAll("*")) {
      if (node.shadowRoot && !isOwn(node)) res.push(...queryDeep(node.shadowRoot, sel));
    }
    return res;
  };

  const hasOnlySrChildren = (c) =>
    Boolean(c?.children?.length) && [...c.children].every((ch) => ch.classList?.contains("visually-hidden") || ch.classList?.contains("sr-only"));

  const textPartOf = (c) =>
    c?.childNodes ? [...c.childNodes].filter((nd) => nd.nodeType === 3).map((nd) => nd.textContent).join("") : (c?.textContent || "");

  const updateNumTextNodes = (el, n, txt) => {
    let updated = false;
    for (const nd of el?.childNodes || []) {
      if (nd.nodeType !== 3) continue;
      const v = nd.textContent || "";
      if (/^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+)(?:\s+items?)?)\s*$/i.test(v)) {
        nd.textContent = formatLeafMatch(v, n, txt);
        updated = true;
      } else if (/(cart|bag)\s*\(\s*\d+\s*\)/i.test(v)) {
        nd.textContent = v.replace(/((?:cart|bag)\s*\(\s*)\d+(\s*\))/i, `$1${n}$2`);
        updated = true;
      }
    }
    return updated;
  };

  const setLeafCount = (el, n, txt) => {
    if (!el) return false;
    const attrUpdated = syncAttrs(el, n);
    if (!el.children?.length) {
      el.textContent = formatLeafMatch(el.textContent || "", n, txt);
      return true;
    }
    const direct = [...el.querySelectorAll('[data-cart-count],[data-count],[data-cart-render="item_count"],[data-cart-item-count],[data-cart-total-items],[data-cart-quantity],.cart-count__text,.cart-link__bubble-num,.cart-bubble__text-count,[ref="cartBubbleCount"],span[aria-hidden="true"],.count,.badge,.cart-badge,.count-bubble,.t4s-count-box')]
      .find((c) => !c.querySelector("svg") && !c.classList?.contains("visually-hidden") && !c.classList?.contains("sr-only"));
    if (direct) {
      syncAttrs(direct, n);
      if (!direct.children?.length) direct.textContent = formatLeafMatch(direct.textContent || "", n, txt);
      else if (hasOnlySrChildren(direct)) updateNumTextNodes(direct, n, txt);
      else {
        const inner = direct.querySelector('span[aria-hidden="true"]') || [...direct.children].find((ch) => !ch.querySelector("svg") && !ch.classList?.contains("visually-hidden"));
        if (inner && !inner.children?.length) inner.textContent = formatLeafMatch(inner.textContent || "", n, txt);
      }
      setVis(direct, n > 0);
      return true;
    }
    const leaf = [...el.querySelectorAll("div,span,p,b,strong,em,i,small,sup,sub,cart-count")].find(
      (c) => (!c.children?.length || hasOnlySrChildren(c)) && !c.querySelector("svg") && !c.classList?.contains("visually-hidden") && !c.classList?.contains("sr-only") && /^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+)(?:\s+items?)?)?\s*$/i.test(textPartOf(c)),
    );
    if (leaf) {
      if (!leaf.children?.length) leaf.textContent = formatLeafMatch(leaf.textContent || "", n, txt);
      else updateNumTextNodes(leaf, n, txt);
      setVis(leaf, n > 0);
      return true;
    }
    if (updateNumTextNodes(el, n, txt)) return true;
    return attrUpdated;
  };

  const applyDomCount = (n, txt) => {
    let matchedInHdr = false;
    const markHdr = (el) => { if (inHdr(el)) matchedInHdr = true; };

    for (const el of queryDeep(document, "cart-icon,.header-actions__cart-icon,[ref='cartBubble'],.cart-bubble")) {
      if (isOwn(el) || inThemeDrawer(el)) continue;
      if (el.matches("cart-icon,.header-actions__cart-icon")) el.classList.toggle("header-actions__cart-icon--has-cart", n > 0);
      const bubs = el.matches("[ref='cartBubble'],.cart-bubble") ? [el] : [...el.querySelectorAll("[ref='cartBubble'],.cart-bubble")];
      if (!bubs.length) continue;
      for (const bub of bubs) {
        if (isOwn(bub)) continue;
        const cEls = [...bub.querySelectorAll("[ref='cartBubbleCount'],.cart-bubble__text-count,[ref='cartBubbleText'] span[aria-hidden='true'],.cart-bubble__text span[aria-hidden='true']")];
        if (cEls.length) {
          for (const cEl of cEls) {
            cEl.textContent = n > 0 ? txt : "";
            setVis(cEl, n > 0);
          }
        } else {
          const tEl = bub.querySelector("[ref='cartBubbleText'],.cart-bubble__text");
          if (tEl) {
            if (!updateNumTextNodes(tEl, n, txt)) setLeafCount(tEl, n, txt);
          } else {
            setLeafCount(bub, n, txt);
          }
        }
        const srEl = bub.querySelector(".visually-hidden");
        if (srEl) srEl.textContent = `${n} ${n === 1 ? "item" : "items"}`;
        setVis(bub, n > 0, true);
      }
      markHdr(el);
    }

    const dawnById = document.getElementById("cart-icon-bubble");
    const dawnIcons = new Set([...queryDeep(document, "#cart-icon-bubble,.header__icon--cart"), ...(dawnById ? [dawnById] : [])]);
    for (const dawnIcon of dawnIcons) {
      if (isOwn(dawnIcon) || inThemeDrawer(dawnIcon)) continue;
      if (dawnIcon.id === "cart-icon-bubble" && !dawnIcon.querySelector(`.cart-count-bubble,${COUNT_Q}`) && n > 0) {
        const dawnBub = document.createElement("div");
        dawnBub.className = "cart-count-bubble";
        const vis = document.createElement("span");
        vis.setAttribute("aria-hidden", "true");
        vis.textContent = n > 99 ? "" : String(n);
        const sr = document.createElement("span");
        sr.className = "visually-hidden";
        sr.textContent = `${n} ${n === 1 ? "item" : "items"}`;
        dawnBub.appendChild(vis);
        dawnBub.appendChild(sr);
        dawnIcon.appendChild(dawnBub);
      }
    }

    for (const b of queryDeep(document, ".cart-link__bubble")) {
      if (isOwn(b) || inThemeDrawer(b)) continue;
      b.classList.toggle("cart-link__bubble--visible", n > 0);
      setVis(b, n > 0);
      if (b.children?.length || (b.textContent || "").trim()) setLeafCount(b, n, txt);
      markHdr(b);
    }

    for (const bub of queryDeep(document, ".cart-count-bubble,[data-cart-count-bubble]")) {
      if (isOwn(bub) || inThemeDrawer(bub)) continue;
      const vis = bub.querySelector('span[aria-hidden="true"]');
      if (vis) vis.textContent = n > 99 ? "" : String(n);
      else if (!bub.children.length) bub.textContent = txt;
      else setLeafCount(bub, n, txt);
      const sr = bub.querySelector(".visually-hidden");
      if (sr) sr.textContent = `${n} ${n === 1 ? "item" : "items"}`;
      setVis(bub, n > 0, true);
      markHdr(bub);
    }

    for (const el of queryDeep(document, COUNT_Q)) {
      if (isOwn(el) || inThemeDrawer(el) || el.closest?.(".cart-bubble,.cart-count-bubble")) continue;
      const updated = setLeafCount(el, n, txt);
      setVis(el, n > 0);
      if (updated) markHdr(el);
    }

    const trigSet = new Set(queryDeep(document, HDR_LINK_Q));
    for (const scope of queryDeep(document, HDR_SCOPE)) {
      if (isOwn(scope)) continue;
      for (const el of queryDeep(scope, TRIG_REL)) trigSet.add(el);
      for (const el of queryDeep(scope, "*")) {
        if (isOwn(el) || inThemeDrawer(el) || el.querySelector("svg") || el.classList?.contains("cart-link__bubble")) continue;
        const sig = `${el.tagName || ""} ${el.id || ""} ${typeof el.className === "string" ? el.className : ""}`;
        const isNamed = /cart.*(?:count|qty|quantity|badge|bubble|num|counter)|(?:count|qty|quantity|badge|bubble|counter).*cart|count-bubble/i.test(sig);
        if (!isNamed) continue;
        if (!el.children?.length || hasOnlySrChildren(el)) {
          const textPart = textPartOf(el);
          if (!el.classList?.contains("visually-hidden") && !el.classList?.contains("sr-only") && /^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+)(?:\s+items?)?)?\s*$/i.test(textPart)) {
            if (!el.children?.length) el.textContent = formatLeafMatch(el.textContent || "", n, txt);
            else updateNumTextNodes(el, n, txt);
            setVis(el, n > 0);
            matchedInHdr = true;
          }
        } else if (setLeafCount(el, n, txt)) {
          setVis(el, n > 0);
          matchedInHdr = true;
        }
      }
    }
    for (const lnk of trigSet) {
      if (isOwn(lnk) || inThemeDrawer(lnk)) continue;
      if (syncAttrs(lnk, n)) matchedInHdr = true;
      const leaves = queryDeep(lnk, "*").filter(
        (c) => (!c.children?.length || hasOnlySrChildren(c)) && !c.querySelector?.("svg") && !c.classList?.contains("visually-hidden") && !c.classList?.contains("sr-only") && !c.classList?.contains("icart-hdr-badge") && /^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+))\s*$/.test(textPartOf(c)),
      );
      if (leaves.length) {
        for (const leaf of leaves) {
          syncAttrs(leaf, n);
          if (!leaf.children?.length) leaf.textContent = formatLeafMatch(leaf.textContent || "", n, txt);
          else updateNumTextNodes(leaf, n, txt);
          setVis(leaf, n > 0);
        }
        matchedInHdr = true;
      } else if (updateNumTextNodes(lnk, n, txt)) {
        matchedInHdr = true;
      }
      const pEl = lnk.parentElement;
      if (pEl && !isOwn(pEl) && !pEl.matches?.("header,nav,body,html,ul,[role='banner'],header-component,sticky-header")) {
        for (const sib of pEl.children || []) {
          if (sib === lnk || isOwn(sib) || inThemeDrawer(sib) || sib.querySelector?.("svg") || sib.classList?.contains("visually-hidden") || sib.classList?.contains("sr-only")) continue;
          if ((!sib.children?.length || hasOnlySrChildren(sib)) && /^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+))\s*$/.test(textPartOf(sib))) {
            syncAttrs(sib, n);
            if (!sib.children?.length) sib.textContent = formatLeafMatch(sib.textContent || "", n, txt);
            else updateNumTextNodes(sib, n, txt);
            setVis(sib, n > 0);
            matchedInHdr = true;
          }
        }
      }
    }

    if (n === 0 || matchedInHdr) {
      for (const b of document.querySelectorAll(".icart-hdr-badge")) b.remove();
    }
    return matchedInHdr;
  };

  const syncFromFresh = (liveSec, freshRoot) => {
    const pickOuter = (root) => {
      const all = [...root.querySelectorAll(`${SEC_ICON_Q},${COUNT_Q}`)].filter((el) => !isOwn(el) && !inThemeDrawer(el));
      return all.filter((el) => !all.some((p) => p !== el && p.contains(el)));
    };
    let synced = false;
    const freshById = new Map();
    for (const f of freshRoot.querySelectorAll("[id]")) {
      if (f.id && !isOwn(f) && !inThemeDrawer(f)) freshById.set(f.id, f);
    }
    const matchedLive = new Set();
    const applyPair = (liveEl, freshEl) => {
      if (!liveEl || !freshEl || matchedLive.has(liveEl)) return;
      matchedLive.add(liveEl);
      if (freshEl.hasAttribute("class")) liveEl.className = freshEl.className;
      for (const a of ["data-cart-count", "data-count", "data-item-count", "data-cart-item-count", "aria-label"]) {
        if (freshEl.hasAttribute(a)) liveEl.setAttribute(a, freshEl.getAttribute(a) || "");
      }
      if (liveEl.matches("cart-icon") || liveEl.querySelector("cart-icon,[ref='cartBubble'],.cart-bubble")) {
        const fCi = freshEl.matches("cart-icon") ? freshEl : freshEl.querySelector("cart-icon");
        const lCi = liveEl.matches("cart-icon") ? liveEl : liveEl.querySelector("cart-icon");
        if (fCi && lCi && fCi.hasAttribute("class")) lCi.className = fCi.className;
        const fBub = freshEl.querySelector("[ref='cartBubble'],.cart-bubble");
        const lBub = liveEl.querySelector("[ref='cartBubble'],.cart-bubble");
        if (fBub && lBub) {
          lBub.className = fBub.className;
          lBub.hidden = fBub.hidden;
          if (lBub.style) lBub.style.display = fBub.style?.display || "";
          const fCnt = fBub.querySelector("[ref='cartBubbleCount'],.cart-bubble__text-count");
          const lCnt = lBub.querySelector("[ref='cartBubbleCount'],.cart-bubble__text-count");
          if (fCnt && lCnt) lCnt.textContent = fCnt.textContent;
          else if (lBub.innerHTML !== fBub.innerHTML) lBub.innerHTML = fBub.innerHTML;
          const fSr = fBub.querySelector(".visually-hidden");
          const lSr = lBub.querySelector(".visually-hidden");
          if (fSr && lSr) lSr.textContent = fSr.textContent;
          synced = true;
        } else if (fBub && !lBub) {
          (lCi || liveEl).appendChild(fBub.cloneNode(true));
          synced = true;
        }
      } else if (!liveEl.matches("input,select,textarea") && liveEl.tagName === freshEl.tagName) {
        if (liveEl.tagName.includes("-")) {
          if (!freshEl.children?.length && liveEl.textContent !== freshEl.textContent) {
            liveEl.textContent = freshEl.textContent;
          } else if (freshEl.children?.length === 1 && liveEl.children?.length === 1 && !freshEl.children[0].children?.length) {
            liveEl.children[0].textContent = freshEl.children[0].textContent;
          }
        } else if (liveEl.innerHTML !== freshEl.innerHTML) {
          liveEl.innerHTML = freshEl.innerHTML;
        }
        synced = true;
      }
    };

    const liveOuter = pickOuter(liveSec);
    const freshOuter = pickOuter(freshRoot);
    for (const liveEl of liveOuter) {
      if (liveEl.id && freshById.has(liveEl.id)) applyPair(liveEl, freshById.get(liveEl.id));
    }
    const remLive = liveOuter.filter((el) => !matchedLive.has(el));
    const usedFresh = new Set();
    const remFresh = freshOuter.filter((el) => !(el.id && document.getElementById(el.id) && matchedLive.has(document.getElementById(el.id))));
    for (const liveEl of remLive) {
      const match =
        remFresh.find((f) => !usedFresh.has(f) && f.tagName === liveEl.tagName && ((liveEl.getAttribute("href") && f.getAttribute("href") === liveEl.getAttribute("href")) || (liveEl.getAttribute("aria-controls") && f.getAttribute("aria-controls") === liveEl.getAttribute("aria-controls")))) ||
        remFresh.find((f) => !usedFresh.has(f) && f.tagName === liveEl.tagName);
      if (match) {
        usedFresh.add(match);
        applyPair(liveEl, match);
      }
    }
    return synced;
  };

  const injectFallbackBadge = (n, txt) => {
    if (n <= 0) return;
    const links = new Set(queryDeep(document, HDR_LINK_Q));
    for (const scope of queryDeep(document, HDR_SCOPE)) {
      if (!isOwn(scope)) for (const el of queryDeep(scope, TRIG_REL)) links.add(el);
    }
    for (const lnk of links) {
      if (isOwn(lnk) || inThemeDrawer(lnk)) continue;
      let b = lnk.querySelector(".icart-hdr-badge");
      if (!b) {
        b = document.createElement("span");
        b.className = "icart-hdr-badge";
        if (window.getComputedStyle?.(lnk).position === "static") lnk.style.position = "relative";
        lnk.appendChild(b);
      }
      b.textContent = txt;
    }
  };

  const dispatchCartEvents = (cart, n, sections) => {
    try {
      document.dispatchEvent(new CustomEvent("cart:update", {
        bubbles: true,
        detail: { resource: cart, cart, itemCount: n, sourceId: "icart", data: { itemCount: n, source: "icart", sections: sections || {} } },
      }));
      document.dispatchEvent(new CustomEvent("cart:updated", { bubbles: true, detail: { cart, itemCount: n, sourceId: "icart" } }));
      document.dispatchEvent(new CustomEvent("cart:change", { bubbles: true, detail: { cart, itemCount: n, sourceId: "icart" } }));
    } catch (e) { window.__icartErr = e; }
  };

  const syncCount = (cart, boot, doFetch) => {
    if (!cart) return;
    const n = Math.max(0, Number(cart.item_count || 0)), txt = n > 99 ? "99+" : String(n);
    const prevCnt = lastCnt;
    const evChanged = prevCnt !== n;
    lastCnt = n;
    lastCart = cart;
    try {
      const ss = window.sessionStorage?.getItem("cart-count"), p = ss ? JSON.parse(ss) : null;
      if ((p && typeof p === "object" && Number(p.value) !== n) || (!p && document.querySelector("cart-icon"))) {
        window.sessionStorage.setItem("cart-count", JSON.stringify({ value: String(n), timestamp: Date.now() }));
      }
    } catch (e) { window.__icartErr = e; }
    if (evChanged) dispatchCartEvents(cart, n, {});

    const matchedInHdr = applyDomCount(n, txt);
    if (window.setTimeout) {
      window.clearTimeout?.(driftTimer);
      window.clearTimeout?.(driftTimer2);
      driftTimer = window.setTimeout(() => { if (lastCnt === n) applyDomCount(n, txt); }, 200);
      driftTimer2 = window.setTimeout(() => { if (lastCnt === n) applyDomCount(n, txt); }, 650);
    }

    const needSectionSync = Boolean(doFetch) && ((prevCnt !== null && evChanged) || (n > 0 && !matchedInHdr));
    if (!needSectionSync) return;

    const secMap = new Map();
    const addSec = (secEl) => { if (secEl?.id?.startsWith("shopify-section-")) secMap.set(secEl.id.slice(16), secEl); };
    for (const el of queryDeep(document, `${SEC_ICON_Q},${COUNT_Q}`)) {
      if (isOwn(el) || inThemeDrawer(el)) continue;
      addSec(el.closest?.('[id^="shopify-section-"]'));
    }
    for (const secEl of document.querySelectorAll('[id^="shopify-section-"][id*="header" i]')) {
      if (!isOwn(secEl)) addSec(secEl);
    }
    if (document.getElementById("cart-icon-bubble") && !secMap.has("cart-icon-bubble")) {
      secMap.set("cart-icon-bubble", document.getElementById("cart-icon-bubble"));
    }
    if (!secMap.size) {
      if (n > 0 && !matchedInHdr) injectFallbackBadge(n, txt);
      return;
    }

    const reqId = ++secReqSeq;
    const base = window.location?.pathname || boot?.cartUrl || `${window.Shopify?.routes?.root || "/"}cart`;
    const sep = base.includes("?") ? "&" : "?";
    doFetch(`${base}${sep}sections=${[...secMap.keys()].map(encodeURIComponent).join(",")}`, { cache: "no-store", headers: { Accept: "application/json" } })
      .then((r) => (r?.ok ? r.json() : null))
      .then((sec) => {
        if (!sec || reqId !== secReqSeq || lastCnt !== n) return;
        let anySynced = false;
        for (const [sid, liveEl] of secMap.entries()) {
          const h = sec[sid];
          if (!h) continue;
          const doc = new DOMParser().parseFromString(h, "text/html");
          const freshRoot = doc.getElementById(`shopify-section-${sid}`) || doc.body;
          if (syncFromFresh(liveEl, freshRoot)) anySynced = true;
        }
        const nowMatched = applyDomCount(n, txt);
        if (n > 0 && !nowMatched && !anySynced) injectFallbackBadge(n, txt);
        dispatchCartEvents(lastCart || cart, n, sec);
      })
      .catch(() => {
        if (reqId === secReqSeq && lastCnt === n && n > 0 && !matchedInHdr) injectFallbackBadge(n, txt);
      });
  };

  window.__icartSyncCount = syncCount;
  if (window.__icartG) window.__icartG.syncCount = syncCount;
  window.__icartH = { esc, gid, fxRate, moneyFmt, timerFmt, timerPct, applyCss, designOf, vars, evalProgress, evalTriggered, renderBubble, ICO, btn, rHeader, rTrust, rPay2, isAddon, syncCount };
  window.__icartPay = payIco3;
  window.__icartParty = party;
  window.__icartOnWidgetsReady?.();
})();
