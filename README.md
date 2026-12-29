# (주)으랏차 홈페이지 — euratcha.co.kr

인천 간판·광고 전문 (주)으랏차의 홈페이지입니다. **빌드 도구 없이 그대로 올리는 정적 사이트**입니다.
(ChatGPT Sites에서 옮겨 온 사이트 — 2026-12-14 이전 작업)

## 구성

```
index.html                 홈 (첫 화면 · 최근 시공 · 시공항목 · 업종 · 진행과정 · 회사소개 · FAQ)
works/index.html           시공사례 전체 (현장 카드 24장 기본 · 업종 타일 · 시공항목 칩 · 검색 · 「사진별 보기」 탭)
works/photos.json          「사진별 보기」 탭 데이터(빌드 산출물 — 탭을 처음 열 때만 받는다)
works/{slug}/index.html    현장(매장)별 페이지 — 대표 사진(무크롭) · 현장 정보 · 전·후 비교 · 사진 격자+라이트박스 · 비슷한 현장
works/{id}/index.html      사진별 상세 페이지 — 고유 주소로 공유·검색 가능
about/index.html           회사소개 · 진행과정 · A/S · 오시는 길
inquiry/index.html         견적문의 (사진 5장 첨부)
inquiry/thanks/index.html  접수 완료 안내
admin/index.html           사진 등록 요청 · 문의 확인 안내 (검색 비노출)
assets/                    css · js · 사진(webp + jpg)
data/projects.json         시공사례 데이터(현장 24곳 · 사진 131컷)
favicon.svg · sitemap.xml · robots.txt · CNAME · _headers
src/                       생성기(파이썬) — build_data.py, build_images.py, build.py
```

## 다시 만들기 (사진·내용을 고칠 때)

```bash
python3 src/build_data.py      # 백업 원본 → data/projects.json
python3 src/build_images.py    # 원본 사진 → assets/img (썸네일 720px / 큰 사진 1600px, webp+jpg)
python3 src/build.py           # data → HTML 162쪽

# 하위 경로 미리보기
BASE=/euratcha-homepage/ python3 src/build.py
```

원본 사진·데이터는 `../backups/euratcha_20261214/live/` 에 그대로 보관되어 있습니다(읽기 전용).
사진 파이프라인은 원본을 건드리지 않고 사본만 만듭니다.

### `data/projects.json`에서 손으로 고치는 필드

- `projects[].featured: true` — `/works/` "먼저 보시면 좋은 세 곳"에 먼저 보여 줄 현장(최대 3곳, 스시로만·프레드커피 판교점·뼈다구집 정해장으로 넣어 둠 — 대표 확인 대기).
- `projects[].compare` — 상세의 전·후/낮·밤 비교 블록. 예: `{"type":"before_after","before":"w25","after":"w27","title":"보수 전 → 보수 후","beforeLabel":"보수 전","afterLabel":"보수 후"}` (`day_night`는 주간/야간). 없는 현장은 넣지 않는다.
- `projects[].cover` — 표지 사진 id. 세로 사진이면 목록에서 세로 카드(3:4 매트)로 보이고, 사진 자체는 잘리지 않는다.
- `projects[].region` — 비어 있으면 카드·상세에 지역을 표기하지 않는다.

## 문의·사진 접수 방식

`inquiry/` 견적문의 폼과 `admin/` 시공사진 등록 폼 모두 **Google Apps Script 웹앱**(같은 URL)으로 보냅니다.
소스는 `src/apps-script/Code.gs` · `src/apps-script/appsscript.json` 에 보관합니다(FormSubmit은 쓰지 않습니다).

- **견적문의**(`doPost`, kind 없음): 시트 `으랏차 견적문의`의 `문의` 탭에 한 줄 저장 + `euratcha@naver.com` 알림 메일.
- **시공사진 등록**(`doPost`, `kind=photo`): `start`(접수 폴더 만들기) → `upload`(사진 1장씩, 사진별 설명 포함) → `finish`.
  사진은 구글 드라이브 `으랏차_시공사진_접수` 아래 `날짜-시각_상호` 폴더에 저장되고,
  시트 `시공사진접수` 탭(사진 파일 링크·사진 목록 JSON 포함)과 폴더 안 `_접수정보.json`에 기록됩니다. 메일은 보내지 않습니다.
