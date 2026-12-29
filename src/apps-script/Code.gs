/**
 * (주)으랏차 홈페이지 접수 웹앱 — 견적문의 + 시공사진 등록
 *
 *  doPost
 *   - 문의(기본): 스프레드시트 '문의' 탭에 한 줄 저장 + euratcha@naver.com 알림 메일 발송
 *   - 시공사진(kind:'photo'): action = start → upload(사진 1장씩, 사진별 설명 포함) → finish
 *       · 구글 드라이브 '으랏차_시공사진_접수' 아래에 접수별 폴더를 만들어 사진 저장
 *       · 폴더 안에 _접수정보.json(상호·항목·사진별 설명 목록)도 함께 기록
 *       · 스프레드시트 '시공사진접수' 탭에 한 줄로 기록 (메일 발송 없음)
 *   - 시공사례 글 수정(kind:'text_edit'): action = save → '시공사례글수정' 탭에 현장(slug)별 한 줄 저장(있으면 덮어씀)
 *                                       action = reset → 해당 slug 행 삭제(원래 글로 되돌리기)
 *   - 시공사진 자동 게시용 상태 변경(kind:'photo', action:'set_status', pw 필요): 자동 게시 스크립트(src/auto_publish.py)가 게시 결과를 시트 '상태' 칸에 기록
 *  doGet  : ?pw=비밀번호 가 맞으면 최근 문의 목록을 JSON(또는 JSONP)으로 반환
 *           ?action=text_overrides → 공개: 수정된 시공사례 글 목록(비밀번호 불필요, JSONP callback 지원)
 *           ?action=photo_queue → 공개: 자동 게시 대기(상태 '완료')·내리기 요청(상태 '내림…') 접수 건 목록(비밀번호 불필요)
 *           ?action=check_pw&pw=… → 관리자 비밀번호 확인용
 */
var SHEET_ID = '1G20rW0kEFGujb1PsMxDbLK8Lq2nMu0dzXAtMoeek-hE';
var SHEET_NAME = '문의';
var ADMIN_PW = '0813';
var NOTIFY_TO = 'euratcha@naver.com';
var MAX_ROWS = 100;

/* ---- 시공사진 등록 ---- */
var PHOTO_FOLDER_ID = '1Islti3eGoppEG3OiBJ_cpIQnR3IBT9xF';   // 드라이브 '으랏차_시공사진_접수'
var PHOTO_FOLDER_NAME = '으랏차_시공사진_접수';
var PHOTO_SHEET_NAME = '시공사진접수';
var PHOTO_HEADERS = ['접수시각', '상호', '시공항목', '업종', '지역', '설명', '사진수', '상태', '사진 폴더', '사진 파일 링크', '사진 목록(JSON)', '접수번호'];
var PHOTO_INFO_FILE = '_접수정보.json';
var PHOTO_CAPTION_MAX = 200;
var PHOTO_MAX_COUNT = 10;
var PHOTO_MAX_BYTES = 5 * 1024 * 1024;                        // 사진 한 장 최대 5MB
var PHOTO_SESSION_PREFIX = 'photo_sess_';
var PHOTO_SESSION_TTL_MS = 24 * 60 * 60 * 1000;               // 24시간 지난 임시 세션 정리

