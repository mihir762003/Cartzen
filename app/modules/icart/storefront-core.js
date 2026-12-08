(() => {
  if (window.__icartBoot) return;
  window.__icartBoot = true;

  const S = { boot: null, cart: null, open: false, syncing: false, code: "", terms: false, sel: {}, cmp: {}, hnd: {}, tick: null, upIdx: 0, upTicks: 0, upOpen: false };
  const logErr = (e) => { window.__icartErr = e; };
  const json = (t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
  const H = () => window.__icartH;
  const gid = (v) => H()?.gid(v) ?? String(v ?? "");
  const money = (cents, cObj) => H()?.moneyFmt(S.boot, cents, cObj || S.cart) ?? `$${(Number(cents || 0) / 100).toFixed(2)}`;
  const overlayTmpl = (cfg) => (cfg ? cfg.slideDrawer || cfg.popupCart || null : null);
  const isActive = () => Boolean(S.boot && overlayTmpl(S.boot.config) && S.boot.interceptCartIcon !== false && !window.Shopify?.designMode);
  window.__icartIsOn = () => isActive() || S.open;

  const origFetch = window.fetch;
  const closeThemeDrawers = () => window.__icartG?.closeAll();
  const patchNativeDialog = () => window.__icartG?.patch();
  const syncThemeCount = (cart) => window.__icartG?.syncCount?.(cart, S.boot, origFetch);
  const api = (url, body) =>
    origFetch(url + ".js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  async function syncGifts(cart, ev) {
    if (!ev || S.syncing || !S.boot) return false;
    const have = new Set((cart.items || []).map((i) => String(i.variant_id)));
    const toAdd = ev.addG.filter((id) => !have.has(id)), toRem = ev.remG.filter((id) => have.has(id));
    if (!toAdd.length && !toRem.length) return false;
    S.syncing = true;
    try {
      for (const id of toAdd) await api(S.boot.cartAddUrl || "/cart/add", { items: [{ id: Number(id) || id, quantity: 1, properties: { _icart_gift: "true" } }] });
      if (toRem.length) await api(S.boot.cartUpdateUrl || "/cart/update", { updates: Object.fromEntries(toRem.map((id) => [id, 0])) });
      return true;
    } catch (e) { logErr(e); return false; }
    finally { S.syncing = false; }
  }

  const fetchCart = () => origFetch((S.boot.cartUrl || "/cart") + ".js", { headers: { Accept: "application/json" } });

  async function refresh(doRender = true) {
    if (!S.boot) return;
    try {
      const res = await fetchCart();
      if (!res.ok) return;
      S.cart = await res.json();
      const tmpl = overlayTmpl(S.boot.config) || S.boot.config?.fullCart;
      const pb = tmpl?.widgets?.find((w) => w.widgetType === "PROGRESS_BAR" && w.enabled !== false);
      if (pb && H() && (await syncGifts(S.cart, H().evalProgress(S.boot, S.cart, pb.config || {})))) {
        const r2 = await fetchCart();
        if (r2.ok) S.cart = await r2.json();
      }
      const adW = tmpl?.widgets?.find((w) => w.widgetType === "CHECKOUT_ADDONS" && w.enabled !== false);
      const pVid = adW?.config?.protectionVariantId ? gid(adW.config.protectionVariantId) : "";
      const pItem = (S.cart.items || []).find((i) => (pVid && String(i.variant_id) === pVid) || i.properties?._icart_protection === "true");
      if ((S.cart.attributes?._icart_protection === "yes" || pItem) && !S.syncing) {
        S.syncing = true;
        try {
          const upd = { attributes: { _icart_protection: "no" } };
          if (pItem) upd.updates = { [String(pItem.key || pItem.variant_id)]: 0 };
          await api(S.boot.cartUpdateUrl || "/cart/update", upd);
          const r3 = await fetchCart();
          if (r3.ok) S.cart = await r3.json();
        } catch (e) { logErr(e); }
        finally { S.syncing = false; }
      }
      window.__icartCmp?.(S, origFetch, renderAll);
      if (doRender) renderAll();
    } catch (e) { logErr(e); }
  }

  function syncActiveClass(ov) {
    const on = Boolean(ov && S.boot?.interceptCartIcon !== false && !window.Shopify?.designMode);
    document.documentElement.classList.toggle("icart-active", on);
    if (on || S.open) closeThemeDrawers();
  }

  function renderAll() {
    if (!S.boot?.config || !window.__icartRenderHtml || !H()) return;
    const h = H(), ov = overlayTmpl(S.boot.config), fl = S.boot.config.fullCart || ov;
    syncActiveClass(ov);
    h.applyCss(S.boot.config, ov || fl);
    const buildCtx = (tmpl) => {
      const cart = S.cart || { items: [], item_count: 0, total_price: 0 };
      const pbW = tmpl?.widgets?.find((w) => w.widgetType === "PROGRESS_BAR" && w.enabled !== false);
      return { cart, pbEv: pbW ? h.evalProgress(S.boot, cart, pbW.config || {}) : null, fx: h.fxRate(S.boot, cart), code: S.code, terms: S.terms, sel: S.sel, cmp: S.cmp, money: (c) => money(c, cart), timerStr: h.timerFmt, trig: S.boot?.config?.triggeredDiscounts || [], upIdx: S.upIdx, upOpen: S.upOpen };
    };
    const root = document.getElementById("icart-root");
    if (root && ov) {
      const ctx = buildCtx(ov), d = h.designOf(ov);
      const wasOpen = root.classList.contains("is-open");
      let drw = root.querySelector(".icart-drawer");
      if (!drw) {
        root.className = "icart-root";
        root.innerHTML = '<div class="icart-backdrop" data-icart-close="true"></div><div class="icart-drawer" role="dialog" aria-label="Shopping Cart"></div>';
        drw = root.querySelector(".icart-drawer");
      }
      drw.className = `icart-drawer${ov.cartMode === "POPUP_CART" ? " is-popup" : ""}${d.mMode === "compact" ? " is-mcompact" : ""}`;
      drw.setAttribute("style", h.vars(d));
      drw.innerHTML = window.__icartRenderHtml(ov, false, ctx);
      root.setAttribute("aria-hidden", S.open ? "false" : "true");
      document.documentElement.classList.toggle("icart-drawer-open", S.open);
      if (S.open && !wasOpen) { void drw.offsetWidth; window.requestAnimationFrame(() => { if (S.open) root.classList.add("is-open"); }); }
      else root.classList.toggle("is-open", S.open);
      if (S.open) window.__icartParty?.(ctx.pbEv, drw);
    }
    if (ov) h.renderBubble(ov, S.cart, S.open);
    syncThemeCount(S.cart);
    for (const m of document.querySelectorAll('[data-icart-full-cart="true"]')) {
      if (fl) {
        const ctx = buildCtx(fl);
        m.innerHTML = `<div class="icart-full-surface" style="${h.vars(h.designOf(fl))}">${window.__icartRenderHtml(fl, true, ctx)}</div>`;
        window.__icartParty?.(ctx.pbEv, m.querySelector(".icart-full-surface"));
      }
    }
  }

  window.__icartOnWidgetsReady = () => {
    if (S.cart) renderAll();
    else void refresh(true);
  };

  const CART_TRIGGERS =
    'a[href="/cart"],a[href*="/cart?"],a[href$="/cart"],#cart-icon-bubble,.header__icon--cart,.header-actions__cart-icon,[data-cart-drawer-trigger],[data-testid*="cart" i],[data-action="open-cart"],[aria-controls*="CartDrawer" i],[aria-controls*="cart-drawer" i],cart-drawer-component button,cart-drawer-component summary,cart-drawer-component [role="button"],cart-icon button,cart-icon a,header button[aria-label*="cart" i]:not([name="add"]),.site-header__cart,.cart-link';

  const moveSlider = (next) => {
    for (const vp of document.querySelectorAll("[data-icart-slider]")) {
      const cnt = Number(vp.getAttribute("data-icart-slider") || 0), trk = vp.querySelector(".ic-up-trk");
      if (cnt < 2 || !trk) continue;
      const step = window.innerWidth <= 420 ? 100 : 45, wrap = next >= cnt && S.upIdx === cnt - 1;
      S.upIdx = ((next % cnt) + cnt) % cnt;
      S.upTicks = 0;
      trk.style.transition = "transform .35s ease";
      trk.style.transform = `translateX(-${(wrap ? cnt : S.upIdx) * step}%)`;
      if (wrap) window.setTimeout(() => { trk.style.transition = "none"; trk.style.transform = "translateX(0%)"; }, 360);
      vp.parentElement?.querySelectorAll(".ic-up-dot").forEach((d, i) => d.classList.toggle("ok", i === S.upIdx));
    }
  };

  function bind() {
    window.addEventListener("click", (ev) => {
      const path = ev.composedPath?.() || [], t = path.find((n) => n instanceof Element) || ev.target;
      if (!(t instanceof Element)) return;
      if (t.closest("[data-icart-close]")) {
        ev.preventDefault(); S.open = false;
        document.documentElement.classList.remove("icart-drawer-open");
        const root = document.getElementById("icart-root");
        if (root) { root.classList.remove("is-open"); root.setAttribute("aria-hidden", "true"); }
        const ov = overlayTmpl(S.boot?.config);
        if (ov) H()?.renderBubble(ov, S.cart, false);
        return;
      }
      if (t.closest("#icart-sticky-bubble")) { ev.preventDefault(); void refresh(true).then(() => { S.open = true; renderAll(); }); return; }
      const acc = t.closest("[data-icart-up-toggle]");
      if (acc) { ev.preventDefault(); S.upOpen = !S.upOpen; S.upTicks = 0; const box = acc.closest(".ic-up"); if (box) { box.classList.toggle("is-open", S.upOpen); acc.setAttribute("aria-expanded", String(S.upOpen)); } return; }
      const dt = t.closest("[data-icart-slide-to]");
      if (dt) { ev.preventDefault(); return moveSlider(Number(dt.getAttribute("data-icart-slide-to") || 0)); }
      const q = t.closest("[data-icart-qty]");
      if (q) { ev.preventDefault(); void api(S.boot.cartChangeUrl || "/cart/change", { line: Number(q.getAttribute("data-icart-line")), quantity: Number(q.getAttribute("data-icart-qty")) }).then(() => refresh(true)); return; }
      const add = t.closest("[data-icart-add-variant]");
      if (add) { ev.preventDefault(); const id = add.getAttribute("data-icart-add-variant"); if (id) void api(S.boot.cartAddUrl || "/cart/add", { items: [{ id: Number(id) || id, quantity: 1 }] }).then((r) => { if (!r?.ok) { add.setAttribute("disabled", "true"); add.textContent = "Sold out"; return; } return refresh(true); }); return; }
      const db = t.closest("[data-icart-discount-apply]");
      if (db) { ev.preventDefault(); S.code = db.closest(".icart-w-discount")?.querySelector("[data-icart-discount-input]")?.value.trim() || ""; return renderAll(); }
      if (t.closest("[data-icart-discount-clear]")) { ev.preventDefault(); S.code = ""; return renderAll(); }
      if (t.closest("[data-icart-checkout]")) { ev.preventDefault(); window.location.href = S.code.trim() ? `/checkout?discount=${encodeURIComponent(S.code.trim())}` : "/checkout"; return; }
      if (isActive() && !t.closest('#icart-root,.icart-full-cart-mount,form[action*="/cart/add"],[name="add"]')) {
        const lk = t.closest(CART_TRIGGERS) || t.closest("cart-icon")?.closest("a,button") || path.find((n) => n instanceof Element && n.matches?.(CART_TRIGGERS));
        if (lk && !lk.closest("dialog,.cart-drawer__dialog")) {
          ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); closeThemeDrawers();
          void refresh(true).then(() => { S.open = true; closeThemeDrawers(); renderAll(); });
        }
      }
    }, true);

    document.addEventListener("change", (ev) => {
      const t = ev.target;
      if (!(t instanceof Element) || !S.boot) return;
      if (t.matches("[data-icart-upsell-prod]")) {
        const pid = t.getAttribute("data-icart-upsell-prod");
        if (pid) { S.sel[pid] = t.value; t.closest(".icart-upsell-card")?.querySelector("[data-icart-add-variant]")?.setAttribute("data-icart-add-variant", gid(t.value)); }
      } else if (t.matches("[data-icart-terms]")) { S.terms = Boolean(t.checked); renderAll(); }
      else if (t.matches("[data-icart-note]")) void api(S.boot.cartUpdateUrl || "/cart/update", { note: t.value });
      else if (t.matches("[data-icart-sub]")) void api(S.boot.cartUpdateUrl || "/cart/update", { attributes: { _icart_subscribe: t.checked ? "yes" : "no" } }).then(() => refresh(true));
    });

    window.fetch = function (input) {
      const url = typeof input === "string" ? input : input?.url || String(input || ""), p = origFetch.apply(this, arguments);
      if (S.boot && /\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url)) {
        const isAdd = url.includes("/cart/add");
        p.then((res) => {
          if (!res?.ok) return;
          if (isAdd) {
            const ov = overlayTmpl(S.boot.config); closeThemeDrawers();
            window.requestAnimationFrame(closeThemeDrawers);
            void refresh(true).then(() => { if (ov && H()?.designOf(ov).autoOpen && !S.syncing) { S.open = true; closeThemeDrawers(); renderAll(); } });
          } else void refresh(true);
        }).catch(() => 0);
      }
      return p;
    };

    window.addEventListener("pageshow", () => { if (S.boot) void refresh(true); });
    window.addEventListener("load", () => { if (S.cart) syncThemeCount(S.cart); });

    if (!S.tick) {
      S.tick = window.setInterval(() => {
        if (!H()) return;
        for (const el of document.querySelectorAll("[data-icart-timer-mins]")) {
          const tpl = el.getAttribute("data-icart-timer-tpl") || "Your products are reserved for {TIMER} minutes!";
          el.textContent = tpl.replace(/\{\{time\}\}|\{TIMER\}/g, H().timerFmt(el.getAttribute("data-icart-timer-mins")));
        }
        const vp = document.querySelector("[data-icart-slider]");
        if (vp && S.open && S.upOpen) {
          const autoSec = Number(vp.getAttribute("data-icart-auto") || 0), cnt = Number(vp.getAttribute("data-icart-slider") || 0);
          const paused = vp.matches(":hover") || vp.querySelector("select:focus");
          if (autoSec > 0 && cnt > 1 && !paused) {
            S.upTicks = (S.upTicks || 0) + 1;
            if (S.upTicks >= autoSec) moveSlider(S.upIdx + 1);
          }
        }
      }, 1000);
    }
  }

  const readBoot = () => {
    const el = document.getElementById("icart-storefront-data") || document.querySelector('[data-icart-section-data="true"]');
    return el ? json(el.textContent) : null;
  };

  function init() {
    try {
      const boot = readBoot();
      if (!boot?.config) return;
      S.boot = boot;
      Object.assign(S.cmp, boot.compareAt || {});
      patchNativeDialog();
      syncActiveClass(overlayTmpl(boot.config));
      bind();
      void refresh(true);
      window.setTimeout(() => { if (S.cart) syncThemeCount(S.cart); }, 400);
    } catch (e) { logErr(e); }
  }

  if (window.Shopify?.designMode) window.requestAnimationFrame(init);
  else if (readBoot()) init();
  else if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();

  document.addEventListener("shopify:section:load", () => {
    const boot = readBoot();
    if (boot?.config) { S.boot = boot; void refresh(true); }
  });
})();
