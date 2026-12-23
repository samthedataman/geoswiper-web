// Android's Play prompt is conditional. Keep a direct, user-initiated store
// link for devices where Chrome does not supply a native install event.
(function () {
  'use strict';
  var ua = navigator.userAgent;
  var platform = navigator.userAgentData && navigator.userAgentData.platform;
  var android = platform ? platform === 'Android' : /Android/i.test(ua);
  if (!android || !/Chrome\//.test(ua) || /; wv\)|SamsungBrowser|EdgA\/|OPR\//.test(ua)) return;
  if (window.top !== window || !window.matchMedia('(display-mode: browser)').matches) return;

  var header = document.querySelector('.site-header');
  var host = header || document.getElementById('lobby');
  if (!host) return;
  var packageId = 'com.geoswipe.app';
  var listing = 'https://play.google.com/store/apps/details?id=' + packageId;
  var dismissed = 'geoswiper:play-offer-dismissed';
  var nativeEvent = null;
  var closed = false;
  try { closed = localStorage.getItem(dismissed) === '1'; } catch (_) {}

  // Marketing pages can request Google Play. /play/ keeps its own manifest
  // and its own beforeinstallprompt handler for installing the web game.
  if (header) {
    window.addEventListener('beforeinstallprompt', function (event) {
      if (!event.platforms || !event.platforms.includes('play')) return;
      event.preventDefault();
      if (!closed) nativeEvent = event;
    });
    document.querySelector('link[rel="manifest"]').href = '/android.webmanifest';
  }
  if (closed) return;

  var offer = document.createElement('aside');
  offer.className = 'android-offer';
  offer.setAttribute('aria-label', 'GeoSwiper for Android');
  offer.innerHTML =
    '<div class="android-offer-inner">' +
      '<img src="/icon-192.png" alt="" width="48" height="48">' +
      '<div class="android-copy"><strong>GeoSwiper</strong><span>Free on Google Play</span></div>' +
      '<a class="android-get" aria-label="Get GeoSwiper on Google Play">Get app</a>' +
      '<button type="button" class="android-close" aria-label="Dismiss Android app banner">' +
        '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>' +
      '</button>' +
    '</div>';
  var get = offer.querySelector('.android-get');
  var close = offer.querySelector('.android-close');
  get.href = listing;
  function hide(remember) {
    closed = true;
    nativeEvent = null;
    offer.remove();
    if (remember) {
      try { localStorage.setItem(dismissed, '1'); } catch (_) {}
    }
  }
  close.addEventListener('click', function () {
    hide(true);
    var next = document.querySelector(header ? '.site-header .play-link' : '#daily');
    if (next) next.focus({preventScroll:true});
  });
  get.addEventListener('click', async function (event) {
    if (!nativeEvent || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    var prompt = nativeEvent;
    nativeEvent = null;
    try {
      await prompt.prompt();
      var result = await prompt.userChoice;
      if (result && result.outcome === 'accepted') hide(true);
    } catch (_) {
      if (!closed) window.location.assign(listing);
    }
  });
  function refresh() {
    if (!closed) offer.hidden = !navigator.onLine;
  }
  window.addEventListener('offline', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('storage', function (e) {
    if (e.key === dismissed && e.newValue === '1') hide(false);
  });
  window.addEventListener('pageshow', function () {
    try { if (localStorage.getItem(dismissed) === '1') hide(false); } catch (_) {}
  });
  refresh();
  host.prepend(offer);
  if (navigator.getInstalledRelatedApps) {
    navigator.getInstalledRelatedApps().then(function (apps) {
      if (apps.some(function (app) { return app.platform === 'play' && app.id === packageId; })) hide(false);
    }).catch(function () {});
  }
})();
