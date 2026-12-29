/* 현장 페이지 인라인 글 수정 — 큰 사진을 보면서 그 자리에서 문구를 고친다.
 *  - /works/<slug>/ : 사진·문구 옆의 '✏️ 글 수정' → (비밀번호 확인) → 편집 모드
 *  - ?edit=1        : 편집 모드로 바로 열기(이미 연 탭이면 즉시, 아니면 비밀번호 창)
 *  - /works/        : 이미 연 탭에서만 카드마다 '✏️ 글 수정' 링크 표시
 *  - 비밀번호는 sessionStorage(탭을 닫으면 지워짐)에만 둔다. localStorage·소스에는 없다.
 *  - 저장/되돌리기는 기존 Apps Script(kind:'text_edit')를 그대로 쓴다. */
(function () {
  "use strict";
  var PW_KEY = "euratcha_admin_pw"; // sessionStorage 전용
  var body = document.body;
  var slug = body.getAttribute("data-project") || "";
  var metaTag = document.querySelector('meta[name="euratcha-api"]');
  var api = metaTag ? (metaTag.getAttribute("content") || "") : "";
  var ET = window.EuratchaText || null;

  function readPw() {
    try {
      var v = sessionStorage.getItem(PW_KEY) || "";
      return /^\d{4}$/.test(v) ? v : "";
    } catch (e) { return ""; }
  }
  function savePw(v) { try { sessionStorage.setItem(PW_KEY, v); } catch (e) {} }
  function clearPw() { try { sessionStorage.removeItem(PW_KEY); } catch (e) {} }

  function jsonp(url) {
    return new Promise(function (resolve, reject) {
      var cb = "__euratchaIe" + Date.now() + Math.floor(Math.random() * 1000);
      var s = document.createElement("script");
      var timer = setTimeout(function () { cleanup(); reject(new Error("timeout")); }, 12000);
      function cleanup() {
        clearTimeout(timer);
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (s.parentNode) s.parentNode.removeChild(s);
      }
      window[cb] = function (d) { cleanup(); resolve(d); };
      s.onerror = function () { cleanup(); reject(new Error("network")); };
      s.src = url + (url.indexOf("?") >= 0 ? "&" : "?") + "callback=" + cb;
      document.body.appendChild(s);
    });
  }

  function apiGet(extra) {
    if (!api) return Promise.reject(new Error("no_api"));
    var url = api + (api.indexOf("?") >= 0 ? "&" : "?") + extra;
    if (typeof fetch !== "function") return jsonp(url);
    return fetch(url, { method: "GET", redirect: "follow", cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); })
      .catch(function () { return jsonp(url); });
  }

  function checkPw(pw) {
    return apiGet("action=check_pw&pw=" + encodeURIComponent(pw) + "&t=" + Date.now())
      .then(function (d) { return !!(d && d.ok); });
  }

  function apiPost(payload, timeoutMs) {
    if (!api) return Promise.reject(new Error("연결 정보가 없습니다."));
    var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timedOut = false;
    var timer = ctrl ? setTimeout(function () { timedOut = true; ctrl.abort(); }, timeoutMs || 45000) : null;
    return fetch(api, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow",
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.text().then(function (text) {
        var data = null;
        try { data = JSON.parse(text); } catch (e) {}
        if (!data) throw new Error("서버가 이상한 응답을 보냈습니다. 잠시 후 다시 시도해 주세요.");
        if (!data.ok) throw new Error(data.error || "저장하지 못했습니다.");
        return data;
      });
    }, function () {
      if (timer) clearTimeout(timer);
      throw new Error(timedOut || (ctrl && ctrl.signal && ctrl.signal.aborted)
        ? "시간이 너무 오래 걸려 멈췄습니다. 다시 시도해 주세요."
        : "인터넷 연결이 끊겼거나 저장하지 못했습니다.");
    });
  }

  /* ---------------------------------------------------------- 시공사례 목록(/works/) */
  function setupWorksLinks() {
    if (!readPw()) return;
    var cards = document.querySelectorAll(".project-card[data-project]");
    Array.prototype.forEach.call(cards, function (card) {
      if (card.querySelector(".ed-card-edit")) return;
      var link = document.createElement("button");
      link.type = "button";
      link.className = "ed-card-edit";
      link.textContent = "✏️ 글 수정";
      link.setAttribute("aria-label", "이 현장 글 수정 (큰 사진 보면서)");
      link.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        var href = card.getAttribute("href") || "";
        location.href = href + (href.indexOf("?") >= 0 ? "&" : "?") + "edit=1";
      });
      var bodyEl = card.querySelector(".body");
      if (bodyEl) bodyEl.appendChild(link);
    });
  }

  if (!slug) {
    setupWorksLinks();
    return;
  }

  /* ---------------------------------------------------------- 현장 페이지(/works/<slug>/) */
  var bar = document.getElementById("ie-bar");
  var barName = document.getElementById("ie-bar-name");
  var saveBtn = document.getElementById("ie-save");
  var resetBtn = document.getElementById("ie-reset");
  var exitBtn = document.getElementById("ie-exit");
  var toastEl = document.getElementById("ie-toast");
  var modal = document.getElementById("ie-modal");
  var pwForm = document.getElementById("ie-pw-form");
  var pwInput = document.getElementById("ie-pw");
  var pwMsg = document.getElementById("ie-modal-msg");
  var pwSubmit = document.getElementById("ie-pw-submit");
  var pwCancel = document.getElementById("ie-pw-cancel");
  var openBtn = document.getElementById("ie-open");
  var lb = document.getElementById("project-lb");
  var lbEdit = document.getElementById("plb-edit");
  var lbInput = document.getElementById("plb-caption-input");

  var editing = false;
  var entering = false;
  var busy = false;
  var stateChanged = false; // 이번 편집에서 저장/되돌리기를 했는지
  var savedOverride = null;
  var orig = null;
  var origPromise = null;
  var edits = null;
  var snapshot = "";
  var builtNodes = [];
  var hiddenEls = [];
  var captionInputs = [];
  var fieldEls = {};
  var bigImgs = [];
  var toastTimer = null;

  function belongs(el) {
    var s = el.getAttribute("data-slug");
    if (s) return s === slug;
    var host = el.closest ? el.closest("[data-project]") : null;
    return !host || host.getAttribute("data-project") === slug;
  }

  function loadOrig() {
    if (orig) return Promise.resolve(orig);
    if (origPromise) return origPromise;
    var url = body.getAttribute("data-ie-meta") || "";
    origPromise = fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error("meta");
      return r.json();
    }).then(function (d) {
      var list = (d && d.projects) || [];
      var p = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].slug === slug) { p = list[i]; break; }
      }
      if (!p) throw new Error("no_project");
      var caps = {};
      (p.photos || []).forEach(function (ph) { if (ph && ph.id) caps[ph.id] = ph.caption || ""; });
      orig = {
        name: p.name || "",
        area: p.region || "",
        tagline: p.tagline || "",
        summary: p.summary || "",
        story: Array.isArray(p.story) ? p.story.slice() : [],
        tags: Array.isArray(p.tags) ? p.tags.slice() : [],
        date: p.date || "",
        captions: caps
      };
      return orig;
    }).catch(function (err) { origPromise = null; throw err; });
    return origPromise;
  }

  function collectCaptionIds() {
    var ids = [];
    function add(id) { if (id && ids.indexOf(id) < 0) ids.push(id); }
    Object.keys(orig.captions).forEach(add);
    if (savedOverride && savedOverride.captions) Object.keys(savedOverride.captions).forEach(add);
    var nodes = document.querySelectorAll("[data-to='caption'][data-photo-id]");
    Array.prototype.forEach.call(nodes, function (el) {
      if (!belongs(el)) return;
      add(el.getAttribute("data-photo-id"));
    });
    return ids;
  }

  function captionValue(id) {
    if (savedOverride && savedOverride.captions && typeof savedOverride.captions[id] === "string" && savedOverride.captions[id]) {
      return savedOverride.captions[id];
    }
    return orig.captions[id] || "";
  }

  function valuesFromSaved() {
    var ov = savedOverride;
    var v = {
      name: (ov && ov.name) ? ov.name : orig.name,
      area: ov ? (ov.area || "") : orig.area,
      tagline: ov ? (ov.tagline || "") : orig.tagline,
      summary: ov ? (ov.summary || "") : orig.summary,
      story: (ov ? (Array.isArray(ov.story) ? ov.story : []) : orig.story).join("\n\n"),
      tags: (ov ? (Array.isArray(ov.tags) ? ov.tags : []) : orig.tags).join(" "),
      date: (ov && ov.date) ? ov.date : orig.date,
      captions: {}
    };
    var ids = collectCaptionIds();
    for (var i = 0; i < ids.length; i++) v.captions[ids[i]] = captionValue(ids[i]);
    return v;
  }

  function valuesFromOrig() {
    var v = {
      name: orig.name,
      area: orig.area,
      tagline: orig.tagline,
      summary: orig.summary,
      story: orig.story.join("\n\n"),
      tags: orig.tags.join(" "),
      date: orig.date || "",
      captions: {}
    };
    var ids = collectCaptionIds();
    for (var i = 0; i < ids.length; i++) v.captions[ids[i]] = orig.captions[ids[i]] || "";
    return v;
  }

  function snapshotNow() {
    if (!edits) return "";
    var caps = {};
    Object.keys(edits.captions).sort().forEach(function (k) { caps[k] = edits.captions[k]; });
    return JSON.stringify({
      name: edits.name, area: edits.area, tagline: edits.tagline, summary: edits.summary,
      story: edits.story, tags: edits.tags, date: edits.date, captions: caps
    });
  }

  function isDirty() { return editing && snapshotNow() !== snapshot; }

  function updateDirtyCue() {
    if (saveBtn) saveBtn.classList.toggle("has-changes", isDirty());
  }

  function markChanged() { updateDirtyCue(); }

  function register(node) { builtNodes.push(node); }

  function hideEl(el) {
    if (el.classList.contains("ie-hidden")) return;
    el.classList.add("ie-hidden");
    hiddenEls.push(el);
  }

  function makeField(labelText, id, tag, cls, value, placeholder, maxLength, rows) {
    var wrap = document.createElement("div");
    wrap.className = "ie-field";
    var lab = document.createElement("label");
    lab.className = "ie-field-label";
    lab.setAttribute("for", id);
    lab.textContent = labelText;
    var ctl = document.createElement(tag);
    ctl.id = id;
    ctl.className = (tag === "textarea" ? "ie-textarea " : "ie-input ") + cls;
    if (tag === "textarea") ctl.rows = rows || 3;
    if (maxLength) ctl.maxLength = maxLength;
    if (tag === "input") ctl.autocomplete = "off";
    ctl.value = value || "";
    ctl.placeholder = placeholder || "";
    wrap.appendChild(lab);
    wrap.appendChild(ctl);
    return { wrap: wrap, ctl: ctl };
  }

  function liveName() {
    var v = edits.name;
    var nodes = document.querySelectorAll("[data-to='name']");
    Array.prototype.forEach.call(nodes, function (el) {
      if (!belongs(el)) return;
      if (el === fieldEls.name) return;
      if (el.tagName === "INPUT") return;
      el.textContent = v;
    });
    if (barName) barName.textContent = v || orig.name;
  }

  function liveArea() {
    var v = edits.area;
    var nodes = document.querySelectorAll("[data-to='area']");
    Array.prototype.forEach.call(nodes, function (el) {
      if (!belongs(el)) return;
      if (el === fieldEls.area) return;
      if (el.tagName === "INPUT") return;
      if (el.classList.contains("ie-inline-tag") || el.closest(".ie-inline-tag")) return;
      el.textContent = v;
    });
    var rows = document.querySelectorAll("[data-to='area-row']");
    Array.prototype.forEach.call(rows, function (row) {
      if (!belongs(row)) return;
      row.hidden = !String(v || "").trim();
    });
  }

  function buildCaptions() {
    var nodes = document.querySelectorAll("[data-to='caption'][data-photo-id]");
    Array.prototype.forEach.call(nodes, function (el) {
      if (!belongs(el)) return;
      var pid = el.getAttribute("data-photo-id");
      if (!pid) return;
      var variant = "block";
      var parent = el.parentNode;
      if (el.classList.contains("photo-tile-cap")) variant = "tile";
      else if (el.tagName === "FIGCAPTION") variant = "block";
      else if (parent && parent.tagName === "FIGCAPTION") variant = "cover";

      var inp = document.createElement("input");
      inp.type = "text";
      inp.className = "ie-cap-input ie-cap-" + variant;
      inp.maxLength = 200;
      inp.autocomplete = "off";
      inp.value = edits.captions[pid] || "";
      var oc = orig.captions[pid] || "";
      inp.placeholder = oc ? ("원래 설명: " + oc) : "사진 설명을 적어 주세요";
      inp.setAttribute("aria-label", "사진 설명 (" + pid + ")");
      inp.setAttribute("data-photo-id", pid);
      inp.addEventListener("input", function () { setCaption(pid, inp.value, inp); });
      inp.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); });
      inp.addEventListener("mousedown", function (e) { e.stopPropagation(); });
      inp.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
      inp.addEventListener("touchend", function (e) { e.stopPropagation(); }, { passive: true });

      if (variant === "cover") {
        parent.appendChild(inp);
      } else {
        el.parentNode.insertBefore(inp, el.nextSibling);
      }
      hideEl(el);
      register(inp);
      captionInputs.push({ id: pid, el: inp });
    });
  }

  function setCaption(id, value, source) {
    if (!edits || !id) return;
    edits.captions[id] = value;
    for (var i = 0; i < captionInputs.length; i++) {
      var c = captionInputs[i];
      if (c.id === id && c.el !== source && c.el.value !== value) c.el.value = value;
    }
    if (lbInput && lbInput !== source && lbInput.getAttribute("data-photo-id") === id && lbInput.value !== value) {
      lbInput.value = value;
    }
    var tiles = document.querySelectorAll(".photo-tile[data-photo-id='" + id + "']");
    Array.prototype.forEach.call(tiles, function (t) { t.setAttribute("data-caption", value); });
    markChanged();
  }

  function enlargeGallery() {
    var tiles = document.querySelectorAll("#project-photos .photo-tile[data-lb]");
    Array.prototype.forEach.call(tiles, function (tile) {
      var srcEl = tile.querySelector("picture source");
      var img = tile.querySelector("picture img");
      if (!img) return;
      bigImgs.push({
        source: srcEl, img: img,
        sourceSrcset: srcEl ? srcEl.getAttribute("srcset") : null,
        imgSrc: img.getAttribute("src")
      });
      if (srcEl && tile.dataset.webp) srcEl.setAttribute("srcset", tile.dataset.webp);
      if (tile.dataset.jpg) img.setAttribute("src", tile.dataset.jpg);
    });
  }

  function restoreGallery() {
    bigImgs.forEach(function (r) {
      if (r.source && r.sourceSrcset !== null) r.source.setAttribute("srcset", r.sourceSrcset);
      if (r.img && r.imgSrc !== null) r.img.setAttribute("src", r.imgSrc);
    });
    bigImgs = [];
  }

  function lightboxPaint(tile) {
    if (!lbEdit || !lbInput) return;
    if (!editing || !edits) {
      lbEdit.hidden = true;
      if (lb) lb.classList.remove("ie-lb-editing");
      return;
    }
    var pid = tile ? (tile.getAttribute("data-photo-id") || "") : "";
    if (!pid) { lbEdit.hidden = true; return; }
    lbEdit.hidden = false;
    if (lb) lb.classList.add("ie-lb-editing");
    lbInput.setAttribute("data-photo-id", pid);
    lbInput.value = edits.captions[pid] || "";
    var oc = orig.captions[pid] || "";
    lbInput.placeholder = oc ? ("원래 설명: " + oc) : "사진 설명을 적어 주세요";
  }

  window.EuratchaInlineEdit = { lightboxPaint: lightboxPaint };

  function writeInputs() {
    if (fieldEls.name) fieldEls.name.value = edits.name;
    if (fieldEls.area) fieldEls.area.value = edits.area;
    if (fieldEls.tagline) fieldEls.tagline.value = edits.tagline;
    if (fieldEls.summary) fieldEls.summary.value = edits.summary;
    if (fieldEls.story) fieldEls.story.value = edits.story;
    if (fieldEls.tags) fieldEls.tags.value = edits.tags;
    if (fieldEls.date) fieldEls.date.value = edits.date;
    for (var i = 0; i < captionInputs.length; i++) {
      var c = captionInputs[i];
      c.el.value = edits.captions[c.id] || "";
    }
    if (lbInput && lbInput.getAttribute("data-photo-id")) {
      lbInput.value = edits.captions[lbInput.getAttribute("data-photo-id")] || "";
    }
    if (barName) barName.textContent = edits.name || orig.name;
  }

  function applyOverrideToInputs(ov) {
    edits = {
      name: ov.name || orig.name,
      area: ov.area || "",
      tagline: ov.tagline || "",
      summary: ov.summary || "",
      story: (Array.isArray(ov.story) ? ov.story : []).join("\n\n"),
      tags: (Array.isArray(ov.tags) ? ov.tags : []).join(" "),
      date: (ov && ov.date) ? ov.date : orig.date,
      captions: {}
    };
    var ids = collectCaptionIds();
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      edits.captions[id] = (ov.captions && ov.captions[id]) ? ov.captions[id] : (orig.captions[id] || "");
    }
    writeInputs();
    snapshot = snapshotNow();
    updateDirtyCue();
  }

  function build() {
    builtNodes = [];
    hiddenEls = [];
    captionInputs = [];
    fieldEls = {};
    bigImgs = [];
    edits = valuesFromSaved();

    var h1 = document.querySelector("h1[data-to='name']");
    if (h1 && belongs(h1)) {
      var nf = makeField("상호", "ie-f-name", "input", "ie-name", edits.name, orig.name, 60);
      nf.ctl.addEventListener("input", function () {
        edits.name = nf.ctl.value;
        liveName();
        markChanged();
      });
      h1.parentNode.insertBefore(nf.wrap, h1);
      hideEl(h1);
      register(nf.wrap);
      fieldEls.name = nf.ctl;
    }

    var areaTag = document.querySelector(".project-badges [data-to='area']");
    if (areaTag && belongs(areaTag)) {
      var tw = document.createElement("label");
      tw.className = "ie-inline-tag";
      tw.setAttribute("for", "ie-f-area");
      var tlb = document.createElement("span");
      tlb.textContent = "지역";
      tw.appendChild(tlb);
      var areaInp = document.createElement("input");
      areaInp.type = "text";
      areaInp.id = "ie-f-area";
      areaInp.className = "ie-input ie-area";
      areaInp.maxLength = 60;
      areaInp.autocomplete = "off";
      areaInp.value = edits.area;
      areaInp.placeholder = "예) 인천 서구";
      areaInp.setAttribute("aria-label", "지역");
      areaInp.addEventListener("input", function () {
        edits.area = areaInp.value;
        liveArea();
        markChanged();
      });
      tw.appendChild(areaInp);
      areaTag.parentNode.insertBefore(tw, areaTag);
      hideEl(areaTag);
      register(tw);
      fieldEls.area = areaInp;
    }

    var tagEl = document.querySelector("[data-to='tagline']");
    if (tagEl && belongs(tagEl)) {
      var tf = makeField("한 줄 요약 (제목 아래 큰 문구)", "ie-f-tagline", "input", "ie-tagline", edits.tagline, orig.tagline, 120);
      tf.ctl.addEventListener("input", function () { edits.tagline = tf.ctl.value; markChanged(); });
      tagEl.parentNode.insertBefore(tf.wrap, tagEl);
      hideEl(tagEl);
      register(tf.wrap);
      fieldEls.tagline = tf.ctl;
    }

    var anchorAfter = tagEl && tagEl.parentNode ? tagEl : (h1 && h1.parentNode ? h1 : null);
    if (anchorAfter && anchorAfter.parentNode) {
      var sf = makeField("목록 설명 (시공사례 목록 카드에 보이는 문구)", "ie-f-summary", "textarea", "ie-summary", edits.summary, orig.summary, 300, 2);
      sf.ctl.addEventListener("input", function () { edits.summary = sf.ctl.value; markChanged(); });
      anchorAfter.parentNode.insertBefore(sf.wrap, anchorAfter.nextSibling);
      register(sf.wrap);
      fieldEls.summary = sf.ctl;
    }

    // 시공 시기 — 현장 정보 위에 큰 입력칸을 하나 더 둔다(비우면 사진 올린 달 자동값).
    var factsEl = document.querySelector(".project-info .detail-facts");
    var dateRowEl = document.querySelector("[data-date-row]");
    if (factsEl && belongs(factsEl)) {
      var dplaceholder = orig.date ? ("원래 자동값: " + orig.date) : "예) 2026.11";
      var df = makeField("시공 시기 (예: 2026.11 또는 2026년 11월 · 비워 두면 사진 올린 달로 자동 표시)", "ie-f-date", "input", "ie-date", edits.date, dplaceholder, 20);
      df.ctl.addEventListener("input", function () {
        edits.date = df.ctl.value;
        markChanged();
      });
      factsEl.parentNode.insertBefore(df.wrap, factsEl);
      if (dateRowEl) hideEl(dateRowEl);
      register(df.wrap);
      fieldEls.date = df.ctl;
    }

    var storyEl = document.querySelector("[data-to='story']");
    if (storyEl && belongs(storyEl)) {
      var stf = makeField("본문 설명 (문단과 문단 사이는 빈 줄)", "ie-f-story", "textarea", "ie-story", edits.story, orig.story.join("\n\n"), 0, 8);
      stf.ctl.addEventListener("input", function () { edits.story = stf.ctl.value; markChanged(); });
      storyEl.parentNode.insertBefore(stf.wrap, storyEl);
      hideEl(storyEl);
      register(stf.wrap);
      fieldEls.story = stf.ctl;
    }

    var tagsEl = document.querySelector("[data-to='tags']");
    if (tagsEl && belongs(tagsEl)) {
      var gtf = makeField("태그 (공백 또는 쉼표로 구분)", "ie-f-tags", "input", "ie-tags", edits.tags, orig.tags.join(" "), 400);
      gtf.ctl.addEventListener("input", function () { edits.tags = gtf.ctl.value; markChanged(); });
      tagsEl.parentNode.insertBefore(gtf.wrap, tagsEl);
      hideEl(tagsEl);
      register(gtf.wrap);
      fieldEls.tags = gtf.ctl;
    }

    buildCaptions();
    enlargeGallery();

    document.body.classList.add("ie-editing");
    if (bar) bar.hidden = false;
    if (barName) barName.textContent = edits.name || orig.name;
    if (resetBtn) { resetBtn.hidden = !savedOverride; resetBtn.disabled = false; resetBtn.textContent = "원래 글로 되돌리기"; }
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "저장하기"; }
    if (exitBtn) exitBtn.disabled = false;
    if (openBtn) openBtn.hidden = true;
    if (toastEl) toastEl.hidden = true;
    editing = true;
    stateChanged = false;
    snapshot = snapshotNow();
    updateDirtyCue();
  }

  function teardown() {
    for (var i = 0; i < builtNodes.length; i++) {
      var n = builtNodes[i];
      if (n.parentNode) n.parentNode.removeChild(n);
    }
    builtNodes = [];
    for (var j = 0; j < hiddenEls.length; j++) hiddenEls[j].classList.remove("ie-hidden");
    hiddenEls = [];
    restoreGallery();
    captionInputs = [];
    fieldEls = {};
    if (lb) lb.classList.remove("ie-lb-editing");
    if (lbEdit) lbEdit.hidden = true;
    if (lbInput) { lbInput.value = ""; lbInput.removeAttribute("data-photo-id"); }
    if (bar) bar.hidden = true;
    if (toastEl) toastEl.hidden = true;
    document.body.classList.remove("ie-editing");
    if (openBtn) openBtn.hidden = false;
    editing = false;
    busy = false;
    edits = null;
    if (ET && typeof ET.reapply === "function") ET.reapply();
    cleanEditParam();
  }

  function cleanEditParam() {
    try {
      var u = new URL(location.href);
      if (!u.searchParams.has("edit")) return;
      u.searchParams.delete("edit");
      history.replaceState(null, "", u.pathname + (u.search || "") + (u.hash || ""));
    } catch (e) {}
  }

  function showToast(text, kind) {
    if (!toastEl) return;
    toastEl.textContent = text;
    toastEl.className = "ie-toast" + (kind === "err" ? " err" : (kind === "info" ? " info" : ""));
    toastEl.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { if (toastEl) toastEl.hidden = true; }, kind === "err" ? 6500 : 4500);
  }

  function collectCaptionsPayload() {
    var out = {};
    var ids = collectCaptionIds();
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i];
      var val = String(edits.captions[id] === undefined || edits.captions[id] === null ? "" : edits.captions[id]).trim();
      var origVal = String(orig.captions[id] || "").trim();
      var had = !!(savedOverride && savedOverride.captions && Object.prototype.hasOwnProperty.call(savedOverride.captions, id));
      if (!val) continue; // 빈 값은 저장본에서 빼 원래 설명으로 돌아가게 한다
      if (val !== origVal || had) out[id] = val;
    }
    return out;
  }

  function storyArray(text) {
    var parts = String(text || "").split(/\n\s*\n/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i].replace(/\s*\n\s*/g, " ").trim();
      if (s) out.push(s);
    }
    return out;
  }

  function splitTags(text) {
    var parts = String(text || "").split(/[,\s]+/);
    var seen = {}, out = [];
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i].trim();
      if (t && !seen[t]) { seen[t] = true; out.push(t); }
    }
    return out;
  }

  function setBusy(on) {
    if (saveBtn) { saveBtn.disabled = on; saveBtn.textContent = on ? "저장하는 중…" : "저장하기"; }
    if (resetBtn) resetBtn.disabled = on;
    if (exitBtn) exitBtn.disabled = on;
  }

  function doSave() {
    if (!editing || busy) return;
    var pw = readPw();
    if (!pw) { showModal(); return; }
    var name = String(edits.name || "").trim();
    if (!name) {
      showToast("상호를 적어 주세요.", "err");
      if (fieldEls.name) fieldEls.name.focus();
      return;
    }
    if (!isDirty()) { showToast("바뀐 내용이 없습니다.", "info"); return; }
    busy = true;
    setBusy(true);
    var payload = {
      kind: "text_edit", action: "save", pw: pw, slug: slug,
      name: name,
      area: String(edits.area || "").trim(),
      tagline: String(edits.tagline || "").trim(),
      summary: String(edits.summary || "").trim(),
      story: String(edits.story || ""),
      tags: String(edits.tags || ""),
      date: String(edits.date || "").trim(),
      captions: collectCaptionsPayload()
    };
    apiPost(payload, 45000).then(function (data) {
      busy = false;
      setBusy(false);
      var ov = (data && data.override) ? data.override : {
        name: payload.name, area: payload.area, tagline: payload.tagline, summary: payload.summary,
        story: storyArray(payload.story), tags: splitTags(payload.tags), captions: payload.captions,
        date: payload.date,
        updatedAt: (data && data.updatedAt) || ""
      };
      savedOverride = ov;
      stateChanged = true;
      if (ET) {
        if (typeof ET.setOverride === "function") ET.setOverride(slug, ov);
        else if (typeof ET.refresh === "function") ET.refresh();
      }
      applyOverrideToInputs(ov);
      if (resetBtn) resetBtn.hidden = false;
      showToast("저장 완료! 홈페이지에 바로 반영됐습니다.", "ok");
    }).catch(function (err) {
      busy = false;
      setBusy(false);
      var msg = (err && err.message) ? err.message : "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.";
      if (String(msg).indexOf("비밀번호") >= 0) clearPw();
      showToast("저장하지 못했습니다: " + msg, "err");
    });
  }

  function doReset() {
    if (!editing || busy) return;
    var pw = readPw();
    if (!pw) { showModal(); return; }
    var nm = String(edits.name || orig.name || "").trim();
    if (!window.confirm("‘" + nm + "’ 현장의 글을 원래 글로 되돌릴까요?\n수정한 상호·지역·시공 시기·요약·본문·사진 설명이 모두 처음 내용으로 돌아갑니다.")) return;
    busy = true;
    if (saveBtn) saveBtn.disabled = true;
    if (resetBtn) { resetBtn.disabled = true; resetBtn.textContent = "되돌리는 중…"; }
    if (exitBtn) exitBtn.disabled = true;
    apiPost({ kind: "text_edit", action: "reset", pw: pw, slug: slug }, 45000).then(function () {
      busy = false;
      savedOverride = null;
      stateChanged = true;
      if (ET && typeof ET.clearOverride === "function") ET.clearOverride(slug);
      edits = valuesFromOrig();
      writeInputs();
      if (resetBtn) { resetBtn.hidden = true; resetBtn.disabled = false; resetBtn.textContent = "원래 글로 되돌리기"; }
      if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = "저장하기"; }
      if (exitBtn) exitBtn.disabled = false;
      snapshot = snapshotNow();
      updateDirtyCue();
      showToast("원래 글로 되돌렸습니다.", "ok");
    }).catch(function (err) {
      busy = false;
      if (saveBtn) saveBtn.disabled = false;
      if (resetBtn) { resetBtn.disabled = false; resetBtn.textContent = "원래 글로 되돌리기"; }
      if (exitBtn) exitBtn.disabled = false;
      var msg = (err && err.message) ? err.message : "되돌리지 못했습니다. 잠시 후 다시 시도해 주세요.";
      if (String(msg).indexOf("비밀번호") >= 0) clearPw();
      showToast("되돌리지 못했습니다: " + msg, "err");
    });
  }

  function doExit() {
    if (!editing || busy) return;
    var dirty = isDirty();
    if (dirty) {
      if (!window.confirm("저장하지 않은 수정 내용이 있습니다.\n저장하지 않고 편집을 끝낼까요?")) return;
    }
    // 저장·되돌리기·버리기가 있었으면 화면을 한 번 새로 불러와 깨끗한 상태로 돌아간다.
    if (dirty || stateChanged) {
      cleanEditParam();
      location.reload();
      return;
    }
    teardown();
  }

  function showModal() {
    if (!modal) return;
    modal.hidden = false;
    if (pwMsg) pwMsg.textContent = "";
    if (pwSubmit) { pwSubmit.disabled = false; pwSubmit.textContent = "확인"; }
    if (pwInput) {
      pwInput.value = "";
      setTimeout(function () { try { pwInput.focus(); } catch (e) {} }, 30);
    }
  }

  function hideModal() { if (modal) modal.hidden = true; }

  function enterEdit(pw) {
    if (editing || entering) return;
    if (!ET) {
      showToast("글 수정 기능을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.", "err");
      return;
    }
    entering = true;
    var refresh = (typeof ET.refresh === "function") ? ET.refresh().catch(function () {}) : Promise.resolve();
    Promise.all([loadOrig(), refresh]).then(function () {
      entering = false;
      savedOverride = ET.get(slug);
      build();
    }).catch(function () {
      entering = false;
      showToast("현장 원문을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.", "err");
    });
  }

  /* ---------------------------------------------------------- 이벤트 연결 */
  // 관리자로 한 번 열어 둔 탭(sessionStorage)에서만 버튼이 보인다 — 손님에게는 안 보임.
  if (openBtn && readPw()) openBtn.hidden = false;
  if (openBtn) {
    openBtn.addEventListener("click", function () {
      var pw = readPw();
      if (pw) {
        checkPw(pw).then(function (ok) {
          if (ok) enterEdit(pw);
          else { clearPw(); showModal(); }
        }).catch(function () { showModal(); });
      } else {
        showModal();
      }
    });
  }

  if (pwInput) {
    pwInput.addEventListener("input", function () {
      pwInput.value = pwInput.value.replace(/\D/g, "").slice(0, 4);
    });
  }

  if (pwForm) {
    pwForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var pw = (pwInput.value || "").trim();
      if (!/^\d{4}$/.test(pw)) {
        pwMsg.textContent = "비밀번호 4자리 숫자를 넣어 주세요.";
        pwInput.focus();
        return;
      }
      pwMsg.textContent = "";
      pwSubmit.disabled = true;
      pwSubmit.textContent = "확인 중…";
      checkPw(pw).then(function (ok) {
        pwSubmit.disabled = false;
        pwSubmit.textContent = "확인";
        if (ok) {
          savePw(pw);
          hideModal();
          enterEdit(pw);
        } else {
          pwMsg.textContent = "비밀번호가 맞지 않습니다. 다시 넣어 주세요.";
          pwInput.value = "";
          pwInput.focus();
        }
      }).catch(function () {
        pwSubmit.disabled = false;
        pwSubmit.textContent = "확인";
        pwMsg.textContent = "확인하지 못했습니다. 인터넷 연결을 확인하시고 다시 시도해 주세요.";
      });
    });
  }
  if (pwCancel) pwCancel.addEventListener("click", hideModal);
  if (modal) modal.addEventListener("click", function (e) { if (e.target === modal) hideModal(); });

  if (saveBtn) saveBtn.addEventListener("click", doSave);
  if (resetBtn) resetBtn.addEventListener("click", doReset);
  if (exitBtn) exitBtn.addEventListener("click", doExit);

  if (lbInput) {
    lbInput.addEventListener("input", function () {
      var pid = lbInput.getAttribute("data-photo-id") || "";
      if (!editing || !pid) return;
      setCaption(pid, lbInput.value, lbInput);
    });
    lbInput.addEventListener("click", function (e) { e.stopPropagation(); });
    lbInput.addEventListener("touchstart", function (e) { e.stopPropagation(); }, { passive: true });
    lbInput.addEventListener("touchend", function (e) { e.stopPropagation(); }, { passive: true });
  }

  // ?edit=1 이면 바로 편집 모드(이미 연 탭) 또는 비밀번호 창
  var params = new URLSearchParams(location.search);
  if (params.get("edit") === "1") {
    var stored = readPw();
    if (stored) {
      checkPw(stored).then(function (ok) {
        if (ok) enterEdit(stored);
        else { clearPw(); showModal(); }
      }).catch(function () { showModal(); });
    } else {
      showModal();
    }
  }
})();
