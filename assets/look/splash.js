/* Shows the shared globe splash at the start of a page and again while a
   screen is still loading. The map calls NAVI_SPLASH.ready() when its first
   frame is up; other pages settle on load. */
(function () {
  'use strict';
  var root = document.documentElement;
  var splash = document.getElementById('boot') || document.getElementById('nv-splash');
  if (!splash || splash.dataset.ready) return;
  splash.dataset.ready = 'true';

  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mapHold = root.getAttribute('data-splash') === 'map';
  var continuing = root.classList.contains('nv-continuing');
  var style = getComputedStyle(root);
  function ms(name, fallback) {
    var raw = (style.getPropertyValue(name) || '').trim();
    var n = parseFloat(raw);
    if (!n) return fallback;
    return /ms$/.test(raw) ? n : n * 1000;
  }
  var globeMs = ms('--motion-globe', 2400);
  var shortMs = ms('--motion-cardrise', 550);
  var started = performance.now();
  var floorMs = reduced ? 0 : (continuing ? shortMs : globeMs);
  var holds = 0;
  var timer;
  var holdTimer;

  function showWait() {
    splash.classList.remove('nv-splash-out');
    splash.classList.add('is-wait');
    splash.hidden = false;
    splash.setAttribute('aria-hidden', 'false');
  }

  function dismiss() {
    if (holds > 0 || mapHold) return;
    window.clearTimeout(timer);
    var wait = Math.max(0, floorMs - (performance.now() - started));
    timer = window.setTimeout(function () {
      if (holds > 0 || mapHold) return;
      splash.classList.add('nv-splash-out');
      splash.setAttribute('aria-hidden', 'true');
      splash.dataset.settled = '1';
    }, wait);
  }

  window.NAVI_SPLASH = {
    hold: function () {
      holds += 1;
      if (splash.dataset.settled === '1') {
        started = performance.now();
        floorMs = reduced ? 0 : shortMs;
        splash.dataset.settled = '0';
      }
      showWait();
      if (!holdTimer) {
        holdTimer = window.setTimeout(function () {
          holds = 0;
          holdTimer = 0;
          dismiss();
        }, 15000);
      }
    },
    release: function () {
      holds = Math.max(0, holds - 1);
      if (holds) return;
      window.clearTimeout(holdTimer);
      holdTimer = 0;
      dismiss();
    },
    ready: function () {
      mapHold = false;
      dismiss();
    }
  };

  if (continuing) showWait();
  if (!mapHold) {
    if (document.readyState === 'complete') dismiss();
    else window.addEventListener('load', dismiss);
  }

  function loadingOn() {
    return !!document.querySelector('.navi-screen .state[data-state="loading"]:not([hidden])');
  }
  var loadingHeld = false;
  function syncLoading() {
    var on = loadingOn();
    if (on && !loadingHeld) {
      loadingHeld = true;
      window.NAVI_SPLASH.hold();
    } else if (!on && loadingHeld) {
      loadingHeld = false;
      window.NAVI_SPLASH.release();
    }
  }
  if (window.MutationObserver) {
    new MutationObserver(syncLoading).observe(root, {
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden', 'class']
    });
  }
  syncLoading();

  var screen = document.getElementById('appLoading');
  var frame = document.getElementById('appFrame');
  if (screen && frame) {
    frame.addEventListener('load', function () {
      screen.classList.add('nv-splash-out');
      screen.setAttribute('aria-hidden', 'true');
    });
  }

  window.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!(event.target instanceof Element)) return;
    var link = event.target.closest('a[href]');
    if (!link || link.hasAttribute('download') || link.hasAttribute('data-navi-no-loader')) return;
    if (link.getAttribute('aria-disabled') === 'true') return;
    var target = (link.getAttribute('target') || '_self').toLowerCase();
    if (target !== '_self') return;
    var url;
    try { url = new URL(link.href, window.location.href); } catch (error) { return; }
    if (url.origin !== window.location.origin) return;
    if (url.pathname === window.location.pathname && url.search === window.location.search) return;
    event.preventDefault();
    try { sessionStorage.setItem('navi-loader', String(Date.now())); } catch (error) {}
    showWait();
    var gone = false;
    var go = function () { if (!gone) { gone = true; window.location.assign(url.href); } };
    requestAnimationFrame(function () { requestAnimationFrame(go); });
    window.setTimeout(go, 250);
  });

  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return;
    holds = 0;
    mapHold = false;
    splash.classList.add('nv-splash-out');
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      holds = 0;
      mapHold = false;
      floorMs = 0;
      dismiss();
    }
  });
})();
