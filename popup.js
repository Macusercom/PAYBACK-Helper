// ============================================================
// PAYBACK Helper – popup logic
// domain-map.js is loaded first: provides PAYBACK_DOMAIN_LOOKUP, normalizeName,
// matchShop and isActivatableNow
// ============================================================

document.addEventListener('DOMContentLoaded', async () => {
  const {
    shops = [], coupons = [],
    shopsLastFetch, couponsLastFetch, couponsLoggedIn,
    pointsBalance, activationRunning,
  } = await chrome.storage.local.get([
    'shops', 'coupons', 'shopsLastFetch', 'couponsLastFetch', 'couponsLoggedIn',
    'pointsBalance', 'activationRunning',
  ]);

  // Show points balance in header if available
  if (typeof pointsBalance === 'number') {
    const pointsEl = document.getElementById('points-display');
    if (pointsEl) {
      const euros = (pointsBalance / 100).toFixed(2).replace('.', ',');
      pointsEl.textContent = `${pointsBalance.toLocaleString('de-AT')} °P ≈ ${euros} €`;
      pointsEl.style.display = 'block';
    }
  }

  if (!shopsLastFetch || shops.length === 0) {
    show('view-no-data');
    setupRefreshButton();
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let parsedUrl;
  try { parsedUrl = new URL(tab?.url); } catch {}

  const shop = parsedUrl ? matchShop(parsedUrl.hostname, shops) : null;

  if (!shop) {
    show('view-no-match');
    document.getElementById('footer-no-match').innerHTML =
      buildFooter(shopsLastFetch, couponsLastFetch, couponsLoggedIn);
    setupRefreshButton();
    setupOverlayToggle();
    setupAutoActivateSelect();
    return;
  }

  show('view-match');
  document.getElementById('shop-name').textContent   = shop.name;
  document.getElementById('shop-points').textContent = shop.points;
  document.getElementById('shop-link').href          = shop.paybackUrl + '#pb-autoclick';

  const matchingCoupons = coupons.filter(c => c.partnerShortName === shop.partnerShortName);
  renderCoupons(matchingCoupons, couponsLoggedIn, !!activationRunning);
  document.getElementById('footer-match').innerHTML =
    buildFooter(shopsLastFetch, couponsLastFetch, couponsLoggedIn);
  setupRefreshButton();
  setupOverlayToggle();
  setupAutoActivateSelect();
});

// ---- Render coupons ----

function renderCoupons(coupons, couponsLoggedIn, activationRunning) {
  const section = document.getElementById('coupons-section');

  if (couponsLoggedIn === false) {
    section.innerHTML = `
      <div class="login-warning">
        ⚠ eCoupons nicht geladen –
        <a href="https://www.payback.at/coupons" target="_blank">Bitte einloggen</a>
      </div>`;
    return;
  }

  if (coupons.length === 0) {
    section.innerHTML = `<div class="no-coupons-note">Kein eCoupon für diesen Shop verfügbar</div>`;
    return;
  }

  const comingSoon  = coupons.filter(c =>  c.comingSoon);
  const unactivated = coupons.filter(c => !c.activated && !c.comingSoon);
  const activated   = coupons.filter(c =>  c.activated);
  // Only coupons activatable right now: no expired ones, no "coming soon" ones
  const activatable = coupons.filter(isActivatableNow);
  let html = '';

  if (unactivated.length > 0) {
    html += `<div class="coupons-header">⚠ Nicht aktivierte eCoupons</div>`;
    if (activatable.length > 0) {
      html += activationRunning
        ? `<button class="btn-activate-all" id="btn-activate-all" disabled>⚡ Wird aktiviert…</button>`
        : `<button class="btn-activate-all" id="btn-activate-all">
            ⚡ Alle ${activatable.length > 1 ? activatable.length + ' eCoupons' : 'eCoupons'} automatisch aktivieren
          </button>`;
    }
    unactivated.forEach(c => { html += buildCouponCard(c, 'unactivated'); });
  }
  if (activated.length > 0) {
    html += `<div class="coupons-header">✓ Aktivierte eCoupons</div>`;
    activated.forEach(c => { html += buildCouponCard(c, 'activated'); });
  }
  if (comingSoon.length > 0) {
    html += `<div class="coupons-header">🕐 In Kürze verfügbar</div>`;
    comingSoon.forEach(c => { html += buildCouponCard(c, 'coming-soon'); });
  }

  section.innerHTML = html;

  // Event listener for the "activate all" button
  const activateAllBtn = document.getElementById('btn-activate-all');
  if (activateAllBtn && !activateAllBtn.disabled) {
    activateAllBtn.addEventListener('click', () => {
      const toActivate = activatable
        .map(c => ({ couponId: c.couponID, partnerShortName: c.partnerShortName }));
      if (toActivate.length === 0) return;
      chrome.runtime.sendMessage({ type: 'ACTIVATE_ALL_COUPONS', coupons: toActivate });
      activateAllBtn.textContent = '⚡ Wird aktiviert…';
      activateAllBtn.disabled = true;
    });
  }
}

function buildCouponCard(coupon, type) {
  const validTo = formatDate(coupon.validTo);
  // URL to payback.at/coupons with partner pre-filtered and scrolled to "nicht aktiviert"
  const filterUrl = `https://www.payback.at/coupons#pbf~${encodeURIComponent(coupon.partnerShortName)}`;

  const isExpired = coupon.validTo ? new Date(coupon.validTo).getTime() < Date.now() : false;

  let statusHtml = '';
  if (type === 'coming-soon') {
    const activeFrom = formatDate(coupon.validFrom);
    statusHtml = `<div class="coupon-coming-soon-note">🕐 Aktivierbar ab ${activeFrom}</div>`;
  } else if (type === 'unactivated') {
    if (!isExpired) {
      statusHtml = `<a href="${filterUrl}" target="_blank" class="btn-activate">Jetzt aktivieren →</a>`;
    } else {
      type = 'expired';
      statusHtml = `<div class="coupon-expired-note">⏰ Aktivierungszeitraum abgelaufen</div>`;
    }
  } else {
    statusHtml = `<div class="coupon-activated-badge">✓ Bereits aktiviert</div>`;
  }

  return `
    <div class="coupon-card ${type}">
      <div class="coupon-headline">${esc(coupon.headline)}</div>
      ${coupon.subline ? `<div class="coupon-subline">${esc(coupon.subline)}</div>` : ''}
      ${validTo        ? `<div class="coupon-validity">Gültig bis ${validTo}</div>` : ''}
      ${statusHtml}
    </div>`;
}

// ---- Footer with timestamps + refresh button ----

function buildFooter(shopsLastFetch, couponsLastFetch, couponsLoggedIn) {
  const shopsAge   = shopsLastFetch   ? formatAge(shopsLastFetch)   : 'nie';
  const couponsAge = couponsLastFetch ? formatAge(couponsLastFetch) : 'nie';
  const staleClass = (isStale(shopsLastFetch) || isStale(couponsLastFetch)) ? 'stale' : '';

  const couponStatus = couponsLoggedIn === false
    ? `<span class="warn">nicht eingeloggt</span>`
    : couponsAge;

  const loginHint = couponsLoggedIn === false
    ? `<div class="login-warning">⚠ Bitte auf <a href="https://www.payback.at/coupons" target="_blank">payback.at</a> einloggen, damit eCoupons geladen werden können.</div>`
    : '';

  return `
    ${loginHint}
    <label class="overlay-toggle">
      <input type="checkbox" class="chk-overlay">
      <span>°P Overlay auf Websites anzeigen</span>
    </label>
    <label class="overlay-toggle">
      <span>eCoupons automatisch aktivieren:</span>
      <select class="sel-auto-activate">
        <option value="off">Aus</option>
        <option value="site">Nur aktueller Shop</option>
        <option value="all">Alle</option>
      </select>
    </label>
    <div class="footer-timestamps ${staleClass}">
      Shops: ${shopsAge} · Coupons: ${couponStatus}
    </div>
    <div class="footer-actions">
      <button class="btn-refresh" title="Shops + eCoupons im Hintergrund aktualisieren">↺ Aktualisieren</button>
    </div>`;
}

function setupRefreshButton() {
  // There can be multiple refresh buttons (no-data view + footer), attach to all
  document.querySelectorAll('.btn-refresh').forEach(btn => {
    btn.addEventListener('click', () => {
      // Disable all refresh buttons
      document.querySelectorAll('.btn-refresh').forEach(b => {
        b.textContent = '↺ Wird aktualisiert…';
        b.disabled = true;
      });

      // The background opens the pages as tracked refresh tabs (reliably closed
      // again). Content scripts deliver the data → storage update
      // → popup reloads.
      chrome.runtime.sendMessage({ type: 'REFRESH_NOW' }, res => {
        if (chrome.runtime.lastError || !res?.started) {
          // Cooldown (just refreshed) or error → re-enable the buttons
          document.querySelectorAll('.btn-refresh').forEach(b => {
            b.textContent = '↺ Gerade aktualisiert';
            b.disabled = false;
          });
        }
      });
    });
  });
}

function setupOverlayToggle() {
  const chk = document.querySelector('.chk-overlay');
  if (!chk) return;
  // Read current setting (default: enabled)
  chrome.storage.local.get(['overlayEnabled'], ({ overlayEnabled }) => {
    chk.checked = overlayEnabled !== false; // default true
  });
  chk.addEventListener('change', () => {
    chrome.storage.local.set({ overlayEnabled: chk.checked });
  });
}

function setupAutoActivateSelect() {
  const sel = document.querySelector('.sel-auto-activate');
  if (!sel) return;
  // Default: off – it activates eCoupons in the PAYBACK account without asking.
  // background.js starts the activation itself (storage.onChanged).
  chrome.storage.local.get(['autoActivateMode'], ({ autoActivateMode }) => {
    sel.value = ['site', 'all'].includes(autoActivateMode) ? autoActivateMode : 'off';
  });
  sel.addEventListener('change', () => {
    chrome.storage.local.set({ autoActivateMode: sel.value });
  });
}

// Listen for storage changes to update the popup live after refresh.
// Debounced: several changes in quick succession (e.g. coupons +
// activationRunning at the end of an activation) trigger only ONE reload.
let _reloadTimer = null;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.shopsLastFetch || changes.couponsLastFetch || changes.couponsLoggedIn
      || changes.coupons || changes.activationRunning) {
    clearTimeout(_reloadTimer);
    _reloadTimer = setTimeout(() => window.location.reload(), 300);
  }
});

// ---- Helpers ----

function show(id) {
  ['view-loading','view-no-data','view-no-match','view-match'].forEach(v => {
    document.getElementById(v)?.classList.toggle('hidden', v !== id);
  });
}

function formatDate(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('de-AT', { day:'2-digit', month:'2-digit', year:'numeric' }); }
  catch { return ''; }
}

function formatAge(ts) {
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1)  return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const h = Math.round(m / 60);
  if (h < 24) return `vor ${h} Std.`;
  return `vor ${Math.round(h/24)} Tag(en)`;
}

function isStale(ts) {
  return !ts || (Date.now() - ts) > 25 * 3600 * 1000;
}

function esc(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
