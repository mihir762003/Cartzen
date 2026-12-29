(() => {
  if (window.__icartG?.patch) return;
  const log = (e) => { window.__icartErr = e; };
  const DRAWER_Q = 'dialog[open],cart-drawer-component[open],cart-drawer[open],cart-drawer.active,cart-drawer.is-open,#cart-drawer[open],#CartDrawer.is-open,#CartDrawer.active,.cart-drawer.active,.cart-drawer.is-open,.drawer.active,.drawer.is-open,[class*="cart-drawer" i][open],[data-cart-drawer][open],[data-cart-drawer].is-open,[data-cart-drawer].active,[popover]:popover-open';

  const isCartEl = (el) => {
    // Never treat the page itself or Cartzen's own nodes as a theme drawer ("icart-drawer-open" on <html> matches cart + open).
    if (!el || el === document.documentElement || el === document.body || el.closest?.("#icart-root,#icart-sticky-bubble,.icart-full-cart-mount")) return false;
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
    // hidePopover() throws on non-popover elements, which would skip the class cleanup below.
    try { el.close?.(); if (el.matches?.("[popover]:popover-open")) el.hidePopover(); el.removeAttribute?.("open"); el.classList?.remove("active", "is-open", "is-active", "is-visible", "open", "opened"); } catch (e) { log(e); }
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

  const inspectUpdateBody = (body) => {
    if (!body) return true;
    if (typeof body === "string") {
      const trimmed = body.trim();
      if (trimmed.startsWith("{")) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === "object") return "updates" in parsed;
        } catch {
          return true;
        }
      }
      return /(?:^|&)updates(?:\[|%5B|=)/i.test(trimmed);
    }
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      for (const k of body.keys()) {
        if (String(k).startsWith("updates")) return true;
      }
      return false;
    }
    if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
      for (const k of body.keys()) {
        if (String(k).startsWith("updates")) return true;
      }
      return false;
    }
    return true;
  };

  const earlyNet = (window.__icartEarlyNet = window.__icartEarlyNet || []);
  const emitNet = (url, meta) => {
    if (!/\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url)) return;
    if (typeof window.__icartOnNet === "function") window.__icartOnNet(url, meta);
    else earlyNet.push({ url, meta });
  };
  const emitFail = (url) => {
    window.__icartLastFailedAt = Date.now();
    window.__icartOnNetFail?.(url);
  };

  const patch = () => {
    if (!window.__icartFetchHooked && typeof window.fetch === "function") {
      window.__icartFetchHooked = true;
      const baseFetch = window.fetch;
      window.__icartOrigFetch = baseFetch;
      window.fetch = function (input, init) {
        const url = typeof input === "string" ? input : input?.url || String(input || "");
        const isCartApi = /\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url);
        const hasQtyUpdate = isCartApi && url.includes("/cart/update") ? inspectUpdateBody(init?.body) : true;
        if (isCartApi) window.__icartOnNetStart?.(url);
        const p = baseFetch.apply(this, arguments);
        if (isCartApi) {
          p.then((res) => {
            if (res?.ok) emitNet(url, { hasQtyUpdate });
            else emitFail(url);
          }).catch(() => emitFail(url)).finally(() => window.__icartOnNetEnd?.(url));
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
      XHR.send = function (body) {
        const url = this.__icartUrl || "";
        const isCartApi = /\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url);
        if (isCartApi) {
          const hasQtyUpdate = url.includes("/cart/update") ? inspectUpdateBody(body) : true;
          window.__icartOnNetStart?.(url);
          this.addEventListener("loadend", () => {
            if (this.status >= 200 && this.status < 300) emitNet(url, { hasQtyUpdate });
            else emitFail(url);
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
          if (el instanceof Element && shouldBlock(el) && (el.hasAttribute("open") || /(^|\s)(active|is-open|open)(\s|$)/.test(typeof el.className === "string" ? el.className : ""))) {
            closeEl(el);
            window.__icartOnBlockedDrawer?.();
          }
        }
      });
      mo.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open", "class"] });
      window.__icartMo = mo;
    }
  };

  patch();
  window.__icartG = { patch, closeAll, isCartEl, syncCount: (...a) => window.__icartSyncCount?.(...a) };
  window.__icartOnWidgetsReady?.();
})();
