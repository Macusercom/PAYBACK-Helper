// ============================================================
// PAYBACK Helper – Background Service Worker
// ============================================================

// Load shared domain map (PAYBACK_DOMAIN_LOOKUP, normalizeName, matchShop,
// couponsForShop, isActivatableNow)
importScripts('domain-map.js');

// ---- Constants ----

const STALE_MS = 24 * 60 * 60 * 1000;          // data is considered stale after 24h
const AUTO_REFRESH_RETRY_MS = 60 * 60 * 1000;  // automatic refresh at most once per hour
const REFRESH_COOLDOWN_MS = 60 * 1000;         // guard against double refreshes (manual ones too)
const RECENT_ACTIVATION_MS = 30 * 60 * 1000;   // protect freshly activated coupons from stale page data

const URL_ALLE_SHOPS  = 'https://www.payback.at/online-punkten/alle-shops';
const URL_OVERVIEW    = 'https://www.payback.at/online-punkten';
const URL_COUPONS     = 'https://www.payback.at/coupons';
// #pb-activate marks the activation tab for content-payback.js
const URL_ACTIVATION  = 'https://www.payback.at/coupons#pb-activate';

const ALARM_COUPONS = 'refresh-coupons';
const ALARM_CLEANUP_PREFIX = 'cleanup-tab-';
const ALARM_ACTIVATION_PREFIX = 'activation-tab-';

// ---- Worker state ----
// Mirrored to chrome.storage.session so it survives a service worker restart
// (MV3 terminates the worker after ~30s of inactivity).

// Tabs opened for the data refresh – closed as soon as their data arrives.
let refreshTabIds = new Set();
// Tabs opened for background activation – stay open until
// PENDING_ACTIVATIONS_DONE so the fetch() requests can finish.
let activationTabIds = new Set();
let _lastRefreshTime = 0;

async function restoreWorkerState() {
  try {
    const data = await chrome.storage.session.get(['refreshTabIds', 'activationTabIds', 'lastRefreshTime']);
    // Merge instead of replace: onInstalled may already have registered tabs
    (data.refreshTabIds || []).forEach(id => refreshTabIds.add(id));
    (data.activationTabIds || []).forEach(id => activationTabIds.add(id));
    if (data.lastRefreshTime) _lastRefreshTime = Math.max(_lastRefreshTime, data.lastRefreshTime);
  } catch {}
  // Browser restart / aborted activation: reset a stuck flag
  if (activationTabIds.size === 0) {
    chrome.storage.local.set({ activationRunning: false }).catch(() => {});
  }
}
function persistTabSets() {
  chrome.storage.session.set({
    refreshTabIds: [...refreshTabIds],
    activationTabIds: [...activationTabIds],
  }).catch(() => {});
}
function persistRefreshTime() {
  chrome.storage.session.set({ lastRefreshTime: _lastRefreshTime }).catch(() => {});
}
const stateReady = restoreWorkerState();

// ---- Serialized storage updates ----
// All read-modify-write accesses (coupons, shops, pendingActivations) run one
// after another. Otherwise two handlers read the same old state and the second
// write overwrites the first (e.g. SHOPS_DATA vs. PARTNER_SHOPS_DATA, which
// arrive almost simultaneously from two refresh tabs).
let _writeChain = Promise.resolve();
function serialized(task) {
  const p = _writeChain
    .then(task)
    .catch(e => console.log('[PAYBACK] Storage-Update fehlgeschlagen:', e?.message || e));
  _writeChain = p;
  return p;
}

// ---- Install / Update ----

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') {
    // First install: load shops + coupons silently in the background
    refreshInBackground();
  } else if (reason === 'update') {
    // Old checkbox (autoActivateCoupons: true/false) → autoActivateMode select
    chrome.storage.local.get(['autoActivateCoupons', 'autoActivateMode'], data => {
      if (data.autoActivateCoupons === undefined) return;
      chrome.storage.local.remove('autoActivateCoupons');
      if (data.autoActivateCoupons === true && data.autoActivateMode === undefined) {
        chrome.storage.local.set({ autoActivateMode: 'all' });
      }
    });
  }
});

// ---- Refresh logic ----

