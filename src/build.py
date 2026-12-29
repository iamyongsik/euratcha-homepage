#!/usr/bin/env python3
"""정적 사이트 생성기 — data/projects.json → HTML.

실행:  python3 src/build.py            (사이트 루트 기준 경로)
       BASE=/euratcha-homepage/ python3 src/build.py   (하위 경로 미리보기용)

결과물은 저장소 루트에 바로 떨어진다(빌드 단계 없는 정적 호스팅용).
"""
import json
import os
import shutil
from datetime import date
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

ROOT = Path(__file__).resolve().parent.parent
TPL = ROOT / "src" / "templates"
DATA = ROOT / "data" / "projects.json"
BASE = os.environ.get("BASE", "/")
if not BASE.endswith("/"):
    BASE += "/"
SITE_URL = os.environ.get("SITE_URL", "https://euratcha.co.kr").rstrip("/")
PREVIEW = os.environ.get("PREVIEW") == "1"
# FLAT=1 이면 링크를 'works/' 대신 'works/index.html'로 쓴다(GitHub/jsDelivr 미리보기용).
FLAT = os.environ.get("FLAT") == "1"
# 견적문의 접수 엔드포인트: Google Apps Script 웹앱(스프레드시트 저장 + euratcha@naver.com 알림 메일).
#  - 서버를 따로 붙일 때는 INQUIRY_ENDPOINT=/api/inquiry
INQUIRY_ENDPOINT = os.environ.get(
    "INQUIRY_ENDPOINT",
    "https://script.google.com/macros/s/AKfycbxCbvk-XvqxfQU8QfWE_ZFxGhQd-4lrVep39qxxRk3NKPhwHHkFCOZuuwXiJhZnB6L8vw/exec")
# 관리자 화면 '새 시공사진 등록'도 같은 Apps Script 웹앱(kind=photo)으로 사진을 드라이브·시트에 저장한다(메일 발송 없음).
MAIL = "euratcha@naver.com"
# _headers의 /assets/* 1년 immutable 캐시 때문에 JS·CSS를 바꿀 때는 이 버전 꼬리표를 올린다.
ASSET_V = "20261229g"

env = Environment(loader=FileSystemLoader(TPL), autoescape=select_autoescape(["html"]),
                  trim_blocks=True, lstrip_blocks=True)

data = json.loads(DATA.read_text(encoding="utf-8"))
SITE = data["site"]
# 첫 화면 신뢰 배지: 대표님이 직접 확인해 준 사실만 적는다. 빈 문자열은 표시하지 않는다.
BADGES = [b.strip() for b in SITE.get("badges", []) if isinstance(b, str) and b.strip()]
PROJECTS = data["projects"]
PHOTOS = data["photos"]
STATS = data["stats"]
TAXO = data["taxonomy"]
BY_ID = {p["id"]: p for p in PHOTOS}
BY_SLUG = {p["slug"]: p for p in PROJECTS}

NAV = [
    ("시공사례", "works/"),
    ("시공항목", "works/#items"),
    ("업종별", "works/#industries"),
    ("회사소개", "about/"),
    ("견적문의", "inquiry/"),
]


def url(path=""):
    path = path.lstrip("/")
    if FLAT:
        if path == "" or path.endswith("/"):
            path += "index.html"
    return BASE + path


def asset(path=""):
    return BASE + "assets/" + path.lstrip("/")


def src(path):
    return SITE_URL + "/" + path.lstrip("/")


def absu(path):
    """og:image 등 절대 URL이 필요한 곳."""
    return SITE_URL + "/" + path.lstrip("/")


def fmt(n):
    return f"{n:,}"


def clean_tags(tags):
    seen, out = set(), []
    for t in tags:
        if t not in seen:
            seen.add(t)
            out.append(t)
    return out


