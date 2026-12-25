/**
 * The part of the preview script that reads and changes what the app keeps in
 * the browser: localStorage, sessionStorage and the cookies scripts can read.
 * It runs inside the user's app and touches nothing until Flint asks.
 *
 * Uses `send`, `clip` and `nativeTimeout` of the script around it.
 */
export const STORAGE_SCRIPT = String.raw`
  /* ---------- Storage ---------- */

  var MAX_STORED_ITEMS = 500;
  var MAX_STORED_CHARS = 100000;
  var MAX_LISTED_CHARS = 2000000;
  var STORAGE_POLL_MS = 1000;

  // Reading "localStorage" throws where the browser blocks it.
  var storageArea = function (area) {
    try {
      return area === "local" ? window.localStorage : window.sessionStorage;
    } catch (_) {
      return null;
    }
  };
  var readArea = function (area) {
    var storage = storageArea(area);
    if (!storage) return null;
    var items = [];
    for (var i = 0; i < storage.length; i++) {
      var key = storage.key(i);
      items.push([key, storage.getItem(key)]);
    }
    return items.sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
  };
  var readCookies = function () {
    var text = "";
    try {
      text = document.cookie;
    } catch (_) {
      return null;
    }
    return text.split("; ").filter(Boolean).map(function (pair) {
      var equals = pair.indexOf("=");
      return equals === -1 ? ["", pair] : [pair.slice(0, equals), pair.slice(equals + 1)];
    });
  };
  // Cookies on different paths can share a name. The first is the one an app
  // reads, and a change goes to all of them, so they are one item here.
  var readStored = function (area) {
    if (area !== "cookie") return readArea(area);
    var seen = new Set();
    var cookies = readCookies();
    return cookies && cookies.filter(function (item) {
      return !seen.has(item[0]) && seen.add(item[0]);
    });
  };

  var lastStorage = null;
  var reportStorage = function () {
    var budget = MAX_LISTED_CHARS;
    var listed = {};
    ["local", "session", "cookie"].forEach(function (area) {
      var items = readStored(area);
      listed[area] = items && {
        total: items.length,
        items: items.slice(0, MAX_STORED_ITEMS).map(function (item) {
          var shown = item[1].slice(0, Math.max(0, Math.min(MAX_STORED_CHARS, budget)));
          budget -= shown.length;
          return { key: item[0], value: shown, size: item[1].length };
        })
      };
    });
    var now = JSON.stringify(listed);
    if (now === lastStorage) return;
    lastStorage = now;
    send({ type: "storage", areas: listed });
  };
  var storageTimer = null;
  var pollStorage = function () {
    reportStorage();
    storageTimer = nativeTimeout(pollStorage, STORAGE_POLL_MS);
  };
  // An app can change its storage without any event, so the page looks while
  // somebody has it on their screen.
  var watchStorage = function (on) {
    clearTimeout(storageTimer);
    lastStorage = null;
    if (on) pollStorage();
  };

  // What a cookie was set with, where the browser tells.
  var attributesOf = function (cookie) {
    var sameSite = cookie.sameSite || "lax";
    return "; Path=" + (cookie.path || "/") +
      (cookie.domain ? "; Domain=" + cookie.domain : "") +
      (cookie.expires ? "; Expires=" + new Date(cookie.expires).toUTCString() : "") +
      "; SameSite=" + sameSite[0].toUpperCase() + sameSite.slice(1) +
      (cookie.secure || sameSite === "none" ? "; Secure" : "") +
      (cookie.partitioned ? "; Partitioned" : "");
  };
  // Every cookie with the name, as changes that would put them back.
  var cookiesNamed = async function (name) {
    var known = [];
    try {
      known = (await cookieStore.getAll()).filter(function (cookie) {
        return (cookie.name || "") === name;
      });
    } catch (_) {}
    if (known.length) {
      return known.map(function (cookie) {
        return { area: "cookie", key: name, value: cookie.value, attributes: attributesOf(cookie) };
      });
    }
    return readCookies()
      .filter(function (item) { return item[0] === name; })
      .map(function (item) { return { area: "cookie", key: name, value: item[1] }; });
  };
  var writeCookie = function (name, value, attributes, before) {
    if (value && /[;\u0000-\u001f\u007f]/.test(value)) {
      throw new Error("A cookie can't have a semicolon or a line break in it");
    }
    var pair = (name ? name + "=" : "") + (value || "");
    var isSet = function () {
      var values = readCookies()
        .filter(function (item) { return item[0] === name; })
        .map(function (item) { return item[1]; });
      if (value === null) return values.length === 0;
      return attributes
        ? values.indexOf(value) !== -1
        : values.length > 0 && values.every(function (other) { return other === value; });
    };
    var write = function (rest) {
      document.cookie = pair + rest + (value === null ? "; Max-Age=0" : "");
    };
    (attributes ? [{ attributes: attributes }] : before).forEach(function (cookie) {
      if (cookie.attributes) write(cookie.attributes);
    });
    // Where the browser doesn't tell, or the cookie is new. A page in a frame of
    // another site only keeps cookies that say they may be there. To delete one
    // it has to be found: it may be on any folder of the address.
    var tries = ["; SameSite=None; Secure; Partitioned", "; SameSite=None; Secure", ""];
    var folders = value === null ? location.pathname.split("/") : [""];
    for (var length = folders.length; length > 0; length--) {
      var path = "; Path=" + (folders.slice(0, length).join("/") || "/");
      for (var i = 0; i < tries.length && !isSet(); i++) write(path + tries[i]);
    }
    if (!isSet()) throw new Error("The browser didn't take the change");
  };
  // Each change is an area, a key and its new value, or null to delete it; with
  // no key, all of the area is cleared, also what wasn't listed. Answers with
  // what was there, so Flint can put it back.
  var changeStorage = async function (id, wanted) {
    var changes = [];
    wanted.forEach(function (change) {
      if (change.key !== null) return changes.push(change);
      (readStored(change.area) || []).forEach(function (item) {
        changes.push({ area: change.area, key: item[0], value: null });
      });
    });
    var before = [];
    var failed = null;
    for (var i = 0; i < changes.length; i++) {
      var change = changes[i];
      try {
        if (change.area === "cookie") {
          var cookies = await cookiesNamed(change.key);
          before = before.concat(cookies.length ? cookies : { area: "cookie", key: change.key, value: null });
          writeCookie(change.key, change.value, change.attributes, cookies);
          continue;
        }
        var storage = storageArea(change.area);
        var stored = storage.getItem(change.key);
        if (change.value === null) storage.removeItem(change.key);
        else storage.setItem(change.key, change.value);
        before.push({ area: change.area, key: change.key, value: stored });
      } catch (error) {
        failed = String((error && error.message) || error);
      }
    }
    reportStorage();
    send({ type: "storage-changed", id: id, before: before, failed: failed && clip(failed, 300) });
  };
`;
