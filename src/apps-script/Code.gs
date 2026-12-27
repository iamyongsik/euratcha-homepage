/**
 * (주)으랏차 홈페이지 접수 웹앱 — 견적문의 + 시공사진 등록
 *
 *  doPost
 *   - 문의(기본): 스프레드시트 '문의' 탭에 한 줄 저장 + euratcha@naver.com 알림 메일 발송
 *   - 시공사진(kind:'photo'): action = start → upload(사진 1장씩, 사진별 설명 포함) → finish
 *       · 구글 드라이브 '으랏차_시공사진_접수' 아래에 접수별 폴더를 만들어 사진 저장
 *       · 폴더 안에 _접수정보.json(상호·항목·사진별 설명 목록)도 함께 기록
 *       · 스프레드시트 '시공사진접수' 탭에 한 줄로 기록 (메일 발송 없음)
 *  doGet  : ?pw=비밀번호 가 맞으면 최근 문의 목록을 JSON(또는 JSONP)으로 반환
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
    return jsonOut_({ ok: false, error: '알 수 없는 요청입니다.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: '저장 중 문제가 생겼습니다: ' + String(err) });
  }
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

/** 드라이브 연결·권한 확인용 (스크립트 편집기에서 실행 → Drive 권한 승인) */
function checkPhotoFolder() {
  var f = getPhotoRootFolder_();
  var t = f.createFolder('_권한확인_삭제용_' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyyMMdd-HHmmss'));
  var name = t.getName();
  t.setTrashed(true);
  return f.getName() + ' / ' + f.getUrl() + ' / 쓰기확인: ' + name;
}
