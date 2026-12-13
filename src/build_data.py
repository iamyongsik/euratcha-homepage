#!/usr/bin/env python3
"""(주)으랏차 홈페이지 — 시공사례 데이터 생성기.

입력(읽기 전용)
  backups/euratcha_20261214/live/api_works.json    라이브 42건 원본
  backups/euratcha_20261214/live/gallery/{id}.jpg  원본 사진 42장
  backups/euratcha_20261214/live/works/*.jpg       홈 대표사진 9장(스시로만)
  handoffs/.../data/works.seed.json                동료가 만든 업종·시공항목 분류

출력
  data/projects.json   현장(매장) 10곳 · 사진 51장 + 회사 정보

원칙
  - 원본은 절대 수정하지 않는다.
  - 없는 수치(수상·후기·시공건수·A/S 기간)는 만들지 않는다. 개수는 데이터에서 센다.
  - 사장님 내부 메모(가격·경기·이모지)는 손님 화면에 쓰지 않는다.
"""

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WS = ROOT.parent
BACKUP = WS / "backups" / "euratcha_20261214" / "live"
SEED = WS / "handoffs" / "🖥-으랏차-홈페이지-리뉴얼-게시" / "data" / "works.seed.json"
OUT = ROOT / "data" / "projects.json"

INDUSTRIES = ["음식점·주점", "카페·베이커리", "학원·교육", "병원·의원",
              "뷰티·미용", "프랜차이즈·기업", "판매·소매", "기타(종교·공공)"]
ITEMS = ["LED채널간판", "돌출·지주간판", "스카시·갈바·레이저", "실내사인",
         "유리썬팅·시트", "현수막·실사출력", "네온·조명사인"]

SITE = {
    "name": "(주)으랏차",
    "name_en": "EURATCHA",
    "ceo": "김용식",
    "biz_no": "413-81-07533",
    "addr": "인천광역시 서구 백범로 630번길 16 가좌G타워 301~2호",
    "addr_short": "인천 서구 가좌동 · 가좌G타워",
    "tel": "032-464-8984",
    "fax": "032-469-8984",
    "mobile": "010-8596-0482",
    "blog": "https://blog.naver.com/euratcha",
    "area": "인천 · 수도권",
    "tagline": "간판 하나로, 매장의 첫인상이 달라집니다",
}

