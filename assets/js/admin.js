/* 관리자 — 탭 전환, 시공사진 등록(드라이브·시트 저장, 사진별 설명), 견적문의 확인 */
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
        sayUpload("저장 완료! '" + d.store + "' 사진 " + d.count + "장이 저장됐습니다.", "ok");
        return;
      }
      doneTitle.textContent = "저장 완료!";
      var text = "'" + (d.store || "") + "' 사진 " + (d.count || 0) + "장이 드라이브에 저장되고, 목록 시트에 기록됐습니다.";
      if (d.expected && d.count < d.expected) {
        text += " (일부만 저장됨: " + d.count + "/" + d.expected + "장)";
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
