/* 관리자 — 탭 전환, 시공사진 등록(드라이브·시트 저장, 사진별 설명), 시공사례 글 수정, 견적문의 확인 */
(function () {
  "use strict";
  // 문의 확인·글 수정은 같은 관리자 비밀번호를 세션(이 페이지) 안에서 공유한다. 소스에는 값이 없다.
  // 확인에 성공한 비밀번호는 sessionStorage에만 둔다(탭을 닫으면 지워짐) — 현장 페이지 인라인 편집과 공유.
  var PW_KEY = "euratcha_admin_pw";
  function readSessionPw() {
    try {
      var v = sessionStorage.getItem(PW_KEY) || "";
      return /^\d{4}$/.test(v) ? v : "";
    } catch (err) { return ""; }
  }
  function saveSessionPw(pw) {
    try { sessionStorage.setItem(PW_KEY, pw); } catch (err) {}
  }
  function clearSessionPw() {
    try { sessionStorage.removeItem(PW_KEY); } catch (err) {}
  }
  var sharedPw = "";
  var unlockTextsWithPw = null;
  var unlockInboxWithPw = null;
  var tabs = document.querySelectorAll("[data-tab]");
  tabs.forEach(function (t) {
    t.addEventListener("click", function () {
      tabs.forEach(function (x) { x.setAttribute("aria-pressed", x === t ? "true" : "false"); });
      ["upload", "texts", "inbox", "help"].forEach(function (k) {
        var panel = document.getElementById("panel-" + k);
        if (panel) panel.hidden = k !== t.dataset.tab;
      });
      if (t.dataset.tab === "texts" && typeof unlockTextsWithPw === "function") unlockTextsWithPw();
      if (t.dataset.tab === "inbox" && typeof unlockInboxWithPw === "function") unlockInboxWithPw();
    });
  });

  /* ------------------------------------------------------ 새 시공사진 등록 */
  var form = document.getElementById("admin-upload");
  if (form) {
    var api = form.dataset.api || "";
    var input = document.getElementById("a-files");
    var preview = document.getElementById("admin-preview");
    var countNote = document.getElementById("admin-count");
    var msg = document.getElementById("upload-msg");
    var btn = document.getElementById("upload-btn") || form.querySelector("button[type=submit]");
    var doneBox = document.getElementById("upload-done");
    var doneTitle = document.getElementById("upload-done-title");
    var doneText = document.getElementById("upload-done-text");
    var doneLink = document.getElementById("upload-done-link");
    var storeEl = document.getElementById("a-store");
    var itemEl = document.getElementById("a-item");
    var industryEl = document.getElementById("a-industry");
    var areaEl = document.getElementById("a-area");
    var descEl = document.getElementById("a-desc");

    var MAX_FILES = 10, MAX_EDGE = 1920, MAX_PHOTO_BYTES = 1500 * 1024, CAPTION_MAX = 200;
    var photos = [];       // [{ id, file, caption }] — 설명은 사진 객체에 붙어 있어 삭제해도 다른 사진 것이 남는다
    var prepared = {};     // photo id → { blob, type, name }
    var session = null;    // { key, token, uploaded: {}, folderUrl }
    var sending = false;
    var uid = 1;

    function sayUpload(text, kind) {
      if (!msg) return;
      msg.textContent = text;
      msg.className = "form-msg show " + (kind || "info");
    }

    function clearMsg() {
      if (!msg) return;
      msg.className = "form-msg";
      msg.textContent = "";
    }

    function hideDone() {
      if (doneBox) doneBox.hidden = true;
    }

    function refreshInput() {
      if (!input) return;
      try {
        var dt = new DataTransfer();
        photos.forEach(function (p) { dt.items.add(p.file); });
        input.files = dt.files;
      } catch (err) {}
    }

    function renderPreview() {
      if (!preview) return;
      preview.innerHTML = "";
      photos.forEach(function (p, i) {
        var card = document.createElement("div");
        card.className = "photo-cap";
        card.dataset.id = p.id;

        var fig = document.createElement("figure");
        var im = document.createElement("img");
        im.src = URL.createObjectURL(p.file);
        im.alt = p.file.name;
        var rm = document.createElement("button");
        rm.type = "button";
        rm.className = "remove";
        rm.setAttribute("aria-label", (i + 1) + "번째 사진 빼기");
        rm.textContent = "×";
        rm.addEventListener("click", function () {
          photos = photos.filter(function (x) { return x.id !== p.id; });
          session = null;
          prepared = {};
          refreshInput();
          renderPreview();
          hideDone();
          clearMsg();
        });
        fig.appendChild(im);
        fig.appendChild(rm);
        card.appendChild(fig);

        var lbl = document.createElement("label");
        lbl.className = "cap-no";
        lbl.setAttribute("for", "cap-" + p.id);
        lbl.textContent = "사진 " + (i + 1) + " 설명 (선택)";
        card.appendChild(lbl);

        var cap = document.createElement("input");
        cap.type = "text";
        cap.id = "cap-" + p.id;
        cap.className = "cap-input";
        cap.maxLength = CAPTION_MAX;
        cap.placeholder = "예) 야간 점등 모습";
        cap.value = p.caption || "";
        cap.addEventListener("input", function () { p.caption = cap.value; });
        card.appendChild(cap);

        preview.appendChild(card);
      });
      if (countNote) {
        countNote.textContent = photos.length
          ? "사진 " + photos.length + "장 선택됨 (최대 " + MAX_FILES + "장)"
          : "";
      }
    }

    if (input) {
      input.addEventListener("change", function () {
        var picked = Array.prototype.slice.call(input.files);
        if (!picked.length) return;
        var room = MAX_FILES - photos.length;
        var note = "";
        if (picked.length > room) {
          note = "사진은 최대 " + MAX_FILES + "장까지 올릴 수 있습니다. "
            + (room > 0 ? room + "장만 추가했습니다." : "사진을 빼고 다시 골라 주세요.");
          picked = picked.slice(0, Math.max(room, 0));
        }
        var bad = 0;
        picked.forEach(function (f) {
          var isImg = /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name);
          if (!isImg) { bad++; return; }
          photos.push({ id: "p" + (uid++), file: f, caption: "" });
        });
        session = null;
        prepared = {};
        refreshInput();
        renderPreview();
        hideDone();
        if (note) sayUpload(note, "err");
        else if (bad) sayUpload("사진이 아닌 파일 " + bad + "개는 뺐습니다.", "err");
        else clearMsg();
      });
    }

    /* --- 사진 줄이기: 긴 변 1920px, JPEG, 1.5MB 넘으면 품질 한 번 더 낮춤 --- */
    function loadImage(file) {
      return new Promise(function (resolve, reject) {
        var url = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () { resolve({ img: img, url: url }); };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("load")); };
        img.src = url;
      });
    }

    function toJpeg(canvas, quality) {
      return new Promise(function (resolve) {
        try {
          canvas.toBlob(function (blob) { resolve(blob || null); }, "image/jpeg", quality);
        } catch (err) { resolve(null); }
      });
    }

    function preparePhoto(file) {
      return loadImage(file).then(function (r) {
        var img = r.img;
        var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
        var edge = Math.max(w, h) || 1;
        var scale = Math.min(1, MAX_EDGE / edge);
        var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        URL.revokeObjectURL(r.url);
        var base = String(file.name || "사진").replace(/\.[^.]+$/, "") || "사진";
        return toJpeg(canvas, 0.82).then(function (b1) {
          if (!b1) return { blob: file, type: file.type || "image/jpeg", name: file.name || (base + ".jpg") };
          if (b1.size > MAX_PHOTO_BYTES) {
            return toJpeg(canvas, 0.68).then(function (b2) {
              return { blob: (b2 && b2.size < b1.size) ? b2 : b1, type: "image/jpeg", name: base + ".jpg" };
            });
          }
          return { blob: b1, type: "image/jpeg", name: base + ".jpg" };
        });
      }).catch(function () {
        // 브라우저가 읽지 못하는 형식(일부 HEIC 등)은 원본 그대로 보냄
        var okType = /^image\//.test(file.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || "");
        if (okType && file.size <= 4 * 1024 * 1024) {
          return { blob: file, type: /^image\//.test(file.type) ? file.type : "image/jpeg", name: file.name || "사진.jpg" };
        }
        return null;
      });
    }

    function blobToBase64(blob) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          var s = String(fr.result || "");
          var i = s.indexOf(",");
          resolve(i >= 0 ? s.slice(i + 1) : s);
        };
        fr.onerror = function () { reject(new Error("사진을 읽지 못했습니다.")); };
        fr.readAsDataURL(blob);
      });
    }

    function callApi(payload, timeoutMs) {
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timedOut = false;
      var timer = ctrl ? setTimeout(function () { timedOut = true; ctrl.abort(); }, timeoutMs || 90000) : null;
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
          try { data = JSON.parse(text); } catch (err) {}
          if (!data) throw new Error("bad_response");
          if (!data.ok) throw new Error(data.error || "저장하지 못했습니다.");
          return data;
        });
      }, function () {
        if (timer) clearTimeout(timer);
        throw new Error(timedOut ? "timeout" : "network");
      });
    }

    function errorText(err) {
      var m = (err && err.message) ? String(err.message) : "";
      if (m === "network" || m === "timeout") return "인터넷 연결이 끊겼거나 시간이 너무 오래 걸려 멈췄습니다.";
      if (m === "bad_response") return "저장 서버가 이상한 응답을 보냈습니다. 잠시 후 다시 시도해 주세요.";
      return m || "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.";
    }

    function showDone(d) {
      if (!doneBox) {
        sayUpload("저장 완료! '" + d.store + "' 사진 " + d.count + "장이 저장됐습니다. 잠시 뒤 홈페이지 시공사례에 자동으로 올라갑니다.", "ok");
        return;
      }
      doneTitle.textContent = "저장 완료!";
      var text = "'" + (d.store || "") + "' 사진 " + (d.count || 0) + "장이 드라이브에 저장되고, 목록 시트에 기록됐습니다.";
      if (d.expected && d.count < d.expected) {
        text += " (일부만 저장됨: " + d.count + "/" + d.expected + "장)";
      } else {
        text += " 잠시 뒤(보통 몇 분 안에) 홈페이지 시공사례에 자동으로 올라갑니다.";
      }
      doneText.textContent = text;
      if (d.folderUrl) {
        doneLink.href = d.folderUrl;
        doneLink.hidden = false;
      } else {
        doneLink.hidden = true;
      }
      doneBox.hidden = false;
      try { doneBox.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (err) {}
    }

    function submitUpload() {
      var store = (storeEl.value || "").trim();
      if (!store) { sayUpload("상호를 적어 주세요.", "err"); storeEl.focus(); return; }
      if (!photos.length) { sayUpload("사진을 한 장 이상 골라 주세요.", "err"); return; }
      if (!api) { sayUpload("저장 기능이 아직 연결되지 않았습니다.", "err"); return; }
      if (sending) return;

      hideDone();
      sending = true;
      btn.disabled = true;
      btn.textContent = "올리는 중…";

      var total = photos.length;
      var key = store + "|" + photos.map(function (p) { return p.id; }).join(",");
      if (!session || session.key !== key) {
        session = { key: key, token: "", uploaded: {}, folderUrl: "" };
        prepared = {};
      }
      var token = session.token;

      function startSession() {
        if (token) return Promise.resolve();
        sayUpload("저장할 폴더를 준비하는 중…", "info");
        return callApi({
          kind: "photo", action: "start",
          store: store,
          item: (itemEl.value || "").trim(),
          industry: (industryEl.value || "").trim(),
          area: (areaEl.value || "").trim(),
          desc: (descEl.value || "").trim(),
          count: total, website: ""
        }, 60000).then(function (d) {
          token = d.token;
          session.token = token;
          session.folderUrl = d.folderUrl || "";
        });
      }

      function prepareAt(i) {
        var p = photos[i - 1];
        if (prepared[p.id]) return Promise.resolve(prepared[p.id]);
        return preparePhoto(p.file).then(function (ph) {
          if (ph) prepared[p.id] = ph;
          return ph;
        });
      }

      function uploadOne(i) {
        var p = photos[i - 1];
        sayUpload("사진 " + i + "/" + total + " 준비하는 중…", "info");
        return prepareAt(i).then(function (ph) {
          if (!ph) {
            throw new Error("사진 " + i + "번째(" + (p.file.name || "이름 없음") + ")를 읽지 못했습니다. 다른 사진으로 바꿔 주세요.");
          }
          sayUpload("사진 " + i + "/" + total + " 올리는 중…", "info");
          return blobToBase64(ph.blob).then(function (b64) {
            return callApi({
              kind: "photo", action: "upload", token: token, index: i,
              name: ph.name, type: ph.type, data: b64,
              caption: String(p.caption || "").trim().slice(0, CAPTION_MAX)
            }, 120000);
          }).then(function () { session.uploaded[i] = true; });
        }).catch(function (err) {
          if (err && !err.photoIndex) err.photoIndex = i;
          throw err;
        });
      }

      function loop(list, k) {
        if (k >= list.length) return Promise.resolve();
        return uploadOne(list[k]).then(function () { return loop(list, k + 1); });
      }

      startSession().then(function () {
        var todo = [];
        for (var i = 1; i <= total; i++) if (!session.uploaded[i]) todo.push(i);
        if (!todo.length) return null;
        return loop(todo, 0);
      }).then(function () {
        sayUpload("마무리하는 중…", "info");
        return callApi({ kind: "photo", action: "finish", token: token }, 60000);
      }).then(function (d) {
        sending = false;
        btn.disabled = false;
        btn.textContent = "사진 등록하기";
        form.reset();
        photos = [];
        prepared = {};
        session = null;
        if (input) input.value = "";
        refreshInput();
        renderPreview();
        clearMsg();
        showDone(d);
      }).catch(function (err) {
        sending = false;
        btn.disabled = false;
        var uploadedCount = Object.keys((session && session.uploaded) || {}).length;
        if (uploadedCount > 0 && uploadedCount < total) {
          btn.textContent = "다시 시도 (나머지 " + (total - uploadedCount) + "장)";
        } else {
          btn.textContent = "다시 시도";
        }
        var text = errorText(err);
        if (err && err.photoIndex && text.indexOf("사진 " + err.photoIndex) < 0) {
          text = "사진 " + err.photoIndex + "번째에서 멈췄습니다. " + text;
        }
        if (uploadedCount > 0 && uploadedCount < total) {
          text += " (" + uploadedCount + "장은 이미 저장됐습니다. 다시 시도하면 나머지만 올립니다.)";
        } else if (uploadedCount >= total && total > 0) {
          text += " (사진은 모두 저장됐습니다. 다시 시도하면 마무리만 다시 합니다.)";
        }
        sayUpload(text, "err");
      });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      submitUpload();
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
    var inboxOpened = false;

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
        .then(function (data) {
          if (applyData(data)) {
            sharedPw = pw;
            inboxOpened = true;
            saveSessionPw(pw);
          }
        })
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

    // 다른 탭(글 수정)에서 비밀번호를 먼저 맞췄으면 다시 묻지 않고 바로 연다.
    unlockInboxWithPw = function () {
      if (!sharedPw || inboxOpened) return;
      lastPw = sharedPw;
      loadInbox(sharedPw);
    };
  }

  /* ------------------------------------------------------ 시공사례 글 수정 */
  var textsPanel = document.getElementById("panel-texts");
  if (textsPanel) {
    var tApi = textsPanel.dataset.api || "";
    var metaUrl = textsPanel.dataset.metaUrl || "";
    var tForm = document.getElementById("texts-form");
    var tPw = document.getElementById("texts-pw");
    var tBtn = document.getElementById("texts-btn");
    var tMsg = document.getElementById("texts-msg");
    var tBrowser = document.getElementById("texts-browser");
    var tList = document.getElementById("texts-list");
    var tSearch = document.getElementById("texts-search");
    var tCount = document.getElementById("texts-count");
    var tEditor = document.getElementById("texts-editor");
    var tEdThumb = document.getElementById("to-ed-thumb");
    var tEdTitle = document.getElementById("to-ed-title");
    var tEdSub = document.getElementById("to-ed-sub");
    var tEditForm = document.getElementById("to-form");
    var tName = document.getElementById("to-name");
    var tArea = document.getElementById("to-area");
    var tDate = document.getElementById("to-date");
    var tTagline = document.getElementById("to-tagline");
    var tSummary = document.getElementById("to-summary");
    var tStory = document.getElementById("to-story");
    var tTags = document.getElementById("to-tags");
    var tCaps = document.getElementById("to-caps");
    var tSave = document.getElementById("to-save");
    var tBack = document.getElementById("to-back");
    var tBack2 = document.getElementById("to-back2");
    var tReset = document.getElementById("to-reset");
    var tEditMsg = document.getElementById("to-msg");
    var tDone = document.getElementById("to-done");
    var tView = document.getElementById("to-view");

    var CACHE_KEY = "euratcha_text_overrides_v1";
    var projects = [];
    var bySlug = {};
    var overrides = {};
    var textsVerified = false;
    var textsLoading = false;
    var textsLoaded = false;
    var currentSlug = "";
    var textSaving = false;

    function sayTexts(text, kind) {
      tMsg.textContent = text;
      tMsg.className = "form-msg show " + (kind || "info");
    }
    function clearTextsMsg() {
      tMsg.className = "form-msg";
      tMsg.textContent = "";
    }
    function sayEdit(text, kind) {
      tEditMsg.textContent = text;
      tEditMsg.className = "form-msg show " + (kind || "info");
    }
    function clearEditMsg() {
      tEditMsg.className = "form-msg";
      tEditMsg.textContent = "";
    }
    function el(tag, cls, text) {
      var n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined && text !== null) n.textContent = text;
      return n;
    }

    function tUrl(extra) {
      return tApi + (tApi.indexOf("?") >= 0 ? "&" : "?") + extra;
    }

    function tJsonp(url) {
      return new Promise(function (resolve, reject) {
        var cb = "__euratchaEdit" + Date.now() + Math.floor(Math.random() * 1000);
        var s = document.createElement("script");
        var timer = setTimeout(function () { cleanup(); reject(new Error("timeout")); }, 12000);
        function cleanup() {
          clearTimeout(timer);
          try { delete window[cb]; } catch (err) { window[cb] = undefined; }
          if (s.parentNode) s.parentNode.removeChild(s);
        }
        window[cb] = function (data) { cleanup(); resolve(data); };
        s.onerror = function () { cleanup(); reject(new Error("network")); };
        s.src = url + "&callback=" + cb;
        document.body.appendChild(s);
      });
    }

    function tGet(url) {
      if (typeof fetch !== "function") return tJsonp(url);
      return fetch(url, { method: "GET", redirect: "follow", cache: "no-store" })
        .then(function (res) { if (!res.ok) throw new Error("http"); return res.json(); })
        .catch(function () { return tJsonp(url); });
    }

    function tPost(payload, timeoutMs) {
      if (!tApi) return Promise.reject(new Error("연결 정보가 없습니다."));
      var ctrl = (typeof AbortController !== "undefined") ? new AbortController() : null;
      var timedOut = false;
      var timer = ctrl ? setTimeout(function () { timedOut = true; ctrl.abort(); }, timeoutMs || 45000) : null;
      return fetch(tApi, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow",
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (res) {
        if (timer) clearTimeout(timer);
        return res.text().then(function (text) {
          var data = null;
          try { data = JSON.parse(text); } catch (err) {}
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

    function readLocalOverrides() {
      try {
        var c = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
        if (c && c.overrides && typeof c.overrides === "object") return c.overrides;
      } catch (err) {}
      return null;
    }

    function writeLocalOverrides(obj) {
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), overrides: obj || {} })); } catch (err) {}
    }

    function merged(p) {
      var ov = overrides[p.slug] || null;
      return {
        name: (ov && ov.name) ? ov.name : p.name,
        area: ov ? (ov.area || "") : (p.region || ""),
        tagline: ov ? (ov.tagline || "") : (p.tagline || ""),
        summary: ov ? (ov.summary || "") : (p.summary || ""),
        story: ov ? (ov.story || []) : (p.story || []),
        tags: ov ? (ov.tags || []) : (p.tags || []),
        date: (ov && ov.date) ? ov.date : (p.date || ""),
        captions: (ov && ov.captions) ? ov.captions : {},
        changed: !!ov,
        updatedAt: ov ? (ov.updatedAt || "") : ""
      };
    }

    function loadMeta() {
      if (projects.length) return Promise.resolve();
      return fetch(metaUrl, { cache: "no-cache" }).then(function (r) {
        if (!r.ok) throw new Error("meta");
        return r.json();
      }).then(function (d) {
        projects = (d && d.projects) || [];
        bySlug = {};
        projects.forEach(function (p) { bySlug[p.slug] = p; });
      });
    }

    function loadOverrides() {
      return tGet(tUrl("action=text_overrides&t=" + Date.now())).then(function (d) {
        if (d && d.ok && d.overrides && typeof d.overrides === "object") {
          overrides = d.overrides;
          writeLocalOverrides(overrides);
        }
        return overrides;
      });
    }

    function openTexts() {
      clearTextsMsg();
      tBrowser.hidden = false;
      if (textsLoading) return;
      if (textsLoaded) { renderList(); return; }
      textsLoading = true;
      tList.innerHTML = "";
      tList.appendChild(el("p", "to-empty", "현장 목록을 불러오는 중…"));
      Promise.all([loadMeta(), loadOverrides()]).then(function () {
        textsLoading = false;
        textsLoaded = true;
        renderList();
      }).catch(function () {
        textsLoading = false;
        tList.innerHTML = "";
        tList.appendChild(el("p", "to-empty", "목록을 불러오지 못했습니다. 인터넷 연결을 확인하시고 다시 시도해 주세요."));
      });
    }

    function renderList() {
      var q = (tSearch && tSearch.value ? tSearch.value : "").trim().toLowerCase();
      tList.innerHTML = "";
      var shown = 0;
      projects.forEach(function (p) {
        var v = merged(p);
        var hay = [v.name, v.area, p.industry, v.tagline, v.summary, v.story.join(" "),
                   v.tags.join(" "), v.date].join(" ").toLowerCase();
        if (q && hay.indexOf(q) < 0) return;
        shown++;
        var card = el("button", "to-card" + (v.changed ? " is-edited" : ""));
        card.type = "button";
        card.setAttribute("data-slug", p.slug);
        var im = document.createElement("img");
        im.src = p.cover.thumb;
        im.alt = "";
        im.loading = "lazy";
        im.width = 96;
        im.height = 72;
        card.appendChild(im);
        var body = el("span", "to-card-body");
        var nameRow = el("span", "to-card-name");
        nameRow.appendChild(document.createTextNode(v.name));
        if (v.changed) nameRow.appendChild(el("span", "to-badge", "수정됨"));
        body.appendChild(nameRow);
        body.appendChild(el("span", "to-card-meta", (v.area ? v.area + " · " : "") + p.industry + (v.date ? " · " + v.date : "")));
        if (v.summary) body.appendChild(el("span", "to-card-sum", v.summary));
        card.appendChild(body);
        card.addEventListener("click", function () {
          window.location.href = (p.href || ("/works/" + p.slug + "/")) + "?edit=1";
        });
        var wrap = el("div", "to-card-wrap");
        wrap.appendChild(card);
        var big = document.createElement("a");
        big.className = "to-biglink";
        big.href = (p.href || ("/works/" + p.slug + "/")) + "?edit=1";
        big.appendChild(document.createTextNode("✏️ 큰 사진 보면서 고치기 →"));
        big.setAttribute("aria-label", v.name + " 현장 페이지에서 큰 사진 보면서 글 고치기");
        wrap.appendChild(big);
        tList.appendChild(wrap);
      });
      if (tCount) {
        tCount.textContent = q
          ? "찾은 현장 " + shown + "곳 / 전체 " + projects.length + "곳"
          : "전체 " + projects.length + "곳";
      }
      if (!shown) {
        tList.appendChild(el("p", "to-empty", q
          ? "‘" + tSearch.value.trim() + "’에 맞는 현장이 없습니다. 다른 말로 찾아보세요."
          : "현장 목록이 비어 있습니다."));
      }
    }

    function renderCaps(p, v) {
      tCaps.innerHTML = "";
      p.photos.forEach(function (ph, i) {
        var row = el("div", "to-cap-row");
        row.setAttribute("data-photo-id", ph.id);
        var im = document.createElement("img");
        im.src = ph.thumb;
        im.alt = "";
        im.loading = "lazy";
        var inpId = "to-cap-" + ph.id;
        var lab = el("label", "to-cap-label", "사진 " + (i + 1));
        lab.setAttribute("for", inpId);
        var inp = document.createElement("input");
        inp.type = "text";
        inp.id = inpId;
        inp.className = "to-cap-input";
        inp.maxLength = 200;
        inp.autocomplete = "off";
        inp.placeholder = "예) 야간 점등 모습";
        var edited = v.captions && v.captions[ph.id] ? v.captions[ph.id] : "";
        inp.value = edited || ph.caption || "";
        inp.setAttribute("data-orig", ph.caption || "");
        if (edited && edited !== (ph.caption || "")) row.classList.add("is-changed");
        inp.addEventListener("input", function () {
          row.classList.toggle("is-changed", inp.value.trim() !== (ph.caption || ""));
        });
        row.appendChild(im);
        row.appendChild(lab);
        row.appendChild(inp);
        tCaps.appendChild(row);
      });
    }

    function editorSub(p, v) {
      return (v.area ? v.area + " · " : "") + p.industry + (v.date ? " · " + v.date : "");
    }

    function openEditor(slug) {
      var p = bySlug[slug];
      if (!p) return;
      currentSlug = slug;
      var v = merged(p);
      tBrowser.hidden = true;
      tEditor.hidden = false;
      tEdThumb.src = p.cover.thumb;
      tEdThumb.alt = "";
      tEdTitle.textContent = v.name;
      tEdSub.textContent = editorSub(p, v);
      tName.value = v.name;
      tArea.value = v.area;
      if (tDate) tDate.value = v.date;
      tTagline.value = v.tagline;
      tSummary.value = v.summary;
      tStory.value = v.story.join("\n\n");
      tTags.value = v.tags.join(" ");
      renderCaps(p, v);
      tDone.hidden = true;
      clearEditMsg();
      tReset.hidden = !v.changed;
      tReset.disabled = false;
      tSave.disabled = false;
      tSave.textContent = "저장하기";
      tView.href = p.href;
      try { tEditor.scrollIntoView({ behavior: "smooth", block: "start" }); } catch (err) {}
    }

    function backToList() {
      tEditor.hidden = true;
      tBrowser.hidden = false;
      clearEditMsg();
      currentSlug = "";
      renderList();
    }

    function saveTexts() {
      if (!currentSlug || textSaving) return;
      var p = bySlug[currentSlug];
      var name = tName.value.trim();
      if (!name) { sayEdit("상호를 적어 주세요.", "err"); tName.focus(); return; }
      var captions = {};
      p.photos.forEach(function (ph) {
        var inp = document.getElementById("to-cap-" + ph.id);
        if (!inp) return;
        var c = inp.value.trim();
        if (c) captions[ph.id] = c;
      });
      var payload = {
        kind: "text_edit", action: "save", pw: sharedPw, slug: currentSlug,
        name: name,
        area: tArea.value.trim(),
        tagline: tTagline.value.trim(),
        summary: tSummary.value.trim(),
        story: tStory.value,
        tags: tTags.value,
        date: tDate ? tDate.value.trim() : "",
        captions: captions
      };
      textSaving = true;
      tSave.disabled = true;
      tSave.textContent = "저장하는 중…";
      tDone.hidden = true;
      clearEditMsg();
      tPost(payload, 45000).then(function (d) {
        textSaving = false;
        tSave.disabled = false;
        tSave.textContent = "저장하기";
        if (d && d.override) overrides[currentSlug] = d.override;
        writeLocalOverrides(overrides);
        var v = merged(p);
        tEdTitle.textContent = v.name;
        tEdSub.textContent = editorSub(p, v);
        tReset.hidden = false;
        tView.href = p.href;
        tDone.hidden = false;
        try { tDone.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (err) {}
      }).catch(function (err) {
        textSaving = false;
        tSave.disabled = false;
        tSave.textContent = "저장하기";
        sayEdit((err && err.message) ? err.message : "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", "err");
      });
    }

    function resetTexts() {
      if (!currentSlug || textSaving) return;
      var p = bySlug[currentSlug];
      var nm = merged(p).name;
      if (!window.confirm("‘" + nm + "’ 현장의 글을 원래 글로 되돌릴까요?\n수정한 상호·지역·시공 시기·요약·본문·사진 설명이 모두 처음 내용으로 돌아갑니다.")) return;
      textSaving = true;
      tSave.disabled = true;
      tReset.disabled = true;
      clearEditMsg();
      tPost({ kind: "text_edit", action: "reset", pw: sharedPw, slug: currentSlug }, 45000).then(function () {
        textSaving = false;
        delete overrides[currentSlug];
        writeLocalOverrides(overrides);
        tSave.disabled = false;
        tReset.disabled = false;
        openEditor(currentSlug);
        sayEdit("원래 글로 되돌렸습니다.", "ok");
      }).catch(function (err) {
        textSaving = false;
        tSave.disabled = false;
        tReset.disabled = false;
        sayEdit((err && err.message) ? err.message : "되돌리지 못했습니다. 잠시 후 다시 시도해 주세요.", "err");
      });
    }

    if (tForm) {
      tForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var pw = (tPw.value || "").trim();
        if (!/^\d{4}$/.test(pw)) {
          sayTexts("비밀번호 4자리 숫자를 넣어 주세요.", "err");
          tPw.focus();
          return;
        }
        sayTexts("비밀번호 확인 중…", "info");
        tBtn.disabled = true;
        tBtn.textContent = "여는 중…";
        tGet(tUrl("action=check_pw&pw=" + encodeURIComponent(pw) + "&t=" + Date.now())).then(function (d) {
          tBtn.disabled = false;
          tBtn.textContent = "글 편집 열기";
          if (d && d.ok) {
            tPw.value = "";
            sharedPw = pw;
            saveSessionPw(pw);
            textsVerified = true;
            tForm.hidden = true;
            openTexts();
          } else {
            sayTexts((d && d.error) || "비밀번호를 확인해 주세요.", "err");
            tPw.select();
          }
        }).catch(function () {
          tBtn.disabled = false;
          tBtn.textContent = "글 편집 열기";
          sayTexts("확인하지 못했습니다. 인터넷 연결을 확인하시고 다시 시도해 주세요.", "err");
        });
      });
    }

    if (tEditForm) tEditForm.addEventListener("submit", function (e) { e.preventDefault(); saveTexts(); });
    if (tReset) tReset.addEventListener("click", resetTexts);
    if (tBack) tBack.addEventListener("click", backToList);
    if (tBack2) tBack2.addEventListener("click", backToList);
    if (tSearch) tSearch.addEventListener("input", renderList);

    // 다른 탭(문의 확인)에서 이미 비밀번호를 맞췄으면 다시 묻지 않고 바로 연다.
    unlockTextsWithPw = function () {
      if (!sharedPw || textsVerified) return;
      textsVerified = true;
      tForm.hidden = true;
      openTexts();
    };

    // 현장 페이지 인라인 편집에서 맞춘 비밀번호(같은 탭)가 있으면 다시 묻지 않고 연다.
    var savedPw = readSessionPw();
    if (savedPw) {
      tGet(tUrl("action=check_pw&pw=" + encodeURIComponent(savedPw) + "&t=" + Date.now())).then(function (d) {
        if (d && d.ok) {
          sharedPw = savedPw;
          var active = document.querySelector("[data-tab='texts'][aria-pressed='true']");
          if (active && typeof unlockTextsWithPw === "function") unlockTextsWithPw();
          var activeInbox = document.querySelector("[data-tab='inbox'][aria-pressed='true']");
          if (activeInbox && typeof unlockInboxWithPw === "function") unlockInboxWithPw();
        } else {
          clearSessionPw();
        }
      }).catch(function () {});
    }
  }
})();
