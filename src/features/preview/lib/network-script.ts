/**
 * The part of the preview script that reports the app's fetch and
 * XMLHttpRequest calls. It runs inside the user's app, so it only looks: the
 * app gets the same promises, responses and events as without it.
 *
 * A response's body is copied while the app itself reads all of it, never
 * before: splitting a stream nobody finishes reading would hold it in memory
 * and keep its connection open. So a stream the app reads in pieces is
 * reported without its body. A failed response the app ignores is the one
 * exception, up to a limit.
 *
 * Uses `send`, `log`, `clip`, `nativeTimeout` and `hotUpdate` of the script
 * around it, and gives it `originalFetch`.
 */
export const NETWORK_SCRIPT = String.raw`
  /* ---------- Requests ---------- */

  // Flint's own requests use it too, so they aren't listed as the app's.
  var originalFetch = window.fetch;
  (function () {
    var MAX_BODY = 100000;
    var MAX_UPDATES = 500;
    var MAX_HEADERS = 100;
    var STREAM_TYPE = /event-stream|ndjson|jsonl|json-seq|x-mixed-replace/i;
    var TEXT_TYPE = /^\s*(?:text\/|[\w.+-]+\/(?:[\w.+-]+\+)?(?:json|xml|javascript|ecmascript|x-javascript|graphql|yaml|x-yaml|x-www-form-urlencoded)\b)/i;

    var requestCount = 0;
    var updates = [];
    var updateChars = 0;
    var skipped = 0;
    var updateTimer = null;
    var flushUpdates = function () {
      updateTimer = null;
      var batch = updates;
      var left = skipped;
      updates = [];
      updateChars = skipped = 0;
      if (batch.length > 0 || left > 0) send({ type: "network", updates: batch, skipped: left });
    };
    var report = function (update) {
      updates.push(update);
      updateChars += update.body && update.body.text ? update.body.text.length : 0;
      // Bodies don't pile up here while a busy page keeps the timer waiting.
      if (updateChars > 1000000 || updates.length >= MAX_UPDATES) {
        clearTimeout(updateTimer);
        flushUpdates();
      } else if (updateTimer === null) {
        updateTimer = nativeTimeout(flushUpdates, 60);
      }
    };

    // The dev server's own traffic: hot updates and the modules it serves.
    var isDevServerRequest = function (url, headers) {
      if (!/^https?:$/.test(url.protocol)) return true;
      if (headers.has("next-hmr-refresh") || headers.get("accept") === "text/x-vite-ping") return true;
      if (url.origin !== location.origin) return false;
      return (
        /^\/(?:@vite|@id|@fs|@react-refresh|__vite|__nextjs_|__webpack|_next\/(?:static|webpack-hmr)|_nuxt\/(?:@|builds)|node_modules\/|sockjs-node)/.test(url.pathname) ||
        /\.hot-update\.(?:m?js|json)$/.test(url.pathname)
      );
    };

    // Requests on their way, oldest first, until the browser says they are over.
    var unfinished = [];
    var begin = function (via, method, url, headers, body) {
      if (isDevServerRequest(url, headers)) return null;
      // More than a person can read; a runaway loop doesn't flood Flint with them.
      if (updates.length >= MAX_UPDATES - 100) {
        skipped++;
        return null;
      }
      var sent = headerList(headers);
      if (body.type && !headers.has("content-type")) sent.push(["content-type", body.type]);
      delete body.type;
      var record = { id: ++requestCount, url: url.href.split("#")[0], startedAt: performance.now(), done: false, copied: false };
      unfinished.push(record);
      if (unfinished.length > MAX_UPDATES) unfinished.shift();
      report({ id: record.id, phase: "start", via: via, method: method, url: url.href, headers: sent, body: body });
      return record;
    };
    var finish = function (record, update) {
      if (!record || record.done) return;
      record.done = true;
      unfinished = unfinished.filter(function (other) { return other !== record; });
      update.id = record.id;
      if (update.durationMs === undefined) update.durationMs = performance.now() - record.startedAt;
      report(update);
    };
    var fail = function (record, error) {
      if (!record) return;
      var name = error && error.name;
      var stopped = record.signal && record.signal.aborted && name !== "TimeoutError";
      var aborted = name === "AbortError" || Boolean(stopped);
      finish(record, { phase: "failed", aborted: aborted, error: String((error && error.message) || error || "") });
    };
    // The browser measures better, so it gets a moment to say when it was over.
    var finishSoon = function (record) {
      var durationMs = performance.now() - record.startedAt;
      nativeTimeout(function () { finish(record, { phase: "end", durationMs: durationMs, size: null }); }, 500);
    };
    try {
      new PerformanceObserver(function (list) {
        list.getEntries().forEach(function (entry) {
          if (entry.initiatorType !== "fetch" && entry.initiatorType !== "xmlhttprequest") return;
          var name = entry.name.split("#")[0];
          var match = null;
          unfinished.forEach(function (record) {
            if (record.url !== name || !record.answered) return;
            var gap = Math.abs(entry.startTime - record.startedAt);
            if (gap < 2000 && (!match || gap < match.gap)) match = { record: record, gap: gap };
          });
          if (match) finish(match.record, { phase: "end", durationMs: entry.duration, size: entry.decodedBodySize || null });
        });
      }).observe({ type: "resource" });
    } catch (_) {}

    var headerList = function (headers) {
      var list = [];
      headers.forEach(function (value, name) {
        if (list.length < MAX_HEADERS) list.push([name, value]);
      });
      return list;
    };
    var textBody = function (text, isCut) {
      return { kind: "text", text: text.slice(0, MAX_BODY), truncated: Boolean(isCut) || text.length > MAX_BODY };
    };
    // What was sent. The "type" is the one the browser adds by itself.
    var describeBody = function (body) {
      if (body === null || body === undefined) return { kind: "none" };
      if (typeof body === "string") {
        var plain = textBody(body);
        plain.type = "text/plain;charset=UTF-8";
        return plain;
      }
      if (body instanceof URLSearchParams) {
        var query = textBody(String(body));
        query.type = "application/x-www-form-urlencoded;charset=UTF-8";
        return query;
      }
      if (body instanceof FormData) {
        var fields = [];
        body.forEach(function (value, name) {
          if (fields.length >= MAX_HEADERS) return;
          var isFile = typeof value !== "string";
          fields.push({ name: clip(name, 200), value: clip(isFile ? value.name : value, 2000), file: isFile });
        });
        return { kind: "form", fields: fields };
      }
      if (body instanceof Blob) return { kind: "binary", size: body.size };
      if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return { kind: "binary", size: body.byteLength };
      if (window.ReadableStream && body instanceof ReadableStream) return { kind: "stream" };
      if (typeof Document === "function" && body instanceof Document) return { kind: "binary", size: null };
      var text = textBody(String(body));
      text.type = "text/plain;charset=UTF-8";
      return text;
    };
    // Reads up to the limit and lets go of the rest.
    var readCopy = function (copy) {
      var reader = copy.body.getReader();
      var decoder = new TextDecoder();
      var text = "";
      var next = function () {
        return reader.read().then(function (part) {
          if (part.done) return { text: text + decoder.decode(), isCut: false };
          text += decoder.decode(part.value, { stream: true });
          if (text.length <= MAX_BODY) return next();
          reader.cancel().catch(function () {});
          return { text: text, isCut: true };
        });
      };
      return { done: next(), stop: function () { reader.cancel().catch(function () {}); } };
    };

    var responses = new WeakMap();
    var gotBody = function (record, text, isCut) {
      report({ id: record.id, phase: "body", body: textBody(text, isCut) });
      finishSoon(record);
    };
    var copyFrom = function (record, response) {
      var copying = readCopy(cloneResponse.call(response));
      copying.done.then(
        function (copy) { gotBody(record, copy.text, copy.isCut); },
        function (error) { fail(record, error); }
      );
      return copying;
    };
    var cloneResponse = window.Response && Response.prototype.clone;
    var readers = {
      // The app gets the parsed value, so the text comes from a copy.
      json: function (record) {
        copyFrom(record, this);
        return null;
      },
      text: function (record) {
        return function (text) { gotBody(record, text); };
      },
      arrayBuffer: function (record) {
        return function (buffer) {
          gotBody(record, new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, MAX_BODY))), buffer.byteLength > MAX_BODY);
        };
      },
      bytes: function (record) {
        return function (bytes) {
          gotBody(record, new TextDecoder().decode(bytes.subarray(0, MAX_BODY)), bytes.byteLength > MAX_BODY);
        };
      },
      blob: function (record) {
        return function (blob) {
          blob.slice(0, MAX_BODY).arrayBuffer().then(function (buffer) {
            gotBody(record, new TextDecoder().decode(buffer), blob.size > MAX_BODY);
          }, function () {});
        };
      }
    };
    if (cloneResponse) {
      Object.keys(readers).forEach(function (name) {
        var original = Response.prototype[name];
        if (typeof original !== "function") return;
        Response.prototype[name] = function () {
          var record = null;
          var onRead = null;
          try {
            record = responses.get(this);
            // Once is enough, and a body that can't be read fails for the app itself.
            if (record && (record.copied || this.bodyUsed || this.body.locked)) record = null;
            if (record) {
              record.copied = true;
              onRead = readers[name].call(this, record);
            }
          } catch (_) {}
          var result = original.apply(this, arguments);
          if (record) {
            result.then(function (value) {
              try {
                if (onRead) onRead(value);
              } catch (_) {}
            }, function (error) {
              if (error && error.name !== "SyntaxError") fail(record, error);
            });
          }
          return result;
        };
      });
      Response.prototype.clone = function () {
        var copy = cloneResponse.apply(this, arguments);
        try {
          var record = responses.get(this);
          if (record) responses.set(copy, record);
        } catch (_) {}
        return copy;
      };
    }

    var bodyOf = function (response, method, type) {
      if (response.type === "opaque" || response.type === "opaqueredirect") return { kind: "opaque" };
      if (method === "HEAD" || response.body === null) return { kind: "none" };
      if (STREAM_TYPE.test(type)) return { kind: "stream" };
      if (type && !TEXT_TYPE.test(type)) return { kind: "binary", size: Number(response.headers.get("content-length")) || null };
      return { kind: "unread" };
    };
    var answered = function (record, response, method) {
      var body = bodyOf(response, method, response.headers.get("content-type") || "");
      record.answered = true;
      report({
        id: record.id,
        phase: "response",
        status: response.status,
        statusText: response.statusText,
        headers: headerList(response.headers),
        redirectedTo: response.redirected ? response.url : null,
        body: body
      });
      if (body.kind === "none" || body.kind === "opaque") return finishSoon(record);
      if (body.kind !== "unread") return;
      responses.set(response, record);
      if (response.status < 400) return;
      // An app often only looks at the status of a failure. Its text says why.
      nativeTimeout(function () {
        if (record.copied || response.bodyUsed) return;
        try {
          record.copied = true;
          var copying = copyFrom(record, response);
          nativeTimeout(copying.stop, 5000);
        } catch (_) {}
      }, 300);
    };

    // Before the request is sent, as sending it uses up its body.
    var copyRequest = function (input, init) {
      if (!window.Request || !(input instanceof Request) || (init && init.body) || !input.body || input.bodyUsed) return null;
      var type = input.headers.get("content-type") || "";
      return TEXT_TYPE.test(type) && !STREAM_TYPE.test(type) ? input.clone() : null;
    };

    if (typeof originalFetch === "function") {
      window.fetch = function (input, init) {
        var copy = null;
        try {
          copy = copyRequest(input, init);
        } catch (_) {}
        var request = originalFetch.apply(this, arguments);
        try {
          var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
          var url = String((input && input.url) || input);
          var headers = new Headers((init && init.headers) || (input && input.headers) || undefined);
          // Next.js asks for changed server components like this.
          if (headers.has("next-hmr-refresh")) hotUpdate();
          var record = null;
          try {
            var sent = describeBody(init && init.body);
            if (sent.kind === "none" && input && input.body) sent = { kind: "unread" };
            record = begin("fetch", method, new URL(url, document.baseURI), headers, sent);
            if (record) record.signal = (init && init.signal) || (input && input.signal) || null;
            if (copy && record) {
              readCopy(copy).done.then(function (body) {
                report({ id: record.id, phase: "sent", body: textBody(body.text, body.isCut) });
              }, function () {});
            }
          } catch (_) {}
          request.then(
            function (response) {
              if (response.status >= 400) {
                log("error", method + " " + url + " " + response.status + (response.statusText ? " (" + response.statusText + ")" : ""));
              }
              try {
                if (record) answered(record, response, method);
              } catch (_) {}
            },
            function (error) {
              fail(record, error);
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
      var originalSend = proto.send;
      var originalSetHeader = proto.setRequestHeader;
      var calls = new WeakMap();
      var xhrHeaders = function (xhr) {
        var headers = [];
        (xhr.getAllResponseHeaders() || "").trim().split(/[\r\n]+/).forEach(function (line) {
          var colon = line.indexOf(":");
          if (colon > 0 && headers.length < MAX_HEADERS) headers.push([line.slice(0, colon), line.slice(colon + 1).trim()]);
        });
        return headers;
      };
      var xhrBody = function (xhr, loaded) {
        var kind = xhr.responseType;
        var type = xhr.getResponseHeader("content-type") || "";
        if (kind === "" || kind === "text") return xhr.responseText ? textBody(xhr.responseText) : { kind: "none" };
        if (kind === "json") return loaded > 1000000 ? { kind: "large" } : textBody(JSON.stringify(xhr.response));
        if (kind === "arraybuffer" && xhr.response && TEXT_TYPE.test(type)) {
          return textBody(new TextDecoder().decode(new Uint8Array(xhr.response, 0, Math.min(xhr.response.byteLength, MAX_BODY))), xhr.response.byteLength > MAX_BODY);
        }
        return { kind: "binary", size: loaded || null };
      };
      var xhrAnswered = function (xhr, record) {
        if (!record || record.answered || !xhr.status) return;
        record.answered = true;
        report({ id: record.id, phase: "response", status: xhr.status, statusText: xhr.statusText, headers: xhrHeaders(xhr), redirectedTo: null, body: { kind: "unread" } });
      };
      var watchXhr = function (xhr) {
        var guarded = function (event, listener) {
          xhr.addEventListener(event, function (details) {
            try {
              listener(calls.get(xhr), details);
            } catch (_) {}
          });
        };
        guarded("readystatechange", function (call) {
          if (xhr.readyState === 2) xhrAnswered(xhr, call.record);
        });
        guarded("load", function (call) {
          if (xhr.status >= 400) log("error", call.label + " " + xhr.status);
        });
        guarded("error", function (call) {
          fail(call.record, { message: "Network error" });
          log("error", call.label + " failed");
        });
        guarded("abort", function (call) { fail(call.record, { name: "AbortError" }); });
        guarded("timeout", function (call) { fail(call.record, { message: "Timed out" }); });
        guarded("loadend", function (call, details) {
          var record = call.record;
          if (!record || record.done || !xhr.status) return;
          xhrAnswered(xhr, record);
          report({ id: record.id, phase: "body", body: xhrBody(xhr, details.loaded) });
          finishSoon(record);
        });
      };
      proto.open = function (method, url) {
        var result = originalOpen.apply(this, arguments);
        try {
          var before = calls.get(this);
          // Opening it again drops the request it was on, without an event.
          if (before) fail(before.record, { name: "AbortError" });
          else watchXhr(this);
          calls.set(this, {
            method: String(method).toUpperCase(),
            url: new URL(String(url), document.baseURI),
            label: String(method).toUpperCase() + " " + url,
            headers: new Headers(),
            record: null
          });
        } catch (_) {}
        return result;
      };
      proto.setRequestHeader = function (name, value) {
        var result = originalSetHeader.apply(this, arguments);
        try {
          calls.get(this).headers.append(name, value);
        } catch (_) {}
        return result;
      };
      proto.send = function (body) {
        var call = calls.get(this);
        try {
          call.record = begin("xhr", call.method, call.url, call.headers, describeBody(/^(?:GET|HEAD)$/.test(call.method) ? null : body));
        } catch (_) {}
        try {
          return originalSend.apply(this, arguments);
        } catch (error) {
          // Only a synchronous request throws here; the app gets the same error.
          if (call) fail(call.record, error);
          throw error;
        }
      };
    }
  })();
`;
