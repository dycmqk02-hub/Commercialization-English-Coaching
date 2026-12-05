/* Erun's English Coaching — 서비스 설정
 * 이 파일의 값은 브라우저에 공개돼도 괜찮은 값만 넣어요.
 * (Firebase 웹 설정과 토스 "클라이언트 키"는 공개용이에요. 토스 "시크릿 키"와 Gemini 키는 절대 넣지 마세요.)
 */
window.APP_CONFIG = {
  // 데모 모드: Firebase·토스 없이 내 무료 Gemini API 키로 전체 흐름을 테스트 (가입·결제·횟수는 이 브라우저에만 흉내 내어 저장)
  // 실제 서비스를 열 때는 반드시 false 로 바꿔요.
  demoMode: true,

  // Firebase 콘솔 › 프로젝트 설정 › 내 앱(웹) › SDK 설정 및 구성 값을 그대로 붙여 넣어요.
  firebase: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: ''
  },
  // Firebase 콘솔 › App Check › 웹 앱에 등록한 reCAPTCHA Enterprise 사이트 키
  appCheckSiteKey: '',
  // Cloud Functions 지역 (functions/index.js 의 REGION 과 같아야 해요)
  functionsRegion: 'asia-northeast3',
  // 토스페이먼츠 › 개발자센터 › API 키 › 클라이언트 키 (자동결제 계약 후 라이브 키로 교체)
  tossClientKey: '',

  // 로그인 수단 — 콘솔 설정을 마친 것만 true 로 바꿔요 (README 참고)
  loginProviders: { google: true, kakao: false, naver: false, facebook: false },
  // 네이버 로그인용 Client ID (공개값). Client Secret 은 서버 비밀값(NAVER_CLIENT_SECRET)에만 넣어요.
  naverClientId: '',

  models: {
    text: 'gemini-3.8-flash',      // 대화·교정·채점
    lite: 'gemini-3.5-flash-lite'  // 챕터 자료·힌트·해석·체험 대화
  },

  // 요금제 — functions/plans.js 와 반드시 같은 값으로 맞춰요.
  // dayUnit: 환불 시 경과 1일 금액 (한 달은 실제 일수와 관계없이 30일로 계산)
  // kind: sub(매달 자동결제) / pass(단건 결제) · months·days: 이용 기간 · refundUnit: 환불 시 1회 금액 · visible: 요금제 화면 표시 여부
  plans: [
    { id: 'daily', kind: 'sub', name: 'Daily', ko: '데일리', price: 60000, months: 1, perDay: 1, perCycle: 31, refundUnit: 2000, dayUnit: 2000,
      dsc: '하루 1회 · 매일 꾸준히 30분', badge: '꾸준히', visible: true },
    { id: 'flex', kind: 'sub', name: 'Flex', ko: '플렉스', price: 60000, months: 1, perDay: 3, perCycle: 25, refundUnit: 2400, dayUnit: 2000,
      dsc: '하루 최대 3회 · 한 달 25회', badge: '몰아서', visible: true },
    // 면접 7일 패스: Job Interview 과정 60개 대화만 이용 · 환불은 하루 9,000원(63,000 ÷ 7)과 1회 1,050원(63,000 ÷ 60) 중 큰 금액 공제
    { id: 'pass7', kind: 'pass', name: '면접 7일 패스', ko: '단건', price: 63000, days: 7, perDay: 10, perCycle: 60, refundUnit: 1050, dayUnit: 9000, onlyCategory: 'interview',
      dsc: '7일 동안 하루 최대 10회 · 면접 대화 60개 전부', badge: '면접 대비', visible: true },
    // 연간 요금제 (만들어만 두고 아직 표시하지 않음 — 월 60,000 × 12 = 720,000에서 20,000 할인)
    { id: 'daily_year', kind: 'sub', name: 'Daily 연간', ko: '연간', price: 700000, months: 12, perDay: 1, perCycle: 31, refundUnit: 2000, dayUnit: 1944,
      dsc: '하루 1회 · 12개월 (매달 횟수 새로 채움)', badge: '연간 할인', visible: false },
    { id: 'flex_year', kind: 'sub', name: 'Flex 연간', ko: '연간', price: 700000, months: 12, perDay: 3, perCycle: 25, refundUnit: 2400, dayUnit: 1944,
      dsc: '하루 최대 3회 · 매달 25회 · 12개월', badge: '연간 할인', visible: false }
  ],

  // 30초 온보딩 무료 체험 (텍스트 채팅)
  trial: { chatSeconds: 150, reportSeconds: 30, maxTurns: 12, lifetimeMax: 3 },

  termsVersion: '2026-12-05'
};
