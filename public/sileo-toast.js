/* sileo-toast.js — dependency-free vanilla JS port of sileo (MIT).
 *
 * Physics-based toast for React, ported to plain JS: a 40px / 350px pill
 * that auto-expands into a card and collapses back (autopilot), with a
 * gooey SVG filter joining pill and body. No React, no motion, no build
 * step. Pair with sileo-toast.css.
 *
 * Usage:
 *   <link rel="stylesheet" href="sileo-toast.css">
 *   <script src="sileo-toast.js"></script>
 *   <script>
 *     sileo.success({ title: 'Saved', description: 'Your changes are live.' })
 *     sileo.promise(save(), {
 *       loading: { title: 'Saving…' },
 *       success: { title: 'Saved' },
 *       error: { title: 'Save failed' },
 *     })
 *   </script>
 *
 * Notes vs the React library:
 * - Theme default here is 'system' (React default is no theme -> white
 *   fill). With a theme set, fill follows the library: light -> dark pill
 *   (#1a1a1a), dark -> light pill (#f2f2f2). Per-toast `fill` wins.
 * - Descriptions are plain strings (set via textContent, HTML escaped);
 *   React accepts ReactNode descriptions.
 * - `styles` values are CSS class names, as in the React library.
 * - No sound in either version.
 */
