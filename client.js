window.__ModuleLoader__.load({
  id: 'dsh-ui-font-scale',
  factory(require) {
    'use strict';

    const React = require('react');
    const BASE_FONT_SIZE = 13;
    const FONT_SIZES = [13, 14, 15, 16, 17, 18, 19, 20];
    const DEFAULT_FONT_SIZE = 14;
    const DEFAULT_SCALE = DEFAULT_FONT_SIZE / BASE_FONT_SIZE;
    const MIN_SCALE = 1;
    const MAX_SCALE = FONT_SIZES[FONT_SIZES.length - 1] / BASE_FONT_SIZE;
    const STORAGE_KEY = 'dsh-ui-font-scale:factor';

    function scaleForSize(size) {
      return size / BASE_FONT_SIZE;
    }

    function sizeForScale(scale) {
      const pixels = BASE_FONT_SIZE * scale;
      let nearest = FONT_SIZES[0];
      for (const size of FONT_SIZES) {
        if (Math.abs(size - pixels) < Math.abs(nearest - pixels)) nearest = size;
      }
      return nearest;
    }

    const TOKEN_NAMES = [
      'xl-24',
      'l-20',
      'm-18',
      'base-16',
      'base-strong-16',
      's-14',
      's-strong-14',
      'xs-13',
      'xs-strong-13',
      'xxs-12',
      'xxs-strong-12',
      'xxxs-11',
      'xxxs-strong-11',
    ];

    const TOKEN_FALLBACKS = {
      'xl-24': '600 24px/32px var(--dsw-font-family)',
      'l-20': '500 20px/28px var(--dsw-font-family)',
      'm-18': '500 16px/28px var(--dsw-font-family)',
      'base-16': '16px/24px var(--dsw-font-family)',
      'base-strong-16': '500 16px/24px var(--dsw-font-family)',
      's-14': '14px/22px var(--dsw-font-family)',
      's-strong-14': '500 14px/22px var(--dsw-font-family)',
      'xs-13': '13px/20px var(--dsw-font-family)',
      'xs-strong-13': '500 13px/20px var(--dsw-font-family)',
      'xxs-12': '12px/18px var(--dsw-font-family)',
      'xxs-strong-12': '500 12px/18px var(--dsw-font-family)',
      'xxxs-11': '11px/14px var(--dsw-font-family)',
      'xxxs-strong-11': '500 11px/14px var(--dsw-font-family)',
    };

    const VERTICAL_PROPERTIES = [
      'line-height',
      'height',
      'min-height',
      'max-height',
      'padding-top',
      'padding-bottom',
      'margin-top',
      'margin-bottom',
    ];

    const CONTENT_SELECTOR = /\.markdown\b|\[data-conversation|\.md-|\.code(?:_|\.|\b)|\.codeBlock/i;
    // Native popup menus and non-client title-bar controls live outside page CSS.
    const CHROME_SELECTOR = /titlebar|window-controls|windowControls|data-windows-titlebar|scrollbar/i;
    // Match only the base classes. State rules can mention both the track and its child.
    const SWITCH_TRACK = /^\.(?:dshDesktopSettingsToggle|(?:[\w-]+_)?switch)$/;
    const SWITCH_THUMB = /^\.(?:dshDesktopSettingsToggleKnob|(?:[\w-]+_)?(?:thumb|switchKnob))$/;

    function clampScale(value) {
      const number = Number(value);
      if (!Number.isFinite(number)) return DEFAULT_SCALE;
      return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(number * 1000) / 1000));
    }

    function readState() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw === 'off') return { scale: DEFAULT_SCALE, disabled: true };
        if (raw !== null && raw !== '') return { scale: clampScale(raw), disabled: false };
      } catch (error) {
        /* Storage can be unavailable; the default still applies. */
      }
      return { scale: DEFAULT_SCALE, disabled: false };
    }

    const initial = readState();
    let factor = initial.scale;
    let disabled = initial.disabled;
    let observer;
    let menuObserver;
    let scanTimer;
    let retryTimer;
    let scheduled = [];
    let installed = false;
    let captionMenuRoot;
    let captionMenuStyle;

    const ruleOriginals = new Map();
    const tokenOriginals = new Map();
    const dimensionOriginals = new Map();

    function formatPx(value) {
      const rounded = Math.round(value * 100) / 100;
      if (Number.isInteger(rounded)) return `${rounded}px`;
      return `${String(rounded).replace(/0+$/, '').replace(/\.$/, '')}px`;
    }

    function hasContentVariable(value) {
      return /var\(\s*--dsh-(?:content|code|terminal)-/i.test(value);
    }

    /** Scale every px length in a font-size-like value, preserving other units. */
    function scalePxText(value) {
      if (typeof value !== 'string' || value === '' || hasContentVariable(value)) return value;
      return value.replace(/(-?(?:\d+\.?\d*|\.\d+))px\b/gi, (match, number) => {
        const amount = Number(number);
        if (!Number.isFinite(amount) || amount === 0) return match;
        return formatPx(amount * factor);
      });
    }

    /** A font shorthand owns a size and an optional /line-height; scale both. */
    function scaleFontShorthand(value) {
      if (typeof value !== 'string' || value === '' || hasContentVariable(value)) return value;
      return value.replace(/(-?(?:\d+\.?\d*|\.\d+))px\b/gi, (match, number) => {
        const amount = Number(number);
        if (!Number.isFinite(amount) || amount === 0) return match;
        return formatPx(amount * factor);
      });
    }

    function restoreProperty(style, property, value, priority) {
      if (value) style.setProperty(property, value, priority);
      else style.removeProperty(property);
    }

    function parseSinglePx(value) {
      const match = /^(-?(?:\d+\.?\d*|\.\d+))px$/i.exec(String(value || '').trim());
      return match === null ? null : Number(match[1]);
    }

    function verticalLimit(property) {
      if (property === 'line-height') return 48;
      if (property === 'height' || property === 'min-height' || property === 'max-height') return 80;
      return 32;
    }

    function skipVerticalRule(rule) {
      const selector = rule.selectorText || '';
      if (selector === '') return true;
      if (CONTENT_SELECTOR.test(selector) || CHROME_SELECTOR.test(selector)) return true;
      return /^(?:\*|html|body|:root|#root)(?:\b|$)/i.test(selector.trim());
    }

    function savedDimension(rule, property) {
      const saved = dimensionOriginals.get(rule);
      return saved === undefined ? undefined : saved.get(property);
    }

    function rememberDimension(rule, property, style, value) {
      let saved = dimensionOriginals.get(rule);
      if (saved === undefined) {
        saved = new Map();
        dimensionOriginals.set(rule, saved);
      }
      if (!saved.has(property)) saved.set(property, { value, priority: style.getPropertyPriority(property) });
      return saved.get(property);
    }

    function scaleVerticalValue(value) {
      const amount = parseSinglePx(value);
      if (amount === null || amount === 0) return null;
      return formatPx(amount * factor);
    }

    function scaleSquareWidth(rule, style, height) {
      const saved = savedDimension(rule, 'width');
      const raw = saved === undefined ? style.getPropertyValue('width') : saved.value;
      const width = parseSinglePx(raw);
      if (width === null || Math.abs(width) <= 1 || Math.abs(width) > 80) return;
      if (Math.abs(Math.abs(width) - Math.abs(height)) > 1) return;
      const original = saved === undefined ? rememberDimension(rule, 'width', style, raw) : saved;
      style.setProperty('width', scaleVerticalValue(original.value), original.priority);
    }

    function scaleVertical(rule, style, property) {
      const saved = savedDimension(rule, property);
      if (saved === undefined) {
        const raw = style.getPropertyValue(property);
        if (raw === '' || hasContentVariable(raw)) return;
        const amount = parseSinglePx(raw);
        if (amount === null || Math.abs(amount) <= 1 || Math.abs(amount) > verticalLimit(property)) return;
        rememberDimension(rule, property, style, raw);
        return;
      }
      if (!saved.value) return;
      style.setProperty(property, scaleVerticalValue(saved.value), saved.priority);
      if (property === 'height') {
        const height = parseSinglePx(saved.value);
        if (height !== null) scaleSquareWidth(rule, style, height);
      }
    }

    function scaleSwitch(rule) {
      const { selectorText, style } = rule;
      const track = SWITCH_TRACK.test(selectorText);
      if (!track && !SWITCH_THUMB.test(selectorText)) return false;

      // Some modules also call a whole settings row or a text button "switch".
      // Use the original sizes so a rescan cannot turn one into a capsule.
      const width = savedDimension(rule, 'width')?.value ?? style.getPropertyValue('width');
      const height = savedDimension(rule, 'height')?.value ?? style.getPropertyValue('height');
      const radius = style.getPropertyValue('border-radius');
      const round = radius === '50%' || parseSinglePx(radius) >= parseSinglePx(height) / 2;
      if (!round) return false;
      if (!track) return width === '16px' && height === '16px';
      const standard = width === '36px' && height === '20px';
      const market = width === '38px' && height === '22px';
      if (!standard && !market) return false;

      // One zoom scales padding, thumb and its translate/left motion together.
      const original = rememberDimension(rule, 'zoom', style, style.getPropertyValue('zoom'));
      style.setProperty('zoom', String(factor), original.priority);
      return true;
    }

    function scaleRule(rule) {
      const style = rule.style;
      if (!style || scaleSwitch(rule)) return;

      let original = ruleOriginals.get(rule);
      if (original === undefined) {
        const font = style.getPropertyValue('font');
        const fontSize = style.getPropertyValue('font-size');
        if (font || fontSize) {
          original = {
            font,
            fontPriority: style.getPropertyPriority('font'),
            fontSize,
            fontSizePriority: style.getPropertyPriority('font-size'),
          };
          ruleOriginals.set(rule, original);
        }
      }

      const vertical = !skipVerticalRule(rule);
      if (vertical) {
        for (const property of VERTICAL_PROPERTIES) scaleVertical(rule, style, property);
      }

      if (original !== undefined) {
        if (original.font) style.setProperty('font', scaleFontShorthand(original.font), original.fontPriority);
        if (original.fontSize) style.setProperty('font-size', scalePxText(original.fontSize), original.fontSizePriority);
      }

      if (vertical) {
        for (const property of VERTICAL_PROPERTIES) scaleVertical(rule, style, property);
      }
    }

    function restoreCaptionMenu() {
      if (captionMenuStyle) captionMenuStyle.remove();
      captionMenuStyle = undefined;
      captionMenuRoot = undefined;
    }

    function scaleCaptionMenu() {
      const shadowRoot = document.querySelector('[data-windows-menu]')?.shadowRoot;
      if (disabled || !shadowRoot) {
        restoreCaptionMenu();
        return;
      }
      if (captionMenuRoot !== shadowRoot) {
        restoreCaptionMenu();
        captionMenuRoot = shadowRoot;
        captionMenuStyle = document.createElement('style');
        captionMenuStyle.dataset.dshUiFontScale = 'caption-menu';
        shadowRoot.append(captionMenuStyle);
      }
      captionMenuStyle.textContent = `[role="menubar"] > button { font-size: ${formatPx(14 * factor)} !important; }`;
    }

    function containsCaptionMenu(node) {
      return node && node.nodeType === 1
        && (node.matches?.('[data-windows-menu]') || node.querySelector?.('[data-windows-menu]'));
    }

    function watchCaptionMenu() {
      if (menuObserver !== undefined || !document.body || document.querySelector('[data-windows-menu]')?.shadowRoot) return;
      menuObserver = new MutationObserver((records) => {
        if (records.some((record) => [...record.addedNodes, ...record.removedNodes].some(containsCaptionMenu))) {
          scaleCaptionMenu();
          if (document.querySelector('[data-windows-menu]')?.shadowRoot && menuObserver) {
            menuObserver.disconnect();
            menuObserver = undefined;
          }
        }
      });
      menuObserver.observe(document.body, { childList: true, subtree: true });
    }

    function walkRules(rules) {
      if (!rules) return;
      for (let index = 0; index < rules.length; index += 1) {
        const rule = rules[index];
        try {
          if (rule.type === 1) scaleRule(rule);
          if (rule.cssRules && rule.cssRules.length) walkRules(rule.cssRules);
          else if (rule.styleSheet) walkRules(rule.styleSheet.cssRules);
        } catch (error) {
          /* A single inaccessible rule must not stop the scan. */
        }
      }
    }

    function applyTokens() {
      const body = document.body;
      if (!body) return;
      const computed = window.getComputedStyle(body);
      for (const name of TOKEN_NAMES) {
        const property = `--dsw-font-${name}`;
        let original = tokenOriginals.get(property);
        if (original === undefined) {
          original = computed.getPropertyValue(property).trim() || TOKEN_FALLBACKS[name];
          if (!original) continue;
          tokenOriginals.set(property, original);
        }
        const scaled = scaleFontShorthand(original);
        body.style.setProperty(property, scaled, 'important');
        const size = scaled.match(/(-?(?:\d+\.?\d*|\.\d+))px\b/);
        if (size) {
          const sizeProperty = `${property}-font-size`;
          if (!tokenOriginals.has(sizeProperty)) {
            tokenOriginals.set(sizeProperty, computed.getPropertyValue(sizeProperty).trim() || `${size[1]}px`);
          }
          body.style.setProperty(sizeProperty, formatPx(Number(size[1])), 'important');
        }
        const lineHeight = scaled.match(/\/\s*(-?(?:\d+\.?\d*|\.\d+))px/);
        if (lineHeight) {
          const lineHeightProperty = `${property}-line-height`;
          if (!tokenOriginals.has(lineHeightProperty)) {
            tokenOriginals.set(lineHeightProperty, computed.getPropertyValue(lineHeightProperty).trim() || `${lineHeight[1]}px`);
          }
          body.style.setProperty(lineHeightProperty, formatPx(Number(lineHeight[1])), 'important');
        }
      }
    }

    function scan() {
      if (disabled || !document.body) return;
      const sheets = Array.from(document.styleSheets);
      for (const sheet of sheets) {
        try {
          if (sheet.disabled) continue;
          walkRules(sheet.cssRules);
        } catch (error) {
          /* Cross-origin and still-loading sheets are skipped. */
        }
      }
      applyTokens();
      document.documentElement.dataset.dshUiFontScale = String(factor);
      document.documentElement.style.setProperty('--dsh-ui-scale', String(factor));
      scaleCaptionMenu();
    }

    function scheduleScan() {
      if (disabled) return;
      window.clearTimeout(scanTimer);
      scanTimer = window.setTimeout(scan, 60);
    }

    function onResourceLoad(event) {
      const target = event.target;
      if (target && (target.tagName === 'LINK' || target.tagName === 'STYLE')) scheduleScan();
    }

    function startObserver() {
      if (observer !== undefined) return;
      observer = new MutationObserver(scheduleScan);
      observer.observe(document.head, { childList: true, subtree: true });
      watchCaptionMenu();
      document.addEventListener('load', onResourceLoad, true);
    }

    function restoreRules() {
      for (const [rule, original] of ruleOriginals) {
        try {
          restoreProperty(rule.style, 'font', original.font, original.fontPriority);
          restoreProperty(rule.style, 'font-size', original.fontSize, original.fontSizePriority);
        } catch (error) {
          /* A detached rule is already inert. */
        }
      }
      ruleOriginals.clear();

      for (const [rule, saved] of dimensionOriginals) {
        try {
          for (const [property, original] of saved) {
            restoreProperty(rule.style, property, original.value, original.priority);
          }
        } catch (error) {
          /* A detached rule is already inert. */
        }
      }
      dimensionOriginals.clear();
    }

    function restore() {
      restoreRules();
      restoreCaptionMenu();
      const body = document.body;
      if (body) {
        for (const property of tokenOriginals.keys()) body.style.removeProperty(property);
      }
      tokenOriginals.clear();
      delete document.documentElement.dataset.dshUiFontScale;
      document.documentElement.style.removeProperty('--dsh-ui-scale');
    }

    function setSize(size) {
      return setScale(scaleForSize(size));
    }

    function setScale(next) {
      factor = clampScale(next);
      disabled = false;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(factor));
      } catch (error) {
        /* Keep the in-memory choice when storage is unavailable. */
      }
      restore();
      scan();
      startObserver();
      announce();
      return factor;
    }

    function enable() {
      if (!disabled) return factor;
      disabled = false;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(factor));
      } catch (error) {
        /* Keep the in-memory choice when storage is unavailable. */
      }
      scan();
      startObserver();
      announce();
      return factor;
    }

    function disable() {
      disabled = true;
      try {
        window.localStorage.setItem(STORAGE_KEY, 'off');
      } catch (error) {
        /* The current page still restores. */
      }
      restore();
      announce();
      return factor;
    }

    function announce() {
      try {
        window.dispatchEvent(new CustomEvent('dsh-ui-font-scale', {
          detail: { scale: factor, size: sizeForScale(factor) },
        }));
      } catch (error) {
        /* Older embedded browsers may lack CustomEvent. */
      }
    }

    function rowText() {
      const language = (document.documentElement.getAttribute('lang') || navigator.language || 'zh').toLowerCase();
      if (language.indexOf('zh') === 0) {
        return {
          title: '界面字号',
          description: '界面文字与控件整体放大，不影响会话内容。',
        };
      }
      return {
        title: 'Interface font size',
        description: 'Scales interface text, line height and control size; conversation text stays unchanged.',
        suffix: ' (default)',
      };
    }

    const rowStyle = {
      display: 'flex',
      alignItems: 'center',
      gap: 'calc(8px * var(--dsh-ui-scale, 1))',
      padding: 'calc(16px * var(--dsh-ui-scale, 1)) 0',
      borderBottom: '0.5px solid var(--dsw-alias-border-l2)',
    };
    const rowTextStyle = {
      flex: '1 1 auto',
      minWidth: 0,
      display: 'flex',
      flexDirection: 'column',
      gap: 'calc(4px * var(--dsh-ui-scale, 1))',
      paddingRight: '24px',
    };
    const titleStyle = {
      fontSize: 'var(--dsw-font-s-14-font-size, 14px)',
      fontWeight: 400,
      lineHeight: 'var(--dsw-font-s-14-line-height, 22px)',
      color: 'var(--dsw-alias-label-primary)',
    };
    const descriptionStyle = {
      fontSize: 'var(--dsw-font-xxs-12-font-size, 12px)',
      fontWeight: 400,
      lineHeight: 'var(--dsw-font-xxs-12-line-height, 18px)',
      color: 'var(--dsw-alias-label-tertiary)',
      textWrap: 'pretty',
    };
    const controlStyle = {
      flex: 'none',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.571em',
      fontFamily: 'inherit',
      fontSize: 'var(--dsw-font-s-14-font-size, 14px)',
      lineHeight: 'var(--dsw-font-s-14-line-height, 22px)',
    };
    const stepperStyle = {
      position: 'relative',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      minWidth: '5.143em',
      height: '2.571em',
      borderRadius: 'var(--dsw-radius-md)',
      background: 'var(--dsw-alias-bg-module-platform)',
      color: 'var(--dsw-alias-label-primary)',
    };
    const valueStyle = {
      minWidth: '1.286em',
      textAlign: 'center',
      fontSize: '1em',
      lineHeight: '1.571em',
      fontVariantNumeric: 'tabular-nums',
    };
    const unitStyle = {
      fontSize: '1em',
      lineHeight: '1.571em',
      color: 'var(--dsw-alias-label-secondary)',
    };
    const arrowStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '1.214em',
      height: '0.857em',
      padding: 0,
      border: 'none',
      borderRadius: 'var(--dsw-radius-xs)',
      background: 'color-mix(in srgb, var(--dsw-alias-bg-layer-1) 75%, transparent)',
      color: 'var(--dsw-alias-label-primary)',
      cursor: 'pointer',
      fontFamily: 'inherit',
      fontSize: '1em',
      lineHeight: 1,
    };
    const arrowDisabledStyle = {
      color: 'var(--dsw-alias-label-caption)',
      cursor: 'default',
    };

    function chevron(up) {
      return React.createElement(
        'svg',
        {
          width: '0.643em',
          height: '0.643em',
          viewBox: '0 0 9 9',
          'aria-hidden': 'true',
          focusable: 'false',
        },
        React.createElement('path', {
          d: up ? 'M1.5 6 4.5 3 7.5 6' : 'M1.5 3 4.5 6 7.5 3',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      );
    }

    function createSettingsRow() {
      return function SettingsRow() {
        const api = window.__dshUiFontScale;
        const [value, setValue] = React.useState(() => sizeForScale(api ? api.scale : DEFAULT_SCALE));
        const [hovered, setHovered] = React.useState(false);
        const [focused, setFocused] = React.useState(false);
        const [noHover] = React.useState(() => (
          typeof window.matchMedia === 'function' ? window.matchMedia('(hover: none)').matches : false
        ));
        const text = rowText();
        const minimum = FONT_SIZES[0];
        const maximum = FONT_SIZES[FONT_SIZES.length - 1];
        const step = (delta) => {
          const next = Math.min(maximum, Math.max(minimum, value + delta));
          if (next === value) return;
          if (api) api.setSize(next);
          setValue(next);
        };
        const baseId = React.useId();
        const titleId = `${baseId}-title`;
        const descriptionId = `${baseId}-description`;
        React.useEffect(() => {
          const onScale = (event) => {
            const next = event && event.detail ? event.detail.scale : undefined;
            if (typeof next === 'number') setValue(sizeForScale(next));
          };
          window.addEventListener('dsh-ui-font-scale', onScale);
          return () => window.removeEventListener('dsh-ui-font-scale', onScale);
        }, []);
        const arrowsVisible = hovered || focused || noHover;
        return React.createElement(
          'div',
          { style: rowStyle },
          React.createElement(
            'div',
            { style: rowTextStyle },
            React.createElement('div', { id: titleId, style: titleStyle }, text.title),
            React.createElement('div', { id: descriptionId, style: descriptionStyle }, text.description),
          ),
          React.createElement(
            'div',
            {
              style: controlStyle,
              role: 'group',
              'aria-labelledby': titleId,
              'aria-describedby': descriptionId,
            },
            React.createElement(
              'div',
              {
                style: stepperStyle,
                onMouseEnter: () => setHovered(true),
                onMouseLeave: () => setHovered(false),
                onFocus: () => setFocused(true),
                onBlur: () => setFocused(false),
              },
              React.createElement('span', { style: valueStyle }, value),
              React.createElement(
                'span',
                {
                  style: {
                    position: 'absolute',
                    right: '0.571em',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.143em',
                    opacity: arrowsVisible ? 1 : 0,
                    transition: 'opacity var(--ds-transition-duration-fast) var(--ds-ease-in-out)',
                  },
                },
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    style: value >= maximum ? { ...arrowStyle, ...arrowDisabledStyle } : arrowStyle,
                    disabled: value >= maximum,
                    'aria-label': '增大界面字号',
                    onClick: () => step(1),
                  },
                  chevron(true),
                ),
                React.createElement(
                  'button',
                  {
                    type: 'button',
                    style: value <= minimum ? { ...arrowStyle, ...arrowDisabledStyle } : arrowStyle,
                    disabled: value <= minimum,
                    'aria-label': '减小界面字号',
                    onClick: () => step(-1),
                  },
                  chevron(false),
                ),
              ),
            ),
            React.createElement('span', { style: unitStyle }, 'px'),
          ),
        );
      };
    }

    const SettingsRow = createSettingsRow();

    function start() {
      if (!document.body) {
        retryTimer = window.setTimeout(start, 50);
        return;
      }
      scan();
      if (disabled) return;
      startObserver();
      for (const delay of [0, 250, 1000, 3000]) {
        scheduled.push(window.setTimeout(scheduleScan, delay));
      }
    }

    function install() {
      if (installed) return () => {};
      installed = true;

      Object.defineProperty(window, '__dshUiFontScale', {
        configurable: true,
        value: {
          installed: true,
          get scale() {
            return factor;
          },
          get size() {
            return sizeForScale(factor);
          },
          get sizes() {
            return FONT_SIZES.slice();
          },
          get disabled() {
            return disabled;
          },
          set: setScale,
          setSize,
          enable,
          disable,
          rescan: scan,
        },
      });

      start();

      return () => {
        installed = false;
        window.clearTimeout(scanTimer);
        window.clearTimeout(retryTimer);
        for (const handle of scheduled) window.clearTimeout(handle);
        scheduled = [];
        if (observer !== undefined) {
          observer.disconnect();
          observer = undefined;
        }
        if (menuObserver !== undefined) {
          menuObserver.disconnect();
          menuObserver = undefined;
        }
        document.removeEventListener('load', onResourceLoad, true);
        restore();
        delete window.__dshUiFontScale;
      };
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        let dispose;
        try {
          dispose = install();
        } catch (error) {
          console.error('[dsh-ui-font-scale] failed to start', error);
          return;
        }
        if (typeof ctx.effect === 'function') ctx.effect(() => dispose);
        else window.addEventListener('pagehide', dispose, { once: true });

        try {
          ctx.slots.inject('settings.general.item', () => ctx.slots.register({
            name: 'settings.general.item',
            id: 'ui-font-scale',
            order: 11.5,
          }, SettingsRow));
        } catch (error) {
          console.error('[dsh-ui-font-scale] failed to register settings row', error);
        }
      },
    };
  },
});
