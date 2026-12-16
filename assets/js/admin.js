/* 관리자 — 탭 전환, 사진 미리보기, 필수값 확인, 견적문의 확인 */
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
  if (form) {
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
  }

  /* ------------------------------------------------------ 견적문의 확인 */
  var inbox = document.getElementById("panel-inbox");
  var inboxForm = document.getElementById("inbox-form");
  if (inbox && inboxForm) {
    var api = inbox.dataset.api || "";
    var pwInput = document.getElementById("inbox-pw");
    var checkBtn = document.getElementById("inbox-btn");
    var inboxMsg = document.getElementById("inbox-msg");
    var inboxMeta = document.getElementById("inbox-meta");
    var inboxResult = document.getElementById("inbox-result");
    var inboxFoot = document.getElementById("inbox-foot");
    var reloadBtn = document.getElementById("inbox-reload");
    var lastPw = "";

    function sayInbox(text, kind) {
      inboxMsg.textContent = text;
      inboxMsg.className = "form-msg show " + (kind || "err");
    }

    function clearInboxMsg() {
      inboxMsg.className = "form-msg";
      inboxMsg.textContent = "";
    }

    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined && text !== null) n.textContent = text;
      return n;
    }

    function renderRows(data) {
      inboxResult.innerHTML = "";
      inboxMeta.textContent = "";
      var rows = (data && data.rows) || [];
      if (!rows.length) {
        inboxResult.appendChild(el("p", "inbox-empty", "아직 접수된 문의가 없습니다."));
        inboxFoot.hidden = false;
        return;
      }
      inboxMeta.textContent = "최근 문의 " + rows.length + "건 · " + (data.now || "") + " 기준";
      var table = el("table", "inbox-table");
      var thead = document.createElement("thead");
      var hr = document.createElement("tr");
      ["접수시각", "이름", "연락처", "서비스", "문의내용"].forEach(function (t) {
        hr.appendChild(el("th", "", t));
      });
      thead.appendChild(hr);
      table.appendChild(thead);
      var tbody = document.createElement("tbody");
      rows.forEach(function (r) {
        var tr = document.createElement("tr");

        var t1 = el("td", "in-time", r.time);
        t1.dataset.label = "접수시각";
        tr.appendChild(t1);

        var t2 = el("td", "in-name", r.name);
        t2.dataset.label = "이름";
        tr.appendChild(t2);

        var t3 = el("td", "in-tel");
        t3.dataset.label = "연락처";
        if (r.tel) {
          var a = el("a", "", r.tel);
          a.href = "tel:" + String(r.tel).replace(/[^\d+]/g, "");
          t3.appendChild(a);
        }
        tr.appendChild(t3);

        var t4 = el("td", "in-service");
        t4.dataset.label = "서비스";
        t4.appendChild(document.createTextNode(r.service || "-"));
        if (r.source) t4.appendChild(el("span", "in-src", "유입: " + r.source));
        tr.appendChild(t4);

        var t5 = el("td", "in-body", r.body);
        t5.dataset.label = "문의내용";
        tr.appendChild(t5);

        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      inboxResult.appendChild(table);
      inboxFoot.hidden = false;
    }

    function applyData(data) {
      if (data && data.ok) {
        clearInboxMsg();
        renderRows(data);
        return true;
      }
      sayInbox((data && data.error) || "비밀번호를 확인해 주세요.");
      inboxMeta.textContent = "";
      inboxResult.innerHTML = "";
      inboxFoot.hidden = true;
      return false;
    }

    function loadJsonp(pw) {
      return new Promise(function (resolve, reject) {
        var cb = "__euratchaInbox" + Date.now();
        var s = document.createElement("script");
        var timer = setTimeout(function () { cleanup(); reject(new Error("timeout")); }, 12000);
        function cleanup() {
          clearTimeout(timer);
          try { delete window[cb]; } catch (err) { window[cb] = undefined; }
          if (s.parentNode) s.parentNode.removeChild(s);
        }
        window[cb] = function (data) { cleanup(); resolve(data); };
        s.onerror = function () { cleanup(); reject(new Error("network")); };
        s.src = api + (api.indexOf("?") >= 0 ? "&" : "?") + "pw=" + encodeURIComponent(pw) + "&callback=" + cb;
        document.body.appendChild(s);
      });
    }

    function loadInbox(pw) {
      if (!api) {
        sayInbox("문의 확인 기능이 아직 연결되지 않았습니다.");
        return;
      }
      clearInboxMsg();
      checkBtn.disabled = true;
      checkBtn.textContent = "불러오는 중…";
      var url = api + (api.indexOf("?") >= 0 ? "&" : "?") + "pw=" + encodeURIComponent(pw);
      fetch(url, { method: "GET", redirect: "follow" })
        .then(function (res) { return res.json(); })
        .catch(function () { return loadJsonp(pw); })
        .then(applyData)
        .catch(function () {
          sayInbox("불러오지 못했습니다. 인터넷 연결을 확인하시고 다시 시도해 주세요.");
        })
        .then(function () {
          checkBtn.disabled = false;
          checkBtn.textContent = "문의 확인";
        });
    }

    inboxForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var pw = pwInput.value.trim();
      if (!/^\d{4}$/.test(pw)) {
        sayInbox("비밀번호 4자리 숫자를 넣어 주세요.");
        pwInput.focus();
        return;
      }
      lastPw = pw;
      loadInbox(pw);
    });

    if (reloadBtn) {
      reloadBtn.addEventListener("click", function () {
        if (lastPw) loadInbox(lastPw);
      });
    }
  }
})();
