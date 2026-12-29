/* GeoSwiper — shared by every page. Progressive enhancement only.

   The App Store link. While this is empty every App Store button and plaque reads "Coming soon"
   and goes to the app section of the home page. Set it to the app's App Store address once the
   app is live, and they all read "Download on the App Store" and go there. */
var APP_STORE_URL = 'https://apps.apple.com/us/app/geoswiper/id6787602895';

(function () {
  'use strict';
  var d = document;
  function each(list, fn) { [].forEach.call(list, fn); }

  /* the App Store buttons (see APP_STORE_URL above) */
  var store = /^https:\/\/apps\.apple\.com\//.test(APP_STORE_URL) ? APP_STORE_URL : '';
  if (store) each(d.querySelectorAll('[data-app-store]'), function (el) {
    var a = el, line;
    if (el.tagName !== 'A') { /* a plaque: its contents become one link */
      a = d.createElement('a');
      a.className = 'plaque-a';
      while (el.firstChild) a.appendChild(el.firstChild);
      el.appendChild(a);
    }
    a.href = store;
    a.setAttribute('data-live', ''); /* lets the narrowest phones drop the top line (see .store in site.css) */
    line = a.querySelector('[data-store-line]');
    if (line) line.textContent = 'Download on the';
  });
})();

/* Keep the account entry current after returning from a browser game. */
window.addEventListener('pageshow', function () {
  var link = document.querySelector('.web-login');
  if (!link || !window.fetch) return;
  link.textContent = 'Log in';
  fetch('/api/browser/me', { cache: 'no-store', headers: { 'X-GeoSwipe-Client': 'web' } })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) { if (data && data.player) link.textContent = 'Profile'; })
    .catch(function () {});
});
