/* 현장 상세 — 원본 비율 사진 격자 라이트박스 (좌우 넘기기 · 키보드 · 포커스 가둠) */
(function () {
  "use strict";
  var grid = document.getElementById("project-photos");
  var lb = document.getElementById("project-lb");
  if (!grid || !lb) return;
  var tiles = Array.prototype.slice.call(grid.querySelectorAll(".photo-tile[data-lb]"));
  if (!tiles.length) return;

  var img = document.getElementById("plb-img");
  var countEl = document.getElementById("plb-count");
  var capEl = document.getElementById("plb-caption");
  var linkEl = document.getElementById("plb-link");
  var closeBtn = lb.querySelector(".lb-close");
  var prevBtn = lb.querySelector(".lb-nav.prev");
  var nextBtn = lb.querySelector(".lb-nav.next");
  var cur = 0, lastFocus = null;

  function paint(i) {
    cur = (i + tiles.length) % tiles.length;
    var t = tiles[cur];
    img.src = t.dataset.webp || t.dataset.jpg;
    img.alt = t.dataset.alt || "";
    countEl.textContent = (cur + 1) + " / " + tiles.length;
    capEl.textContent = t.dataset.caption || "";
    if (linkEl) linkEl.href = t.getAttribute("href");
    // 인라인 편집 모드: 확대 사진 아래 설명 입력칸을 지금 사진에 맞춰 바꾼다.
    if (window.EuratchaInlineEdit && typeof window.EuratchaInlineEdit.lightboxPaint === "function") {
      try { window.EuratchaInlineEdit.lightboxPaint(t); } catch (e) {}
    }
  }

  function open(i, opener) {
    lastFocus = opener || document.activeElement;
    paint(i);
    lb.hidden = false;
    document.body.style.overflow = "hidden";
    requestAnimationFrame(function () {
      lb.classList.add("is-open");
      closeBtn.focus();
    });
  }

  function close() {
    lb.classList.remove("is-open");
    document.body.style.overflow = "";
    setTimeout(function () { lb.hidden = true; }, 260);
    if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus();
  }

  function step(dir) { paint(cur + dir); }

  function trapFocus(e) {
    if (e.key !== "Tab") return;
    var focusables = Array.prototype.slice.call(
      lb.querySelectorAll("a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])")
    ).filter(function (el) { return el.offsetParent !== null; });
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

  tiles.forEach(function (t, i) {
    t.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
      e.preventDefault();
      open(i, t);
    });
  });

  closeBtn.addEventListener("click", close);
  prevBtn.addEventListener("click", function () { step(-1); });
  nextBtn.addEventListener("click", function () { step(1); });
  lb.addEventListener("click", function (e) { if (e.target === lb) close(); });

  document.addEventListener("keydown", function (e) {
    if (lb.hidden) return;
    if (e.key === "Escape") { close(); return; }
    // 설명 입력칸에 글을 쓰는 중에는 좌우 화살표로 사진을 넘기지 않는다.
    var tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || (e.target && e.target.isContentEditable)) {
      if (e.key === "Tab") trapFocus(e);
      return;
    }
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
