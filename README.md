# Erun's English Coaching — 상용 버전

내 직업에 맞춘 30분 영어 스피킹 코칭 서비스. 정적 웹사이트(GitHub Pages) + Firebase(로그인·데이터·AI·서버 기능) + 토스페이먼츠(자동결제).

## 페이지

| 파일 | 내용 |
|---|---|
| `index.html` | 서비스 소개 + 접속 시 뜨는 30초 온보딩 팝업 |
| `trial.html` | 가입 없는 무료 체험 (텍스트 채팅 2분 30초 + 리포트 30초) |
| `signup.html` | Google 로그인 가입 · 만 18세 확인 · 약관 동의 → 결제 버튼 |
| `pricing.html` | 요금제 · 토스 카드 등록 · 해지/변경 |
| `checkout-success.html`, `checkout-fail.html` | 토스 결제 후 돌아오는 화면 |
| `app.html` | 구독 회원 전용 학습 앱 |
| `terms.html`, `privacy.html` | 이용약관(공정 사용 정책 포함), 개인정보처리방침 — **출시 전 법률 검토 필요** |

## 보안·개인정보 설계

- **Gemini API 키는 브라우저에 없음**: Firebase AI Logic이 서버에서 키를 보관하고, App Check로 내 사이트에서 온 요청만 통과시킴.
- **비밀번호 없음**: Google 로그인만 사용. 이름·전화번호·성별·생년월일 저장 안 함 (생년월일은 서버에서 만 18세 확인 후 폐기).
- **Firestore `users/{uid}`**: 무작위 닉네임, 연령 확인 여부, 약관 동의, 구독 상태, 세션 횟수만. 본인만 읽기 가능, 쓰기는 서버만.
- **카드 정보 없음**: 카드는 토스 결제창에서만 입력. 서버는 토스가 발급한 빌링키만 `billing/{uid}`(브라우저 접근 차단)에 보관.
- **대화·음성 미보관**: AI 처리에만 쓰고 서버에 저장하지 않음. 학습 기록은 사용자 브라우저(localStorage).
- **무료 체험 제한**: 기기당 하루 1회, 네트워크(해시) 하루 3회. 체험 기록은 7일 후 자동 삭제(TTL).

## 처음 설정 (운영자)

1. **Firebase 프로젝트** (Blaze 요금제 필요)
   - Authentication → 로그인 방법: **Google**, **익명** 사용 설정 → 승인된 도메인에 `dycmqk02-hub.github.io` 추가
   - Firestore 데이터베이스 만들기 (서울 `asia-northeast3`)
   - AI Logic → **Gemini Developer API** 시작, **유료 등급(결제 연결)** 확인, 사용자별 요청 한도(분당 20회) 설정
   - App Check → 웹 앱을 **reCAPTCHA Enterprise**로 등록 → AI Logic·Cloud Functions에 **적용(Enforce)**
   - 프로젝트 설정 → 웹 앱 추가 → 구성 값을 `assets/config.js`의 `firebase`에, reCAPTCHA 사이트 키를 `appCheckSiteKey`에 넣기
   - Firestore → TTL 정책: 컬렉션 그룹 `trials`, 필드 `expireAt`
2. **토스페이먼츠**
   - 가맹점 가입 후 **자동결제(빌링) 이용 신청** (별도 계약)
   - 클라이언트 키 → `assets/config.js`의 `tossClientKey`
   - 시크릿 키 → `firebase functions:secrets:set TOSS_SECRET_KEY` (코드·저장소에 절대 넣지 않기)
3. **서버 기능 배포** (PC에 Node.js 20, Firebase CLI 설치)
   ```bash
   cd functions && npm install && cd ..
   firebase login
   firebase use --add          # 내 프로젝트 선택
   firebase deploy --only functions,firestore:rules
   ```
   App Check 설정 전에 잠깐 테스트하려면 `functions/.env`에 `ENFORCE_APP_CHECK=false` (출시 전 반드시 삭제)
4. **요금** — `assets/config.js`의 `plans`와 `functions/plans.js`를 같은 값으로 수정 후 둘 다 배포

## 세션 횟수 규칙

- Daily: 하루 1회 (이용 기간 최대 31회) · Flex: 하루 최대 3회, 이용 기간 총 25회
- "30분 세션 시작"을 누를 때 차감. 시작 3분 안에 대화 없이 나가면 복구. 같은 챕터를 40분 안에 다시 열면 차감 안 함.
- 하루 = 한국 시간 자정 기준, 이용 기간 = 결제일부터 1개월. 남은 횟수 이월 없음.
- 자동결제: 매일 09:00(한국 시간) 만료된 구독을 갱신. 실패 시 3일간 재시도(그동안 남은 횟수 이용 가능) 후 해지.

Copyright © 2026 Erun Education Inc. All rights reserved.
