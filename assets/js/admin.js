/* 관리자 — 탭 전환, 사진 미리보기, 필수값 확인 */
(function () {
  "use strict";
  var tabs = document.querySelectorAll("[data-tab]");
  tabs.forEach(function (t) {
    t.addEventListener("click", function () {
      tabs.forEach(function (x) { x.setAttribute("aria-pressed", x === t ? "true" : "false"); });
      ["upload", "inbox", "help"].forEach(function (k) {
        var panel = document.getElementById("panel-" + k);
        if (panel) panel.hidden = k !== t.dataset.tab;
      });
    });
  });

  var input = document.getElementById("a-files");
  var preview = document.getElementById("admin-preview");
  if (input && preview) {
    input.addEventListener("change", function () {
      preview.innerHTML = "";
      Array.prototype.slice.call(input.files).slice(0, 10).forEach(function (f) {
        var fig = document.createElement("figure");
        var im = document.createElement("img");
        im.src = URL.createObjectURL(f);
        im.alt = f.name;
        fig.appendChild(im);
        preview.appendChild(fig);
      });
    });
  }

  var form = document.getElementById("admin-upload");
  if (!form) return;
  form.addEventListener("submit", function (e) {
    var store = document.getElementById("a-store").value.trim();
    if (!store) {
      e.preventDefault();
      document.getElementById("a-store").focus();
      alert("상호를 적어주세요.");
      return;
    }
    if (!input.files.length) {
      e.preventDefault();
      alert("사진을 한 장 이상 골라주세요.");
      return;
    }
    var btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    btn.textContent = "보내는 중…";
  });
})();
