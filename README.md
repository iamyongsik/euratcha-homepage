# (주)으랏차 홈페이지 — euratcha.co.kr

인천 간판·광고 전문 (주)으랏차의 홈페이지입니다. **빌드 도구 없이 그대로 올리는 정적 사이트**입니다.
(ChatGPT Sites에서 옮겨 온 사이트 — 2026-12-14 이전 작업)

## 구성

```
index.html                 홈 (첫 화면 · 최근 시공 · 시공항목 · 업종 · 진행과정 · 회사소개 · FAQ)
works/index.html           시공사례 전체 (업종·시공항목 필터, 검색, 라이트박스, 더보기)
works/{slug}/index.html    현장(매장)별 페이지 — 스시로만, 프레드커피 판교점 …
works/{id}/index.html      사진별 상세 페이지 — 고유 주소로 공유·검색 가능
about/index.html           회사소개 · 진행과정 · A/S · 오시는 길
inquiry/index.html         견적문의 (사진 5장 첨부)
inquiry/thanks/index.html  접수 완료 안내
admin/index.html           사진 등록 요청 · 문의 확인 안내 (검색 비노출)
assets/                    css · js · 사진(webp + jpg)
data/projects.json         시공사례 데이터(현장 9곳 · 사진 51컷)
favicon.svg · sitemap.xml · robots.txt · CNAME · _headers
src/                       생성기(파이썬) — build_data.py, build_images.py, build.py
```

## 다시 만들기 (사진·내용을 고칠 때)

```bash
python3 src/build_data.py      # 백업 원본 → data/projects.json
python3 src/build_images.py    # 원본 사진 → assets/img (썸네일 720px / 큰 사진 1600px, webp+jpg)
python3 src/build.py           # data → HTML 67쪽

# 하위 경로 미리보기
BASE=/euratcha-homepage/ python3 src/build.py
```

원본 사진·데이터는 `../backups/euratcha_20261214/live/` 에 그대로 보관되어 있습니다(읽기 전용).
사진 파이프라인은 원본을 건드리지 않고 사본만 만듭니다.

## 문의 접수 방식

`inquiry/` 폼과 `admin/` 사진등록 폼은 **FormSubmit**(`https://formsubmit.co/euratcha@naver.com`)으로
전송됩니다. 계정·서버가 필요 없고, 접수 내용과 첨부 사진이 메일로 옵니다.

- **처음 한 번**: 첫 전송 때 `euratcha@naver.com` 으로 확인 메일이 갑니다. 그 메일의 확인 링크를 눌러야
  이후 접수가 전달됩니다. (확인 전에는 접수가 보관되지 않습니다)
- 다른 방식으로 바꾸려면: `INQUIRY_ENDPOINT=/api/inquiry python3 src/build.py` 처럼 엔드포인트를 바꿀 수 있습니다.
- 스팸: 폼에 허니팟/필수값 확인이 들어 있습니다. 접수가 늘면 FormSubmit 쪽 캡차(`_captcha=true`)를 켜면 됩니다.

## 호스팅 · 도메인

정적 파일만 있으면 어디든 올라갑니다. 도메인 DNS는 후이즈(whois.co.kr, `iamyongsik`)에서 관리합니다.

- **Netlify** (권장): 사이트 폴더를 끌어다 놓으면 끝. Netlify DNS 네임서버로 바꾸면 도메인 연결·SSL 자동.
- **GitHub Pages**: 저장소 설정 → Pages → Source: Deploy from a branch → `main` / root.
  커스텀 도메인을 붙일 때 저장소에 `CNAME` 파일(`euratcha.co.kr`)을 추가하고 DNS를 맞춥니다.
  (지금은 미리보기 주소가 github.io로 유지되도록 `CNAME` 파일을 넣지 않았습니다)
- 전환 시 후이즈에 다시 넣어야 하는 기존 레코드:
  `MX 10 mw-002.cafe24.com` / `TXT v=spf1 ip4:203.245.44.42 ~all` / `mail.euratcha.co.kr`(기존 값 확인 필요)
  — 옛 사이트로 가던 `www` CNAME(`custom-domains.chatgpt.site`)은 새 호스트로 바꿉니다.

## 지켜야 할 것

- **없는 실적은 만들지 않습니다.** 수상·인증·후기·평점·시공건수·A/S 기간·자가공장 같은 미확인 정보는 문구에 넣지 않았습니다.
  현장 수·사진 수는 데이터에서 자동 계산합니다.
- 사진은 모두 으랏차가 시공한 현장입니다. 시안(디자인 목업) 사진은 캡션에 그렇게 표시했습니다(`루미북독서논술 · 디자인 시안`).
- 주소·전화·사업자등록번호는 `src/build_data.py`의 `SITE` 한 곳에서 관리합니다.