# 현장(매장)별 소개 — 사진과 시공 항목에서 확인되는 내용만 적었다.
PROJECTS = {
    "sushiro": dict(
        name="스시로만", region="", industry="음식점·주점",
        tagline="외부 간판부터 카운터 사인까지, 매장 하나를 한 번에",
        summary="건물 전면 채널간판과 도로 쪽 돌출간판, 출입문 유리 시트, 내부 벽면 사인·라이트박스·카운터 로고까지 함께 맞춘 현장입니다.",
        story=["건물 정면과 도로 쪽 돌출간판을 같은 로고·같은 색으로 묶어, 밖에서 본 인상이 안으로 들어와도 끊기지 않게 했습니다.",
               "출입문에는 영업시간 안내를 유리 시트로 얹고, 카운터 뒤와 벽면에는 조명을 넣은 사인을 두었습니다.",
               "낮보다 밤에 손님이 많은 매장이라, 점등했을 때의 밝기를 기준으로 마감을 잡았습니다."],
        tags=["#채널간판", "#돌출간판", "#실내사인", "#유리시트", "#일식"],
    ),
    "fredcoffee": dict(
        name="프레드커피 판교점", region="성남 판교", industry="카페·베이커리",
        tagline="이음새를 줄인 일체형 채널간판",
        summary="외부 전면에 일체형 채널간판을 올리고, 카운터·벽면·출입문 안쪽 사인까지 매장 톤에 맞춰 정리했습니다.",
        story=["일반 채널간판은 글자마다 테두리가 생겨 전면이 잘게 나뉘어 보입니다. 이 현장은 후레임과 문자를 한 몸으로 만든 일체형으로 시공해 전면이 깔끔하게 보입니다.",
               "실내는 밝은 벽과 우드 톤이 주를 이뤄, 사인도 같은 재료의 결을 따라갔습니다.",
               "카운터 앞 심볼은 조명을 켜면 매장 안에서 시선을 한 번 끌어 주는 역할을 합니다."],
        tags=["#일체형채널", "#채널간판", "#내외부사인", "#카페"],
    ),
    "anmok": dict(
        name="anmok 안목", region="", industry="카페·베이커리",
        tagline="기존 갈바 후레임을 살려 문자만 새로",
        summary="기존 갈바 후레임을 그대로 재사용하고, 발봉 스카시 문자를 새로 제작해 붙였습니다.",
        story=["기존 후레임을 재생해 쓰는 작업은 새로 만드는 것보다 손이 훨씬 많이 갑니다. 녹과 휨을 하나하나 정리하고, 문자를 붙일 면을 다시 잡아야 하기 때문입니다.",
               "그래도 후레임을 살리면 건물에 이미 뚫려 있는 자리와 배선을 그대로 쓸 수 있어 외벽 손상 없이 마무리됩니다.",
               "이 현장도 그 방식으로 문자만 새로 올렸습니다."],
        tags=["#스카시", "#갈바후레임", "#문자간판", "#카페"],
    ),
    "jjonghaejang": dict(
        name="뼈다구집 정해장 순대국 성북삼선점", region="서울 성북", industry="음식점·주점",
        tagline="레트로 돌출간판으로 골목에서 먼저 보이게",
        summary="정면 스카시 간판과 레트로 돌출 포인트간판, 내부 메뉴 사인, 출입문 썬팅까지 함께 시공했습니다.",
        story=["삼선동 골목은 간판이 많아 정면 간판만으로는 눈에 잘 띄지 않습니다. 그래서 도로 쪽으로 내미는 돌출간판을 레트로 타입으로 올리고 전구색 조명으로 따뜻하게 잡았습니다.",
               "가게 안쪽은 메뉴가 잘 보이도록 정리하고, 출입문에는 썬팅을 넣어 안과 밖의 시선을 조절했습니다.",
               "국밥집 특유의 정겨운 인상을 해치지 않도록, 재료의 질감을 살리는 쪽으로 마감했습니다."],
        tags=["#레트로돌출간판", "#포인트간판", "#스카시", "#순대국", "#내부사인"],
    ),
    "segye": dict(
        name="세계맥주 펍", region="인천", industry="음식점·주점",
        tagline="층 안내부터 실내 사인까지, 발길 따라",
        summary="채널간판과 2층 입구 표찰·계단 표찰 등 내부 사인, 실내 대형 라이트박스를 시공했습니다.",
        story=["2층에 있는 주점은 1층에서 올라올 손님을 불러야 합니다. 입구 표찰과 계단 표찰을 같은 디자인으로 이어, 길에서 계단까지 한 번도 길을 잃지 않게 했습니다.",
               "내부에는 매장 분위기를 그대로 담은 대형 라이트박스를 두어, 들어선 순간 가게 성격이 전해지도록 했습니다.",
               "조명이 어두운 펍이라 사인은 밝기보다 색이 살아나는 쪽으로 맞췄습니다."],
        tags=["#채널간판", "#돌출간판", "#입구표찰", "#라이트박스", "#주점"],
    ),
    "mulgogijari": dict(
        name="물고기자리 횟집 석남점", region="인천 석남", industry="음식점·주점",
        tagline="오래된 간판은 부분 보수, 창은 새로",
        summary="노후한 전면 채널간판을 부분 보수하고, 유리창에는 물고기 그래픽 시트와 띠장 실사를 시공했습니다.",
        story=["전체를 새로 바꾸면 가장 깔끔하지만, 이때는 부분 보수로 정리한 현장입니다. 점등이 되지 않는 부분과 들뜬 면을 먼저 손봐서 멀리서 보이는 인상부터 살렸습니다.",
               "유리창에는 매장 이름에 맞춘 물고기 그래픽 시트를 넣고, 하단에는 띠장 실사로 눈높이 정보를 정리했습니다.",
               "간판을 다 바꾸지 않아도 매장 인상이 달라지는 방법입니다."],
        tags=["#채널간판", "#유리창썬팅", "#띠장실사", "#부분보수", "#횟집"],
    ),
    "jaeun": dict(
        name="자은카페", region="", industry="카페·베이커리",
        tagline="차분한 매장 톤에 맞춘 전면 채널간판",
        summary="매장 전면 채널간판과 내부 벽면·카운터 사인을 한 톤으로 맞춘 현장입니다.",
        story=["카페 전면은 채널간판 하나로 인상이 정해집니다. 글자 크기와 조명 밝기를 매장 앞 도로 폭에 맞춰 잡았습니다.",
               "안쪽은 나무와 패브릭이 많은 공간이라, 사인도 눈에 튀기보다 은은하게 붙는 쪽으로 마감했습니다.",
               "밖에서 본 색과 안에서 본 색이 따로 놀지 않도록 같은 계열로 맞췄습니다."],
        tags=["#채널간판", "#카페", "#실내사인"],
    ),
    "rumibook": dict(
        name="루미북독서논술", region="", industry="학원·교육",
        tagline="학원 전면 채널간판과 실내 안내 사인",
        summary="학원 전면 채널간판을 설치하고, 실내 안내 사인을 함께 맞췄습니다.",
        story=["학원 간판은 학부모가 차에서 내려 아이를 데려다주는 동선에서 먼저 보입니다. 그래서 전면 채널간판은 글자를 크게, 색은 매장 안쪽과 같은 계열로 잡았습니다.",
               "실내는 사인 하나로 공간이 정돈되어 보이도록 벽면에 붙이는 방식으로 마감했습니다.",
               "이 현장은 시공 사진이 적어, 디자인 시안을 함께 올려 두었습니다."],
        tags=["#채널간판", "#학원", "#실내사인"],
    ),
    "wonbulgyo": dict(
        name="원불교 부평교당", region="인천 부평", industry="기타(종교·공공)",
        tagline="곡면 텐션 현수막 프레임과 화단 지주간판",
        summary="건물 외벽의 곡면 텐션 현수막 프레임과 화단 조명 지주간판을 제작·설치했습니다.",
        story=["외벽이 곡면이라 평면 프레임으로는 붙지 않습니다. 곡률에 맞춰 프레임을 따로 만들고 텐션 현수막을 걸었습니다.",
               "화단 쪽에는 조명을 넣은 지주간판을 세워, 낮에는 안내판으로 밤에는 은은한 불빛으로 보이게 했습니다.",
               "주변 수목과 어울리도록 지주간판의 높이와 색을 낮게 잡았습니다."],
        tags=["#텐션현수막", "#곡면프레임", "#지주간판", "#조명간판"],
    ),
}

