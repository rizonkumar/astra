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
  var startPicking = function () {
    if (picking) return;
    picking = true;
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
      title: clip(document.title || "", 200),
      text: clip(((document.body && document.body.innerText) || "").trim(), 3900)
    });
  };

  window.addEventListener("message", function (event) {
    if (event.source !== parent || event.origin !== flintOrigin) return;
    var data = event.data;
    if (!data || data.source !== inSource) return;
    event.stopImmediatePropagation();
    if (data.type === "pick") (data.on ? startPicking : stopPicking)();
    if (data.type === "capture") capture();
  });
})`;

/** The script to inject into every preview page of the Flint at `origin`. */
export const previewScript = (origin: string) =>
  `${SCRIPT}(${JSON.stringify(origin)}, ${JSON.stringify(PREVIEW_SOURCE)}, ${JSON.stringify(FLINT_SOURCE)});`;
