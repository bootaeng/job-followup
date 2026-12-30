# 채용 팔로우업

공기업·사기업·은행의 **정규직 / 채용형 인턴 / 체험형 인턴 / 인턴** 공고를 모아 보고, 내 지원 단계를 기록하는 친구용 사이트입니다.

- 서버 없음: 정적 사이트(GitHub Pages) + GitHub Actions 자동 수집 → 전부 무료
- 공고 출처: 공공데이터포털 「공공기관 채용정보 조회서비스」(공기업), 사람인 Open API(사기업·은행)
- 달력: 팔로우한 공고의 서류 마감일과 직접 등록한 전형 일정(필기·면접·발표 등)을 월별로 표시
- 지원 현황(단계·일정·메모)은 각자 브라우저에만 저장됩니다. 기기를 옮길 땐 "백업 내보내기/불러오기"를 쓰세요.

## 구조

| 경로 | 역할 |
|---|---|
| `index.html`, `assets/` | 사이트 화면 |
| `data/jobs.json` | 수집된 공고 (자동 생성) |
| `scripts/fetch-jobs.mjs` | 공고 수집 스크립트 |
| `.github/workflows/update-jobs.yml` | 하루 3회(08·13·19시) 자동 수집 |

## 배포 방법 (한 번만)

1. **API 키 발급** (둘 다 무료)
   - 공기업: [공공데이터포털](https://www.data.go.kr/data/15125273/openapi.do)에서 「공공기관 채용정보 조회서비스」 활용신청 → 인증키
   - 사기업·은행: [사람인 API](https://oapi.saramin.co.kr/)에서 이용신청 → 승인 메일 후 앱 등록 → access-key (하루 500회 제한, 이 사이트는 하루 약 33회 사용)
2. **GitHub 저장소 생성 후 이 폴더를 올리기** (무료 계정은 공개 저장소여야 Pages 사용 가능)
3. 저장소 **Settings → Secrets and variables → Actions** 에 시크릿 2개 등록
   - `DATA_GO_KR_KEY`, `SARAMIN_KEY` (하나만 있어도 그 출처만 수집됩니다)
4. **Settings → Pages** 에서 Source 를 `Deploy from a branch`, 브랜치 `main` / `/ (root)` 로 설정
5. **Actions → 공고 수집 → Run workflow** 로 첫 수집 실행
6. `https://<아이디>.github.io/<저장소명>/` 주소를 친구들에게 공유

키는 절대 코드에 적지 말고 시크릿에만 넣으세요. (사람인 약관상 키 공유 금지)

## 내 컴퓨터에서 실행

```powershell
python -m http.server 8123
```

브라우저에서 <http://localhost:8123> 접속. 실제 공고로 채우려면:

```powershell
$env:DATA_GO_KR_KEY = '발급받은키'; $env:SARAMIN_KEY = '발급받은키'; node scripts/fetch-jobs.mjs
```

## 수집 기준

- 공기업: 진행 중인 공시 중 고용형태가 정규직·청년인턴(채용형/체험형)인 것. 무기계약직·비정규직만 뽑는 공고는 제외
- 사기업: 사람인 "공채속보"에 올라온 정규직·인턴 공고
- 은행·금융: 사람인에서 금융권 키워드로 찾은 공고 중 회사명이 금융권인 것
- 마감 후 14일이 지나면 목록에서 빠집니다. 자동 수집에 안 잡히는 공고는 사이트의 "+ 공고 직접 추가"로 넣을 수 있습니다.
