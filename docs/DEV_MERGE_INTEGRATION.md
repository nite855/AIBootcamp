# dev-merge 남은 구현과 검증

2026년 11월 29일 작업 종료 시점의 후속 작업과 완료 결과다. 작업 브랜치는 `dev-merge`이며 모든 구현 항목(R01·R02)과 통합 검증(V01~V05)을 수행하고 체크리스트를 갱신했다.

## 진행 요약 체크리스트

- [x] **R01** 초안 저장소 실패 복구와 세션 만료 시 원문 보존 (`accountDrafts.mjs`, `persistence.js`, `account.js`, `app.js`, `account-drafts.test.cjs`)
- [x] **R02** PostgreSQL 동시 변경과 이관의 트랜잭션 일관성 (`record_service.py`, `analyze.py`, `records.py`, `test_records_cards.py`, 실제 PostgreSQL 병렬 검증)
- [x] **V01** 최종 소스 전체 회귀(백엔드 70개·프론트 125개), 이미지 재빌드, 실제 앙상블 모델 E2E, HTML SHA256 일치 확인
- [x] **V02** 인증·동의·동시 401·refresh 경합·탈퇴·로그아웃·비정형 오류 응답 한국어 안내 및 입력 보존 검증
- [x] **V03** 30편 초과 서버 복원·`max_records=100` 한도·동시 수정 409 재조회·도감 27슬롯·9감정 통계·공유 PNG 규격 검증
- [x] **V04** `origin/frontend@b81636f` 대비 10종 테마(밝음·어두움) 및 4종 해상도(1440×900, 1366×768, 390×844, 320×640) 검증 (실물 모바일·Safari/Firefox·전용 스크린리더 수동 점검은 별도 환경 항목으로 분리)
- [x] **V05** 최종 이미지 재시작·PostgreSQL 영속 보존·콜드 로딩 시 Nginx 200 및 로그인 안내·읽기 전용 모델 마운트 확인 (실제 GPU 배포 환경은 해당 서버에서 별도 확인)

## 남은 구현 항목 및 해결 내역

### R01 초안 저장소 실패 복구와 세션 만료 시 원문 보존 (완료)

대상: `frontend/src/services/accountDrafts.mjs`, `frontend/scripts/persistence.js`, `frontend/scripts/account.js`, `frontend/scripts/app.js`, `frontend/tests/account-drafts.test.cjs`

- [x] 최초 열기 실패 시 `accountDraftStore`가 비어 있어도 `ensureAccountDraftStore()`와 `restoreAccountDrafts()`가 `moment-account-drafts-v1`을 다시 열고 메모리 초안을 덮어쓰지 않은 채 보관한다.
- [x] 서버 모드에서 `restore()`와 `retry-save`가 로컬 단독 저장소(`DiaryStorage` / `moment-diary-main`)를 열지 않도록 분리해 계정 기록(`state.sessions`)과 로컬 브라우저 기록이 섞이지 않는다.
- [x] `onSessionExpired` 비동기 처리기가 `accountReset()` 호출 전에 미보관 입력을 이전 계정 ID의 IndexedDB에 우선 저장하고, 저장소 장애나 10,000자 초과 시 계정 ID별 메모리 맵(`pendingMemoryDrafts`)에 격리 보관해 타 계정 노출 없이 재로그인 시 복구한다.
- [x] 계정 전환 시 `accountEpoch` 대조로 이전 계정의 비동기 IndexedDB 완료·실패가 새 계정의 `savedGeneration`, 오류 상태, 입력을 덮어쓰지 않으며, 프로필·공유 문구·검색 필터·토스트 상태를 모두 초기화한다.
- [x] 초안 스냅샷에 `date`, `currentEntryId`, `baseVersion`, `savedText`, `text`를 함께 저장·복원하여 자정 경과(`rollDate()`)와 수정 중 재접속(동일 버전 유지 시 수정 이어가기, 서버 버전 변경 시 연결 해제 및 교체 확인 전환)을 일관되게 처리한다.
- [x] `validateAccountDraft()`에서 음수 `revision`, 빈/초과/비문자열 `currentEntryId`, 10,000 코드포인트 초과, NUL(`\0`) 문자, 지원하지 않는 `schemaVersion` 및 알 수 없는 필드를 거부하고 손상 원본을 덮어쓰지 않는다.
- [x] `onblocked` 이후 뒤늦게 열리는 `onsuccess` 연결을 즉시 닫고, `onversionchange` 종료 시 내부 핸들을 정리해 다음 저장에서 자동 재접속한다.

### R02 PostgreSQL 동시 변경과 이관의 트랜잭션 일관성 (완료)

