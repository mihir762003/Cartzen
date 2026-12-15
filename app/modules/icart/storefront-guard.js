(() => {
  if (window.__icartG) return;
  const log = (e) => { window.__icartErr = e; };
  const DRAWER_Q = 'dialog[open],cart-drawer-component[open],cart-drawer[open],cart-drawer.active,cart-drawer.is-open,#cart-drawer[open],#CartDrawer.is-open,#CartDrawer.active,.cart-drawer.active,.cart-drawer.is-open,.drawer.active,.drawer.is-open,[class*="cart-drawer" i][open],[data-cart-drawer][open],[data-cart-drawer].is-open,[data-cart-drawer].active,[popover]:popover-open';

  const isCartEl = (el) => {
    if (!el || el.closest?.("#icart-root,.icart-full-cart-mount")) return false;
    const host = el.getRootNode?.()?.host;
    if (host && isCartEl(host)) return true;
    const cls = typeof el.className === "string" ? el.className : "";
    const sig = `${el.tagName || ""} ${el.id || ""} ${cls}`;
    if (/\b(menu-drawer|header-drawer|nav-drawer|facets-drawer|filter-drawer|search-drawer|locale-drawer|country-drawer)\b/i.test(sig)) return false;
    return /cart|mini-cart|ajax-cart/i.test(sig) || Boolean(el.closest?.("cart-drawer-component,cart-drawer,#CartDrawer,#cart-drawer,.cart-drawer,[data-cart-drawer],mini-cart,ajax-cart,cart-popup"));
  };

  const domActive = () => {
    if (window.Shopify?.designMode) return false;
    if (document.documentElement.classList.contains("icart-active")) return true;
    const el = document.getElementById("icart-storefront-data");
    if (!el) return false;
    try {
      const d = JSON.parse(el.textContent || "{}"), c = d?.config;
      return Boolean(c && (c.slideDrawer || c.popupCart) && d.interceptCartIcon !== false);
    } catch { return false; }
  };

  const shouldBlock = (el, forceCart = false) => (window.__icartIsOn ? window.__icartIsOn() : domActive()) && (forceCart ? !el?.closest?.("#icart-root,.icart-full-cart-mount") : isCartEl(el));

  const closeEl = (el) => {
    try { el.close?.(); el.hidePopover?.(); el.removeAttribute?.("open"); el.classList?.remove("active", "is-open", "is-active", "is-visible", "open", "opened"); } catch (e) { log(e); }
  };

  const closeAll = () => {
    for (const el of document.querySelectorAll(DRAWER_Q)) if (isCartEl(el)) closeEl(el);
    for (const h of document.querySelectorAll("cart-drawer-component,cart-drawer")) {
      if (isCartEl(h)) closeEl(h);
      for (const el of h.shadowRoot?.querySelectorAll(DRAWER_Q) || []) closeEl(el);
    }
    const locks = ["overflow-hidden", "no-scroll", "noscroll", "js-drawer-open", "drawer-open", "drawer--is-open", "scroll-lock"];
    document.body?.classList.remove(...locks);
    document.documentElement.classList.remove(...locks);
  };

  const wrapDrawerProto = (pt, forceCart = false) => {
    if (!pt || pt.__icartCE) return;
    pt.__icartCE = true;
    for (const m of ["open", "show", "showDialog", "openDrawer", "openCart", "openCartDrawer", "toggle", "renderContents"]) {
      const orig = pt[m];
      if (typeof orig === "function") {
        pt[m] = function () {
          if (shouldBlock(this, forceCart)) {
            closeAll();
            window.__icartOnBlockedDrawer?.();
            return;
          }
          return orig.apply(this, arguments);
        };
      }
    }
  };

  const earlyNet = (window.__icartEarlyNet = window.__icartEarlyNet || []);
  const emitNet = (url) => {
    if (!/\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url)) return;
    if (typeof window.__icartOnNet === "function") window.__icartOnNet(url);
    else earlyNet.push(url);
  };

  const patch = () => {
    if (!window.__icartFetchHooked && typeof window.fetch === "function") {
      window.__icartFetchHooked = true;
      const baseFetch = window.fetch;
      window.__icartOrigFetch = baseFetch;
      window.fetch = function (input) {
        const url = typeof input === "string" ? input : input?.url || String(input || "");
        const isCartApi = /\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url);
        if (isCartApi) window.__icartOnNetStart?.(url);
        const p = baseFetch.apply(this, arguments);
        if (isCartApi) {
          p.then((res) => { if (res?.ok) emitNet(url); }).catch(() => 0).finally(() => window.__icartOnNetEnd?.(url));
        }
        return p;
      };
    }

    const XHR = window.XMLHttpRequest?.prototype;
    if (XHR && !XHR.__icartPatched) {
      XHR.__icartPatched = true;
      const origOpen = XHR.open, origSend = XHR.send;
      XHR.open = function (_method, url) {
        this.__icartUrl = typeof url === "string" ? url : String(url || "");
        return origOpen.apply(this, arguments);
      };
      XHR.send = function () {
        const url = this.__icartUrl || "";
        const isCartApi = /\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url);
        if (isCartApi) {
          window.__icartOnNetStart?.(url);
          this.addEventListener("loadend", () => {
            if (this.status >= 200 && this.status < 300) emitNet(url);
            window.__icartOnNetEnd?.(url);
          }, { once: true });
        }
        return origSend.apply(this, arguments);
      };
    }

    const P = window.HTMLDialogElement?.prototype;
    if (P && !P.__icartPatched) {
      P.__icartPatched = true;
      for (const m of ["showModal", "show"]) {
        const orig = P[m];
        P[m] = function () {
          if (shouldBlock(this)) {
            this.removeAttribute("open");
            window.__icartOnBlockedDrawer?.();
            return;
          }
          return orig.apply(this, arguments);
        };
      }
      const od = Object.getOwnPropertyDescriptor(P, "open");
      if (od?.set && od.configurable) {
        Object.defineProperty(P, "open", {
          ...od,
          set(v) {
            if (v && shouldBlock(this)) {
              this.removeAttribute("open");
              window.__icartOnBlockedDrawer?.();
              return;
            }
            od.set.call(this, v);
          },
        });
      }
    }

    const H = window.HTMLElement?.prototype;
    if (H?.showPopover && !H.__icartPop) {
      H.__icartPop = true;
      const orig = H.showPopover;
      H.showPopover = function () {
        if (shouldBlock(this)) {
          window.__icartOnBlockedDrawer?.();
          return;
        }
        return orig.apply(this, arguments);
      };
    }

    const ce = window.customElements;
    if (ce?.define && !ce.__icartDef) {
      ce.__icartDef = true;
      const origDef = ce.define.bind(ce);
      ce.define = function (name, ctor, opts) {
        if (/cart|mini-cart/i.test(String(name || "")) && !String(name).startsWith("icart-")) {
          wrapDrawerProto(ctor?.prototype, true);
        }
        return origDef(name, ctor, opts);
      };
    }
    for (const tag of ["cart-drawer-component", "cart-drawer", "cart-notification", "ajax-cart", "cart-popup", "mini-cart"]) {
      wrapDrawerProto(ce?.get(tag)?.prototype, true);
      ce?.whenDefined(tag).then(() => wrapDrawerProto(ce.get(tag)?.prototype, true)).catch(() => 0);
    }

    if (window.MutationObserver && !window.__icartMo) {
      const mo = new window.MutationObserver((ms) => {
        for (const m of ms) {
          const el = m.target;
          if (el instanceof Element && shouldBlock(el) && (el.hasAttribute("open") || /\b(active|is-open|open)\b/.test(typeof el.className === "string" ? el.className : ""))) {
            closeEl(el);
            window.__icartOnBlockedDrawer?.();
          }
        }
      });
      mo.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open", "class"] });
      window.__icartMo = mo;
    }
  };

  let lastCnt = null, lastCart = null, secReqSeq = 0, driftTimer = null, driftTimer2 = null;
  const hidState = new WeakMap();
  const HIDE_CLS = ["hidden", "hide", "is-hidden", "d-none", "visually-hidden", "is-empty", "empty", "opacity-0", "invisible", "is-invisible", "cart-count--empty", "header__cart-count--empty"];
  const ATTR_KEYS = ["data-cart-count", "data-count", "data-item-count", "data-cart-item-count", "data-cart-quantity", "data-qty", "data-quantity", "data-badge", "data-items"];
  const COUNT_Q = '[data-cart-count],[data-cart-item-count],[data-item-count],[data-cart-render="item_count"],[data-header-cart-count],[data-cart-badge],[data-cart-total-items],[data-cart-quantity],[data-cart-count-number],[data-cart-qty],cart-count,.count-bubble,.cart-bubble__count,.cart-count,.cart__count,.cart_count,#CartCount,#cart-count,#cart-number,.cart-number,.cartCount,.header__cart-count,.site-header__cart-count,.header-cart-count,.header__cart-quantity,.header__cart__status,.header-cart__badge,.cart-link__badge,.cart-link__bubble-num,.cart-link__count,.js-cart-count,.js-cart-count-number,.cart-count__text,.mini-cart-count,.cart-item-count,.cart-items-count,.cart-quantity,.cart-qty,.cart-count-number,.header-cart__count,.cart-drawer-count,.cart-badge,.cart-count-badge,.badge-cart,.header-cart-badge,.cart-counter,.cart-total-items,.header__cart-number,.cart-btn-count,.t4s-count-box,.cart-icon-count,.cart-bubble-count,.nav__cart__count,.site-header-cart--count';
  const HDR_SCOPE = 'header,[role="banner"],[id*="header" i],[class*="site-header" i],sticky-header,header-component';
  const TRIG_REL = 'a[href*="/cart"],a[href="#cart"],a[href="#cart-drawer"],a[href="#CartDrawer"],.header__icon--cart,.header-actions__cart-icon,.site-header__cart,.site-header-cart--button,.site-nav__link--cart,.cart-link,.mini_cart,.header-cart-btn,.js-drawer-open-cart,.cart-drawer-trigger,.cart-drawer-open,.header__cart-toggle,[data-cart-drawer-trigger],[data-cart-trigger],[data-cart-toggle],[data-open-cart],[data-action="open-cart"],[data-action="open-mini-cart"],[data-drawer-trigger*="cart" i],[data-open-drawer*="cart" i],[data-testid*="cart" i],[aria-controls*="cart" i]:not([name="add"]),button[aria-label*="cart" i]:not([name="add"]),a[aria-label*="cart" i]';
  const HDR_LINK_Q = 'header a[href*="/cart"],header a[href="#cart"],header .header__icon--cart,header .header-actions__cart-icon,header .site-header__cart,header .site-header-cart--button,header .site-nav__link--cart,header .cart-link,header .mini_cart,header .header-cart-btn,header .js-drawer-open-cart,header .cart-drawer-trigger,header .cart-drawer-open,header .header__cart-toggle,header [data-cart-drawer-trigger],header [data-cart-trigger],header [data-cart-toggle],header [data-open-cart],header [data-action="open-cart"],header [data-action="open-mini-cart"],header [data-drawer-trigger*="cart" i],header [data-open-drawer*="cart" i],header [data-testid*="cart" i],header button[aria-controls*="cart" i]:not([name="add"]),header button[aria-label*="cart" i]:not([name="add"]),header a[aria-label*="cart" i],[role="banner"] a[href*="/cart"],[class*="site-header" i] a[href*="/cart"],[class*="site-header" i] [data-action="open-cart"],[class*="site-header" i] .js-drawer-open-cart,nav a[href*="/cart"]';
  const SEC_ICON_Q = '#cart-icon-bubble,cart-icon,.header-actions__cart-icon,.header__icon--cart,.site-header__cart,.site-header-cart--button,.site-nav__link--cart,.cart-link,.mini_cart,.header-cart-btn,.js-drawer-open-cart,.cart-drawer-trigger,.cart-drawer-open,.header__cart-toggle,[data-cart-drawer-trigger],[data-cart-trigger],[data-cart-toggle],[data-open-cart],[data-action="open-cart"],[data-action="open-mini-cart"],[data-drawer-trigger*="cart" i],[data-open-drawer*="cart" i],[data-testid*="cart" i],a[href$="/cart"],a[href*="/cart?"],a[href*="/cart#"],a[href="#cart"],button[aria-controls*="cart" i]:not([name="add"]),[aria-label*="cart" i]:not([name="add"])';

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
    return hit;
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
      else {
        const inner = direct.querySelector('span[aria-hidden="true"]') || [...direct.children].find((ch) => !ch.querySelector("svg") && !ch.classList?.contains("visually-hidden"));
        if (inner && !inner.children?.length) inner.textContent = formatLeafMatch(inner.textContent || "", n, txt);
      }
      setVis(direct, n > 0);
      return true;
    }
    const leaf = [...el.querySelectorAll("div,span,p,b,strong,em,i,small,sup,sub,cart-count")].find(
      (c) => !c.children?.length && !c.querySelector("svg") && !c.classList?.contains("visually-hidden") && !c.classList?.contains("sr-only") && /^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+)(?:\s+items?)?)?\s*$/i.test(c.textContent || ""),
    );
    if (leaf) {
      leaf.textContent = formatLeafMatch(leaf.textContent || "", n, txt);
      setVis(leaf, n > 0);
      return true;
    }
    for (const nd of el.childNodes || []) {
      if (nd.nodeType !== 3) continue;
      const v = nd.textContent || "";
      if (/^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+))\s*$/.test(v)) {
        nd.textContent = formatLeafMatch(v, n, txt);
        return true;
      }
      if (/(cart|bag)\s*\(\s*\d+\s*\)/i.test(v)) {
        nd.textContent = v.replace(/((?:cart|bag)\s*\(\s*)\d+(\s*\))/i, `$1${n}$2`);
        return true;
      }
    }
    return attrUpdated;
  };

  const applyDomCount = (n, txt) => {
    let matchedInHdr = false;
    const markHdr = (el) => { if (inHdr(el)) matchedInHdr = true; };

    for (const el of document.querySelectorAll("cart-icon,.header-actions__cart-icon,[ref='cartBubble'],.cart-bubble")) {
      if (isOwn(el) || inThemeDrawer(el)) continue;
      if (el.matches("cart-icon,.header-actions__cart-icon")) el.classList.toggle("header-actions__cart-icon--has-cart", n > 0);
      const bub = el.matches("[ref='cartBubble'],.cart-bubble") ? el : el.querySelector("[ref='cartBubble'],.cart-bubble");
      if (!bub || isOwn(bub)) continue;
      const cEl = bub.querySelector("[ref='cartBubbleCount'],.cart-bubble__text-count,.cart-bubble__text span[aria-hidden='true']");
      if (cEl) cEl.textContent = n > 0 ? txt : "";
      const srEl = bub.querySelector(".visually-hidden");
      if (srEl) srEl.textContent = `${n} ${n === 1 ? "item" : "items"}`;
      setVis(bub, n > 0, true);
      markHdr(el);
    }

    const dawnById = document.getElementById("cart-icon-bubble");
    const dawnIcons = new Set([...document.querySelectorAll("#cart-icon-bubble,.header__icon--cart"), ...(dawnById ? [dawnById] : [])]);
    for (const dawnIcon of dawnIcons) {
      if (isOwn(dawnIcon) || inThemeDrawer(dawnIcon)) continue;
      if (dawnIcon.id === "cart-icon-bubble" && !dawnIcon.querySelector(".cart-count-bubble") && n > 0) {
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

    for (const b of document.querySelectorAll(".cart-link__bubble")) {
      if (isOwn(b) || inThemeDrawer(b)) continue;
      b.classList.toggle("cart-link__bubble--visible", n > 0);
      setVis(b, n > 0);
      if (b.children?.length || (b.textContent || "").trim()) setLeafCount(b, n, txt);
      markHdr(b);
    }

    for (const bub of document.querySelectorAll(".cart-count-bubble,[data-cart-count-bubble]")) {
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

    for (const el of document.querySelectorAll(COUNT_Q)) {
      if (isOwn(el) || inThemeDrawer(el) || el.closest(".cart-bubble,.cart-count-bubble")) continue;
      const updated = setLeafCount(el, n, txt);
      setVis(el, n > 0);
      if (updated) markHdr(el);
    }

    const queryDeep = (root, sel) => {
      const res = [...root.querySelectorAll(sel)];
      for (const node of root.querySelectorAll("*")) {
        if (node.shadowRoot && !isOwn(node)) res.push(...queryDeep(node.shadowRoot, sel));
      }
      return res;
    };

    const trigSet = new Set(document.querySelectorAll(HDR_LINK_Q));
    for (const scope of document.querySelectorAll(HDR_SCOPE)) {
      if (isOwn(scope)) continue;
      for (const el of queryDeep(scope, TRIG_REL)) trigSet.add(el);
      for (const el of queryDeep(scope, "*")) {
        if (isOwn(el) || inThemeDrawer(el) || el.querySelector("svg") || el.classList?.contains("cart-link__bubble")) continue;
        const sig = `${el.tagName || ""} ${el.id || ""} ${typeof el.className === "string" ? el.className : ""}`;
        const isNamed = /cart.*(?:count|qty|quantity|badge|bubble|num|counter)|(?:count|qty|quantity|badge|bubble|counter).*cart|count-bubble/i.test(sig);
        if (!isNamed) continue;
        if (!el.children?.length) {
          if (!el.classList?.contains("visually-hidden") && !el.classList?.contains("sr-only") && /^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+)(?:\s+items?)?)?\s*$/i.test(el.textContent || "")) {
            el.textContent = formatLeafMatch(el.textContent || "", n, txt);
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
      const leaves = [...lnk.querySelectorAll("div,span,p,b,strong,em,i,small,sup,sub,cart-count")].filter(
        (c) => !c.children?.length && !c.querySelector("svg") && !c.classList?.contains("visually-hidden") && !c.classList?.contains("sr-only") && !c.classList?.contains("icart-hdr-badge") && /^\s*(?:\(\s*(?:\d+|99\+)\s*\)|(?:\d+|99\+))\s*$/.test(c.textContent || ""),
      );
      if (leaves.length) {
        for (const leaf of leaves) {
          syncAttrs(leaf, n);
          leaf.textContent = formatLeafMatch(leaf.textContent || "", n, txt);
          setVis(leaf, n > 0);
        }
        matchedInHdr = true;
      } else {
        for (const nd of lnk.childNodes || []) {
          if (nd.nodeType !== 3) continue;
          const v = nd.textContent || "";
          if (/(cart|bag)\s*\(\s*\d+\s*\)/i.test(v)) {
            nd.textContent = v.replace(/((?:cart|bag)\s*\(\s*)\d+(\s*\))/i, `$1${n}$2`);
            matchedInHdr = true;
          } else if (/^\s*\d+\s*$/.test(v)) {
            nd.textContent = txt;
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
      if (liveEl.matches("cart-icon") || liveEl.querySelector("cart-icon,cart-drawer,modal-opener")) {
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
    const links = new Set(document.querySelectorAll(HDR_LINK_Q));
    for (const scope of document.querySelectorAll(HDR_SCOPE)) {
      if (!isOwn(scope)) for (const el of scope.querySelectorAll(TRIG_REL)) links.add(el);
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
    } catch (e) { log(e); }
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
    } catch (e) { log(e); }
    if (evChanged) dispatchCartEvents(cart, n, {});

    const matchedInHdr = applyDomCount(n, txt);
    if (evChanged && window.setTimeout) {
      window.clearTimeout?.(driftTimer);
      window.clearTimeout?.(driftTimer2);
      driftTimer = window.setTimeout(() => { if (lastCnt === n) applyDomCount(n, txt); }, 250);
      driftTimer2 = window.setTimeout(() => { if (lastCnt === n) applyDomCount(n, txt); }, 700);
    }

    const needSectionSync = Boolean(doFetch) && ((prevCnt !== null && evChanged) || (n > 0 && !matchedInHdr));
    if (!needSectionSync) return;

    const secMap = new Map();
    const addSec = (secEl) => { if (secEl?.id?.startsWith("shopify-section-")) secMap.set(secEl.id.slice(16), secEl); };
    for (const el of document.querySelectorAll(`${SEC_ICON_Q},${COUNT_Q}`)) {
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

  patch();
  window.__icartG = { patch, closeAll, isCartEl, syncCount };
  window.__icartOnWidgetsReady?.();
})();