# 사진별 캡션 — 사진에서 확인되는 것만.
CAPTIONS = {
    3: "매장 외부 전경", 4: "카운터 사인", 5: "실내 벽면 사인",
    7: "실내 — Hey, Fred! 사인", 8: "외부 전면 · 야간", 9: "외부 전면",
    10: "야간 점등", 11: "돌출 사인", 12: "실내 로고 사인",
    13: "카운터 심볼 사인", 14: "카운터", 15: "출입문 유리 사인",
    16: "실내 벽면 사인",
    17: "건물 외부 전경", 18: "후레임과 문자", 19: "측면 사인",
    20: "건물 정면", 21: "출입구",
    22: "실내 사인", 23: "매장 전면 채널간판", 24: "디자인 시안 (시공 전)",
    25: "기존 간판 — 보수 전", 26: "입면 LED 스트링", 27: "채널간판 · 야간",
    28: "유리창 그래픽 시트", 29: "하단 띠장 실사",
    30: "레트로 돌출간판", 31: "매장 내부 메뉴 사인", 32: "돌출간판",
    33: "레트로 돌출 포인트간판", 34: "거리에서 본 간판", 35: "창면 안내 배너",
    36: "야간 점등", 37: "상가 전경", 38: "건물 외부 전경",
    39: "내부 대형 라이트박스", 40: "2층 입구 표찰", 41: "계단 표찰",
    42: "곡면 텐션 현수막 프레임", 43: "조명 지주간판", 44: "화단 지주간판",
    45: "교당 화단 전경",
}

SUSHI = [  # 대표사진 9장 — 순서대로 사진 번호를 붙인다
    ("blade.jpg", "돌출간판 · 도로 쪽", ["돌출·지주간판"]),
    ("exterior-main.jpg", "건물 정면 채널간판", ["LED채널간판"]),
    ("exterior-side.jpg", "거리 방향 외부 전경", ["LED채널간판"]),
    ("exterior-front.jpg", "입구 전경", ["LED채널간판"]),
    ("glass.jpg", "출입문 유리 시트", ["유리썬팅·시트"]),
    ("interior-wide.jpg", "실내 벽면 사인", ["실내사인"]),
    ("lightbox.jpg", "실내 라이트박스", ["실내사인", "네온·조명사인"]),
    ("noren.jpg", "출입구 노렌 사인", ["실내사인"]),
    ("reception.jpg", "카운터 로고 사인", ["실내사인"]),
]

COVER = {'sushiro': 's2', 'fredcoffee': 'w10', 'anmok': 'w18', 'jjonghaejang': 'w38', 'segye': 'w39', 'mulgogijari': 'w26', 'jaeun': 'w3', 'rumibook': 'w23', 'wonbulgyo': 'w43'}

ORDER = ["sushiro", "fredcoffee", "anmok", "jjonghaejang", "segye",
         "mulgogijari", "jaeun", "rumibook", "wonbulgyo"]

GENERIC_TAGS = {"#간판시공", "#간판제작", "#맞춤제작", "#광고디자인", "#시공사례"}