/* ---- 시공사례 글 수정(관리자) ---- */
var TEXT_SHEET_NAME = '시공사례글수정';
var TEXT_HEADERS = ['slug', '수정시각', '상호(name)', '지역(area)', '한줄요약(tagline)', '목록요약(summary)', '본문(story_json)', '태그(tags_json)', '사진캡션(captions_json)', '시공시기(date)'];
var TEXT_MAX_NAME = 60;
var TEXT_MAX_AREA = 60;
var TEXT_MAX_TAGLINE = 120;
var TEXT_MAX_SUMMARY = 300;
var TEXT_MAX_PARAS = 10;
var TEXT_MAX_PARA = 800;
var TEXT_MAX_TAGS = 15;
var TEXT_MAX_TAG = 30;
var TEXT_MAX_CAPTIONS = 80;
var TEXT_MAX_CAPTION = 200;
var TEXT_MAX_DATE = 20;

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSheet_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(['접수시각', '이름', '연락처', '서비스', '문의내용', '유입경로']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function fmtNow_() {
  return Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
}

function str_(v, max) {
  var s = (v === null || v === undefined) ? '' : String(v).trim();
  if (max && s.length > max) s = s.substring(0, max);
  return s;
}

function cellText_(v, tz) {
  if (v instanceof Date) {
    // appendRow 시 날짜로 해석된 값(초기 행)은 UTC 기준으로 원래 적은 시각이 복원된다.
    return Utilities.formatDate(v, 'UTC', 'yyyy-MM-dd HH:mm');
  }
  return str_(v);
}

function parseBody_(e) {
  var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '';
  if (raw) {
    var t = raw.replace(/^\s+/, '');
    if (t.charAt(0) === '{') {
      try { return JSON.parse(t); } catch (err) {}
    }
  }
  return (e && e.parameter) ? e.parameter : {};
}

function doPost(e) {
  try {
    var p = parseBody_(e);
    if (str_(p.website)) return jsonOut_({ ok: true });
    if (str_(p.kind) === 'photo') return handlePhoto_(p);
    if (str_(p.kind) === 'text_edit') return handleTextEdit_(p);

    var name = str_(p.name || p['이름·상호'], 60);
    var tel = str_(p.tel || p['연락처'], 30);
    var service = str_(p.service || p['문의분야'], 40);
    var area = str_(p.area || p['시공지역'], 60);
    var title = str_(p.title || p['작업명'], 80);
    var message = str_(p.message || p['문의내용'], 4000);
    var source = str_(p.source, 120) || '홈페이지';
    if (!name || !tel || !message) {
      return jsonOut_({ ok: false, error: '필수 항목이 빠졌습니다.' });
    }

    var photos = [];
    if (Array.isArray(p.photos)) {
      photos = p.photos.slice(0, 5).filter(function (x) {
        return x && x.data && x.type && /^image\//.test(x.type);
      });
    }

    var lines = [];
    lines.push('이름·상호: ' + name);
    lines.push('연락처: ' + tel);
    lines.push('서비스: ' + service);
    if (area) lines.push('시공지역: ' + area);
    if (title) lines.push('작업명: ' + title);
    if (source) lines.push('유입경로: ' + source);
    lines.push('접수시각: ' + fmtNow_());
    lines.push('');
    lines.push(message);
    if (photos.length) {
      lines.push('');
      lines.push('첨부사진: ' + photos.length + '장');
    }
    var bodyText = lines.join('\n');

    var details = [];
    if (area) details.push('시공지역: ' + area);
    if (title) details.push('작업명: ' + title);
    if (photos.length) details.push('첨부사진: ' + photos.length + '장');
    var sheetBody = message;
    if (details.length) sheetBody += '\n\n[' + details.join(' / ') + ']';

    var attachments = [];
    photos.forEach(function (ph, i) {
      var ext = (String(ph.type).split('/')[1] || 'jpg').replace(/[^a-z0-9]/gi, '');
      try {
        attachments.push(Utilities.newBlob(
          Utilities.base64Decode(ph.data), ph.type, '사진' + (i + 1) + '.' + ext));
      } catch (err) {}
    });

    var sheet = getSheet_();
    var row = sheet.getLastRow() + 1;
    sheet.getRange(row, 1).setNumberFormat('@');
    sheet.getRange(row, 1, 1, 6).setValues([[fmtNow_(), name, tel, service, sheetBody, source]]);

    var mailOpts = {
      to: NOTIFY_TO,
      subject: '[으랏차] 새 견적문의 - ' + name,
      body: bodyText
    };
    if (attachments.length) mailOpts.attachments = attachments;
    MailApp.sendEmail(mailOpts);

    return jsonOut_({ ok: true });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doGet(e) {
  var cb = (e && e.parameter) ? e.parameter.callback : '';
  var respond = function (obj) {
    if (cb && /^[A-Za-z_$][\w$]*$/.test(cb)) {
      return ContentService.createTextOutput(cb + '(' + JSON.stringify(obj) + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return jsonOut_(obj);
  };

  var pw = str_((e && e.parameter) ? e.parameter.pw : '');
  var action = str_((e && e.parameter) ? (e.parameter.action || e.parameter.kind) : '');
  if (action === 'text_overrides') {
    try {
      return respond({ ok: true, overrides: readTextOverrides_() });
    } catch (err) {
      return respond({ ok: false, error: String(err) });
    }
  }
  if (action === 'photo_queue') {
    try {
      return respond({ ok: true, now: fmtNow_(), rows: readPhotoQueue_() });
    } catch (err) {
      return respond({ ok: false, error: String(err) });
    }
  }
  if (action === 'check_pw') {
    return respond(pw === ADMIN_PW
      ? { ok: true }
      : { ok: false, error: '비밀번호를 확인해 주세요.' });
  }
  if (pw !== ADMIN_PW) {
    return respond({ ok: false, error: '비밀번호를 확인해 주세요.' });
  }
  try {
    var sh = getSheet_();
    var values = sh.getDataRange().getValues();
    var tz = sh.getParent().getSpreadsheetTimeZone();
    var rows = [];
    for (var i = values.length - 1; i >= 1 && rows.length < MAX_ROWS; i--) {
      var r = values[i];
      if (!r[0] && !r[1] && !r[4]) continue;
      rows.push({
        time: cellText_(r[0], tz),
        name: str_(r[1]),
        tel: str_(r[2]),
        service: str_(r[3]),
        body: str_(r[4]),
        source: str_(r[5])
      });
    }
    return respond({ ok: true, rows: rows, now: fmtNow_() });
  } catch (err) {
    return respond({ ok: false, error: String(err) });
  }
}

/* ======================================================================
 *  시공사진 등록 (메일 없이 드라이브 저장 + 시트 기록)
 * ====================================================================== */

function handlePhoto_(p) {
  try {
    var action = str_(p.action, 20);
    if (action === 'start') return photoStart_(p);
    if (action === 'upload') return photoUpload_(p);
    if (action === 'finish') return photoFinish_(p);
    if (action === 'set_status') return photoSetStatus_(p);
    return jsonOut_({ ok: false, error: '알 수 없는 요청입니다.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: '저장 중 문제가 생겼습니다: ' + String(err) });
  }
}

/** 시트 '시공사진접수'의 헤더 이름 → 열 번호(1부터) */
function photoHeaderCols_(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return {};
  var hdr = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var cols = {};
  for (var i = 0; i < hdr.length; i++) {
    var k = str_(hdr[i]);
    if (k && !cols[k]) cols[k] = i + 1;
  }
  return cols;
}

/**
 * 자동 게시 대기 목록 — 비밀번호 없이 공개(Pickle 예약 작업이 읽는다).
 *  - 상태가 '완료'인 접수 건(아직 게시 안 됨 → 게시 대기)
 *  - 상태가 '내림'으로 시작하고 아직 '내림 완료'가 아닌 접수 건(홈페이지에서 내리기 요청)
 *  그 밖의 상태(업로드 중·게시됨·자동게시 실패·내림 완료)는 내보내지 않는다.
 */
function readPhotoQueue_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(PHOTO_SHEET_NAME);
  if (!sh) return [];
  var last = sh.getLastRow();
  if (last < 2) return [];
  var cols = photoHeaderCols_(sh);
  if (!cols['접수번호'] || !cols['상태']) return [];
  var width = Math.max(sh.getLastColumn(), 1);
  var values = sh.getRange(2, 1, last - 1, width).getValues();
  var cell = function (r, h) { return cols[h] ? r[cols[h] - 1] : ''; };
  var out = [];
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var token = str_(cell(r, '접수번호'));
    var status = str_(cell(r, '상태'));
    if (!token) continue;
    var takeDown = status.indexOf('내림') === 0 && status.indexOf('내림 완료') !== 0;
    if (status !== '완료' && !takeDown) continue;
    var photos = [];
    var raw = cell(r, '사진 목록(JSON)');
    try {
      var arr = JSON.parse(str_(raw));
      if (Array.isArray(arr)) {
        for (var k = 0; k < arr.length; k++) {
          var f = arr[k] || {};
          photos.push({
            index: parseInt(f.index, 10) || (k + 1),
            fileName: str_(f.fileName),
            caption: str_(f.caption, PHOTO_CAPTION_MAX),
            fileId: str_(f.fileId)
          });
        }
      }
    } catch (err) {}
    out.push({
      token: token,
      time: cellText_(cell(r, '접수시각')),
      store: textCell_(cell(r, '상호')),
      item: textCell_(cell(r, '시공항목')),
      industry: textCell_(cell(r, '업종')),
      area: textCell_(cell(r, '지역')),
      desc: textCell_(cell(r, '설명')),
      status: status,
      photoCount: parseInt(cell(r, '사진수'), 10) || photos.length,
      photos: photos
    });
  }
  return out;
}

/** 자동 게시 스크립트가 게시 결과를 시트 '상태' 칸에 적는다(pw 필요). */
function photoSetStatus_(p) {
  if (str_(p.pw) !== ADMIN_PW) {
    return jsonOut_({ ok: false, error: '비밀번호를 확인해 주세요.' });
  }
  var token = str_(p.token, 64);
  var status = str_(p.status, 120);
  if (!token || !status) return jsonOut_({ ok: false, error: '접수번호와 상태가 필요합니다.' });
  var sheet = getPhotoSheet_();
  var row = findPhotoRow_(sheet, token);
  if (!row) return jsonOut_({ ok: false, error: '접수번호를 찾지 못했습니다.' });
  var cols = photoHeaderCols_(sheet);
  var col = cols['상태'] || 8;
  sheet.getRange(row, col).setNumberFormat('@').setValue(safeCell_(status));
  return jsonOut_({ ok: true, token: token, status: status });
}

function getPhotoSheet_() {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(PHOTO_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(PHOTO_SHEET_NAME);
    sh.appendRow(PHOTO_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, PHOTO_HEADERS.length).setFontWeight('bold');
    sh.setColumnWidth(1, 140);
    sh.setColumnWidth(2, 180);
    sh.setColumnWidth(9, 260);
    sh.setColumnWidth(10, 460);
    sh.setColumnWidth(11, 460);
    sh.setColumnWidth(12, 280);
  }
  return sh;
}

function getPhotoRootFolder_() {
  try {
    return DriveApp.getFolderById(PHOTO_FOLDER_ID);
  } catch (err) {}
  var it = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(PHOTO_FOLDER_NAME);
}

function safeCell_(s) {
  var t = String(s === null || s === undefined ? '' : s);
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return t;
}

function loadPhotoSession_(token) {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  var raw = PropertiesService.getScriptProperties().getProperty(PHOTO_SESSION_PREFIX + token);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (err) { return null; }
}

function savePhotoSession_(token, meta) {
  PropertiesService.getScriptProperties()
    .setProperty(PHOTO_SESSION_PREFIX + token, JSON.stringify(meta));
}

function cleanupPhotoSessions_() {
  try {
    var props = PropertiesService.getScriptProperties();
    var all = props.getProperties();
    var now = new Date().getTime();
    Object.keys(all).forEach(function (k) {
      if (k.indexOf(PHOTO_SESSION_PREFIX) !== 0) return;
      var old = true;
      try {
        var m = JSON.parse(all[k]);
        old = !(m && m.createdAt && (now - m.createdAt) < PHOTO_SESSION_TTL_MS);
      } catch (err) {}
      if (old) props.deleteProperty(k);
    });
  } catch (err) {}
}

function findPhotoRow_(sheet, token) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var vals = sheet.getRange(2, PHOTO_HEADERS.length, last - 1, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (str_(vals[i][0]) === token) return i + 2;
  }
  return 0;
}

function photoList_(meta) {
  var list = [];
  for (var k = 1; k <= meta.expected; k++) {
    var f = meta.files && meta.files[k];
    if (f) {
      list.push({
        index: k,
        fileName: f.name,
        caption: str_(f.caption, PHOTO_CAPTION_MAX),
        fileUrl: f.url,
        fileId: f.id
      });
    }
  }
  return list;
}

function writePhotoRow_(token, meta, status) {
  var sheet = getPhotoSheet_();
  var row = findPhotoRow_(sheet, token);
  if (!row) row = Math.max(sheet.getLastRow() + 1, 2);
  var list = photoList_(meta);
  var lines = list.map(function (f) {
    var num = (f.index < 10 ? '0' : '') + f.index;
    return num + '. ' + f.fileName + (f.caption ? ' — ' + f.caption : '') + '\n    ' + f.fileUrl;
  });
  sheet.getRange(row, 1).setNumberFormat('@');
  sheet.getRange(row, 1, 1, PHOTO_HEADERS.length).setValues([[
    meta.time,
    safeCell_(meta.store),
    safeCell_(meta.item),
    safeCell_(meta.industry),
    safeCell_(meta.area),
    safeCell_(meta.desc),
    list.length,
    status,
    meta.folderUrl,
    lines.join('\n'),
    JSON.stringify(list),
    token
  ]]);
  saveFolderInfo_(meta, status, list);
  return row;
}

function saveFolderInfo_(meta, status, list) {
  try {
    var folder = DriveApp.getFolderById(meta.folderId);
    var info = {
      submittedAt: meta.time,
      store: meta.store,
      item: meta.item,
      industry: meta.industry,
      area: meta.area,
      description: meta.desc,
      photoCount: list.length,
      status: status,
      folderUrl: meta.folderUrl,
      photos: list
    };
    var text = JSON.stringify(info, null, 2);
    var it = folder.getFilesByName(PHOTO_INFO_FILE);
    if (it.hasNext()) {
      it.next().setContent(text);
    } else {
      folder.createFile(Utilities.newBlob(text, 'application/json', PHOTO_INFO_FILE));
    }
  } catch (err) {}
}

function photoStart_(p) {
  var store = str_(p.store, 80);
  if (!store) return jsonOut_({ ok: false, error: '상호를 적어 주세요.' });
  var count = parseInt(p.count, 10) || 0;
  if (count < 1) return jsonOut_({ ok: false, error: '사진을 한 장 이상 골라 주세요.' });
  if (count > PHOTO_MAX_COUNT) {
    return jsonOut_({ ok: false, error: '사진은 한 번에 최대 ' + PHOTO_MAX_COUNT + '장까지 올릴 수 있습니다.' });
  }

  cleanupPhotoSessions_();

  var root = getPhotoRootFolder_();
  var now = new Date();
  var stamp = Utilities.formatDate(now, 'Asia/Seoul', 'yyyyMMdd-HHmm');
  var folderName = stamp + '_' + compactName_(store);
  var sub;
  try {
    sub = root.createFolder(folderName);
  } catch (err) {
    return jsonOut_({ ok: false, error: '드라이브에 폴더를 만들지 못했습니다: ' + String(err) });
  }

  var token = Utilities.getUuid().replace(/-/g, '');
  var meta = {
    createdAt: now.getTime(),
    time: fmtNow_(),
    store: store,
    item: str_(p.item, 120),
    industry: str_(p.industry, 60),
    area: str_(p.area, 60),
    desc: str_(p.desc, 1000),
    expected: count,
    folderId: sub.getId(),
    folderUrl: 'https://drive.google.com/drive/folders/' + sub.getId(),
    files: {},
    finished: false
  };
  savePhotoSession_(token, meta);
  writePhotoRow_(token, meta, '업로드 중');
  return jsonOut_({ ok: true, token: token, folderUrl: meta.folderUrl });
}

function compactName_(s) {
  var t = String(s || '').replace(/[\\\/:*?"<>|#%{}\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/^\.+/, '');
  if (t.length > 40) t = t.substring(0, 40);
  return t || '현장';
}

function photoUpload_(p) {
  var token = str_(p.token, 64);
  var meta = loadPhotoSession_(token);
  if (!meta) {
    return jsonOut_({ ok: false, error: '접수 시간이 지났습니다. 처음부터 다시 시도해 주세요.' });
  }
  var index = parseInt(p.index, 10);
  if (!(index >= 1 && index <= meta.expected)) {
    return jsonOut_({ ok: false, error: '사진 번호가 맞지 않습니다.' });
  }

  var data = String(p.data || '');
  if (data.slice(0, 5) === 'data:') {
    var comma = data.indexOf(',');
    data = comma >= 0 ? data.slice(comma + 1) : '';
  }
  if (!data) return jsonOut_({ ok: false, error: '사진 데이터가 비어 있습니다.' });

  var type = str_(p.type, 60) || 'image/jpeg';
  if (!/^image\//.test(type)) type = 'image/jpeg';
  if (type === 'image/jpg') type = 'image/jpeg';

  var bytes;
  try {
    bytes = Utilities.base64Decode(data);
  } catch (err) {
    return jsonOut_({ ok: false, error: '사진 데이터를 읽지 못했습니다.' });
  }
  if (bytes.length < 10) return jsonOut_({ ok: false, error: '사진 데이터가 비어 있습니다.' });
  if (bytes.length > PHOTO_MAX_BYTES) {
    return jsonOut_({
      ok: false,
      error: '사진 한 장이 너무 큽니다(' + Math.round(bytes.length / 1024 / 100) / 10 + 'MB). ' + (index + 1) + '번째 사진을 줄여 주세요.'
    });
  }

  var ext = type.split('/')[1].replace(/[^a-z0-9]/gi, '').toLowerCase() || 'jpg';
  if (ext === 'jpeg' || ext === 'mpo') ext = 'jpg';
  var num = (index < 10 ? '0' : '') + index;
  var filename = num + '_' + compactName_(meta.store) + '.' + ext;

  var folder = DriveApp.getFolderById(meta.folderId);
  // 같은 번호로 다시 올리면(재시도) 이전 파일은 휴지통으로 보내고 새 파일로 교체
  var old = meta.files && meta.files[index];
  if (old && old.id) {
    try { DriveApp.getFileById(old.id).setTrashed(true); } catch (err) {}
  }
  var caption = str_(p.caption, PHOTO_CAPTION_MAX);
  var blob = Utilities.newBlob(bytes, type, filename);
  var file = folder.createFile(blob);
  try { if (caption) file.setDescription(caption); } catch (err) {}
  // 자동 게시 스크립트(src/auto_publish.py)가 사진을 내려받을 수 있게 '링크 있는 사람 누구나 보기'로 둔다.
  // 홈페이지에 어차피 공개될 시공사진이다. 파일 주소(링크)를 아는 사람만 열 수 있다.
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {}
  if (!meta.files) meta.files = {};
  meta.files[index] = {
    id: file.getId(),
    name: filename,
    url: 'https://drive.google.com/file/d/' + file.getId() + '/view',
    size: bytes.length,
    caption: caption
  };
  meta.finished = false;
  savePhotoSession_(token, meta);

  var count = 0;
  for (var k = 1; k <= meta.expected; k++) if (meta.files[k]) count++;
  writePhotoRow_(token, meta, '업로드 중 (' + count + '/' + meta.expected + ')');

  return jsonOut_({
    ok: true,
    index: index,
    name: filename,
    url: meta.files[index].url,
    caption: caption,
    count: count,
    expected: meta.expected
  });
}

/**
 * (선택) 업로드가 끝나면 GitHub Actions(워크플로 auto-publish.yml)를 곧바로 깨운다 — repository_dispatch.
 * 스크립트 속성에 GITHUB_DISPATCH_TOKEN(fine-grained PAT, 이 저장소 Contents: read and write)을
 * 넣어 두면 동작하고, 없으면 아무 일도 하지 않는다. 없어도 예약 작업(5분마다)이 자동 게시를 처리한다.
 */
function notifyGitHub_(eventType) {
  try {
    var token = PropertiesService.getScriptProperties().getProperty('GITHUB_DISPATCH_TOKEN');
    if (!token) return;
    UrlFetchApp.fetch('https://api.github.com/repos/iamyongsik/euratcha-homepage/dispatches', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
      payload: JSON.stringify({ event_type: eventType || 'photo_queue' }),
      muteHttpExceptions: true
    });
  } catch (err) {}
}

function photoFinish_(p) {
  var token = str_(p.token, 64);
  var meta = loadPhotoSession_(token);
  if (!meta) {
    return jsonOut_({ ok: false, error: '접수 시간이 지났습니다. 처음부터 다시 시도해 주세요.' });
  }
  var list = photoList_(meta);
  if (!list.length) {
    return jsonOut_({ ok: false, error: '저장된 사진이 없습니다.' });
  }
  var complete = list.length >= meta.expected;
  meta.finished = true;
  savePhotoSession_(token, meta);
  writePhotoRow_(token, meta, complete ? '완료' : '일부만 저장 (' + list.length + '/' + meta.expected + ')');
  if (complete) notifyGitHub_('photo_queue');
  return jsonOut_({
    ok: true,
    complete: complete,
    count: list.length,
    expected: meta.expected,
    store: meta.store,
    time: meta.time,
    folderUrl: meta.folderUrl,
    files: list
  });
}

/* ======================================================================
 *  시공사례 글 수정(관리자) — 스프레드시트 '시공사례글수정' 탭에 slug별 한 줄 저장
 * ====================================================================== */

function handleTextEdit_(p) {
  if (str_(p.pw) !== ADMIN_PW) {
    return jsonOut_({ ok: false, error: '비밀번호를 확인해 주세요.' });
  }
  var action = str_(p.action, 20);
  try {
    if (action === 'save') return textSave_(p);
    if (action === 'reset') return textReset_(p);
    return jsonOut_({ ok: false, error: '알 수 없는 요청입니다.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: '저장 중 문제가 생겼습니다: ' + String(err) });
  }
}

function getTextSheet_(create) {
  var ss = SpreadsheetApp.openById(SHEET_ID);
  var sh = ss.getSheetByName(TEXT_SHEET_NAME);
  if (!sh && create) {
    sh = ss.insertSheet(TEXT_SHEET_NAME);
    sh.appendRow(TEXT_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, TEXT_HEADERS.length).setFontWeight('bold');
    sh.setColumnWidth(1, 130);
    sh.setColumnWidth(2, 140);
    sh.setColumnWidth(3, 170);
    sh.setColumnWidth(4, 120);
    sh.setColumnWidth(5, 320);
    sh.setColumnWidth(6, 320);
    sh.setColumnWidth(7, 460);
    sh.setColumnWidth(8, 300);
    sh.setColumnWidth(9, 460);
    sh.setColumnWidth(10, 140);
  }
  return sh;
}

/** 헤더 1행의 이름 → 열 번호(1부터). 시트 헤더가 어떤 순서·개수여도 이름으로 찾는다. */
function textHeaderCols_(sheet) {
  var lastCol = sheet.getLastColumn();
  if (lastCol < 1) return {};
  var hdr = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var cols = {};
  for (var i = 0; i < hdr.length; i++) {
    var k = str_(hdr[i]);
    if (k && !cols[k]) cols[k] = i + 1;
  }
  return cols;
}

/** 예전 9열 시트에 새 열(시공시기(date))이 없으면 헤더 행 끝에 자동으로 붙인다. 기존 행은 그대로 둔다. */
function ensureTextHeaders_(sheet) {
  var cols = textHeaderCols_(sheet);
  var next = sheet.getLastColumn() + 1;
  var added = false;
  for (var i = 0; i < TEXT_HEADERS.length; i++) {
    var h = TEXT_HEADERS[i];
    if (!cols[h]) {
      sheet.getRange(1, next).setValue(h).setFontWeight('bold');
      cols[h] = next;
      next++;
      added = true;
    }
  }
  if (added) {
    sheet.setFrozenRows(1);
    if (cols['시공시기(date)']) {
      try { sheet.setColumnWidth(cols['시공시기(date)'], 140); } catch (err) {}
    }
  }
  return cols;
}

function textCell_(v) {
  var s = str_(v);
  // 시트 수식 방지용으로 붙인 맨 앞 작은따옴표 제거 (=, +, -, @ 로 시작하는 글)
  if (/^'[=+\-@]/.test(s)) s = s.substring(1);
  return s;
}

function parseJsonArr_(v) {
  var s = str_(v);
  if (!s) return [];
  try {
    var a = JSON.parse(s);
    if (!Array.isArray(a)) return [];
    var out = [];
    for (var i = 0; i < a.length; i++) {
      var t = str_(a[i]);
      if (t) out.push(t);
    }
    return out;
  } catch (err) {
    return [];
  }
}

function parseJsonObj_(v) {
  var s = str_(v);
  if (!s) return {};
  try {
    var o = JSON.parse(s);
    return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {};
  } catch (err) {
    return {};
  }
}

function normStory_(v) {
  var list = [];
  if (Array.isArray(v)) list = v;
  else if (typeof v === 'string') list = v.split(/\n\s*\n/);
  var out = [];
  for (var i = 0; i < list.length && out.length < TEXT_MAX_PARAS; i++) {
    var s = String(list[i] === null || list[i] === undefined ? '' : list[i])
      .replace(/\r/g, '').replace(/\s*\n\s*/g, ' ').trim();
    if (s.length > TEXT_MAX_PARA) s = s.substring(0, TEXT_MAX_PARA);
    if (s) out.push(s);
  }
  return out;
}

function normTags_(v) {
  var joined = Array.isArray(v) ? v.join(',') : (typeof v === 'string' ? v : '');
  var parts = joined.split(/[,\s]+/);
  var seen = {};
  var out = [];
  for (var i = 0; i < parts.length && out.length < TEXT_MAX_TAGS; i++) {
    var t = str_(parts[i], TEXT_MAX_TAG);
    if (!t || seen[t]) continue;
    seen[t] = true;
    out.push(t);
  }
  return out;
}

function normCaptions_(v) {
  var out = {};
  if (!v || typeof v !== 'object') return out;
  var keys = Object.keys(v);
  for (var i = 0; i < keys.length && i < TEXT_MAX_CAPTIONS; i++) {
    var k = String(keys[i]);
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(k)) continue;
    var c = str_(v[k], TEXT_MAX_CAPTION).replace(/\s*\n\s*/g, ' ');
    if (c) out[k] = c;
  }
  return out;
}

function findTextRow_(sheet, slug) {
  var last = sheet.getLastRow();
  if (last < 2) return 0;
  var vals = sheet.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) {
    if (str_(vals[i][0]) === slug) return i + 2;
  }
  return 0;
}

function readTextOverrides_() {
  var out = {};
  var sh = getTextSheet_(false);
  if (!sh) return out;
  var last = sh.getLastRow();
  if (last < 2) return out;
  var cols = textHeaderCols_(sh);
  if (!cols['slug']) return out;
  var width = Math.max(sh.getLastColumn(), 1);
  var values = sh.getRange(2, 1, last - 1, width).getValues();
  var cell = function (r, h) { return cols[h] ? r[cols[h] - 1] : ''; };
  for (var i = 0; i < values.length; i++) {
    var r = values[i];
    var slug = str_(cell(r, 'slug'));
    if (!slug) continue;
    out[slug] = {
      name: textCell_(cell(r, '상호(name)')),
      area: textCell_(cell(r, '지역(area)')),
      tagline: textCell_(cell(r, '한줄요약(tagline)')),
      summary: textCell_(cell(r, '목록요약(summary)')),
      story: parseJsonArr_(cell(r, '본문(story_json)')),
      tags: parseJsonArr_(cell(r, '태그(tags_json)')),
      captions: parseJsonObj_(cell(r, '사진캡션(captions_json)')),
      date: textCell_(cell(r, '시공시기(date)')),
      updatedAt: cellText_(cell(r, '수정시각'))
    };
  }
  return out;
}

function textSave_(p) {
  var slug = str_(p.slug, 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug)) {
    return jsonOut_({ ok: false, error: '현장 주소가 올바르지 않습니다.' });
  }
  var name = str_(p.name, TEXT_MAX_NAME);
  if (!name) return jsonOut_({ ok: false, error: '상호를 적어 주세요.' });
  var area = str_(p.area, TEXT_MAX_AREA);
  var tagline = str_(p.tagline, TEXT_MAX_TAGLINE);
  var summary = str_(p.summary, TEXT_MAX_SUMMARY);
  var story = normStory_(p.story);
  var tags = normTags_(p.tags);
  var captions = normCaptions_(p.captions);
  var date = str_(p.date, TEXT_MAX_DATE).replace(/\s*\n\s*/g, ' ');

  var sheet = getTextSheet_(true);
  var cols = ensureTextHeaders_(sheet);
  var row = findTextRow_(sheet, slug);
  if (!row) row = Math.max(sheet.getLastRow() + 1, 2);
  var now = fmtNow_();
  var width = Math.max(sheet.getLastColumn(), TEXT_HEADERS.length);
  var outRow = [];
  for (var i = 0; i < width; i++) outRow.push('');
  var put = function (h, v) { if (cols[h]) outRow[cols[h] - 1] = v; };
  put('slug', slug);
  put('수정시각', now);
  put('상호(name)', safeCell_(name));
  put('지역(area)', safeCell_(area));
  put('한줄요약(tagline)', safeCell_(tagline));
  put('목록요약(summary)', safeCell_(summary));
  put('본문(story_json)', JSON.stringify(story));
  put('태그(tags_json)', JSON.stringify(tags));
  put('사진캡션(captions_json)', JSON.stringify(captions));
  put('시공시기(date)', safeCell_(date));
  sheet.getRange(row, 1, 1, width).setNumberFormat('@');
  sheet.getRange(row, 1, 1, width).setValues([outRow]);
  return jsonOut_({
    ok: true, slug: slug, updatedAt: now,
    override: {
      name: name, area: area, tagline: tagline, summary: summary,
      story: story, tags: tags, captions: captions, date: date, updatedAt: now
    }
  });
}

function textReset_(p) {
  var slug = str_(p.slug, 60).toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(slug)) {
    return jsonOut_({ ok: false, error: '현장 주소가 올바르지 않습니다.' });
  }
  var sheet = getTextSheet_(false);
  if (sheet) {
    var row = findTextRow_(sheet, slug);
    if (row) sheet.deleteRow(row);
  }
  return jsonOut_({ ok: true, slug: slug, reset: true });
}

/** 드라이브 연결·권한 확인용 (스크립트 편집기에서 실행 → Drive 권한 승인) */
function checkPhotoFolder() {
  var f = getPhotoRootFolder_();
  var t = f.createFolder('_권한확인_삭제용_' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd-HHmmss'));
  var name = t.getName();
  t.setTrashed(true);
  return f.getName() + ' / ' + f.getUrl() + ' / 쓰기확인: ' + name;
}
