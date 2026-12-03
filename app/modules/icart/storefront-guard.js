(() => {
  if (window.__icartG) return;
  const log = (e) => { window.__icartErr = e; };
  const DRAWER_Q = 'dialog[open],cart-drawer-component[open],cart-drawer[open],#cart-drawer[open],#CartDrawer.is-open,.cart-drawer.active,.drawer.active,[class*="cart-drawer" i][open],[popover]:popover-open';

  const isCartEl = (el) => {
    if (!el || el.closest?.("#icart-root,.icart-full-cart-mount")) return false;
    const host = el.getRootNode?.()?.host;
    if (host && isCartEl(host)) return true;
    const cls = typeof el.className === "string" ? el.className : "";
    return /cart/i.test(`${el.tagName || ""} ${el.id || ""} ${cls}`) || Boolean(el.closest?.("cart-drawer-component,cart-drawer,#CartDrawer,#cart-drawer,.cart-drawer,[data-cart-drawer]"));
  };

  const shouldBlock = (el) => (window.__icartIsOn ? window.__icartIsOn() : document.documentElement.classList.contains("icart-active")) && isCartEl(el);

  const closeEl = (el) => {
    try { el.close?.(); el.hidePopover?.(); el.removeAttribute?.("open"); el.classList?.remove("active", "is-open", "open"); } catch (e) { log(e); }
  };

  const closeAll = () => {
    for (const el of document.querySelectorAll(DRAWER_Q)) if (isCartEl(el)) closeEl(el);
    for (const h of document.querySelectorAll("cart-drawer-component,cart-drawer")) {
      for (const el of h.shadowRoot?.querySelectorAll(DRAWER_Q) || []) closeEl(el);
    }
    document.body?.classList.remove("overflow-hidden");
    document.documentElement.classList.remove("overflow-hidden");
  };

  const patch = () => {
    if (!document.getElementById("icart-guard-css")) {
      const st = document.createElement("style");
      st.id = "icart-guard-css";
      st.textContent = 'html.icart-active:not(#_) :is(cart-drawer-component :is(dialog,dialog-component,[role="dialog"],.cart-drawer__dialog,.cart-drawer__inner,.theme-drawer__dialog,.drawer__inner,.drawer__overlay),cart-drawer:not(#icart-root),.cart-drawer:not(.icart-drawer),#cart-drawer,#CartDrawer,.drawer--cart,dialog[id*="cart" i],dialog[class*="cart" i],.cart-drawer__dialog,dialog.theme-drawer__dialog,#cart-notification,cart-notification,mini-cart),html.icart-active:not(#_) dialog[id*="cart" i]::backdrop,html.icart-active:not(#_) cart-drawer-component dialog::backdrop{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;width:0!important;height:0!important;overflow:hidden!important}@media(max-width:767px){.icart-sticky-bubble.is-d-desktop{display:none!important}}@media(min-width:768px){.icart-sticky-bubble.is-d-mobile{display:none!important}}';
      document.head.appendChild(st);
    }
    const P = window.HTMLDialogElement?.prototype;
    if (P && !P.__icartPatched) {
      P.__icartPatched = true;
      for (const m of ["showModal", "show"]) {
        const orig = P[m];
        P[m] = function () {
          if (shouldBlock(this)) return this.removeAttribute("open");
          return orig.apply(this, arguments);
        };
      }
      const od = Object.getOwnPropertyDescriptor(P, "open");
      if (od?.set && od.configurable) {
        Object.defineProperty(P, "open", {
          ...od,
          set(v) {
            if (v && shouldBlock(this)) { this.removeAttribute("open"); return; }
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
        if (shouldBlock(this)) return;
        return orig.apply(this, arguments);
      };
    }
    const patchCE = (tag) => {
      const wrap = (C) => {
        const pt = C?.prototype;
        if (!pt || pt.__icartCE) return;
        pt.__icartCE = true;
        for (const m of ["open", "show", "showDialog"]) {
          const orig = pt[m];
          if (typeof orig === "function") {
            pt[m] = function () {
              if (shouldBlock(this)) { closeAll(); return; }
              return orig.apply(this, arguments);
            };
          }
        }
      };
      wrap(window.customElements?.get(tag));
      window.customElements?.whenDefined(tag).then(() => wrap(window.customElements.get(tag))).catch(() => 0);
    };
    for (const tag of ["cart-drawer-component", "cart-drawer", "cart-notification"]) patchCE(tag);

    if (window.MutationObserver && !window.__icartMo) {
      const mo = new window.MutationObserver((ms) => {
        for (const m of ms) {
          const el = m.target;
          if (el instanceof Element && shouldBlock(el) && (el.hasAttribute("open") || /\b(active|is-open|open)\b/.test(typeof el.className === "string" ? el.className : ""))) closeEl(el);
        }
      });
      mo.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open", "class"] });
      window.__icartMo = mo;
    }
  };

  const party = (ev, host) => {
    if (!ev || !host?.animate) return;
    const ids = (ev.unlocked || []).map((u) => String(u.id));
    let seen = [];
    try { seen = JSON.parse(window.sessionStorage.getItem("icart_party") || "[]"); } catch { seen = []; }
    const fresh = ids.some((id) => !seen.includes(id));
    try { window.sessionStorage.setItem("icart_party", JSON.stringify(ids)); } catch (e) { log(e); }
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
        document.dispatchEvent(new CustomEvent("cart:updated", { bubbles: true, detail: { cart, itemCount: n } }));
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

  const payIco3 = (k) => {
    const S = (w, b) => `<svg width="${w}" viewBox="0 0 ${w} 18">${b}</svg>`, P = (c, d) => `<path fill="${c}" d="${d}"/>`;
    if (k.includes("apple")) return S(40, P("#111", "M8.8 4.4c.5-.6.9-1.5.8-2.4-.8 0-1.7.5-2.3 1.2-.5.6-.9 1.5-.8 2.4.9.1 1.8-.5 2.3-1.2Zm1.9 5.9c0-1.6 1.3-2.3 1.3-2.4-.7-1-1.9-1.2-2.3-1.2-.9-.1-1.9.6-2.4.6-.5 0-1.3-.6-2.1-.6-1.1 0-2 .6-2.6 1.6-1.1 1.9-.3 4.8.8 6.4.5.8 1.2 1.6 2 1.6.8 0 1.1-.5 2.1-.5 1 0 1.3.5 2.1.5.9 0 1.4-.8 2-1.6.6-.9.9-1.8.9-1.8 0 0-1.8-.7-1.8-2.6Z") + '<text x="15" y="13" fill="#111" font-size="9.5">Pay</text>');
    if (k.includes("google") || k.includes("g pay")) return S(40, P("#4285F4", "M13.6 9.2v-1H9.1v2h2.5c-.2.6-.5 1.1-1 1.4v1.2h1.6c1-.9 1.4-2.2 1.4-3.6Z") + P("#34A853", "M9.1 13.7c1.3 0 2.3-.4 3.1-1.1l-1.5-1.2c-.4.3-1 .5-1.6.5-1.2 0-2.3-.8-2.7-2H4.8v1.2c.8 1.5 2.4 2.6 4.3 2.6Z") + P("#FBBC05", "M6.4 9.9a2.7 2.7 0 0 1 0-1.8V6.9H4.8a4.5 4.5 0 0 0 0 4.2z") + P("#EA4335", "M9.1 6.1c.7 0 1.3.2 1.8.7l1.4-1.4A4.5 4.5 0 0 0 4.8 6.9l1.6 1.2c.4-1.2 1.5-2 2.7-2Z") + '<text x="16" y="12.6" fill="#5F6368" font-size="9.2">Pay</text>');
    if (k.includes("meta")) return S(44, '<path fill="none" stroke="#0064E0" stroke-width="1.8" d="M4 11.8c0-2.7 1.6-5.3 3.4-5.3 1.4 0 2.3 1.3 3.3 3.2 1-1.9 1.9-3.2 3.3-3.2 1.8 0 3.4 2.6 3.4 5.3 0 1.4-.7 2.2-1.7 2.2-1.1 0-2-1-3-2.9l-.6-1-.6 1c-1 1.9-1.9 2.9-3 2.9-1 0-1.7-.8-1.7-2.2Z"/><text x="21" y="12.6" fill="#1C2B33" font-size="9">Pay</text>');
    return "";
  };

  patch();
  window.__icartG = { patch, closeAll, isCartEl, syncCount };
  window.__icartParty = party;
  window.__icartPay = payIco3;
})();
