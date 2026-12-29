(() => {
  if (window.__icartBoot) {
    window.__icartReinit?.();
    return;
  }
  window.__icartBoot = true;

  const S = { boot: null, cart: null, open: false, syncing: false, busy: 0, giftsChecked: false, refreshing: null, pendingRefresh: false, refreshSeq: 0, mutQ: Promise.resolve(), code: "", codeBad: "", discOpen: null, terms: false, addonErr: "", sel: {}, cmp: {}, hnd: {}, variants: {}, recs: {}, tick: null, closeTimer: null, upIdx: 0, upTicks: 0, sliderPausedUntil: 0, err: "", errTimer: null, noteTimer: null, opener: null, checkingOut: false, upOpen: null, lastUserIntentAt: 0, lastInternalUpdateAt: 0, lastFailedNetAt: 0, lastAddHandledAt: 0, unloading: false, perfObs: false, trackedRewards: {}, soldOutGifts: {}, declinedGifts: {}, soldOutUpsells: {} };
  const logErr = (e) => { window.__icartErr = e; };
  const json = (t) => { try { return t ? JSON.parse(t) : null; } catch { return null; } };
  const H = () => window.__icartH;
  const gid = (v) => H()?.gid(v) ?? String(v ?? "");
  const money = (cents, cObj) => H()?.moneyFmt(S.boot, cents, cObj || S.cart) ?? (Number(cents || 0) / 100).toFixed(2);
  const overlayTmpl = (cfg) => (cfg ? cfg.slideDrawer || cfg.popupCart || null : null);
  const isActive = () => Boolean(S.boot && overlayTmpl(S.boot.config) && S.boot.interceptCartIcon !== false && !window.Shopify?.designMode);
  window.__icartIsOn = () => isActive() || S.open;
  const track = (eventType, extra) => {
    try {
      if (!S.boot || window.Shopify?.designMode || !window.fetch) return;
      const tmpl = overlayTmpl(S.boot.config) || S.boot.config?.fullCart;
      const trackUrl = S.boot.trackUrl || "/apps/cartzen/track";
      const payload = { ...(extra || {}) };
      const useBeacon = Boolean(payload.beacon);
      delete payload.beacon;
      const body = JSON.stringify({
        eventType,
        templateId: tmpl?.id || null,
        ...payload,
      });
      if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        try {
          if (navigator.sendBeacon(trackUrl, new Blob([body], { type: "application/json" }))) return;
        } catch (be) { logErr(be); }
      }
      void (window.__icartOrigFetch || window.fetch)(trackUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        keepalive: true,
        body,
      }).catch(() => 0);
    } catch (e) {
      logErr(e);
    }
  };
  // Cart markup is rebuilt with innerHTML, so carry over scroll position, focus and half-typed text.
  const focusSelector = (el) => {
    const attrs = [...el.attributes]
      .filter((a) => a.name.startsWith("data-icart-") && a.name !== "data-icart-qty" && a.name !== "data-icart-line" && !(a.name === "data-icart-add-variant" && el.hasAttribute("data-icart-upsell-prod")))
      .map((a) => `[${a.name}="${a.value.replace(/["\\]/g, "\\$&")}"]`);
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean) : [];
    if (!attrs.length && !cls.length) return "";
    return `${el.tagName.toLowerCase()}${cls.map((c) => `.${c}`).join("")}${attrs.join("")}`;
  };
  const DRAFT_Q = "[data-icart-note],[data-icart-discount-input]";
  const swapHtml = (host, html) => {
    const top = host.querySelector(".icart-scroll-body")?.scrollTop || 0, hostTop = host.scrollTop || 0;
    const act = document.activeElement;
    const hadFocus = Boolean(act && act !== host && host.contains?.(act));
    const sel = hadFocus && act.attributes ? focusSelector(act) : "";
    const caret = hadFocus && typeof act.selectionStart === "number" ? [act.selectionStart, act.selectionEnd] : null;
    const drafts = [...(host.querySelectorAll?.(DRAFT_Q) || [])].filter((el) => el.value !== el.defaultValue).map((el) => [focusSelector(el), el.value]);
    host.innerHTML = html;
    for (const [q, value] of drafts) {
      const el = host.querySelector(q);
      if (el) el.value = value;
    }
    const body = host.querySelector(".icart-scroll-body");
    if (body && top) body.scrollTop = top;
    if (hostTop) host.scrollTop = hostTop;
    if (!hadFocus) return;
    let next = null;
    try { next = sel ? host.querySelector(sel) : null; } catch (e) { logErr(e); }
    if (next && !next.disabled) {
      next.focus({ preventScroll: true });
      if (caret && typeof next.setSelectionRange === "function") next.setSelectionRange(caret[0], caret[1]);
    } else if (host.classList?.contains("icart-drawer")) host.focus({ preventScroll: true });
  };
  const showError = (msg) => {
    S.err = msg;
    window.clearTimeout(S.errTimer);
    S.errTimer = window.setTimeout(() => { S.err = ""; renderAll(); }, 6000);
    renderAll();
  };
  const cartError = async (r, fallback) => {
    const body = await r?.json?.().catch(() => null);
    showError(body?.description || body?.message || fallback);
  };
  const saveNote = (note) => {
    window.clearTimeout(S.noteTimer);
    if (S.cart) S.cart.note = note;
    void api(S.boot.cartUpdateUrl || "/cart/update", { note }).catch(logErr);
  };
  const setCode = (code) => {
    S.code = code;
    try { window.sessionStorage.setItem("icart_code", code); } catch (e) { logErr(e); }
  };
  const timerCfg = () =>
    (overlayTmpl(S.boot?.config) || S.boot?.config?.fullCart)?.widgets?.find((w) => w.widgetType === "COUNTDOWN_TIMER" && w.enabled !== false)?.config;
  const restartTimer = () => {
    try { window.sessionStorage.removeItem("icart_timer_end"); } catch (e) { logErr(e); }
  };
  const restartTimerOnAdd = () => {
    const cfg = timerCfg();
    if (cfg && cfg.resetOnAdd !== false) restartTimer();
  };
  // Must run before anything formats the timer, which silently starts a new countdown once expired.
  const expireTimer = () => {
    if (!timerCfg()?.clearCartOnExpiry || !S.cart?.items?.length || window.Shopify?.designMode) return;
    let end = 0;
    try { end = Number(window.sessionStorage.getItem("icart_timer_end") || 0); } catch (e) { logErr(e); }
    if (!end || end > Date.now()) return;
    restartTimer();
    void enqueue(async () => {
      await api((S.boot.cartUpdateUrl || "/cart/update").replace(/update$/, "clear"), {});
      await refresh(true);
    });
  };
  const openDrawer = () => {
    const wasOpen = S.open;
    if (!wasOpen) S.opener = document.activeElement;
    S.open = true;
    closeThemeDrawers();
    if (!wasOpen) track("CART_OPEN");
  };

  const closeDrawer = () => {
    S.open = false;
    document.documentElement.classList.remove("icart-drawer-open");
    const root = document.getElementById("icart-root");
    if (root) {
      root.classList.remove("is-open");
      root.classList.add("is-closing");
      root.setAttribute("aria-hidden", "true");
      window.clearTimeout(S.closeTimer);
      S.closeTimer = window.setTimeout(() => {
        if (!S.open) {
          root.classList.remove("is-closing");
          root.hidden = true;
          root.style.display = "none";
        }
      }, 380);
    }
    const ov = overlayTmpl(S.boot?.config);
    if (ov) H()?.renderBubble(ov, S.cart, false);
    if (S.cart) syncThemeCount(S.cart);
    if (S.opener?.isConnected) S.opener.focus?.({ preventScroll: true });
    S.opener = null;
  };

  const syncLoading = () => {
    const on = S.busy > 0;
    document.querySelectorAll("#icart-root .icart-drawer, .icart-full-surface").forEach((el) => {
      el.classList.toggle("is-loading", on);
    });
  };
  const setBusy = (delta) => {
    S.busy = Math.max(0, S.busy + delta);
    syncLoading();
  };

  const rawFetch = () => window.__icartOrigFetch || window.fetch;
  const closeThemeDrawers = () => window.__icartG?.closeAll();
  const patchNativeDialog = () => window.__icartG?.patch();
  const syncThemeCount = (cart) => (window.__icartSyncCount || window.__icartG?.syncCount || H()?.syncCount)?.(cart, S.boot, rawFetch());
  const api = (url, body) => {
    if (String(url).includes("/cart/update")) S.lastInternalUpdateAt = Date.now();
    return rawFetch()(url + ".js", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  };

  const ensureMount = (hasOverlay) => {
    if (!hasOverlay || !document.body) return null;
    let root = document.getElementById("icart-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "icart-root";
      root.className = "icart-root";
      root.setAttribute("aria-hidden", S.open ? "false" : "true");
      if (!S.open) {
        root.hidden = true;
        root.style.display = "none";
      }
      document.body.appendChild(root);
    }
    if (!document.getElementById("icart-sticky-bubble")) {
      const bub = document.createElement("button");
      bub.type = "button";
      bub.id = "icart-sticky-bubble";
      bub.className = "icart-sticky-bubble";
      bub.setAttribute("aria-label", "Open Cart");
      bub.hidden = true;
      bub.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg><span id="icart-sticky-count" class="icart-sticky-count">0</span>';
      document.body.appendChild(bub);
    }
    return root;
  };

  const addonMeta = (tmpl) => {
    const adW = tmpl?.widgets?.find((w) => w.widgetType === "CHECKOUT_ADDONS" && w.enabled !== false);
    const adCfg = adW?.config || {};
    return { adW, adCfg, adVid: adCfg.productAddonVariantId ? gid(adCfg.productAddonVariantId) : "" };
  };
  const isAddonIt = (it, adVid) =>
    H()?.isAddon
      ? H().isAddon(it, adVid)
      : Boolean(it?.properties?._icart_addon === "true" || it?.properties?._icart_addon === true || (adVid && String(it.variant_id) === String(adVid)));

  async function syncAddon(cart, tmpl) {
    if (!cart || S.syncing || !S.boot) return false;
    const { adW, adCfg, adVid } = addonMeta(tmpl);
    const items = cart.items || [];
    const addonItems = items.filter((it) => isAddonIt(it, adVid));
    const paidItems = items.filter(
      (it) => !(it?.properties?._icart_gift === "true" || it?.properties?._icart_gift === true || isAddonIt(it, adVid)),
    );
    const wantOn = Boolean(paidItems.length > 0 && adW && adCfg.enableProductAddon && cart.attributes?._icart_addon === "yes");
    S.syncing = true;
    try {
      if (!wantOn) {
        if (!addonItems.length && cart.attributes?._icart_addon !== "yes") return false;
        const upd = { attributes: { _icart_addon: "no" } };
        if (addonItems.length) {
          upd.updates = {};
          for (const it of addonItems) upd.updates[String(it.key || it.variant_id)] = 0;
        }
        await api(S.boot.cartUpdateUrl || "/cart/update", upd);
        return true;
      }
      if (!adVid) return false;
      if (addonItems.length === 0) {
        const props = { _icart_addon: "true" };
        if (adCfg.includeAddonTracking !== false) props.Service = adCfg.productAddonTitle || "Priority Handling";
        const r = await api(S.boot.cartAddUrl || "/cart/add", { items: [{ id: Number(adVid) || adVid, quantity: 1, properties: props }] });
        if (!r?.ok) {
          const ej = await r?.json().catch(() => null);
          const why = ej?.description || ej?.message || "";
          if (typeof console !== "undefined") console.warn("[Cartzen] Add-on cart add failed:", r?.status, ej || why);
          S.addonErr = why
            ? `Add-on error: ${why}`
            : "Add-on item could not be added for checkout. Open Cartzen Admin -> Save changes to publish Priority Handling.";
          await api(S.boot.cartUpdateUrl || "/cart/update", { attributes: { _icart_addon: "no" } });
        }
        return true;
      }
      if (addonItems.length > 1 || Number(addonItems[0]?.quantity || 0) > 1) {
        const upd = { updates: { [String(addonItems[0].key || addonItems[0].variant_id)]: 1 } };
        for (let i = 1; i < addonItems.length; i++) upd.updates[String(addonItems[i].key || addonItems[i].variant_id)] = 0;
        await api(S.boot.cartUpdateUrl || "/cart/update", upd);
        return true;
      }
      return false;
    } catch (e) { logErr(e); return false; }
    finally { S.syncing = false; }
  }

  // Gifts wanted by the progress bar plus automatic free-gift offers.
  // Always returns { addG } so removing/disabling the progress bar cleans up orphaned gifts.
  const giftPlan = (cart, pb) => {
    if (S.boot?.config?.rewardsFunctionActive === false) return { addG: [] };
    const rules = (S.boot.config.triggeredDiscounts || []).filter((d) => d.status !== "DRAFT" && d.rewardType === "FREE_GIFT" && d.giftVariantId);
    if (!pb && !rules.length) return { addG: [] };
    const addG = pb ? [...(H().evalProgress(S.boot, cart, pb.config || {})?.addG || [])] : [];
    const paid = (cart.items || []).reduce((n, i) => {
      const p = i.properties || {};
      const free = p._icart_gift === "true" || p._icart_gift === true || p._icart_addon === "true" || p._icart_addon === true;
      return free ? n : n + Number(i.final_line_price || 0);
    }, 0);
    const fx = H().fxRate(S.boot, cart) || 1;
    for (const d of rules) {
      if (paid > 0 && paid >= Math.round(Number(d.triggerMinCents || 0) * fx)) addG.push(gid(d.giftVariantId));
    }
    return { addG };
  };

  async function syncGifts(cart, ev) {
    if (!ev || S.syncing || !S.boot) return false;
    const items = cart.items || [];
    const paidCount = items.filter((i) => !(i.properties?._icart_gift === "true" || i.properties?._icart_gift === true || i.properties?._icart_addon === "true" || i.properties?._icart_addon === true)).length;
    const haveGift = new Set(items.filter((i) => i.properties?._icart_gift === "true" || i.properties?._icart_gift === true).map((i) => String(i.variant_id)));
    const want = new Set(ev.addG);
    for (const declinedId of Object.keys(S.declinedGifts)) {
      if (!want.has(declinedId) || paidCount === 0) delete S.declinedGifts[declinedId];
    }
    const toAdd = [...want].filter((id) => !haveGift.has(id) && !S.soldOutGifts[String(id)] && !S.declinedGifts[String(id)]);
    const updates = {};
    for (const it of items) {
      const isGift = it.properties?._icart_gift === "true" || it.properties?._icart_gift === true;
      if (!isGift) continue;
      const key = String(it.key || it.variant_id);
      if (!want.has(String(it.variant_id))) updates[key] = 0;
      else if (Number(it.quantity || 0) > 1) updates[key] = 1;
    }
    const hasUpdates = Object.keys(updates).length > 0;
    if (!toAdd.length && !hasUpdates) return false;
    S.syncing = true;
    try {
      for (const id of toAdd) {
        const res = await api(S.boot.cartAddUrl || "/cart/add", { items: [{ id: Number(id) || id, quantity: 1, properties: { _icart_gift: "true" } }] });
        if (!res?.ok && (!res || res.status === 422 || res.status === 404 || res.status === 400)) {
          S.soldOutGifts[String(id)] = true;
        }
      }
      if (hasUpdates) await api(S.boot.cartUpdateUrl || "/cart/update", { updates });
      return true;
    } catch (e) { logErr(e); return false; }
    finally { S.syncing = false; }
  }

  const imgSrc = (x) => (typeof x === "string" ? x : x && typeof x === "object" ? x.src || x.url || null : null);
  const mapRecProd = (p) => {
    if (!p || !p.id || p.available === false) return null;
    const pImg = imgSrc(p.featured_image) || imgSrc(p.media?.[0]) || imgSrc(p.images?.[0]) || null;
    const vs = Array.isArray(p.variants) ? p.variants : [];
    return {
      shopifyProductId: `gid://shopify/Product/${p.id}`,
      title: String(p.title || ""),
      handle: String(p.handle || ""),
      imageUrl: pImg,
      priceCents: Number(p.price ?? p.price_min ?? 0),
      compareAtPriceCents: p.compare_at_price != null ? Number(p.compare_at_price) : null,
      _nativeFx: true,
      variants: vs.map((v) => ({
        id: `gid://shopify/ProductVariant/${v.id}`,
        title: String(v.title || "Default Title"),
        priceCents: Number(v.price ?? p.price ?? 0),
        compareAtPriceCents: v.compare_at_price != null ? Number(v.compare_at_price) : null,
        availableForSale: v.available !== false,
        imageUrl: imgSrc(v.featured_image) || pImg,
      })),
    };
  };
  const cartRecSourcePids = (cart) => {
    const items = Array.isArray(cart?.items) ? cart.items : [];
    const paid = items.filter((it) => !(it?.properties?._icart_gift === "true" || it?.properties?._icart_gift === true));
    const src = paid.length ? paid : items;
    const pids = [];
    for (const it of src) {
      const id = it?.product_id ? String(it.product_id) : "";
      if (id && !pids.includes(id)) pids.push(id);
      if (pids.length >= 3) break;
    }
    return pids;
  };
  const getRecProducts = (cart) => {
    const out = [];
    const seen = new Set();
    for (const pid of cartRecSourcePids(cart)) {
      for (const p of S.recs[pid]?.items || []) {
        if (!seen.has(p.shopifyProductId)) {
          seen.add(p.shopifyProductId);
          out.push(p);
        }
      }
    }
    return out;
  };
  function syncRecs(cart) {
    if (!S.boot?.config || S.boot.showUpsells === false) return;
    const tmpl = overlayTmpl(S.boot.config) || S.boot.config?.fullCart;
    const upW = tmpl?.widgets?.find((w) => w.widgetType === "PRODUCT_UPSELL" && w.enabled !== false);
    if (!upW || upW.config?.sourceMode === "manual") return;
    const pids = cartRecSourcePids(cart);
    if (!pids.length) return;
    const rootRaw = window.Shopify?.routes?.root || "/";
    const rootUrl = rootRaw.endsWith("/") ? rootRaw : `${rootRaw}/`;
    const limit = Math.max(4, Math.min(12, Number(upW.config?.maxItemsToShow || 4) + (cart?.items?.length || 0)));
    const missing = pids.filter((pid) => !S.recs[pid]);
    if (!missing.length) return;
    for (const pid of missing) {
      S.recs[pid] = { status: "loading", items: [] };
      const url = `${rootUrl}recommendations/products.json?product_id=${encodeURIComponent(pid)}&limit=${limit}&intent=related`;
      rawFetch()(url, { headers: { Accept: "application/json" } })
        .then((r) => (r?.ok ? r.json() : null))
        .then((data) => {
          const items = Array.isArray(data?.products) ? data.products.map(mapRecProd).filter(Boolean) : [];
          S.recs[pid] = { status: "done", items };
        })
        .catch(() => {
          S.recs[pid] = { status: "done", items: [] };
        })
        .finally(() => {
          if (!S.unloading) renderAll();
        });
    }
  }
  const fetchCart = () => rawFetch()((S.boot.cartUrl || "/cart") + ".js", { cache: "no-store", headers: { Accept: "application/json" } });
  const enqueue = (fn) => {
    setBusy(1);
    const run = () => {
      S.err = "";
      return Promise.resolve(fn()).catch((e) => { logErr(e); showError("Couldn't update your cart. Please check your connection and try again."); });
    };
    const p = S.mutQ.then(run, run);
    S.mutQ = p.catch(() => 0);
    return p.finally(() => setBusy(-1));
  };

  async function runRefresh(doRender = true, preCart = null) {
    if (!S.boot) return;
    const seq = ++S.refreshSeq;
    setBusy(1);
    try {
      let cart = preCart;
      if (!cart) {
        const res = await fetchCart();
        if (!res.ok || seq !== S.refreshSeq) return;
        cart = await res.json();
      }
      if (seq !== S.refreshSeq) return;
      S.cart = cart;
      const tmpl = overlayTmpl(S.boot.config) || S.boot.config?.fullCart;
      const pb = tmpl?.widgets?.find((w) => w.widgetType === "PROGRESS_BAR" && w.enabled !== false);
      if (H()) {
        S.giftsChecked = true;
        if (await syncGifts(S.cart, giftPlan(S.cart, pb))) {
          const r2 = await fetchCart();
          if (r2.ok && seq === S.refreshSeq) S.cart = await r2.json();
        }
        if (await syncAddon(S.cart, tmpl)) {
          const r3 = await fetchCart();
          if (r3.ok && seq === S.refreshSeq) S.cart = await r3.json();
        }
      }
      const adW = tmpl?.widgets?.find((w) => w.widgetType === "CHECKOUT_ADDONS" && w.enabled !== false);
      const pVid = adW?.config?.protectionVariantId ? gid(adW.config.protectionVariantId) : "";
      const pItem = (S.cart.items || []).find((i) => (pVid && String(i.variant_id) === pVid) || i.properties?._icart_protection === "true");
      if ((S.cart.attributes?._icart_protection === "yes" || pItem) && !S.syncing) {
        S.syncing = true;
        try {
          const upd = { attributes: { _icart_protection: "no" } };
          if (pItem) upd.updates = { [String(pItem.key || pItem.variant_id)]: 0 };
          const ur = await api(S.boot.cartUpdateUrl || "/cart/update", upd);
          if (ur?.ok) {
            const uCart = await ur.json().catch(() => null);
            if (uCart?.items && seq === S.refreshSeq) S.cart = uCart;
          }
        } catch (e) { logErr(e); }
        finally { S.syncing = false; }
      }
      window.__icartCmp?.(S, rawFetch(), renderAll);
      syncRecs(S.cart);
      if (doRender && seq === S.refreshSeq) renderAll();
    } catch (e) { logErr(e); }
    finally { setBusy(-1); }
  }

  function refresh(doRender = true, preCart = null) {
    if (!S.boot) return Promise.resolve();
    if (S.refreshing) {
      S.pendingRefresh = true;
      return S.refreshing;
    }
    let nextPre = preCart;
    S.refreshing = (async () => {
      do {
        S.pendingRefresh = false;
        const c = nextPre;
        nextPre = null;
        await runRefresh(doRender, c);
      } while (S.pendingRefresh);
    })().finally(() => {
      S.refreshing = null;
    });
    return S.refreshing;
  }

  function syncActiveClass(ov) {
    const on = Boolean(ov && S.boot?.interceptCartIcon !== false && !window.Shopify?.designMode);
    document.documentElement.classList.toggle("icart-active", on);
    if (on || S.open) closeThemeDrawers();
  }

  const forceCloseRoot = () => {
    S.open = false;
    window.clearTimeout(S.closeTimer);
    document.documentElement.classList.remove("icart-drawer-open");
    const root = document.getElementById("icart-root");
    if (root) {
      root.classList.remove("is-open", "is-closing");
      root.setAttribute("aria-hidden", "true");
      root.hidden = true;
      root.style.display = "none";
    }
  };

  // Ask Shopify whether it accepts the code, so a wrong one is not shown as pending.
  const checkCode = (code) => enqueue(async () => {
    const r = await api(S.boot.cartUpdateUrl || "/cart/update", { discount: code });
    if (!r?.ok) {
      S.codeBad = code || "";
      await cartError(
        r,
        code
          ? `Couldn't apply discount code "${code}". Please try again.`
          : "Couldn't clear the discount code. Please try again.",
      );
      return;
    }
    const c = await r.json().catch(() => null);
    const hit = (c?.discount_codes || []).find((d) => String(d.code || "").toUpperCase() === code.toUpperCase());
    S.codeBad = hit && hit.applicable === false ? code : "";
    await refresh(true);
  });

  function renderAll() {
    if (!S.boot?.config || !window.__icartRenderHtml || !H()) return;
    expireTimer();
    const h = H(), ov = overlayTmpl(S.boot.config), fl = S.boot.config.fullCart || ov;
    syncActiveClass(ov);
    h.applyCss(S.boot.config, ov || fl);
    const activeDsn = h.designOf(ov || fl);
    if (!activeDsn.font && document.head) {
      const fam = activeDsn.fontFam || "Poppins";
      const fHref = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam)}:wght@400;500;600;700&display=swap`;
      let flk = document.getElementById("icart-fonts");
      if (!flk) {
        flk = document.createElement("link");
        flk.id = "icart-fonts";
        flk.rel = "stylesheet";
        document.head.appendChild(flk);
      }
      if (flk.getAttribute("href") !== fHref) flk.setAttribute("href", fHref);
    }
    const buildCtx = (tmpl) => {
      const cart = S.cart || { items: [], item_count: 0, total_price: 0 };
      const pbW = tmpl?.widgets?.find((w) => w.widgetType === "PROGRESS_BAR" && w.enabled !== false);
      const upW = tmpl?.widgets?.find((w) => w.widgetType === "PRODUCT_UPSELL" && w.enabled !== false);
      const recs = upW?.config?.sourceMode === "manual" ? null : getRecProducts(cart);
      return { cart, err: S.err, cartLoading: !S.cart && S.busy > 0, pbEv: pbW ? h.evalProgress(S.boot, cart, pbW.config || {}) : null, fx: h.fxRate(S.boot, cart), code: S.code, codeBad: S.codeBad, discOpen: S.discOpen, terms: S.terms, addonErr: S.addonErr, sel: S.sel, cmp: S.cmp, variants: S.variants, money: (c) => money(c, cart), timerStr: h.timerFmt, trig: S.boot?.config?.triggeredDiscounts || [], upIdx: S.upIdx, upOpen: S.upOpen, recs, showUpsells: S.boot?.showUpsells !== false, strings: S.boot?.strings || {}, acceptedPayments: S.boot?.acceptedPayments, soldOutUpsells: S.soldOutUpsells };
    };
    const root = ensureMount(Boolean(ov));
    if (root && ov) {
      const ctx = buildCtx(ov), d = h.designOf(ov);
      const wasOpen = root.classList.contains("is-open");
      let drw = root.querySelector(".icart-drawer");
      if (!drw) {
        root.className = "icart-root";
        if (!S.open) {
          root.hidden = true;
          root.style.display = "none";
        }
        root.innerHTML = '<div class="icart-backdrop" data-icart-close="true"></div><div class="icart-drawer" role="dialog" aria-label="Shopping Cart"></div>';
        drw = root.querySelector(".icart-drawer");
      }
      drw.className = `icart-drawer${ov.cartMode === "POPUP_CART" ? " is-popup" : ""}${d.mMode === "compact" ? " is-mcompact" : ""}${d.mPos === "bottom" ? " is-mbottom" : ""}${S.busy > 0 ? " is-loading" : ""}${!ctx.cart?.items?.length ? " is-empty" : ""}`;
      drw.setAttribute("style", h.vars(d));
      drw.setAttribute("tabindex", "-1");
      drw.setAttribute("aria-modal", "true");
      swapHtml(drw, window.__icartRenderHtml(ov, false, ctx));
      root.setAttribute("aria-hidden", S.open ? "false" : "true");
      document.documentElement.classList.toggle("icart-drawer-open", S.open);
      if (S.open) {
        window.clearTimeout(S.closeTimer);
        root.hidden = false;
        root.style.display = "block";
        root.classList.remove("is-closing");
        if (!wasOpen) {
          void drw.offsetWidth;
          window.requestAnimationFrame(() => {
            if (!S.open) return;
            root.classList.add("is-open");
            drw.focus?.({ preventScroll: true });
          });
        } else {
          root.classList.add("is-open");
        }
      } else if (wasOpen) {
        root.classList.remove("is-open");
        root.classList.add("is-closing");
        window.clearTimeout(S.closeTimer);
        S.closeTimer = window.setTimeout(() => {
          if (!S.open) {
            root.classList.remove("is-closing");
            root.hidden = true;
            root.style.display = "none";
          }
        }, 380);
      } else {
        root.classList.remove("is-open", "is-closing");
        root.hidden = true;
        root.style.display = "none";
      }
      if (S.open && !ctx.cartLoading && S.cart) {
        if (Array.isArray(ctx.pbEv?.unlocked)) {
          for (const u of ctx.pbEv.unlocked) {
            const uid = u?.id || u?.title;
            if (uid && !S.trackedRewards[uid]) {
              S.trackedRewards[uid] = true;
              track("REWARD_UNLOCK", { upsellProductId: String(uid) });
            }
          }
        }
        if (!wasOpen) {
          window.setTimeout(() => { if (S.open) window.__icartParty?.(ctx.pbEv, drw); }, 320);
        } else {
          window.__icartParty?.(ctx.pbEv, drw);
        }
      }
    }
    if (ov) h.renderBubble(ov, S.cart, S.open);
    syncThemeCount(S.cart);
    for (const m of document.querySelectorAll('[data-icart-full-cart="true"]')) {
      if (fl) {
        const ctx = buildCtx(fl);
        swapHtml(m, `<div class="icart-full-surface${S.busy > 0 ? " is-loading" : ""}${!ctx.cart?.items?.length ? " is-empty" : ""}" style="${h.esc(h.vars(h.designOf(fl)))}">${window.__icartRenderHtml(fl, true, ctx)}</div>`);
        window.__icartParty?.(ctx.pbEv, m.querySelector(".icart-full-surface"));
      }
    }
  }

  window.__icartOnWidgetsReady = () => {
    if (!S.boot) {
      init();
      return;
    }
    patchNativeDialog();
    syncActiveClass(overlayTmpl(S.boot.config));
    if (S.cart && S.giftsChecked) renderAll();
    else void refresh(true);
  };

  const CART_TRIGGERS =
    'a[href="/cart"],a[href$="/cart/"],a[href*="/cart?"],a[href*="/cart#"],a[href$="/cart"],#cart-icon-bubble,.header__icon--cart,.header-actions__cart-icon,[data-cart-drawer-trigger],[data-cart-trigger],[data-open-cart],[data-cart-toggle],[data-drawer-trigger*="cart" i],[data-open-drawer*="cart" i],[data-action="open-cart"],[data-action="open-mini-cart"],[data-testid*="cart" i],[aria-controls*="CartDrawer" i],[aria-controls*="cart-drawer" i],[aria-controls*="mini-cart" i],[aria-controls*="cart" i],.js-drawer-open-cart,.cart-drawer-trigger,.cart-drawer-open,.header__cart-toggle,.site-nav__link--cart,.site-header__cart,.cart-link,[class*="cart-toggle" i],[class*="cart-drawer-trigger" i],cart-drawer-component button,cart-drawer-component summary,cart-drawer-component [role="button"],cart-icon button,cart-icon a,header button[aria-label*="cart" i]:not([name="add"]),header a[aria-label*="cart" i],[role="button"][aria-label*="cart" i]:not([name="add"])';

  const upDefOpen = () =>
    (overlayTmpl(S.boot?.config) || S.boot?.config?.fullCart)?.widgets?.find((w) => w.widgetType === "PRODUCT_UPSELL" && w.enabled !== false)?.config?.defaultOpen !== false;
  const discDefOpen = () =>
    Boolean((overlayTmpl(S.boot?.config) || S.boot?.config?.fullCart)?.widgets?.find((w) => w.widgetType === "DISCOUNT_BOX" && w.enabled !== false)?.config?.defaultOpen);
  const isUpOpen = () => (S.upOpen === null ? upDefOpen() : Boolean(S.upOpen));
  const isDiscOpen = () => (S.discOpen === null ? discDefOpen() : Boolean(S.discOpen));

  const moveSlider = (next) => {
    for (const vp of document.querySelectorAll("[data-icart-slider]")) {
      const cnt = Number(vp.getAttribute("data-icart-slider") || 0), trk = vp.querySelector(".ic-up-trk");
      if (cnt < 2 || !trk) continue;
      const sl = vp.querySelector(".ic-up-sl");
      const stepPx = sl ? sl.getBoundingClientRect().width : 248;
      const wrap = next >= cnt && S.upIdx === cnt - 1;
      S.upIdx = ((next % cnt) + cnt) % cnt;
      S.upTicks = 0;
      trk.style.transition = "transform .35s ease";
      trk.style.transform = `translateX(-${(wrap ? cnt : S.upIdx) * stepPx}px)`;
      if (wrap) window.setTimeout(() => { trk.style.transition = "none"; trk.style.transform = "translateX(0px)"; }, 360);
    }
  };

  function bind() {
    window.addEventListener("click", (ev) => {
      const path = ev.composedPath?.() || [], t = path.find((n) => n instanceof Element) || ev.target;
      if (!(t instanceof Element)) return;
      if (t.closest('button[name="add"],form[action*="/cart/add"] [type="submit"],[data-add-to-cart],[data-icart-add-variant],#icart-sticky-bubble') || t.closest(CART_TRIGGERS)) {
        S.lastUserIntentAt = Date.now();
      }
      if (t.closest("[data-icart-close]")) { ev.preventDefault(); closeDrawer(); return; }
      if (t.closest("#icart-sticky-bubble")) { ev.preventDefault(); openDrawer(); renderAll(); void refresh(true); return; }
      const acc = t.closest("[data-icart-up-toggle]");
      if (acc) { ev.preventDefault(); S.upOpen = !isUpOpen(); S.upTicks = 0; const box = acc.closest(".ic-up"); if (box) { box.classList.toggle("is-open", S.upOpen); acc.setAttribute("aria-expanded", String(S.upOpen)); } return; }
      const dAcc = t.closest("[data-icart-disc-toggle]");
      if (dAcc) { ev.preventDefault(); S.discOpen = !isDiscOpen(); const dBox = dAcc.closest(".icart-w-discount"); if (dBox) { dBox.classList.toggle("is-open", S.discOpen); dAcc.setAttribute("aria-expanded", String(S.discOpen)); if (S.discOpen) dBox.querySelector("[data-icart-discount-input]")?.focus(); } return; }
      const dt = t.closest("[data-icart-slide-to]");
      if (dt) { ev.preventDefault(); return moveSlider(Number(dt.getAttribute("data-icart-slide-to") || 0)); }
      const sdir = t.closest("[data-icart-slide-dir]");
      if (sdir) {
        ev.preventDefault();
        if (!isUpOpen()) {
          S.upOpen = true;
          S.upTicks = 0;
          const box = sdir.closest(".ic-up");
          if (box) {
            box.classList.add("is-open");
            box.querySelector("[data-icart-up-toggle]")?.setAttribute("aria-expanded", "true");
          }
          return;
        }
        return moveSlider(S.upIdx + Number(sdir.getAttribute("data-icart-slide-dir") || 0));
      }
      const q = t.closest("[data-icart-qty]");
      if (q) {
        ev.preventDefault();
        const key = q.getAttribute("data-icart-key") || "";
        const line = Number(q.getAttribute("data-icart-line"));
        const hasDelta = q.hasAttribute("data-icart-delta");
        const delta = Number(q.getAttribute("data-icart-delta") || 0);
        const fallbackQty = Number(q.getAttribute("data-icart-qty"));
        void enqueue(async () => {
          const items = S.cart?.items || [];
          const curItem = key ? items.find((i) => String(i.key) === key) : items[line - 1];
          const quantity = hasDelta
            ? Math.max(0, Number(curItem?.quantity ?? (fallbackQty - delta)) + delta)
            : fallbackQty;
          if (quantity <= 0 && (curItem?.properties?._icart_gift === "true" || curItem?.properties?._icart_gift === true)) {
            S.declinedGifts[String(curItem.variant_id)] = true;
          }
          const payload = key ? { id: key, quantity } : { line, quantity };
          const r = await api(S.boot.cartChangeUrl || "/cart/change", payload);
          let nextCart = null;
          if (!r?.ok) await cartError(r, "Couldn't update the quantity. Please try again.");
          if (r?.ok) {
            const parsed = await r.json().catch(() => null);
            if (parsed?.items) nextCart = parsed;
          }
          await refresh(true, nextCart);
        });
        return;
      }
      const add = t.closest("[data-icart-add-variant]");
      if (add) {
        ev.preventDefault();
        const id = add.getAttribute("data-icart-add-variant");
        if (id) {
          track("UPSELL_CLICK", { upsellProductId: String(id) });
          void enqueue(async () => {
            const r = await api(S.boot.cartAddUrl || "/cart/add", {
              items: [{ id: Number(id) || id, quantity: 1, properties: { _icart_upsell: "true" } }],
            });
            if (!r?.ok) {
              S.soldOutUpsells[String(id)] = true;
              add.setAttribute("disabled", "true");
              add.textContent = S.boot?.strings?.soldOut || "Sold out";
              await cartError(r, "This item couldn't be added to your cart.");
              return;
            }
            restartTimerOnAdd();
            const addedJson = await r.json().catch(() => null);
            const firstAdded = Array.isArray(addedJson?.items) ? addedJson.items[0] : addedJson;
            const addedPrice = Number(firstAdded?.final_line_price ?? firstAdded?.price ?? 0);
            track("UPSELL_ADD", {
              upsellProductId: String(id),
              revenueCents: Number.isFinite(addedPrice) ? Math.max(0, Math.round(addedPrice)) : 0,
            });
            await refresh(true);
          });
        }
        return;
      }
      const db = t.closest("[data-icart-discount-apply]");
      if (db) { ev.preventDefault(); setCode(db.closest(".icart-w-discount")?.querySelector("[data-icart-discount-input]")?.value.trim() || ""); S.codeBad = ""; if (S.code) void checkCode(S.code); return renderAll(); }
      if (t.closest("[data-icart-discount-clear]")) {
        ev.preventDefault();
        const inp = t.closest(".icart-w-discount")?.querySelector("[data-icart-discount-input]");
        if (inp) inp.value = inp.defaultValue = "";
        setCode("");
        S.codeBad = "";
        void checkCode("");
        return renderAll();
      }
      if (t.closest("[data-icart-checkout]")) {
        ev.preventDefault();
        const tmplChk = t.closest(".icart-full-cart-mount")
          ? (S.boot?.config?.fullCart || overlayTmpl(S.boot?.config))
          : (overlayTmpl(S.boot?.config) || S.boot?.config?.fullCart);
        const adWChk = tmplChk?.widgets?.find((w) => w.widgetType === "CHECKOUT_ADDONS" && w.enabled !== false);
        if (adWChk?.config?.enableTermsCheckbox && !S.terms) {
          showError(adWChk.config.termsBlockedHint || S.boot?.strings?.termsHint || "Accept the terms to continue to checkout.");
          return;
        }
        if (S.checkingOut) return;
        S.checkingOut = true;
        const noteEl = t.closest(".icart-drawer,.icart-full-surface")?.querySelector("[data-icart-note]");
        void (async () => {
          setBusy(1);
          window.clearTimeout(S.noteTimer);
          try {
            await S.mutQ;
            const tmpl = overlayTmpl(S.boot?.config) || S.boot?.config?.fullCart;
            if (tmpl?.id) {
              await api(S.boot.cartUpdateUrl || "/cart/update", {
                ...(noteEl ? { note: noteEl.value } : {}),
                attributes: {
                  _cartzen_attributed: "true",
                  _cartzen_template: String(tmpl.id),
                },
              });
            }
            const { adW, adCfg, adVid } = addonMeta(tmpl);
            if (adW && adCfg.enableProductAddon && S.cart?.attributes?._icart_addon === "yes" && adVid) {
              const hasIt = (S.cart?.items || []).some((it) => isAddonIt(it, adVid));
              if (!hasIt) {
                const props = { _icart_addon: "true" };
                if (adCfg.includeAddonTracking !== false) props.Service = adCfg.productAddonTitle || "Priority Handling";
                await api(S.boot.cartAddUrl || "/cart/add", { items: [{ id: Number(adVid) || adVid, quantity: 1, properties: props }] });
              }
            }
          } catch (e) { logErr(e); }
          finally {
            setBusy(-1);
            track("CHECKOUT_CLICK", { beacon: true });
            const rootRaw = window.Shopify?.routes?.root || "/";
            const rootUrl = rootRaw.endsWith("/") ? rootRaw : `${rootRaw}/`;
            window.location.href = S.code.trim() ? `${rootUrl}checkout?discount=${encodeURIComponent(S.code.trim())}` : `${rootUrl}checkout`;
          }
        })();
        return;
      }
      if (!S.boot) reinit();
      const natCo = t.closest('button[name="checkout"],input[name="checkout"],a[href*="/checkout"]');
      if (natCo && !t.closest("#icart-root,.icart-full-cart-mount")) {
        const tmplNat = S.boot?.config?.fullCart || overlayTmpl(S.boot?.config);
        const adWNat = tmplNat?.widgets?.find((w) => w.widgetType === "CHECKOUT_ADDONS" && w.enabled !== false);
        if (adWNat?.config?.enableTermsCheckbox && !S.terms && S.cart?.items?.length) {
          ev.preventDefault();
          ev.stopPropagation();
          openDrawer();
          showError(adWNat.config.termsBlockedHint || S.boot?.strings?.termsHint || "Accept the terms to continue to checkout.");
          return;
        }
      }
      if (isActive() && !t.closest('#icart-root,.icart-full-cart-mount,form[action*="/cart/add"],[name="add"]')) {
        const cartPath = (S.boot?.cartUrl || "/cart").replace(/\/$/, "");
        const anchor = t.closest("a[href]");
        const anchorMatch = anchor && (() => {
          try {
            const p = new URL(anchor.href, window.location.origin).pathname.replace(/\/$/, "");
            return p === cartPath || p === "/cart" || p.endsWith("/cart");
          } catch { return false; }
        })();
        const lk = (anchorMatch ? anchor : null) || t.closest(CART_TRIGGERS) || t.closest("cart-icon")?.closest("a,button") || path.find((n) => n instanceof Element && n.matches?.(CART_TRIGGERS));
        if (lk && !lk.closest("#CartDrawer,#cart-drawer,cart-drawer,.cart-drawer,.cart-drawer__dialog")) {
          ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); closeThemeDrawers();
          openDrawer();
          renderAll();
          void refresh(true);
        }
      }
    }, true);

    document.addEventListener("change", (ev) => {
      const t = ev.target;
      if (!(t instanceof Element) || !S.boot) return;
      if (t.matches("[data-icart-upsell-prod]")) {
        const pid = t.getAttribute("data-icart-upsell-prod");
        if (pid) {
          S.sel[pid] = t.value;
          t.closest(".icart-upsell-card")?.querySelector("[data-icart-add-variant]")?.setAttribute("data-icart-add-variant", gid(t.value));
          track("UPSELL_CLICK", { upsellProductId: gid(t.value) });
        }
      } else if (t.matches("[data-icart-line-variant]")) {
        const key = t.getAttribute("data-icart-key"), id = Number(t.value);
        void enqueue(async () => {
          const line = (S.cart?.items || []).find((i) => String(i.key) === key);
          if (!line || !id) return;
          const plan = line.selling_plan_allocation?.selling_plan?.id;
          // Add the new variant first so a sold-out choice leaves the original line untouched.
          const r = await api(S.boot.cartAddUrl || "/cart/add", { items: [{ id, quantity: line.quantity, properties: line.properties || {}, ...(plan ? { selling_plan: plan } : {}) }] });
          if (r?.ok) await api(S.boot.cartChangeUrl || "/cart/change", { id: key, quantity: 0 });
          else await cartError(r, "That option isn't available right now.");
          await refresh(true);
        });
      } else if (t.matches("[data-icart-terms]")) {
        S.terms = Boolean(t.checked);
        try { window.sessionStorage.setItem("icart_terms", S.terms ? "1" : "0"); } catch (e) { logErr(e); }
        renderAll();
      }
      else if (t.matches("[data-icart-note]")) saveNote(t.value);
      else if (t.matches("[data-icart-sub]")) void enqueue(() => api(S.boot.cartUpdateUrl || "/cart/update", { attributes: { _icart_subscribe: t.checked ? "yes" : "no" } }).then(() => refresh(true)));
      else if (t.matches("[data-icart-addon]")) {
        const wantOn = Boolean(t.checked);
        S.addonErr = "";
        void enqueue(async () => {
          const tmpl = overlayTmpl(S.boot.config) || S.boot.config?.fullCart;
          const { adW, adCfg, adVid } = addonMeta(tmpl);
          const curItems = S.cart?.items || [];
          const addonItems = curItems.filter((it) => isAddonIt(it, adVid));
          const upd = { attributes: { _icart_addon: wantOn ? "yes" : "no" } };
          if (!wantOn && addonItems.length) {
            upd.updates = {};
            for (const it of addonItems) upd.updates[String(it.key || it.variant_id)] = 0;
          }
          await api(S.boot.cartUpdateUrl || "/cart/update", upd);
          if (wantOn && adW && adCfg.enableProductAddon && adVid && !addonItems.length) {
            const props = { _icart_addon: "true" };
            if (adCfg.includeAddonTracking !== false) props.Service = adCfg.productAddonTitle || "Priority Handling";
            const addRes = await api(S.boot.cartAddUrl || "/cart/add", { items: [{ id: Number(adVid) || adVid, quantity: 1, properties: props }] });
            if (!addRes?.ok) {
              const ej = await addRes?.json().catch(() => null);
              const why = ej?.description || ej?.message || "";
              if (typeof console !== "undefined") console.warn("[Cartzen] Add-on cart add failed:", addRes?.status, ej || why);
              S.addonErr = why
                ? `Add-on error: ${why}`
                : "Add-on item could not be added for checkout. Open Cartzen Admin -> Save changes to publish Priority Handling.";
              await api(S.boot.cartUpdateUrl || "/cart/update", { attributes: { _icart_addon: "no" } });
            } else {
              const adItem = await addRes.json().catch(() => null);
              const firstAd = Array.isArray(adItem?.items) ? adItem.items[0] : adItem;
              const adRev = Number(firstAd?.final_line_price ?? firstAd?.price ?? 0);
              track("UPSELL_ADD", {
                upsellProductId: `addon:${adVid}`,
                revenueCents: Number.isFinite(adRev) ? Math.max(0, Math.round(adRev)) : 0,
              });
            }
          }
          await refresh(true);
        });
      }
    });

    // Save while typing: a re-render can replace the textarea before "change" ever fires.
    document.addEventListener("input", (ev) => {
      const t = ev.target;
      if (!S.boot || !(t instanceof Element) || !t.matches("[data-icart-note]")) return;
      window.clearTimeout(S.noteTimer);
      S.noteTimer = window.setTimeout(() => saveNote(t.value), 700);
    });

    document.addEventListener("keydown", (ev) => {
      const t = ev.target;
      if (ev.key === "Enter" && t instanceof Element && t.matches("[data-icart-discount-input]")) {
        ev.preventDefault();
        t.closest(".icart-w-discount")?.querySelector("[data-icart-discount-apply]")?.click();
        return;
      }
      if (!S.open) return;
      if (ev.key === "Escape") { ev.preventDefault(); closeDrawer(); return; }
      if (ev.key !== "Tab") return;
      const drw = document.querySelector("#icart-root .icart-drawer");
      if (!drw) return;
      const nodes = [...drw.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea')].filter((n) => n.getClientRects().length);
      if (!nodes.length) return;
      const first = nodes[0], last = nodes[nodes.length - 1], inside = drw.contains(document.activeElement) && document.activeElement !== drw;
      if (ev.shiftKey && (!inside || document.activeElement === first)) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && (!drw.contains(document.activeElement) || document.activeElement === last)) { ev.preventDefault(); first.focus(); }
    });

    const inspectUpdateBody = (body) => {
      if (!body) return true;
      if (typeof body === "string") {
        const trimmed = body.trim();
        if (trimmed.startsWith("{")) {
          const parsed = json(trimmed);
          if (parsed && typeof parsed === "object") return "updates" in parsed;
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

    const onCartNetworkChange = async (url, meta) => {
      if (S.unloading) return;
      if (!S.boot) reinit();
      if (!S.boot) return;
      const isAdd = url.includes("/cart/add");
      const isUpdate = url.includes("/cart/update");
      const ov = overlayTmpl(S.boot?.config);
      const prevCnt = S.cart ? Number(S.cart.item_count || 0) : null;

      if (isAdd) {
        S.lastAddHandledAt = Date.now();
        if (meta?.fromPerf && !meta?.statusConfirmed) {
          await refresh(true);
          if (prevCnt !== null && S.cart && Number(S.cart.item_count || 0) <= prevCnt) return;
        }
        restartTimerOnAdd();
        closeThemeDrawers();
        window.requestAnimationFrame(closeThemeDrawers);
        if (ov && H()?.designOf(ov).autoOpen) {
          openDrawer();
          renderAll();
        }
        if (!meta?.fromPerf || meta?.statusConfirmed) void refresh(true);
      } else if (isUpdate) {
        const allowUpdateOpen =
          meta?.hasQtyUpdate !== false &&
          Date.now() - S.lastInternalUpdateAt > 350 &&
          ov &&
          H()?.designOf(ov).autoOpen;
        await refresh(true);
        if (allowUpdateOpen && prevCnt !== null && S.cart && Number(S.cart.item_count || 0) > prevCnt) {
          restartTimerOnAdd();
          closeThemeDrawers();
          window.requestAnimationFrame(closeThemeDrawers);
          openDrawer();
          renderAll();
        }
      } else {
        void refresh(true);
      }
    };

    document.addEventListener("pointerdown", (ev) => {
      const t = ev.target;
      if (t instanceof Element && t.closest("[data-icart-slider]")) S.sliderPausedUntil = Date.now() + 8000;
    }, { passive: true });
    window.__icartOnNetFail = () => { S.lastFailedNetAt = Date.now(); };
    window.__icartOnNetStart = () => setBusy(1);
    window.__icartOnNetEnd = () => setBusy(-1);
    window.__icartOnNet = onCartNetworkChange;
    window.__icartOnBlockedDrawer = () => {
      if (S.unloading || document.visibilityState === "hidden") return;
      if (!S.boot) reinit();
      if (!isActive() || S.open) return;
      if (Date.now() - S.lastUserIntentAt > 2500) return;
      openDrawer();
      renderAll();
      void refresh(true);
    };

    document.addEventListener("submit", (ev) => {
      const f = ev.target;
      if (f instanceof HTMLFormElement && /\/cart\/add/.test(f.getAttribute("action") || "")) {
        S.lastUserIntentAt = Date.now();
      }
    }, true);

    if (!window.__icartFetchHooked && typeof window.fetch === "function") {
      window.__icartFetchHooked = true;
      const baseFetch = window.fetch;
      window.__icartOrigFetch = baseFetch;
      window.fetch = function (input, init) {
        const url = typeof input === "string" ? input : input?.url || String(input || ""), p = baseFetch.apply(this, arguments);
        if (/\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url)) {
          const hasQtyUpdate = url.includes("/cart/update") ? inspectUpdateBody(init?.body) : true;
          setBusy(1);
          p.then((res) => {
            if (res?.ok) {
              if (url.includes("/cart/add")) S.lastAddHandledAt = Date.now();
              void onCartNetworkChange(url, { hasQtyUpdate });
            } else {
              S.lastFailedNetAt = Date.now();
            }
          }).catch(() => {
            S.lastFailedNetAt = Date.now();
          }).finally(() => setBusy(-1));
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
        if (/\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(url)) {
          const hasQtyUpdate = url.includes("/cart/update") ? inspectUpdateBody(body) : true;
          setBusy(1);
          this.addEventListener("loadend", () => {
            if (this.status >= 200 && this.status < 300) {
              if (url.includes("/cart/add")) S.lastAddHandledAt = Date.now();
              void onCartNetworkChange(url, { hasQtyUpdate });
            } else {
              S.lastFailedNetAt = Date.now();
            }
            setBusy(-1);
          }, { once: true });
        }
        return origSend.apply(this, arguments);
      };
    }

    if (!S.perfObs && typeof window.PerformanceObserver === "function") {
      try {
        S.perfObs = true;
        let lastPerfUrlTs = 0;
        const po = new window.PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const name = entry?.name || "";
            if (!/\/cart\/(add|change|update|clear)(?:\.js|\b|\?|$)/.test(name)) continue;
            if (typeof entry.responseStatus === "number" && entry.responseStatus >= 400) continue;
            if (Date.now() - Math.max(S.lastFailedNetAt, window.__icartLastFailedAt || 0) < 1200) continue;
            if (name.includes("/cart/add") && Date.now() - S.lastAddHandledAt < 1200) continue;
            if (S.boot && S.busy === 0 && Date.now() - lastPerfUrlTs > 450) {
              lastPerfUrlTs = Date.now();
              const statusConfirmed = typeof entry.responseStatus === "number" && entry.responseStatus >= 200 && entry.responseStatus < 400;
              void onCartNetworkChange(name, { fromPerf: true, statusConfirmed });
            }
          }
        });
        po.observe({ type: "resource", buffered: false });
      } catch (e) {
        logErr(e);
      }
    }

    const onThemeCartEvent = (ev) => {
      if (!S.boot) reinit();
      if (!S.boot || ev?.detail?.sourceId === "icart" || ev?.detail?.data?.source === "icart") return;
      const isAddEv = ev.type === "ajaxProduct:added" || ev.type === "product:added" || ev.type === "cart:add";
      if (isAddEv) onCartNetworkChange("/cart/add");
      else void refresh(true);
    };
    for (const evName of ["cart:update", "cart:updated", "cart:refresh", "cart:add", "ajaxProduct:added", "product:added"]) {
      document.addEventListener(evName, onThemeCartEvent);
    }

    const onPageHide = () => {
      S.unloading = true;
      S.refreshing = null;
      S.pendingRefresh = false;
      forceCloseRoot();
    };
    const onNavRestore = (ev) => {
      S.unloading = false;
      S.checkingOut = false;
      if (ev?.persisted || ev?.type === "pageshow" || ev?.type === "popstate") {
        S.refreshing = null;
        S.pendingRefresh = false;
        forceCloseRoot();
      }
      if (!reinit()) {
        syncActiveClass(null);
      }
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onPageHide);
    window.addEventListener("pageshow", onNavRestore);
    window.addEventListener("popstate", onNavRestore);
    window.addEventListener("pagereveal", onNavRestore);
    window.addEventListener("load", () => {
      if (!S.boot) reinit();
      else {
        patchNativeDialog();
        syncActiveClass(overlayTmpl(S.boot.config));
        if (S.cart) {
          syncThemeCount(S.cart);
          renderAll();
        } else {
          void refresh(true);
        }
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        if (!S.boot) reinit();
        else if (S.open) void refresh(true);
      }
    });
    for (const navEv of ["turbo:load", "turbo:render", "turbolinks:load", "page:load", "shopify:section:load", "shopify:block:select"]) {
      document.addEventListener(navEv, onNavRestore);
    }

    if (!S.tick) {
      S.tick = window.setInterval(() => {
        if (!H()) return;
        expireTimer();
        for (const el of document.querySelectorAll("[data-icart-timer-mins]")) {
          const tpl = el.getAttribute("data-icart-timer-tpl") || "Your products are reserved for {TIMER} minutes!";
          el.textContent = tpl.replace(/\{\{time\}\}|\{TIMER\}/g, H().timerFmt(el.getAttribute("data-icart-timer-mins")));
        }
        for (const bar of document.querySelectorAll("[data-icart-timer-bar]")) {
          if (H().timerPct) bar.style.width = `${H().timerPct(bar.getAttribute("data-icart-timer-bar"))}%`;
        }
        const vps = document.querySelectorAll("[data-icart-slider]");
        if (vps.length && Date.now() >= S.sliderPausedUntil) {
          for (const vp of vps) {
            const inFull = Boolean(vp.closest(".icart-full-surface"));
            if (!S.open && !inFull) continue;
            const upBox = vp.closest(".ic-up");
            if (upBox && !upBox.classList.contains("is-open")) continue;
            const autoSec = Number(vp.getAttribute("data-icart-auto") || 0), cnt = Number(vp.getAttribute("data-icart-slider") || 0);
            const paused = vp.matches(":hover") || vp.matches(":focus-within") || vp.querySelector("select:focus");
            if (autoSec > 0 && cnt > 1 && !paused) {
              S.upTicks = (S.upTicks || 0) + 1;
              if (S.upTicks >= autoSec) {
                moveSlider(S.upIdx + 1);
                break;
              }
            }
          }
        }
      }, 1000);
    }
  }

  const readBoot = () => {
    const el = document.getElementById("icart-storefront-data") || document.querySelector('[data-icart-section-data="true"]');
    return el ? json(el.textContent) : null;
  };

  let bound = false;

  function reinit() {
    try {
      const boot = readBoot();
      if (!boot?.config) {
        syncActiveClass(null);
        return false;
      }
      S.boot = boot;
      S.giftsChecked = false;
      try { S.code = S.code || window.sessionStorage.getItem("icart_code") || ""; } catch (e) { logErr(e); }
      try { if (window.sessionStorage.getItem("icart_terms") === "1") S.terms = true; } catch (e) { logErr(e); }
      if (S.code) void checkCode(S.code);
      Object.assign(S.cmp, boot.compareAt || {});
      ensureMount(Boolean(overlayTmpl(boot.config)));
      patchNativeDialog();
      syncActiveClass(overlayTmpl(boot.config));
      if (!bound) {
        bound = true;
        bind();
      }
      const queued = Array.isArray(window.__icartEarlyNet) ? window.__icartEarlyNet.splice(0) : [];
      const addEv = queued.find((q) => String(typeof q === "string" ? q : q?.url || "").includes("/cart/add"));
      if (addEv) {
        window.__icartOnNet?.("/cart/add", typeof addEv === "object" ? addEv.meta : undefined);
      } else {
        void refresh(true);
      }
      window.setTimeout(() => { if (S.cart) syncThemeCount(S.cart); }, 400);
      return true;
    } catch (e) { logErr(e); return false; }
  }

  function init() {
    if (!bound) {
      bound = true;
      bind();
    }
    if (!reinit()) {
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", reinit, { once: true });
      } else if (window.MutationObserver && document.documentElement) {
        const obs = new window.MutationObserver(() => {
          if (reinit()) obs.disconnect();
        });
        obs.observe(document.documentElement, { childList: true, subtree: true });
        window.setTimeout(() => obs.disconnect(), 8000);
      }
    }
  }

  window.__icartReinit = reinit;

  if (window.Shopify?.designMode) window.requestAnimationFrame(init);
  else init();
})();
