#!/usr/bin/env python3
"""관리자(/admin/)가 올린 시공사진을 홈페이지 시공사례에 자동으로 게시한다.

Pickle 예약 작업(scheduled-actions/🖼️-시공사진-자동-게시)의 check.sh가 5분마다 접수 목록을 보고
게시 대기·내림 요청이 있을 때만 실행을 열어 이 스크립트를 돌린다. GitHub Actions(워크플로
auto-publish.yml)에서 돌려도 된다.

  1. Apps Script doGet?action=photo_queue (공개 API, 개인정보 없음)로 접수 목록을 읽는다.
       - 상태 '완료'      → 아직 게시 안 된 접수 건(게시 대기)
       - 상태 '내림…'     → 홈페이지에서 내려 달라는 요청
  2. 대기 건마다
       - 내용 점검(상호·설명·사진 수·테스트 글 여부 등) → 문제가 있으면 건너뛰고 사유 기록
       - 구글 드라이브에서 사진 내려받기 (파일이 '링크 있는 사람 누구나 보기'로 공개돼 있음)
       - 과하지 않게 사진 보정 → assets/img/{id}-t/l.webp·jpg 생성 (build_images.py와 같은 규격)
       - data/projects.json 에 현장(project)과 사진(photos) 추가
  3. src/build.py 로 사이트 다시 빌드
  4. data/auto_publish_state.json(접수번호 → 게시 결과) 갱신 + 커밋 + main 푸시
  5. GitHub Pages 빌드를 API로 다시 요청하고 끝날 때까지 기다림
  6. 결과를 시트 '시공사진접수' 의 '상태' 칸에 기록(POST kind=photo action=set_status)
       - 게시됨 (slug) / 자동게시 보류: <사유> / 내림 완료 / 자동게시 실패: <사유>

환경변수:
  PHOTO_QUEUE_URL  Apps Script 웹앱 주소 (기본값: 홈페이지가 쓰는 주소)
  ADMIN_PW         시트 상태 기록용 관리자 비밀번호 (Code.gs와 같은 값, 공개 저장소에 이미 있음)
  GITHUB_ACTIONS=true, GH_TOKEN, GITHUB_REPOSITORY  GitHub Actions에서 돌 때만 있음 (Pages 빌드 요청·대기용)
"""
import datetime
import io
import json
import os
import re
import shutil
import subprocess
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps, ImageStat

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "projects.json"
STATE = ROOT / "data" / "auto_publish_state.json"
IMG = ROOT / "assets" / "img"
ORIG = ROOT / "data" / "auto_originals"

sys.path.insert(0, str(ROOT / "src"))
from build_images import LARGE, THUMB, resize_long, save_pair  # noqa: E402

QUEUE_URL = os.environ.get(
    "PHOTO_QUEUE_URL",
    "https://script.google.com/macros/s/AKfycbxCbvk-XvqxfQU8QfWE_ZFxGhQd-4lrVep39qxxRk3NKPhwHHkFCOZuuwXiJhZnB6L8vw/exec")
ADMIN_PW = os.environ.get("ADMIN_PW", "0813")
GH_TOKEN = os.environ.get("GH_TOKEN", "")
REPO = os.environ.get("GITHUB_REPOSITORY", "")
KST = datetime.timezone(datetime.timedelta(hours=9))

MAX_ATTEMPTS = 3                    # 일시적 실패는 다음 실행에서 다시 시도(최대 3번)
TAXONOMY_ITEMS_FALLBACK = ["LED채널간판", "돌출·지주간판", "스카시·갈바·레이저",
                           "실내사인", "유리썬팅·시트", "현수막·실사출력", "네온·조명사인"]
TEST_WORDS = ["테스트", "test", "지우기용", "ui검증", "검증용"]


def now_kst():
    return datetime.datetime.now(KST).strftime("%Y-%m-%d %H:%M")


# --------------------------------------------------------------------- HTTP

