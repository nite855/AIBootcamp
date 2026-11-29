# dev-merge 통합 구현·검증 산출물 (2026-11-29)

- 대상 브랜치: `dev-merge`
- 디자인 비교 기준: `origin/frontend@b81636f`
- 실제 모델 버전: `ensemble-seed42-0d8b1030640a-7aa8e4fe93f1` (`EMOTION_MOCK_MODE=0`, 읽기 전용 마운트)
- 단일 HTML SHA256 (`frontend/index.html`, `frontend/dist/index.html`, Nginx `/`): `260076b3e83a2c79610d9f9efab465f04dd6ecdd26f289e6e7ff202b147bfd3d` (`4,541,908` bytes)

## 포함 파일

- `browser-verification.json`: R01·V02·V03·V04 실제 PostgreSQL + 실제 앙상블 모델 브라우저 검증 수치 요약
- `ops-verification.json`: R02 PostgreSQL `StaleDataError` 확인, 읽기 전용 모델 마운트, V05 재시작 보존·콜드 로딩 응답 요약
- `auth-login-desktop.png`, `auth-register-desktop.png`, `auth-consents-desktop.png`: 인증·회원가입·동의 관리 화면
- `write-desktop-1440.png`, `write-laptop-1366.png`, `write-mobile-390.png`, `write-mobile-320.png`: 4종 기준 뷰포트 홈·작성 화면
- `catalog-real-desktop.png`: 실제 9감정 분석 결과 기반 27슬롯 도감 화면
- `stats-real-desktop.png`: 실제 9감정 확률 기반 월간 통계·3일 이동평균·결측일 공백 화면
- `share-real-desktop.png`: 카드 공유 미리보기·인용 제한·확률 표시 토글 화면
- `settings-dark-desktop.png`: 다크 스킴 테마 설정·프로필 화면
