// ============================================================
// PAYBACK Helper – data extraction on payback.at pages
// Runs on:
//   • /online-punkten/alle-shops  → shop list
//   • /coupons                    → eCoupons + partner filter via URL hash
//   • /coupons#pb-activate        → background activation (opened by background.js)
//   • /punktestand                → points balance (redeemable / blocked)
// ============================================================

(function () {
  const path = window.location.pathname;
  // Capture hash immediately – page JS might clear it later
  const _hash = window.location.hash;
  // Must be declared here (not near showBanner) to avoid TDZ ReferenceError
  let _activeBanner = null;

  console.log('[PAYBACK] content-payback.js läuft | Pfad:', path, '| Hash:', _hash || '(leer)');

  // Update the points balance (total is in the nav bar of every payback.at page
  // when logged in). Skipped in activation tabs, they are closed right away.
  const _pointsUpdated = _hash === '#pb-activate' ? Promise.resolve() : updatePoints();

  if (path === '/online-punkten/alle-shops') {
    extractShops();
  } else if (path === '/online-punkten' || path === '/online-punkten/') {
    // Overview page: also contains /partner/ shops (e.g. Otto) that are missing from alle-shops
    extractPartnerShops();
  } else if (path === '/coupons' && _hash === '#pb-activate') {
    // Activation tab: only activate, don't send COUPONS_DATA – the DOM still
    // shows the coupons that are about to be activated as inactive.
    runActivationTab();
  } else if (path === '/coupons') {
    extractCoupons();
    handlePartnerFilterFromHash();
  } else if (path.startsWith('/online-punkten/') && path.length > '/online-punkten/'.length) {
    // Individual shop page (e.g. /online-punkten/austrian-airlines)
    handleShopAutoClick();
  } else if (path.startsWith('/partner/') && path.length > '/partner/'.length) {
    // Partner page (e.g. /partner/otto) – different layout, no #shopNowForm
    handleShopAutoClick();
  }

  // ----------------------------------------------------------
  // Points balance
  // The total is in the nav bar of every page:
  //   <span class="pb-navigation__member-text">9 191 °P</span>
  // The split into redeemable and blocked points exists only on /punktestand.
  // It is re-read on every /coupons visit (blocked points get released without
  // the total changing), elsewhere only if the total changed.
  // ----------------------------------------------------------
  async function updatePoints() {
    try {
      const current = readPoints(document);
      // No °P visible (weak session / PIN required) → keep the cached values
      if (!current) return;
      if (current.redeemable !== null) { await storePoints(current); return; }

      const cached = await chrome.storage.local.get(['pointsBalance', 'pointsRedeemable']);
      const outdated = cached.pointsBalance !== current.total || typeof cached.pointsRedeemable !== 'number';
      if (path !== '/coupons' && !outdated) return;

      const detailed = await fetchPointsPage();
      if (detailed) await storePoints(detailed);
      // The cached split doesn't belong to the new total → store the total only
      else if (outdated) await storePoints(current);
    } catch (e) {
      console.log('[PAYBACK] Punktestand nicht aktualisiert:', e?.message || e);
    }
  }

  async function fetchPointsPage() {
    try {
      const resp = await fetch('https://www.payback.at/punktestand', {
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      });
      if (!resp.ok) return null;
      const points = readPoints(new DOMParser().parseFromString(await resp.text(), 'text/html'));
      return points && points.redeemable !== null ? points : null;
    } catch {
      return null;
    }
  }

  // Returns { total, redeemable, blocked } or null if no plausible total (> 0) is
  // shown. redeemable/blocked are null on pages without the split.
  function readPoints(doc) {
    const total = parsePoints(doc.querySelector('.pb-navigation__member-text'));
    if (!total) return null;
    const tile = icon => parsePoints(
      doc.querySelector(`.pb-svg_points-${icon}`)
        ?.parentElement?.querySelector('.pb-points-explanation__points-tile-points')
    );
    const redeemable = tile('redeemable');
    const blocked    = tile('blocked');
    const hasSplit   = redeemable !== null && blocked !== null;
    return { total, redeemable: hasSplit ? redeemable : null, blocked: hasSplit ? blocked : null };
  }

  function parsePoints(el) {
    const text = el?.textContent || '';
    if (!text.includes('°P')) return null;
    // Keep digits only: strips °P and thousands separators (spaces,
    // non-breaking spaces, dots)
    const points = parseInt(text.replace(/\D/g, ''), 10);
    return isNaN(points) ? null : points;
  }

  async function storePoints({ total, redeemable, blocked }) {
    await chrome.storage.local.set({
      pointsBalance: total,
      pointsRedeemable: redeemable,
      pointsBlocked: blocked,
      pointsLastFetch: Date.now(),
    });
    console.log('[PAYBACK] Punktestand:', total, '°P | einlösbar:', redeemable, '| gesperrt:', blocked);
  }

  // ----------------------------------------------------------
  // Shop extraction
  // ----------------------------------------------------------
  function extractShops() {
    const shops = [];
    const seen = new Set();

    document.querySelectorAll('a[href^="/online-punkten/"][data-tracking]').forEach(a => {
      const href = a.getAttribute('href') || '';
      const slug = href.replace('/online-punkten/', '').trim();
      if (!slug || slug === 'alle-shops' || seen.has(slug)) return;
      seen.add(slug);

      let tracking = {};
      try { tracking = JSON.parse(a.dataset.tracking); } catch {}
      if (!tracking.partnerShortName) return;

      const title = (a.title || '').replace(/\s+/g, ' ');
      const dashIdx = title.lastIndexOf(' - ');
      const name   = dashIdx > -1 ? title.slice(0, dashIdx).trim() : title.trim();
      const points = dashIdx > -1 ? title.slice(dashIdx + 3).trim() : '';

      shops.push({
        slug,
        name,
        points,
        partnerShortName: tracking.partnerShortName,
        paybackUrl: `https://www.payback.at${href}`,
      });
    });

    // Report an empty list too so background.js closes the tab –
    // it is not stored there.
    chrome.runtime.sendMessage({ type: 'SHOPS_DATA', data: shops });
    if (shops.length > 0) showBanner(`${shops.length} Shops aktualisiert ✓`);
    else showBanner('Keine Shops gefunden – gespeicherte Liste bleibt erhalten', true);
  }

  // ----------------------------------------------------------
  // Partner shop extraction (from the /online-punkten overview)
  // Captures shops that are only linked under /partner/ (e.g. Otto),
  // not under /online-punkten/, and therefore missing from alle-shops.
  // partnerShortName is derived from the logo file name:
  //   e.g. otto_at_4008.png → otto_at
  // ----------------------------------------------------------
  function extractPartnerShops() {
    const shops = [];
    const seen = new Set();

    document.querySelectorAll('a[href^="/partner/"]').forEach(a => {
      const href = a.getAttribute('href') || '';
      const slug = href.replace('/partner/', '').trim();
      if (!slug || seen.has(slug)) return;
      seen.add(slug);

      // Derive partnerShortName from the logo file name (data-src-l="otto_at_4008.png" → "otto_at")
      const img = a.querySelector('img[data-src-l]');
      const dataSrcL = img?.getAttribute('data-src-l') || '';
      const partnerShortName = dataSrcL.replace(/_\d+(?:_2x)?\.(?:png|svg|jpg)$/i, '').trim();
      if (!partnerShortName) return;

      // Extract the shop name from the title attribute (e.g. "Zum OTTO Shop" → "OTTO")
      const title = a.getAttribute('title') || '';
      let name = title
        .replace(/^Zu[mr]?\s+/i, '')
        .replace(/\s+(?:PAYBACK\s+)?(?:Partner\s+)?(?:PAYBACK\s+)?Shop$/i, '')
        .trim();
      if (!name) name = slug;

      const pointsEl = a.querySelector('.pb-tile__highlight-title, .pb-tile__highlight span');
      const points = (pointsEl?.textContent || '').replace(/\s+/g, ' ').trim();

      shops.push({
        slug,
        name,
        points,
        partnerShortName,
        // #pb-autoclick triggers handleShopAutoClick() (looks for the "Zum Online Shop" link)
        paybackUrl: `https://www.payback.at${href}#pb-autoclick`,
        isPartnerPage: true, // Marker: not in alle-shops, so it is preserved when merging SHOPS_DATA
      });
    });

    if (shops.length > 0) {
      chrome.runtime.sendMessage({ type: 'PARTNER_SHOPS_DATA', data: shops });
      console.log(`[PAYBACK] ${shops.length} Partner-Shops aus Übersichtsseite gefunden`);
    }
  }

  // ----------------------------------------------------------
  // eCoupon extraction
  // ----------------------------------------------------------
  function isLoggedInOnCouponsPage() {
    // PAYBACK has three body class states:
    //   "logged-in js-logged-in"           → fully authenticated
    //   "weak-logged-in js-weak-logged-in" → session partially valid (coupons visible, points may not show)
    //   neither                            → not logged in
    // Also check for Logout link and pbc-coupon elements as fallback signals.
    const cl = document.body.classList;
    return cl.contains('logged-in') || cl.contains('js-logged-in')
        || cl.contains('weak-logged-in') || cl.contains('js-weak-logged-in')
        || !!document.querySelector('a[href*="action=Logout"]')
        || document.querySelectorAll('pbc-coupon[coupon]').length > 0;
  }

  function extractCoupons() {
    if (!isLoggedInOnCouponsPage()) {
      chrome.runtime.sendMessage({ type: 'COUPONS_DATA', data: [], loggedIn: false });
      showBanner('Nicht eingeloggt – eCoupons nicht verfügbar', true);
      return;
    }

    const coupons = [];

    document.querySelectorAll('pbc-coupon[coupon]').forEach(el => {
      try {
        const data = JSON.parse(el.getAttribute('coupon'));
        const coupon = data.coupon;
        if (!coupon) return;

        const partner = coupon.partner?.[0] || {};
        if (!partner.partnerShortName) return;

        const texts    = coupon.couponContentSet?.textItem || [];
        const getText  = key => texts.find(t => t.textKey === key)?.textValue || '';

        // couponStatus 2 = activated (primary signal, directly in JSON)
        // DOM position as fallback
        const isActivated = coupon.couponStatus === 2
                         || !!el.closest('.pb-coupon-center__columns-activated');

        const validFrom = coupon.validity?.validFrom || '';
        const validTo   = coupon.validity?.validTo   || '';
        const now       = Date.now();
        const isExpired   = validTo   ? new Date(validTo).getTime()   < now : false;
        const isComingSoon = !isActivated && validFrom && new Date(validFrom).getTime() > now;
        const isActivatable = !isActivated && !isExpired && !isComingSoon;

        coupons.push({
          couponID:          coupon.couponID,
          partnerShortName:  partner.partnerShortName,
          partnerName:       partner.partnerDisplayName || '',
          headline:          getText(5),
          subline:           getText(6),
          shopUrl:           getText(13),
          validFrom,
          validTo,
          activated:         isActivated,
          activatable:       isActivatable,
          comingSoon:        !!isComingSoon,
        });
      } catch {}
    });

    // keepTabOpen: the points request may still be running, and closing the
    // refresh tab would abort it. REFRESH_TAB_DONE closes the tab afterwards.
    chrome.runtime.sendMessage({ type: 'COUPONS_DATA', data: coupons, loggedIn: true, keepTabOpen: true });
    _pointsUpdated.finally(() => chrome.runtime.sendMessage({ type: 'REFRESH_TAB_DONE' }));
    showBanner(`${coupons.length} eCoupons aktualisiert ✓`);

    // Intercept coupon activation XHR calls.
    // The page POSTs to ?:action=CapiProxy with activateCoupon but does NOT
    // update the coupon attribute JSON in the DOM (couponStatus stays 1).
    // We hook XMLHttpRequest.send to detect activation calls and immediately
    // mark the coupon as activated in chrome.storage.
    interceptActivationRequests();
  }

  // ----------------------------------------------------------
  // Partner filter via URL hash
  // Opened via: payback.at/coupons#pbf~td_aua_at
  //
  // Format deliberately without "=" – payback.at's jQuery calls $(location.hash)
  // and crashes on invalid CSS selectors such as "#pb-partner=...".
  // The crash prevents the filter event handlers from being registered.
  // With "#pbf~..." there is no crash → .click() works.
  // ----------------------------------------------------------
  function handlePartnerFilterFromHash() {
    const hashMatch = _hash.match(/^#pbf~(.+)$/);
    if (!hashMatch) return;

    const partnerShortName = decodeURIComponent(hashMatch[1]);
    const itemSelector = `.pb-coupon-center__filter-item[data-value="${CSS.escape(partnerShortName)}"]`;

    const applyFilter = (attempt = 0) => {
      if (attempt > 20) return;

      const filterItem = document.querySelector(itemSelector);
      if (!filterItem) {
        setTimeout(() => applyFilter(attempt + 1), 500);
        return;
      }

      if (filterItem.classList.contains('pb-coupon-center__filter-item_selected')) {
        scrollToNotActivated();
        return;
      }

      // Open dropdown first if collapsed
      if (filterItem.offsetParent === null) {
        document.querySelector('.pb-coupon-center__filter-header')?.click();
        setTimeout(() => { filterItem.click(); setTimeout(() => verifyOrRetry(filterItem, attempt), 600); }, 350);
      } else {
        filterItem.click();
        setTimeout(() => verifyOrRetry(filterItem, attempt), 600);
      }
    };

    function verifyOrRetry(filterItem, attempt) {
      if (filterItem.classList.contains('pb-coupon-center__filter-item_selected')) {
        scrollToNotActivated();
      } else {
        applyFilter(attempt + 1);
      }
    }

    setTimeout(() => applyFilter(0), 800);
  }

  // ----------------------------------------------------------
  // Auto-redirect via affiliate URL
  // Triggered when the URL hash #pb-autoclick is set.
  // Navigates the current tab directly to the affiliate URL –
  // no background script, no popup blocker issue.
  // ----------------------------------------------------------
  function handleShopAutoClick() {
    if (!_hash.includes('pb-autoclick')) {
      console.log('[PAYBACK] handleShopAutoClick: kein #pb-autoclick Hash (hash war:', _hash, ')');
      return;
    }

    history.replaceState(null, '', window.location.pathname);

    // Don't auto-redirect if not logged in – points wouldn't be earned
    const cl = document.body.classList;
    const isLoggedIn = cl.contains('logged-in') || cl.contains('js-logged-in')
                    || cl.contains('weak-logged-in') || cl.contains('js-weak-logged-in')
                    || !!document.querySelector('a[href*="action=Logout"]');
    if (!isLoggedIn) {
      console.log('[PAYBACK] Nicht eingeloggt – Auto-Redirect abgebrochen');
      showBanner('Bitte zuerst einloggen, um °Punkte zu sammeln!', true, true);
      return;
    }

    showBanner('Weiterleitung wird vorbereitet…', false, true);
    console.log('[PAYBACK] handleShopAutoClick: suche Affiliate-URL…');

    const doRedirect = (attempt = 0) => {
      // Primary: read URL directly from form action (already in server-rendered HTML)
      const form = document.querySelector('#shopNowForm');
      const affiliateUrl = form?.action;
      console.log('[PAYBACK] Versuch', attempt, '| form:', !!form, '| action:', affiliateUrl?.substring(0, 60));

      if (affiliateUrl && affiliateUrl.startsWith('http')) {
        console.log('[PAYBACK] Weiterleitung zu:', affiliateUrl.substring(0, 80));
        showBanner('Weiterleitung aktiv ✓');
        // Navigate current tab – no popup blocker, no background needed
        window.location.href = affiliateUrl;
        return;
      }

      // Fallback: parse jtsURL from .jts[data-tracking]
      const jtsSection = document.querySelector('.jts[data-tracking]');
      if (jtsSection) {
        let tracking = {};
        try { tracking = JSON.parse(jtsSection.dataset.tracking); } catch (e) {
          console.log('[PAYBACK] JSON parse Fehler:', e.message);
        }
        const jtsUrl = tracking.jtsURL || tracking.jtsUrl;
        if (jtsUrl) {
          console.log('[PAYBACK] Fallback jtsURL gefunden');
          showBanner('Weiterleitung aktiv ✓');
          window.location.href = jtsUrl;
          return;
        }
      }

      // Fallback 2: direct "Zum Online Shop" link on /partner/ pages
      // (e.g. /partner/otto – has no #shopNowForm, only an <a> link)
      const shopLink = document.querySelector('a[title="Zum Online Shop"]')
                    || document.querySelector('.pb-panorama-strap__button-wrapper a[href^="https://"]');
      if (shopLink) {
        const shopLinkUrl = shopLink.getAttribute('href');
        if (shopLinkUrl && shopLinkUrl.startsWith('http') && !shopLinkUrl.includes('payback.at')) {
          console.log('[PAYBACK] Fallback partner-shopLink gefunden:', shopLinkUrl.substring(0, 60));
          showBanner('Weiterleitung aktiv ✓');
          window.location.href = shopLinkUrl;
          return;
        }
      }

      if (attempt < 20) {
        setTimeout(() => doRedirect(attempt + 1), 400);
      } else {
        console.log('[PAYBACK] Kein Affiliate-Link gefunden nach', attempt, 'Versuchen');
        showBanner('Affiliate-Link nicht gefunden – bitte manuell klicken', true);
      }
    };

    setTimeout(() => doRedirect(), 500);
  }

  // ----------------------------------------------------------
  // Listen for coupon activation events from MAIN world script
  // (intercept-activation.js patches XHR.send in the page context)
  // ----------------------------------------------------------
  function interceptActivationRequests() {
    window.addEventListener('message', (event) => {
      if (event.source !== window) return;
      if (event.data?.type !== 'PAYBACK_COUPON_ACTIVATED') return;

      const { couponId, partnerShortName } = event.data;
      console.log('[PAYBACK] Coupon-Aktivierung erkannt:', couponId, partnerShortName);

      chrome.runtime.sendMessage({
        type: 'COUPON_ACTIVATED',
        couponId: String(couponId),
        partnerShortName: partnerShortName || null,
      });
    });
  }

  // ----------------------------------------------------------
  // Activation tab (/coupons#pb-activate, opened by background.js)
  // ALWAYS reports the result in exactly one message – even when not
  // logged in or there is nothing to do – so the tab is closed right away
  // and the coupon cache is written only once (no overlay flicker).
  // ----------------------------------------------------------
  async function runActivationTab() {
    let activatedIds = [];
    let loggedIn = true;
    try {
      loggedIn = isLoggedInOnCouponsPage();
      if (!loggedIn) {
        // Don't catch up unexpectedly later – the user starts again once logged in
        await chrome.storage.local.remove('pendingActivations');
        showBanner('Nicht eingeloggt – eCoupons können nicht aktiviert werden', true);
        return;
      }
      activatedIds = await executePendingActivations();
    } catch (e) {
      console.log('[PAYBACK] Aktivierung fehlgeschlagen:', e?.message || e);
    } finally {
      chrome.runtime.sendMessage({ type: 'PENDING_ACTIVATIONS_DONE', activatedIds, loggedIn });
    }
  }

  // ----------------------------------------------------------
  // Background activation of pending eCoupons
  // Reads pendingActivations from storage, extracts the session tokens directly
  // from the page script (PB.config) and sends a POST to ?:action=CapiProxy for
  // each coupon. Returns the IDs of the successfully activated coupons.
  // ----------------------------------------------------------
  async function executePendingActivations() {
    const { pendingActivations } = await chrome.storage.local.get(['pendingActivations']);
    if (!Array.isArray(pendingActivations) || pendingActivations.length === 0) return [];

    // Remove from storage right away to prevent double execution
    await chrome.storage.local.remove('pendingActivations');

    // Extract the identity token from PB.config in the page HTML:
    // "identity":{"salt":"<identityKey>","hash":"<identityValue>"}
    let identityKey = '', identityValue = '';
    for (const script of document.querySelectorAll('script:not([src])')) {
      const m = script.textContent.match(/"identity"\s*:\s*\{\s*"salt"\s*:\s*"([^"]+)"\s*,\s*"hash"\s*:\s*"([^"]+)"/);
      if (m) { identityKey = m[1]; identityValue = m[2]; break; }
    }

    if (!identityKey || !identityValue) {
      console.log('[PAYBACK] Identity-Token nicht gefunden – Aktivierung abgebrochen');
      showBanner('Aktivierung nicht möglich – bitte auf payback.at neu einloggen', true);
      return [];
    }

    console.log('[PAYBACK] Aktiviere', pendingActivations.length, 'Coupon(s) im Hintergrund…');

    const activatedIds = [];
    for (const { couponId, partnerShortName } of pendingActivations) {
      try {
        const body = new URLSearchParams({
          'capiCallData[couponId]': String(couponId),
          'capiCallData[partnerShortName]': partnerShortName,
          'capiCallData[ExtintServiceName]': 'activateCoupon',
          identityValue,
          identityKey,
        });

        const resp = await fetch('https://www.payback.at/?:action=CapiProxy', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: body.toString(),
          credentials: 'include',
        });

        if (resp.ok) {
          // Collected instead of reported one by one: a single storage write at the end
          activatedIds.push(String(couponId));
          console.log('[PAYBACK] Coupon', couponId, '(', partnerShortName, ') aktiviert ✓');
        } else {
          console.log('[PAYBACK] Coupon', couponId, 'Fehler:', resp.status);
        }
      } catch (e) {
        console.log('[PAYBACK] Coupon', couponId, 'Exception:', e.message);
      }
    }

    showBanner(`${activatedIds.length} von ${pendingActivations.length} eCoupon(s) aktiviert ✓`);
    return activatedIds;
  }

  function scrollToNotActivated() {
    setTimeout(() => {
      // Scroll to "Nicht aktivierte eCoupons" section
      const el = document.querySelector('[data-locator="occNotActivated"]')
               || document.querySelector('.pb-coupon-center__columns-not-activated');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 400);
  }

  // ----------------------------------------------------------
  // Small status banner
  // persistent = true → stays until the next call
  // ----------------------------------------------------------
  function showBanner(text, isWarning = false, persistent = false) {
    if (_activeBanner) { try { _activeBanner.remove(); } catch {} }
    const banner = document.createElement('div');
    banner.style.cssText = `
      position: fixed; bottom: 20px; right: 20px; z-index: 99999;
      background: ${isWarning ? '#E87722' : '#0046AA'};
      color: white; padding: 10px 16px; border-radius: 8px;
      font-family: Arial, sans-serif; font-size: 13px;
      box-shadow: 0 2px 8px rgba(0,0,0,0.3);
      transition: opacity 0.5s ease;
    `;
    banner.textContent = `PAYBACK Helper: ${text}`;
    document.body.appendChild(banner);
    _activeBanner = banner;
    if (!persistent) {
      setTimeout(() => { banner.style.opacity = '0'; }, 2500);
      setTimeout(() => { if (_activeBanner === banner) _activeBanner = null; banner.remove(); }, 3100);
    }
  }
})();
