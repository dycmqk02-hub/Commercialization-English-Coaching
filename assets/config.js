/* Erun's English Coaching — 서비스 설정
 * 이 파일의 값은 브라우저에 공개돼도 괜찮은 값만 넣어요.
 * (Firebase 웹 설정과 토스 "클라이언트 키"는 공개용이에요. 토스 "시크릿 키"와 Gemini 키는 절대 넣지 마세요.)
 */
window.APP_CONFIG = {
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
  loginProviders: { google: true, kakao: false, naver: false, apple: false, facebook: false },
  // 네이버 로그인용 Client ID (공개값). Client Secret 은 서버 비밀값(NAVER_CLIENT_SECRET)에만 넣어요.
  naverClientId: '',

  models: {
    text: 'gemini-3.8-flash',      // 대화·교정·채점
    lite: 'gemini-3.5-flash-lite'  // 챕터 자료·힌트·해석·체험 대화
  },

  // 요금제 — functions/plans.js 와 반드시 같은 값으로 맞춰요.
  plans: [
    { id: 'daily', name: 'Daily', ko: '데일리', price: 60000, perDay: 1, perCycle: 31,
      dsc: '하루 1회 · 매일 꾸준히 30분', badge: '꾸준히' },
    { id: 'flex', name: 'Flex', ko: '플렉스', price: 60000, perDay: 3, perCycle: 25,
      dsc: '하루 최대 3회 · 한 달 25회', badge: '몰아서' }
  ],

  // 30초 온보딩 무료 체험 (텍스트 채팅)
  trial: { chatSeconds: 150, reportSeconds: 30, maxTurns: 12 },

  termsVersion: '2026-12-05'
};
