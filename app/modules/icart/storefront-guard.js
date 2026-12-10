(() => {
  if (window.__icartG) return;
  const log = (e) => { window.__icartErr = e; };
  const DRAWER_Q = 'dialog[open],cart-drawer-component[open],cart-drawer[open],cart-drawer.active,cart-drawer.is-open,#cart-drawer[open],#CartDrawer.is-open,#CartDrawer.active,.cart-drawer.active,.cart-drawer.is-open,.drawer.active,.drawer.is-open,[class*="cart-drawer" i][open],[data-cart-drawer][open],[data-cart-drawer].is-open,[data-cart-drawer].active,[popover]:popover-open';

  const isCartEl = (el) => {
    if (!el || el.closest?.("#icart-root,.icart-full-cart-mount")) return false;
    const host = el.getRootNode?.()?.host;
    if (host && isCartEl(host)) return true;
    const cls = typeof el.className === "string" ? el.className : "";
    return /cart|mini-cart|ajax-cart/i.test(`${el.tagName || ""} ${el.id || ""} ${cls}`) || Boolean(el.closest?.("cart-drawer-component,cart-drawer,#CartDrawer,#cart-drawer,.cart-drawer,[data-cart-drawer],mini-cart,ajax-cart,cart-popup"));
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
        if (/cart|drawer|mini-cart/i.test(String(name || "")) && !String(name).startsWith("icart-")) {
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

  let lastCnt = null, secSync = null;
  const isOwn = (el) => Boolean(el.closest?.("#icart-root,#icart-sticky-bubble,.icart-full-cart-mount"));
  const syncCount = (cart, boot, doFetch) => {
    if (!cart) return;
    const n = Math.max(0, Number(cart.item_count || 0)), txt = n > 99 ? "99+" : String(n);
    const evChanged = lastCnt !== n;
    lastCnt = n;
    try {
      const ss = window.sessionStorage?.getItem("cart-count"), p = ss ? JSON.parse(ss) : null;
      if (p && typeof p === "object" && Number(p.value) !== n) {
        window.sessionStorage.setItem("cart-count", JSON.stringify({ value: String(n), timestamp: Date.now() }));
      }
    } catch (e) { log(e); }
    if (evChanged) {
      try {
        document.dispatchEvent(new CustomEvent("cart:update", {
          bubbles: true,
          detail: { resource: cart, sourceId: "icart", data: { itemCount: n, source: "icart", sections: {} } },
        }));
        document.dispatchEvent(new CustomEvent("cart:updated", { bubbles: true, detail: { cart, itemCount: n, sourceId: "icart" } }));
      } catch (e) { log(e); }
    }
    for (const el of document.querySelectorAll("cart-icon,.header-actions__cart-icon,[ref='cartBubble'],.cart-bubble")) {
      if (isOwn(el)) continue;
      if (el.matches("cart-icon,.header-actions__cart-icon")) el.classList.toggle("header-actions__cart-icon--has-cart", n > 0);
      const bub = el.matches("[ref='cartBubble'],.cart-bubble") ? el : el.querySelector("[ref='cartBubble'],.cart-bubble");
      if (!bub || isOwn(bub)) continue;
      const cEl = bub.querySelector("[ref='cartBubbleCount'],.cart-bubble__text-count,.cart-bubble__text span[aria-hidden='true']");
      if (cEl) cEl.textContent = n > 0 ? txt : "";
      const srEl = bub.querySelector(".visually-hidden");
      if (srEl) srEl.textContent = `${n} ${n === 1 ? "item" : "items"}`;
      bub.classList.toggle("visually-hidden", n === 0);
      bub.classList.toggle("hidden", n === 0);
      bub.style.display = n > 0 ? "" : "none";
    }
    for (const bub of document.querySelectorAll(".cart-count-bubble,[data-cart-count-bubble]")) {
      if (isOwn(bub)) continue;
      const vis = bub.querySelector('span[aria-hidden="true"]');
      if (vis) vis.textContent = n > 99 ? "" : String(n);
      else if (!bub.children.length) bub.textContent = txt;
      const sr = bub.querySelector(".visually-hidden");
      if (sr) sr.textContent = `${n} items`;
      bub.classList.toggle("hidden", n === 0);
      bub.style.display = n > 0 ? "" : "none";
    }
    const dawnIcon = document.getElementById("cart-icon-bubble");
    if (dawnIcon && !dawnIcon.querySelector(".cart-count-bubble") && n > 0 && secSync !== n && doFetch) {
      secSync = n;
      doFetch(`${boot?.cartUrl || "/cart"}?sections=cart-icon-bubble`)
        .then((r) => (r.ok ? r.json() : null))
        .then((sec) => {
          const h = sec?.["cart-icon-bubble"];
          if (!h) return;
          const fresh = new DOMParser().parseFromString(h, "text/html").getElementById("cart-icon-bubble"), cur = document.getElementById("cart-icon-bubble");
          if (cur && fresh) cur.innerHTML = fresh.innerHTML;
        })
        .catch(() => 0);
    }
    for (const el of document.querySelectorAll('[data-cart-count],[data-cart-render="item_count"],.cart-count,.cart__count,#CartCount,.header__cart-count,.site-header__cart-count,.cart-link__bubble-num,.js-cart-count')) {
      if (isOwn(el) || el.closest(".cart-bubble,.cart-count-bubble")) continue;
      if (el.hasAttribute("data-cart-count")) el.setAttribute("data-cart-count", String(n));
      if (el.querySelector("svg")) continue;
      const tgt = el.querySelector('span[aria-hidden="true"],[data-cart-count]') || (!el.children.length ? el : null);
      if (tgt) tgt.textContent = String(n);
    }
  };

  patch();
  window.__icartG = { patch, closeAll, isCartEl, syncCount };
  window.__icartOnWidgetsReady?.();
})();