(function (global) {
  'use strict';

  /* ------------------------------- Constants ------------------------------ */
  // Ported from packages/sileo/src/constants.ts
  var HEIGHT = 40;
  var WIDTH = 350;
  var DEFAULT_ROUNDNESS = 16;
  var DURATION_MS = 600;
  var DEFAULT_TOAST_DURATION = 6000;
  var EXIT_DURATION = 600; // DEFAULT_TOAST_DURATION * 0.1
  var AUTO_EXPAND_DELAY = 150; // DEFAULT_TOAST_DURATION * 0.025
  var AUTO_COLLAPSE_OFFSET = 2000; // collapse at duration - 2000
  var BLUR_RATIO = 0.5;
  var PILL_PADDING = 10;
  var MIN_EXPAND_RATIO = 2.25;
  var SWAP_COLLAPSE_MS = 200;
  var SWIPE_DISMISS = 30;
  var SWIPE_MAX = 20;
  var SPRING_BOUNCE = 0.25;

  var POSITIONS = ['top-left', 'top-center', 'top-right',
    'bottom-left', 'bottom-center', 'bottom-right'];

  var reducedMotion = typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* --------------------------------- Icons -------------------------------- */
  // Exact lucide paths from packages/sileo/src/icons.tsx (16px, stroke 2).
  function svgIcon(inner, spin) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' +
      (spin ? ' data-sileo-icon="spin"' : '') + ' aria-hidden="true">' + inner + '</svg>';
  }
  var STATE_ICONS = {
    success: svgIcon('<path d="M20 6 9 17l-5-5"/>'),
    loading: svgIcon('<path d="M21 12a9 9 0 1 1-6.219-8.56"/>', true),
    error: svgIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
    warning: svgIcon('<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>'),
    info: svgIcon('<circle cx="12" cy="12" r="10"/><path d="m4.93 4.93 4.24 4.24"/><path d="m14.83 9.17 4.24-4.24"/><path d="m14.83 14.83 4.24 4.24"/><path d="m9.17 14.83-4.24 4.24"/><circle cx="12" cy="12" r="4"/>'),
    action: svgIcon('<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>'),
  };

  /* --------------------------- Spring (rAF, no lib) ------------------------ */
  // Damped spring integrator; bounce 0.25 matches the library's SPRING.
  function spring(opts) {
    var x = opts.from == null ? 0 : opts.from;
    var to = opts.to == null ? 1 : opts.to;
    var bounce = opts.bounce == null ? SPRING_BOUNCE : opts.bounce;
    var stiffness = 200 + bounce * 437.5;
    var damping = 24 - bounce * 20;
    var v = 0;
    var last = performance.now();
    var raf = 0;
    var done = false;
    function step(now) {
      if (done) return;
      var dt = Math.min(32, now - last) / 1000;
      last = now;
      var f = -stiffness * (x - to) - damping * v;
      v += f * dt;
      x += v * dt;
      opts.onUpdate(x);
      if (Math.abs(x - to) < 0.002 && Math.abs(v) < 0.02) {
        done = true;
        opts.onUpdate(to);
        if (opts.onComplete) opts.onComplete();
        return;
      }
      raf = requestAnimationFrame(step);
    }
    if (reducedMotion) {
      opts.onUpdate(to);
      if (opts.onComplete) opts.onComplete();
      return { cancel: function () {} };
    }
    raf = requestAnimationFrame(step);
    return { cancel: function () { done = true; cancelAnimationFrame(raf); } };
  }

  /* ------------------------------ Global state ---------------------------- */
  var config = {
    position: 'top-right',
    theme: 'system', // 'light' | 'dark' | 'system'
    offset: undefined,
    duration: DEFAULT_TOAST_DURATION,
    autopilot: undefined, // undefined = library default behaviour
  };
  var toasts = []; // live items, creation order
  var viewports = {}; // position -> section element
  var activeIds = {}; // position -> id of the toast allowed to expand
  var idCounter = 0;

  function generateId() {
    return (++idCounter) + '-' + Date.now().toString(36) + '-' +
      Math.random().toString(36).slice(2, 8);
  }

  function resolveTheme() {
    if (config.theme === 'light' || config.theme === 'dark') return config.theme;
    if (typeof window !== 'undefined' && window.matchMedia &&
      window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    return 'light';
  }
  function themeFill() {
    return resolveTheme() === 'dark' ? '#f2f2f2' : '#1a1a1a';
  }
  if (typeof window !== 'undefined' && window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)')
      .addEventListener('change', function () {
        if (config.theme !== 'system') return;
        Object.keys(viewports).forEach(function (pos) {
          viewports[pos].setAttribute('data-theme', resolveTheme());
        });
        toasts.forEach(function (t) {
          if (!t.fillOverride) setFill(t, themeFill());
        });
      });
  }

  /* ------------------------------- Viewports ------------------------------ */
  function pillAlign(pos) {
    return pos.indexOf('right') !== -1 ? 'right'
      : pos.indexOf('center') !== -1 ? 'center' : 'left';
  }
  function expandDir(pos) {
    return pos.indexOf('top') === 0 ? 'bottom' : 'top';
  }

  function viewportStyle(pos) {
    var o = config.offset;
    if (o === undefined) return {};
    var obj = typeof o === 'object'
      ? o : { top: o, right: o, bottom: o, left: o };
    var px = function (v) { return typeof v === 'number' ? v + 'px' : v; };
    var s = {};
    if (pos.indexOf('top') === 0 && obj.top != null) s.top = px(obj.top);
    if (pos.indexOf('bottom') === 0 && obj.bottom != null) s.bottom = px(obj.bottom);
    if (pos.slice(-4) === 'left' && obj.left != null) s.left = px(obj.left);
    if (pos.slice(-5) === 'right' && obj.right != null) s.right = px(obj.right);
    return s;
  }

  function ensureViewport(pos) {
    if (viewports[pos]) return viewports[pos];
    var sec = document.createElement('section');
    sec.setAttribute('data-sileo-viewport', '');
    sec.setAttribute('data-position', pos);
    sec.setAttribute('data-theme', resolveTheme());
    sec.setAttribute('aria-live', 'polite');
    var st = viewportStyle(pos);
    Object.keys(st).forEach(function (k) { sec.style[k] = st[k]; });
    document.body.appendChild(sec);
    viewports[pos] = sec;
    return sec;
  }
  function pruneViewport(pos) {
    var sec = viewports[pos];
    if (sec && !sec.querySelector('[data-sileo-toast]')) {
      sec.remove();
      delete viewports[pos];
    }
  }
  function latestId(pos) {
    for (var i = toasts.length - 1; i >= 0; i--) {
      if (toasts[i].position === pos && !toasts[i].exiting) return toasts[i].id;
    }
    return undefined;
  }

  /* ------------------------------ Toast build ----------------------------- */
  function setFill(item, fill) {
    item.fill = fill;
    if (item.pillRect) item.pillRect.setAttribute('fill', fill);
    if (item.bodyRect) item.bodyRect.setAttribute('fill', fill);
  }

  // The gooey filter region is sized from the SVG height; the SVG starts
  // at 40px and grows to the measured card height, so the region must be
  // re-sized after every measure (otherwise the body rect is clipped
  // away below the initial 40px + blur margin).
  function updateFilterRegion(item) {
    var f = item.filterEl;
    if (!f) return;
    var m = item.blur * 2;
    f.setAttribute('x', String(-m));
    f.setAttribute('y', String(-m));
    f.setAttribute('width', String(WIDTH + m * 2));
    f.setAttribute('height', String(item.svgH + m * 2));
  }

  function badgeHTML(item) {
    var icon = item.icon != null ? item.icon : STATE_ICONS[item.state];
    return icon;
  }

  function buildToast(item) {
    var edge = expandDir(item.position);
    var align = pillAlign(item.position);
    var filterId = 'sileo-gooey-' + item.instanceId;
    var blur = item.blur;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-sileo-toast', '');
    btn.setAttribute('data-ready', 'false');
    btn.setAttribute('data-expanded', 'false');
    btn.setAttribute('data-exiting', 'false');
    btn.setAttribute('data-edge', edge);
    btn.setAttribute('data-position', align);
    btn.setAttribute('data-state', item.state);
    if (item.className) btn.className = item.className;

    var svgH = item.svgH;
    btn.innerHTML =
      '<div data-sileo-canvas data-edge="' + edge + '">' +
        '<svg data-sileo-svg width="' + WIDTH + '" height="' + svgH +
          '" viewBox="0 0 ' + WIDTH + ' ' + svgH + '">' +
          '<title>sileo notification</title>' +
          '<defs><filter id="' + filterId + '" filterUnits="userSpaceOnUse" ' +
            'x="' + (-blur * 2) + '" y="' + (-blur * 2) + '" ' +
            'width="' + (WIDTH + blur * 4) + '" height="' + (svgH + blur * 4) + '" ' +
            'colorInterpolationFilters="sRGB">' +
            '<feGaussianBlur in="SourceGraphic" stdDeviation="' + blur + '" result="blur"/>' +
            '<feColorMatrix in="blur" type="matrix" ' +
              'values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10" result="goo"/>' +
            '<feComposite in="SourceGraphic" in2="goo" operator="atop"/>' +
          '</filter></defs>' +
          '<g filter="url(#' + filterId + ')">' +
            '<rect data-sileo-pill rx="' + item.roundness + '" ry="' + item.roundness +
              '" fill="' + esc(item.fill) + '" x="0" y="0" width="' + HEIGHT + '" height="' + HEIGHT + '"/>' +
            '<rect data-sileo-body y="' + HEIGHT + '" width="' + WIDTH + '" rx="' + item.roundness +
              '" ry="' + item.roundness + '" fill="' + esc(item.fill) +
              '" height="0" opacity="0"/>' +
          '</g>' +
        '</svg>' +
      '</div>' +
      '<div data-sileo-header data-edge="' + edge + '">' +
        '<div data-sileo-header-stack>' +
          '<div data-sileo-header-inner data-layer="current">' +
            '<div data-sileo-badge data-state="' + item.state + '"' +
              (item.styles && item.styles.badge ? ' class="' + esc(item.styles.badge) + '"' : '') + '>' +
              badgeHTML(item) +
            '</div>' +
            '<span data-sileo-title data-state="' + item.state + '"' +
              (item.styles && item.styles.title ? ' class="' + esc(item.styles.title) + '"' : '') + '>' +
              esc(item.title) +
            '</span>' +
          '</div>' +
        '</div>' +
      '</div>' +
      (item.hasDesc ?
        '<div data-sileo-content data-edge="' + edge + '" data-visible="false">' +
          '<div data-sileo-description' +
            (item.styles && item.styles.description ? ' class="' + esc(item.styles.description) + '"' : '') + '>' +
            esc(item.description == null ? '' : item.description) +
            (item.button ?
              '<a href="#" data-sileo-button data-state="' + item.state + '"' +
                (item.styles && item.styles.button ? ' class="' + esc(item.styles.button) + '"' : '') + '>' +
                esc(item.button.title) + '</a>' : '') +
          '</div>' +
        '</div>' : '');

    item.el = btn;
    item.svgEl = btn.querySelector('[data-sileo-svg]');
    item.filterEl = btn.querySelector('filter');
    item.pillRect = btn.querySelector('[data-sileo-pill]');
    item.bodyRect = btn.querySelector('[data-sileo-body]');
    item.headerEl = btn.querySelector('[data-sileo-header]');
    item.headerInner = btn.querySelector('[data-sileo-header-inner]');
    item.contentEl = btn.querySelector('[data-sileo-content]');
    item.descEl = btn.querySelector('[data-sileo-description]');
    item.buttonEl = btn.querySelector('[data-sileo-button]');
    item.titleEl = btn.querySelector('[data-sileo-title]');
    item.badgeEl = btn.querySelector('[data-sileo-badge]');
    item.filterBlur = btn.querySelector('feGaussianBlur');

    if (item.buttonEl) {
      item.buttonEl.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (item.button) item.button.onClick();
      });
    }

    btn.addEventListener('mouseenter', function () { onHoverEnter(item); });
    btn.addEventListener('mouseleave', function () { onHoverLeave(item); });
    btn.addEventListener('pointerdown', function (e) { onPointerDown(item, e); });

    return btn;
  }

  /* ------------------------------ Measurement ----------------------------- */
  function measure(item) {
    var cs = getComputedStyle(item.headerEl);
    var pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    var w = item.headerInner.scrollWidth + pad + PILL_PADDING;
    item.pillW = Math.max(w, HEIGHT);
    item.pillX = item.align === 'right' ? WIDTH - item.pillW
      : item.align === 'center' ? (WIDTH - item.pillW) / 2 : 0;
    if (item.hasDesc) {
      var c = item.contentEl;
      var d = item.descEl;
      var prevVis = c.style.visibility, prevOp = c.style.opacity, prevCv = c.style.contentVisibility;
      var prevDescCv = d.style.contentVisibility;
      c.style.visibility = 'hidden';
      c.style.opacity = '0';
      c.style.contentVisibility = 'visible';
      // The description itself has content-visibility: auto in the CSS;
      // while the toast is collapsed the browser skips rendering it, so
      // it measures as padding-only (32px) unless forced visible here.
      d.style.contentVisibility = 'visible';
      c.setAttribute('data-visible', 'true');
      item.contentH = c.scrollHeight;
      c.setAttribute('data-visible', 'false');
      c.style.visibility = prevVis;
      c.style.opacity = prevOp;
      c.style.contentVisibility = prevCv;
      d.style.contentVisibility = prevDescCv;
    } else {
      item.contentH = 0;
    }
    var minExpanded = HEIGHT * MIN_EXPAND_RATIO; // 90
    item.expandedH = item.hasDesc ? Math.max(minExpanded, HEIGHT + item.contentH) : minExpanded;
    item.expandedContent = Math.max(0, item.expandedH - HEIGHT);
    item.svgH = item.hasDesc ? Math.max(item.expandedH, minExpanded) : HEIGHT;
    item.pillOpenH = HEIGHT + item.blur * 3;
  }

  function applyGeometry(item, p) {
    // p: 0 = collapsed pill, 1 = fully expanded card.
    var pillH = HEIGHT + (item.pillOpenH - HEIGHT) * p;
    var bodyH = item.expandedContent * p;
    item.pillRect.setAttribute('x', String(Math.round(item.pillX * 100) / 100));
    item.pillRect.setAttribute('width', String(Math.round(item.pillW * 100) / 100));
    item.pillRect.setAttribute('height', String(Math.round(pillH * 100) / 100));
    item.bodyRect.setAttribute('height', String(Math.round(bodyH * 100) / 100));
    item.bodyRect.setAttribute('opacity', String(Math.round(p * 100) / 100));
    // Root height / header shift / content opacity ride CSS vars; the CSS
    // transitions them with the library's spring easing (600ms).
    var rootH = HEIGHT + (item.expandedH - HEIGHT) * p;
    item.el.style.setProperty('--_h', rootH + 'px');
    item.el.style.setProperty('--_pw', item.pillW + 'px');
    item.el.style.setProperty('--_px', item.pillX + 'px');
    var dy = (item.edge === 'bottom' ? 3 : -3) * p;
    var sc = 1 - 0.1 * p;
    item.el.style.setProperty('--_ht', 'translateY(' + dy + 'px) scale(' + sc + ')');
    item.el.style.setProperty('--_co', String(Math.round(p * 100) / 100));
  }

  /* --------------------------- Expand / collapse -------------------------- */
  function canExpand(item) {
    if (item.state === 'loading') return false;
    if (!item.hasDesc) return false;
    var active = activeIds[item.position];
    return active === undefined || active === item.id;
  }

  function animateProgress(item, to, onDone) {
    if (item.anim) item.anim.cancel();
    if (reducedMotion) {
      item.p = to;
      applyGeometry(item, to);
      item.el.setAttribute('data-expanded', to > 0 ? 'true' : 'false');
      if (item.contentEl) item.contentEl.setAttribute('data-visible', to > 0 ? 'true' : 'false');
      if (onDone) onDone();
      return;
    }
    item.anim = spring({
      from: item.p, to: to, bounce: to === 1 ? SPRING_BOUNCE : 0,
      onUpdate: function (v) {
        item.p = clamp(v, -0.05, 1.1);
        applyGeometry(item, item.p);
      },
      onComplete: function () {
        item.p = to;
        applyGeometry(item, to);
        item.anim = null;
        if (onDone) onDone();
      },
    });
    item.el.setAttribute('data-expanded', to > 0 ? 'true' : 'false');
    if (item.contentEl) item.contentEl.setAttribute('data-visible', to > 0 ? 'true' : 'false');
  }

  function expand(item) {
    if (item.expanded || item.exiting || !canExpand(item)) return;
    item.expanded = true;
    animateProgress(item, 1);
  }
  function collapse(item, onDone) {
    if (!item.expanded && item.p === 0) { if (onDone) onDone(); return; }
    item.expanded = false;
    animateProgress(item, 0, onDone);
  }

  function resolveAutopilot(item) {
    // Port of resolveAutopilot() in toast.tsx.
    var ap = item.autopilot;
    if (ap === false || !item.duration || item.duration <= 0) return {};
    var cfg = typeof ap === 'object' ? ap : {};
    var clampD = function (v) { return Math.min(item.duration, Math.max(0, v)); };
    return {
      expand: clampD(cfg.expand != null ? cfg.expand : AUTO_EXPAND_DELAY),
      collapse: clampD(cfg.collapse != null ? cfg.collapse : item.duration - AUTO_COLLAPSE_OFFSET),
    };
  }

  function clearAutoTimers(item) {
    if (item.expandTimer) { clearTimeout(item.expandTimer); item.expandTimer = null; }
    if (item.collapseTimer) { clearTimeout(item.collapseTimer); item.collapseTimer = null; }
  }

  function scheduleAutopilot(item) {
    clearAutoTimers(item);
    if (!item.hasDesc || item.exiting) return;
    var auto = resolveAutopilot(item);
    if (auto.expand == null && auto.collapse == null) return;
    var elapsed = Date.now() - item.createdAt;
    var expandIn = auto.expand != null ? Math.max(0, auto.expand - elapsed) : 0;
    var collapseIn = auto.collapse != null ? Math.max(0, auto.collapse - elapsed) : null;
    if (auto.expand != null) {
      item.expandTimer = setTimeout(function () {
        item.expandTimer = null;
        if (canExpand(item)) { item.autoExpanded = true; expand(item); }
      }, expandIn);
    }
    if (collapseIn != null) {
      item.collapseTimer = setTimeout(function () {
        item.collapseTimer = null;
        collapse(item);
      }, collapseIn);
    }
  }

  // A toast that just became the latest in its viewport may still be due
  // its autopilot expansion (the React effect re-runs on allowExpand).
  function maybeExpandLatest(pos) {
    var id = latestId(pos);
    if (!id) return;
    var item = findToast(id);
    if (!item || item.expanded || !item.hasDesc || item.autoExpanded) return;
    var auto = resolveAutopilot(item);
    if (auto.expand == null) return;
    var elapsed = Date.now() - item.createdAt;
    if (auto.collapse != null && elapsed >= auto.collapse) return;
    if (!item.expandTimer && !item.collapseTimer) scheduleAutopilot(item);
  }

  /* ---------------------------- Dismiss timers ---------------------------- */
  function scheduleDismiss(item) {
    if (item.dismissTimer) { clearTimeout(item.dismissTimer); item.dismissTimer = null; }
    if (item.duration === null) return;
    var dur = item.duration != null ? item.duration : DEFAULT_TOAST_DURATION;
    if (dur <= 0) return;
    item.dismissTimer = setTimeout(function () { dismissToast(item.id); }, dur);
  }
  function pauseAll() {
    toasts.forEach(function (t) {
      if (t.dismissTimer) { clearTimeout(t.dismissTimer); t.dismissTimer = null; }
    });
  }
  function resumeAll() {
    // The React Toaster re-schedules a fresh full-duration timer on leave.
    toasts.forEach(function (t) { if (!t.exiting) scheduleDismiss(t); });
  }

  /* ------------------------------ Hover / swipe --------------------------- */
  function onHoverEnter(item) {
    if (item.exiting) return;
    item.hovered = true;
    activeIds[item.position] = item.id;
    pauseAll();
    if (item.hasDesc) expand(item);
  }
  function onHoverLeave(item) {
    if (item.exiting) return;
    item.hovered = false;
    activeIds[item.position] = latestId(item.position);
    resumeAll();
    collapse(item);
    maybeExpandLatest(item.position);
  }

  function onPointerDown(item, e) {
    if (item.exiting) return;
    var target = e.target;
    if (target && target.closest && target.closest('[data-sileo-button]')) return;
    var startY = e.clientY;
    var el = item.el;
    el.setAttribute('data-swiping', 'true');
    function onMove(ev) {
      var dy = ev.clientY - startY;
      var sign = dy > 0 ? 1 : -1;
      var c = Math.min(Math.abs(dy), SWIPE_MAX) * sign;
      el.style.transform = 'translateY(' + c + 'px)';
    }
    function onUp(ev) {
      var dy = ev.clientY - startY;
      el.style.transform = '';
      el.removeAttribute('data-swiping');
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      if (Math.abs(dy) > SWIPE_DISMISS) dismissToast(item.id);
    }
    el.addEventListener('pointermove', onMove, { passive: true });
    el.addEventListener('pointerup', onUp, { passive: true });
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
  }

  /* --------------------------- Create / update ---------------------------- */
  function findToast(id) {
    for (var i = 0; i < toasts.length; i++) if (toasts[i].id === id) return toasts[i];
    return null;
  }

  function mergeOptions(options) {
    var merged = {};
    var base = config.options || {};
    Object.keys(base).forEach(function (k) { merged[k] = base[k]; });
    Object.keys(options || {}).forEach(function (k) { merged[k] = options[k]; });
    merged.styles = {};
    if (base.styles) Object.keys(base.styles).forEach(function (k) { merged.styles[k] = base.styles[k]; });
    if (options && options.styles) Object.keys(options.styles).forEach(function (k) { merged.styles[k] = options.styles[k]; });
    return merged;
  }

  function buildItem(merged, id, fallbackPosition) {
    var duration = merged.duration !== undefined ? merged.duration : config.duration;
    var state = merged.state || merged.type || 'success';
    var position = merged.position || fallbackPosition || config.position;
    var roundness = Math.max(0, merged.roundness != null ? merged.roundness : DEFAULT_ROUNDNESS);
    var fillOverride = merged.fill != null;
    return {
      id: id,
      instanceId: generateId(),
      state: state,
      title: merged.title != null ? merged.title : state,
      description: merged.description != null ? merged.description : undefined,
      icon: merged.icon !== undefined ? merged.icon : null,
      styles: merged.styles || {},
      button: merged.button || null,
      fill: fillOverride ? merged.fill : themeFill(),
      fillOverride: fillOverride,
      roundness: roundness,
      blur: roundness * BLUR_RATIO,
      position: position,
      align: pillAlign(position),
      edge: expandDir(position),
      duration: duration,
      autopilot: merged.autopilot !== undefined ? merged.autopilot : config.autopilot,
      className: merged.className || null,
      hasDesc: Boolean(merged.description) || Boolean(merged.button),
      exiting: false,
      expanded: false,
      hovered: false,
      autoExpanded: false,
      p: 0,
      createdAt: Date.now(),
      pillW: HEIGHT, pillX: 0, contentH: 0,
      expandedH: HEIGHT * MIN_EXPAND_RATIO, expandedContent: 0,
      svgH: HEIGHT, pillOpenH: HEIGHT,
      el: null, svgEl: null, filterEl: null, pillRect: null, bodyRect: null,
      headerEl: null, headerInner: null, contentEl: null, descEl: null,
      buttonEl: null, titleEl: null, badgeEl: null, filterBlur: null,
      anim: null, dismissTimer: null, expandTimer: null, collapseTimer: null,
    };
  }

  function mount(item) {
    var vp = ensureViewport(item.position);
    vp.appendChild(buildToast(item));
    measure(item);
    // Resize the SVG to the measured height before first paint.
    item.svgEl.setAttribute('height', String(item.svgH));
    item.svgEl.setAttribute('viewBox', '0 0 ' + WIDTH + ' ' + item.svgH);
    updateFilterRegion(item);
    applyGeometry(item, 0);
    requestAnimationFrame(function () {
      if (!item.el) return;
      item.el.setAttribute('data-ready', 'true');
    });
    scheduleAutopilot(item);
    scheduleDismiss(item);
    // Only the latest toast in a viewport stays expanded (the React
    // effect collapses a toast the moment allowExpand flips false).
    // A hovered toast keeps its expansion: it stays the active one.
    var hovered = toasts.some(function (t) {
      return t.position === item.position && t.hovered && t.id !== item.id;
    });
    if (!hovered) {
      activeIds[item.position] = latestId(item.position);
      toasts.forEach(function (t) {
        if (t.position === item.position && t.id !== item.id && t.expanded) {
          t.autoExpanded = false;
          clearAutoTimers(t);
          collapse(t);
        }
      });
    }
  }

  function createToast(options) {
    var merged = mergeOptions(options);
    var id = merged.id != null ? String(merged.id) : 'sileo-default';
    var prev = findToast(id);
    var item = buildItem(merged, id, prev ? prev.position : undefined);
    if (prev) {
      updateToast(id, merged, true);
      return { id: id, duration: item.duration };
    }
    toasts.push(item);
    mount(item);
    return { id: id, duration: item.duration };
  }

  function applyView(item, merged) {
    // Swap the visible view in place (used by promise resolution / update).
    var state = merged.state || merged.type || item.state;
    var title = merged.title != null ? merged.title : state;
    item.state = state;
    item.title = title;
    item.description = merged.description !== undefined ? merged.description : undefined;
    item.icon = merged.icon !== undefined ? merged.icon : null;
    item.styles = merged.styles || {};
    item.button = merged.button || null;
    item.hasDesc = Boolean(item.description) || Boolean(item.button);
    if (merged.fill != null) { item.fillOverride = true; setFill(item, merged.fill); }
    if (merged.roundness != null) {
      item.roundness = Math.max(0, merged.roundness);
      item.blur = item.roundness * BLUR_RATIO;
      item.pillOpenH = HEIGHT + item.blur * 3;
      if (item.filterBlur) item.filterBlur.setAttribute('stdDeviation', String(item.blur));
      if (item.pillRect) { item.pillRect.setAttribute('rx', String(item.roundness)); item.pillRect.setAttribute('ry', String(item.roundness)); }
      if (item.bodyRect) { item.bodyRect.setAttribute('rx', String(item.roundness)); item.bodyRect.setAttribute('ry', String(item.roundness)); }
    }
    item.duration = merged.duration !== undefined ? merged.duration : DEFAULT_TOAST_DURATION;
    item.autopilot = merged.autopilot !== undefined ? merged.autopilot : item.autopilot;
    item.el.setAttribute('data-state', state);
    item.el.setAttribute('data-edge', item.edge);
    item.titleEl.textContent = title;
    item.titleEl.setAttribute('data-state', state);
    if (item.styles.title) item.titleEl.className = item.styles.title;
    item.badgeEl.setAttribute('data-state', state);
    if (item.styles.badge) item.badgeEl.className = item.styles.badge;
    item.badgeEl.innerHTML = badgeHTML(item);
    // Rebuild the description/button block.
    if (item.hasDesc) {
      if (!item.contentEl) {
        // Toast previously had no description; rebuild the whole element.
        var pos = item.position;
        var vp = ensureViewport(pos);
        var oldEl = item.el;
        var next = oldEl.nextSibling;
        oldEl.remove();
        buildToast(item);
        if (next) vp.insertBefore(item.el, next); else vp.appendChild(item.el);
        item.el.setAttribute('data-ready', 'true');
      } else {
        item.descEl.textContent = item.description == null ? '' : item.description;
        if (item.styles.description) item.descEl.className = item.styles.description;
        var oldBtn = item.buttonEl;
        if (oldBtn) oldBtn.remove();
        item.buttonEl = null;
        if (item.button) {
          var a = document.createElement('a');
          a.href = '#';
          a.setAttribute('data-sileo-button', '');
          a.setAttribute('data-state', state);
          if (item.styles.button) a.className = item.styles.button;
          a.textContent = item.button.title;
          a.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            if (item.button) item.button.onClick();
          });
          item.descEl.appendChild(a);
          item.buttonEl = a;
        }
      }
    } else if (item.contentEl) {
      item.contentEl.remove();
      item.contentEl = null;
      item.descEl = null;
      item.buttonEl = null;
    }
    measure(item);
    item.svgEl.setAttribute('height', String(item.svgH));
    item.svgEl.setAttribute('viewBox', '0 0 ' + WIDTH + ' ' + item.svgH);
    updateFilterRegion(item);
    applyGeometry(item, item.p);
    item.createdAt = Date.now();
    scheduleAutopilot(item);
    scheduleDismiss(item);
  }

  function updateToast(id, options, fromCreate) {
    var existing = findToast(id);
    if (!existing || existing.exiting) return;
    var merged = mergeOptions(options || {});
    merged.state = options && options.state ? options.state : merged.state;
    if (existing.expanded) {
      // Collapse first, swap the view once the pill is back (200ms).
      clearAutoTimers(existing);
      collapse(existing, function () {
        if (!findToast(id)) return;
        applyView(existing, merged);
      });
    } else {
      clearAutoTimers(existing);
      applyView(existing, merged);
    }
  }

  function dismissToast(id) {
    var item = findToast(id);
    if (!item || item.exiting) return;
    item.exiting = true;
    clearAutoTimers(item);
    if (item.dismissTimer) { clearTimeout(item.dismissTimer); item.dismissTimer = null; }
    if (item.anim) item.anim.cancel();
    collapse(item);
    item.el.setAttribute('data-exiting', 'true');
    setTimeout(function () {
      var idx = toasts.indexOf(item);
      if (idx !== -1) toasts.splice(idx, 1);
      if (item.el && item.el.parentNode) item.el.remove();
      pruneViewport(item.position);
      activeIds[item.position] = latestId(item.position);
      maybeExpandLatest(item.position);
    }, reducedMotion ? 0 : EXIT_DURATION);
  }

  function clearToasts(position) {
    var copy = toasts.slice();
    copy.forEach(function (t) {
      if (position && t.position !== position) return;
      var idx = toasts.indexOf(t);
      if (idx !== -1) toasts.splice(idx, 1);
      if (t.dismissTimer) clearTimeout(t.dismissTimer);
      clearAutoTimers(t);
      if (t.el && t.el.parentNode) t.el.remove();
    });
    if (position) pruneViewport(position);
    else Object.keys(viewports).forEach(pruneViewport);
  }

  /* --------------------------------- API ---------------------------------- */
  function asOpts(opts) {
    return opts && typeof opts === 'object' ? opts : { title: opts };
  }

  var sileo = {
    version: '0.1.6-vanilla',
    show: function (opts) {
      return createToast(Object.assign({}, asOpts(opts), { state: (opts && opts.type) || undefined })).id;
    },
    success: function (opts) {
      return createToast(Object.assign({}, asOpts(opts), { state: 'success' })).id;
    },
    error: function (opts) {
      return createToast(Object.assign({}, asOpts(opts), { state: 'error' })).id;
    },
    warning: function (opts) {
      return createToast(Object.assign({}, asOpts(opts), { state: 'warning' })).id;
    },
    info: function (opts) {
      return createToast(Object.assign({}, asOpts(opts), { state: 'info' })).id;
    },
    action: function (opts) {
      return createToast(Object.assign({}, asOpts(opts), { state: 'action' })).id;
    },
    update: function (id, opts) {
      updateToast(String(id), Object.assign({}, asOpts(opts)));
    },
    promise: function (promise, opts) {
      var loading = (opts && opts.loading) || {};
      var res = createToast(Object.assign({}, loading, {
        state: 'loading', duration: null, position: opts && opts.position,
      }));
      var id = res.id;
      var p = typeof promise === 'function' ? promise() : promise;
      Promise.resolve(p).then(function (data) {
        if (opts && opts.action) {
          var ao = typeof opts.action === 'function' ? opts.action(data) : opts.action;
          updateToast(id, Object.assign({}, ao, { state: 'action', id: id }));
        } else {
          var so = opts && opts.success
            ? (typeof opts.success === 'function' ? opts.success(data) : opts.success) : {};
          updateToast(id, Object.assign({}, so, { state: 'success', id: id }));
        }
      }).catch(function (err) {
        var eo = opts && opts.error
          ? (typeof opts.error === 'function' ? opts.error(err) : opts.error) : {};
        updateToast(id, Object.assign({}, eo, { state: 'error', id: id }));
      });
      return p;
    },
    dismiss: function (id) { dismissToast(String(id)); },
    clear: function (position) { clearToasts(position); },
    init: function (cfg) {
      if (!cfg) return config;
      if (cfg.position && POSITIONS.indexOf(cfg.position) !== -1) config.position = cfg.position;
      if (cfg.theme) config.theme = cfg.theme;
      if (cfg.offset !== undefined) config.offset = cfg.offset;
      if (cfg.duration != null) config.duration = cfg.duration;
      if (cfg.autopilot !== undefined) config.autopilot = cfg.autopilot;
      if (cfg.options) config.options = cfg.options;
      Object.keys(viewports).forEach(function (pos) {
        viewports[pos].setAttribute('data-theme', resolveTheme());
        var st = viewportStyle(pos);
        Object.keys(st).forEach(function (k) { viewports[pos].style[k] = st[k]; });
      });
      toasts.forEach(function (t) {
        if (!t.fillOverride) setFill(t, themeFill());
      });
      return config;
    },
    // Exposed for tests / debugging.
    _toasts: function () { return toasts.slice(); },
    _config: function () { return Object.assign({}, config); },
  };

  // Config from data-* attributes on the script tag (like the goey port).
  if (typeof document !== 'undefined') {
    var scripts = document.getElementsByTagName('script');
    var me = scripts[scripts.length - 1];
    if (me) {
      var ds = me.dataset || {};
      if (ds.position) sileo.init({ position: ds.position });
      if (ds.theme) sileo.init({ theme: ds.theme });
      if (ds.offset) sileo.init({ offset: isNaN(+ds.offset) ? ds.offset : +ds.offset });
      if (ds.duration) sileo.init({ duration: +ds.duration });
    }
  }

  global.sileo = sileo;
})(typeof window !== 'undefined' ? window : this);
