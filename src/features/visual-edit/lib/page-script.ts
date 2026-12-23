import { STYLE_PROPERTIES } from "./types";

/**
 * The part of the preview's script (see `preview-script.ts`) that finds where
 * an element comes from, and shows changes before they are saved. It uses that
 * script's helpers, and follows its rules: no imports, plain ES2019, and it
 * must never throw into the app.
 *
 * Nothing is added to the project for this. A development build of React 19
 * keeps the stack of the JSX call that made each element, and the dev server
 * serves that module's source map, which leads to the exact line and column.
 */
export const EDIT_SCRIPT = String.raw`
  /* ---------- Visual editing: where an element comes from ---------- */

  var PROPERTIES = ${JSON.stringify(STYLE_PROPERTIES)};

  var BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  // The place in the original text of a line and column (from 1) of the code.
  var originalPosition = function (map, line, column) {
    if (!map || typeof map.mappings !== "string" || !Array.isArray(map.sources)) return null;
    var lines = map.mappings.split(";");
    if (line > lines.length) return null;
    var source = 0;
    var originalLine = 0;
    var originalColumn = 0;
    var found = null;
    for (var at = 0; at < line; at++) {
      var generated = 0;
      var segments = lines[at].split(",");
      for (var s = 0; s < segments.length; s++) {
        var fields = [];
        var value = 0;
        var shift = 0;
        for (var c = 0; c < segments[s].length; c++) {
          var digit = BASE64.indexOf(segments[s][c]);
          if (digit === -1) return null;
          value += (digit & 31) * Math.pow(2, shift);
          if (digit & 32) {
            shift += 5;
          } else {
            fields.push(value % 2 ? -Math.floor(value / 2) : value / 2);
            value = 0;
            shift = 0;
          }
        }
        if (fields.length === 0) continue;
        generated += fields[0];
        if (fields.length >= 4) {
          source += fields[1];
          originalLine += fields[2];
          originalColumn += fields[3];
        }
        if (at === line - 1) {
          if (generated > column - 1) return found;
          found = fields.length >= 4 ? { source: source, line: originalLine + 1, column: originalColumn + 1 } : null;
        }
      }
    }
    return found;
  };

  // The same as "hashText" in edits.ts.
  var hashText = function (text) {
    var plain = text.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
    var hash = 0x811c9dc5;
    for (var i = 0; i < plain.length; i++) hash = Math.imul(hash ^ plain.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(16);
  };

  var FRAME = /^(?:\s*at )?(?:(.*?)[ @]\(?)?((?:https?|webpack-internal|about|file):\/\/.*?):(\d+):(\d+)\)?$/;
  var JSX_CALL = /(?:^|[.\s])(?:jsx|jsxs|jsxDEV|createElement|cloneElement|fakeJSXCallSite)(?:\s\[as .*\])?$/;
  // The code that made an element: the first caller of React's own functions.
  var callerIn = function (stack) {
    var lines = String(stack).split("\n");
    for (var i = 0; i < lines.length; i++) {
      var match = FRAME.exec(lines[i]);
      if (!match || JSX_CALL.test(match[1] || "")) continue;
      return { url: match[2], line: Number(match[3]), column: Number(match[4]) };
    }
    return null;
  };
  var fiberOf = function (element) {
    var keys = Object.keys(element);
    var fiber = null;
    var props = null;
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].indexOf("__reactFiber$") === 0) fiber = element[keys[i]];
      if (keys[i].indexOf("__reactProps$") === 0) props = element[keys[i]];
    }
    // React keeps two; the one with the props on show is current.
    if (fiber && fiber.alternate && props && fiber.memoizedProps !== props && fiber.alternate.memoizedProps === props) {
      return fiber.alternate;
    }
    return fiber;
  };
  // Equal for elements that the same place in the code made.
  var origins = new WeakMap();
  var originOf = function (element) {
    var fiber = fiberOf(element);
    if (!fiber) return null;
    var old = fiber._debugSource;
    if (old && old.fileName) {
      return { file: String(old.fileName), line: old.lineNumber, column: old.columnNumber || null, key: old.fileName + ":" + old.lineNumber + ":" + old.columnNumber };
    }
    var trace = fiber._debugStack;
    if (!trace) return { key: null };
    var known = typeof trace === "object" && origins.get(trace);
    if (known) return known;
    var caller = callerIn(trace.stack || trace);
    var url = caller && caller.url.replace(/([?&])t=\d+/, "$1").replace(/\?\d*$/, "");
    var origin = caller ? { caller: caller, key: url + ":" + caller.line + ":" + caller.column } : { key: null };
    if (typeof trace === "object") origins.set(trace, origin);
    return origin;
  };

  var maps = {};
  var decodeBase64 = function (text) {
    var binary = atob(text);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  };
  var loadMap = async function (url) {
    // Next.js runs modules by name and answers for their maps itself.
    if (!/^https?:/.test(url)) {
      var answer = await originalFetch.call(window, "/__nextjs_source-map?filename=" + encodeURIComponent(url));
      return answer.ok && answer.status !== 204 ? answer.json() : null;
    }
    if (new URL(url).origin !== location.origin) return null;
    var response = await originalFetch.call(window, url);
    if (!response.ok) return null;
    var code = await response.text();
    var mark = code.lastIndexOf("sourceMappingURL=");
    if (mark === -1) return null;
    var target = code.slice(mark + 17).split(/\s/)[0];
    var data = /^data:application\/json[^,]*;base64,(.*)$/.exec(target);
    if (data) return JSON.parse(decodeBase64(data[1]));
    var other = new URL(target, url);
    if (other.origin !== location.origin) return null;
    var file = await originalFetch.call(window, other.href);
    return file.ok ? file.json() : null;
  };
  var sourceOf = async function (element) {
    var origin = originOf(element);
    if (!origin) return null;
    if (origin.file) {
      return { kind: /node_modules/.test(origin.file) ? "library" : "module", file: origin.file, line: origin.line, column: origin.column, hash: null };
    }
    if (!origin.caller) return { kind: "library" };
    var caller = origin.caller;
    if (/node_modules/.test(caller.url)) return { kind: "library" };
    var map;
    try {
      map = await (maps[caller.url] || (maps[caller.url] = loadMap(caller.url)));
    } finally {
      // The code behind an address can change: only what is asked for at once is shared.
      delete maps[caller.url];
    }
    var place = originalPosition(map, caller.line, caller.column);
    if (!place) return { kind: "unknown" };
    var name = String(map.sources[place.source] || "");
    if (/node_modules/.test(name)) return { kind: "library" };
    var file = /^https?:/.test(caller.url)
      ? decodeURIComponent(new URL(caller.url).pathname).replace(/^\/@fs\//, "/")
      : name.replace(/^webpack:\/\/(?:_N_E)?\/?/, "").replace(/^\.\//, "").replace(/\?\w*$/, "");
    var content = map.sourcesContent && map.sourcesContent[place.source];
    return { kind: "module", file: file, line: place.line, column: place.column, hash: typeof content === "string" ? hashText(content) : null };
  };
  // An element no framework made is in the page's HTML file, at the same place in the tree.
  var htmlSource = function (element) {
    var trail = [];
    for (var node = element; node && node.nodeType === 1; node = node.parentElement) {
      if (Object.keys(node).some(function (key) { return /^__(?:reactFiber|reactContainer|vue|svelte)/.test(key); })) {
        return { kind: "unknown" };
      }
      var nth = 0;
      for (var before = node.previousElementSibling; before; before = before.previousElementSibling) {
        if (before.tagName === node.tagName) nth++;
      }
      trail.unshift({ tag: node.tagName.toLowerCase(), nth: nth });
    }
    return trail.length > 200 ? { kind: "unknown" } : { kind: "html", trail: trail };
  };

  /* ---------- Visual editing: how an element looks ---------- */

  var SHORTHANDS = { "background-color": "background", "border-color": "border", "font-size": "font", "font-weight": "font" };
  var COMPUTED = { "border-color": "border-top-color", "border-radius": "border-top-left-radius" };
  var computed = function (element, name) {
    return getComputedStyle(element).getPropertyValue(COMPUTED[name] || name);
  };
  var setsIn = function (style) {
    return PROPERTIES.filter(function (name) {
      var short = SHORTHANDS[name] || (/^(padding|margin)-/.exec(name) || [])[1];
      return style.getPropertyValue(name) || style.getPropertyValue(COMPUTED[name] || name) || (short && style.getPropertyValue(short));
    });
  };
  var rulesFor = function (element) {
    var found = [];
    var seen = 0;
    var walk = function (rules, conditional, layered) {
      toArray(rules).forEach(function (rule) {
        if (++seen > 30000) return;
        try {
          if (rule.styleSheet) {
            walk(rule.styleSheet.cssRules, conditional || Boolean(rule.media && rule.media.length), layered || rule.layerName != null);
          } else if (rule.selectorText !== undefined && rule.style) {
            if (!element.matches(rule.selectorText)) return;
            var sets = setsIn(rule.style);
            if (sets.length === 0 && conditional) return;
            found.push({ rule: rule, sets: sets, conditional: conditional, layered: layered });
          } else if (rule.cssRules && !/^@(?:-webkit-)?keyframes/.test(rule.cssText)) {
            if (rule.media && !window.matchMedia(rule.media.mediaText).matches) return;
            var isLayer = /^@layer/.test(rule.cssText);
            walk(rule.cssRules, conditional || !isLayer, layered || isLayer);
          }
        } catch (_) {}
      });
    };
    toArray(document.styleSheets).concat(toArray(document.adoptedStyleSheets)).forEach(function (sheet) {
      try {
        if (!sheet.disabled) walk(sheet.cssRules, Boolean(sheet.media && sheet.media.length && !/^(?:all|screen)$/.test(sheet.media.mediaText)), false);
      } catch (_) {}
    });
    return found.slice(-60).map(function (item) {
      var text = item.rule.selectorText;
      var parts = text.split(/,(?![^([]*[)\]])/).map(function (part) { return part.trim(); });
      return {
        selector: text.slice(0, 1000),
        matched: parts.filter(function (part) {
          try {
            return part.length <= 1000 && element.matches(part);
          } catch (_) {
            return false;
          }
        }).slice(0, 20),
        sets: item.sets,
        important: item.sets.filter(function (name) { return item.rule.style.getPropertyPriority(COMPUTED[name] || name) === "important"; }),
        conditional: item.conditional,
        layered: item.layered,
        count: document.querySelectorAll(text).length
      };
    });
  };

  var MAX_ALIKE = 300;
  var alike = function (element) {
    var origin = originOf(element);
    if (!origin || !origin.key) return [element];
    return toArray(document.getElementsByTagName(element.tagName)).slice(0, 5000).filter(function (other) {
      if (other === element) return true;
      var its = originOf(other);
      return its && its.key === origin.key;
    });
  };

  /* ---------- Visual editing: selecting ---------- */

  var editing = false;
  var selected = null;
  var selectedPath = null;
  var frames = {};
  var watch = null;
  var makeFrame = function (name, css) {
    var node = document.createElement("div");
    node.setAttribute("data-flint-picker", "");
    node.style.cssText = "all:initial;position:fixed;display:none;z-index:2147483646;pointer-events:none;box-sizing:border-box;" + css;
    document.documentElement.appendChild(node);
    frames[name] = node;
  };
  var putFrame = function (name, element) {
    var node = frames[name];
    if (!node) return;
    if (!element || !element.isConnected) {
      node.style.display = "none";
      return;
    }
    if (!node.isConnected) document.documentElement.appendChild(node);
    var rect = element.getBoundingClientRect();
    node.style.display = "block";
    node.style.left = rect.left + "px";
    node.style.top = rect.top + "px";
    node.style.width = rect.width + "px";
    node.style.height = rect.height + "px";
  };
  var editHovered = null;
  var putFrames = function () {
    putFrame("hover", editHovered === selected ? null : editHovered);
    putFrame("selected", selected);
  };

  // What is shown but not saved: the element, what it had, and what it has now.
  var shown = [];
  var shownStyles = {};
  var shownText = null;
  var settling = null;
  var putBack = function (item) {
    // Anything else means the app has set it since: that is newer.
    if (item.element.style.getPropertyValue(item.name) === item.now && item.element.style.getPropertyPriority(item.name) === "important") {
      if (item.before) item.element.style.setProperty(item.name, item.before, item.priority);
      else item.element.style.removeProperty(item.name);
      if (!item.element.getAttribute("style")) item.element.removeAttribute("style");
    }
  };
  var textNodeOf = function (element) {
    var nodes = toArray(element.childNodes).filter(function (node) { return node.nodeType === 3; });
    return nodes.length === 1 && element.childNodes.length === 1 ? nodes[0] : null;
  };
  var resetText = function () {
    if (shownText === null) return;
    shownText.forEach(function (item) {
      if (item.node.nodeValue === item.now) item.node.nodeValue = item.before;
      if (item.added) item.node.remove();
    });
    shownText = null;
  };
  var resetShown = function () {
    if (settling) settling.stop();
    shown.forEach(putBack);
    shown = [];
    shownStyles = {};
    resetText();
  };
  var targets = function (selector) {
    var list = alike(selected).slice(0, MAX_ALIKE);
    if (selector) {
      try {
        toArray(document.querySelectorAll(selector)).slice(0, MAX_ALIKE).forEach(function (element) {
          if (list.indexOf(element) === -1) list.push(element);
        });
      } catch (_) {}
    }
    return list;
  };
  var show = function (styles, text, selector) {
    if (!selected || !selected.isConnected) return;
    if (settling) settling.stop();
    shown.forEach(putBack);
    shown = [];
    shownStyles = {};
    targets(selector).forEach(function (element) {
      PROPERTIES.forEach(function (name) {
        if (typeof styles[name] !== "string") return;
        var item = { element: element, name: name, before: element.style.getPropertyValue(name), priority: element.style.getPropertyPriority(name) };
        element.style.setProperty(name, styles[name], "important");
        item.now = element.style.getPropertyValue(name);
        shown.push(item);
        shownStyles[name] = true;
      });
    });
    resetText();
    if (typeof text === "string") {
      shownText = [];
      alike(selected).slice(0, MAX_ALIKE).forEach(function (element) {
        var node = textNodeOf(element);
        var item = { node: node, before: node ? node.nodeValue : "", added: false, now: text };
        if (!node) {
          if (element.childNodes.length > 0) return;
          item.node = document.createTextNode("");
          item.added = true;
          element.appendChild(item.node);
        }
        item.node.nodeValue = text;
        shownText.push(item);
      });
    }
    putFrames();
  };
  // Saved: the page keeps showing the change until its own code does.
  var settleShown = function () {
    if (settling) settling.stop();
    // React writes the saved text over this one itself.
    if (shownText) shownText.forEach(function (item) { if (item.added) item.node.remove(); });
    shownText = null;
    var items = shown.map(function (item) { return { item: item, wanted: computed(item.element, item.name) }; });
    shown = [];
    shownStyles = {};
    var stopped = false;
    var end = Date.now() + 8000;
    settling = {
      stop: function () {
        stopped = true;
        settling = null;
        items.forEach(function (entry) { putBack(entry.item); });
      }
    };
    var look = function () {
      if (stopped) return;
      var late = Date.now() > end;
      var missing = [];
      items = items.filter(function (entry) {
        var item = entry.item;
        if (!item.element.isConnected) return false;
        var transition = item.element.style.transition;
        item.element.style.transition = "none";
        putBack(item);
        var done = computed(item.element, item.name) === entry.wanted;
        if (!done && late && missing.indexOf(item.name) === -1) missing.push(item.name);
        if (!done && !late) item.element.style.setProperty(item.name, item.now, "important");
        item.element.style.transition = transition;
        if (!item.element.getAttribute("style")) item.element.removeAttribute("style");
        return !done && !late;
      });
      putFrames();
      if (items.length > 0) {
        nativeTimeout(look, 250);
        return;
      }
      settling = null;
      send({ type: "edit-settled", missing: missing });
    };
    nativeTimeout(look, 150);
  };

  var report = async function (why) {
    var element = selected;
    if (!element) return;
    var source;
    try {
      source = (await sourceOf(element)) || htmlSource(element);
    } catch (_) {
      source = { kind: "unknown" };
    }
    if (selected !== element || !editing) return;
    // What the page's own code gives it, without what is only shown.
    var held = shown;
    var transition = element.style.transition;
    if (held.length > 0) element.style.transition = "none";
    held.forEach(putBack);
    var styles = {};
    PROPERTIES.forEach(function (name) { styles[name] = clip(computed(element, name), 190); });
    var rules = [];
    try {
      rules = rulesFor(element);
    } catch (_) {}
    held.forEach(function (item) { item.element.style.setProperty(item.name, item.now, "important"); });
    if (held.length > 0) element.style.transition = transition;
    var components = [];
    for (var fiber = fiberOf(element); fiber && components.length < 5; fiber = fiber.return) {
      var name = componentName(fiber.type);
      if (name && typeof fiber.type !== "string") components.push(String(name).slice(0, 80));
    }
    var own = shownText && shownText.filter(function (item) { return item.node.parentNode === element; })[0];
    var parentElement = element.parentElement;
    send({
      type: "edit-selected",
      why: why,
      element: {
        tag: element.tagName.toLowerCase(),
        text: (own ? own.before : element.textContent || "").slice(0, 5000),
        hasElements: element.children.length > 0,
        selector: selectorFor(element),
        html: clip(element.outerHTML, 2000),
        path: location.pathname + location.search,
        components: components,
        classes: toArray(element.classList).slice(0, 200).map(function (name) { return name.slice(0, 400); }),
        id: element.id ? String(element.id).slice(0, 400) : null,
        source: source,
        count: Math.max(1, alike(element).length),
        styles: styles,
        hasBorder: parseFloat(getComputedStyle(element).borderTopWidth) > 0,
        rules: rules,
        rootPx: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
        hasParent: Boolean(parentElement && parentElement !== document.documentElement)
      }
    });
  };
  var select = function (element, why) {
    if (!element) return;
    if (element !== selected) resetShown();
    selected = element;
    selectedPath = selectorFor(element);
    putFrames();
    report(why);
  };
  var selectBy = function (selector, why) {
    var element = null;
    try {
      element = document.querySelector(selector);
    } catch (_) {}
    if (element) select(element, why);
    else send({ type: "edit-gone" });
  };

  var onEditMove = function (event) {
    editHovered = elementAt(event);
    putFrames();
  };
  var onEditLeave = function () {
    editHovered = null;
    putFrames();
  };
  // Flint decides whether to switch, since the last element may have changes.
  var candidate = null;
  var onEditClick = function (event) {
    swallow(event);
    var element = elementAt(event);
    if (!element || element === selected) return;
    if (selected && (Object.keys(shownStyles).length > 0 || shownText !== null)) {
      candidate = element;
      send({ type: "edit-switch" });
    } else select(element, "click");
  };
  var onEditKey = function (event) {
    var mod = event.metaKey || event.ctrlKey;
    var key = String(event.key).toLowerCase();
    var action =
      key === "escape" ? "leave" :
      mod && key === "z" ? (event.shiftKey ? "redo" : "undo") :
      mod && key === "y" ? "redo" :
      mod && key === "s" ? "save" :
      event.altKey && key === "arrowup" ? "parent" : null;
    if (!action) {
      // The app must not act on keys while it is being edited; scrolling is fine.
      event.stopImmediatePropagation();
      if (key === "enter" || key === " ") event.preventDefault();
      return;
    }
    swallow(event);
    send({ type: "edit-key", action: action });
  };
  // The app may replace the element, e.g. when its code reloads.
  var lookAfter = function () {
    if (!editing) return;
    if (selected && !selected.isConnected) {
      var again = null;
      try {
        again = document.querySelector(selectedPath);
      } catch (_) {}
      if (again && again.tagName === selected.tagName) select(again, "refresh");
      else {
        resetShown();
        selected = null;
        send({ type: "edit-gone" });
      }
    }
    if (editHovered && !editHovered.isConnected) editHovered = null;
    putFrames();
  };
  var startEditing = function (selector) {
    if (!editing) {
      stopPicking();
      editing = true;
      makeFrame("hover", "border:1px solid #111;outline:1px solid #fff");
      makeFrame("selected", "border:2px solid #111;outline:1px solid #fff");
      window.addEventListener("pointermove", onEditMove, OPTIONS);
      document.documentElement.addEventListener("pointerleave", onEditLeave);
      window.addEventListener("scroll", putFrames, true);
      window.addEventListener("resize", putFrames);
      window.addEventListener("click", onEditClick, OPTIONS);
      window.addEventListener("keydown", onEditKey, OPTIONS);
      BLOCKED.forEach(function (name) { window.addEventListener(name, blockEvent, OPTIONS); });
      watch = setInterval(lookAfter, 300);
    }
    if (selector) selectBy(selector, "restore");
  };
  // The app hears none of it, but touches still scroll the page.
  var blockEvent = function (event) {
    if (/^touch/.test(event.type)) event.stopImmediatePropagation();
    else swallow(event);
  };
  var stopEditing = function () {
    if (!editing) return;
    editing = false;
    resetShown();
    selected = editHovered = candidate = null;
    clearInterval(watch);
    Object.keys(frames).forEach(function (name) { frames[name].remove(); });
    frames = {};
    window.removeEventListener("pointermove", onEditMove, OPTIONS);
    document.documentElement.removeEventListener("pointerleave", onEditLeave);
    window.removeEventListener("scroll", putFrames, true);
    window.removeEventListener("resize", putFrames);
    window.removeEventListener("click", onEditClick, OPTIONS);
    window.removeEventListener("keydown", onEditKey, OPTIONS);
    BLOCKED.forEach(function (name) { window.removeEventListener(name, blockEvent, OPTIONS); });
  };
  var onEditMessage = function (data) {
    if (data.type === "edit") {
      if (data.on) startEditing(data.selector);
      else stopEditing();
    }
    if (!editing) return;
    if (data.type === "edit-show") show(data.styles || {}, data.text, data.also);
    if (data.type === "edit-reset") resetShown();
    if (data.type === "edit-saved") settleShown();
    if (data.type === "edit-locate") report("refresh");
    if (data.type === "edit-switch") {
      if (data.go && candidate && candidate.isConnected) select(candidate, "click");
      candidate = null;
    }
    if (data.type === "edit-parent" && selected) {
      var above = selected.parentElement;
      if (above && above !== document.documentElement) select(above, "click");
    }
  };
`;
