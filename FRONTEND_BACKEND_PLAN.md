# 최신 모먼트 UI와 dev-taegyuheo 백엔드 통합 작업 계획서

작성일은 2026년 11월 29일이다. 목적은 프론트 담당자가 최근 제작한 오늘의 모먼트 UI를 유지하면서 `dev-taegyuheo`의 인증·기록 저장·감정 분석·카드 기능을 연결하는 것이다. 구현 에이전트가 수행할 파일별 작업과 검증 기준을 제시한다.

## 1 작업 기준과 완료 정의

### 1.1 기준 브랜치

| 구분 | 기준 | 확인 내용 |
| --- | --- | --- |
| UI 원본 | `origin/frontend@b81636f0fbb4e234270af796ae88ad0ff7fd4a14` | NotHyoone의 2026년 11월 26일 최신 커밋. 감정 추이 영역의 선 색과 아래쪽 빛 표현 보완 |
| 백엔드 원본 | `origin/dev-taegyuheo@6babcd56fe9abe01cf954f567a4bd42dba6b8d57` | 2026년 11월 17일 커밋. 인증·동의·DB·기록·분석 API와 기존 연동 클라이언트 |
| UI 소스 | `frontend/scripts`, `styles`, `templates`, `assets`, `design` | 단일 HTML 생성에 사용하는 소스 |
| API 진입점 | `backend.app.main:app` | 인증·기록·9감정 분석 라우터를 등록하는 앱 |
| 통합 작업 기준 | `dev-taegyuheo`에서 만든 통합 브랜치 | 백엔드와 계약을 바탕으로 최신 UI 소스 이식 |

