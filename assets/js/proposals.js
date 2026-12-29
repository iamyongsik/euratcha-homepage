/* 시공사례 '수정안 보기' — 짧은 현장의 길게 보강한 수정안을 대표님이 보고
 * 그대로 올리거나(기존 Apps Script text_edit 저장 = 시트 오버라이드 → 라이브 바로 반영),
 * 고쳐서 올리거나, 놔둘 수 있게 한다.
 *  - 비밀번호는 sessionStorage(탭을 닫으면 지워짐)에만 둔다 — 관리자·인라인 편집과 같은 키. */
(function () {
  "use strict";
  var PW_KEY = "euratcha_admin_pw";
  var DISMISS_KEY = "euratcha_proposal_dismiss_v1";
  var meta = document.querySelector('meta[name="euratcha-api"]');
  var api = meta ? (meta.getAttribute("content") || "") : "";
  var dataEl = document.getElementById("pv-data");
  var items = [];
  try { items = JSON.parse(dataEl ? dataEl.textContent : "[]") || []; } catch (e) { items = []; }

  var gate = document.getElementById("pv-gate");
  var pwForm = document.getElementById("pv-pw-form");
  var pwInput = document.getElementById("pv-pw");
  var pwMsg = document.getElementById("pv-pw-msg");
  var listEl = document.getElementById("pv-list");
  var restoreBtn = document.getElementById("pv-restore");
  var overrides = {};
  var pw = "";

  function readPw() { try { return sessionStorage.getItem(PW_KEY) || ""; } catch (e) { return ""; } }
  function savePw(v) { try { sessionStorage.setItem(PW_KEY, v); } catch (e) {} }
  function clearPw() { try { sessionStorage.removeItem(PW_KEY); } catch (e) {} }

  function readDismissed() {
    try { var a = JSON.parse(localStorage.getItem(DISMISS_KEY) || "[]"); return Array.isArray(a) ? a : []; }
    catch (e) { return []; }
  }
  function writeDismissed(a) { try { localStorage.setItem(DISMISS_KEY, JSON.stringify(a)); } catch (e) {} }

  function apiGet(extra) {
    if (!api) return Promise.reject(new Error("연결 정보가 없습니다."));
    var url = api + (api.indexOf("?") >= 0 ? "&" : "?") + extra;
    return fetch(url, { method: "GET", redirect: "follow", cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("http"); return r.json(); });
  }

  function apiPost(payload) {
    if (!api) return Promise.reject(new Error("연결 정보가 없습니다."));
    return fetch(api, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload),
      redirect: "follow"
    }).then(function (res) {
      return res.text().then(function (text) {
        var d = null;
        try { d = JSON.parse(text); } catch (e) {}
        if (!d) throw new Error("서버 응답을 읽지 못했습니다. 잠시 후 다시 시도해 주세요.");
        if (!d.ok) throw new Error(d.error || "저장하지 못했습니다.");
        return d;
      });
    });
  }

  function storyText(arr) { return (arr || []).join("\n\n"); }
  function storyArray(text) {
    var parts = String(text || "").split(/\n\s*\n/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i].replace(/\s*\n\s*/g, " ").trim();
      if (s) out.push(s);
    }
    return out;
  }
  function charCount(arr) {
    var t = (arr || []).join("");
    return t.replace(/\s/g, "").length;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  function buildCard(it) {
    var card = el("article", "pv-card");
    card.setAttribute("data-slug", it.slug);

    var head = el("div", "pv-card-head");
    var img = document.createElement("img");
    img.className = "pv-thumb";
    img.src = it.cover || "";
    img.alt = "";
    img.width = 96; img.height = 96;
    head.appendChild(img);
    var hdiv = el("div");
    var h2 = el("h2", "pv-name", it.name);
    h2.appendChild(el("span", "pv-region", it.region || it.industry || ""));
    hdiv.appendChild(h2);
    var nowChars = charCount(it.now && it.now.story);
    var newChars = charCount(it.proposal && it.proposal.story);
    hdiv.appendChild(el("p", "pv-reason", "본문 " + nowChars + "자 → " + newChars + "자 · 사진 " + it.photos + "컷"));
    head.appendChild(hdiv);
    card.appendChild(head);

    var cols = el("div", "pv-cols");

    // 지금 글
    var nowBox = el("section", "pv-box pv-now");
    nowBox.appendChild(el("h3", null, "지금 글"));
    nowBox.appendChild(el("p", "pv-tagline", (it.now && it.now.tagline) || ""));
    nowBox.appendChild(el("p", "pv-summary", (it.now && it.now.summary) || ""));
    var storyNow = el("div", "pv-story");
    (it.now && it.now.story || []).forEach(function (s) { storyNow.appendChild(el("p", null, s)); });
    nowBox.appendChild(storyNow);
    cols.appendChild(nowBox);

    // 수정안(고칠 수 있음)
    var newBox = el("section", "pv-box pv-new");
    var h3 = el("h3", null, "수정안 ");
    h3.appendChild(el("span", null, "(칸에서 고치셔도 됩니다)"));
    newBox.appendChild(h3);

    var lab1 = el("label", "pv-field-label", "한 줄 요약");
    var inTag = el("input", "pv-in pv-in-tagline");
    inTag.type = "text"; inTag.maxLength = 120; inTag.value = it.proposal.tagline || "";
    lab1.appendChild(inTag); newBox.appendChild(lab1);

    var lab2 = el("label", "pv-field-label", "목록 설명");
    var inSum = el("textarea", "pv-in pv-in-summary");
    inSum.value = it.proposal.summary || "";
    lab2.appendChild(inSum); newBox.appendChild(lab2);

    var lab3 = el("label", "pv-field-label", "본문 (문단 사이는 빈 줄)");
    var inStory = el("textarea", "pv-in pv-in-story");
    inStory.value = storyText(it.proposal.story);
    lab3.appendChild(inStory); newBox.appendChild(lab3);

    cols.appendChild(newBox);
    card.appendChild(cols);

    if (it.note) card.appendChild(el("p", "pv-note", "고친 내용: " + it.note));

    var base = overrides[it.slug] || null;
    var statusLine = el("p", "pv-done-line", base ? "이 현장은 수정본이 이미 올라가 있습니다(아래에서 새로 올리거나 되돌릴 수 있습니다)." : "");
    if (base) statusLine.style.color = "#c99a2e";
    card.appendChild(statusLine);

    var msg = el("p", "pv-msg");
    msg.setAttribute("role", "status");
    card.appendChild(msg);

    var actions = el("div", "pv-actions");
    var applyBtn = el("button", "btn pv-btn pv-apply", "✅ 이대로 올리기");
    applyBtn.type = "button";
    var skipBtn = el("button", "btn ghost pv-btn pv-skip", "⏭ 놔두기");
    skipBtn.type = "button";
    var viewLink = el("a", "btn ghost pv-btn", "현장 페이지 보기 ↗");
    viewLink.href = it.href || "#";
    viewLink.target = "_blank";
    viewLink.rel = "noopener";
    viewLink.hidden = true;
    var resetBtn = el("button", "btn ghost pv-btn pv-reset", "↩ 원래 글로 되돌리기");
    resetBtn.type = "button";
    resetBtn.hidden = !base;
    actions.appendChild(applyBtn);
    actions.appendChild(skipBtn);
    actions.appendChild(viewLink);
    actions.appendChild(resetBtn);
    card.appendChild(actions);

    function say(text, kind) { msg.textContent = text; msg.className = "pv-msg" + (kind ? " " + kind : ""); }

    function dismiss() {
      var a = readDismissed();
      if (a.indexOf(it.slug) < 0) a.push(it.slug);
      writeDismissed(a);
      card.hidden = true;
      restoreBtn.hidden = false;
      updateCount();
    }

    applyBtn.addEventListener("click", function () {
      if (!pw) { showGate(); return; }
      var tagline = inTag.value.trim();
      var summary = inSum.value.trim();
      var story = inStory.value.trim();
      if (!tagline || !summary || !story) { say("한 줄 요약·목록 설명·본문을 모두 채워 주세요.", "err"); return; }
      var tags = (base && base.tags && base.tags.length) ? base.tags : (it.tags || []);
      var payload = {
        kind: "text_edit", action: "save", pw: pw, slug: it.slug,
        name: it.name,
        area: it.region || "",
        tagline: tagline,
        summary: summary,
        story: story,
        tags: tags.join(" "),
        date: base ? (base.date || "") : "",
        captions: (base && base.captions) ? base.captions : {}
      };
      applyBtn.disabled = true;
      applyBtn.textContent = "올리는 중…";
      apiPost(payload).then(function (d) {
        applyBtn.disabled = false;
        applyBtn.textContent = "✅ 이대로 올리기";
        var ov = (d && d.override) ? d.override : {
          name: payload.name, area: payload.area, tagline: payload.tagline, summary: payload.summary,
          story: storyArray(payload.story), tags: tags, captions: payload.captions, date: payload.date
        };
        overrides[it.slug] = ov;
        base = ov;
        card.classList.add("is-done");
        say("올렸습니다! 홈페이지에 바로 반영됐습니다.", "ok");
        viewLink.hidden = false;
        resetBtn.hidden = false;
        statusLine.textContent = "";
      }).catch(function (err) {
        applyBtn.disabled = false;
        applyBtn.textContent = "✅ 이대로 올리기";
        var m = (err && err.message) ? err.message : "저장하지 못했습니다.";
        if (m.indexOf("비밀번호") >= 0) { clearPw(); pw = ""; showGate(); }
        say("올리지 못했습니다: " + m, "err");
      });
    });

    skipBtn.addEventListener("click", dismiss);

    resetBtn.addEventListener("click", function () {
      if (!pw) { showGate(); return; }
      if (!window.confirm("‘" + it.name + "’ 현장을 원래 글(수정 전)로 되돌릴까요?")) return;
      resetBtn.disabled = true;
      apiPost({ kind: "text_edit", action: "reset", pw: pw, slug: it.slug }).then(function () {
        resetBtn.disabled = false;
        delete overrides[it.slug]; base = null;
        resetBtn.hidden = true;
        card.classList.remove("is-done");
        say("원래 글로 되돌렸습니다.", "ok");
      }).catch(function (err) {
        resetBtn.disabled = false;
        say("되돌리지 못했습니다: " + ((err && err.message) || ""), "err");
      });
    });

    return card;
  }

  function updateCount() {
    var cards = listEl.querySelectorAll(".pv-card");
    var left = 0;
    for (var i = 0; i < cards.length; i++) if (!cards[i].hidden) left++;
    var c = document.getElementById("pv-left");
    if (c) c.textContent = String(left);
  }

  function renderList() {
    listEl.textContent = "";
    var dismissed = readDismissed();
    items.forEach(function (it) {
      var card = buildCard(it);
      if (dismissed.indexOf(it.slug) >= 0) card.hidden = true;
      listEl.appendChild(card);
    });
    listEl.hidden = false;
    restoreBtn.hidden = dismissed.length === 0;
    updateCount();
  }

  function showGate() {
    gate.hidden = false;
    listEl.hidden = true;
    if (pwInput) pwInput.focus();
  }

  function unlock() {
    gate.hidden = true;
    renderList();
  }

  pwForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var v = pwInput ? pwInput.value.trim() : "";
    if (!/^\d{4}$/.test(v)) { pwMsg.textContent = "4자리 숫자를 넣어 주세요."; pwMsg.className = "pv-msg err"; return; }
    pwMsg.textContent = "확인하는 중…";
    pwMsg.className = "pv-msg";
    apiGet("action=check_pw&pw=" + encodeURIComponent(v) + "&t=" + Date.now()).then(function (d) {
      if (d && d.ok) {
        pw = v; savePw(v);
        pwMsg.textContent = ""; pwMsg.className = "pv-msg";
        unlock();
      } else {
        pwMsg.textContent = "비밀번호가 맞지 않습니다."; pwMsg.className = "pv-msg err";
      }
    }).catch(function () {
      pwMsg.textContent = "확인하지 못했습니다. 인터넷 연결을 보고 다시 시도해 주세요."; pwMsg.className = "pv-msg err";
    });
  });

  restoreBtn.addEventListener("click", function () {
    writeDismissed([]);
    restoreBtn.hidden = true;
    var cards = listEl.querySelectorAll(".pv-card");
    for (var i = 0; i < cards.length; i++) cards[i].hidden = false;
    updateCount();
  });

  // 이미 오버라이드 목록을 받아 둔 뒤 목록을 그린다.
  function loadOverrides() {
    return apiGet("action=text_overrides&t=" + Date.now())
      .then(function (d) { overrides = (d && d.overrides) || {}; })
      .catch(function () { overrides = {}; });
  }

  var stored = readPw();
  if (stored) {
    apiGet("action=check_pw&pw=" + encodeURIComponent(stored) + "&t=" + Date.now()).then(function (d) {
      if (d && d.ok) { pw = stored; loadOverrides().then(unlock); }
      else { clearPw(); showGate(); }
    }).catch(showGate);
  } else {
    showGate();
  }
})();
