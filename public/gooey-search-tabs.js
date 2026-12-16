/* gooey-search-tabs.js — dependency-free vanilla JS port of gooey-search-tabs v0.2.0 (MIT, by anl331).
 *
 * A morphing search bar with animated tab navigation. No React, no Framer
 * Motion, no build step. Pair with gooey-search-tabs.css.
 *
 * Usage:
 *   <link rel="stylesheet" href="gooey-search-tabs.css">
 *   <script src="gooey-search-tabs.js"></script>
 *   <script>
 *     const search = GooeySearchTabs.mount('#search', {
 *       tabs: [
 *         { label: '🔥 Popular', value: 'popular' },
 *         { label: '❤️ Favorites', value: 'favorites' },
 *       ],
 *       placeholder: 'Search...',
 *       gooey: true,
 *       onSearch: (value) => console.log('search:', value),
 *       onTabChange: (value) => console.log('tab:', value),
 *     })
 *   </script>
 *
 * API: GooeySearchTabs.mount(containerOrSelector, options) returns
 *   { setValue, getValue, setActiveTab, getActiveTab, setTabs, expand,
 *     collapse, isExpanded, setTheme, setGooey, destroy }
 * and GooeySearchTabs.animationPresets ({ smooth, bouncy, subtle, snappy }).
 *
 * Behavior mirrors the React component: collapsed it shows a search button
 * plus tabs; clicking expands into an input (pill -> blob -> bar morph, with
 * a gooey bridge connector when gooey=true). Enter fires onSearch, Escape
 * collapses and clears the (uncontrolled) value. The active tab indicator
 * slides between tabs. When tabs exist the wrapper width is locked to the
 * measured tabs width so the morph keeps a constant footprint.
 *
 * Deliberate differences from the React lib:
 * - No framer-motion: springs are a small rAF damped-oscillator below.
 * - `value` is supported as a controlled initial value only; after mount use
 *   setValue()/getValue(). setValue() does NOT fire onChange (silent setter).
 * - `style` accepts a plain object of CSS properties (incl. --gst-* vars).
 * - `theme` also accepts 'system' (follows prefers-color-scheme).
 * - Tab `icon` accepts an HTML string (e.g. an inline SVG) instead of a
 *   ReactNode. Labels are inserted as text (safe); icons as HTML.
 */