- **관리자 문의 확인**(`doGet?pw=...`): `Code.gs`의 `ADMIN_PW`와 같은 비밀번호일 때 최근 문의 100건을 JSON(또는 JSONP)으로 반환.
- **시공사례 글 수정**(`doPost`, `kind=text_edit`, `action=save|reset`, `pw` 필요): 시트 `시공사례글수정` 탭에 현장(slug)별 한 줄 저장(같은 slug는 덮어씀, reset은 행 삭제).
  컬럼: `slug · 수정시각 · 상호(name) · 지역(area) · 한줄요약(tagline) · 목록요약(summary) · 본문(story_json) · 태그(tags_json) · 사진캡션(captions_json) · 시공시기(date)`.
  `시공시기(date)`는 첫 배포 뒤에 추가된 10번째 컬럼이라 예전 9열 시트에는 저장할 때 헤더 끝에 자동으로 붙습니다(기존 행은 그대로).
  비워 두면 자동값(사진 `date` 중 가장 늦은 달, YYYY.MM)을 그대로 보여 줍니다.
  공개 읽기 `doGet?action=text_overrides`(비밀번호 불필요, JSONP 지원)를 `assets/js/text-overrides.js`가 읽어
  홈·`/works/`·현장·사진 페이지의 문구를 바꿔 끼웁니다(localStorage 1키 캐시 + 매번 새로 받아 갱신).
  관리자 화면의 현장 목록 원문은 빌드가 만드는 `works/projects-meta.json`입니다.
  ※ 시트에 수정본이 있는 현장은 `data/projects.json`을 고쳐 다시 빌드해도 시트 문구가 우선합니다(관리자에서 '원래 글로 되돌리기'하면 원문으로 돌아감).
- **현장 페이지에서 바로 고치기**(`assets/js/inline-edit.js`): `/works/<slug>/`의 작은 `✏️ 글 수정` 버튼(또는 `?edit=1`, `/admin/` 목록의 `✏️ 큰 사진 보면서 고치기`)으로 편집 모드를 엽니다.
  큰 사진 아래 캡션 입력칸·상호·지역·시공 시기·한줄요약·목록설명·본문·태그를 그 자리에서 고치고 `저장하기` / `원래 글로 되돌리기`를 누릅니다(같은 `kind:'text_edit'` API 사용, 비밀번호는 `check_pw`로 확인).
  확인한 비밀번호는 **sessionStorage**(탭을 닫으면 지워짐)에만 두어 `/admin/`·`/works/`·현장 페이지를 오가도 다시 묻지 않습니다. 편집 중에는 갤러리 사진을 큰 사진(l)으로 바꿔 2단(모바일 1단)으로 보여 주고, 라이트박스 안에서도 같은 사진 설명을 고칠 수 있습니다.
  공개 방문자에게는 작은 `✏️ 글 수정` 버튼만 보이고 편집 바·입력칸은 보이지 않습니다.