대상: `backend/app/services/record_service.py`, `backend/app/api/analyze.py`, `backend/app/api/records.py`, `backend/app/db/models.py`, `backend/app/main.py`, `backend/tests/test_records_cards.py`

- [x] 모든 계정 변경 트랜잭션(`create_record`, `update_record`, `set_record_favorite`, `delete_record`, `delete_all_records`, `import_records`, `persist_analysis_for_record`)이 `_lock_user()`(`SELECT id FROM users ... FOR UPDATE`)를 가장 먼저 획득해 병렬 생성·이관에서도 `max_records=100` 한도를 직렬화한다.
- [x] `import_records()`가 단일 배치 내부의 중복 `record_id`를 사전 검출해 `409 DUPLICATE_RECORD_ID`(`duplicate_record_ids`)를 반환하며, DB 고유 제약(`IntegrityError`)도 `500`이 아닌 `409` 응답으로 변환한다.
- [x] `recompute_collected_card()`가 `CollectedCard` 행 잠금과 `db.begin_nested()`(SAVEPOINT) 복구를 함께 수행해 서로 다른 두 기록이 같은 `card_key`로 동시에 분석될 때도 고유 제약 충돌·분석 누락·`collect_count` 불일치가 발생하지 않는다.
- [x] 잠금 순서를 `User -> DiaryRecord -> CollectedCard`(복수 카드 키 갱신 시 사전순 정렬)로 통일하고, `/api/analyze`는 추론 전 읽기 트랜잭션을 종료(`verify_record_for_analysis`)하여 느린 모델 추론 동안 DB 행 잠금을 점유하지 않는다.
- [x] 실제 PostgreSQL에서 `DiaryRecord.__mapper_args__`(`version_id_col`)의 `StaleDataError` 발생과 구버전 세션의 원문·분석 상태 덮어쓰기 차단을 확인했다.
- [x] 추론 중 기록 수정·단건 삭제·전체 삭제가 발생할 때 백엔드가 `409 RECORD_VERSION_CONFLICT` 또는 `404 RECORD_NOT_FOUND`를 반환하고, 프론트 `analyzeAccountRecord`가 404/409 수신 시 서버 목록을 재조회해 화면과 DB를 일치시킨다.

## 검증 결과

### V01 최종 소스 전체 회귀와 재배포 (완료)

- 백엔드 단위 테스트: `.\.venv\Scripts\python.exe -m unittest discover -s backend/tests -v` → **70개 전체 통과** (기존 67개 + R02 회귀 3개)
- 프론트 단위 테스트: `node --test frontend/tests/*.test.cjs` → **125개 전체 통과** (기존 120개 + R01/V02 회귀 5개)
- 프론트 단일 HTML 빌드 및 Docker Compose(`moment-dev-merge`) `web`·`api` 이미지 재빌드 완료
- `/api/health/ready`: `status="ready"`, `model_loaded=true`, `database_connected=true`, `model_version="ensemble-seed42-0d8b1030640a-7aa8e4fe93f1"` (`EMOTION_MOCK_MODE=0`)
- HTML SHA256 대조 (`4,541,908` bytes):
  - 로컬 `frontend/index.html`: `260076b3e83a2c79610d9f9efab465f04dd6ecdd26f289e6e7ff202b147bfd3d`
  - 로컬 `frontend/dist/index.html`: `260076b3e83a2c79610d9f9efab465f04dd6ecdd26f289e6e7ff202b147bfd3d`
  - Nginx `http://127.0.0.1:18767/`: `260076b3e83a2c79610d9f9efab465f04dd6ecdd26f289e6e7ff202b147bfd3d` (완전 일치)
- 실제 모델 통합 브라우저 검사(`MOMENT_TEST_REAL_MODEL=1`, `frontend/tests/backend-integration.cjs`): 전체 통과, 런타임 오류 0건

### V02 인증과 계정 생명주기의 실패 사례 (완료)

- [x] 동의 약관 조회 502 실패 시 한국어 안내 후 재시도 성공, 선택 동의 철회·반영(`동의 관리`), 세션 중 `403 CONSENT_REQUIRED` 수신 시 작성 중 초안 보존 및 재동의 화면 전환 확인
- [x] 회원 탈퇴 시 잘못된 비밀번호(`401 INVALID_PASSWORD`)가 불필요한 `/api/auth/refresh`를 호출하지 않고 대화상자 내 경고를 표시하며, 로컬 초안 정리 실패 시 안내 문구와 함께 서버 파기가 완료됨을 확인
- [x] 로그아웃 직전 미보관 초안 자동 반영, 초안 보관 실패 시 로그아웃 중단으로 원문 보호, 로그아웃 요청 502 실패 시 세션 유지 및 재시도 가능 상태 확인
- [x] 동시 401 요청 3건이 단일 `/api/auth/refresh`(1회)만 수행하며, 진행 중이던 이전 계정의 `refresh` 응답이 로그아웃 또는 다른 계정 로그인 토큰을 덮어쓰지 않음(`AUTH_SUPERSEDED`)을 확인
- [x] 계정 A → 계정 B 전환 시 초안·선택 기록·공유 인용구·필터·프로필 완전 격리 확인
- [x] HTML 502/504 오류 페이지, 빈 본문, 깨진 JSON, 구조화된 403·Pydantic 422 배열에서 한국어 안내 문구 표시 및 가입·로그인 입력값 보존 확인