// Opens payback.at pages in the background; content-payback.js extracts the data.
// Returns false if the cooldown applies.
function refreshInBackground({ shops = true, coupons = true } = {}) {
  const now = Date.now();
  if (now - _lastRefreshTime < REFRESH_COOLDOWN_MS) {
    console.log('[PAYBACK] Refresh übersprungen – letzter Refresh vor', Math.round((now - _lastRefreshTime) / 1000), 's');
    return false;
  }
  _lastRefreshTime = now;
  persistRefreshTime();
  console.log('[PAYBACK] Background-Refresh gestartet', { shops, coupons });

  if (shops) {
    // alle-shops = full list with partnerShortName in data-tracking
    // online-punkten = overview page also contains /partner/ shops like Otto
    openRefreshTab(URL_ALLE_SHOPS);
    openRefreshTab(URL_OVERVIEW);
  }
  if (coupons) {
    if (shops) {
      // Staggered via alarm (setTimeout is unreliable in MV3 service workers)
      chrome.alarms.create(ALARM_COUPONS, { delayInMinutes: 0.033 }); // ~2 seconds
    } else {
      openRefreshTab(URL_COUPONS);
    }
  }
  return true;
}

function openRefreshTab(url) {
  chrome.tabs.create({ url, active: false }, tab => {
    if (tab?.id) {
      refreshTabIds.add(tab.id);
      persistTabSets();
      // Fallback close via alarm in case the page doesn't send any data
      chrome.alarms.create(`${ALARM_CLEANUP_PREFIX}${tab.id}`, { delayInMinutes: 0.5 }); // 30s
    }
  });
}

function closeRefreshTab(tabId) {
  if (!refreshTabIds.has(tabId)) return;
  refreshTabIds.delete(tabId);
  persistTabSets();
  chrome.alarms.clear(`${ALARM_CLEANUP_PREFIX}${tabId}`);
  chrome.tabs.remove(tabId).catch(() => {});
}

// Only closes tabs the extension opened itself for the refresh.
// Previously every inactive payback.at tab was closed – including the user's
// own tabs (session restore, Cmd+click).
function autoCloseTab(tab) {
  if (tab?.id && refreshTabIds.has(tab.id)) closeRefreshTab(tab.id);
}

// Checked on every page load (http/https) – not only on known partner
// sites, otherwise new partners would never make it into the shop list.
async function refreshIfStale() {
  const { shopsLastFetch, couponsLastFetch, lastAutoRefresh = 0 } =
    await chrome.storage.local.get(['shopsLastFetch', 'couponsLastFetch', 'lastAutoRefresh']);
  const now = Date.now();
  const shopsStale   = !shopsLastFetch   || (now - shopsLastFetch)   > STALE_MS;
  const couponsStale = !couponsLastFetch || (now - couponsLastFetch) > STALE_MS;
  if (!shopsStale && !couponsStale) return;
  // When logged out, couponsLastFetch is never updated – without this guard
  // every page load would open background tabs again.
  if (now - lastAutoRefresh < AUTO_REFRESH_RETRY_MS) return;
  if (refreshInBackground({ shops: shopsStale, coupons: couponsStale })) {
    await chrome.storage.local.set({ lastAutoRefresh: now });
  }
}

// ---- Alarms ----

chrome.alarms.onAlarm.addListener(async alarm => {
  await stateReady;
  if (alarm.name === ALARM_COUPONS) {
    openRefreshTab(URL_COUPONS);
  } else if (alarm.name.startsWith(ALARM_CLEANUP_PREFIX)) {
    const tabId = parseInt(alarm.name.slice(ALARM_CLEANUP_PREFIX.length), 10);
    if (tabId) closeRefreshTab(tabId);
  } else if (alarm.name.startsWith(ALARM_ACTIVATION_PREFIX)) {
    // Fallback: force-close the activation tab after 2 minutes
    const tabId = parseInt(alarm.name.slice(ALARM_ACTIVATION_PREFIX.length), 10);
    if (tabId) finishActivationTab(tabId);
  }
});

// Remove tabs closed by the user (or the fallback) from tracking
chrome.tabs.onRemoved.addListener(async tabId => {
  await stateReady;
  if (refreshTabIds.delete(tabId)) {
    chrome.alarms.clear(`${ALARM_CLEANUP_PREFIX}${tabId}`);
    persistTabSets();
  }
  if (activationTabIds.has(tabId)) finishActivationTab(tabId);
});

// ---- Badge updates on navigation ----