env.globals.update(url=url, asset=asset, src=src, site=SITE, fmt=fmt, badges=BADGES,
                   stats=STATS, nav=NAV, taxo=TAXO, projects=PROJECTS, photos=PHOTOS,
                   site_url=SITE_URL, today=date.today().isoformat(), preview=PREVIEW,
                   clean_tags=clean_tags, inquiry_api=INQUIRY_ENDPOINT, v=ASSET_V)


def write(path, text):
    out = ROOT / path
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")
    size = out.stat().st_size
    return f"{path:<40} {size/1024:6.1f}KB"


def photo_ctx(ph):
    """템플릿에서 쓰는 사진 정보 묶음."""
    ar = ph["w"] / ph["h"]
    return dict(
        ph,
        ar=round(ar, 3), ar_box=round(min(max(ar, 0.75), 1.78), 3),
        t_webp=asset(f"img/{ph['id']}-t.webp"),
        t_jpg=asset(f"img/{ph['id']}-t.jpg"),
        l_webp=asset(f"img/{ph['id']}-l.webp"),
        l_jpg=asset(f"img/{ph['id']}-l.jpg"),
        alt=f"{ph['store']} {ph['caption']} 시공 사진",
        href=url(f"works/{ph['id']}/"),
        store_href=url(f"works/{ph['slug']}/"),
    )


def cover_of(slug):
    p = BY_SLUG[slug]
    return photo_ctx(BY_ID[p["cover"]])


def first_photo_with(item):
    for ph in PHOTOS:
        if item in ph["items"]:
            return photo_ctx(ph)
    return None


def project_date(p):
    """현장 시공 시기 — 사진 date 중 가장 늦은 달(YYYY.MM). 자료가 없으면 빈 문자열."""
    ds = sorted(d for d in (BY_ID[x["id"]].get("date", "") for x in p["photos"]) if d)
    return ds[-1].replace("-", ".") if ds else ""


def is_landscape(ph):
    return ph["w"] / ph["h"] >= 1.15


def industry_photo(rows):
    """업종 타일 대표 사진 — 가로 사진 우선(세로 표지 현장은 사진 중 가로 컷)."""
    for p in rows:
        cov = BY_ID[p["cover"]]
        if is_landscape(cov):
            return photo_ctx(cov)
    for p in rows:
        for x in p["photos"]:
            ph = BY_ID[x["id"]]
            if is_landscape(ph):
                return photo_ctx(ph)
    return cover_of(rows[0]["slug"])


def project_card(p):
    """시공사례 목록의 현장 카드(현장 1곳 = 카드 1장)."""
    cover = photo_ctx(BY_ID[p["cover"]])
    p_items = p["items"]
    search = " ".join([
        p["name"], p.get("region") or "", p["industry"], p.get("tagline") or "",
        p.get("summary") or "", " ".join(p_items), " ".join(p.get("tags") or []),
        " ".join(BY_ID[x["id"]]["caption"] for x in p["photos"]),
    ]).lower()
    aria = f"{p['name']} 시공사례 — {p['industry']}"
    if p.get("region"):
        aria += f", {p['region']}"
    aria += f", 사진 {len(p['photos'])}컷"
    # 시공항목별 사진 수 — 항목 필터 때 결과 요약의 '컷'을 사진 기준으로 세기 위해
    item_photos = {}
    for x in p["photos"]:
        for it in BY_ID[x["id"]]["items"]:
            item_photos[it] = item_photos.get(it, 0) + 1
    return dict(
        p=p, slug=p["slug"], name=p["name"], href=url(f"works/{p['slug']}/"),
        industry=p["industry"], region=p.get("region") or "", date=project_date(p),
        items=p_items, item3=p_items[:3], item_more=max(0, len(p_items) - 3),
        count=len(p["photos"]), cover=cover,
        item_photos="|".join(f"{it}={n}" for it, n in item_photos.items()),
        portrait=(cover["w"] / cover["h"] < 0.85),
        has_compare=bool(p.get("compare")),
        summary=p.get("summary") or "", search=search, aria=aria,
    )


