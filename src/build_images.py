#!/usr/bin/env python3
"""사진 파이프라인 — 원본 백업에서 웹용 이미지를 만든다.

  assets/img/{id}-t.webp|jpg   썸네일(긴 변 720)
  assets/img/{id}-l.webp|jpg   라이트박스(긴 변 1600)
  assets/img/hero-1..4.webp|jpg 첫 화면(1920×1080 크롭)
  assets/img/og.jpg|webp        공유 미리보기(1200×630)
  assets/img/logo.png          로고(투명 PNG, 폭 640)

원본은 읽기만 한다.
"""

import json
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
WS = ROOT.parent
IMG = ROOT / "assets" / "img"
DATA = ROOT / "data" / "projects.json"

THUMB = 720
LARGE = 1600
QUAL_W, QUAL_J = 74, 82

HERO = {  # 파일(백업 기준 상대경로), 초점(x, y 0~1)
    "hero-1": ("backups/euratcha_20261214/live/gallery/26.jpg", (0.55, 0.50)),
    "hero-2": ("backups/euratcha_20261214/live/gallery/39.jpg", (0.50, 0.45)),
    "hero-3": ("backups/euratcha_20261214/live/gallery/27.jpg", (0.45, 0.55)),
    "hero-4": ("backups/euratcha_20261214/live/works/exterior-main.jpg", (0.50, 0.45)),
}


def resize_long(im, long_side):
    w, h = im.size
    if max(w, h) <= long_side:
        return im.copy()
    scale = long_side / max(w, h)
    return im.resize((round(w * scale), round(h * scale)), Image.LANCZOS)


def crop_ratio(im, ratio, focus):
    """중심을 focus로 두고 ratio(가로/세로)로 잘라낸다."""
    w, h = im.size
    if w / h > ratio:                     # 너무 넓다 -> 좌우를 자름
        nw, nh = round(h * ratio), h
    else:
        nw, nh = w, round(w / ratio)
    cx, cy = focus[0] * w, focus[1] * h
    left = min(max(cx - nw / 2, 0), w - nw)
    top = min(max(cy - nh / 2, 0), h - nh)
    return im.crop((round(left), round(top), round(left + nw), round(top + nh)))


def save_pair(im, stem, qual_w=QUAL_W, qual_j=QUAL_J):
    im.save(IMG / f"{stem}.webp", "WEBP", quality=qual_w, method=6)
    im.convert("RGB").save(IMG / f"{stem}.jpg", "JPEG", quality=qual_j,
                           optimize=True, progressive=True)


def main():
    IMG.mkdir(parents=True, exist_ok=True)
    data = json.loads(DATA.read_text(encoding="utf-8"))

    total_t = total_l = 0
    for ph in data["photos"]:
        src = WS / ph["src"]
        with Image.open(src) as raw:
            im = raw.convert("RGB")
            t = resize_long(im, THUMB)
            save_pair(t, f"{ph['id']}-t")
            total_t += (IMG / f"{ph['id']}-t.webp").stat().st_size
            l = resize_long(im, LARGE)
            save_pair(l, f"{ph['id']}-l", 78, 84)
            total_l += (IMG / f"{ph['id']}-l.webp").stat().st_size
            ph["thumb_w"], ph["thumb_h"] = t.size
            ph["lg_w"], ph["lg_h"] = l.size
    for p in data["projects"]:
        for ph in p["photos"]:
            match = next(x for x in data["photos"] if x["id"] == ph["id"])
            ph.update({k: match[k] for k in ("thumb_w", "thumb_h", "lg_w", "lg_h")})
    DATA.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")

    for stem, (rel, focus) in HERO.items():
        with Image.open(WS / rel) as raw:
            im = raw.convert("RGB")
            c = crop_ratio(im, 16 / 9, focus)
            c = c.resize((1920, 1080), Image.LANCZOS)
            save_pair(c, stem, 72, 80)
            if stem == "hero-1":
                og = crop_ratio(im, 1200 / 630, focus).resize((1200, 630), Image.LANCZOS)
                save_pair(og, "og", 78, 84)

    logo = WS / "backups/euratcha_20261214/live/euratcha-logo.png"
    with Image.open(logo) as raw:
        im = raw.convert("RGBA")
        im = im.crop(im.getbbox())
        w = 640
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        im.save(IMG / "logo.png", optimize=True)

    fav = WS / "backups/euratcha_20261214/live/favicon.svg"
    shutil.copy(fav, ROOT / "favicon.svg")

    n = len(data["photos"])
    print(f"사진 {n}장: 썸네일 합계 {total_t/1e6:.2f}MB "
          f"(평균 {total_t/n/1024:.0f}KB), 라이트박스 합계 {total_l/1e6:.2f}MB "
          f"(평균 {total_l/n/1024:.0f}KB)")
    for stem in ["hero-1", "hero-2", "hero-3", "hero-4", "og"]:
        p = IMG / f"{stem}.webp"
        print(f"  {stem}.webp {(IMG/f'{stem}.jpg').stat().st_size/1024:.0f}KB(jpg) / "
              f"{p.stat().st_size/1024:.0f}KB(webp)")


if __name__ == "__main__":
    main()
