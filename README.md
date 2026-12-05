# Erun's English Coaching — 상용 버전

내 직업에 맞춘 30분 영어 스피킹 코칭 서비스. 정적 웹사이트(GitHub Pages) + Firebase(로그인·데이터·AI·서버 기능) + 토스페이먼츠(자동결제).

## 지금 바로 테스트하기 (데모 모드 · 무료 Gemini 키)

`assets/config.js`의 `demoMode: true` 이고 Firebase 설정이 비어 있으면 **데모 모드**로 동작해요.

- 사이트를 열면 상단에 🧪 데모 모드 띠가 보여요. 첫 AI 요청 때 **내 무료 Gemini API 키**(aistudio.google.com)를 한 번 물어보고 이 브라우저에만 저장해요.
- 무료 체험(기기당 3회) → 회원가입(소셜 버튼은 흉내만) → 결제(토스 대신 확인창) → 학습 → 세션 차감 → 해지·환불 계산까지 전부 이 브라우저 안에서 흉내 내요.
- 띠의 **데모 초기화**로 가입·결제·체험 횟수·키를 모두 지우고 처음부터 다시 해 볼 수 있어요.
- 키가 브라우저에 있으므로 **테스트 전용**이에요. Firebase를 연결하면 자동으로 실제 모드가 되고, 출시 전에는 `demoMode: false` 로 바꾸세요.

## 페이지

| 파일 | 내용 |
|---|---|
| `index.html` | 서비스 소개 + 접속 시 뜨는 30초 온보딩 팝업 |
| `trial.html` | 가입 없는 무료 체험 3분 (텍스트 채팅 2분 30초 + 리포트 30초) · 주제 3개(K-POP / 영어 면접 / 온라인 미팅) · 평생 3회 · 리포트는 가입 후 내 기록으로 이동 |
| `signup.html` | 소셜 로그인 가입(Google·카카오·네이버·Facebook) · 만 18세 확인 · 약관 동의 → 결제 버튼 |
| `pricing.html` | 월 요금제(토스 카드 등록·자동결제) · 면접 7일 패스(토스 일반 결제) · 해지/변경/환불 |
| `checkout-success.html`, `checkout-fail.html` | 토스 결제 후 돌아오는 화면 |
| `app.html` | 구독 회원 전용 학습 앱 |
| `terms.html`, `privacy.html` | 이용약관(공정 사용 정책 포함), 개인정보처리방침 — **출시 전 법률 검토 필요** |

## 보안·개인정보 설계

- **Gemini API 키는 브라우저에 없음**: Firebase AI Logic이 서버에서 키를 보관하고, App Check로 내 사이트에서 온 요청만 통과시킴.
- **비밀번호 없음**: Google 로그인만 사용. 이름·전화번호·성별·생년월일 저장 안 함 (생년월일은 서버에서 만 18세 확인 후 폐기).
- **Firestore `users/{uid}`**: 무작위 닉네임, 연령 확인 여부, 약관 동의, 구독 상태, 세션 횟수만. 본인만 읽기 가능, 쓰기는 서버만.
- **카드 정보 없음**: 카드는 토스 결제창에서만 입력. 서버는 토스가 발급한 빌링키만 `billing/{uid}`(브라우저 접근 차단)에 보관.
- **대화·음성 미보관**: AI 처리에만 쓰고 서버에 저장하지 않음. 학습 기록은 사용자 브라우저(localStorage).
- **무료 체험 제한** (화면에 횟수 안내 없이 차단, `functions/index.js` `trialStart`)
  - 기기: 익명 계정과 기기 표시값(localStorage·쿠키·IndexedDB 세 곳, 하나만 남아도 복원) 각각 평생 3회
  - 같은 네트워크(해시): 1시간 5회 · 하루 20회 속도 제한만 (공용 와이파이 오탐 방지, 평생 제한 없음)
  - 하루 전체: `functions/.env`의 `TRIAL_DAILY_BUDGET_KRW`(기본 100000) ÷ `TRIAL_COST_KRW`(기본 100) = 하루 1,000회
  - App Check(reCAPTCHA Enterprise)로 자동 반복 요청 차단 체험 기록은 마지막 체험 1년 뒤 자동 삭제(TTL).
- **링크 미리보기**: `assets/og.png`(1200×630)와 og/twitter 메타 태그. 도메인을 바꾸면 각 HTML의 `og:url`·`og:image` 주소도 바꾸기.

## 처음 설정 (운영자)

1. **Firebase 프로젝트** (Blaze 요금제 필요)
   - Authentication → 로그인 방법: **Google**, **익명** 사용 설정 → 승인된 도메인에 `dycmqk02-hub.github.io` 추가
   - Firestore 데이터베이스 만들기 (서울 `asia-northeast3`)
   - AI Logic → **Gemini Developer API** 시작, **유료 등급(결제 연결)** 확인, 사용자별 요청 한도(분당 20회) 설정
   - App Check → 웹 앱을 **reCAPTCHA Enterprise**로 등록 → AI Logic·Cloud Functions에 **적용(Enforce)**
   - 프로젝트 설정 → 웹 앱 추가 → 구성 값을 `assets/config.js`의 `firebase`에, reCAPTCHA 사이트 키를 `appCheckSiteKey`에 넣기
   - Firestore → TTL 정책: 컬렉션 그룹 `trials`, 필드 `expireAt`