def compare_ctx(p):
    """전·후 / 낮·밤 비교 블록 — projects.json의 compare 항목(있는 자료만)."""
    out = []
    for c in p.get("compare") or []:
        b, a = BY_ID.get(c.get("before")), BY_ID.get(c.get("after"))
        if not b or not a:
            continue
        typ = c.get("type", "before_after")
        before_after = typ == "before_after"
        out.append(dict(
            type=typ,
            title=c.get("title") or ("시공 전 → 시공 후" if before_after else "주간 → 야간 점등"),
            eyebrow="Before / After" if before_after else "Day / Night",
            heading="시공 전 ↔ 시공 후" if before_after else "주간 ↔ 야간 점등",
            before=photo_ctx(b), after=photo_ctx(a),
            before_label=c.get("beforeLabel") or ("시공 전" if before_after else "주간"),
            after_label=c.get("afterLabel") or ("시공 후" if before_after else "야간"),
        ))
    return out


def similar_projects(p, n=3):
    """같은 업종 먼저, 같은 시공항목이 겹치는 현장을 보충해 최대 n곳."""
    my_items = set(p["items"])
    cands = []
    for q in PROJECTS:
        if q["slug"] == p["slug"]:
            continue
        same_ind = q["industry"] == p["industry"]
        overlap = len(my_items & set(q["items"]))
        if not same_ind and overlap == 0:
            continue
        cands.append((0 if same_ind else 1, -overlap, PROJECTS.index(q), q))
    cands.sort(key=lambda t: t[:3])
    return [c[3] for c in cands[:n]]