function isHttpUrl(url) {
  return /^https?:\/\//i.test(url || '');
}
// Main site only – the reward shop (praemien.payback.at) is treated like a partner site
function isPaybackUrl(url) {
  try { return /^(www\.)?payback\.at$/i.test(new URL(url).hostname); } catch { return false; }
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  await stateReady;
  if (isHttpUrl(tab.url) && !isPaybackUrl(tab.url)) refreshIfStale();
  await updateBadge(tabId, tab.url);
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await stateReady;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.url) await updateBadge(tabId, tab.url);
  } catch {}
});

function refreshActiveBadge() {
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, tabs => {
    if (tabs?.[0]?.url) updateBadge(tabs[0].id, tabs[0].url);
  });
}

async function updateBadge(tabId, url) {
  const match = await findMatch(url);
  if (!match) {
    chrome.action.setBadgeText({ text: '', tabId }).catch(() => {});
    return;
  }

  autoActivate(match.coupons, 'site');

  // Same color logic as the overlay (content-notify.js)
  const hasUnactivated = match.coupons.some(c => !c.activated && !c.comingSoon);
  const hasActivated   = match.coupons.some(c => c.activated);
  const color = hasUnactivated ? '#E87722' // orange = activate!
              : hasActivated   ? '#2E7D32' // green = already active
              :                  '#0046AA'; // blue = shop only / coming soon
  chrome.action.setBadgeText({ text: '°P', tabId }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ color, tabId }).catch(() => {});
}

// ---- Match URL against stored shops ----

async function findMatch(url) {
  let parsedUrl;
  try { parsedUrl = new URL(url); } catch { return null; }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) return null;

  const { shops = [], coupons = [] } = await chrome.storage.local.get(['shops', 'coupons']);
  const shop = matchShop(parsedUrl.hostname, shops);
  if (!shop) return null;

  return { shop, coupons: couponsForShop(shop, coupons) };
}

// ---- Background eCoupon activation ----

// Opens a background tab on /coupons#pb-activate. content-payback.js activates
// all pendingActivations there and reports the result in ONE message
// (PENDING_ACTIVATIONS_DONE) – so the coupon cache is written only once and the
// overlay on the shop site is updated only once.
function activateInBackground(coupons) {
  if (!Array.isArray(coupons) || coupons.length === 0) return Promise.resolve();
  return serialized(async () => {
    // Merge with activations not yet picked up instead of overwriting them
    const { pendingActivations = [] } = await chrome.storage.local.get(['pendingActivations']);
    const byId = new Map(pendingActivations.map(c => [String(c.couponId), c]));
    coupons.forEach(c => byId.set(String(c.couponId), c));
    await chrome.storage.local.set({ pendingActivations: [...byId.values()], activationRunning: true });

    const tab = await chrome.tabs.create({ url: URL_ACTIVATION, active: false });
    if (tab?.id) {
      activationTabIds.add(tab.id);
      persistTabSets();
      // 2-minute fallback in case PENDING_ACTIVATIONS_DONE never arrives
      chrome.alarms.create(`${ALARM_ACTIVATION_PREFIX}${tab.id}`, { delayInMinutes: 2 });
    }
    console.log(`[PAYBACK] ${coupons.length} Coupon(s) zur Hintergrund-Aktivierung vorgemerkt`);
  });
}

function finishActivationTab(tabId) {
  const wasTracked = activationTabIds.delete(tabId);
  if (wasTracked) persistTabSets();
  chrome.alarms.clear(`${ALARM_ACTIVATION_PREFIX}${tabId}`);
  chrome.tabs.remove(tabId).catch(() => {});
  if (activationTabIds.size === 0) {
    chrome.storage.local.set({ activationRunning: false }).catch(() => {});
  }
}

// Marks coupons as activated – a single storage write for all IDs.
function markActivated(ids) {
  const idSet = new Set(ids.map(String));
  if (idSet.size === 0) return Promise.resolve();
  return serialized(async () => {
    const { coupons = [] } = await chrome.storage.local.get(['coupons']);
    const now = Date.now();
    let changed = 0;
    const updated = coupons.map(c => {
      if (idSet.has(String(c.couponID)) && !c.activated) {
        changed++;
        return { ...c, activated: true, activatable: false, activatedAt: now };
      }
      return c;
    });
    if (changed === 0) return;
    await chrome.storage.local.set({ coupons: updated });
    console.log(`[PAYBACK] ${changed} Coupon(s) als aktiviert markiert`);
    refreshActiveBadge();
  });
}