2. **토스페이먼츠**
   - 가맹점 가입 후 **자동결제(빌링) 이용 신청** (별도 계약). 면접 7일 패스는 일반 결제(결제위젯 없이 SDK `requestPayment`)라 기본 계약으로 가능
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
4. **요금** — Daily·Flex 월 60,000원, 면접 7일 패스 63,000원(단건, Job Interview 60개 대화 전용). 연간 요금제(Daily 연간·Flex 연간 700,000원)는 `visible: false`로 만들어만 둠 → 표시하려면 `assets/config.js`에서 `visible: true`, `functions/plans.js`에서 `hidden` 삭제, 이용약관 제4조 표에 행 추가. 바꿀 때는 `assets/config.js`의 `plans`와 `functions/plans.js`를 같은 값으로 수정 후 둘 다 배포
5. **비용 방어** — Google Cloud 결제 → 예산 및 알림에서 월 예산 알림(50%·90%·100%) 설정, AI Logic 사용자별 분당 한도 20회 유지
6. **로그인 수단 추가** (설정 후 `assets/config.js`의 `loginProviders`에서 true로)
   - Google: Authentication에서 사용 설정만 하면 됨
   - 카카오: Authentication을 **Identity Platform으로 업그레이드** → 새 제공업체 → OpenID Connect, 제공업체 ID `oidc.kakao`, 발급자 `https://kauth.kakao.com`, 클라이언트 ID = 카카오 REST API 키, 시크릿 = 카카오 Client Secret. 카카오 개발자 콘솔에서 OpenID Connect 활성화, Redirect URI에 `https://<프로젝트ID>.firebaseapp.com/__/auth/handler` 등록, 동의 항목은 최소(닉네임 등 선택 항목 끄기)
   - 네이버: Firebase 기본 지원이 아니라 서버 토큰 방식. 네이버 개발자센터에 애플리케이션 등록(Callback URL: `https://dycmqk02-hub.github.io/Commercialization-English-Coaching/naver-callback.html`), `functions/.env`에 `NAVER_CLIENT_ID=...`, `firebase functions:secrets:set NAVER_CLIENT_SECRET`, `assets/config.js`의 `naverClientId`에 Client ID
   - Facebook: Meta 개발자 앱 생성 후 Authentication에서 Facebook 사용 설정 (인스타그램 계정 로그인은 Meta가 제공하지 않아 대신 사용)

## 세션 횟수 규칙

- Daily: 하루 1회 (이용 기간 최대 31회) · Flex: 하루 최대 3회, 이용 기간 총 25회 · 면접 7일 패스: 하루 최대 10회, 7일간 총 60회, **Job Interview 과정만** (서버 `startSession`에서도 차단)
- 연간 요금제: 12개월, 매달 결제일과 같은 날 그 달의 횟수를 새로 채움
- "30분 세션 시작"을 누를 때 차감. 시작 3분 안에 대화 없이 나가면 복구. 같은 챕터를 40분 안에 다시 열면 차감 안 함.
- 하루 = 한국 시간 자정 기준, 이용 기간 = 결제일부터 1개월. 남은 횟수 이월 없음.
- 자동결제: 매일 09:00(한국 시간) 만료된 구독을 갱신. 실패 시 3일간 재시도(그동안 남은 횟수 이용 가능) 후 해지.

## 환불 규칙 (functions `computeRefund`)

- 미사용: 전액 / 사용: 결제액 − max(사용 세션 수 × 1회 금액, 경과일수 × 1일 금액) / 월 요금제는 남은 기간 7일 미만 환불 불가
- 1일 금액(`dayUnit`): 월 요금제는 달의 실제 일수와 관계없이 **30일 기준** 2,000원 (31일 달은 마지막 하루, 2월은 1~2일치가 환불되지 않음) · 면접 7일 패스 9,000원(63,000 ÷ 7)
- 1회 금액(`refundUnit`): Daily 2,000원(60,000 ÷ 30) · Flex 2,400원(60,000 ÷ 25) · 면접 7일 패스 1,050원(63,000 ÷ 60)
- 요금제 화면에서 예상 금액 확인 후 바로 요청 → 토스 결제 취소 API로 부분/전액 취소, 구독 즉시 종료

## 내 목소리 녹음

- 세션 중 대화(15분)와 발음 연습 녹음을 **브라우저 안에서만** 만들고, 결과 화면에서 즉시 내려받기. 서버 업로드·보관 없음.
- 결과 화면을 떠나거나 새로고침하면 사라짐 (떠날 때 경고 표시).

Copyright © 2026 Erun Education Inc. All rights reserved.
