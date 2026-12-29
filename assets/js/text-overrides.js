/* 시공사례 글 수정 반영 — Apps Script의 공개 text_overrides를 읽어 화면 문구를 바꾼다.
 *  - localStorage 캐시(euratcha_text_overrides_v1)를 먼저 적용해 깜빡임을 줄이고,
 *  - 곧바로 서버에서 최신본을 받아 다시 적용한다(JSONP 대체 지원).
 *  - 관리자 화면에서 저장하면 같은 브라우저의 캐시도 즉시 바뀐다.
 *  공개 페이지 전용. 비밀번호는 이 파일에 없다. */
(function () {
  "use strict";
  var KEY = "euratcha_text_overrides_v1";
  var meta = document.querySelector('meta[name="euratcha-api"]');
  var api = meta ? (meta.getAttribute("content") || "") : "";
  var overrides = {};
  var loaded = false;
  var listeners = [];
  var origStore = new WeakMap();

  function readCache() {
    try {
      var c = JSON.parse(localStorage.getItem(KEY) || "null");
      if (c && c.overrides && typeof c.overrides === "object") return c.overrides;
    } catch (e) {}
    return null;
  }

  var cached = readCache();
  if (cached) overrides = cached;

  function writeCache(obj) {
    try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), overrides: obj || {} })); } catch (e) {}
  }

  function list(v) { return Array.isArray(v) ? v : []; }

  function slugOf(el) {
    var s = el.getAttribute && el.getAttribute("data-slug");
    if (s) return s;
    var host = el.closest ? el.closest("[data-project]") : null;
    return host ? (host.getAttribute("data-project") || "") : "";
  }

  function remember(el) {
    if (!origStore.has(el)) {
      var attr = el.getAttribute("data-attr");
      origStore.set(el, {
        html: el.innerHTML,
        hidden: el.hidden,
        attr: attr ? el.getAttribute(attr) : null
      });
    }
    return origStore.get(el);
  }

  function restore(el) {
    var o = origStore.get(el);
    if (!o) return;
    el.innerHTML = o.html;
    el.hidden = o.hidden;
    var a = el.getAttribute("data-attr");
    if (a && o.attr !== null) el.setAttribute(a, o.attr);
  }

  function setText(el, text) {
    remember(el);
    el.hidden = false;
    el.textContent = text;
  }

  function hideIfEmpty(el, text) {
    remember(el);
    if (text === null || text === undefined || text === "") {
      el.hidden = true;
      return false;
    }
    el.hidden = false;
    return true;
  }

  function applyCaptionTile(el, cap) {
    var tile = el.closest ? el.closest("[data-caption]") : null;
    if (!tile || tile === el) return;
    if (!tile.hasAttribute("data-orig-caption")) {
      tile.setAttribute("data-orig-caption", tile.getAttribute("data-caption") || "");
      tile.setAttribute("data-orig-alt", tile.getAttribute("data-alt") || "");
    }
    if (cap) {
      var oc = tile.getAttribute("data-orig-caption");
      tile.setAttribute("data-caption", cap);
      var alt = tile.getAttribute("data-orig-alt");
      if (alt && oc) tile.setAttribute("data-alt", alt.split(oc).join(cap));
    } else {
      tile.setAttribute("data-caption", tile.getAttribute("data-orig-caption") || "");
      tile.setAttribute("data-alt", tile.getAttribute("data-orig-alt") || "");
    }
  }

  function applyEl(el) {
    var kind = el.getAttribute("data-to");
    if (!kind) return;
    var slug = slugOf(el);
    if (!slug) return;
    var ov = overrides[slug];

    if (kind === "caption") {
      // 캡션은 수정본이 없으면 서버가 그린 원래 캡션을 그대로 둔다.
      var pid = el.getAttribute("data-photo-id") || "";
      var cap = (ov && ov.captions && ov.captions[pid]) ? ov.captions[pid] : "";
      var attr = el.getAttribute("data-attr");
      if (cap) {
        remember(el);
        if (attr) el.setAttribute(attr, cap);
        else el.textContent = cap;
        applyCaptionTile(el, cap);
      } else {
        restore(el);
        applyCaptionTile(el, "");
      }
      return;
    }

    if (kind === "date") {
      // 시공 시기: 수정본이 비어 있으면 원래(사진 올린 달 자동값)를 그대로 둔다.
      var dateRow = el.closest ? el.closest("[data-date-row]") : null;
      var dval = (ov && ov.date) ? ov.date : "";
      if (dval) {
        remember(el);
        el.textContent = dval;
        el.hidden = false;
        if (dateRow) dateRow.hidden = false;
      } else {
        restore(el);
        if (dateRow && !String(el.textContent || "").trim()) dateRow.hidden = true;
      }
      return;
    }

    if (!ov) { restore(el); return; }

    if (kind === "name") {
      if (ov.name) setText(el, ov.name);
      else restore(el);
    } else if (kind === "area") {
      if (hideIfEmpty(el, ov.area)) setText(el, ov.area);
    } else if (kind === "area-row") {
      hideIfEmpty(el, ov.area);
    } else if (kind === "tagline") {
      if (ov.tagline) setText(el, ov.tagline);
      else { remember(el); el.hidden = true; }
    } else if (kind === "summary") {
      if (ov.summary) setText(el, ov.summary);
      else { remember(el); el.hidden = true; }
    } else if (kind === "meta") {
      remember(el);
      if (!el.hasAttribute("data-orig-date")) {
        el.setAttribute("data-orig-date", el.getAttribute("data-date") || "");
      }
      var origDate = el.getAttribute("data-orig-date") || "";
      var mdate = (ov.date) ? ov.date : origDate;
      el.setAttribute("data-date", mdate);
      el.textContent = [ov.area || "", mdate].filter(Boolean).join(" · ");
    } else if (kind === "story") {
      remember(el);
      var lim = parseInt(el.getAttribute("data-limit") || "0", 10) || 0;
      var paras = list(ov.story);
      if (lim > 0) paras = paras.slice(0, lim);
      el.innerHTML = "";
      paras.forEach(function (t) {
        var p = document.createElement("p");
        p.textContent = t;
        el.appendChild(p);
      });
      el.hidden = paras.length === 0;
    } else if (kind === "tags") {
      remember(el);
      var tags = list(ov.tags);
      el.innerHTML = "";
      tags.forEach(function (t) {
        var s = document.createElement("span");
        s.className = "tag";
        s.textContent = t;
        el.appendChild(s);
      });
      el.hidden = tags.length === 0;
    }
  }

  function overrideTokens(ov) {
    if (!ov) return "";
    var caps = ov.captions || {};
    return [ov.name, ov.area, ov.summary, ov.tagline, ov.date, list(ov.story).join(" "),
            list(ov.tags).join(" "), Object.keys(caps).map(function (k) { return caps[k]; }).join(" ")]
      .join(" ").toLowerCase();
  }

  function applyCardSearch() {
    var cards = document.querySelectorAll(".project-card[data-project]");
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (!card.hasAttribute("data-orig-search")) {
        card.setAttribute("data-orig-search", card.getAttribute("data-search") || "");
      }
      var orig = card.getAttribute("data-orig-search") || "";
      var ov = overrides[card.getAttribute("data-project")];
      card.setAttribute("data-search", ov ? (orig + " " + overrideTokens(ov)) : orig);
    }
  }

  function applyAll() {
    var nodes = document.querySelectorAll("[data-to]");
    for (var i = 0; i < nodes.length; i++) applyEl(nodes[i]);
    applyCardSearch();
    for (var j = 0; j < listeners.length; j++) {
      try { listeners[j](overrides); } catch (e) {}
    }
  }

  function apiUrl() {
    return api + (api.indexOf("?") >= 0 ? "&" : "?") + "action=text_overrides&t=" + Date.now();
  }

  function loadJsonp() {
    return new Promise(function (resolve, reject) {
      if (!api) { reject(new Error("no_api")); return; }
      var cb = "__euratchaText" + Date.now() + Math.floor(Math.random() * 1000);
      var s = document.createElement("script");
      var timer = setTimeout(function () { cleanup(); reject(new Error("timeout")); }, 12000);
      function cleanup() {
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (s.parentNode) s.parentNode.removeChild(s);
      }
      window[cb] = function (data) { cleanup(); resolve(data); };
      s.onerror = function () { cleanup(); reject(new Error("network")); };
      s.src = apiUrl() + "&callback=" + cb;
      document.body.appendChild(s);
    });
  }

  function loadFetch() {
    if (!api || typeof fetch !== "function") return Promise.reject(new Error("no_api"));
    var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = null;
    if (ctrl) timer = setTimeout(function () { ctrl.abort(); }, 9000);
    return fetch(apiUrl(), { method: "GET", redirect: "follow", cache: "no-store", signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error("http");
        return res.json();
      }, function (err) {
        if (timer) clearTimeout(timer);
        throw err;
      });
  }

  function refresh() {
    return loadFetch().catch(function () { return loadJsonp(); }).then(function (data) {
      if (data && data.ok && data.overrides && typeof data.overrides === "object") {
        overrides = data.overrides;
        loaded = true;
        writeCache(overrides);
        applyAll();
      }
    }).catch(function () { /* 실패해도 캐시·원문 그대로 */ });
  }

  function setOverride(slug, ov) {
    if (!slug) return;
    if (ov) overrides[slug] = ov;
    else delete overrides[slug];
    writeCache(overrides);
    applyAll();
  }

  function clearOverride(slug) {
    if (!slug) return;
    delete overrides[slug];
    writeCache(overrides);
    applyAll();
  }

  window.EuratchaText = {
    get: function (slug) { return (slug && overrides[slug]) ? overrides[slug] : null; },
    all: function () { return overrides; },
    isLoaded: function () { return loaded; },
    onChange: function (fn) {
      if (typeof fn !== "function") return;
      listeners.push(fn);
      try { fn(overrides); } catch (e) {}
    },
    refresh: refresh,
    // 현장 페이지 인라인 편집에서 저장/되돌리기 직후 화면과 캐시를 바로 갱신한다.
    setOverride: setOverride,
    clearOverride: clearOverride,
    reapply: applyAll
  };

  // 같은 브라우저의 다른 탭(관리자)에서 저장/되돌리기를 하면 바로 반영
  window.addEventListener("storage", function (e) {
    if (e.key !== KEY) return;
    try {
      var c = JSON.parse(e.newValue || "null");
      if (c && c.overrides && typeof c.overrides === "object") {
        overrides = c.overrides;
        applyAll();
      }
    } catch (err) {}
  });

  applyAll();
  refresh();
})();