// Option "eCoupons automatisch aktivieren" (popup select, storage key autoActivateMode):
//   'off'  – never (default: it activates eCoupons in the PAYBACK account without asking)
//   'site' – when visiting a partner website, only that shop's eCoupons
//            (trigger: updateBadge, i.e. on every page load and tab switch)
//   'all'  – after every fresh coupon fetch, all activatable eCoupons
//            (trigger: COUPONS_DATA; activation tabs don't send COUPONS_DATA)
//
// Each coupon is attempted automatically only once per browser session.
// Without this guard, a failing coupon (stays inactive in storage) opened a
// new background tab on every tab switch in 'site' mode.
let _autoActivateBusy = false;

async function autoActivate(coupons, mode) {
  // Check synchronously before the first await: updateBadge often fires several
  // times in quick succession (onUpdated + onActivated, session restore with
  // many tabs). Skipped coupons are handled on the next trigger.
  if (_autoActivateBusy || activationTabIds.size > 0) return;
  _autoActivateBusy = true;
  try {
    const { autoActivateMode, couponsLoggedIn } =
      await chrome.storage.local.get(['autoActivateMode', 'couponsLoggedIn']);
    if (autoActivateMode !== mode || couponsLoggedIn === false) return;

    const { autoActivateAttempted = [] } = await chrome.storage.session.get(['autoActivateAttempted']);
    const attempted = new Set(autoActivateAttempted);
    const toActivate = coupons
      .filter(c => isActivatableNow(c) && !attempted.has(String(c.couponID)))
      .map(c => ({ couponId: c.couponID, partnerShortName: c.partnerShortName }));
    if (toActivate.length === 0) return;

    toActivate.forEach(c => attempted.add(String(c.couponId)));
    await chrome.storage.session.set({ autoActivateAttempted: [...attempted] });
    console.log(`[PAYBACK] Auto-Aktivierung (${mode}): ${toActivate.length} eCoupon(s)`);
    await activateInBackground(toActivate);
  } finally {
    _autoActivateBusy = false;
  }
}

// Apply a new selection immediately instead of waiting for the next trigger
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.autoActivateMode) return;
  await stateReady;
  const mode = changes.autoActivateMode.newValue;
  if (mode === 'all') {
    // Load a fresh coupon page; its COUPONS_DATA triggers the activation
    openRefreshTab(URL_COUPONS);
  } else if (mode === 'site') {
    refreshActiveBadge();
  }
});

// ---- Messages from content scripts + popup ----

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only handle messages once the tab sets are restored – otherwise refresh /
  // activation tabs would not be recognized right after a worker restart.
  stateReady.then(() => handleMessage(msg, sender, sendResponse));
  return msg?.type === 'REFRESH_NOW'; // only this message responds asynchronously
});