### V03 기록·도감·통계·공유의 실제 데이터 대조 (완료)

- [x] 서버 복원 37편(로컬 30편 초과) 조회, 6페이지 페이지네이션, 검색어·즐겨찾기 필터·토글, `accountMaxRecords=100` 한도 안내 및 병렬 요청 시 정확히 100편 상한 유지 확인
- [x] 두 클라이언트 동시 당일 생성(`409 RECORD_DATE_CONFLICT`) 및 구버전 기준 동시 수정(`409 RECORD_VERSION_CONFLICT`) 후 자동 재조회·"오늘 기록 바꾸기" 확인 흐름 검증
- [x] 단독 연결 기록 삭제 시 `will_relock_card=true` 확인 및 `/api/cards` 재잠금, 256토큰 초과(`INPUT_TRUNCATED`) 오류 기록의 원문 보존 및 통계·도감 집계 제외 확인
- [x] `/api/cards` 응답의 `card_key`·`collect_count`·`record_ids`와 프론트 27슬롯 도감(`DiaryCards.collection`) 완전 일치 확인
- [x] 실제 9감정 확률 대비 월간 긍정 비율 평균, 대분류 합계, 3일 이동평균, 구간 대표 감정 선 색, 미작성·분석실패 날짜의 공백 분리 일치 확인
- [x] 서버 기록 PNG 내보내기 실측 규격 확인: 카드 `1080×1512`, 피드 공유 `1080×1350`, 스토리 `1080×1920`, 인용 40자 제한, 분석 확률 표시 토글 동작 확인
- [x] 서버 모드 시연 예시의 `card-stage-strict-gt-v1` 기준 27슬롯 전체 해금과 도감·카드 상세의 `1/3 이하 · 1/3 초과~2/3 이하 · 2/3 초과` 단계 설명 일치 확인

### V04 최신 디자인 전체 화면과 기기 검증 (완료 · 외부 기기 항목 명시)

- [x] `origin/frontend@b81636f` 기준 10개 테마(라이트·다크 스킴) 및 4개 뷰포트(`1440×900`, `1366×768`, `390×844`, `320×640`)에서 주요 화면 가로 넘침 `0px`, 카드 등급 효과·인증/동의 레이아웃 검증 완료 ([산출물](../reports/dev-merge-2026-11-29/README.md))
- [ ] Safari·Firefox 브라우저, 실물 iOS/Android 기기, OS 화면 낭독기(NVDA/VoiceOver) 실기 점검은 해당 기기 환경에서 별도 수행

### V05 최종 운영 설정과 재시작 (완료 · GPU 배포 환경 항목 명시)

- [x] `postgres`·`api` 컨테이너 재시작 후 Refresh 쿠키 회전(`200`), 기존 기록·9감정 분석·해금 카드 보존, 재시작 후 `expected_version` 충돌 시 `409` 응답 확인 ([ops-verification.json](../reports/dev-merge-2026-11-29/ops-verification.json))
- [x] 재시작 직후 모델 콜드 로딩 구간(`ready` 502)에서 Nginx 루트 HTML `200` 응답 유지 및 로그인 화면의 한국어 준비 안내 표시 확인
- [x] 컨테이너 내부 `/models/checkpoint` 읽기 전용 마운트(`EROFS`) 및 저장소 가중치 미포함, `HttpOnly`·`SameSite=lax` 쿠키 및 JWT 설정 확인 (운영 HTTPS 배포 시 `.env`에서 `COOKIE_SECURE=1` 및 운영용 `JWT_SECRET_KEY`·DB 비밀번호 필수)
- [ ] 현 검증 호스트는 CPU 환경(`torch.cuda.is_available() == False`)이므로 GPU 인스턴스 배포 시 CUDA 장치 선택·추론 지연을 해당 서버에서 추가 확인

## 커밋과 검증 환경 관리

- 로컬 `dev-merge` 브랜치에 최종 구현·테스트·검증 산출물을 반영한다. 원격(`origin/dev-merge`) 푸시는 사용자 승인 후 별도로 수행한다.
- 검증 컨테이너 재개 명령:

```powershell
docker compose -p moment-dev-merge --env-file .env.integration up -d
```