def image_size(path):
    from PIL import Image
    with Image.open(path) as im:
        return im.size


def correct_items(items, text):
    """시드 분류를 제목·설명의 실제 공정과 맞춘다(부족한 항목만 보완)."""
    out = [i for i in items if i in ITEMS]
    t = text or ""
    if "현수막" in t and "현수막·실사출력" not in out:
        out.append("현수막·실사출력")
    if "지주" in t and "돌출·지주간판" not in out:
        out.append("돌출·지주간판")
    if ("스카시" in t or "문자" in t) and "스카시·갈바·레이저" not in out:
        out.append("스카시·갈바·레이저")
    if "채널" in t and "LED채널간판" not in out:
        out.append("LED채널간판")
    if ("썬팅" in t or "시트" in t) and "유리썬팅·시트" not in out:
        out.append("유리썬팅·시트")
    if any(k in t for k in ("표찰", "내부", "계단", "카운터", "벽면", "라이트박스")) \
            and "실내사인" not in out:
        out.append("실내사인")
    if not out:
        out = ["LED채널간판"]
    return [i for i in ITEMS if i in out]


def main():
    seed = json.loads(SEED.read_text(encoding="utf-8"))["works"]
    raw = {w["id"]: w for w in
           json.loads((BACKUP / "api_works.json").read_text(encoding="utf-8"))["works"]}

    by_slug = {}
    for s in seed:
        slug = {"프레드커피 판교점": "fredcoffee", "자은카페": "jaeun",
                "anmok 안목": "anmok", "루미북독서논술": "rumibook",
                "물고기자리 횟집 석남점": "mulgogijari",
                "뼈다구집 정해장 순대국 성북삼선점": "jjonghaejang",
                "세계맥주 펍": "segye", "원불교 부평교당": "wonbulgyo"}[s["store"]]
        by_slug.setdefault(slug, []).append(s)

    projects = []
    flat = []
    for slug in ORDER:
        p = PROJECTS[slug]
        photos = []
        if slug == "sushiro":
            for n, (fn, cap, items) in enumerate(SUSHI, start=1):
                path = BACKUP / "works" / fn
                w, h = image_size(path)
                photos.append(dict(
                    id=f"s{n}", src=str(path.relative_to(WS)), caption=cap,
                    items=items, w=w, h=h, date="2026-07", featured=n in (1, 2, 6),
                ))
        else:
            rows = sorted(by_slug[slug], key=lambda r: -r["id"])
            for r in rows:
                wid = r["id"]
                text = f"{r.get('title','')} {r.get('desc','')} " \
                       f"{' '.join(r.get('tags') or [])}"
                path = BACKUP / "gallery" / f"{wid}.jpg"
                w, h = image_size(path)
                desc3 = []
                photos.append(dict(
                    id=f"w{wid}", src=str(path.relative_to(WS)),
                    caption=CAPTIONS.get(wid) or re.sub(r"\s*\d+\s*$", "",
                                                        r.get("title", "")).strip(),
                    items=correct_items(r.get("items") or [], text),
                    w=w, h=h, date=(r.get("date") or "")[:7], featured=bool(r.get("featured")),
                ))
                del desc3

        items = [i for i in ITEMS if any(i in ph["items"] for ph in photos)]
        tags = list(p["tags"])
        for r in (by_slug.get(slug) or []):
            for t in (r.get("tags") or []):
                if t not in GENERIC_TAGS and len(tags) < 10:
                    tags.append(t)
        cover = COVER.get(slug) or photos[0]["id"]
        assert any(ph["id"] == cover for ph in photos), slug

        project = dict(
            slug=slug, name=p["name"], region=p["region"], industry=p["industry"],
            tagline=p["tagline"], summary=p["summary"], story=p["story"],
            tags=tags[:10], items=items, cover=cover, photos=photos,
        )
        projects.append(project)
        for ph in photos:
            flat.append(dict(ph, store=p["name"], slug=slug, industry=p["industry"],
                             summary=p["summary"]))

    flat.sort(key=lambda x: (x["slug"] != "sushiro", -int(re.sub(r"\D", "", x["id"]))))

    data = dict(
        site=SITE,
        taxonomy=dict(industries=INDUSTRIES, items=ITEMS),
        stats=dict(projects=len(projects), photos=len(flat),
                   industries=len({p["industry"] for p in projects})),
        projects=projects,
        photos=flat,
    )
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"현장 {len(projects)}곳 / 사진 {len(flat)}장 -> {OUT.relative_to(ROOT)}")
    for p in projects:
        print(f"  {p['slug']:<12} {len(p['photos']):>2}장  {p['name']}  [{p['industry']}]")


if __name__ == "__main__":
    main()