def http(url, data=None, headers=None, timeout=40):
    req = urllib.request.Request(url, data=data, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read(), dict(r.headers)


def fetch_queue():
    url = QUEUE_URL + "?action=photo_queue&t=" + str(int(time.time() * 1000))
    for attempt in range(3):
        try:
            _, body, _ = http(url, headers={"Accept": "application/json",
                                            "User-Agent": "euratcha-auto-publish/1.0"})
            d = json.loads(body.decode("utf-8"))
            if not d.get("ok"):
                raise RuntimeError("photo_queue 응답 오류: " + str(d.get("error")))
            return d
        except Exception as e:     # noqa: BLE001
            if attempt == 2:
                raise RuntimeError("접수 목록을 읽지 못했습니다: " + str(e))
            time.sleep(3)


def post_status(token, status):
    payload = json.dumps({"kind": "photo", "action": "set_status", "pw": ADMIN_PW,
                          "token": token, "status": status}).encode("utf-8")
    try:
        _, body, _ = http(QUEUE_URL, data=payload,
                          headers={"Content-Type": "text/plain;charset=utf-8",
                                   "User-Agent": "euratcha-auto-publish/1.0"})
        d = json.loads(body.decode("utf-8"))
        if not d.get("ok"):
            print(f"  [경고] 시트 상태 기록 실패({token[:8]} → {status}): {d.get('error')}")
            return False
        print(f"  시트 상태 기록: {token[:8]}… → {status}")
        return True
    except Exception as e:     # noqa: BLE001
        print(f"  [경고] 시트 상태 기록 실패({token[:8]} → {status}): {e}")
        return False


def download_drive(file_id):
    """Drive 공개 파일('링크 있는 사람 누구나 보기') 내려받기 → bytes."""
    last_err = None
    urls = [
        f"https://drive.google.com/uc?export=download&id={file_id}",
        f"https://drive.usercontent.google.com/download?id={file_id}&export=download&confirm=t",
    ]
    for url in urls:
        for attempt in range(2):
            try:
                _, body, _ = http(url, headers={"User-Agent": "Mozilla/5.0"})
                if len(body) > 200 and (body[:2] == b"\xff\xd8" or body[:4] == b"\x89PNG"
                                        or body[:4] == b"RIFF"):
                    return body
                last_err = f"이미지가 아닌 응답({len(body)} bytes, {body[:40]!r})"
            except Exception as e:     # noqa: BLE001
                last_err = str(e)
            time.sleep(1)
    raise RuntimeError(last_err or "다운로드 실패")


# --------------------------------------------------------------------- 로마자 (slug)

_INITIAL = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"]
_MEDIAL = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u",
           "wo", "we", "wi", "yu", "eu", "ui", "i"]
_FINAL = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "p", "l", "l", "p", "l",
          "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"]


