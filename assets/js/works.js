/* 시공사례 목록 — 업종 타일 · 시공항목 칩 · 검색 · 현장별/사진별 탭 · 라이트박스 */
(function () {
  "use strict";
  var results = document.getElementById("results");
  var projGrid = document.getElementById("project-grid");
  if (!results || !projGrid) return;
  var ET = window.EuratchaText || null;

  /* 관리자 '시공사례 글 수정'(시트 저장본)이 있으면 화면에 그 문구를 쓴다 */
  function photoView(p) {
    var ov = ET ? ET.get(p.slug) : null;
    if (!ov) {
      return { store: p.store, caption: p.caption, story: (p.story || []), tags: (p.tags || []) };
    }
    var caps = ov.captions || {};
    return {
      store: ov.name || p.store,
      caption: caps[p.id] || p.caption,
      story: Array.isArray(ov.story) ? ov.story : (p.story || []),
      tags: Array.isArray(ov.tags) ? ov.tags : (p.tags || [])
    };
  }

  function photoSearch(p) {
    var ov = ET ? ET.get(p.slug) : null;
    if (!ov) return p.search || "";
    var caps = ov.captions || {};
    var extra = [ov.name, ov.area, ov.summary, ov.tagline, (ov.story || []).join(" "),
                 (ov.tags || []).join(" "),
                 Object.keys(caps).map(function (k) { return caps[k]; }).join(" ")].join(" ").toLowerCase();
    return (p.search || "") + " " + extra;
  }

  var projCards = Array.prototype.slice.call(projGrid.querySelectorAll(".project-card"));
  var featured = document.getElementById("featured");
  var indTiles = Array.prototype.slice.call(document.querySelectorAll(".ind-tile[data-filter='industry']"));
  var itemChips = Array.prototype.slice.call(document.querySelectorAll("#item-chips .chip[data-filter='item']"));
  var tabs = Array.prototype.slice.call(document.querySelectorAll(".view-tab[data-view]"));
  var panelProjects = document.getElementById("panel-projects");
  var panelPhotos = document.getElementById("panel-photos");
  var photoGrid = document.getElementById("photo-grid");
  var photosLoading = document.getElementById("photos-loading");
  var search = document.getElementById("gallery-search");
  var summaryEl = document.getElementById("result-summary");
  var resetBtn = document.getElementById("filter-reset");
  var projectsEmpty = document.getElementById("projects-empty");
  var photosEmpty = document.getElementById("photos-empty");
  var moreBtn = document.getElementById("load-more");
  var moreWrap = document.getElementById("more-wrap");
  var photosUrl = results.dataset.photosUrl;

  var PAGE = 24, STEP = 12;
  var state = { industry: "", item: "", q: "", view: "projects", shown: PAGE };
  var photoData = null;
  var photoById = {};
  var photoCards = [];
  var photoLoading = false;
  var photoFailed = false;

  function prefersReduced() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function isFiltering() {
    return !!(state.industry || state.item || state.q);
  }

  function filterParts() {
    var parts = [];
    if (state.industry) parts.push(state.industry);
    if (state.item) parts.push(state.item);
    if (state.q) parts.push("‘" + state.q + "’");
    return parts;
  }

  function matches(el) {
    if (state.industry && el.dataset.industry !== state.industry) return false;
    if (state.item && (el.dataset.items || "").split("|").indexOf(state.item) < 0) return false;
    if (state.q && (el.dataset.search || "").indexOf(state.q.toLowerCase()) < 0) return false;
    return true;
  }

  /* ---------------- 현장별 보기 ---------------- */
  var itemPhotoCache = {};
  function projectPhotoCount(card) {
    if (state.item) {
      // 항목을 고른 경우: 그 항목이 찍힌 사진 수(사진별 보기와 같은 기준)
      var id = card.dataset.project || "";
      if (!itemPhotoCache[id]) {
        var map = {};
        (card.dataset.itemPhotos || "").split("|").forEach(function (pair) {
          var i = pair.lastIndexOf("=");
          if (i > 0) map[pair.slice(0, i)] = parseInt(pair.slice(i + 1), 10) || 0;
        });
        itemPhotoCache[id] = map;
      }
      return itemPhotoCache[id][state.item] || 0;
    }
    return parseInt(card.dataset.count || "0", 10);
  }

  function renderProjects() {
    var visible = 0, photos = 0;
    projCards.forEach(function (card) {
      var ok = matches(card);
      card.classList.toggle("is-hidden", !ok);
      if (ok) {
        visible++;
        photos += projectPhotoCount(card);
      }
    });
    if (projectsEmpty) projectsEmpty.hidden = visible !== 0;
    return { n: visible, photos: photos };
  }

  /* ---------------- 사진별 보기 ---------------- */
  function loadPhotos(cb) {
    if (photoData) { cb(); return; }
    if (photoFailed || !photosUrl) return;
    if (photoLoading) return;
    photoLoading = true;
    fetch(photosUrl)
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (list) {
        photoData = Array.isArray(list) ? list : [];
        photoData.forEach(function (p) { photoById[p.id] = p; });
        buildPhotoCards();
        photoLoading = false;
        if (photosLoading) photosLoading.hidden = true;
        if (typeof cb === "function") cb();
      })
      .catch(function () {
        photoLoading = false;
        photoFailed = true;
        if (photosLoading) {
          photosLoading.textContent = "사진 목록을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.";
          photosLoading.hidden = false;
        }
      });
  }

  function buildPhotoCards() {
    var frag = document.createDocumentFragment();
    photoData.forEach(function (p) {
      var a = document.createElement("a");
      a.className = "photo-card";
      var v = photoView(p);
      a.href = p.href;
      a.dataset.id = p.id;
      a.dataset.industry = p.industry || "";
      a.dataset.items = (p.items || []).join("|");
      a.dataset.search = photoSearch(p);
      var ar = p.ar || (p.w / p.h) || 1.33;
      a.style.aspectRatio = String(Math.min(Math.max(ar, 0.75), 1.78));
      a.setAttribute("aria-label", v.store + " " + v.caption + " — 크게 보기");

      var pic = document.createElement("picture");
      var src = document.createElement("source");
      src.type = "image/webp";
      src.srcset = p.twebp;
      pic.appendChild(src);
      var img = document.createElement("img");
      img.src = p.tjpg;
      img.width = p.tw;
      img.height = p.th;
      img.alt = v.store + " " + v.caption + " 시공 사진";
      img.loading = "lazy";
      img.decoding = "async";
      pic.appendChild(img);
      a.appendChild(pic);

      var body = document.createElement("span");
      body.className = "card-body";
      var store = document.createElement("span");
      store.className = "store";
      store.textContent = v.store;
      body.appendChild(store);
      var meta = document.createElement("span");
      meta.className = "meta";
      meta.textContent = p.industry + " · " + v.caption;
      body.appendChild(meta);
      a.appendChild(body);

      a.addEventListener("click", function (e) {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
        e.preventDefault();
        openLB(p.id);
      });
      photoCards.push(a);
      frag.appendChild(a);
    });
    photoGrid.appendChild(frag);
  }

  function renderPhotos() {
    if (!photoData) return { n: 0 };
    var visible = 0, shownCount = 0;
    photoCards.forEach(function (card) {
      var ok = matches(card);
      var show = ok && shownCount < state.shown;
      card.classList.toggle("is-hidden", !show);
      if (ok) visible++;
      if (show) shownCount++;
    });
    if (photosEmpty) photosEmpty.hidden = visible !== 0;
    if (moreWrap) moreWrap.hidden = !(visible > shownCount);
    return { n: visible };
  }

  /* ---------------- 요약 줄 · 초기화 ---------------- */
  function updateSummary() {
    var filtering = isFiltering();
    if (resetBtn) resetBtn.hidden = !filtering;
    if (featured) featured.hidden = filtering;
    if (!summaryEl) return;
    var parts = filterParts();
    if (state.view === "photos") {
      if (!photoData) {
        summaryEl.textContent = photoFailed ? "사진 목록을 불러오지 못했습니다" : "사진 불러오는 중…";
        return;
      }
      var pv = renderPhotos().n;
      summaryEl.textContent = filtering
        ? "표시: " + parts.join(" · ") + " · " + pv + "컷"
        : "전체 " + photoData.length + "컷";
    } else {
      var r = renderProjects();
      summaryEl.textContent = filtering
        ? "표시: " + parts.join(" · ") + " · " + r.n + "곳 (" + r.photos + "컷)"
        : "전체 " + r.n + "곳 · " + r.photos + "컷";
    }
  }

  function syncControls() {
    indTiles.forEach(function (t) {
      t.setAttribute("aria-pressed", t.dataset.value === state.industry ? "true" : "false");
    });
    itemChips.forEach(function (c) {
      c.setAttribute("aria-pressed", c.dataset.value === state.item ? "true" : "false");
    });
  }

  function syncURL() {
    var p = new URLSearchParams();
    if (state.industry) p.set("industry", state.industry);
    if (state.item) p.set("item", state.item);
    if (state.q) p.set("q", state.q);
    if (state.view === "photos") p.set("view", "photo");
    var qs = p.toString();
    try {
      history.replaceState(null, "", qs ? "?" + qs : location.pathname);
    } catch (e) { /* file:// 등에서 실패해도 화면은 그대로 동작한다 */ }
  }

  function applyState(scrollToResults) {
    state.shown = PAGE;
    syncControls();
    updateSummary();
    syncURL();
    if (scrollToResults) {
      results.scrollIntoView({ behavior: prefersReduced() ? "auto" : "smooth", block: "start" });
    }
  }

  /* ---------------- 이벤트 ---------------- */
  indTiles.forEach(function (tile) {
    tile.addEventListener("click", function () {
      var v = tile.dataset.value;
      state.industry = state.industry === v ? "" : v;
      applyState(true);
    });
  });

  itemChips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      state.item = chip.dataset.value;
      applyState(true);
    });
  });

  if (resetBtn) {
    resetBtn.addEventListener("click", function () {
      state.industry = "";
      state.item = "";
      state.q = "";
      if (search) search.value = "";
      applyState(false);
    });
  }

  if (search) {
    var timer = null;
    search.addEventListener("input", function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        state.q = search.value.trim();
        state.shown = PAGE;
        updateSummary();
        syncURL();
      }, 160);
    });
  }

  if (moreBtn) {
    moreBtn.addEventListener("click", function () {
      state.shown += STEP;
      updateSummary();
    });
  }

  /* ---------------- 탭 ---------------- */
  function setView(view, silent) {
    if (view !== "photos") view = "projects";
    state.view = view;
    tabs.forEach(function (t) {
      var on = t.dataset.view === view;
      t.setAttribute("aria-selected", on ? "true" : "false");
      t.tabIndex = on ? 0 : -1;
    });
    if (panelProjects) panelProjects.hidden = view !== "projects";
    if (panelPhotos) panelPhotos.hidden = view !== "photos";
    updateSummary();
    if (view === "photos") {
      loadPhotos(function () { updateSummary(); });
    }
    if (!silent) syncURL();
  }

  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { setView(t.dataset.view); });
    t.addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault();
      var next = i;
      if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
      if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
      if (e.key === "Home") next = 0;
      if (e.key === "End") next = tabs.length - 1;
      tabs[next].focus();
      setView(tabs[next].dataset.view);
    });
  });

  /* ---------------- 최초 상태 = 주소의 조건 ---------------- */
  var params = new URLSearchParams(location.search);
  state.industry = params.get("industry") || "";
  state.item = params.get("item") || "";
  state.q = (params.get("q") || "").trim();
  var viewParam = params.get("view");
  var startView = (viewParam === "photo" || viewParam === "photos" || location.hash === "#photos") ? "photos" : "projects";
  if (search && state.q) search.value = state.q;
  syncControls();
  renderProjects();
  setView(startView, true);

  /* ---------------- 라이트박스 ---------------- */
  var lb = document.getElementById("lightbox");
  if (!lb) return;
  var lbImg = document.getElementById("lb-img");
  var lbStore = document.getElementById("lb-store");
  var lbIndustry = document.getElementById("lb-industry");
  var lbItems = document.getElementById("lb-items");
  var lbCaption = document.getElementById("lb-caption");
  var lbTags = document.getElementById("lb-tags");
  var lbStory = document.getElementById("lb-story");
  var lbCount = document.getElementById("lb-count");
  var lbInquiry = document.getElementById("lb-inquiry");
  var lbStoreLink = document.getElementById("lb-store-link");
  var order = [], cur = 0, lastFocus = null;

  function visibleIds() {
    return photoCards.filter(function (c) { return !c.classList.contains("is-hidden"); })
                     .map(function (c) { return c.dataset.id; });
  }

  function paint(id) {
    var p = photoById[id];
    if (!p) return;
    var v = photoView(p);
    lbImg.src = p.jpg;
    lbImg.alt = v.store + " " + v.caption + " 시공 사진";
    lbImg.removeAttribute("width");
    lbImg.removeAttribute("height");
    lbStore.textContent = v.store;
    lbIndustry.textContent = p.industry;
    lbItems.textContent = (p.items || []).join(" · ");
    lbCaption.textContent = v.caption;
    lbCount.textContent = (cur + 1) + " / " + order.length;
    lbTags.innerHTML = "";
    v.tags.slice(0, 6).forEach(function (t) {
      var s = document.createElement("span");
      s.className = "tag";
      s.textContent = t;
      lbTags.appendChild(s);
    });
    lbStory.innerHTML = "";
    v.story.slice(0, 3).forEach(function (line) {
      var el = document.createElement("p");
      el.textContent = line;
      lbStory.appendChild(el);
    });
    lbInquiry.href = lbInquiry.href.split("?")[0] + "?ref=" + encodeURIComponent(v.store);
    lbStoreLink.href = p.storeHref;
  }

  function refreshPhotoOverrides() {
    if (!photoData) return;
    photoCards.forEach(function (card) {
      var p = photoById[card.dataset.id];
      if (!p) return;
      var v = photoView(p);
      var storeEl = card.querySelector(".store");
      var metaEl = card.querySelector(".meta");
      if (storeEl) storeEl.textContent = v.store;
      if (metaEl) metaEl.textContent = p.industry + " · " + v.caption;
      card.dataset.search = photoSearch(p);
      card.setAttribute("aria-label", v.store + " " + v.caption + " — 크게 보기");
    });
    if (lb && !lb.hidden && order.length) paint(order[cur]);
  }

  if (ET && typeof ET.onChange === "function") {
    ET.onChange(function () {
      refreshPhotoOverrides();
      updateSummary();
    });
  }

  function openLB(id) {
    if (!photoById[id]) return;
    order = visibleIds();
    if (order.indexOf(id) < 0) order.push(id);
    cur = Math.max(0, order.indexOf(id));
    lastFocus = document.activeElement;
    lb.hidden = false;
    document.body.style.overflow = "hidden";
    paint(order[cur]);
    requestAnimationFrame(function () {
      lb.classList.add("is-open");
      var closeBtn = lb.querySelector(".lb-close");
      if (closeBtn) closeBtn.focus();
    });
  }

  function closeLB() {
    lb.classList.remove("is-open");
    document.body.style.overflow = "";
    setTimeout(function () { lb.hidden = true; }, 260);
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
  }

  function step(dir) {
    if (!order.length) return;
    cur = (cur + dir + order.length) % order.length;
    paint(order[cur]);
  }

  function trapFocus(e) {
    if (e.key !== "Tab") return;
    var focusables = Array.prototype.slice.call(
      lb.querySelectorAll("a[href], button:not([disabled]), [tabindex]:not([tabindex='-1'])")
    ).filter(function (el) { return el.offsetParent !== null || el === document.activeElement; });
    if (!focusables.length) return;
    var first = focusables[0], last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  lb.querySelector(".lb-close").addEventListener("click", closeLB);
  lb.querySelector(".lb-nav.prev").addEventListener("click", function () { step(-1); });
  lb.querySelector(".lb-nav.next").addEventListener("click", function () { step(1); });
  lb.addEventListener("click", function (e) { if (e.target === lb) closeLB(); });

  document.addEventListener("keydown", function (e) {
    if (lb.hidden) return;
    if (e.key === "Escape") { closeLB(); return; }
    if (e.key === "ArrowLeft") { step(-1); return; }
    if (e.key === "ArrowRight") { step(1); return; }
    trapFocus(e);
  });

  var sx = null;
  lb.addEventListener("touchstart", function (e) { sx = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener("touchend", function (e) {
    if (sx === null) return;
    var dx = e.changedTouches[0].clientX - sx;
    if (Math.abs(dx) > 44) step(dx > 0 ? -1 : 1);
    sx = null;
  }, { passive: true });
})();
