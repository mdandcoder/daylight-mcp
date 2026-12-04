// MCP Click/Interaction Helpers — injected into every page
// This file is loaded by safari.js at startup, escaped, and injected via AppleScript `do JavaScript`.
// It is also used by the extension's execInTab for the AppleScript fallback path.
// IMPORTANT: Keep compatible with all browsers — no ES6+ modules, use var where possible.

if (window.__mcpVersion !== 7) {
  window.__mcpVersion = 7;
  window.__mcpRefs = window.__mcpRefs || {};
  window.__mcpCachedRoots = null;
  window.__mcpRootsDirty = true;
  if (!window.__mcpRootsObserver) {
    window.__mcpRootsObserver = new MutationObserver(function() { window.__mcpRootsDirty = true; });
    window.__mcpRootsObserver.observe(document.documentElement, { childList: true, subtree: true });
  }
  window.mcpCollectRoots = function() {
    if (!window.__mcpRootsDirty && window.__mcpCachedRoots) return window.__mcpCachedRoots;
    var roots = [];
    // Closed roots come from the getter the extension's content.js installs at
    // document_start; without it mcpFindRef fell back to coordinates and returned the host.
    var getShadowRoot = window.__mcpGetShadowRoot || function(el) { return el.shadowRoot; };
    function collect(root) {
      roots.push(root);
      var all = root.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) {
        var shadow = getShadowRoot(all[i]);
        if (shadow) collect(shadow);
      }
    }
    collect(document);
    var iframes = document.querySelectorAll('iframe');
    for (var i = 0; i < iframes.length; i++) {
      try { var doc = iframes[i].contentDocument; if (doc) collect(doc); } catch (e) {}
    }
    window.__mcpCachedRoots = roots;
    window.__mcpRootsDirty = false;
    return roots;
  };
  // Daylight: the first VISIBLE match (page, open shadow roots, same-origin iframes), else the first match.
  // The first match alone acted on a hidden copy earlier in the page (a mobile menu's search box, a template)
  // while the agent cursor pointed at the visible one. Every selector lookup of the tool goes through here.
  window.mcpQueryVisible = function(selector) {
    var first = null;
    var scan = function(root) {
      var list;
      try { list = root.querySelectorAll(selector); } catch (e) { return null; }
      for (var k = 0; k < list.length; k++) {
        if (!first) first = list[k];
        if (window.mcpIsVisible(list[k])) return list[k];
      }
      return null;
    };
    var roots = window.mcpCollectRoots(), hit = null, i;
    for (i = 0; i < roots.length && !hit; i++) hit = scan(roots[i]);
    var iframes = document.querySelectorAll('iframe');
    for (i = 0; i < iframes.length && !hit; i++) {
      try { var doc = iframes[i].contentDocument; if (doc) hit = scan(doc); } catch (e) {}
    }
    return hit || first;
  };
  window.mcpQuerySelectorDeep = function(selector) { return window.mcpQueryVisible(selector); };
  window.mcpElementFromPoint = function(x, y) {
    var el = document.elementFromPoint(x, y);
    while (el && el.shadowRoot) {
      try {
        if (typeof el.shadowRoot.elementFromPoint !== 'function') break;
        var inner = el.shadowRoot.elementFromPoint(x, y);
        if (!inner || inner === el) break;
        el = inner;
      } catch (e) { break; }
    }
    return el;
  };
  window.mcpIsVisible = function(el) {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    var cs = window.getComputedStyle(el);
    // Daylight: a transparent form control is still the control. Custom switches and checkboxes (MUI,
    // Bootstrap, most design systems) keep the real input at opacity 0 over their drawing; treating it as
    // hidden sent the click up to a page container and from there to whatever sat in its middle.
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse' || (parseFloat(cs.opacity) === 0 && !/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName))) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  window.mcpIsActionable = function(el) {
    if (!window.mcpIsVisible(el)) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    if (el.matches && el.matches('input[type="hidden"]')) return false;
    var cs = window.getComputedStyle(el);
    if (cs && cs.pointerEvents === 'none') return false;
    return true;
  };
  window.mcpPickActionable = function(el) {
    var node = el && el.nodeType === 1 ? el : (el && el.parentElement) || null;
    var start = node, rs = start && start.getBoundingClientRect ? start.getBoundingClientRect() : null;
    while (node) {
      if (window.mcpIsActionable(node) && node.matches && node.matches('a[href],button,input:not([type="hidden"]),textarea,select,summary,label,option,[role],[onclick],[tabindex],[contenteditable=""],[contenteditable="true"]')) {
        // Daylight: never climb to a container far bigger than the element (a <main tabindex=-1>, a
        // dialog, a landmark). Its middle is somewhere else on the page, so the click landed on whatever
        // sat there. The element's own click still bubbles up to the container's handlers.
        // Not above a real control, though: a full-width button or a wide listbox option stays the target
        // (keeping its inner <span> sent React's click to the span, and MUI read the wrong option index).
        if (node !== start && rs && !node.matches('a[href],button,input,select,textarea,summary,label,option,[role=button],[role=link],[role=option],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=treeitem]')) {
          var ra = node.getBoundingClientRect();
          if (ra.width > Math.max(rs.width * 4, 400) || ra.height > Math.max(rs.height * 4, 240)) return start;
        }
        return node;
      }
      node = node.parentElement;
    }
    return el && el.nodeType === 1 ? el : null;
  };
  window.mcpFindByAttr = function(attr, value, selector) {
    if (!value) return null;
    var roots = window.mcpCollectRoots();
    var sel = selector || ('[' + attr + ']');
    for (var i = 0; i < roots.length; i++) {
      var els = roots[i].querySelectorAll(sel);
      for (var j = 0; j < els.length; j++) {
        var current = attr === 'href' ? els[j].href : els[j].getAttribute(attr);
        if (current === value && window.mcpIsVisible(els[j])) return els[j];
      }
    }
    return null;
  };
  window.mcpNormalizeText = function(value) {
    return String(value || '').replace(/\s+/g, ' ').trim();
  };
  window.mcpResolveTarget = function(el) {
    var base = window.mcpPickActionable(el) || el;
    if (!base) return null;
    // A form control stays the target. A consent checkbox's label often wraps a policy link,
    // and the probe points below can land on that link (or on the label around a hidden
    // input), so the click would follow the link instead of toggling the box.
    var baseIsControl = !!(base.matches && base.matches('input:not([type="hidden"]),select,textarea,label'));
    var stealsControl = function(cand) {
      if (!baseIsControl || cand === base) return false;
      return cand.contains(base) || !!(cand.matches && cand.matches('a[href],button,input,select,textarea'));
    };
    try { base.scrollIntoView({ block: 'center', inline: 'center' }); } catch (e) {}
    var r = base.getBoundingClientRect();
    var dx = Math.min(12, Math.max(4, r.width / 4));
    var dy = Math.min(12, Math.max(4, r.height / 4));
    var pts = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + dx, r.top + r.height / 2],
      [r.right - dx, r.top + r.height / 2],
      [r.left + r.width / 2, r.top + dy],
      [r.left + r.width / 2, r.bottom - dy]
    ];
    for (var i = 0; i < pts.length; i++) {
      var x = pts[i][0], y = pts[i][1];
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
      var hit = window.mcpElementFromPoint(x, y);
      if (!hit) continue;
      if (base === hit || base.contains(hit) || hit.contains(base)) {
        var picked = window.mcpPickActionable(hit) || hit;
        return stealsControl(picked) ? base : picked;
      }
      // Overlay pattern: transparent button/link overlays a text label (e.g. dropdown items).
      // If the hit is an interactive element sharing a nearby common ancestor, prefer it.
      var hitAction = window.mcpPickActionable(hit);
      if (hitAction && hitAction !== base && !stealsControl(hitAction) && hitAction.matches && hitAction.matches('button,a[href],[role="button"],[role="option"],[role="menuitem"]')) {
        var p = base.parentElement;
        for (var k = 0; k < 4 && p; k++) {
          if (p.contains(hitAction)) return hitAction;
          p = p.parentElement;
        }
      }
    }
    return base;
  };
  window.mcpClick = function(el) {
    window.__mcpLastClick = null;
    var target = window.mcpResolveTarget(el);
    if (!window.mcpIsActionable(target)) return false;
    var r = target.getBoundingClientRect();
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    var anchor = target.closest ? target.closest('a[href]') : null;
    // Dispatch from the LEAF under the click point, not from the actionable ancestor.
    // A real click's `event.target` is the topmost node at that pixel — the inner label —
    // while `currentTarget` is the <a>/<button>. Handlers that gate on e.target (Facebook's
    // rel="dialog" links, most SPA routers) see a target they never expected when the event
    // is fired straight at the <a>, bail out, and the click silently degrades into a plain
    // navigation. Firing from the leaf reproduces the real bubble path exactly.
    var from = window.mcpElementFromPoint(x, y);
    if (!from || !(target === from || target.contains(from))) from = target;
    // A leaf inside a link nested in the target (the policy link in a checkbox's label)
    // would carry the click into that link.
    var leafLink = from.closest ? from.closest('a[href]') : null;
    if (leafLink && leafLink !== target && target.contains(leafLink)) from = target;
    var s = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, detail: 1 };
    var p = { ...s, pointerId: 1, pointerType: 'mouse', isPrimary: true, width: 1, height: 1, pressure: 0.5 };
    from.dispatchEvent(new PointerEvent('pointerover', { ...p, buttons: 0 }));
    from.dispatchEvent(new MouseEvent('mouseover', { ...s, buttons: 0 }));
    from.dispatchEvent(new PointerEvent('pointerenter', { ...p, buttons: 0 }));
    from.dispatchEvent(new MouseEvent('mouseenter', { ...s, buttons: 0 }));
    from.dispatchEvent(new PointerEvent('pointermove', { ...p, buttons: 0 }));
    from.dispatchEvent(new MouseEvent('mousemove', { ...s, buttons: 0 }));
    from.dispatchEvent(new PointerEvent('pointerdown', { ...p, buttons: 1 }));
    from.dispatchEvent(new MouseEvent('mousedown', { ...s, buttons: 1 }));
    // Focus the actionable element, not the leaf — a <span> inside a button isn't focusable.
    if (target.focus) { try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (_) {} } }
    from.dispatchEvent(new PointerEvent('pointerup', { ...p, buttons: 0, pressure: 0 }));
    from.dispatchEvent(new MouseEvent('mouseup', { ...s, buttons: 0 }));
    // Daylight: ONE click event. A `.click()` here plus the dispatched click below ran every click
    // handler twice: a toggle button or <details> flipped straight back, and a form's submit handler ran
    // three times with the requestSubmit at the end. The dispatched click carries the default action
    // (follow the link, toggle the box, submit the form) by itself.
    var form = target.closest ? target.closest('form') : null;
    var submits = !!form && (target.type === 'submit' || (target.tagName === 'BUTTON' && target.type !== 'button' && target.type !== 'reset'));
    var submitEv = null, changed = false;
    var onSubmit = function(e) { submitEv = e; };
    var onChange = function() { changed = true; };
    if (submits) form.addEventListener('submit', onSubmit, true);
    target.addEventListener('change', onChange, true);
    var clickEv = new MouseEvent('click', { ...s, buttons: 0 });
    var notPrevented = from.dispatchEvent(clickEv);
    target.removeEventListener('change', onChange, true);
    // Daylight: no `location.href = href` after the click. Safari's dispatched click follows the link by
    // itself (measured), so that assignment loaded every link twice, sent the agent's own tab after a
    // target=_blank link that had already opened its new tab, and fetched download links again.
    // Checkbox / radio: the click's own activation fires input + change. They are sent again only when it
    // did not (a framework that missed it), never when the page cancelled the toggle: twice flipped an
    // Angular (change)="toggle()" straight back and saved twice.
    if (target.tagName === 'INPUT' && (target.type === 'checkbox' || target.type === 'radio') && notPrevented && !changed) {
      try { if (target._valueTracker && typeof target._valueTracker.setValue === 'function') target._valueTracker.setValue(''); } catch (_e) {}
      var toggleOpts = { bubbles: true, cancelable: true, composed: true };
      target.dispatchEvent(new Event('input', toggleOpts));
      target.dispatchEvent(new Event('change', toggleOpts));
    }
    // Submit here only if the click itself did not, and the page did not cancel the click.
    if (submits && notPrevented && !submitEv) {
      try { form.requestSubmit ? form.requestSubmit(target.type === 'submit' ? target : undefined) : form.submit(); } catch (e) {}
    }
    if (submits) form.removeEventListener('submit', onSubmit, true);
    // For click()'s report: a link or a form that will load a page, or a submit an invalid field stopped.
    var bad = submits && !submitEv && !form.noValidate && !target.formNoValidate ? form.querySelector(':invalid') : null;
    window.__mcpLastClick = {
      nav: notPrevented && (!!(anchor && /^https?:/i.test(anchor.href)) || !!(submitEv && !submitEv.defaultPrevented)),
      invalid: bad ? (bad.getAttribute('aria-label') || bad.name || bad.id || bad.tagName.toLowerCase()) + ': ' + (bad.validationMessage || 'invalid') : ''
    };
    return true;
  };
  window.mcpReactClick = function(el) {
    var startNode = window.mcpResolveTarget(el) || el;
    if (!startNode) return false;
    // React 18-compatible SyntheticEvent — includes isDefaultPrevented/isPropagationStopped
    // methods that React internally checks. Without them, some portal-rendered components
    // (HackerNoon modal Submit, Radix dropdowns) silently no-op.
    function makeSynth(targetNode, type) {
      var r = targetNode.getBoundingClientRect();
      var native = type === 'click' || type === 'mousedown' || type === 'mouseup' || type === 'mousemove'
        ? new MouseEvent(type, { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })
        : type === 'pointerdown' || type === 'pointerup'
        ? new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'mouse' })
        : new Event(type || 'click', { bubbles: true, cancelable: true });
      var defaultPrevented = false, propagationStopped = false;
      return {
        type: type || 'click', target: targetNode, currentTarget: targetNode,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
        pageX: r.left + r.width / 2 + window.scrollX, pageY: r.top + r.height / 2 + window.scrollY,
        screenX: r.left + r.width / 2, screenY: r.top + r.height / 2,
        button: 0, buttons: 0, detail: 1,
        altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
        preventDefault: function() { defaultPrevented = true; if (native.preventDefault) native.preventDefault(); },
        stopPropagation: function() { propagationStopped = true; if (native.stopPropagation) native.stopPropagation(); },
        stopImmediatePropagation: function() { propagationStopped = true; },
        isDefaultPrevented: function() { return defaultPrevented; },
        isPropagationStopped: function() { return propagationStopped; },
        defaultPrevented: false, cancelBubble: false,
        nativeEvent: native, persist: function() {},
        bubbles: true, cancelable: true, eventPhase: 2, isTrusted: false,
        timeStamp: Date.now(), composed: true, view: window
      };
    }
    // For React radio/checkbox inputs, onChange is the primary handler (not onClick)
    var isToggle = startNode.tagName === 'INPUT' && (startNode.type === 'radio' || startNode.type === 'checkbox');
    // Daylight: a checkbox / radio goes through a real click too (React still gets onChange from it).
    // Calling onChange with a made-up event moved MUI's drawing while the input itself stayed checked,
    // so the page showed one state and a form would have sent the other.
    if (isToggle) return false;
    function tryOnChange(propsObj, targetNode) {
      if (!isToggle || !propsObj.onChange) return false;
      var newChecked = startNode.type === 'radio' ? true : !startNode.checked;
      var ev = makeSynth(targetNode, 'change');
      ev.target = { value: startNode.value, checked: newChecked, type: startNode.type, name: startNode.name, id: startNode.id, tagName: 'INPUT' };
      propsObj.onClick && propsObj.onClick(ev);
      propsObj.onChange(ev);
      return true;
    }
    // Try a single React props bag: returns true if ANY handler fired.
    // Order matters — onPointerDown/onMouseDown sometimes opens modals, then onClick commits.
    function tryProps(propsObj, targetNode) {
      if (!propsObj) return false;
      if (tryOnChange(propsObj, targetNode)) return true;
      var fired = false;
      if (typeof propsObj.onPointerDown === 'function') { try { propsObj.onPointerDown(makeSynth(targetNode, 'pointerdown')); fired = true; } catch (_e) {} }
      if (typeof propsObj.onMouseDown === 'function') { try { propsObj.onMouseDown(makeSynth(targetNode, 'mousedown')); fired = true; } catch (_e) {} }
      if (typeof propsObj.onMouseUp === 'function') { try { propsObj.onMouseUp(makeSynth(targetNode, 'mouseup')); fired = true; } catch (_e) {} }
      if (typeof propsObj.onPointerUp === 'function') { try { propsObj.onPointerUp(makeSynth(targetNode, 'pointerup')); fired = true; } catch (_e) {} }
      if (typeof propsObj.onClick === 'function') { try { propsObj.onClick(makeSynth(targetNode, 'click')); fired = true; } catch (_e) {} }
      return fired;
    }
    var node = startNode;
    for (var depth = 0; depth < 15 && node; depth++) {
      // Daylight: a label switches its control and a submit button sends its form only through a real
      // click. Calling the nearest React handler further up instead skipped both: the tool said "Clicked"
      // while the switch never moved and the form never went out.
      if ((node.tagName === 'LABEL' && node.control) || (node.form && /^(submit|image)$/.test(node.type || ''))) return false;
      var pk = Object.keys(node).find(function(k) { return k.startsWith('__reactProps$'); });
      if (pk && node[pk] && tryProps(node[pk], node)) return true;
      var fk = Object.keys(node).find(function(k) { return k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'); });
      if (fk) {
        // Walk fiber chain UP via .return (covers portals — Fiber tree is logical, not DOM-shaped).
        var f = node[fk], hops = 0;
        while (f && hops < 30) {
          if (tryProps(f.memoizedProps, node)) return true;
          // Components written as forwardRef put the click handler on stateNode.props
          if (f.stateNode && f.stateNode.props && tryProps(f.stateNode.props, node)) return true;
          f = f.return; hops++;
        }
      }
      node = node.parentElement;
    }
    return false;
  };
  window.mcpClickWithReact = function(el) {
    var target = window.mcpResolveTarget(el) || el;
    var reactFired = false;
    try { reactFired = window.mcpReactClick(target); } catch (e) {}
    var anchor = target && target.closest ? target.closest('a[href]') : null;
    if (!reactFired || anchor) window.mcpClick(target);
    return target;
  };
  // Daylight: a ref whose element is gone is re-found only when exactly one visible element fits. "First
  // visible element with that aria-label / name / text" clicked row 1's Delete for row 5's after a list
  // refresh, and the old screen position clicked whatever sits there now. A node that still carries the ref
  // but now sits in a row with other content (a virtual list reusing it) is stale too. Nothing certain →
  // null → "Element not found: ref=…", and the agent takes a fresh snapshot.
  window.mcpFindRef = function(ref) {
    var m = window.__mcpRefs && window.__mcpRefs[ref];
    var ROW = 'tr,[role=row],li,[role=listitem],[role=option],[role=treeitem]';
    var rowOf = function(e) { var r = e.closest && e.closest(ROW); return r && r !== e ? window.mcpNormalizeText(r.innerText).substring(0, 40) : ''; };
    var fits = function(e) { return !m || m.row === undefined || rowOf(e) === m.row; };
    var el = window.mcpQuerySelectorDeep('[data-mcp-ref="' + ref + '"]');
    if (el && fits(el)) return el;
    if (!m) return null;
    var only = function(list, test) {
      var hit = null;
      for (var i = 0; i < list.length; i++) {
        var e = list[i];
        if (!window.mcpIsVisible(e) || (m.tag && e.tagName !== m.tag) || !fits(e) || (test && !test(e))) continue;
        if (hit) return null;
        hit = e;
      }
      return hit;
    };
    var byAttr = function(attr, value, sel) {
      if (!value) return null;
      return only(document.querySelectorAll(sel || '[' + attr + ']'), function(e) { return (attr === 'href' ? e.href : e.getAttribute(attr)) === value; });
    };
    var want = m.text ? window.mcpNormalizeText(m.text).toLowerCase() : '';
    return byAttr('id', m.id) || byAttr('data-testid', m.testid) || byAttr('name', m.nameAttr) || byAttr('href', m.href, 'a[href]') ||
      byAttr('aria-label', m.al) || byAttr('placeholder', m.ph) ||
      (want ? only(document.querySelectorAll(m.tag || '*'), function(e) { return window.mcpNormalizeText(e.getAttribute('aria-label') || e.innerText || e.value || '').toLowerCase().substring(0, 80) === want; }) : null);
  };
  window.mcpFindText = function(text, exact) {
    var needle = window.mcpNormalizeText(text);
    var best = null, bestScore = Infinity;
    function consider(node) {
      var target = window.mcpPickActionable(node) || node;
      if (!window.mcpIsVisible(target)) return;
      var r = target.getBoundingClientRect();
      var area = r.width * r.height;
      var interactive = target.matches && target.matches('a[href],button,input:not([type="hidden"]),textarea,select,summary,label,[role=button],[role=link],[role=tab],[onclick],[tabindex]');
      // Daylight: among same-text matches, what a person could click comes first: on screen and on top,
      // then off screen, then covered (behind an open menu's backdrop, a modal, a banner). Smallest area
      // alone picked an always-visible demo list's "My account" over the open menu's own item.
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2, place = 0;
      if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) place = 1e7;
      else { var hit = window.mcpElementFromPoint(cx, cy); if (hit && hit !== target && !target.contains(hit) && !hit.contains(target)) place = 2e7; }
      var score = area + place + (interactive ? 0 : 1e8);
      if (score < bestScore) { best = target; bestScore = score; }
    }
    var roots = window.mcpCollectRoots();
    for (var i = 0; i < roots.length; i++) {
      var attrEls = roots[i].querySelectorAll('[aria-label],[placeholder],[title],[data-testid],[alt]');
      for (var j = 0; j < attrEls.length; j++) {
        var a = attrEls[j];
        var vals = [a.getAttribute('aria-label'), a.getAttribute('placeholder'), a.getAttribute('title'), a.getAttribute('data-testid'), a.getAttribute('alt')];
        for (var k = 0; k < vals.length; k++) {
          var val = vals[k];
          if (!val) continue;
          var normalized = window.mcpNormalizeText(val);
          if (exact ? normalized === needle : normalized.includes(needle)) { consider(a); break; }
        }
      }
      var tw = document.createTreeWalker(roots[i], NodeFilter.SHOW_TEXT, null);
      while (tw.nextNode()) {
        var n = tw.currentNode;
        var t = window.mcpNormalizeText(n.textContent);
        if (!t) continue;
        if (exact ? (t !== needle) : !t.includes(needle)) continue;
        // Daylight: an option of a closed <select> is not text on the screen. Matching it picked the
        // select itself (MUI's page: "Twenty" in a native select won over the open list's "Twenty"), and a
        // click on a native select is refused.
        if (n.parentElement && !n.parentElement.closest('option,optgroup,datalist')) consider(n.parentElement);
      }
    }
    if (!best) {
      var allEls = document.querySelectorAll('*');
      for (var i = 0; i < allEls.length; i++) {
        var el = allEls[i];
        if (el.closest('select,datalist')) continue;
        var it = window.mcpNormalizeText(el.innerText);
        if (!it) continue;
        if (exact ? (it !== needle) : !it.includes(needle)) continue;
        consider(el);
      }
    }
    return best;
  };
  // React-Select v5 / Radix-style controlled-select bypass: walks fiber up from the
  // target element to find a Select component (props.options + props.onChange), then
  // invokes onChange directly with the matching option. Avoids menu UI entirely —
  // critical for Cloudflare custom-token forms where the dropdown indicator stops
  // responding to dispatched clicks after a few rows.
  window.mcpReactSelectFindInstance = function(el) {
    if (!el) return null;
    var node = el;
    for (var d = 0; d < 25 && node; d++) {
      var keys = Object.keys(node);
      var fk;
      for (var ki = 0; ki < keys.length; ki++) {
        if (keys[ki].indexOf('__reactFiber$') === 0 || keys[ki].indexOf('__reactInternalInstance$') === 0) { fk = keys[ki]; break; }
      }
      if (fk) {
        var fiber = node[fk], hops = 0;
        while (fiber && hops < 60) {
          var p = fiber.memoizedProps || fiber.pendingProps || (fiber.stateNode && fiber.stateNode.props);
          if (p && Array.isArray(p.options) && typeof p.onChange === 'function') {
            return { props: p, fiber: fiber };
          }
          fiber = fiber.return;
          hops++;
        }
      }
      node = node.parentElement;
    }
    return null;
  };
  window.mcpReactSelectFlatten = function(options) {
    var flat = [];
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      if (o && Array.isArray(o.options)) {
        for (var j = 0; j < o.options.length; j++) flat.push(o.options[j]);
      } else if (o) {
        flat.push(o);
      }
    }
    return flat;
  };
  window.mcpReactSelectSet = function(el, optionLabel) {
    var found = window.mcpReactSelectFindInstance(el);
    if (!found) return JSON.stringify({ ok: false, error: 'no react-select Select component found in fiber tree' });
    var p = found.props;
    var flat = window.mcpReactSelectFlatten(p.options);
    if (!flat.length) return JSON.stringify({ ok: false, error: 'Select component has no options (try opening the menu first to populate)' });
    var needle = String(optionLabel);
    var target = null;
    for (var i = 0; i < flat.length; i++) {
      if (flat[i] && (flat[i].label === needle || flat[i].value === needle)) { target = flat[i]; break; }
    }
    if (!target) {
      var lcNeedle = needle.toLowerCase();
      for (var k = 0; k < flat.length; k++) {
        var lab = String(flat[k] && (flat[k].label !== undefined ? flat[k].label : flat[k].value) || '').toLowerCase();
        if (lab === lcNeedle) { target = flat[k]; break; }
      }
    }
    if (!target) {
      return JSON.stringify({
        ok: false,
        error: 'option not found',
        searched: needle,
        total: flat.length,
        available: flat.slice(0, 30).map(function(o) { return o && (o.label !== undefined ? o.label : o.value); })
      });
    }
    var action = { action: 'select-option', option: target, name: p.name };
    try {
      p.onChange(target, action);
      return JSON.stringify({ ok: true, selected: target.label !== undefined ? target.label : target.value });
    } catch (e) {
      return JSON.stringify({ ok: false, error: 'onChange threw: ' + e.message });
    }
  };
  window.mcpReactSelectListOptions = function(el) {
    var found = window.mcpReactSelectFindInstance(el);
    if (!found) return JSON.stringify({ ok: false, error: 'no react-select Select component found' });
    var flat = window.mcpReactSelectFlatten(found.props.options);
    return JSON.stringify({
      ok: true,
      total: flat.length,
      options: flat.map(function(o) { return { label: o && o.label, value: o && o.value }; })
    });
  };
}