def main():
    logs = []
    ITEM_DESC = {
        "LED채널간판": "글자마다 조명을 넣은 간판. 밤에도 매장 이름이 또렷합니다.",
        "돌출·지주간판": "도로 쪽으로 내미는 간판, 큰 길가에 세우는 지주간판.",
        "스카시·갈바·레이저": "금속을 오려 만든 문자와 후레임. 재료의 질감이 그대로 남습니다.",
        "실내사인": "카운터·벽면·층 안내. 매장 안의 움직임을 정리합니다.",
        "유리썬팅·시트": "유리창에 시트와 썬팅. 안과 밖의 시선을 조절합니다.",
        "현수막·실사출력": "오픈·이벤트 안내를 크게. 필요한 만큼만 만듭니다.",
        "네온·조명사인": "선으로 만드는 빛. 매장 분위기를 바꾸는 사인.",
    }
    ITEM_DESC["스카시·갈바·레이저"] = "금속을 오려 만든 문자와 후레임. 재료의 질감이 그대로 남습니다."
    item_cards = []
    for it in TAXO["items"]:
        ph = first_photo_with(it)
        if ph:
            item_cards.append(dict(name=it, desc=ITEM_DESC.get(it, ""), photo=ph,
                                   count=sum(1 for p in PHOTOS if it in p["items"])))

    industries = []
    for ind in TAXO["industries"]:
        rows = [p for p in PROJECTS if p["industry"] == ind]
        if rows:
            industries.append(dict(name=ind, count=len(rows),
                                   photos=sum(len(p["photos"]) for p in rows),
                                   cover=cover_of(rows[0]["slug"])))

    # 시공사례 목록: 현장 카드 10장(기본) + 사진별 보기 탭 데이터(별도 JSON, 탭 열 때만 받는다)
    proj_cards = [project_card(p) for p in PROJECTS]
    featured_cards = [c for c in proj_cards if c["p"].get("featured")][:3]
    ind_tiles = []
    for ind in TAXO["industries"]:
        rows = [p for p in PROJECTS if p["industry"] == ind]
        if not rows:
            continue
        item_counts_ind = {}
        for p in rows:
            for it in p["items"]:
                item_counts_ind[it] = item_counts_ind.get(it, 0) + 1
        top_items = sorted(item_counts_ind,
                           key=lambda it: (-item_counts_ind[it], TAXO["items"].index(it)))[:3]
        ind_tiles.append(dict(
            name=ind, count=len(rows), photos=sum(len(p["photos"]) for p in rows),
            desc=" · ".join(top_items), photo=industry_photo(rows)))
    item_chips = [dict(name=it, count=sum(1 for p in PROJECTS if it in p["items"]))
                  for it in TAXO["items"]]
    item_chips = [x for x in item_chips if x["count"]]
    photos_json = json.dumps([
        dict(id=p["id"], slug=p["slug"], store=p["store"], caption=p["caption"], industry=p["industry"],
             items=p["items"], tags=BY_SLUG[p["slug"]]["tags"], story=BY_SLUG[p["slug"]]["story"],
             href=url(f"works/{p['id']}/"), storeHref=url(f"works/{p['slug']}/"),
             webp=asset(f"img/{p['id']}-l.webp"), jpg=asset(f"img/{p['id']}-l.jpg"),
             twebp=asset(f"img/{p['id']}-t.webp"), tjpg=asset(f"img/{p['id']}-t.jpg"),
             w=p["lg_w"], h=p["lg_h"], tw=p["thumb_w"], th=p["thumb_h"],
             ar=round(p["lg_w"] / p["lg_h"], 3),
             alt=f"{p['store']} {p['caption']} 시공 사진",
             search=" ".join([p["store"], p["caption"], p["industry"], " ".join(p["items"]),
                              " ".join(BY_SLUG[p["slug"]]["tags"]),
                              BY_SLUG[p["slug"]].get("region") or "",
                              BY_SLUG[p["slug"]].get("summary") or ""]).lower())
        for p in PHOTOS], ensure_ascii=False, separators=(",", ":"))
    write("works/photos.json", photos_json)
    # 관리자 '시공사례 글 수정' 화면용 현장 목록(원문 그대로) — 공개 페이지만의 사실, 비밀번호 없음.
    meta_json = json.dumps({
        "projects": [
            dict(
                slug=p["slug"], name=p["name"], region=p.get("region") or "",
                industry=p["industry"], tagline=p.get("tagline") or "",
                summary=p.get("summary") or "", story=p.get("story") or [],
                tags=p.get("tags") or [], items=p["items"], date=project_date(p),
                href=url(f"works/{p['slug']}/"),
                cover=dict(id=p["cover"], thumb=asset(f"img/{p['cover']}-t.jpg")),
                photos=[dict(id=x["id"], thumb=asset(f"img/{x['id']}-t.jpg"),
                             caption=BY_ID[x["id"]]["caption"]) for x in p["photos"]],
            ) for p in PROJECTS
        ]
    }, ensure_ascii=False, separators=(",", ":"))
    write("works/projects-meta.json", meta_json)
    works_ld = json.dumps({
        "@context": "https://schema.org", "@type": "ItemList",
        "name": f"{SITE['name']} 시공사례", "numberOfItems": len(PROJECTS),
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1,
             "url": absu(f"works/{p['slug']}/"), "name": p["name"]}
            for i, p in enumerate(PROJECTS)],
    }, ensure_ascii=False)
    # ---- 홈
    featured = [p for p in PHOTOS if p.get("featured")][:6]
    rest = [p for p in PHOTOS if p not in featured][:6]
    home_cards = [photo_ctx(p) for p in featured + rest]
    logs.append(write("index.html", env.get_template("home.html.j2").render(
        page="home", title=f"{SITE['name']} | 인천 간판·채널간판 제작·시공",
        description="인천 간판·광고 전문 (주)으랏차. 디자인·채널간판·썬팅·현수막·네온사인을 "
                    "기획부터 디자인·제작·시공까지 직접 합니다.",
        og_image=absu("assets/img/og.jpg"), home_cards=home_cards, item_cards=item_cards,
        industries=industries, projects=PROJECTS, page_path="")))

    # ---- 시공사례 목록
    logs.append(write("works/index.html", env.get_template("works.html.j2").render(
        page="works",
        title=f"시공사례 {STATS['projects']}곳 · {STATS['photos']}컷 | {SITE['name']} 간판 시공 포트폴리오",
        description=f"으랏차가 직접 시공한 간판 현장 {STATS['projects']}곳, 사진 {STATS['photos']}컷. "
                    "업종과 시공 항목으로 찾아보고 현장별 시공 전후와 전체 사진을 확인하세요.",
        og_image=absu("assets/img/og.jpg"), page_path="works/",
        proj_cards=proj_cards, featured_cards=featured_cards, ind_tiles=ind_tiles,
        item_chips=item_chips, photos_json_url=url("works/photos.json"), works_ld=works_ld,
        industries=industries)))

    # ---- 현장(매장)별 페이지
    for p in PROJECTS:
        phs = [photo_ctx(BY_ID[x["id"]]) for x in p["photos"]]
        idx = PROJECTS.index(p)
        prev_p = PROJECTS[idx - 1] if idx > 0 else None
        next_p = PROJECTS[idx + 1] if idx < len(PROJECTS) - 1 else None
        gallery_ld = json.dumps({
            "@context": "https://schema.org", "@type": "ImageGallery",
            "name": f"{p['name']} 시공사례", "url": absu(f"works/{p['slug']}/"),
            "image": [absu(f"assets/img/{x['id']}-l.jpg") for x in p["photos"]],
        }, ensure_ascii=False)
        logs.append(write(f"works/{p['slug']}/index.html", env.get_template("project.html.j2").render(
            page="works", p=p, cards=phs, cover=photo_ctx(BY_ID[p["cover"]]),
            cover_caption=BY_ID[p["cover"]]["caption"], date=project_date(p),
            compares=compare_ctx(p),
            similars=[project_card(q) for q in similar_projects(p)],
            prev_p=prev_p, next_p=next_p, page_path=f"works/{p['slug']}/", gallery_ld=gallery_ld,
            title=f"{p['name']} {p['tagline']} | {SITE['name']} 시공사례",
            description=p["summary"],
            og_image=absu(f"assets/img/{p['cover']}-l.jpg"))))

    # ---- 사진별 상세
    for ph in PHOTOS:
        c = photo_ctx(ph)
        sibs = [photo_ctx(BY_ID[x["id"]]) for x in BY_SLUG[ph["slug"]]["photos"]]
        i = [x["id"] for x in sibs].index(ph["id"])
        prev_ph = sibs[i - 1] if i > 0 else None
        next_ph = sibs[i + 1] if i < len(sibs) - 1 else None
        logs.append(write(f"works/{ph['id']}/index.html", env.get_template("photo.html.j2").render(
            page="works", ph=c, project=BY_SLUG[ph["slug"]], siblings=sibs,
            prev_ph=prev_ph, next_ph=next_ph, page_path=f"works/{ph['id']}/",
            canonical=absu(f"works/{ph['slug']}/"),
            title=f"{ph['store']} {ph['caption']} | {SITE['name']} 시공사례",
            description=ph["summary"],
            og_image=absu(f"assets/img/{ph['id']}-l.jpg"))))

    # ---- 회사소개 / 견적문의 / 관리자 / 404
    logs.append(write("about/index.html", env.get_template("about.html.j2").render(
        page="about", title=f"회사소개 | {SITE['name']} 간판·광고 디자인 제작 시공",
        description=f"{SITE['name']}는 인천 서구에서 간판·광고물을 기획·디자인·제작·시공합니다.",
        og_image=absu("assets/img/og.jpg"), item_cards=item_cards, page_path="about/",
        photo=photo_ctx(BY_ID[BY_SLUG["sushiro"]["cover"]]))))
    logs.append(write("inquiry/index.html", env.get_template("inquiry.html.j2").render(
        page="inquiry", title=f"견적문의 | {SITE['name']} 간판·간판교체 상담",
        description="현장 사진과 연락처를 남겨주시면 확인 후 연락드립니다. 인천·수도권 방문 상담.",
        og_image=absu("assets/img/og.jpg"), page_path="inquiry/",
        inquiry_action=INQUIRY_ENDPOINT)))
    logs.append(write("inquiry/thanks/index.html", env.get_template("thanks.html.j2").render(
        page="inquiry", title=f"문의 접수 완료 | {SITE['name']}", description="",
        og_image="", page_path="inquiry/thanks/")))
    logs.append(write("admin/index.html", env.get_template("admin.html.j2").render(
        page="admin", title=f"관리자 | {SITE['name']}", description="", og_image="",
        page_path="admin/", inquiry_api=INQUIRY_ENDPOINT,
        projects_meta_url=url("works/projects-meta.json"))))
    # 짧은 현장의 길게 보강한 수정안 — 대표님이 보고 승인(버튼)해야만 라이브에 반영된다.
    # (data/proposals.json은 수정안 원본이고, 승인 전에는 사이트 본문 어디에도 쓰이지 않는다.)
    prop_file = ROOT / "data" / "proposals.json"
    proposals_ctx = []
    if prop_file.exists():
        prop_data = json.loads(prop_file.read_text(encoding="utf-8"))
        for it in prop_data.get("proposals", []):
            pp = BY_SLUG.get(it.get("slug"))
            if not pp:
                continue
            proposals_ctx.append(dict(
                slug=it["slug"], name=pp["name"], region=pp.get("region") or "",
                industry=pp.get("industry") or "", tags=pp.get("tags") or [],
                cover=asset(f"img/{pp['cover']}-t.jpg"), photos=len(pp["photos"]),
                href=url(f"works/{it['slug']}/"), note=it.get("note") or "",
                now=dict(tagline=pp.get("tagline") or "", summary=pp.get("summary") or "",
                         story=pp.get("story") or []),
                proposal=dict(tagline=it.get("tagline") or pp.get("tagline") or "",
                              summary=it.get("summary") or pp.get("summary") or "",
                              story=it.get("story") or pp.get("story") or [])))
    logs.append(write("admin/proposals/index.html", env.get_template("proposals.html.j2").render(
        page="admin", title=f"시공사례 수정안 보기 | {SITE['name']}", description="", og_image="",
        page_path="admin/proposals/", inquiry_api=INQUIRY_ENDPOINT,
        proposals_json=json.dumps(proposals_ctx, ensure_ascii=False).replace("</", "<\\/"),
        proposals_count=len(proposals_ctx))))
    logs.append(write("404.html", env.get_template("404.html.j2").render(
        page="", title=f"페이지를 찾을 수 없습니다 | {SITE['name']}", description="",
        og_image=absu("assets/img/og.jpg"), page_path="404.html")))

    # ---- sitemap / robots / _headers / CNAME
    # 사진별 페이지는 canonical로 현장 페이지에 정리하므로 sitemap에는 현장 페이지만 싣는다.
    urls = [("", "1.0"), ("works/", "0.9")] + \
           [(f"works/{p['slug']}/", "0.8") for p in PROJECTS] + \
           [("about/", "0.6"), ("inquiry/", "0.8")]
    sm = ['<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u, pr in urls:
        sm += ["  <url>", f"    <loc>{SITE_URL}/{u}</loc>",
               f"    <lastmod>{date.today().isoformat()}</lastmod>",
               f"    <priority>{pr}</priority>", "  </url>"]
    sm.append("</urlset>")
    write("sitemap.xml", "\n".join(sm) + "\n")
    write("robots.txt",
          "User-agent: *\nAllow: /\nDisallow: /admin/\n\n"
          f"Sitemap: {SITE_URL}/sitemap.xml\n")
    write("_headers",
          "/*\n  X-Frame-Options: SAMEORIGIN\n  X-Content-Type-Options: nosniff\n"
          "  Referrer-Policy: strict-origin-when-cross-origin\n"
          "  Permissions-Policy: geolocation=(), microphone=(), camera=()\n\n"
          "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n")

    for line in logs:
        print(line)
    print(f"\n총 {len(logs)}쪽 · 현장 {STATS['projects']}곳 · 사진 {STATS['photos']}컷 "
          f"· BASE={BASE}")


if __name__ == "__main__":
    main()