원격 조회로 두 브랜치의 최신 SHA를 확인했다. 구현 시작 시 다시 원격과 대조하고 작업에 사용할 SHA를 기록한다. UI 검토는 `frontend/docs/UI_SPEC.md`의 최신 날짜 절과 실제 소스를 우선한다. README에는 과거 화면과 동작의 이력이 함께 들어 있다. [최신 UI 화면 명세](https://github.com/nite855/AIBootcamp/blob/b81636f0fbb4e234270af796ae88ad0ff7fd4a14/frontend/docs/UI_SPEC.md)

백엔드의 현재 스키마와 서비스 구현을 API 기준으로 사용한다. `backend.main:app`에는 예전 6감정 API가 남아 있으므로 실행 경로와 컨테이너 구성을 확인한다. [백엔드 앱 진입점](https://github.com/nite855/AIBootcamp/blob/6babcd56fe9abe01cf954f567a4bd42dba6b8d57/backend/app/main.py)

### 1.2 사용자 흐름

1. 회원가입 또는 로그인 후 필수 동의 상태를 확인한다.
2. 최신 UI에서 일기를 작성하고 기존 저장 버튼을 누른다.
3. 서버의 계정별 기록 저장 성공을 확인한 뒤 봉인된 카드 화면으로 이동한다.
4. 저장된 기록 ID와 원문 버전으로 감정 분석을 요청한다.
5. 유효한 결과를 받으면 기존 카드 공개 연출과 감정 카드를 표시한다.
6. 지난 기록·달력·도감·통계·공유가 같은 서버 기록과 분석 결과를 사용한다.
7. 새로고침·재로그인 후에도 서버의 기록과 카드 상태를 복원한다.
8. 실패 시 원문을 보존하고 저장 재시도와 감정 읽기 재시도를 각각 수행할 수 있다.

### 1.3 완료 정의

- 최신 UI의 레이아웃·글꼴·테마·블롭 그림·카드 재질·공개 연출·모바일 탐색이 기준과 일치한다.
- 인증·동의, 계정별 CRUD, 실제 9감정 분석, 카드 수집, 화면 집계가 하나의 실행 경로에서 동작한다.
- 기록 수정·삭제·계정 전환·중복 요청·늦은 응답이 잘못된 카드나 데이터 혼합을 만들지 않는다.
- 기존 브라우저 기록의 선택 이관, 초안 보존, 새로고침 복원을 검증한다.
- 기존 회귀 테스트와 추가 연동 사례를 통과하고 실제 모델·DB·브라우저 검증 결과를 남긴다.

본 계획의 통합 결정은 백엔드의 카드 정책과 계정 저장을 기준으로 삼는 것이다. 이에 따라 저장 위치 안내와 정책 설명은 실제 동작에 맞춰 갱신한다. 추가되는 인증·동의 화면은 최신 UI의 토큰과 컴포넌트 표현을 따른다.

## 2 브랜치별 현황과 결합 지점

### 2.1 최신 프론트

| 영역 | 현재 구현 | 연동할 위치 |
| --- | --- | --- |
| 화면 구성 | 기록·통계·도감 3탭, 프로필·설정, 지난 기록, 카드·공유 | 기존 화면과 탐색 흐름 사용 |
| 기록 저장 | `app.js`의 `repository`와 `action("save")`, `persistence.js` | 실제 기록 CRUD를 서버 저장으로 전환 |
| 초안·복원 | IndexedDB `moment-diary-main`, 500ms 초안 보관, revision 충돌 확인 | 계정별 초안과 구형 데이터의 선택 이관 |
| 카드 | `cards.js`, `cardSVG`, `miniCard`, `flip.js` | 서버 카드 결과를 기존 렌더링 형태로 전달 |
| 분석 상태 | 실제 기록은 pending, 시연 데이터만 합성 분석 | 저장 뒤 실제 분석 요청과 결과 적용 |
| 통계 | `statistics.js`, `statistics-view.js` | 서버에서 복원한 유효 분석으로 기존 집계 |
| 공유 | `share-core.js`, `share-view.js` | 선택한 실제 기록의 카드와 인용문 사용 |
| 빌드 | `tools/build.mjs`가 소스·스타일·자산을 `frontend/index.html`에 내장 | API 모듈 포함과 배포 산출 경로 연결 |

화면에 쓰는 대기 어휘는 “봉인된 카드”, “감정 읽기 전”, “감정 읽기”다. 최신 추이는 긍정 비율 3일 이동 평균을 높이로 쓰고 같은 창의 최다 감정 색을 선·영역에 적용한다. 분석 없는 날짜에는 선 공백이 생긴다. [프론트 구조](https://github.com/nite855/AIBootcamp/blob/b81636f0fbb4e234270af796ae88ad0ff7fd4a14/frontend/docs/ARCHITECTURE.md)

### 2.2 백엔드와 재사용할 클라이언트

| 파일 | 역할 | 통합 작업 |
| --- | --- | --- |
| `backend/app/api/auth.py`, `deps.py` | JWT·refresh 쿠키·필수 동의 검사 | 기존 인증과 게이트 연결 |
| `backend/app/api/records.py` | 기록·즐겨찾기·삭제 영향·이관·카드 조회 | 최신 UI의 저장·목록 동작에 연결 |
| `backend/app/api/analyze.py` | 기록 단위 9감정 추론과 결과 저장 | 저장된 ID·버전으로 호출 |
| `backend/app/services/record_service.py` | 기록 버전, 분석 무효화, 도감 재계산 | 상태 정합성과 동시성 검증 |
| `backend/app/services/card_policy.py` | 단계·대표 감정·동률·카드 키 | 실제 카드의 판정 기준 |
| `frontend/src/services/authClient.mjs` | 메모리 access token, refresh 요청 통합, 인증 fetch | 최신 UI의 인증 통신에 재사용 |
| `frontend/src/services/recordsClient.mjs` | 필드 변환과 CRUD·이관·도감 요청 | 검증 보완 후 재사용 |
| `frontend/src/services/analysisClient.mjs` | 요청·응답 식별자와 분석 계약 확인 | 실제 분석 통신에 재사용 |
| `frontend/src/services/analysisCoordinator.mjs` | 취소, 최신 request ID, 삭제·수정 후 응답 무시 | UI의 기록 생명주기에 연결 |
| `frontend/src/domain/cardPolicy.mjs` | 백엔드와 동일한 단계 판정·분포 확인 | 최신 카드 도메인에 연결 |
| `frontend/src/views/AuthView.vue`, `composables/useAuthStore.js` | 인증·동의 UI와 상태 흐름 | 필드·기능을 참조해 최신 UI용 인증 뷰 작성 |
| `compose.yaml`, `backend/Dockerfile`, `infra/nginx/default.conf` | web·api·PostgreSQL, 같은 출처 `/api/` 프록시 | 통합 빌드 산출물을 배포 |

기존 API 클라이언트는 Vue 상태와 분리된 모듈이므로 통신·검증 로직을 재사용할 수 있다. 최신 UI는 `scripts`와 앱 클로저로 구성되어 있어 빌드 연결과 상태 전달 작업이 필요하다.

### 2.3 먼저 해결할 차이

| 항목 | 최신 UI | dev-taegyuheo | 통합 결정 |
| --- | --- | --- | --- |
| 감정 체계 | `emotion-cardex-3plus9-v1` | 동일한 9감정 ID | 같은 ID로 연결 |
| 단계 | 30·60·90% 경계, 30% 미만 blank | `card-stage-strict-gt-v1` | 실제 서버 기록은 서버 정책과 카드 키 사용 |
| 저장 | 브라우저별 30편 | 계정별 기본 100편 | 계정 저장 한도를 서버 응답으로 반영 |
| 원문 버전 | 프론트가 증가 | 생성 1, 수정 시 서버 증가 | 서버 저장 응답의 버전 사용 |
| 분석 복원 | `storage.js`가 실제 분석을 pending으로 정규화 | DB가 분석·카드를 보존 | 실제 계정 기록은 서버에서 복원 |
| 인증 | 최신 UI에 로그인 기능 미연결 | 로그인·회원가입·동의 구현 | 같은 UI 문법의 인증 화면과 상태 게이트 추가 |
| 빌드 | 단일 HTML 생성 | Vite가 `src/main.js`를 빌드 | 최신 UI를 생성하는 한 가지 배포 빌드로 정리 |
| 삭제 | 로컬 삭제·되돌리기 | 카드 삭제 영향 확인과 확인 플래그 | 기존 확인 UI에 서버 영향 반영, 되돌리기 의미 연결 |
| 문구 | “이 브라우저에만 보관” 등 | 서버 계정별 보관 | 동작에 맞는 문구와 동의 안내 반영 |

카드 기준 차이는 화면 효과와 수집 결과에 직접 영향을 준다. 동일 확률 0.5에서 최신 UI는 1단계, 백엔드는 2단계다. 통합 에이전트는 서버의 발급 정책 버전·단계·키와 화면 결과가 일치하도록 처리한다. [백엔드 카드 정책](https://github.com/nite855/AIBootcamp/blob/6babcd56fe9abe01cf954f567a4bd42dba6b8d57/backend/app/services/card_policy.py)

## 3 디자인 보존과 화면 회귀

### 3.1 보존할 요소

- `frontend/design/tokens`, 글꼴, 10개 테마와 밝음·어두움 팔레트, 기존 자산을 기준으로 한다.
- 기록 화면의 작성·오늘 카드·달력, 모바일 하단 플로팅 탭, 프로필 진입을 사용한다.
- `cardSVG`·`miniCard`·`MomentBlob`·`flip.js`와 기존 단계별 재질·빛·터치 동작을 사용한다.
- 봉인된 편지와 저장 완료 화면, 공개 연출과 건너뛰기, 움직임 줄이기 처리를 사용한다.
- 공유 이미지의 카드 1080×1512, 피드 1080×1350, 스토리 1080×1920 규격을 검증한다.
- 통계의 최신 선·영역 색과 공백, 도감 27칸, 화면별 포커스·라이브 리전 동작을 검증한다.

`frontend/index.html`은 빌드 산출물이다. 수정은 소스 모듈·템플릿에서 수행하고 빌드 결과를 갱신한다. CSS 변경은 새 인증 상태와 서버 상태 표현에 필요한 범위를 검토한다.

### 3.2 비교 자료와 조건

| 항목 | 실행 기준 |
| --- | --- |
| 기본 화면 크기 | 데스크톱 1440×900, 모바일 390×844 |
| 추가 크기 | 1366×768, 320×640 |
| 기준 화면 | 최초 기록, 저장 후 봉인 카드, 1·2·3단계 카드, 지난 기록, 통계, 도감, 공유, 프로필 |
| 입력 | 같은 날짜·원문·선택 기록·테마·분석 상태 |
| 캡처 시점 | 글꼴 준비와 해당 공개·통계 애니메이션 완료 후 |
| 증거 | 변경 전후 이미지 경로, 브라우저·크기·실행 모드, 차이 설명 |

고정된 카드 상태로 비교해 디자인을 확인한다. 서버 단계 정책의 차이는 별도 경계값 테스트로 확인한다. 새로운 인증 화면과 실제 저장·분석 상태는 제품 동작에 맞는 문구와 기존 토큰 적용 여부를 검토한다.

## 4 API 계약과 데이터 변환

### 4.1 인증과 동의

| 메서드와 경로 | 요청 또는 목적 | 처리 기준 |
| --- | --- | --- |
| `GET /api/auth/consent-policies` | 현재 동의 항목 조회 | 서버의 code·version·필수·선택 항목 표시 |
| `POST /api/auth/register` | `login_id, email, password, nickname, consents` | 성공 201, 토큰·user·동의 상태 반영 |
| `POST /api/auth/login` | `login_id, password` | 토큰과 `consent_required` 확인 |
| `POST /api/auth/refresh` | HttpOnly 쿠키 | 메모리 access token 복원·갱신 |
| `GET /api/auth/me` | 사용자·동의 상태 | 계정 경계 확인 |
| `PUT /api/auth/consents` | `consents: [{code, version, agreed}]` | 서버 최신 동의 기준 반영 |
| `POST /api/auth/logout` | 세션 종료 | 화면의 계정 데이터·진행 요청 정리 |
| `POST /api/auth/withdraw` | `password, confirm_withdrawal: true` | 성공 후 계정 상태 정리 |

기존 `authClient`의 메모리 토큰과 `credentials: "include"`를 사용한다. 401 refresh는 동시 요청이 같은 갱신을 기다리게 하고 한 번 재전송한다. 403 동의 오류는 동의 화면으로 연결한다. 정책 조회 실패는 오류와 재시도 상태로 표시한다. [인증 스키마](https://github.com/nite855/AIBootcamp/blob/6babcd56fe9abe01cf954f567a4bd42dba6b8d57/backend/app/schemas/auth.py)

### 4.2 기록과 도감

| 메서드와 경로 | 요청 또는 응답 | 화면 연결 |
| --- | --- | --- |
| `GET /api/records` | `records, total_count, max_records` | 첫 복원, 계정 전환, 새로고침 |
| `POST /api/records` | `record_id, text, record_date, favorite` | 새 기록 저장, 성공 201 |
| `PUT /api/records/{id}` | `text, record_date` | 수정·오늘 기록 바꾸기 |
| `PATCH /api/records/{id}/favorite` | `favorite` | 즐겨찾기 |
| `GET /api/records/{id}/delete-impact` | 카드·도감 삭제 영향 | 삭제 확인 문구 |
| `DELETE /api/records/{id}` | 필요 시 `confirm_card_deletion=true` | 개별 삭제 |
| `DELETE /api/records` | 필요 시 같은 확인 플래그 | 현재 계정의 전체 기록 삭제 |
| `GET /api/cards` | 카드 키·수집 수·연결 기록 ID | 도감 복원·정합성 확인 |
| `POST /api/records/import` | `entries` | 기존 로컬 기록의 선택 이관 |

`DiaryRecordOut.id`는 클라이언트 기록 ID이고 `db_id`는 DB 식별자다. UI와 분석에는 기존 클라이언트 ID를 사용한다. `record_date → recordDate`, `created_at → createdAt`, `updated_at → updatedAt`를 한 곳에서 변환한다. 기존 `recordsClient` 변환 함수를 사용하되 성공 응답 구조를 검증하고 `analysis.status`, taxonomy, version, truncated와 정책 메타데이터를 보존한다. [기록 스키마](https://github.com/nite855/AIBootcamp/blob/6babcd56fe9abe01cf954f567a4bd42dba6b8d57/backend/app/schemas/records.py)

### 4.3 기록 저장 후 분석 요청

```json
{
  "record_id": "integration-record-001",
  "version": 1,
  "request_id": "integration-request-001",
  "text": "오늘은 친구와 산책하며 마음이 편안했다."
}
```

요청의 `record_id, version, text`는 서버 저장 성공 응답에서 가져온다. 본문 전체를 기록 단위로 보낸다. 정상 응답의 고정 테스트 예시는 다음과 같다.

```json
{
  "record_id": "integration-record-001",
  "version": 1,
  "request_id": "integration-request-001",
  "status": "valid",
  "taxonomy_version": "emotion-cardex-3plus9-v1",
  "model_version": "integration-fixture-v1",
  "probabilities": {
    "pos_1": 0.5,
    "pos_2": 0.1,
    "pos_3": 0.1,
    "neg_1": 0.05,
    "neg_2": 0.05,
    "neg_3": 0.05,
    "neu_1": 0.05,
    "neu_2": 0.05,
    "neu_3": 0.05
  },
  "truncated": false,
  "dominant_emotion": "pos_1",
  "dominant_ratio": 0.5,
  "ties": ["pos_1"],
  "card_stage": 2,
  "card_key": "pos_1:2",
  "card_policy_version": "card-stage-strict-gt-v1"
}
```

기대 결과는 pos_1의 2단계 카드, 도감 pos_1:2 슬롯, 해당 기록의 연결이다.


### 4.4 응답 확인과 카드 정책

기존 `analysisClient.validateApiResponsePayload`와 `cardPolicy.evaluateCardProbabilities`를 연결한다.

1. 응답의 `record_id, version, request_id`를 보낸 값과 비교한다.
2. 현재 계정·기록·버전·최신 요청이 모두 유효한지 다시 확인한다.
3. taxonomy는 `emotion-cardex-3plus9-v1`, 정책은 `card-stage-strict-gt-v1`인지 확인한다.
4. 확률은 정확히 아홉 ID, 유한한 숫자, 0~1, 합계 오차 `1e-6` 이내인지 확인한다.
5. 서버의 대표 감정·확률·동률·단계·카드 키가 같은 정책의 계산과 일치하는지 확인한다.
6. 유효한 응답만 카드·통계·수집에 반영한다. 오래된 버전 결과는 현재 기록의 결과에서 제외한다.

| 최대 확률 p | 백엔드 기준 단계 |
| --- | --- |
| `0 < p ≤ 1/3` | 1 |
| `1/3 < p ≤ 2/3` | 2 |
| `2/3 < p ≤ 1` | 3 |

동률은 `pos_1, pos_2, pos_3, neg_1, neg_2, neg_3, neu_1, neu_2, neu_3` 순서다. 실제 기록은 서버 정책으로 표시하고, 기존 시연의 합성 데이터는 시연 영역에만 둔다. 시연에서 확인하는 단계와 실제 정책 설명이 혼동되지 않도록 안내·fixtures·테스트를 함께 검토한다. 서버 연동 후 실제 카드 설명에는 위 경계를 사용한다.

`status: "error"`와 `truncated: true`인 응답은 HTTP 200으로 올 수 있다. 성공 HTTP 상태 이후에도 업무 상태를 확인한다. 입력 잘림은 카드 발급 실패이며 기존 실패 카드 표현과 원문 보존 흐름으로 처리한다. [분석 스키마](https://github.com/nite855/AIBootcamp/blob/6babcd56fe9abe01cf954f567a4bd42dba6b8d57/backend/app/schemas/analysis.py)

### 4.5 모델 준비 상태

실제 `create_predictor()`는 `EnsemblePredictor`를 사용한다. 모델 루트에는 `ensemble_seed42/ensemble.json`과 `weighted_CE_seed42`·`weighted_RDrop_seed42` 구성 폴더가 필요하다. 각 폴더의 `config.json`·`label_mapping.json`·`best_checkpoint`와 `model.pt`, 토크나이저·encoder 설정을 로더가 확인한다.

모델은 두 구성의 확률을 0.5씩 평균하고 라벨 메타데이터를 통해 9개 ID로 연결한다. 현재 앙상블 최대 입력 길이는 특수 토큰 포함 256이다. 실제 가중치와 해시·라벨·토크나이저 검증을 통과해야 실제 분석 완료로 판정한다.

기존 `EMOTION_MOCK_MODE=1`은 계약·화면 검증에 사용할 수 있다. 실제 모델 완료 검증은 `EMOTION_MOCK_MODE=0`에서 수행한다. `GET /api/health/live`는 프로세스, `GET /api/health/ready`는 DB와 모델 준비를 확인한다. [앙상블 로더](https://github.com/nite855/AIBootcamp/blob/6babcd56fe9abe01cf954f567a4bd42dba6b8d57/backend/app/ml/ensemble.py)

## 5 통합 구조와 상태 관리

### 5.1 소스 결합과 빌드

통합 브랜치는 `dev-taegyuheo`를 출발점으로 한다. 최신 프론트에서 `scripts`·`styles`·`templates`·`assets`·`design`·`tools`·프론트 문서와 관련 테스트를 이식한다. 백엔드의 API 클라이언트·계약·인프라를 보존하는 파일별 이식 목록을 먼저 만든다.

구현 에이전트는 다음 빌드 경로를 구성한다.

1. 신규 `frontend/scripts/backend-bridge.mjs`에서 기존 인증·기록·분석 클라이언트와 coordinator, 카드 정책을 필요한 이름으로 내보낸다.
2. 기존 dev 브랜치의 Vite를 프로그램 방식의 라이브러리 빌드로 사용해 bridge를 브라우저용 IIFE로 번들한다. `configFile: false`와 `write: false`로 기존 앱 빌드 설정의 영향을 제어한다.
3. 반환된 코드 청크를 `tools/build.mjs`에서 기존 도메인 스크립트 다음, 앱 클로저 이전에 내장하고 `MomentBackend` 전역 API로 노출한다.
4. 최신 모먼트의 단일 HTML 생성 과정을 사용하고 배포 결과 `frontend/dist/index.html`을 생성한다. 소스 검토용 `frontend/index.html`도 같은 내용으로 갱신한다.
5. `npm run build`가 이 경로를 실행하도록 연결한다. 기존 Nginx Dockerfile은 `frontend/dist`를 복사하므로 산출 경로를 검증한다.
6. 개발 서버도 생성된 최신 UI를 제공하고 `/api`를 실제 백엔드로 프록시하도록 설정한다. 기존 `src/main.js`를 사용하는 실행 경로가 남아 있는지 확인한다.

`frontend/package.json`·lockfile과 `frontend/src/services`·`src/domain/cardPolicy.mjs`를 통합 작업에서 활용한다. 동일한 최신 UI가 로컬 빌드와 컨테이너에서 보이는지 테스트한다. 생성 HTML에 import가 남거나 bridge가 두 번 실행되는 문제를 확인한다.

### 5.2 상태의 소유권

| 데이터 | 저장·갱신 기준 | UI 연결 |
| --- | --- | --- |
| 실제 계정 기록·분석·수집 카드 | 서버 DB 응답 | `state.sessions`와 기존 뷰에 전달 |
| 작성 중 초안 | 계정 ID별 로컬 초안 저장소 | 입력·날짜·연결 기록·기준 버전·저장 세대 |
| 기존 브라우저 기록 | 기존 IndexedDB에서 읽어 이관 후보로 취급 | 사용자 선택 후 import |
| 시연 기록 | 기존 별도 메모리 예시 | API 전송 대상과 계정 데이터에서 구분 |
| 테마·아바타 등 표시 설정 | 기존 표시 설정 인터페이스 | 최신 테마·프로필 뷰에 연결 |
| access token | 기존 클라이언트 메모리 | 인증 요청 |
| refresh token | 서버의 HttpOnly 쿠키 | 세션 복원·갱신 |
| 진행 중 요청 | 계정 세대·기록 ID·버전·request ID | 취소·결과 적용·busy 상태 |

서버 기록 100편을 `DiaryStorage.validateSnapshot`에 그대로 전달하면 기존 30편 제한과 pending 정규화에 걸린다. 계정의 실제 기록 복원은 서버 조회를 사용하고, `persistence.js`의 자동 보관은 계정별 초안에 맞춘다.

새 초안 저장소는 예를 들어 `moment-account-drafts-v1`의 계정 ID별 항목으로 구성한다. 필드는 본문·날짜·연결 기록 ID·기준 버전·저장 세대에 필요한 값으로 제한한다. 500ms 보관과 트랜잭션 성공 뒤의 “임시 보관됨” 안내를 연결한다. 기존 IndexedDB `moment-diary-main`은 구형 기록 이관의 입력으로 읽는다.

자동 보관 예약 시 계정 ID와 초안 세대를 캡처한다. 계정 전환 때 대기 타이머와 이전 계정의 화면 적용을 정리해 진행 중이던 저장이 새 계정의 초안 키를 사용하지 않도록 한다.

### 5.3 저장과 분석의 실행 순서

1. 기존 `DiaryCore.validate`로 원문을 확인하고 입력 문자열을 캡처한다.
2. 저장·바꾸기 확인 절차를 현재 UI대로 수행한다. 저장 중 같은 동작의 중복 실행을 제어한다.
3. 새 기록은 클라이언트 ID를 한 번 생성해 POST한다. 수정은 저장된 ID로 PUT한다.
4. 서버 응답을 검증하고 기록·버전·날짜를 `state.sessions`에 반영한다.
5. 성공한 캡처 세대까지만 저장 완료로 처리한다. 요청 중 새로 입력한 초안은 현재 상태에 남긴다.
6. 봉인된 카드 화면을 열고 저장된 기록으로 coordinator의 분석을 시작한다.
7. 유효한 결과를 같은 기록·계정·버전·최신 요청에 적용한다.
8. 서버 기록·카드 목록을 재확인해 DB 보존 결과와 UI 수집 상태를 맞춘다.
9. 공개 연출, 오늘 카드, 최근 타일, 통계·도감·공유가 같은 기록을 사용하도록 갱신한다.

저장 실패는 원문을 남기고 저장 재시도로 연결한다. 저장 성공 후 분석 실패는 저장된 기록을 유지하고 분석 재시도로 연결한다. 분석 재시도는 저장 POST·PUT를 반복하지 않는다.

### 5.4 수정과 늦은 응답

기존 coordinator의 `cancelRecordAnalysis`·`cancelAllAnalyses`를 사용한다. 편집·삭제·로그아웃·계정 전환 시 관련 요청을 취소하고, 응답 적용 시 계정 세대도 확인한다. Abort 이후에도 서버는 작업을 완료할 수 있으므로 DB 저장 검증을 함께 수행한다.

백엔드에는 다음 정합성 사례를 먼저 재현하는 회귀 테스트가 필요하다.

- 현재 `persist_analysis_for_record`는 없는 기록이나 버전 불일치에서 조용히 반환하므로 API 200만으로 DB 반영을 확정할 수 없다.
- 현재 분석 라우트는 요청 본문과 저장된 원문의 일치를 추론 전에 확인하지 않는다.
- 일반 PUT은 기대 버전 없이 버전을 증가시켜 여러 탭의 수정 충돌을 구분하기 어렵다.

통합에 필요한 보완은 같은 서비스 범위에서 수행한다. 추론 전에 사용자 소유 기록과 원문·버전을 확인하고 없는 기록은 404, 버전 또는 본문 불일치는 409로 응답한다. 추론 완료 시에도 현재 버전을 조건으로 원자적으로 갱신하고, 수정·삭제가 먼저 완료되었으면 분석 저장을 거부한다. PUT에는 선택적인 `expected_version`을 추가해 기존 호출의 호환성을 유지하면서 통합 UI가 충돌을 감지하게 한다. 해당 추가 필드는 `RecordUpdateRequest`와 클라이언트·테스트에 함께 반영한다.

오류 코드는 없는 기록에 기존 `RECORD_NOT_FOUND`, 버전 충돌에 `RECORD_VERSION_CONFLICT`, 본문 불일치에 `RECORD_TEXT_MISMATCH`를 사용한다. 409 응답에 현재 서버 버전을 포함하고 테스트와 클라이언트 분기를 함께 맞춘다.

409에서는 사용자가 작성한 내용을 보존하고 현재 서버 기록을 다시 불러와 차이를 안내한다. DB 원자적 갱신과 도감 재계산은 동일 트랜잭션에서 확인한다. 최신 요청 표시와 DB의 최신 버전 보호를 각각 테스트한다.

### 5.5 삭제와 되돌리기

삭제 전 `delete-impact`를 조회하고 기존 확인창에 카드 해금·재잠금 영향을 반영한다. 사용자가 확인한 요청에 `confirm_card_deletion=true`를 사용한다. 서버 성공 후 목록·현재 선택·도감·통계를 갱신한다.

기존 개별 삭제의 되돌리기는 `/records/import`에 원래 ID·원문·날짜·즐겨찾기·버전을 보내 복원하고 새 request ID로 재분석하는 흐름으로 연결한다. API가 보존한 분석을 다시 조회해 카드 상태를 확인한다. 복원 충돌이나 한도 초과는 기존 토스트·오류 안내에 표시한다. 실제 삭제 성공 후 로컬 메모리만 복원되는 경로가 남아 있는지 검증한다.

### 5.6 한도와 기존 기록 이관

실제 계정의 보관 한도는 `GET /api/records.max_records`를 사용한다. 기존 `DiaryCore.MAX_RECORDS=30`·입력 검증·용량 문구·복원 검증 중 실제 계정 기록에 적용되는 지점을 모두 찾는다. 시연 예시 수와 계정 한도는 각 데이터의 목적에 맞게 처리한다.

하루 한 편은 현재 UI의 저장 동작이다. 같은 날짜 기록이 이미 있으면 기존 ID를 수정한다. 계정 간 ID와 다른 탭의 동시 생성을 테스트하고, 실제 중복이 재현되면 서비스에서 해당 날짜 충돌을 409로 반환해 원문을 보존한 재조회로 연결한다.

새 기록의 날짜·전체 한도 검사는 PostgreSQL 트랜잭션에서 해당 사용자 행을 잠근 뒤 수행하는 방식으로 원자성을 확보한다. 같은 날짜 충돌 코드는 `RECORD_DATE_CONFLICT`로 정한다. 이관된 기존 기록의 날짜 중복은 그대로 읽을 수 있게 하고, 날짜 충돌 방지는 새 생성·날짜 변경 동작에 적용한다. 해당 동시성 검증에는 실제 PostgreSQL을 포함한다.

이관은 로그인 계정을 표시한 상태에서 사용자가 기존 로컬 기록을 확인하고 선택하는 흐름으로 만든다. import 성공 후 서버 목록으로 개수·원문·날짜·버전을 확인하고 계정별 이관 표시를 저장한다. 같은 ID·같은 내용은 중복으로 확인하고 내용 충돌은 기존 API의 `IMPORT_CONFLICT`로 안내한다. 이관 본문은 사용자가 선택한 실제 기록으로 구성한다.

### 5.7 사용자 상태와 문구

| 상황 | 표시·재시도 기준 |
| --- | --- |
| 세션 확인 중 | 앱 상태가 확정되기 전 계정 기록 조작 제어 |
| 미인증·갱신 실패 | 로그인 화면, 기존 계정 데이터와 분석 요청 정리 |
| 필수 동의 필요 | 동의 화면과 서버 최신 항목, 동의 완료 후 기록 조회 |
| 기록 저장 중 | 작성 바의 저장 진행, 중복 저장 제어 |
| 서버 저장 실패 | 초안 유지, “기록을 저장하지 못했어요. 다시 시도해 주세요.” |
| 저장 완료·분석 대기 | 기존 봉인 카드와 저장 완료 표현 |
| 분석 진행 | 기존 진행 영역의 감정 읽기 단계 |
| `503 MODEL_NOT_READY` | 봉인 카드와 준비 안내, 사용자 분석 재시도 |
| 분석 `500`·통신 실패 | 저장된 기록 유지, 감정 읽기 재시도 |
| HTTP 200의 `status:error` | 업무 실패 안내와 실패 카드 |
| `INPUT_TRUNCATED` | 원문 보존, 입력 길이 안내와 편집 진입 |
| taxonomy·policy·확률 불일치 | 결과 적용 중단, 분석 오류 안내 |
| 저장 409 | 현재 글 보존, 서버 기록 확인과 충돌 안내 |
| 구조화된 422·HTML 응답 | 한국어 일반 오류 안내, 조작 복구 |
| 로그아웃 실패 | 서버 세션 종료 실패를 안내하고 재시도 제공, 현재 기기의 계정 화면 정리 |

“이 브라우저에만 보관”, “AI 감정 읽기는 아직 연결 전”, 구형 단계 기준·30편 한도 등은 실제 연동 모드에 맞는 안내로 갱신한다. 저장 성공과 로컬 초안 보관 성공을 구별하고, 문구는 기존 라이브 리전에서 한 번 안내한다.

프로필의 닉네임·아이콘·테마·알림 설정은 현재 백엔드의 지원 범위를 확인한다. 현행 API가 제공하는 사용자 닉네임은 초기 표시값으로 사용하고 기존 프로필 편집과 표시 설정은 계정별 브라우저 설정으로 관리한다. 알림 스위치는 현재 UI의 설정 저장과 준비 안내를 사용한다. 이 동작 범위를 UI 문구와 최종 보고에 기록한다.


## 6 에이전트 실행 순서

### T01 기준 고정과 초기 검증

**입력**은 위 두 기준 브랜치와 기존 작업 폴더다.

1. 작업 폴더의 `git status`와 현재 커밋을 확인하고 기존 변경 파일을 기록한다.
2. 원격 브랜치 SHA를 조회해 이 문서의 기준과 대조한다.
3. `dev-taegyuheo`를 기준으로 통합 작업 브랜치를 준비한다. 기존 작업 환경이 적합하면 해당 체크아웃을 활용한다.
4. 최신 프론트의 UI_SPEC·API_CONTRACT·실제 scripts를 읽고 날짜별 변경의 우선순위를 확인한다.
5. 백엔드 스키마·클라이언트·계약 fixtures와 기존 테스트를 읽는다.
6. 두 브랜치의 기존 테스트를 준비된 각 환경에서 실행하고 초기 실패를 기록한다.

**산출물**은 작업 커밋, 파일 소유권·이식 목록, 초기 테스트 결과다. 기준이 추가로 바뀌면 차이를 검토해 후속 작업에 반영한다.

### T02 최신 디자인 기준 화면 확보

**선행 조건**은 최신 프론트의 소스와 빌드 환경이다.

1. `origin/frontend`의 소스로 기준 HTML을 생성하거나 해당 커밋의 생성 HTML을 사용한다.
2. 3.2절 화면을 지정 뷰포트에서 캡처한다.
3. 감정·단계·날짜·테마가 고정된 화면 상태를 보관한다.
4. 저장 완료, 봉인 카드, 공개 연출, 이동평균 추이와 미니카드 동작을 확인한다.

**산출물**은 기준 이미지와 재현 데이터다. **완료 기준**은 실제 최신 화면과 비교 조건을 확보하는 것이다.

### T03 파일 이식과 단일 실행 경로 구성

**선행 조건**은 T01의 파일 목록과 T02 기준 자료다.

1. 최신 UI의 source·assets·design·관련 테스트를 작업 브랜치에 이식한다.
2. 5.1절 bridge를 구성하고 기존 API 모듈을 번들한다.
3. 빌드 명령·생성 HTML·Nginx 산출 경로를 연결한다.
4. 로컬 개발 URL과 컨테이너 URL에서 최신 UI를 확인한다.
5. 화면을 띄운 상태에서 초기 스크립트 오류와 요청 URL을 확인한다.

**주요 파일**은 `frontend/tools/build.mjs`, `frontend/templates/shell.html`, `frontend/scripts/backend-bridge.mjs`, `frontend/package.json`, 필요 시 Vite 설정과 `infra/docker/frontend.Dockerfile`이다.

**완료 기준**은 같은 최신 UI가 개발·배포 경로에서 열리고 bridge API를 앱이 사용할 수 있는 것이다.

### T04 인증과 계정 경계 연결

**선행 조건**은 T03과 인증 API가 실행되는 테스트 DB다.

1. 최신 UI 토큰으로 로그인·회원가입·필수 동의 뷰를 작성한다.
2. 기존 `authClient` 기능을 사용하고 세션 초기화 상태를 앱에 연결한다.
3. 성공 후 user ID를 기준으로 기록을 조회한다.
4. 로그아웃·계정 전환·탈퇴·세션 만료 시 진행 요청과 메모리 기록·선택·도감·공유 상태를 정리한다.
5. 프로필의 서버 계정 정보와 기존 표시 설정을 연결하고 불일치를 안내한다.

**주요 파일**은 신규 `frontend/scripts/auth-view.js`와 계정 상태 연결 코드, 기존 `authClient.mjs`, `profile-view.js`, 필요한 템플릿이다.

**완료 기준**은 인증·동의 완료 사용자만 계정 기록에 접근하고 A 계정의 내용이 B 계정 화면에 표시되지 않는 것이다.

### T05 계정 저장과 초안 연결

**선행 조건**은 T04와 records API다.

1. 실제 모드의 `repository`를 `recordsClient`에 연결한다.
2. 새 기록·수정·바꾸기·즐겨찾기·삭제·전체 삭제를 API와 연결한다.
3. UI에 적용할 원문 버전과 날짜는 서버 저장 결과에서 반영한다.
4. 5.2절 계정별 초안 저장과 복원을 구현한다.
5. 기존 로컬 기록의 선택 이관과 중복·충돌·한도 처리를 연결한다.
6. 응답을 잃은 POST 재시도는 같은 ID로 서버 목록을 확인한다. 같은 ID·같은 원문·날짜가 저장되어 있으면 그 결과를 복원하고, 차이가 있으면 충돌로 안내한다.
7. PUT 응답을 잃었을 때도 현재 원문·버전을 조회해 성공 여부를 확인한다.
8. 서버 한도를 UI·저장 검증·안내에 반영한다.

**주요 파일**은 `app.js`, `persistence.js`, 계정 초안 저장 모듈, `recordsClient.mjs`, `diary-core.js`와 기존 저장 관련 테스트다.

**완료 기준**은 새로고침 후 기록 복원, 저장 실패 시 초안 보존, 계정별 초안 분리, 기존 기록 선택 이관, 중복 생성 방지가 검증되는 것이다.

### T06 분석과 서버 정합성 연결

**선행 조건**은 T05와 계약용 예측기 또는 실제 모델이다.

1. 저장 성공 기록에 coordinator를 연결한다.
2. 취소·request ID·version·계정 세대 확인을 저장·수정·삭제에 연결한다.
3. 5.4절의 잘못된 본문·버전·삭제 경쟁을 테스트로 재현한다.
4. 백엔드 라우트·서비스·스키마에 필요한 검증과 조건부 갱신을 구현한다.
5. 서버 정책으로 `DiaryCards.resolve`가 반환하는 기존 렌더링 형태를 구성한다.
6. 분석 적용 후 현재 기록과 `/api/cards`를 조회해 지속 저장을 확인한다.
7. 실패 상태와 분석 재시도를 UI의 기존 진행 영역에 연결한다.

**주요 파일**은 `analysisClient.mjs`, `analysisCoordinator.mjs`, `cards.js`, `cardPolicy.mjs`, `app.js`, `api/analyze.py`, `schemas/records.py`, `services/record_service.py`와 해당 테스트다.

**완료 기준**은 최신 유효 결과만 DB와 UI에 남고, 저장 재시도·분석 재시도·버전 충돌이 올바르게 처리되는 것이다.

### T07 통계와 도감 및 공유 연결

**선행 조건**은 T06의 유효한 서버 분석이다.

1. 복원된 실제 기록을 기존 통계 함수에 전달한다.
2. 아홉 확률을 대분류로 합산하고 기존 월간 평균·3일 창·분석 없는 날 공백을 확인한다.
3. 도감 27슬롯과 서버 수집 카드 키·연결 기록·수집 수를 대조한다.
4. 수정·삭제·마지막 카드 기록 삭제 때 도감과 통계를 다시 확인한다.
5. 공유의 대상 기록, 감정·단계, 인용 범위와 세 가지 이미지 크기를 확인한다.
6. 모델 미연결·저장 위치·정책 설명의 문구를 실제 모드에 맞춘다.

**주요 파일**은 `statistics.js`, `statistics-view.js`, `catalog-view.js`, `share-view.js`, `home-view.js`, `profile-view.js`와 관련 문서다.

**완료 기준**은 화면들이 같은 서버 기록 집합을 사용하고 최신 디자인 회귀를 통과하는 것이다.

### T08 실제 모델과 DB 및 배포 검증

**선행 조건**은 실제 앙상블 파일, 검증용 DB, 통합 빌드다.

1. 계약용 mock으로 API·브라우저 오류 시나리오를 검증한다.
2. 실제 모델 모드로 바꾸고 readiness의 model·database 상태를 확인한다.
3. 가입·로그인·저장·분석·카드·공유·통계·재로그인을 실제 환경에서 검증한다.
4. 앱과 API·DB를 재시작해 기록과 카드가 유지되는지 확인한다.
5. 변경 전후 화면을 비교하고 차이를 해결한다.
6. 현재 실행 방법과 정책·저장소 변경을 문서에 반영한다.

**완료 기준**은 7절 검증과 10절 체크리스트를 수행한 결과가 있는 것이다.

## 7 필수 검증 시나리오

### 7.1 계약과 API 회귀

| ID | 시나리오 | 기대 결과 |
| --- | --- | --- |
| API01 | 미인증 records·cards·analyze 호출 | 401 |
| API02 | 인증 후 필수 동의 미충족 | 403과 동의 게이트 |
| API03 | 계정 A·B에서 같은 클라이언트 기록 ID 사용 | 계정별 원문·분석·카드 분리 |
| API04 | 생성→수정→즐겨찾기→조회 | 서버 ID·버전·날짜와 필드 일치, 수정 시 분석 무효화 |
| API05 | 저장된 기록으로 정상 분석 | 4.4절 계약과 DB 보존 결과 일치 |
| API06 | 없는 기록·다른 버전·다른 원문 분석 | 404 또는 409, 해당 기록에 잘못된 결과 저장 방지 |
| API07 | 추론 중 수정·삭제 | 오래된 결과가 현재 기록이나 도감을 바꾸지 않음 |
| API08 | 모델 미준비·실행 실패·잘못된 확률 | 503·500과 코드, 유효 카드 발급 상태와 구분 |
| API09 | 긴 입력의 잘림 응답 | HTTP 200의 error 상태, `INPUT_TRUNCATED`와 원문 유지 |
| API10 | 카드 연계 기록 삭제 | 영향 조회·확인 플래그·마지막 기록의 재잠금 일치 |
| API11 | import 중복·충돌·초과 한도 | 동일 기록 중복 처리, 충돌·한도에서 일관된 트랜잭션 |
| API12 | 동일 분석 반복 | 연결 기록과 도감 수집 수의 중복 증가 방지 |
| API13 | 동시 PUT·응답 유실 후 재시도 | 버전 충돌 감지 또는 이미 저장된 결과 확인 |
| API14 | 한도·같은 날짜 동시 저장 | 서버·클라이언트 규칙 일치, 입력 보존 |
| API15 | refresh 동시 요청·실패·로그아웃 | 갱신 요청 통합, 세션과 UI 상태 정리 |

기존 `backend/tests/test_auth_consent.py`, `test_records_cards.py`, `test_app_main.py`, `test_card_policy.py`, `test_contract.py`를 먼저 사용하고 빠진 회귀 사례를 해당 파일에 추가한다. 같은 인증·DB 준비 코드는 기존 테스트 보조 코드를 재사용한다.

### 7.2 카드 경계값

다음 p는 항상 전체 합계가 1인 아홉 감정 분포로 만든다. p가 최대값이 되도록 나머지 값을 분배하고 `contracts/fixtures/card-boundaries.json`의 표현을 활용한다.

| 최대값·조건 | 기대 결과 |
| --- | --- |
| 균등 분포 `1/9` | 서버 정책의 1단계 |
| p=0.3 | 1단계 |
| p=1/3 | 1단계 |
| p가 1/3보다 큼 | 2단계 |
| p=0.5, p=0.6 | 2단계 |
| p=2/3 | 2단계 |
| p가 2/3보다 큼 | 3단계 |
| p=0.9, p=1 | 3단계 |
| 최댓값 동률 | ID 순서 대표와 동일한 ties |
| 키 누락·추가, 문자열·불리언 값, 범위·합 오류 | 계약 오류 |
| taxonomy·policy 불일치 | 현재 실제 카드 적용 거부 |
| 수정 전 버전·이전 request ID | 현재 결과에 적용하지 않음 |

### 7.3 브라우저와 데이터 보호

| ID | 시나리오 | 기대 결과 |
| --- | --- | --- |
| UI01 | 로그인·가입·동의·새로고침 | 최신 UI 진입과 세션 복원 |
| UI02 | 기록 저장 후 분석 완료 | 봉인→감정 읽기→기존 공개 연출→실제 카드 |
| UI03 | 서버 저장 실패 | 글 유지, 저장 성공으로 표시되지 않음, 저장 재시도 |
| UI04 | 저장 성공 후 분석 실패 | 저장된 기록과 글 유지, 분석만 재시도 |
| UI05 | 저장 요청 중 새 글 입력 | 오래된 완료 응답이 새 초안을 지우지 않음 |
| UI06 | 분석 중 수정·삭제·계정 전환 | 늦은 결과 무시, 계정 혼합 없음 |
| UI07 | HTML·빈 본문·잘못된 JSON·구조화된 오류 | 한국어 안내, busy 해제, 부분 성공 표시 방지 |
| UI08 | 구형 로컬 기록 선택 이관·반복 실행 | 원문·날짜·즐겨찾기·버전 보존, 중복·충돌 안내 |
| UI09 | 개별 삭제 후 되돌리기 | 서버와 목록 복원, 분석·도감 재확인 |
| UI10 | 계정 A 초안→B 로그인→A 로그인 | 계정별 초안 분리와 복원 |
| UI11 | 30편 초과의 유효한 계정 기록 복원 | 서버 한도 내 복원, 구형 snapshot 검증에 의한 손실 방지 |
| UI12 | 모델 미준비·긴 입력 | 봉인 또는 실패 표현과 원문 보존 |
| UI13 | 통계·도감·카드 달력 | 서버 기록과 집계·카드 키 일치 |
| UI14 | 피드·스토리·카드 PNG | 규격·감정·단계·인용 범위 일치 |
| UI15 | 시연 전환·시연 중 실제 저장 | 합성 데이터와 계정 기록 분리 |
| UI16 | 네 뷰포트의 화면·기울이기·터치·재질 | 최신 UI 기준과 회귀 일치 |
| UI17 | 연속 저장·연속 재시도 | 중복 기록·수집 증가·중복 연출 방지 |
| UI18 | 로그아웃 요청 실패 | 실패 안내와 재시도, 로그아웃 완료의 잘못된 확정 방지 |

### 7.4 실제 모델과 영속성

| ID | 실행 | 기대 결과 |
| --- | --- | --- |
| LIVE01 | mock=0에서 앙상블 로드 | 실제 가중치·해시·토크나이저 검증 통과 |
| LIVE02 | DB와 모델 readiness | model_loaded와 database_connected 확인 |
| LIVE03 | 실제 일기 저장·분석 | 유효한 9감정 분포와 서버 카드 정책 |
| LIVE04 | 분석 후 새로고침·재로그인 | DB의 분석·단계·수집 복원 |
| LIVE05 | 컨테이너 재시작 | 기록·카드·동의 상태 유지 |
| LIVE06 | 실제 토큰 수가 256을 넘는 입력 | 잘림 발급 실패 처리, 저장된 원문 유지 |

특정 문장의 실제 감정이나 확률을 고정값으로 기대하지 않는다. 테스트용 고정 응답과 실제 모델 검증 결과를 보고서에서 구분한다.


## 8 실행 명령과 수정 파일 점검

### 8.1 브랜치와 파일 이식 준비

저장소 루트 PowerShell에서 기준을 확인한다. 다음 명령은 구현 에이전트가 작업 시작 시 실행하는 예시다.

```powershell
git status --short --branch
git ls-remote --heads origin refs/heads/frontend refs/heads/dev-taegyuheo
git log -3 origin/frontend --format="%h %ad %an %s" --date=iso-strict
git log -3 origin/dev-taegyuheo --format="%h %ad %an %s" --date=iso-strict
git diff --name-status origin/dev-taegyuheo origin/frontend -- frontend backend contracts infra
```

로컬 원격 참조와 원격 SHA가 다르면 먼저 참조와 필요한 객체를 갱신한다. 기준 파일 목록을 정리한 뒤 통합 브랜치를 준비한다.

```powershell
git switch -c codex/integrate-latest-moment-ui origin/dev-taegyuheo
```

최신 프론트의 `PRODUCT.md`·`DESIGN.md`와 화면·API 문서는 코드 변경에 맞춰 갱신한다. 저장소의 AGENTS·CODEX 지침이 있으면 해당 경로의 적용 범위를 확인한다.

### 8.2 빌드와 회귀 검증

백엔드 기준 브랜치의 package·lockfile을 사용하는 통합 환경에서 실행한다.

```powershell
npm --prefix frontend ci
node frontend/tools/build.mjs
npm --prefix frontend run build
node --test frontend/tests/*.test.cjs
python -m unittest discover -s backend/tests -v
```

Python은 `backend/requirements.txt`가 설치된 검증용 환경을 사용한다. API·DB 테스트는 기존 테스트 코드가 준비하는 격리 DB와 테스트 계정을 사용한다. 기존 의존성 설치 환경이 있으면 그 환경을 우선 확인한다.

최신 프론트의 기존 브라우저 검증 중 변경과 직접 관련된 항목을 수행한다.

```powershell
node frontend/tests/save-feedback.cjs
node frontend/tests/pending-ux.cjs
node frontend/tests/data-safety.cjs
node frontend/tests/moment-card.cjs
node frontend/tests/critique-4.cjs
node frontend/tests/stats-layout.cjs
node frontend/tests/themes.cjs
node frontend/tests/render-cost.cjs
```

기존 테스트의 “외부 요청 없음”, “분석은 항상 pending”, 구형 한도·단계 가정은 실행 모드에 맞춰 수정한다. 단독 시연 검증은 시연 데이터를, 실제 연동 검증은 테스트 계정과 API를 사용한다. 새 연동 브라우저 검사는 `frontend/tests/backend-integration.cjs`에 구성하고 기존 `browser-runtime.cjs`의 연출 대기·공유 도우미를 재사용한다.

```powershell
node frontend/tests/backend-integration.cjs
git diff --check
git status --short
```

브라우저 도구는 기존 `CARDEX_PLAYWRIGHT`·`CARDEX_CHROMIUM` 설정과 설치를 확인한다. 각 검사 스크립트의 URL·브라우저 옵션을 읽고 통합 서버를 대상으로 실행한다. 결과에 사용한 주소와 모드를 기록한다.

### 8.3 컨테이너 통합 검증

검증용 프로젝트 이름 `moment-integration`과 전용 `.env.integration`을 사용한다. 환경 파일에는 테스트 DB·시크릿과 실제 존재하는 모델 루트 경로를 설정한다. 기존 Compose는 mock 모드에서도 모델 경로 bind mount가 설정되어 있으므로 경로 존재 여부를 확인한다.

```powershell
$env:EMOTION_MOCK_MODE = '1'
docker compose -p moment-integration --env-file .env.integration config --quiet
docker compose -p moment-integration --env-file .env.integration up -d --build
docker compose -p moment-integration --env-file .env.integration ps
```

`WEB_PORT`에 정한 포트로 접속해 같은 출처의 HTML·API·refresh 쿠키 흐름을 확인한다. 계약 검증을 마치면 실제 모델 모드로 API를 재시작한다.

```powershell
$env:EMOTION_MOCK_MODE = '0'
docker compose -p moment-integration --env-file .env.integration up -d --force-recreate api
docker compose -p moment-integration --env-file .env.integration logs --tail 100 api
```

`/api/health/ready`가 실제 모델과 DB 준비 상태를 반환하는지 확인하고 LIVE01~LIVE06을 실행한다. 재시작 검증은 같은 검증 프로젝트에서 수행한다. 보고서에는 토큰·비밀번호·원문 전체 대신 검증 결과와 필요한 식별 정보만 남긴다.

### 8.4 파일별 완료 점검

| 파일 또는 영역 | 변경 결과 |
| --- | --- |
| 최신 `frontend/scripts`·`styles`·`assets` | 최신 디자인을 사용하는 통합 화면 |
| `backend-bridge.mjs`·빌드·템플릿 | 기존 API 모듈 내장, 한 가지 실행 경로 |
| 인증 뷰·계정 상태 | 로그인·동의·세션 복원·계정 분리 |
| `app.js`·`persistence.js`·계정 초안 모듈 | 서버 기록 저장과 초안 보존 |
| 기존 `recordsClient.mjs` | 스키마 확인·정확한 필드 변환·버전 충돌 지원 |
| 기존 분석 client·coordinator | 현재 계정·ID·버전·최신 요청 검증 |
| 카드 정책·`cards.js` | 서버 단계·키와 렌더링 결과 일치 |
| 백엔드 분석·기록 서비스·스키마 | 원문·버전 확인과 원자적 결과 반영 |
| 통계·도감·공유 뷰 | 같은 실제 데이터와 카드 결과 사용 |
| 기존 테스트·통합 브라우저 테스트 | 회귀·오류·동시성·실제 연동 검증 |
| 프론트 문서·루트 실행 안내 | 최신 UI와 실제 서버 기능·실행 경로 설명 |

## 9 문제 보고와 진행 기준

### 9.1 작업 중 보고할 내용

중요한 기준 차이, 데이터 손실 가능성이 있는 재현 결과, 실제 연동을 막는 환경 문제를 발견하면 사용자에게 즉시 짧게 보고한다. 보고에는 다음 정보를 포함한다.

1. 문제가 발생한 작업 ID와 파일·API.
2. 실제 관찰 결과와 기대 결과.
3. 현재 진행 가능한 작업.
4. 복구 방법 또는 꼭 필요한 정보.
5. 완료 판정에 미치는 영향.

이 계획서 작성 중 일반 Git 원격 조회는 DNS 오류를 반환했다. GitHub 연결 도구와 허용된 원격 읽기 조회로 내용을 대조하고 두 브랜치의 최신 SHA를 확인했다. 구현 시에도 실제 도구 결과를 근거로 진행 상태를 보고한다.

### 9.2 환경·기능별 회복 기준

| 문제 | 먼저 할 일 | 계속할 작업 | 남길 정보 |
| --- | --- | --- | --- |
| 최신 원격 조회 실패 | 로컬 참조·GitHub 연결·원격 접근 확인 | 고정 SHA의 소스 검토 | 조회 실패와 마지막 확인 SHA |
| 카드 정책 불일치 | 4.4절과 기존 계약 fixtures 대조 | 최신 UI 렌더링·계약 테스트 | 선택한 정책과 문구·시연 영향 |
| 실제 가중치 없음 | 앙상블 manifest와 두 model.pt 경로 확인 | 기존 명시적 mock으로 연동 검증 | 실제 모델 완료에 필요한 파일 |
| 모델 로딩 실패 | labels·hash·토크나이저·구성 모델 확인 | 인증·CRUD·오류 UI 검증 | readiness·로딩 오류 |
| DB 연결·마이그레이션 실패 | 검증 DB 환경·기존 마이그레이션 확인 | UI·클라이언트 대역 테스트 | 실패 명령·실행 로그·DB 상태 |
| 기존 로컬 기록 손상 | 원본 데이터의 읽기 결과와 검증 오류 확인 | 다른 계정 기능·초안 보존 | 이관 실패 원인과 복구 입력 |
| API 클라이언트와 최신 빌드 충돌 | bridge 청크와 스크립트 실행 순서 확인 | 단위 테스트·화면 소스 검증 | 실행 오류·재현 파일 |
| 브라우저 검사 도구 없음 | 기존 Playwright·브라우저 설치 확인 | API·정책·상태 테스트 | 실제 화면 미검증 항목 |
| 서버 저장 409·동시성 오류 | 최신 서버 원문·버전·요청 ID 확인 | 원문 보존·재조회 안내 | 재현 시나리오와 충돌 처리 |
| 기존 테스트의 과거 정책 가정 | 실제 계약과 테스트 목적 확인 | 해당 모드에 맞는 검증 보완 | 바뀐 기대값과 이유 |

구현·계약용 mock 검증·실제 모델 검증의 결과를 각각 기록한다. 실제 모델이나 실제 브라우저 검증이 남으면 해당 단계의 미완료 상태를 명시하고 진행 가능한 작업을 끝낸다.

## 10 최종 완료 확인과 보고 양식

### 10.1 완료 체크리스트

- [ ] 최신 `frontend`와 `dev-taegyuheo` SHA 및 변경 파일을 기록했다.
- [ ] 최신 UI의 소스와 디자인 기준 화면을 확보했다.
- [ ] 로컬 개발·단일 HTML·Nginx 배포가 같은 최신 UI를 제공한다.
- [ ] 인증·필수 동의·refresh·로그아웃·계정 경계를 검증했다.
- [ ] 서버 기록 CRUD와 즐겨찾기·삭제 영향·되돌리기를 연결했다.
- [ ] 계정별 초안과 기존 로컬 기록 선택 이관을 검증했다.
- [ ] 실제 계정 한도와 하루 기록 규칙을 일관되게 적용했다.
- [ ] 서버 저장 성공 응답의 ID·버전·원문으로 분석한다.
- [ ] 늦은 응답·수정·삭제·동시 저장이 현재 데이터에 잘못 반영되지 않는다.
- [ ] 백엔드 카드 정책·키·도감과 실제 카드 화면이 일치한다.
- [ ] 저장 성공·실패와 분석 성공·실패를 올바르게 안내한다.
- [ ] 통계의 최신 3일 창 색·선 공백과 서버 분석이 일치한다.
- [ ] 실제 카드·피드·스토리 공유 이미지와 인용 범위를 확인했다.
- [ ] 최신 UI의 지정 뷰포트와 테마·효과 회귀를 통과했다.
- [ ] 실제 모델 모드와 DB 재시작 후 보존을 확인했다.
- [ ] 테스트 결과·화면 비교·수정 파일·미검증 항목을 보고했다.

### 10.2 최종 보고 항목

| 항목 | 기록할 내용 |
| --- | --- |
| 작업 기준 | UI·백엔드 SHA와 통합 작업 커밋 |
| 완료 상태 | 구현·계약 검증·실제 모델·브라우저의 수행 상태 |
| 수정 파일 | 파일 링크와 사용자 동작에 미치는 변경 |
| 주요 결정 | 카드 정책·계정 저장·초안·빌드 방식과 이유 |
| 테스트 | 실행 명령과 API·UI·LIVE 시나리오의 결과 |
| 디자인 | 기준·완료 이미지 위치와 해결한 차이 |
| 데이터 | 계정 분리·원문 보존·이관·동시성·재시작 결과 |
| 남은 문제 | 정확한 재현·영향·필요한 입력 또는 환경 |

위 체크리스트는 구현 결과를 근거로 갱신한다. 최종 문서는 실제 완료 항목과 수행할 수 없었던 검증을 사용자가 구별할 수 있게 작성한다.