- **수정안 보기**(`data/proposals.json` + `src/templates/proposals.html.j2` + `assets/js/proposals.js` → `/admin/proposals/`, 관리자 화면 '시공사례 글 수정'의 `📋 짧은 현장 수정안 보기` 링크): 짧은 현장(본문 300자 미만)은 사진 내용을 더 담아 길게 보강한 수정안을 대표님이 `[지금 글 / 수정안]`으로 견주어 보고, 칸에서 고치거나 `✅ 이대로 올리기` / `⏭ 놔두기`를 누릅니다. `이대로 올리기`는 기존 `kind:'text_edit'` 저장(시트 오버라이드)을 그대로 써서 라이브에 바로 반영합니다. **승인 전에는 `proposals.json`이 라이브 본문에 쓰이지 않습니다.** `proposals.json`의 각 항목: `slug · note · tagline · summary · story[]` (name·region·tags·cover는 projects.json에서 가져옴).
- **시공사진 자동 게시**(`src/auto_publish.py` + Pickle 예약 작업 `scheduled-actions/🖼️-시공사진-자동-게시`): `/admin/`에서 사진을 올려 시트 `시공사진접수` 상태가 `완료`가 되면, **5분마다 도는 `check.sh`가 게시 대기(또는 내림 요청) 건을 발견했을 때만 실행을 열어** `python3 src/auto_publish.py`를 돌립니다. 스크립트는 `doGet?action=photo_queue`(공개, 비밀번호 불필요·개인정보 없음)로 대기 건을 읽어 자동으로 게시합니다.
  - 사진은 업로드 때 Drive에서 '링크 있는 사람 누구나 보기'로 공개되고, 스크립트가 내려받아 과하지 않게 보정(밝기·대비·채도 소폭, 언샤프)해 `assets/img/{id}-t/l.webp·jpg`를 만듭니다(원본 사본은 `data/auto_originals/{접수번호}/`에 보관 — 자동 게시 사진의 `src`).
  - 매핑: 상호→`name`·slug(한글 로마자, 중복이면 `-2`), 지역→`region`, 업종(자유 입력)→사이트 업종(taxonomy, `map_industry`), 시공 항목→`items`(`map_items`), 설명→`story`(빈 줄로 문단)·`summary`(앞 300자)·`tagline`(첫 문장), 사진별 설명→캡션(빈칸이면 '상호 시공 사진'), 첫 사진→`cover`, 시공 시기→접수 달(`YYYY-MM`). **대표님이 쓴 글에 없는 사실은 넣지 않습니다.**
  - 게시 결과는 `data/auto_publish_state.json`(접수번호→slug·상태)에 남기고, 시트 `상태` 칸에 `게시됨 (slug)` / `자동게시 보류: 사유` / `자동게시 실패: 사유` / `내림 완료`로 기록합니다(Apps Script `kind:'photo', action:'set_status'`, ADMIN_PW 필요).
  - **내리기**: 시트 `시공사진접수`에서 그 행의 `상태`를 `내림`으로 바꾸면 다음 실행에서 현장·사진·페이지가 지워지고 `내림 완료`가 됩니다. 같은 접수번호는 다시 게시하지 않으니 다시 올리려면 `auto_publish_state.json`에서 그 접수번호 항목을 지우고 상태를 `완료`로 바꾸면 됩니다.
  - 사진이 없거나·일부만 올라오거나·설명이 비었거나·테스트 글(`테스트`/`test` 등)이면 게시하지 않고 `자동게시 보류: 사유`로 기록합니다. 내려받기 실패 같은 일시 오류는 5분 뒤 다시 시도하며 3번 실패하면 `자동게시 실패`로 기록합니다.
  - `src/auto_publish.py`는 `git pull --rebase` → 커밋 → `git push origin HEAD:main`(Pickle의 GitHub 연결) → `src/build.py`까지 한 번에 합니다. 푸시하면 GitHub Pages(`main`)가 자동으로 다시 빌드됩니다.
  - GitHub Actions로 돌리고 싶으면 `.github/workflows/auto-publish.yml`을 핸드오프(`handoffs/🚀-관리자-사진-글-올리면-홈페이지에-자동-게시/auto-publish.yml`)에 준비해 두었습니다. GitHub App 토큰에는 `workflows` 파일 권한이 없어 아직 저장소에 올리지 못했습니다(한 번 올리면 GitHub의 `GITHUB_TOKEN`으로 동작하고, 그때는 예약 작업을 끄고 둘 중 하나만 씁니다).
  - 다른 엔드포인트로 바꾸려면: `INQUIRY_ENDPOINT=... python3 src/build.py`.
- 스팸: 폼에 허니팟/필수값 확인이 들어 있습니다.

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
