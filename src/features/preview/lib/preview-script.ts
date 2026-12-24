import { EDIT_SCRIPT } from "@/features/visual-edit/lib/page-script";

/** Marks messages from Flint's script inside the previewed app. */
export const PREVIEW_SOURCE = "flint-preview";
/** Marks messages Flint sends to that script. */
export const FLINT_SOURCE = "flint";

/**
 * Runs inside the user's app, so it must never throw into it, leaves every
 * patched function behaving as before, and stays plain ES2019 with no imports.
 */
const SCRIPT = String.raw`(function (flintOrigin, outSource, inSource) {
  // Only when the app is framed directly by Flint: not in its own tab, and
  // not in frames the app makes itself.
  if (window.parent === window || window.parent !== window.top) return;
  if (window.__flintPreview) return;
  try {
    Object.defineProperty(window, "__flintPreview", { value: true });
  } catch (_) {
    return;
  }

  var parent = window.parent;
  var MAX_TEXT = 4000;
  var MAX_QUEUE = 200;

  var send = function (message) {
    try {
      message.source = outSource;
      parent.postMessage(message, flintOrigin);
    } catch (_) {}
  };
  var clip = function (text, max) {
    return text.length > max ? text.slice(0, max) + "…" : text;
  };

  /* ---------- Location ---------- */

  var lastHref = null;
  var reportLocation = function (kind) {
    if (kind !== "load" && location.href === lastHref) return;
    lastHref = location.href;
    send({ type: "location", kind: kind, href: location.href });
  };
  reportLocation("load");
  ["pushState", "replaceState"].forEach(function (name) {
    var original = history[name];
    history[name] = function () {
      var result = original.apply(this, arguments);
      reportLocation(name === "pushState" ? "push" : "replace");
      return result;
    };
  });
  window.addEventListener("popstate", function () { reportLocation("pop"); });
  window.addEventListener("hashchange", function () { reportLocation("pop"); });
  // Restored from the back/forward cache: no script ran, so say so again.
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) reportLocation("load");
  });

  /* ---------- Console ---------- */

  var queue = [];
  var dropped = 0;
  var timer = null;
  var flush = function () {
    timer = null;
    if (queue.length === 0) return;
    var entries = queue;
    if (dropped > 0) {
      entries.push({ level: "warn", text: dropped + " more messages were dropped" });
    }
    queue = [];
    dropped = 0;
    send({ type: "console", entries: entries });
  };
  var log = function (level, text) {
    if (queue.length >= MAX_QUEUE) {
      dropped++;
    } else {
      queue.push({ level: level, text: clip(text, MAX_TEXT) });
    }
    if (timer === null) timer = nativeTimeout(flush, 60);
  };
  // Kept from before the app can mock timers.
  var nativeTimeout = window.setTimeout.bind(window);

  var describeElement = function (element) {
    var text = "<" + element.tagName.toLowerCase();
    if (element.id) text += "#" + element.id;
    var names = element.getAttribute && element.getAttribute("class");
    if (names) text += "." + names.trim().split(/\s+/).slice(0, 3).join(".");
    return text + ">";
  };
  var describeError = function (error) {
    var head = (error.name || "Error") + ": " + error.message;
    var stack = typeof error.stack === "string" ? error.stack : "";
    var text = !stack ? head : stack.indexOf(error.message) === -1 ? head + "\n" + stack : stack;
    if (error.cause instanceof Error) text += "\nCaused by: " + describeError(error.cause);
    return text;
  };
  var inspect = function (value, depth, seen) {
    if (value === null) return "null";
    var type = typeof value;
    if (type === "string") return depth === 0 ? value : JSON.stringify(clip(value, 500));
    if (type === "function") return "ƒ " + (value.name || "anonymous") + "()";
    if (type === "bigint") return value + "n";
    if (type !== "object") return String(value);
    if (value instanceof Error) return describeError(value);
    if (value instanceof Element) return describeElement(value);
    if (value instanceof Date) return isNaN(value) ? "Invalid Date" : value.toISOString();
    if (value instanceof RegExp) return String(value);
    if (value === window) return "Window";
    if (value instanceof Node) return value.nodeName;
    if (seen.indexOf(value) !== -1) return "[Circular]";
    var isArray = Array.isArray(value);
    var name = value.constructor && value.constructor.name;
    if (depth > 3) return isArray ? "Array(" + value.length + ")" : (name || "Object") + " {…}";
    var next = seen.concat([value]);
    var parts = [];
    var add = function (part) {
      if (parts.length < 100) parts.push(part);
      else if (parts.length === 100) parts.push("…");
    };
    if (isArray) {
      for (var i = 0; i < value.length && i <= 100; i++) add(inspect(value[i], depth + 1, next));
      return "[" + parts.join(", ") + "]";
    }
    if (value instanceof Map) {
      value.forEach(function (item, key) {
        if (parts.length <= 100) add(inspect(key, depth + 1, next) + " => " + inspect(item, depth + 1, next));
      });
      return "Map(" + value.size + ") {" + parts.join(", ") + "}";
    }
    if (value instanceof Set) {
      value.forEach(function (item) {
        if (parts.length <= 100) add(inspect(item, depth + 1, next));
      });
      return "Set(" + value.size + ") {" + parts.join(", ") + "}";
    }
    var keys = Object.keys(value);
    for (var k = 0; k < keys.length && k <= 100; k++) {
      var item;
      try {
        item = inspect(value[keys[k]], depth + 1, next);
      } catch (_) {
        item = "[threw]";
      }
      add(keys[k] + ": " + item);
    }
    var body = parts.length > 0 ? "{ " + parts.join(", ") + " }" : "{}";
    return name && name !== "Object" ? name + " " + body : body;
  };
  var safeInspect = function (value, depth) {
    try {
      return inspect(value, depth, []);
    } catch (_) {
      return "[unreadable]";
    }
  };
  var formatArguments = function (args) {
    var list = Array.prototype.slice.call(args);
    var out = [];
    if (typeof list[0] === "string" && list[0].indexOf("%") !== -1) {
      var format = list.shift();
      out.push(format.replace(/%([sdifoOc%])/g, function (match, kind) {
        if (kind === "%") return "%";
        if (list.length === 0) return match;
        var value = list.shift();
        if (kind === "c") return "";
        if (kind === "d" || kind === "i") return String(typeof value === "object" ? NaN : parseInt(value, 10));
        if (kind === "f") return String(typeof value === "object" ? NaN : parseFloat(value));
        return kind === "s" ? safeInspect(value, 0) : safeInspect(value, 1);
      }));
    }
    list.forEach(function (value) { out.push(safeInspect(value, 0)); });
    return out.join(" ");
  };

  var LEVELS = { log: "log", info: "info", warn: "warn", error: "error", debug: "debug" };
  Object.keys(LEVELS).forEach(function (method) {
    var original = console[method];
    if (typeof original !== "function") return;
    console[method] = function () {
      try {
        log(LEVELS[method], formatArguments(arguments));
      } catch (_) {}
      return original.apply(this, arguments);
    };
  });
  var originalAssert = console.assert;
  console.assert = function (condition) {
    if (!condition) {
      try {
        log("error", "Assertion failed: " + formatArguments(Array.prototype.slice.call(arguments, 1)));
      } catch (_) {}
    }
    return originalAssert.apply(this, arguments);
  };

  window.addEventListener("error", function (event) {
    if (event.target && event.target !== window) {
      var target = event.target;
      var url = target.src || target.href;
      if (url && target.tagName) log("error", "Couldn't load " + target.tagName.toLowerCase() + " " + url);
      return;
    }
    if (event.error instanceof Error) log("error", "Uncaught " + describeError(event.error));
    else log("error", "Uncaught " + event.message + (event.filename ? "\n    at " + event.filename + ":" + event.lineno + ":" + event.colno : ""));
  }, true);
  window.addEventListener("unhandledrejection", function (event) {
    log("error", "Uncaught (in promise) " + safeInspect(event.reason, 0));
  });

  /* ---------- Failed requests ---------- */

  var originalFetch = window.fetch;
  if (typeof originalFetch === "function") {
    window.fetch = function (input, init) {
      var request = originalFetch.apply(this, arguments);
      try {
        var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
        var url = String((input && input.url) || input);
        // Next.js asks for changed server components like this.
        if (init && init.headers && new Headers(init.headers).has("next-hmr-refresh")) hotUpdate();
        request.then(
          function (response) {
            if (response.status >= 400) {
              log("error", method + " " + url + " " + response.status + (response.statusText ? " (" + response.statusText + ")" : ""));
            }
          },
          function (error) {
            if (error && error.name === "AbortError") return;
            log("error", method + " " + url + " failed: " + ((error && error.message) || error));
          }
        );
      } catch (_) {}
      return request;
    };
  }
  if (window.XMLHttpRequest) {
    var proto = window.XMLHttpRequest.prototype;
    var originalOpen = proto.open;
    proto.open = function (method, url) {
      try {
        if (!this.__flintRequest) {
          this.addEventListener("load", function () {
            if (this.status >= 400) log("error", this.__flintRequest + " " + this.status);
          });
          this.addEventListener("error", function () {
            log("error", this.__flintRequest + " failed");
          });
        }
        Object.defineProperty(this, "__flintRequest", {
          value: String(method).toUpperCase() + " " + url,
          configurable: true
        });
      } catch (_) {}
      return originalOpen.apply(this, arguments);
    };
  }

  /* ---------- Element picker ---------- */

  var cssEscape = function (text) {
    return window.CSS && CSS.escape ? CSS.escape(text) : text;
  };
  var selectorFor = function (element) {
    var parts = [];
    var node = element;
    while (node && node.nodeType === 1 && node !== document.documentElement && parts.length < 6) {
      if (node.id) {
        parts.unshift("#" + cssEscape(node.id));
        break;
      }
      var part = node.tagName.toLowerCase();
      var parentNode = node.parentElement;
      if (parentNode) {
        var same = Array.prototype.filter.call(parentNode.children, function (child) {
          return child.tagName === node.tagName;
        });
        if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(node) + 1) + ")";
      }
      parts.unshift(part);
      node = parentNode;
    }
    return parts.join(" > ");
  };

  // "https://host/src/App.tsx?t=1:20:5" or "webpack-internal:///(app)/./src/App.tsx:20:5"
  var sourceFromStack = function (stack) {
    var lines = String(stack).split("\n");
    for (var i = 0; i < lines.length; i++) {
      if (/node_modules|\/@|react-stack-top-frame/.test(lines[i])) continue;
      var match =
        /webpack-internal:\/\/\/(?:\([^)]*\)\/)?\.\/([^\s?()]+\.(?:[cm]?[jt]sx?|vue|svelte))/.exec(lines[i]) ||
        /https?:\/\/[^/\s]+\/([^\s?()]+\.(?:[jt]sx|[cm]?ts|vue|svelte))/.exec(lines[i]);
      if (match) return match[1];
    }
    return null;
  };
  var componentName = function (type) {
    if (!type) return null;
    if (typeof type === "function") return type.displayName || type.name || null;
    if (typeof type === "object") {
      return type.displayName || componentName(type.type) || componentName(type.render);
    }
    return null;
  };
  var describeSource = function (element) {
    var info = { file: null, line: null, components: [] };
    var node = element;
    while (node && !info.file && info.components.length === 0) {
      var keys = Object.keys(node);
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf("__reactFiber$") !== 0) continue;
        for (var fiber = node[keys[i]]; fiber; fiber = fiber.return) {
          if (!info.file && fiber._debugSource) {
            info.file = fiber._debugSource.fileName;
            info.line = fiber._debugSource.lineNumber;
          }
          if (!info.file && fiber._debugStack) {
            info.file = sourceFromStack(fiber._debugStack.stack || fiber._debugStack);
          }
          var name = componentName(fiber.type);
          if (name && info.components.length < 5) info.components.push(name);
        }
      }
      var vue = node.__vueParentComponent;
      for (; vue; vue = vue.parent) {
        if (vue.type && vue.type.__file) {
          if (!info.file) info.file = vue.type.__file;
          if (info.components.length < 5) {
            info.components.push(vue.type.name || vue.type.__name || vue.type.__file.split("/").pop());
          }
        }
      }
      if (node.__svelte_meta && node.__svelte_meta.loc) {
        info.file = node.__svelte_meta.loc.file;
        info.line = node.__svelte_meta.loc.line;
      }
      node = node.parentElement;
    }
    return info;
  };

  var picking = false;
  var hovered = null;
  var box = null;
  var label = null;
  var place = function () {
    if (!box || !hovered) return;
    var rect = hovered.getBoundingClientRect();
    box.style.display = "block";
    box.style.left = rect.left + "px";
    box.style.top = rect.top + "px";
    box.style.width = rect.width + "px";
    box.style.height = rect.height + "px";
    label.textContent = describeElement(hovered).slice(1, -1).slice(0, 60);
    label.style.top = rect.top > 24 ? "-22px" : "2px";
  };
  var elementAt = function (event) {
    var path = event.composedPath ? event.composedPath() : [event.target];
    for (var i = 0; i < path.length; i++) {
      if (path[i] instanceof Element && path[i] !== document.documentElement) return path[i];
    }
    return null;
  };
  var swallow = function (event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  var onMove = function (event) {
    hovered = elementAt(event);
    place();
  };
  var onKey = function (event) {
    if (event.key !== "Escape") return;
    swallow(event);
    stopPicking();
    send({ type: "pick-cancelled" });
  };
  var onPick = function (event) {
    swallow(event);
    var element = elementAt(event);
    if (!element) return;
    stopPicking();
    var source;
    try {
      source = describeSource(element);
    } catch (_) {
      source = { file: null, line: null, components: [] };
    }
    send({
      type: "picked",
      element: {
        tag: element.tagName.toLowerCase(),
        text: clip((element.innerText || element.textContent || "").trim(), 300),
        selector: selectorFor(element),
        html: clip(element.outerHTML, 2000),
        path: location.pathname + location.search,
        file: source.file,
        line: source.line,
        components: source.components
      }
    });
  };
  var BLOCKED = ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "dblclick", "contextmenu"];
  var OPTIONS = { capture: true, passive: false };
  var makeBox = function () {
    if (box) box.remove();
    box = document.createElement("div");
    box.setAttribute("data-flint-picker", "");
    box.style.cssText =
      "all:initial;position:fixed;display:none;z-index:2147483647;pointer-events:none;box-sizing:border-box;" +
      "border:2px solid #111;outline:1px solid #fff;background:rgba(128,128,128,.18)";
    label = document.createElement("span");
    label.style.cssText =
      "all:initial;position:absolute;left:-2px;padding:2px 6px;border-radius:3px;background:#111;color:#fff;" +
      "font:11px/16px ui-monospace,Menlo,monospace;white-space:nowrap";
    box.appendChild(label);
    document.documentElement.appendChild(box);
  };
  var startPicking = function () {
    if (picking) return;
    picking = true;
    makeBox();
    window.addEventListener("pointermove", onMove, OPTIONS);
    window.addEventListener("scroll", place, true);
    window.addEventListener("click", onPick, OPTIONS);
    window.addEventListener("keydown", onKey, OPTIONS);
    BLOCKED.forEach(function (name) { window.addEventListener(name, swallow, OPTIONS); });
  };
  var stopPicking = function () {
    if (!picking) return;
    picking = false;
    hovered = null;
    if (box) box.remove();
    box = label = null;
    window.removeEventListener("pointermove", onMove, OPTIONS);
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("click", onPick, OPTIONS);
    window.removeEventListener("keydown", onKey, OPTIONS);
    BLOCKED.forEach(function (name) { window.removeEventListener(name, swallow, OPTIONS); });
  };

${EDIT_SCRIPT}
  /* ---------- The agent's clicks and typing ---------- */

  var CONTROLS =
    "a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab]," +
    "[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[contenteditable=''],[contenteditable=true]";
  var squash = function (text) { return String(text || "").replace(/\s+/g, " ").trim(); };
  var isShown = function (element) {
    var rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    var style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.display !== "none";
  };
  var namesOf = function (element) {
    var names = [element.getAttribute("aria-label")];
    (element.getAttribute("aria-labelledby") || "").split(/\s+/).forEach(function (id) {
      var by = id && document.getElementById(id);
      if (by) names.push(by.textContent);
    });
    toArray(element.labels).forEach(function (label) { names.push(label.textContent); });
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)) {
      names.push(element.getAttribute("placeholder"));
      if (/^(submit|button|reset)$/.test(element.type)) names.push(element.value);
    } else {
      names.push(element.innerText);
    }
    var picture = element.querySelector && element.querySelector("img[alt],svg title");
    if (picture) names.push(picture.getAttribute("alt") || picture.textContent);
    names.push(element.getAttribute("title"), element.getAttribute("name"), element.id);
    return names.map(squash).filter(Boolean);
  };
  var kindOf = function (element) {
    var role = element.getAttribute("role");
    if (role) return role;
    var tag = element.tagName;
    if (tag === "A") return "link";
    if (tag === "SELECT") return "dropdown";
    if (tag === "TEXTAREA") return "field";
    if (tag !== "INPUT") return "button";
    return /^(checkbox|radio)$/.test(element.type) ? element.type : /^(submit|button|reset|image)$/.test(element.type) ? "button" : "field";
  };
  var nameControl = function (element) {
    var name = namesOf(element)[0];
    return kindOf(element) + (name ? ' "' + clip(name, 60) + '"' : " " + selectorFor(element));
  };
  var shownControls = function () {
    return toArray(document.querySelectorAll(CONTROLS)).filter(isShown);
  };
  var listControls = function () {
    var seen = {};
    return shownControls().map(function (element) {
      return nameControl(element) + (element.disabled ? " (disabled)" : "");
    }).filter(function (name) {
      if (seen[name]) return false;
      return (seen[name] = true);
    }).slice(0, 40);
  };
  // By exact name, then as a selector, then by part of a name, then any text.
  var findTarget = function (target, fields) {
    var wanted = squash(target).toLowerCase();
    var controls = shownControls().filter(function (element) {
      return !fields || /^(field|dropdown|textbox|combobox|searchbox)$/.test(kindOf(element)) || element.isContentEditable;
    });
    var named = function (test) {
      return controls.filter(function (element) {
        return namesOf(element).some(function (name) { return test(name.toLowerCase()); });
      });
    };
    var found = named(function (name) { return name === wanted; });
    if (found.length === 0) {
      try {
        found = toArray(document.querySelectorAll(target)).filter(isShown);
      } catch (_) {}
    }
    if (found.length === 0) found = named(function (name) { return name.indexOf(wanted) !== -1; });
    if (found.length === 0 && !fields && document.body) {
      found = toArray(document.body.querySelectorAll("*")).filter(function (element) {
        return element.children.length === 0 && squash(element.textContent).toLowerCase() === wanted && isShown(element);
      });
    }
    return found[0] || null;
  };
  var fire = function (element, Kind, type, init) {
    var options = { bubbles: true, cancelable: true, composed: true, view: window };
    Object.keys(init || {}).forEach(function (key) { options[key] = init[key]; });
    return element.dispatchEvent(new Kind(type, options));
  };
  var active = null;
  // The frame is inert, so nothing in it really gets focus: say it did.
  var focusOn = function (element) {
    if (active === element) return;
    if (active && active.isConnected) {
      fire(active, FocusEvent, "blur", { bubbles: false });
      fire(active, FocusEvent, "focusout");
    }
    active = element;
    fire(element, FocusEvent, "focus", { bubbles: false });
    fire(element, FocusEvent, "focusin");
  };
  var press = function (element, key) {
    var init = { key: key, code: key.length === 1 ? "" : key };
    var go = fire(element, KeyboardEvent, "keydown", init);
    if (go && key === "Enter") {
      if (element.form && element.tagName === "INPUT") {
        if (element.form.requestSubmit) element.form.requestSubmit();
      } else if (/^(A|BUTTON|SUMMARY)$/.test(element.tagName)) {
        element.click();
      }
    }
    fire(element, KeyboardEvent, "keyup", init);
  };
  // React and others watch the value's own setter, so go around theirs.
  var setValue = function (element, value) {
    var proto = element.tagName === "TEXTAREA" ? HTMLTextAreaElement : element.tagName === "SELECT" ? HTMLSelectElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, "value").set.call(element, value);
    fire(element, InputEvent, "input", { data: value, inputType: "insertText" });
    fire(element, Event, "change");
  };
  var doStep = function (step) {
    var target = step.target;
    var value = step.value === undefined ? "" : String(step.value);
    var element = target ? findTarget(target, step.action === "type" || step.action === "select") : null;
    if (target && !element) throw new Error('nothing on the page is called "' + target + '"');
    if (!element && step.action === "press") element = active && active.isConnected ? active : document.body;
    if (!element) throw new Error("say what to " + step.action);
    if (element.disabled || element.getAttribute("aria-disabled") === "true") throw new Error(nameControl(element) + " is disabled");
    var name = nameControl(element);
    if (element.scrollIntoView) element.scrollIntoView({ block: "center" });
    if (step.action === "press") {
      if (!value) throw new Error("say which key to press");
      press(element, value);
      return "Pressed " + value + (target ? " in " + name : "");
    }
    if (step.action === "type") {
      if (element.readOnly) throw new Error(name + " is read-only");
      focusOn(element);
      if (element.isContentEditable) {
        element.textContent = value;
        fire(element, InputEvent, "input", { data: value, inputType: "insertText" });
      } else if (/^(INPUT|TEXTAREA)$/.test(element.tagName)) {
        setValue(element, value);
        if (value && element.value === "") throw new Error(name + " doesn't accept that text");
      } else {
        throw new Error(name + " is not a text field");
      }
      return "Typed into " + name;
    }
    if (step.action === "select") {
      if (element.tagName !== "SELECT") throw new Error(name + " is not a dropdown; click it, then click the option");
      var wanted = squash(value).toLowerCase();
      var option = toArray(element.options).filter(function (item) {
        return squash(item.label).toLowerCase() === wanted || item.value.toLowerCase() === wanted;
      })[0];
      if (!option) throw new Error(name + ' has no option "' + value + '"');
      focusOn(element);
      setValue(element, option.value);
      return 'Selected "' + squash(option.label) + '" in ' + name;
    }
    var pointer = { button: 0, buttons: 1, pointerId: 1, isPrimary: true, pointerType: "mouse" };
    fire(element, PointerEvent, "pointerdown", pointer);
    fire(element, MouseEvent, "mousedown", { button: 0, buttons: 1 });
    focusOn(element);
    pointer.buttons = 0;
    fire(element, PointerEvent, "pointerup", pointer);
    fire(element, MouseEvent, "mouseup", { button: 0 });
    if (element.click) element.click();
    else fire(element, MouseEvent, "click", { button: 0 });
    return "Clicked " + name;
  };
  var act = async function (index, step) {
    var ok = true;
    var text;
    try {
      await settle();
      text = doStep(step);
    } catch (error) {
      ok = false;
      text = (error && error.message) || "it didn't work";
    }
    send({ type: "acted", index: index, ok: ok, text: clip(squash(text), 300) });
  };

  /* ---------- Screenshot ---------- */

  var SETTLE_MS = 600;
  var MAX_SETTLE_MS = 8000;
  var MAX_INLINED = 12000000;
  var NS = "http://www.w3.org/2000/svg";
  var toArray = function (list) { return Array.prototype.slice.call(list || []); };
  var wait = function (ms) {
    return new Promise(function (resolve) { nativeTimeout(resolve, ms); });
  };

  // The page has loaded, its fonts too, and nothing changed for a moment.
  var settle = async function () {
    var end = Date.now() + MAX_SETTLE_MS;
    while (document.readyState !== "complete" && Date.now() < end) await wait(50);
    if (document.fonts) await Promise.race([document.fonts.ready, wait(3000)]);
    var last = Date.now();
    var observer = new MutationObserver(function () { last = Date.now(); });
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    while (Date.now() - last < SETTLE_MS && Date.now() < end) await wait(50);
    observer.disconnect();
  };

  // The page redrawn from a copy of itself: an SVG can hold HTML and be
  // painted on a canvas, as long as everything it shows is inside it.
  var draw = async function () {
    var left = MAX_INLINED;
    var cache = {};
    var asData = function (url) {
      if (!url || /^(data:|#|about:)/.test(url)) return Promise.resolve(url);
      if (!cache[url]) {
        cache[url] = originalFetch.call(window, url).then(function (response) {
          if (!response.ok) throw new Error("not loaded");
          return response.blob();
        }).then(function (blob) {
          if (blob.size > left) throw new Error("too large");
          left -= blob.size;
          return new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(reader.result); };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        }).catch(function () { return "data:,"; });
      }
      return cache[url];
    };
    var URLS = /url\(\s*(["']?)(.*?)\1\s*\)/g;
    var inlineUrls = function (css, base) {
      var found = [];
      css.replace(URLS, function (_, quote, url) { found.push(url); });
      return Promise.all(found.map(function (url) {
        try {
          return asData(/^(data:|#)/.test(url) ? url : new URL(url, base).href);
        } catch (_) {
          return "data:,";
        }
      })).then(function (list) {
        var index = 0;
        return css.replace(URLS, function () { return 'url("' + list[index++] + '")'; });
      });
    };
    var sheetText = function (sheet) {
      var base = sheet.href || document.baseURI;
      try {
        var text = toArray(sheet.cssRules).map(function (rule) { return rule.cssText; }).join("\n");
        return inlineUrls(text, base).catch(function () { return ""; });
      } catch (_) {
        // Another origin's stylesheet, whose rules a page can't read.
        if (!sheet.href) return Promise.resolve("");
        return originalFetch.call(window, sheet.href)
          .then(function (response) { return response.text(); })
          .then(function (text) { return inlineUrls(text, base); })
          .catch(function () { return ""; });
      }
    };
    var sheets = toArray(document.styleSheets).concat(toArray(document.adoptedStyleSheets));
    var css = (await Promise.all(sheets.map(sheetText))).join("\n");

    var root = document.documentElement;
    var copy = root.cloneNode(true);
    var originals = root.querySelectorAll("*");
    var copies = copy.querySelectorAll("*");
    var jobs = [];
    var unwanted = [];
    toArray(originals).forEach(function (original, index) {
      var clone = copies[index];
      var tag = original.tagName.toUpperCase();
      if (/^(SCRIPT|NOSCRIPT|LINK|STYLE|IFRAME|TEMPLATE|META|OBJECT|EMBED)$/.test(tag)) {
        unwanted.push(clone);
        return;
      }
      if (tag === "IMG") {
        clone.removeAttribute("srcset");
        clone.removeAttribute("loading");
        jobs.push(asData(original.currentSrc || original.src).then(function (data) { clone.setAttribute("src", data); }));
      } else if (tag === "INPUT") {
        clone.setAttribute("value", original.type === "password" ? original.value.replace(/./g, "•") : original.value);
        if (original.checked) clone.setAttribute("checked", "");
        else clone.removeAttribute("checked");
      } else if (tag === "TEXTAREA") {
        clone.textContent = original.value;
      } else if (tag === "OPTION") {
        if (original.selected) clone.setAttribute("selected", "");
        else clone.removeAttribute("selected");
      } else if (tag === "CANVAS") {
        try {
          var picture = document.createElement("img");
          picture.src = original.toDataURL();
          picture.className = original.className;
          picture.setAttribute("style", (original.getAttribute("style") || "") + ";width:" + original.clientWidth + "px;height:" + original.clientHeight + "px");
          clone.parentNode.replaceChild(picture, clone);
        } catch (_) {}
      }
      var style = original.getAttribute("style");
      if (style && style.indexOf("url(") !== -1) {
        jobs.push(inlineUrls(style, document.baseURI).then(function (text) { clone.setAttribute("style", text); }));
      }
    });
    await Promise.all(jobs);
    unwanted.forEach(function (node) { node.remove(); });

    // HTML allows names and comments that XML doesn't.
    [copy].concat(toArray(copy.querySelectorAll("*"))).forEach(function (element) {
      toArray(element.attributes).forEach(function (attribute) {
        if (!attribute.namespaceURI && !/^[A-Za-z_][\w.-]*$/.test(attribute.name)) {
          element.removeAttribute(attribute.name);
        }
      });
    });
    var walker = document.createTreeWalker(copy, NodeFilter.SHOW_COMMENT);
    var comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    comments.forEach(function (comment) { comment.remove(); });

    var width = window.innerWidth;
    var height = window.innerHeight;
    var svg = document.implementation.createDocument(NS, "svg", null);
    var top = svg.documentElement;
    // ":root" is the svg in there, so it carries what the page's rules look for.
    toArray(root.attributes).forEach(function (attribute) {
      if (/^(class|style|dir|lang|data-[\w.-]+)$/.test(attribute.name)) top.setAttribute(attribute.name, attribute.value);
    });
    top.setAttribute("width", width);
    top.setAttribute("height", height);
    top.setAttribute("viewBox", "0 0 " + width + " " + height);
    var style = svg.createElementNS(NS, "style");
    style.textContent = css +
      "\n*,*::before,*::after{animation-delay:-1000s!important;animation-play-state:paused!important;transition:none!important}" +
      "svg:root{display:block!important;position:static!important;margin:0!important;padding:0!important;" +
      "width:" + width + "px!important;height:" + height + "px!important;overflow:hidden!important;" +
      "font-size:" + getComputedStyle(root).fontSize + "!important}";
    top.appendChild(style);
    var holder = svg.createElementNS(NS, "foreignObject");
    holder.setAttribute("x", 0);
    holder.setAttribute("y", 0);
    holder.setAttribute("width", width);
    holder.setAttribute("height", height);
    holder.appendChild(svg.importNode(copy, true));
    top.appendChild(holder);
    var xml = new XMLSerializer().serializeToString(svg).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

    var image = new Image();
    image.width = width;
    image.height = height;
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);
    await image.decode();
    // Images inside it can still be decoding.
    await wait(100);
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, width, height);
    [root, document.body].forEach(function (element) {
      var color = element && getComputedStyle(element).backgroundColor;
      if (!color || color === "rgba(0, 0, 0, 0)") return;
      context.fillStyle = color;
      context.fillRect(0, 0, width, height);
    });
    context.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.85);
  };

  // An error page of the server, or a framework's error on top of the app.
  var isBroken = function () {
    try {
      var visit = performance.getEntriesByType("navigation")[0];
      if (visit && visit.responseStatus >= 400) return true;
      if (document.querySelector("vite-error-overlay, #webpack-dev-server-client-overlay")) return true;
      return toArray(document.querySelectorAll("nextjs-portal")).some(function (portal) {
        return portal.shadowRoot && portal.shadowRoot.querySelector("[data-nextjs-dialog]");
      });
    } catch (_) {
      return false;
    }
  };

  var capture = async function () {
    var picture = null;
    try {
      await settle();
      picture = await draw();
    } catch (_) {}
    flush();
    send({
      type: "captured",
      image: picture,
      broken: isBroken(),
      title: clip(document.title || "", 200),
      controls: listControls(),
      text: clip(((document.body && document.body.innerText) || "").trim(), 3900)
    });
  };

  /* ---------- Page check ---------- */

  var MAX_NODES = 8;
  // What the browser kept since the page loaded, without watching all along.
  var recorded = function (type) {
    return new Promise(function (resolve) {
      var entries = [];
      try {
        var observer = new PerformanceObserver(function (list) { entries = entries.concat(list.getEntries()); });
        observer.observe({ type: type, buffered: true });
        nativeTimeout(function () { observer.disconnect(); resolve(entries); }, 150);
      } catch (_) {
        resolve(entries);
      }
    });
  };
  var describeNode = function (element, note) {
    var source = { file: null, line: null, components: [] };
    try {
      source = describeSource(element);
    } catch (_) {}
    var shallow = element.cloneNode(false).outerHTML;
    var text = squash(element.textContent);
    if (text) shallow = shallow.replace(/<\/[^>]*>$/, "") + clip(text, 80);
    return {
      selector: clip(selectorFor(element), 390),
      html: clip(shallow, 390),
      note: clip(note || "", 390),
      file: source.file,
      line: source.line
    };
  };
  var checkAccessibility = async function (axeSource) {
    var before = Object.getOwnPropertyDescriptor(window, "axe");
    var axe;
    try {
      (0, eval)(axeSource);
      axe = window.axe;
    } finally {
      if (before) Object.defineProperty(window, "axe", before);
      else delete window.axe;
    }
    var result = await axe.run(
      { exclude: [["[data-flint-picker]"]] },
      {
        runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
        resultTypes: ["violations"],
        elementRef: true,
        iframes: false
      }
    );
    return result.violations.map(function (rule) {
      return {
        kind: "accessibility",
        rule: rule.id,
        severity: /critical|serious/.test(rule.impact) ? "error" : "warning",
        title: clip(rule.help, 190),
        detail: clip(rule.description, 390),
        url: rule.helpUrl,
        count: rule.nodes.length,
        nodes: rule.nodes.slice(0, MAX_NODES).map(function (node) {
          var reasons = node.any.concat(node.all, node.none).map(function (check) { return check.message; });
          return describeNode(node.element || document.documentElement, reasons.join(". "));
        })
      };
    });
  };
  // Only what a build doesn't change: a dev server is slow in ways the
  // finished app isn't.
  var checkSpeed = async function (metrics) {
    var issues = [];
    var add = function (rule, severity, title, detail, found) {
      if (found.length === 0) return;
      issues.push({
        kind: "speed", rule: rule, severity: severity, title: title, detail: detail, url: null, count: found.length,
        nodes: found.slice(0, MAX_NODES).map(function (item) { return describeNode(item[0], item[1]); })
      });
    };
    var images = toArray(document.images).filter(function (image) { return image.complete && image.naturalWidth > 0 && isShown(image); });
    var isVector = function (image) { return /\.svg(\?|#|$)|^data:image\/svg/.test(image.currentSrc); };
    var ratio = Math.max(window.devicePixelRatio || 1, 2);

    add("large-image", "warning", "Images are much larger than they are shown",
      "People download pixels they never see. Serve a smaller size, or several with srcset.",
      images.filter(function (image) {
        return !isVector(image) && image.naturalWidth * image.naturalHeight > 500000 &&
          image.naturalWidth > image.clientWidth * ratio * 1.5 && image.naturalHeight > image.clientHeight * ratio * 1.5;
      }).map(function (image) {
        return [image, image.naturalWidth + " × " + image.naturalHeight + " shown at " + image.clientWidth + " × " + image.clientHeight];
      }));

    add("eager-image", "warning", "Images far down the page load right away",
      'Add loading="lazy" so they wait until someone scrolls near them.',
      images.filter(function (image) {
        return image.loading !== "lazy" && !isVector(image) && !/^data:/.test(image.currentSrc) &&
          image.getBoundingClientRect().top + window.scrollY > window.innerHeight * 2;
      }).map(function (image) { return [image, ""]; }));

    var paints = await recorded("largest-contentful-paint");
    var largest = paints[paints.length - 1];
    if (largest) {
      metrics.largestPaintMs = Math.round(largest.startTime);
      if (largest.element && largest.element.tagName === "IMG" && largest.element.loading === "lazy") {
        add("lazy-main-image", "error", "The page's main image is lazy-loaded",
          'It is what people wait for. Remove loading="lazy" from it.', [[largest.element, ""]]);
      }
    }

    var shift = 0;
    var moved = [];
    (await recorded("layout-shift")).forEach(function (entry) {
      if (entry.hadRecentInput) return;
      shift += entry.value;
      toArray(entry.sources).forEach(function (source) {
        var node = source.node && (source.node.nodeType === 1 ? source.node : source.node.parentElement);
        if (node && node.isConnected && moved.indexOf(node) === -1) moved.push(node);
      });
    });
    metrics.layoutShift = Math.round(shift * 1000) / 1000;
    if (shift > 0.1) {
      add("layout-shift", shift > 0.25 ? "error" : "warning", "The page jumps around while it loads",
        "Give images and late content a fixed size, so nothing moves when they arrive. Score " + metrics.layoutShift + "; 0.1 or less is good.",
        (moved.length > 0 ? moved : [document.body]).map(function (node) { return [node, "This moved"]; }));
    }

    add("blocking-script", "warning", "Scripts hold up the first paint",
      "Add defer or async, so the page shows before they load.",
      toArray(document.querySelectorAll("head script[src]")).filter(function (script) {
        return !script.async && !script.defer && script.type !== "module" && !script.noModule;
      }).map(function (script) { return [script, ""]; }));

    metrics.elements = document.getElementsByTagName("*").length;
    if (metrics.elements > 1500) {
      add("many-elements", "warning", "The page has " + metrics.elements + " elements",
        "Scrolling and updates get slow. Show long lists in pages, or only the rows in view.",
        [[toArray(document.body.querySelectorAll("*")).reduce(function (most, element) {
          return element.children.length > most.children.length ? element : most;
        }, document.body), "This has the most children"]]);
    }
    return issues;
  };
  var check = async function (id, axeSource) {
    var metrics = { largestPaintMs: null, layoutShift: null, elements: 0 };
    var issues = [];
    var failed = [];
    await settle();
    try {
      issues = issues.concat(await checkAccessibility(axeSource));
    } catch (_) {
      failed.push("accessibility");
    }
    try {
      issues = issues.concat(await checkSpeed(metrics));
    } catch (_) {
      failed.push("speed");
    }
    send({ type: "checked", id: id, path: location.pathname + location.search, issues: issues, metrics: metrics, failed: failed });
  };

  // Shows which element an issue is about.
  var highlightTimer = null;
  var highlight = function (selector) {
    var element = null;
    try {
      element = document.querySelector(selector);
    } catch (_) {}
    if (!element || picking) return;
    if (!box) makeBox();
    hovered = element;
    element.scrollIntoView({ block: "center" });
    place();
    window.addEventListener("scroll", place, true);
    clearTimeout(highlightTimer);
    highlightTimer = nativeTimeout(function () {
      if (picking) return;
      window.removeEventListener("scroll", place, true);
      hovered = null;
      if (box) box.remove();
      box = label = null;
    }, 2500);
  };

  window.addEventListener("message", function (event) {
    if (event.source !== parent || event.origin !== flintOrigin) return;
    var data = event.data;
    if (!data || data.source !== inSource) return;
    event.stopImmediatePropagation();
    if (data.type === "pick") {
      if (data.on) stopEditing();
      (data.on ? startPicking : stopPicking)();
    }
    if (data.type === "capture") capture();
    if (data.type === "act") act(data.index, data.step);
    if (data.type === "check") check(data.id, data.axe);
    if (data.type === "highlight") highlight(data.selector);
    if (/^edit/.test(data.type)) onEditMessage(data);
  });
})`;

/** A page that doesn't say its encoding would garble anything but ASCII. */
const ASCII_SCRIPT = SCRIPT.replace(
  /[^\x00-\x7f]/g,
  (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
);

/** The script to inject into every preview page of the Flint at `origin`. */
export const previewScript = (origin: string) =>
  `${ASCII_SCRIPT}(${JSON.stringify(origin)}, ${JSON.stringify(PREVIEW_SOURCE)}, ${JSON.stringify(FLINT_SOURCE)});`;
