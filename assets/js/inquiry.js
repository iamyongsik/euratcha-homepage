/* 견적문의 — 입력 확인, 사진 미리보기·자동 축소, 전송 */
(function () {
  "use strict";
  var form = document.getElementById("inquiry-form");
  if (!form) return;

  var msg = document.getElementById("form-msg");
  var fileInput = document.getElementById("f-files");
  var preview = document.getElementById("preview-list");
  var btn = document.getElementById("submit-btn");
  var MAX_FILES = 5, MAX_EDGE = 1600, TOTAL_LIMIT = 9 * 1024 * 1024;

  /* ?ref=상호 → 작업명 미리 채우기 */
  var ref = new URLSearchParams(location.search).get("ref");
  if (ref) {
    var titleEl = document.getElementById("f-title");
    if (titleEl && !titleEl.value) titleEl.value = ref + " 간판 문의";
  }

  function say(text, kind) {
    msg.textContent = text;
    msg.className = "form-msg show " + (kind || "err");
  }

  function shrink(file, cb) {
    if (!/^image\//.test(file.type)) return cb(file);
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      var w = img.naturalWidth, h = img.naturalHeight;
      var edge = Math.max(w, h);
      if (file.size < 900 * 1024 && edge <= MAX_EDGE) { URL.revokeObjectURL(url); return cb(file); }
      var scale = Math.min(1, MAX_EDGE / edge);
      var canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(function (blob) {
        URL.revokeObjectURL(url);
        if (!blob) return cb(file);
        var name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
        cb(new File([blob], name, { type: "image/jpeg" }));
      }, "image/jpeg", 0.82);
    };
    img.onerror = function () { URL.revokeObjectURL(url); cb(file); };
    img.src = url;
  }

  function refreshInput(files) {
    var dt = new DataTransfer();
    files.forEach(function (f) { dt.items.add(f); });
    fileInput.files = dt.files;
  }

  var current = [];

  if (fileInput) {
    fileInput.addEventListener("change", function () {
      var picked = Array.prototype.slice.call(fileInput.files);
      if (picked.length + current.length > MAX_FILES) {
        say("사진은 최대 " + MAX_FILES + "장까지 올릴 수 있습니다. 많은 사진은 문자·카톡으로 보내주세요.");
        picked = picked.slice(0, MAX_FILES - current.length);
      }
      if (!picked.length) { refreshInput(current); return; }
      var done = 0, out = [];
      picked.forEach(function (f, idx) {
        shrink(f, function (shrunk) {
          out[idx] = shrunk;
          if (++done === picked.length) {
            current = current.concat(out.filter(Boolean));
            refreshInput(current);
            drawPreview();
            var total = current.reduce(function (s, f) { return s + f.size; }, 0);
            if (total > TOTAL_LIMIT) {
              say("사진 용량이 큽니다. 일부만 올리시거나 문자로 보내주세요.", "err");
            } else if (msg.classList.contains("show")) {
              msg.className = "form-msg";
            }
          }
        });
      });
    });
  }

  function drawPreview() {
    if (!preview) return;
    preview.innerHTML = "";
    current.forEach(function (f, i) {
      var fig = document.createElement("figure");
      var im = document.createElement("img");
      im.src = URL.createObjectURL(f);
      im.alt = f.name;
      var del = document.createElement("button");
      del.type = "button";
      del.setAttribute("aria-label", "사진 빼기");
      del.textContent = "×";
      del.addEventListener("click", function () {
        current.splice(i, 1);
        refreshInput(current);
        drawPreview();
      });
      fig.appendChild(im); fig.appendChild(del);
      preview.appendChild(fig);
    });
  }

  function readPhoto(file) {
    return new Promise(function (resolve) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || "");
        var i = s.indexOf(",");
        resolve({ name: file.name, type: file.type, data: i >= 0 ? s.slice(i + 1) : s });
      };
      fr.onerror = function () { resolve(null); };
      fr.readAsDataURL(file);
    });
  }

  function getSource() {
    var params = new URLSearchParams(location.search);
    var ref = params.get("ref");
    if (ref) return ("ref: " + ref).slice(0, 120);
    var r = document.referrer || "";
    if (r) {
      try {
        var u = new URL(r);
        if (u.hostname && u.hostname !== location.hostname) {
          return (u.hostname + u.pathname).slice(0, 120);
        }
      } catch (err) {}
    }
    return "직접 방문";
  }

  var sending = false;

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    if (sending) return;
    var name = document.getElementById("f-name").value.trim();
    var tel = document.getElementById("f-tel").value.trim();
    var body = document.getElementById("f-body").value.trim();
    var consent = document.getElementById("f-consent").checked;

    if (!name) { say("이름 또는 상호를 적어주세요."); document.getElementById("f-name").focus(); return; }
    if (tel.replace(/\D/g, "").length < 8) { say("연락처를 정확히 적어주세요. 예) 010-0000-0000"); document.getElementById("f-tel").focus(); return; }
    if (body.length < 5) { say("원하시는 작업 내용을 조금만 더 적어주세요."); document.getElementById("f-body").focus(); return; }
    if (!consent) { say("개인정보 수집·이용에 동의해 주세요."); return; }

    var checked = form.querySelector('input[name="문의분야"]:checked');
    var payload = {
      name: name,
      tel: tel,
      area: document.getElementById("f-area").value.trim(),
      title: document.getElementById("f-title").value.trim(),
      service: checked ? checked.value : "",
      message: body,
      source: getSource(),
      website: (form.querySelector('input[name="website"]') || {}).value || "",
      photos: []
    };

    sending = true;
    btn.disabled = true;
    btn.textContent = "보내는 중…";
    msg.className = "form-msg";

    Promise.all(current.map(readPhoto)).then(function (photos) {
      payload.photos = photos.filter(Boolean);
      return fetch(form.action, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow"
      });
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = JSON.parse(text); } catch (err) {}
        if (res.ok && data && data.ok) {
          say("접수되었습니다. 빠르면 연락드리겠습니다.", "ok");
          form.reset();
          current = [];
          if (preview) preview.innerHTML = "";
          msg.scrollIntoView({ behavior: "smooth", block: "center" });
        } else {
          throw new Error((data && data.error) || "send failed");
        }
      });
    }).catch(function () {
      var telText = form.dataset.tel || "032-464-8984";
      say("전송에 실패했습니다. 잠시 후 다시 시도해 주시거나 " + telText + " 로 전화 주세요.");
    }).then(function () {
      sending = false;
      btn.disabled = false;
      btn.textContent = "견적 문의 보내기";
    });
  });
})();