def romanize_word(word):
    out = []
    for ch in str(word or ""):
        code = ord(ch)
        if 0xAC00 <= code <= 0xD7A3:
            s = code - 0xAC00
            out.append(_INITIAL[s // 588] + _MEDIAL[(s % 588) // 28] + _FINAL[s % 28])
        elif ch.isascii() and ch.isalnum():
            out.append(ch.lower())
        else:
            out.append("-")
    return re.sub(r"[^a-z0-9]+", "", "".join(out))


def romanize(text):
    words = [w for w in (romanize_word(x) for x in str(text or "").split()) if w]
    if not words:
        return ""
    s = "-".join(words)
    if len(s) > 36:
        first = words[0][:24]
        last = words[-1][:14] if len(words) > 1 else ""
        if last and last != first:
            s = first + "-" + last
        else:
            s = s[:36]
    return s.strip("-")


def unique_slug(store, taken):
    base = romanize(store) or ("site-" + datetime.datetime.now(KST).strftime("%Y%m%d"))
    slug = base
    n = 2
    while slug in taken:
        slug = f"{base}-{n}"
        n += 1
    return slug


# --------------------------------------------------------------------- 분류 규칙

INDUSTRY_RULES = [
    ("카페·베이커리", ["카페", "커피", "베이커리", "제과", "빵집", "디저트", "베이글", "도넛"]),
    ("병원·의원", ["병원", "의원", "치과", "한의원", "약국", "의료", "클리닉"]),
    ("뷰티·미용", ["미용", "헤어", "네일", "피부", "뷰티", "살롱", "바버"]),
    ("학원·교육", ["학원", "교육", "어린이집", "유치원", "학교", "학습", "과외", "교습"]),
    ("기타(종교·공공)", ["교회", "성당", "사찰", "종교", "공공", "관공서", "복지", "주민센터"]),
    ("판매·소매", ["판매", "소매", "마트", "편의점", "상점", "슈퍼", "매장판매"]),
    ("음식점·주점", ["음식", "식당", "술집", "주점", "고깃집", "삼겹살", "이자카야", "스시", "초밥",
                  "횟집", "돈까스", "분식", "치킨", "피자", "고기", "호프", "펍", "국밥", "카레"]),
    ("프랜차이즈·기업", ["프랜차이즈", "기업", "회사", "공장", "빌딩", "타워", "오피스", "물류",
                    "세차", "디테일링", "커튼", "블라인드", "인포", "푸드랩"]),
]
INDUSTRY_FALLBACK = "프랜차이즈·기업"


def map_industry(text, taxonomy):
    t = str(text or "")
    tl = t.lower()
    for name, words in INDUSTRY_RULES:
        if name not in taxonomy:
            continue
        for w in words:
            if w in tl:
                return name
    if INDUSTRY_FALLBACK in taxonomy:
        return INDUSTRY_FALLBACK
    return taxonomy[0]


def map_items(text, taxonomy):
    """대표님이 '시공 항목' 칸에 자유롭게 쓴 글 → 사이트 분류(taxonomy items)."""
    t = str(text or "")
    tl = t.lower()
    t_lit = t.replace("비조명", "")
    found = set()
    if re.search(r"led|전광", tl) or re.search(r"채널|큐브|박스", t):
        found.add("LED채널간판")
    if re.search(r"지주|돌출|포인트|원형", t):
        found.add("돌출·지주간판")
    if re.search(r"스카시|갈바|레이저|발봉|후레임|프레임|철판", t):
        found.add("스카시·갈바·레이저")
    if re.search(r"실내|아트월|게시판|인포|라이트박스|안내", t):
        found.add("실내사인")
    if re.search(r"썬팅|유리|라텍스|시트", t):
        found.add("유리썬팅·시트")
    if re.search(r"현수막|플렉스|실사출력|천갈이", t) or ("실사" in t and "썬팅" not in t):
        found.add("현수막·실사출력")
    if re.search(r"네온|후광|경관|조명", t_lit):
        found.add("네온·조명사인")
    if not found and "간판" in t:
        found.add("돌출·지주간판")
    return [x for x in taxonomy if x in found]


# --------------------------------------------------------------------- 사진 보정

def auto_retouch(im):
    """과하지 않게: 색 치우침(화이트밸런스)은 클 때만 ±2%, 밝기는 어두울 때만 +2~3%,
    대비·채도 소폭, 언샤프. 밝은/어두운 사진(야간·점등)은 밝기를 건드리지 않는다."""
    im = im.convert("RGB")
    arr = np.asarray(im).astype(np.float32)
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
    mean_l = float(lum.mean())
    std_l = float(lum.std())
    hi = float((lum >= 245).mean())
    lo = float((lum <= 15).mean())

    # 1) 화이트밸런스 — 전체 평균색이 크게 치우쳤을 때만 아주 약하게
    r, g, b = [float(arr[..., i].mean()) for i in range(3)]
    gray = (r + g + b) / 3.0
    if 50 < mean_l < 220 and gray > 10:
        cast = max(abs(r - g), abs(g - b), abs(r - b)) / gray
        if cast > 0.05:
            ch = []
            for i in range(3):
                m = max(float(arr[..., i].mean()), 1.0)
                f = (gray / m) ** 0.35
                f = min(max(f, 0.98), 1.02)
                ch.append(np.clip(arr[..., i] * f, 0, 255))
            arr = np.stack(ch, axis=-1)
            im = Image.fromarray(arr.round().astype(np.uint8), "RGB")
            arr = np.asarray(im).astype(np.float32)

    # 2) 소프트 오토컨트라스트(6%)
    if not (hi > 0.06 or lo > 0.15):
        p_lo = np.percentile(arr, 0.5, axis=(0, 1))
        p_hi = np.percentile(arr, 99.5, axis=(0, 1))
        rng = np.maximum(p_hi - p_lo, 1)
        ac = np.clip((arr - p_lo) / rng * 255, 0, 255)
        arr = arr * 0.94 + ac * 0.06
        im = Image.fromarray(arr.round().astype(np.uint8), "RGB")

    # 3) 밝기 — 어두운 사진만 살짝 (하이라이트가 많은 사진은 그대로)
    bright = 1.0
    if hi < 0.02 and 25 < mean_l < 150:
        bright = 1.03
    elif hi < 0.04 and 25 < mean_l < 210:
        bright = 1.02
    if bright != 1.0:
        im = im.point(lambda v: min(255, round(v * bright)))

    # 4) 대비·채도 소폭
    c = 1.04 if std_l >= 30 else 1.05
    im = Image.blend(im.convert("L").convert("RGB"), im, c)
    im = Image.blend(im.convert("L").convert("RGB"), im, 1.05)

    # 5) 언샤프 — 글씨·간판 또렷하게
    im = im.filter(ImageFilter.UnsharpMask(radius=1.2, percent=70, threshold=3))
    return im


# --------------------------------------------------------------------- 글 다듬기

def clean_text(s, maxlen=None):
    s = str(s or "").replace("\r", "").strip()
    s = re.sub(r"[ \t]+", " ", s)
    if maxlen and len(s) > maxlen:
        s = s[:maxlen].strip()
    return s


def first_sentence(text, limit=60):
    t = re.sub(r"\s+", " ", text).strip()
    parts = re.split(r"(?<=[.!?。])\s+", t)
    out = ""
    for p in parts:
        cand = (out + " " + p).strip() if out else p
        if len(cand) >= 10 or len(parts) == 1:
            out = cand
            break
        out = cand
    out = out.strip().rstrip(".!?。").strip()
    if len(out) > limit:
        out = out[:limit].rstrip() + "…"
    return out


def build_text(row):
    store = clean_text(row.get("store"), 60)
    desc = str(row.get("desc") or "").replace("\r", "").strip()
    area = clean_text(row.get("area"), 60)

    paras = [clean_text(p) for p in re.split(r"\n\s*\n", desc) if clean_text(p)]
    if len(paras) <= 1:
        lines = [clean_text(x) for x in desc.split("\n") if clean_text(x)]
        if len(lines) > 1:
            paras = lines
    story = []
    for p in paras[:10]:
        p = re.sub(r"\s*\n\s*", " ", p).strip()
        if p:
            story.append(p[:800])
    if not story and desc:
        story = [clean_text(desc, 800)]

    summary = re.sub(r"\s+", " ", desc).strip()
    if len(summary) > 300:
        summary = summary[:299].rstrip() + "…"
    tagline = first_sentence(desc, 60) or store
    return store, area, desc, tagline, summary, story


def make_tags(store, items, area):
    tags = []

    def add(t):
        if t and t not in tags:
            tags.append(t)

    s = re.sub(r"[^0-9A-Za-z가-힣]", "", store)
    if s:
        add("#" + s[:20])
    for it in items:
        add("#" + it.replace("·", "").replace(" ", ""))
    parts = area.split()
    if parts:
        last = re.sub(r"[^0-9A-Za-z가-힣]", "", parts[-1])
        if last:
            add("#" + last[:16])
    return tags[:15]


# --------------------------------------------------------------------- 점검

def validate(row):
    """게시해도 되는 접수인지 점검. 문제가 있으면 사유 문자열, 괜찮으면 None."""
    store = clean_text(row.get("store"))
    desc = str(row.get("desc") or "").strip()
    if not store:
        return "상호가 비어 있음"
    combined = (store + " " + desc).lower()
    for w in TEST_WORDS:
        if w in combined:
            return "테스트 글로 보임(자동 게시하지 않음)"
    if not desc:
        return "설명(글)이 비어 있음"
    if len(desc.strip()) < 8:
        return "설명이 너무 짧음"
    letters = len(re.findall(r"[가-힣A-Za-z0-9]", desc))
    if letters < 4:
        return "설명을 읽을 수 없음"
    if any(unicodedata.category(c) == "Cc" and c not in "\n\t" for c in desc):
        return "설명에 알 수 없는 문자가 있음"
    if re.search(r"(.)\1{19,}", desc):
        return "설명에 같은 글자가 너무 많이 반복됨"
    photos = sorted(row.get("photos") or [], key=lambda p: p.get("index") or 0)
    if not photos:
        return "사진이 없음"
    if any(not p.get("fileId") for p in photos):
        return "사진 정보가 빠짐"
    cnt = row.get("photoCount") or len(photos)
    if len(photos) < cnt:
        return f"사진이 일부만 올라옴 ({len(photos)}/{cnt})"
    return None


# --------------------------------------------------------------------- 게시 / 내리기

def next_photo_id(data):
    mx = 0
    for p in data["photos"]:
        m = re.match(r"^w(\d+)$", p["id"])
        if m:
            mx = max(mx, int(m.group(1)))
    return mx + 1


def slug_taken(data):
    return {p["slug"] for p in data["projects"]} | {"works", "admin", "about", "inquiry", "assets", "data", "src"}


def insert_photos_index(photos):
    """새 사진은 최신 묶음 맨 앞(첫 현장 sushiro 사진들 바로 뒤)에 넣는다."""
    idx = 0
    for i, p in enumerate(photos):
        if p.get("slug") == "sushiro":
            idx = i + 1
    return idx


def publish_item(row, data, state):
    """한 접수 건을 게시한다. 성공: (slug, n_photos), 보류: raise SkipItem(사유)."""
    token = row["token"]
    reason = validate(row)
    if reason:
        raise SkipItem(reason)
    store, area, desc, tagline, summary, story = build_text(row)
    taxonomy_ind = data["taxonomy"]["industries"]
    taxonomy_it = data["taxonomy"]["items"]
    industry = map_industry(row.get("industry"), taxonomy_ind)
    items = map_items(row.get("item"), taxonomy_it)
    if not items:
        raise SkipItem("시공 항목을 분류하지 못함(시공 항목 칸 확인 필요)")

    slugs = slug_taken(data)
    slug = unique_slug(store, slugs)
    photos = sorted(row["photos"], key=lambda p: p.get("index") or 0)

    # 사진 내려받기 + 확인 (하나라도 실패하면 이 접수는 다음 실행에서 다시 시도)
    blobs = []
    for i, ph in enumerate(photos, 1):
        try:
            blob = download_drive(ph["fileId"])
        except Exception as e:     # noqa: BLE001
            raise RetryLater(f"사진 {i} 내려받기 실패: {e}")
        try:
            with Image.open(io.BytesIO(blob)) as test:
                test.verify()
        except Exception:     # noqa: BLE001
            raise RetryLater(f"사진 {i} 파일이 이미지가 아님")
        blobs.append(blob)

    # 사진 보정 + 웹용 이미지 생성
    date_month = (row.get("time") or "")[:7]
    if not re.match(r"^\d{4}-\d{2}$", date_month):
        date_month = datetime.datetime.now(KST).strftime("%Y-%m")
    orig_dir = ORIG / token
    made = []
    created_files = []
    try:
        orig_dir.mkdir(parents=True, exist_ok=True)
        nid = next_photo_id(data)
        for i, (ph, blob) in enumerate(zip(photos, blobs), 1):
            pid = f"w{nid}"
            nid += 1
            try:
                with Image.open(io.BytesIO(blob)) as raw:
                    im = ImageOps.exif_transpose(raw).convert("RGB")
            except Exception as e:     # noqa: BLE001
                raise RetryLater(f"사진 {i} 열기 실패: {e}")
            if min(im.size) < 200:
                raise SkipItem(f"사진 {i} 크기가 너무 작음({im.size[0]}×{im.size[1]})")

            # 원본 보관(자동 게시된 사진의 출처) — src 필드가 이 파일을 가리킨다
            fname = f"{i:02d}.jpg"
            orig_path = orig_dir / fname
            im.save(orig_path, "JPEG", quality=95, optimize=True)
            created_files.append(orig_path)

            out = auto_retouch(im)
            t = resize_long(out, THUMB)
            save_pair(t, f"{pid}-t")
            lg = resize_long(out, LARGE)
            save_pair(lg, f"{pid}-l", 78, 84)
            for suf in ("-t.webp", "-t.jpg", "-l.webp", "-l.jpg"):
                created_files.append(IMG / (pid + suf))

            caption = clean_text(ph.get("caption"), 200) or f"{store} 시공 사진"
            made.append({
                "id": pid,
                "src": f"data/auto_originals/{token}/{fname}",
                "caption": caption,
                "items": items,
                "w": im.size[0], "h": im.size[1],
                "date": date_month, "featured": False,
                "thumb_w": t.size[0], "thumb_h": t.size[1],
                "lg_w": lg.size[0], "lg_h": lg.size[1],
            })
    except Exception:
        # 중간에 실패하면 이번에 만든 파일을 모두 지워 다음 실행에서 깨끗하게 다시 시도
        for f in created_files:
            try:
                if f.exists():
                    f.unlink()
            except Exception:     # noqa: BLE001
                pass
        try:
            if orig_dir.exists():
                shutil.rmtree(orig_dir)
        except Exception:     # noqa: BLE001
            pass
        raise

    # data/projects.json 반영
    project_photos = []
    for m in made:
        project_photos.append(dict(m))
    cover = made[0]["id"]
    project = dict(
        slug=slug, name=store, region=area, industry=industry,
        tagline=tagline, summary=summary, story=story,
        tags=make_tags(store, items, area), items=items,
        cover=cover, photos=project_photos, featured=False,
    )

    flat = []
    for m in made:
        e = dict(m)
        e.update(store=store, slug=slug, industry=industry, summary=summary)
        flat.append(e)
    at = insert_photos_index(data["photos"])
    data["photos"][at:at] = flat
    data["projects"].append(project)
    data["stats"]["projects"] = len(data["projects"])
    data["stats"]["photos"] = len(data["photos"])
    data["stats"]["industries"] = len({p["industry"] for p in data["projects"]})
    return project


class SkipItem(Exception):
    pass


class RetryLater(Exception):
    pass


def remove_project(slug, data, token=None):
    """현장 하나와 그 사진·이미지 파일·생성 페이지를 지운다."""
    proj = next((p for p in data["projects"] if p["slug"] == slug), None)
    if not proj:
        return None
    ids = [x["id"] for x in proj["photos"]]
    data["projects"] = [p for p in data["projects"] if p["slug"] != slug]
    data["photos"] = [p for p in data["photos"] if p["id"] not in ids and p.get("slug") != slug]
    data["stats"]["projects"] = len(data["projects"])
    data["stats"]["photos"] = len(data["photos"])
    data["stats"]["industries"] = len({p["industry"] for p in data["projects"]})
    for pid in ids:
        for suf in ("-t.webp", "-t.jpg", "-l.webp", "-l.jpg"):
            f = IMG / (pid + suf)
            if f.exists():
                f.unlink()
        d = ROOT / "works" / pid
        if d.exists():
            shutil.rmtree(d)
    d = ROOT / "works" / slug
    if d.exists():
        shutil.rmtree(d)
    src_dirs = set()
    for x in proj["photos"]:
        s = str(x.get("src") or "")
        m = re.match(r"^data/auto_originals/([a-f0-9]{32})/", s)
        if m:
            src_dirs.add(m.group(1))
    for tok in src_dirs:
        d = ORIG / tok
        if d.exists():
            shutil.rmtree(d)
    return proj


# --------------------------------------------------------------------- git / Pages

def run(cmd, check=True, capture=True):
    r = subprocess.run(cmd, cwd=ROOT, text=True, capture_output=capture)
    if check and r.returncode != 0:
        raise RuntimeError("명령 실패: " + " ".join(cmd) + "\n" + (r.stdout or "") + "\n" + (r.stderr or ""))
    return r


def pull_latest():
    r = run(["git", "pull", "--rebase", "--autostash", "origin", "main"], check=False)
    if r.returncode != 0:
        run(["git", "rebase", "--abort"], check=False)
        raise RuntimeError("최신 main을 받지 못했습니다: " + (r.stderr or r.stdout)[-400:])


def commit_and_push(paths, message):
    paths = [p for p in paths if (ROOT / p).exists()]
    run(["git", "add", "-A", "--"] + paths)
    st = run(["git", "status", "--porcelain"]).stdout.strip()
    if not st:
        return None
    run(["git", "commit", "-m", message])
    for attempt in range(3):
        r = run(["git", "push", "origin", "HEAD:main"], check=False)
        if r.returncode == 0:
            return run(["git", "rev-parse", "HEAD"]).stdout.strip()
        print("push 실패, rebase 후 재시도:", (r.stderr or r.stdout)[-300:])
        rb = run(["git", "pull", "--rebase", "--autostash", "origin", "main"], check=False)
        if rb.returncode != 0:
            run(["git", "rebase", "--abort"], check=False)
            raise RuntimeError("push 재시도 중 rebase 충돌: " + (rb.stderr or rb.stdout)[-400:])
    raise RuntimeError("git push 실패")


def gh_api(method, path, body=None):
    if not GH_TOKEN or not REPO:
        return None
    url = "https://api.github.com/repos/" + REPO + path
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": "Bearer " + GH_TOKEN,
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "euratcha-auto-publish/1.0",
        "Content-Type": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            txt = r.read().decode("utf-8")
            return r.status, (json.loads(txt) if txt.strip() else {})
    except urllib.error.HTTPError as e:
        txt = e.read().decode("utf-8", "replace")
        try:
            return e.code, json.loads(txt)
        except Exception:     # noqa: BLE001
            return e.code, {"message": txt[:300]}


def trigger_pages_build(head_sha):
    """GITHUB_TOKEN으로 민 main 푸시는 pages-build-deployment 워크플로를 자동으로 깨우지 않는다.
    그래서 Pages 빌드 API로 직접 다시 빌드를 요청하고 끝날 때까지 기다린다."""
    if not GH_TOKEN or not REPO:
        print("GH_TOKEN 없음 — Pages 빌드 요청을 건너뜁니다.")
        return None
    for _ in range(4):
        code, resp = gh_api("POST", "/pages/builds", {})
        if code in (200, 201):
            bid = resp.get("id")
            print(f"Pages 빌드 요청됨: id={bid} status={resp.get('status')}")
            break
        if code == 409:
            print("Pages 빌드가 이미 진행 중 — 끝나기를 기다린 뒤 다시 요청합니다.")
            time.sleep(10)
            continue
        print(f"Pages 빌드 요청 실패: {code} {str(resp)[:300]}")
        return None
    else:
        return None
    if not bid:
        return None
    for _ in range(36):
        time.sleep(6)
        code, b = gh_api("GET", f"/pages/builds/{bid}")
        if code != 200:
            continue
        st = b.get("status")
        if st == "built":
            print(f"Pages 빌드 완료: {b.get('commit','')[:10]} ({b.get('duration')}ms)")
            return b
        if st == "errored":
            print(f"Pages 빌드 오류: {b.get('error')}")
            return b
    print("Pages 빌드 대기 시간 초과")
    return None


# --------------------------------------------------------------------- main

def load_state():
    if STATE.exists():
        return json.loads(STATE.read_text(encoding="utf-8"))
    return {"version": 1, "updated": "", "items": {}}


def save_state(state):
    state["updated"] = now_kst()
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main():
    os.chdir(ROOT)
    pull_latest()
    q = fetch_queue()
    rows = q.get("rows") or []
    print(f"[{now_kst()}] 접수 목록 {len(rows)}건 (대기 {sum(1 for r in rows if r['status']=='완료')} · 내림 {sum(1 for r in rows if r['status'].startswith('내림'))})")

    state = load_state()
    items = state.setdefault("items", {})
    data = json.loads(DATA.read_text(encoding="utf-8"))
    status_updates = []          # (token, status) — 커밋·푸시 뒤에 시트에 기록
    published, skipped, removed, retry = [], [], [], []
    data_changed = False
    state_changed = False

    # 1) 내림 요청
    for row in rows:
        if not row["status"].startswith("내림"):
            continue
        token = row["token"]
        ent = items.get(token)
        if ent and ent.get("status") == "removed":
            status_updates.append((token, "내림 완료"))
            continue
        if not ent or ent.get("status") != "published":
            status_updates.append((token, "내림 완료(자동 게시 목록에 없는 접수)"))
            continue
        slug = ent.get("slug")
        proj = remove_project(slug, data)
        if proj:
            removed.append((token, slug, proj["name"], len(proj["photos"])))
            print(f"  내림: {slug} ({proj['name']})")
        ent["status"] = "removed"
        ent["removedAt"] = now_kst()
        state_changed = True
        data_changed = True
        status_updates.append((token, "내림 완료"))

    # 2) 게시 대기
    for row in rows:
        if row["status"] != "완료":
            continue
        token = row["token"]
        ent = items.get(token)
        if ent and ent.get("status") in ("published", "removed"):
            # 이미 처리한 접수 — 지난번 시트 상태 기록만 못한 경우 다시 기록
            if ent["status"] == "published":
                status_updates.append((token, f"게시됨 ({ent.get('slug')})"))
            else:
                status_updates.append((token, "내림 완료"))
            continue
        if ent and ent.get("status") == "skipped":
            status_updates.append((token, "자동게시 보류: " + (ent.get("reason") or "내용 확인 필요")))
            continue
        if ent and ent.get("status") == "failed" and (ent.get("attempts") or 0) >= MAX_ATTEMPTS:
            status_updates.append((token, "자동게시 실패: " + (ent.get("reason") or "원인 확인 필요")))
            continue

        try:
            proj = publish_item(row, data, state)
        except SkipItem as e:
            reason = str(e)
            print(f"  보류: {token[:8]}… ({row.get('store')}) — {reason}")
            items[token] = {"status": "skipped", "reason": reason, "at": now_kst(),
                            "store": row.get("store")}
            state_changed = True
            skipped.append((token, row.get("store"), reason))
            status_updates.append((token, "자동게시 보류: " + reason))
            continue
        except RetryLater as e:
            reason = str(e)
            ent = items.get(token) or {"status": "failed", "attempts": 0}
            ent["status"] = "failed"
            ent["attempts"] = int(ent.get("attempts") or 0) + 1
            ent["reason"] = reason
            ent["at"] = now_kst()
            ent["store"] = row.get("store")
            items[token] = ent
            state_changed = True
            print(f"  일시 실패({ent['attempts']}/{MAX_ATTEMPTS}): {token[:8]}… ({row.get('store')}) — {reason}")
            retry.append((token, reason, ent["attempts"]))
            if ent["attempts"] >= MAX_ATTEMPTS:
                status_updates.append((token, "자동게시 실패: " + reason))
            continue

        items[token] = {"status": "published", "slug": proj["slug"], "at": now_kst(),
                        "store": proj["name"], "photos": len(proj["photos"])}
        state_changed = True
        data_changed = True
        published.append((token, proj["slug"], proj["name"], len(proj["photos"])))
        print(f"  게시: {proj['slug']} ({proj['name']}) {len(proj['photos'])}컷 · 업종 {proj['industry']} · 항목 {proj['items']}")
        status_updates.append((token, f"게시됨 ({proj['slug']})"))

    # 3) 반영·빌드·커밋
    commit_sha = None
    paths = ["data/projects.json", "data/auto_publish_state.json", "data/auto_originals",
             "assets/img", "works", "index.html", "about", "admin", "inquiry", "404.html",
             "sitemap.xml", "robots.txt", "_headers", "works/photos.json"]
    if state_changed:
        save_state(state)
    if data_changed:
        DATA.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        print("사이트 빌드 중…")
        r = subprocess.run([sys.executable, str(ROOT / "src" / "build.py")], cwd=ROOT,
                           text=True, capture_output=True)
        if r.returncode != 0:
            raise RuntimeError("build.py 실패: " + (r.stderr or r.stdout)[-800:])
        print(r.stdout.strip().splitlines()[-1] if r.stdout.strip() else "빌드 완료")
    if data_changed or state_changed:
        msgs = []
        if published:
            msgs.append("시공사례 추가(자동): " + ", ".join(f"{n} {c}컷" for _, _, n, c in published))
        if removed:
            msgs.append("시공사례 내림(자동): " + ", ".join(f"{n}({s})" for _, s, n, _ in removed))
        if skipped or retry:
            msgs.append("자동 게시 보류 " + str(len(skipped) + len(retry)) + "건")
        if not msgs:
            msgs.append("시공사진 자동 게시 상태 갱신")
        commit_sha = commit_and_push(paths, "\n".join(msgs))
        if commit_sha:
            print("커밋·푸시:", commit_sha)

    # 4) 시트 상태 기록
    for token, status in status_updates:
        post_status(token, status)

    # 5) Pages 빌드 — GitHub Actions의 GITHUB_TOKEN 푸시는 Pages 빌드를 자동으로 깨우지 않으므로 직접 요청.
    #    Pickle 예약 작업(git push)은 푸시만으로 pages-build-deployment가 자동으로 돈다.
    if commit_sha and os.environ.get("GITHUB_ACTIONS") == "true":
        trigger_pages_build(commit_sha)

    summary = {"published": published, "removed": removed, "skipped": skipped,
               "retry": retry, "commit": commit_sha}
    print("결과:", json.dumps(summary, ensure_ascii=False))
    out = os.environ.get("GITHUB_OUTPUT")
    if out:
        with open(out, "a", encoding="utf-8") as f:
            f.write("pushed=" + ("true" if commit_sha else "false") + "\n")
            f.write("published=" + str(len(published)) + "\n")
            f.write("removed=" + str(len(removed)) + "\n")


if __name__ == "__main__":
    main()
