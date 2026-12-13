/* 시공사례 목록 — 필터 · 검색 · 더 보기 · 라이트박스 */
(function () {
  "use strict";
  var grid = document.getElementById("gallery");
  if (!grid) return;

  var cards = Array.prototype.slice.call(grid.querySelectorAll(".card"));
  var chips = Array.prototype.slice.call(document.querySelectorAll(".chip[data-filter]"));
  var search = document.getElementById("gallery-search");
  var countEl = document.getElementById("gallery-count");
  var moreBtn = document.getElementById("load-more");
  var moreWrap = document.getElementById("more-wrap");
  var emptyEl = document.getElementById("gallery-empty");
  var PAGE = 24, STEP = 12;
  var state = { industry: "", item: "", q: "", shown: PAGE };

  var data = {};
  try {
    (JSON.parse(document.getElementById("photos-json").textContent) || []).forEach(function (p) {
      data[p.id] = p;
    });
  } catch (e) { /* 데이터가 없어도 카드 링크는 동작한다 */ }

  function cardMatches(card) {
    if (state.industry && card.dataset.industry !== state.industry) return false;
    if (state.item && (card.dataset.items || "").split("|").indexOf(state.item) < 0) return false;
    if (state.q) {
      var hay = card.dataset.search || "";
      if (hay.indexOf(state.q.toLowerCase()) < 0) return false;
    }
    return true;
  }

  function render() {
    var visible = 0, shownCount = 0;
    cards.forEach(function (card) {
      var ok = cardMatches(card);
      var show = ok && shownCount < state.shown;
      card.classList.toggle("is-hidden", !show);
      if (ok) visible++;
      if (show) shownCount++;
    });
    if (countEl) countEl.textContent = visible + "컷";
    if (emptyEl) emptyEl.hidden = visible !== 0;
    if (moreWrap) moreWrap.style.display = visible > shownCount ? "" : "none";
  }

  function syncURL() {
    var p = new URLSearchParams();
    if (state.industry) p.set("industry", state.industry);
    if (state.item) p.set("item", state.item);
    if (state.q) p.set("q", state.q);
    var qs = p.toString();
    history.replaceState(null, "", qs ? "?" + qs : location.pathname);
  }

  function setChip(kind, value) {
    chips.forEach(function (c) {
      if (c.dataset.filter === kind) {
        c.setAttribute("aria-pressed", c.dataset.value === value ? "true" : "false");
      }
    });
  }

  chips.forEach(function (chip) {
    chip.addEventListener("click", function () {
      var kind = chip.dataset.filter === "industry" ? "industry" : "item";
      state[kind] = chip.dataset.value;
      state.shown = PAGE;
      setChip(kind, state[kind] === "" ? "" : chip.dataset.value);
      // "전체" 칩은 data-value="" 이므로 위 setChip 이 처리한다.
      render(); syncURL();
    });
  });

  if (search) {
    var t = null;
    search.addEventListener("input", function () {
      clearTimeout(t);
      t = setTimeout(function () {
        state.q = search.value.trim();
        state.shown = PAGE;
        render(); syncURL();
      }, 160);
    });
  }

  if (moreBtn) {
    moreBtn.addEventListener("click", function () {
      state.shown += STEP;
      render();
    });
  }

  /* 최초 상태 = 주소의 조건 */
  var params = new URLSearchParams(location.search);
  state.industry = params.get("industry") || "";
  state.item = params.get("item") || "";
  state.q = params.get("q") || "";
  if (search && state.q) search.value = state.q;
  setChip("industry", state.industry);
  setChip("item", state.item);
  render();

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
    return cards.filter(function (c) { return !c.classList.contains("is-hidden"); })
                .map(function (c) { return c.dataset.id; });
  }

  function paint(id) {
    var p = data[id];
    if (!p) return;
    lbImg.src = p.jpg;
    lbImg.alt = p.store + " " + p.caption + " 시공 사진";
    lbImg.removeAttribute("width"); lbImg.removeAttribute("height");
    lbStore.textContent = p.store;
    lbIndustry.textContent = p.industry;
    lbItems.textContent = (p.items || []).join(" · ");
    lbCaption.textContent = p.caption;
    lbCount.textContent = (cur + 1) + " / " + order.length;
    lbTags.innerHTML = "";
    (p.tags || []).slice(0, 6).forEach(function (t) {
      var s = document.createElement("span");
      s.className = "tag"; s.textContent = t; lbTags.appendChild(s);
    });
    lbStory.innerHTML = "";
    (p.story || []).slice(0, 3).forEach(function (line) {
      var el = document.createElement("p"); el.textContent = line; lbStory.appendChild(el);
    });
    lbInquiry.href = lbInquiry.href.split("?")[0] + "?ref=" + encodeURIComponent(p.store);
    lbStoreLink.href = p.storeHref;
  }

  function openLB(id) {
    order = visibleIds();
    cur = Math.max(0, order.indexOf(id));
    if (!data[id]) return;
    lastFocus = document.activeElement;
    lb.hidden = false;
    requestAnimationFrame(function () { lb.classList.add("is-open"); });
    document.body.style.overflow = "hidden";
    paint(order[cur]);
    var closeBtn = lb.querySelector(".lb-close");
    if (closeBtn) closeBtn.focus();
  }

  function closeLB() {
    lb.classList.remove("is-open");
    document.body.style.overflow = "";
    setTimeout(function () { lb.hidden = true; }, 260);
    if (lastFocus) lastFocus.focus();
  }

  function step(dir) {
    if (!order.length) return;
    cur = (cur + dir + order.length) % order.length;
    paint(order[cur]);
  }

  grid.addEventListener("click", function (e) {
    var card = e.target.closest(".card");
    if (!card) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    if (!data[card.dataset.id]) return;
    e.preventDefault();
    openLB(card.dataset.id);
  });

  lb.querySelector(".lb-close").addEventListener("click", closeLB);
  lb.querySelector(".lb-nav.prev").addEventListener("click", function () { step(-1); });
  lb.querySelector(".lb-nav.next").addEventListener("click", function () { step(1); });
  lb.addEventListener("click", function (e) { if (e.target === lb) closeLB(); });

  document.addEventListener("keydown", function (e) {
    if (lb.hidden) return;
    if (e.key === "Escape") closeLB();
    if (e.key === "ArrowLeft") step(-1);
    if (e.key === "ArrowRight") step(1);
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