(function (global) {
  'use strict';

  var PRESETS = {
    smooth: { bounce: 0.1, spring: true },
    bouncy: { bounce: 0.6, spring: true },
    subtle: { bounce: 0.05, spring: true },
    snappy: { bounce: 0.4, spring: true },
  };

  var BAR_COLLAPSED = 44;
  var CLOSE_SIZE = 44;
  var DEFAULT_INPUT_WIDTH = 220;
  var GAP = 8;
  var FADE_DUR = 0.1; // seconds, matches the original
  var instanceCounter = 0;

  var reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                       */
  /* ------------------------------------------------------------------ */
  function el(tag, className) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function svgIcon(paths, size) {
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      (size || 18) +
      '" height="' +
      (size || 18) +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      paths +
      '</svg>';
    return svg;
  }
  var SEARCH_SVG = svgIcon(
    '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'
  );
  var CLOSE_SVG = svgIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');

  function parseCssColor(raw) {
    if (!raw || typeof raw !== 'string') return null;
    if (raw.charAt(0) === '#') {
      var hex = raw.slice(1);
      if (hex.length === 3)
        hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
      if (hex.length !== 6) return null;
      return [
        parseInt(hex.slice(0, 2), 16) / 255,
        parseInt(hex.slice(2, 4), 16) / 255,
        parseInt(hex.slice(4, 6), 16) / 255,
      ];
    }
    var m = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (m) return [Number(m[1]) / 255, Number(m[2]) / 255, Number(m[3]) / 255];
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Animation: rAF damped spring (bounce 0..1 -> damping ratio) or      */
  /* ease-in-out tween when spring is off / reduced motion is on.        */
  /* Returns { stop() }. onUpdate receives the current value.            */
  /* ------------------------------------------------------------------ */
  function animateValue(from, to, opts, onUpdate, onDone) {
    var cancelled = false;
    var delayTimer = null;
    var rafId = 0;
    var duration = opts.duration != null ? opts.duration : 500;

    function finish() {
      if (cancelled) return;
      onUpdate(to);
      if (onDone) onDone();
    }

    function start() {
      if (cancelled) return;
      if (!opts.spring || reducedMotion) {
        var dur = reducedMotion ? 0 : opts.spring ? 500 : 300;
        if (dur === 0) return finish();
        var t0 = performance.now();
        var step = function (now) {
          if (cancelled) return;
          var p = Math.min(1, (now - t0) / dur);
          var e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
          onUpdate(from + (to - from) * e);
          if (p < 1) rafId = requestAnimationFrame(step);
          else if (onDone) onDone();
        };
        rafId = requestAnimationFrame(step);
        return;
      }
      // Damped harmonic oscillator. bounce 0.1 -> zeta ~0.91 (barely any
      // overshoot); bounce 0.6 -> zeta ~0.46 (visible bounce).
      var zeta = Math.max(0.05, 1 - opts.bounce * 0.9);
      var omega = (Math.PI * 2) / 0.5;
      var x = from - to;
      var v = 0;
      var last = performance.now();
      var startedAt = last;
      var tick = function (now) {
        if (cancelled) return;
        var dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        var a = -omega * omega * x - 2 * zeta * omega * v;
        v += a * dt;
        x += v * dt;
        onUpdate(to + x);
        if (
          (Math.abs(x) < 0.5 && Math.abs(v) < 5) ||
          now - startedAt > 2500
        ) {
          finish();
        } else {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);
    }

    if (opts.delay) delayTimer = setTimeout(start, opts.delay);
    else start();

    return {
      stop: function () {
        cancelled = true;
        if (delayTimer) clearTimeout(delayTimer);
        if (rafId) cancelAnimationFrame(rafId);
      },
    };
  }

  /* ------------------------------------------------------------------ */
  /* mount(container, options)                                           */
  /* ------------------------------------------------------------------ */
  function mount(container, options) {
    var root =
      typeof container === 'string'
        ? document.querySelector(container)
        : container;
    if (!root) throw new Error('GooeySearchTabs: container not found');
    options = options || {};

    var tabs = Array.isArray(options.tabs) ? options.tabs.slice() : [];
    var hasTabs = function () {
      return tabs.length > 0;
    };
    var resolved = options.preset ? PRESETS[options.preset] : null;
    var useSpring =
      options.spring != null
        ? options.spring
        : resolved
          ? resolved.spring
          : true;
    var bounce =
      options.bounce != null
        ? options.bounce
        : resolved
          ? resolved.bounce
          : 0.1;
    var gooey = !!options.gooey;
    var gooeyIntensity =
      options.gooeyIntensity != null ? options.gooeyIntensity : 0.5;
    var searchPosition = options.searchPosition === 'right' ? 'right' : 'left';
    var placeholder =
      options.placeholder != null ? options.placeholder : 'Search...';
    var controlledValue = options.value !== undefined;
    var controlledTab = options.activeTab !== undefined;
    var theme = options.theme || 'light';

    var expanded = !!options.defaultExpanded;
    var internalValue =
      options.defaultValue != null
        ? options.defaultValue
        : controlledValue
          ? options.value
          : '';
    var internalActiveTab =
      options.defaultActiveTab != null
        ? options.defaultActiveTab
        : tabs.length
          ? tabs[0].value
          : '';

    var instanceId = ++instanceCounter;
    var filterId = 'gooey-search-goo-' + instanceId;
    var abort = new AbortController();
    var signal = abort.signal;
    var destroyed = false;
    var lockedWidth = null;
    var anims = [];
    var bridgeTimer = null;
    var collapseTimer = null;
    var mediaListener = null;

    function track(anim) {
      anims.push(anim);
      return anim;
    }
    function stopAnims() {
      anims.forEach(function (a) {
        a.stop();
      });
      anims = [];
    }

    /* ---------------- DOM ---------------- */
    var wrapper = el('div', 'gooey-search-tabs-wrapper');
    if (options.className) wrapper.className += ' ' + options.className;
    if (options.classNames && options.classNames.container)
      wrapper.className += ' ' + options.classNames.container;
    wrapper.setAttribute('role', 'search');
    wrapper.setAttribute('aria-label', 'Search');
    wrapper.setAttribute('data-expanded', expanded ? 'true' : 'false');
    if (gooey) wrapper.setAttribute('data-gooey', '');
    applyTheme(theme);
    if (options.style) {
      Object.keys(options.style).forEach(function (k) {
        wrapper.style.setProperty(k, options.style[k]);
      });
    }
    if (searchPosition === 'right') wrapper.style.flexDirection = 'row-reverse';

    // Gooey filter (same params as the React lib). The feColorMatrix color
    // is re-derived in updateGooeyColors() whenever the theme changes.
    var filterSvg = null;
    var gooMatrix = null;
    if (gooey) {
      var stdX = 2 + gooeyIntensity * 8;
      var stdY = 2 + gooeyIntensity * 16;
      filterSvg = document.createElementNS(
        'http://www.w3.org/2000/svg',
        'svg'
      );
      filterSvg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
      filterSvg.setAttribute('aria-hidden', 'true');
      filterSvg.innerHTML =
        '<defs><filter id="' +
        filterId +
        '" x="-10%" y="-60%" width="120%" height="220%" color-interpolation-filters="sRGB">' +
        '<feGaussianBlur in="SourceGraphic" stdDeviation="' +
        stdX +
        ' ' +
        stdY +
        '" result="blur"/>' +
        '<feColorMatrix in="blur" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 100 -50" result="goo"/>' +
        '<feMerge><feMergeNode in="goo"/><feMergeNode in="SourceGraphic"/></feMerge>' +
        '</filter></defs>';
      gooMatrix = filterSvg.querySelector('feColorMatrix');
      wrapper.appendChild(filterSvg);
      // NOTE: the svg stays inside the wrapper only so destroy() can clean
      // it up; it is 0x0 and absolutely positioned, so the filter that
      // references it is unaffected.
      wrapper.style.filter = 'url(#' + filterId + ')';
      wrapper.style.gap = '0';
      updateGooeyColors();
    }

    // Bar: trigger + input wrapper.
    var bar = el('div', 'gooey-search-tabs-bar');
    var trigger = el('button', 'gooey-search-tabs-trigger');
    if (options.classNames && options.classNames.searchButton)
      trigger.className += ' ' + options.classNames.searchButton;
    trigger.type = 'button';
    trigger.innerHTML = SEARCH_SVG;
    trigger.setAttribute('aria-label', expanded ? 'Search' : 'Open search');
    trigger.tabIndex = expanded ? -1 : 0;
    bar.appendChild(trigger);

    var inputWrapper = el('div', 'gooey-search-tabs-input-wrapper');
    var input = el('input', 'gooey-search-tabs-input');
    if (options.classNames && options.classNames.input)
      input.className += ' ' + options.classNames.input;
    input.type = 'text';
    input.placeholder = placeholder;
    input.value = currentValue();
    input.setAttribute('aria-label', 'Search input');
    inputWrapper.appendChild(input);
    bar.appendChild(inputWrapper);
    wrapper.appendChild(bar);

    // Gooey bridge between bar and right slot.
    var bridge = null;
    var bridgeHeight = Math.max(4, Math.round(gooeyIntensity * 44));
    var totalOverlap = Math.round(gooeyIntensity * 15) * 2;
    var barSideOverlap = Math.max(2, Math.round(totalOverlap * 0.2));
    var tabsSideOverlap = totalOverlap - barSideOverlap;
    var bridgeWidth = GAP + totalOverlap;
    if (gooey && hasTabs()) {
      bridge = el('div', 'gooey-search-tabs-bridge');
      bridge.style.width = bridgeWidth + 'px';
      bridge.style.height = bridgeHeight + 'px';
      if (searchPosition === 'right') {
        bridge.style.marginLeft = -tabsSideOverlap + 'px';
        bridge.style.marginRight = -barSideOverlap + 'px';
      } else {
        bridge.style.marginLeft = -barSideOverlap + 'px';
        bridge.style.marginRight = -tabsSideOverlap + 'px';
      }
      wrapper.appendChild(bridge);
    }

    // Right slot: tabs + close (grid overlay, like the original).
    var rightSlot = null;
    var tabsContent = null;
    var indicator = null;
    var tabButtons = {};
    var closeBtn = null;
    var closeSlot = null; // no-tabs variant, mounted only while expanded

    function buildCloseButton() {
      var btn = el('button', 'gooey-search-tabs-close-content');
      if (options.classNames && options.classNames.closeButton)
        btn.className += ' ' + options.classNames.closeButton;
      btn.type = 'button';
      btn.setAttribute('aria-label', 'Close search');
      btn.innerHTML = CLOSE_SVG;
      btn.addEventListener('click', handleCollapse, { signal: signal });
      return btn;
    }

    function buildTabs() {
      tabsContent = el('div', 'gooey-search-tabs-tabs-content');
      if (options.classNames && options.classNames.tabList)
        tabsContent.className += ' ' + options.classNames.tabList;
      tabsContent.setAttribute('role', 'tablist');
      indicator = el('span', 'gooey-search-tabs-tab-indicator');
      indicator.style.transition = useSpring
        ? 'transform 0.5s cubic-bezier(0.34, 1.56, 0.64, 1), width 0.5s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.15s ease'
        : 'transform 0.3s ease-in-out, width 0.3s ease-in-out, opacity 0.15s ease';
      tabsContent.appendChild(indicator);
      tabButtons = {};
      tabs.forEach(function (tab) {
        var btn = el('button', 'gooey-search-tabs-tab');
        if (options.classNames && options.classNames.tab)
          btn.className += ' ' + options.classNames.tab;
        btn.type = 'button';
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', tab.value === currentActiveTab() ? 'true' : 'false');
        var content = el('span', 'gooey-search-tabs-tab-content');
        if (tab.icon) {
          var iconSpan = el('span', 'gooey-search-tabs-tab-icon');
          iconSpan.innerHTML = tab.icon;
          content.appendChild(iconSpan);
        }
        var labelSpan = document.createElement('span');
        labelSpan.textContent = tab.label;
        content.appendChild(labelSpan);
        btn.appendChild(content);
        btn.addEventListener(
          'click',
          function () {
            handleTabClick(tab.value);
          },
          { signal: signal }
        );
        tabButtons[tab.value] = btn;
        tabsContent.appendChild(btn);
      });
      return tabsContent;
    }

    if (hasTabs()) {
      rightSlot = el('div', 'gooey-search-tabs-right-slot');
      rightSlot.appendChild(buildTabs());
      closeBtn = buildCloseButton();
      rightSlot.appendChild(closeBtn);
      wrapper.appendChild(rightSlot);
    }

    root.appendChild(wrapper);

    /* ---------------- state helpers ---------------- */
    function currentValue() {
      return controlledValue ? options.value : internalValue;
    }
    function currentActiveTab() {
      return controlledTab ? options.activeTab : internalActiveTab;
    }
    function getInputExpandedWidth() {
      if (hasTabs() && lockedWidth) {
        return lockedWidth - BAR_COLLAPSED - GAP - CLOSE_SIZE;
      }
      return DEFAULT_INPUT_WIDTH;
    }
    function availableWidth() {
      var parent = root.parentElement || document.body;
      var w = parent.clientWidth || window.innerWidth;
      return Math.max(120, w);
    }
    function measure() {
      if (!hasTabs() || !tabsContent) {
        lockedWidth = null;
        wrapper.style.width = '';
        return;
      }
      // Measure the natural tabs width, then lock the wrapper to it.
      var w = BAR_COLLAPSED + GAP + tabsContent.scrollWidth;
      var max = availableWidth();
      if (w > max) w = max;
      lockedWidth = w;
      wrapper.style.width = w + 'px';
      if (expanded) {
        var iw = getInputExpandedWidth();
        var cap = Math.max(60, max - BAR_COLLAPSED - GAP - CLOSE_SIZE - 8);
        inputWrapper.style.width = Math.min(iw, cap) + 'px';
      }
    }
    function moveIndicator(animate) {
      if (!indicator) return;
      var active = currentActiveTab();
      var btn = tabButtons[active];
      if (!btn) {
        indicator.style.opacity = '0';
        return;
      }
      indicator.style.opacity = '1';
      if (!animate) {
        var prev = indicator.style.transition;
        indicator.style.transition = 'none';
        placeIndicator(btn);
        void indicator.offsetWidth; // reflow
        indicator.style.transition = prev;
      } else {
        placeIndicator(btn);
      }
      Object.keys(tabButtons).forEach(function (v) {
        var b = tabButtons[v];
        var isActive = v === active;
        b.setAttribute('aria-selected', isActive ? 'true' : 'false');
        if (options.classNames && options.classNames.activeTab) {
          b.classList.toggle(options.classNames.activeTab, isActive);
        }
      });
    }
    function placeIndicator(btn) {
      var x = btn.offsetLeft;
      var w = btn.offsetWidth;
      indicator.style.transform = 'translateX(' + x + 'px)';
      indicator.style.width = w + 'px';
    }

    function resolveGooeyRgb() {
      var fromStyle =
        options.style && typeof options.style['--gst-bg'] === 'string'
          ? parseCssColor(options.style['--gst-bg'])
          : null;
      if (fromStyle) return fromStyle;
      var dark =
        theme === 'dark' ||
        (theme === 'system' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches);
      return dark ? [30 / 255, 30 / 255, 30 / 255] : [1, 1, 1];
    }

    function applyTheme(t) {
      theme = t;
      wrapper.setAttribute('data-theme', t === 'system' ? resolveSystemTheme() : t);
      updateGooeyColors();
    }

    // The goo layer's constant color must match the bar background, so the
    // bridge merges invisibly. Recomputed on theme change (the React lib
    // re-renders the filter on theme change for the same reason).
    function updateGooeyColors() {
      if (!gooMatrix) return;
      var rgb = resolveGooeyRgb();
      gooMatrix.setAttribute(
        'values',
        '0 0 0 0 ' +
          rgb[0] +
          '  0 0 0 0 ' +
          rgb[1] +
          '  0 0 0 0 ' +
          rgb[2] +
          '  0 0 0 100 -50'
      );
      var brightness = (rgb[0] + rgb[1] + rgb[2]) / 3;
      var shadow =
        brightness < 0.5
          ? 'drop-shadow(0 2px 4px rgba(0,0,0,0.3)) drop-shadow(0 1px 2px rgba(0,0,0,0.2))'
          : 'drop-shadow(0 2px 4px rgba(0,0,0,0.08)) drop-shadow(0 1px 2px rgba(0,0,0,0.04))';
      wrapper.style.filter = 'url(#' + filterId + ') ' + shadow;
    }
    function resolveSystemTheme() {
      return typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
    }

    function dipBridge() {
      if (!bridge) return;
      if (bridgeTimer) clearTimeout(bridgeTimer);
      bridge.style.transition = 'height 0.06s ease-in';
      bridge.style.height = Math.max(2, Math.round(bridgeHeight * 0.3)) + 'px';
      bridgeTimer = setTimeout(function () {
        if (destroyed) return;
        bridge.style.transition = 'height 0.5s cubic-bezier(0.34, 1.56, 0.64, 1)';
        bridge.style.height = bridgeHeight + 'px';
      }, 60);
    }

    /* ---------------- expand / collapse ---------------- */
    function handleExpand() {
      if (expanded || destroyed) return;
      expanded = true;
      wrapper.setAttribute('data-expanded', 'true');
      trigger.setAttribute('aria-label', 'Search');
      trigger.tabIndex = -1;
      if (options.onExpandedChange) options.onExpandedChange(true);
      dipBridge();
      stopAnims();
      // No-tabs variant: mount the close slot.
      if (!hasTabs()) mountCloseSlot();
      var target = getInputExpandedWidth();
      var cap = Math.max(
        60,
        availableWidth() - BAR_COLLAPSED - GAP - CLOSE_SIZE - 8
      );
      target = Math.min(target, cap);
      var delay = hasTabs() ? FADE_DUR * 1000 : 0;
      track(
        animateValue(
          parseFloat(inputWrapper.style.width) || 0,
          target,
          { spring: useSpring, bounce: bounce, duration: 500, delay: delay },
          function (v) {
            inputWrapper.style.width = Math.max(0, v) + 'px';
          }
        )
      );
      inputWrapper.style.opacity = '1';
      requestAnimationFrame(function () {
        if (!destroyed) input.focus();
      });
    }

    function handleCollapse() {
      if (!expanded || destroyed) return;
      expanded = false;
      wrapper.setAttribute('data-expanded', 'false');
      trigger.setAttribute('aria-label', 'Open search');
      trigger.tabIndex = 0;
      if (options.onExpandedChange) options.onExpandedChange(false);
      if (!controlledValue) {
        internalValue = '';
        input.value = '';
      }
      dipBridge();
      stopAnims();
      var delay = hasTabs() ? FADE_DUR * 1000 : 0;
      var from = parseFloat(inputWrapper.style.width) || 0;
      track(
        animateValue(
          from,
          0,
          { spring: useSpring, bounce: bounce, duration: 500, delay: delay },
          function (v) {
            inputWrapper.style.width = Math.max(0, v) + 'px';
          },
          function () {
            inputWrapper.style.opacity = '0';
          }
        )
      );
      inputWrapper.style.opacity = '0';
      // Collapse the right slot back to the tabs width with a spring,
      // after the fade delay (mirrors the React effect).
      if (hasTabs() && rightSlot && lockedWidth) {
        var targetRsWidth = lockedWidth - BAR_COLLAPSED - GAP;
        if (collapseTimer) clearTimeout(collapseTimer);
        collapseTimer = setTimeout(function () {
          if (destroyed || expanded) return;
          var currentRsWidth = rightSlot.getBoundingClientRect().width;
          rightSlot.style.width = currentRsWidth + 'px';
          rightSlot.style.flexShrink = '0';
          bar.style.flexShrink = '1';
          bar.style.overflow = 'hidden';
          bar.style.minWidth = '0px';
          track(
            animateValue(
              currentRsWidth,
              targetRsWidth,
              { spring: true, bounce: bounce, duration: 500 },
              function (v) {
                rightSlot.style.width = v + 'px';
              },
              function () {
                rightSlot.style.width = '';
                rightSlot.style.flexShrink = '';
                bar.style.flexShrink = '';
                bar.style.overflow = '';
                bar.style.minWidth = '';
              }
            )
          );
        }, FADE_DUR * 1000);
      }
      if (!hasTabs()) unmountCloseSlot();
    }

    function mountCloseSlot() {
      if (closeSlot) return;
      closeSlot = el('div', 'gooey-search-tabs-right-slot gooey-search-tabs-close-slot');
      closeSlot.appendChild(buildCloseButton());
      wrapper.appendChild(closeSlot);
      requestAnimationFrame(function () {
        if (closeSlot && !destroyed) closeSlot.classList.add('gst-visible');
      });
    }
    function unmountCloseSlot() {
      if (!closeSlot) return;
      var slot = closeSlot;
      closeSlot = null;
      slot.classList.remove('gst-visible');
      setTimeout(function () {
        if (slot.parentNode) slot.parentNode.removeChild(slot);
      }, 160);
    }

    /* ---------------- events ---------------- */
    function handleTabClick(value) {
      if (!controlledTab) internalActiveTab = value;
      moveIndicator(true);
      if (options.onTabChange) options.onTabChange(value);
    }

    trigger.addEventListener('click', handleExpand, { signal: signal });
    input.addEventListener(
      'input',
      function () {
        var val = input.value;
        if (!controlledValue) internalValue = val;
        if (options.onChange) options.onChange(val);
      },
      { signal: signal }
    );
    input.addEventListener(
      'keydown',
      function (e) {
        if (e.key === 'Enter') {
          if (options.onSearch) options.onSearch(currentValue());
        } else if (e.key === 'Escape') {
          handleCollapse();
        }
      },
      { signal: signal }
    );
    window.addEventListener(
      'resize',
      function () {
        measure();
        moveIndicator(false);
      },
      { signal: signal }
    );
    if (theme === 'system' && typeof window.matchMedia === 'function') {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      mediaListener = function () {
        applyTheme('system');
      };
      if (mq.addEventListener) mq.addEventListener('change', mediaListener);
      else if (mq.addListener) mq.addListener(mediaListener);
    }

    /* ---------------- init ---------------- */
    if (expanded) {
      inputWrapper.style.opacity = '1';
      if (!hasTabs()) mountCloseSlot();
    }
    requestAnimationFrame(function () {
      if (destroyed) return;
      measure();
      if (expanded) {
        var iw = getInputExpandedWidth();
        var cap = Math.max(
          60,
          availableWidth() - BAR_COLLAPSED - GAP - CLOSE_SIZE - 8
        );
        inputWrapper.style.width = Math.min(iw, cap) + 'px';
        if (options.defaultExpanded) input.focus();
      }
      moveIndicator(false);
    });

    /* ---------------- public API ---------------- */
    return {
      setValue: function (v) {
        if (!controlledValue) internalValue = v;
        input.value = v;
      },
      getValue: function () {
        return currentValue();
      },
      setActiveTab: function (value) {
        if (!controlledTab) internalActiveTab = value;
        moveIndicator(true);
      },
      getActiveTab: function () {
        return currentActiveTab();
      },
      setTabs: function (newTabs) {
        tabs = Array.isArray(newTabs) ? newTabs.slice() : [];
        if (rightSlot) {
          var oldTabs = tabsContent;
          var fresh = buildTabs();
          rightSlot.replaceChild(fresh, oldTabs);
          tabsContent = fresh;
        } else if (hasTabs()) {
          // Tabs added after mount without tabs: rebuild the right slot.
          rightSlot = el('div', 'gooey-search-tabs-right-slot');
          rightSlot.appendChild(buildTabs());
          closeBtn = buildCloseButton();
          rightSlot.appendChild(closeBtn);
          if (bridge) wrapper.insertBefore(rightSlot, bridge.nextSibling);
          else wrapper.appendChild(rightSlot);
          unmountCloseSlot();
        }
        lockedWidth = null;
        requestAnimationFrame(function () {
          if (destroyed) return;
          measure();
          moveIndicator(false);
        });
      },
      expand: handleExpand,
      collapse: handleCollapse,
      isExpanded: function () {
        return expanded;
      },
      setTheme: function (t) {
        applyTheme(t);
      },
      setGooey: function (on) {
        // Toggles the gooey rendering only if the filter was rendered at
        // mount (gooey:true). Mount with gooey:false and there is no filter
        // to turn on — re-mount instead.
        gooey = !!on;
        if (on && filterSvg) {
          wrapper.setAttribute('data-gooey', '');
          wrapper.style.gap = '0';
          updateGooeyColors();
        } else {
          wrapper.removeAttribute('data-gooey');
          wrapper.style.filter = '';
          wrapper.style.gap = '';
        }
      },
      destroy: function () {
        destroyed = true;
        stopAnims();
        if (bridgeTimer) clearTimeout(bridgeTimer);
        if (collapseTimer) clearTimeout(collapseTimer);
        abort.abort();
        if (mediaListener && typeof window.matchMedia === 'function') {
          var mq = window.matchMedia('(prefers-color-scheme: dark)');
          if (mq.removeEventListener) mq.removeEventListener('change', mediaListener);
          else if (mq.removeListener) mq.removeListener(mediaListener);
        }
        if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
      },
    };
  }

  global.GooeySearchTabs = {
    mount: mount,
    animationPresets: PRESETS,
  };
})(typeof window !== 'undefined' ? window : this);