function handleMessage(msg, sender, sendResponse) {
  const tab = sender.tab;

  switch (msg?.type) {
    case 'SHOPS_DATA': {
      const fresh = Array.isArray(msg.data) ? msg.data : [];
      autoCloseTab(tab);
      // Don't store an empty list (maintenance page, layout change) – it would
      // delete all shops. shopsLastFetch stays old → retried later.
      if (fresh.length === 0) {
        console.log('[PAYBACK] Shop-Liste leer – gespeicherte Shops bleiben erhalten');
        return;
      }
      serialized(async () => {
        // Preserve partner shops (isPartnerPage: true) that are not in the new
        // list (e.g. Otto from /partner/).
        const { shops: existing = [] } = await chrome.storage.local.get(['shops']);
        const newPartners = new Set(fresh.map(s => s.partnerShortName));
        const preserved = existing.filter(s => s.isPartnerPage && !newPartners.has(s.partnerShortName));
        await chrome.storage.local.set({ shops: [...fresh, ...preserved], shopsLastFetch: Date.now() });
        console.log(`[PAYBACK] ${fresh.length} Shops gespeichert` + (preserved.length ? `, ${preserved.length} Partner-Shop(s) erhalten` : ''));
        refreshActiveBadge();
      });
      break;
    }

    case 'PARTNER_SHOPS_DATA': {
      // Partner shops from the /online-punkten overview page (e.g. Otto).
      // Only added if no entry with the same partnerShortName exists yet.
      const fresh = Array.isArray(msg.data) ? msg.data : [];
      autoCloseTab(tab);
      serialized(async () => {
        const { shops = [] } = await chrome.storage.local.get(['shops']);
        const existingPartners = new Set(shops.map(s => s.partnerShortName));
        const newShops = fresh.filter(s => !existingPartners.has(s.partnerShortName));
        if (newShops.length === 0) return;
        await chrome.storage.local.set({ shops: [...shops, ...newShops], shopsLastFetch: Date.now() });
        console.log(`[PAYBACK] ${newShops.length} Partner-Shop(s) ergänzt (${newShops.map(s => s.name).join(', ')})`);
        refreshActiveBadge();
      });
      break;
    }

    case 'COUPONS_DATA': {
      // Activation tabs no longer send COUPONS_DATA (content-payback.js); the check
      // stays as a safeguard: their DOM was loaded before the activation.
      if (activationTabIds.has(tab?.id)) return;

      // Not logged in: keep cached coupons (still useful for display), but mark
      // as logged out so popup/overlay show a warning.
      if (!msg.loggedIn) {
        chrome.storage.local.set({ couponsLoggedIn: false });
        autoCloseTab(tab);
        return;
      }

      const fresh = Array.isArray(msg.data) ? msg.data : [];
      serialized(async () => {
        const { coupons: existing = [] } = await chrome.storage.local.get(['coupons']);
        const now = Date.now();
        const existingById = new Map(existing.map(c => [String(c.couponID), c]));
        // Merge: keep coupons of partners missing from the new data – otherwise a
        // filtered page (e.g. only Gurkerl) would wipe out all the others.
        const newPartners = new Set(fresh.map(c => c.partnerShortName));
        const merged = [
          ...existing.filter(c => !newPartners.has(c.partnerShortName)),
          ...fresh.map(c => {
            // Just activated, but the page was loaded with the old state
            // (e.g. refresh tab running in parallel to the activation) → keep it activated.
            const prev = existingById.get(String(c.couponID));
            if (!c.activated && prev?.activatedAt && now - prev.activatedAt < RECENT_ACTIVATION_MS) {
              return { ...c, activated: true, activatable: false, comingSoon: false, activatedAt: prev.activatedAt };
            }
            return c;
          }),
        ].filter(c => {
          // Remove expired coupons
          if (!c.validTo) return true;
          const t = new Date(c.validTo).getTime();
          return isNaN(t) || t > now;
        });
        await chrome.storage.local.set({
          coupons: merged,
          couponsLastFetch: now,
          couponsLoggedIn: true,
        });
        console.log(`[PAYBACK] ${fresh.length} Coupons aktualisiert, ${merged.length} gesamt (abgelaufen entfernt)`);
        refreshActiveBadge();
      });
      // Fresh page data instead of merged: the cache may hold outdated coupons of other partners
      autoActivate(fresh, 'all');
      if (!msg.keepTabOpen) autoCloseTab(tab);
      break;
    }

    case 'REFRESH_TAB_DONE':
      // The coupon page has finished its points request as well
      autoCloseTab(tab);
      break;

    case 'ACTIVATE_ALL_COUPONS':
      activateInBackground(msg.coupons || []);
      break;

    case 'PENDING_ACTIVATIONS_DONE': {
      // Activation tab is done: store the result in one go, then close the tab.
      const ids = Array.isArray(msg.activatedIds) ? msg.activatedIds : [];
      if (msg.loggedIn === false) chrome.storage.local.set({ couponsLoggedIn: false });
      markActivated(ids).finally(() => {
        const isActivationTab = tab?.id && (activationTabIds.has(tab.id) || (sender.url || '').includes('#pb-activate'));
        if (isActivationTab) {
          finishActivationTab(tab.id);
          console.log(`[PAYBACK] Aktivierungs-Tab ${tab.id} geschlossen (${ids.length} aktiviert)`);
        }
      });
      break;
    }

    case 'COUPON_ACTIVATED':
      // Manual activation on payback.at (XHR intercept in intercept-activation.js)
      if (msg.couponId) markActivated([msg.couponId]);
      break;

    case 'REFRESH_NOW': {
      // Refresh button in the popup – tabs are tracked and reliably closed again
      const started = refreshInBackground();
      if (started) chrome.storage.local.set({ lastAutoRefresh: Date.now() });
      sendResponse({ started });
      break;
    }
  }
}
