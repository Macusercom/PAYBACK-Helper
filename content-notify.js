// ============================================================
// PAYBACK Helper – shop overlay on partner websites
// Runs on all pages except www.payback.at (the reward shop on
// praemien.payback.at is included)
// domain-map.js is loaded first (PAYBACK_DOMAIN_LOOKUP, normalizeName,
// matchShop, couponsForShop, isActivatableNow)
// ============================================================

(function () {
  if (window !== window.top) return; // No iframes

  const hostname   = window.location.hostname;
  const dismissKey = `pb_dismissed_${hostname}`;

  const COLOR_ORANGE = '#E87722';
  const COLOR_GREEN  = '#2E7D32';
  const COLOR_BLUE   = '#0046AA';

  let _widget            = null;  // overlay element (created once, afterwards only refilled)
  let _toggleBtn         = null;  // small °P button after closing
  let _currentShop       = null;
  let _latestCoupons     = [];    // always kept up to date by the storage listener
  let _couponsLoggedIn   = null;
  let _couponsLastFetch  = null;
  let _activationRunning = false;
  let _renderedSig       = '';    // state of the last rendered content
  let _renderTimer       = null;
  let _checking          = false;

  setTimeout(checkAndShow, 1200);

  async function checkAndShow() {
    if (_checking || _widget || _toggleBtn) return;
    _checking = true;
    try {
      const {
        shops = [], coupons = [], shopsLastFetch, couponsLastFetch, couponsLoggedIn,
        overlayEnabled, activationRunning, [dismissKey]: wasDismissed,
      } = await chrome.storage.local.get([
        'shops', 'coupons', 'shopsLastFetch', 'couponsLastFetch', 'couponsLoggedIn',
        'overlayEnabled', 'activationRunning', dismissKey,
      ]);

      // Overlay disabled via popup toggle (default: enabled)
      if (overlayEnabled === false) return;
      if (!shopsLastFetch || shops.length === 0) return;

      const shop = matchShop(hostname, shops);
      if (!shop) return;

      _currentShop       = shop;
      _latestCoupons     = couponsForShop(shop, coupons);
      _couponsLoggedIn   = couponsLoggedIn;
      _couponsLastFetch  = couponsLastFetch;
      _activationRunning = !!activationRunning;

      if (_widget || _toggleBtn) return; // shown elsewhere in the meantime
      if (wasDismissed) {
        // Dismissed earlier – only show the small toggle button
        showToggle();
      } else {
        showOverlay();
      }
    } catch {
      // Extension was reloaded – this content script is orphaned
    } finally {
      _checking = false;
    }
  }

  // React to storage changes: coupons, login state, activation, toggle
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;

    if (changes.overlayEnabled) {
      // Overlay switched off → remove everything immediately
      if (changes.overlayEnabled.newValue === false) {
        removeAll();
        return;
      }
      // Overlay switched on → show the overlay
      if (changes.overlayEnabled.newValue === true) {
        chrome.storage.local.remove(dismissKey);
        if (_toggleBtn) { _toggleBtn.remove(); _toggleBtn = null; }
        if (_currentShop) showOverlay();
        else checkAndShow(); // first time – load shop data
        return;
      }
    }

    if (changes.couponsLoggedIn)   _couponsLoggedIn   = changes.couponsLoggedIn.newValue;
    if (changes.couponsLastFetch)  _couponsLastFetch  = changes.couponsLastFetch.newValue;
    if (changes.activationRunning) _activationRunning = !!changes.activationRunning.newValue;

    if (!_currentShop) {
      // Shop list arrived only after the page loaded (e.g. first install)
      if (changes.shops) checkAndShow();
      return;
    }

    if (changes.shops) {
      // The shop's points/URL may have changed
      const updated = matchShop(hostname, changes.shops.newValue || []);
      if (updated) _currentShop = updated;
    }
    if (changes.coupons) {
      _latestCoupons = couponsForShop(_currentShop, changes.coupons.newValue || []);
    }

    if (changes.coupons || changes.couponsLoggedIn || changes.couponsLastFetch
        || changes.activationRunning || changes.shops) {
      scheduleUpdate();
    }
  });

  // ----------------------------------------------------------
  // Debounce updates: during an activation several storage changes arrive
  // in quick succession (coupons, activationRunning, ...). The overlay is
  // rendered only once, and only if something visible changed for THIS
  // shop – changes to other partners' coupons ("all" mode) leave the
  // overlay untouched.
  // ----------------------------------------------------------
  function scheduleUpdate() {
    clearTimeout(_renderTimer);
    _renderTimer = setTimeout(applyUpdate, 150);
  }

  function applyUpdate() {
    if (_widget && document.contains(_widget)) {
      if (stateSignature() !== _renderedSig) renderWidget();
    } else if (_toggleBtn && document.contains(_toggleBtn)) {
      _toggleBtn.style.background = accentColorFor(_latestCoupons);
    }
  }

  function stateSignature() {
    const s = _currentShop || {};
    return JSON.stringify([
      s.partnerShortName, s.name, s.points, s.paybackUrl,
      _couponsLoggedIn === false,
      isDataStale(),
      // Only relevant if this shop has an activate button
      _activationRunning && _latestCoupons.some(isActivatableNow),
      _latestCoupons.map(c => [
        c.couponID, !!c.activated, !!c.comingSoon, c.validFrom, c.validTo, c.headline, c.subline,
      ]),
    ]);
  }

  function isDataStale() {
    return !!_couponsLastFetch && (Date.now() - _couponsLastFetch) > 25 * 3600 * 1000;
  }

  function accentColorFor(coupons) {
    if (coupons.some(c => !c.activated && !c.comingSoon)) return COLOR_ORANGE;
    if (coupons.some(c => c.activated)) return COLOR_GREEN;
    return COLOR_BLUE;
  }

  function removeAll() {
    clearTimeout(_renderTimer);
    if (_widget) { _widget.remove(); _widget = null; }
    if (_toggleBtn) { _toggleBtn.remove(); _toggleBtn = null; }
  }

  // ----------------------------------------------------------
  // Small toggle button that stays after the widget is closed
  // ----------------------------------------------------------
  function showToggle() {
    if (_toggleBtn) return;
    const btn = document.createElement('button');
    _toggleBtn = btn;
    btn.title = 'PAYBACK Helper anzeigen';
    btn.textContent = '°P';
    btn.style.cssText = `
      position:fixed;bottom:20px;right:20px;z-index:2147483647;
      background:${accentColorFor(_latestCoupons)};color:white;border:none;border-radius:50%;
      width:40px;height:40px;font-size:13px;font-weight:bold;
      cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,0.3);
      display:flex;align-items:center;justify-content:center;
    `;
    btn.addEventListener('click', () => {
      btn.remove();
      _toggleBtn = null;
      chrome.storage.local.remove(dismissKey);
      showOverlay(); // always uses the current data
    });
    document.body.appendChild(btn);
  }

  // ----------------------------------------------------------
  // Overlay widget
  // The element is created only ONCE (with slide-in). Later updates only
  // replace its content – no animation, the scroll position is kept.
  // ----------------------------------------------------------
  function showOverlay() {
    if (!_currentShop) return;
    if (_widget && document.contains(_widget)) {
      renderWidget();
      return;
    }

    const widget = document.createElement('div');
    widget.id = 'pb-assistant-widget';
    widget.style.cssText = `
      position: fixed; bottom: 20px; right: 20px; z-index: 2147483647;
      width: 300px; max-height: calc(100vh - 40px); background: #fff; border-radius: 12px;
      box-shadow: 0 4px 20px rgba(0,0,0,0.25); overflow-y: auto; overflow-x: hidden;
      border: 2px solid ${COLOR_BLUE};
      font-family: Arial, Helvetica, sans-serif; font-size: 14px;
      animation: pb-slide-in 0.3s ease;
    `;
    // The style stays in the widget permanently – it is not replaced when
    // refilling, otherwise Chrome could restart the slide-in animation.
    const style = document.createElement('style');
    style.textContent = `
      @keyframes pb-slide-in { from{transform:translateY(20px);opacity:0} to{transform:translateY(0);opacity:1} }
      #pb-assistant-widget *{box-sizing:border-box;}
    `;
    const content = document.createElement('div');
    content.className = 'pb-content';
    widget.append(style, content);
    widget.addEventListener('animationend', () => { widget.style.animation = 'none'; }, { once: true });

    _widget = widget;
    renderWidget();
    document.body.appendChild(widget);
  }

  function renderWidget() {
    const widget = _widget;
    const shop   = _currentShop;
    if (!widget || !shop) return;
    const content = widget.querySelector('.pb-content');
    if (!content) return;

    const coupons     = _latestCoupons;
    const comingSoon  = coupons.filter(c =>  c.comingSoon);
    const unactivated = coupons.filter(c => !c.activated && !c.comingSoon);
    const activated   = coupons.filter(c =>  c.activated);
    const activatable = coupons.filter(isActivatableNow);
    const hasCoupons  = coupons.length > 0;
    const accentColor = accentColorFor(coupons);

    // Build coupon cards HTML
    let couponHtml = '';
    if (hasCoupons) {
      couponHtml += `<div style="padding:0 14px 14px;">`;

      if (unactivated.length > 0) {
        couponHtml += `<div style="font-size:11px;font-weight:bold;color:${COLOR_ORANGE};text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;">Nicht aktivierte eCoupons</div>`;
        if (activatable.length > 0) {
          const running = _activationRunning;
          const label = running
            ? '⚡ Wird aktiviert…'
            : `⚡ Alle ${activatable.length > 1 ? activatable.length + ' eCoupons' : 'eCoupons'} automatisch aktivieren`;
          couponHtml += `
            <button class="pb-activate-all-btn" ${running ? 'disabled' : ''} style="
              display:block;width:100%;margin-bottom:10px;padding:8px 12px;
              background:${COLOR_ORANGE};color:white;border:none;border-radius:6px;
              font-size:13px;font-weight:bold;cursor:${running ? 'default' : 'pointer'};text-align:center;
              opacity:${running ? '0.7' : '1'};
            ">${label}</button>`;
        }
        unactivated.forEach(c => {
          const validTo    = formatDate(c.validTo);
          const filterUrl  = `https://www.payback.at/coupons#pbf~${encodeURIComponent(c.partnerShortName)}`;
          const isExpired  = c.validTo ? new Date(c.validTo).getTime() < Date.now() : false;
          couponHtml += `
            <div style="background:#FFF3E0;border:1px solid ${COLOR_ORANGE};border-radius:8px;padding:10px 12px;margin-bottom:8px;">
              <div style="font-weight:bold;color:${COLOR_ORANGE};font-size:15px;">${esc(c.headline)}</div>
              ${c.subline ? `<div style="color:#444;font-size:12px;margin-top:2px;">${esc(c.subline)}</div>` : ''}
              ${validTo   ? `<div style="color:#888;font-size:11px;margin-top:4px;">Gültig bis ${validTo}</div>` : ''}
              ${!isExpired
                ? `<a href="${filterUrl}" target="_blank" style="display:inline-block;margin-top:8px;background:${COLOR_ORANGE};color:white;padding:5px 12px;border-radius:5px;text-decoration:none;font-size:12px;font-weight:bold;">Auf payback.at ansehen →</a>`
                : `<div style="color:#888;font-size:11px;margin-top:6px;">⏰ Aktivierungszeitraum abgelaufen</div>`
              }
            </div>`;
        });
      }

      if (activated.length > 0) {
        couponHtml += `<div style="font-size:11px;font-weight:bold;color:${COLOR_GREEN};text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;${unactivated.length > 0 ? 'margin-top:4px;' : ''}">Aktivierte eCoupons</div>`;
        activated.forEach(c => {
          const validTo = formatDate(c.validTo);
          couponHtml += `
            <div style="background:#E8F5E9;border:1px solid ${COLOR_GREEN};border-radius:8px;padding:10px 12px;margin-bottom:8px;">
              <div style="font-weight:bold;color:${COLOR_GREEN};font-size:15px;">${esc(c.headline)} ✓</div>
              ${c.subline ? `<div style="color:#444;font-size:12px;margin-top:2px;">${esc(c.subline)}</div>` : ''}
              ${validTo   ? `<div style="color:#888;font-size:11px;margin-top:4px;">Gültig bis ${validTo}</div>` : ''}
              <div style="color:${COLOR_GREEN};font-size:11px;margin-top:4px;font-weight:bold;">✓ Bereits aktiviert</div>
            </div>`;
        });
      }

      if (comingSoon.length > 0) {
        couponHtml += `<div style="font-size:11px;font-weight:bold;color:#3a5fa0;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:6px;${(unactivated.length > 0 || activated.length > 0) ? 'margin-top:4px;' : ''}">In Kürze verfügbar</div>`;
        comingSoon.forEach(c => {
          const activeFrom = formatDate(c.validFrom);
          const validTo    = formatDate(c.validTo);
          couponHtml += `
            <div style="background:#EEF2FA;border:1px solid #7A99CC;border-radius:8px;padding:10px 12px;margin-bottom:8px;">
              <div style="font-weight:bold;color:#3a5fa0;font-size:15px;">${esc(c.headline)}</div>
              ${c.subline ? `<div style="color:#444;font-size:12px;margin-top:2px;">${esc(c.subline)}</div>` : ''}
              ${validTo   ? `<div style="color:#888;font-size:11px;margin-top:4px;">Gültig bis ${validTo}</div>` : ''}
              <div style="color:#3a5fa0;font-size:11px;margin-top:4px;font-weight:bold;">🕐 Aktivierbar ab ${activeFrom}</div>
            </div>`;
        });
      }

      couponHtml += `</div>`;
    }

    const couponBadge = unactivated.length > 0
      ? `<div style="padding:0 14px 6px;color:${COLOR_ORANGE};font-size:12px;font-weight:bold;">⚠ ${unactivated.length} eCoupon${unactivated.length > 1 ? 's' : ''} nicht aktiviert!</div>`
      : activated.length > 0
        ? `<div style="padding:0 14px 6px;color:${COLOR_GREEN};font-size:12px;font-weight:bold;">✓ ${activated.length} eCoupon${activated.length > 1 ? 's' : ''} aktiviert</div>`
        : '';

    const scrollTop = widget.scrollTop;
    widget.style.borderColor = accentColor;
    content.innerHTML = `
      <div style="background:${accentColor};color:white;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;">
        <div>
          <span style="font-weight:bold;font-size:15px;">°P PAYBACK</span>
          <span style="margin-left:6px;font-size:13px;opacity:0.9;">${esc(shop.name)}</span>
        </div>
        <button class="pb-close-btn" style="background:none;border:none;cursor:pointer;color:white;font-size:20px;padding:0 4px;line-height:1;" title="Schließen">×</button>
      </div>

      <div style="padding:10px 14px ${hasCoupons ? '12px' : '18px'};display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="flex:1 1 auto;min-width:0;">
          ${shop.isRewardShop ? '' : '<div style="color:#555;font-size:12px;">Punkte sammeln</div>'}
          <div style="font-weight:bold;color:${COLOR_BLUE};font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(shop.points)}</div>
        </div>
        ${shop.isRewardShop ? '' : `<a href="${escAttr(shop.paybackUrl + '#pb-autoclick')}" target="_blank"
           style="flex:0 0 auto;background:${COLOR_BLUE};color:white;padding:7px 14px;border-radius:6px;text-decoration:none;font-size:13px;font-weight:bold;white-space:nowrap;">
          Über PAYBACK kaufen →
        </a>`}
      </div>

      ${couponBadge}
      ${couponHtml}
      ${buildWarnings()}
    `;
    widget.scrollTop = scrollTop;
    _renderedSig = stateSignature();

    content.querySelector('.pb-close-btn')?.addEventListener('click', () => {
      widget.style.transition = 'opacity 0.2s';
      widget.style.opacity = '0';
      chrome.storage.local.set({ [dismissKey]: true });
      setTimeout(() => {
        widget.remove();
        // Only reset if no new widget has been shown in the meantime
        if (_widget === widget) {
          _widget = null;
          showToggle();
        }
      }, 200);
    });

    const activateAllBtn = content.querySelector('.pb-activate-all-btn');
    if (activateAllBtn && !activateAllBtn.disabled) {
      activateAllBtn.addEventListener('click', () => {
        // Only coupons activatable right now: no expired ones, no "coming soon" ones
        const toActivate = _latestCoupons
          .filter(isActivatableNow)
          .map(c => ({ couponId: c.couponID, partnerShortName: c.partnerShortName }));
        if (toActivate.length === 0) return;
        try {
          chrome.runtime.sendMessage({ type: 'ACTIVATE_ALL_COUPONS', coupons: toActivate });
        } catch {
          return; // Extension was reloaded – page needs a reload
        }
        activateAllBtn.textContent = '⚡ Wird aktiviert…';
        activateAllBtn.disabled = true;
        activateAllBtn.style.opacity = '0.7';
        activateAllBtn.style.cursor = 'default';
      });
    }
  }

  function buildWarnings() {
    const warnings = [];
    if (_couponsLoggedIn === false) {
      warnings.push(`⚠ Nicht eingeloggt – <a href="https://www.payback.at/coupons" target="_blank" style="color:${COLOR_ORANGE};font-weight:bold;">einloggen</a> für eCoupons`);
    } else if (isDataStale()) {
      warnings.push('eCoupon-Daten älter als 24h – werden automatisch aktualisiert');
    }
    if (warnings.length === 0) return '';
    return `<div style="padding:4px 14px 10px;font-size:11px;color:${COLOR_ORANGE};text-align:center;">${warnings.join('<br>')}</div>`;
  }

  function formatDate(iso) {
    if (!iso) return '';
    try { return new Date(iso).toLocaleDateString('de-AT', { day:'2-digit', month:'2-digit', year:'numeric' }); }
    catch { return ''; }
  }

  function esc(str) {
    if (!str) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
  function escAttr(str) {
    if (!str) return '#';
    return String(str).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }
})();
