/* Firebase 연결 (ES module)
 * - 로그인: Google 로그인(회원), 익명 로그인(무료 체험)
 * - AI: Firebase AI Logic — Gemini 키는 서버(Firebase)에만 있고 브라우저에는 없어요.
 * - App Check: 내 사이트에서 온 요청만 통과
 * 다른 스크립트는 window.FB 를 통해 사용해요.
 */
const V = '12.19.0';
const cfg = window.APP_CONFIG || {};
const configured = !!(cfg.firebase && cfg.firebase.apiKey && cfg.firebase.projectId);

let app, auth, db, fns, ai, mods = {};
let currentUser = null;
const userListeners = [];

const ready = (async () => {
  if (!configured) return { configured: false };
  const base = `https://www.gstatic.com/firebasejs/${V}`;
  const [appM, authM, fsM, fnM, aiM, acM] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-firestore.js`),
    import(`${base}/firebase-functions.js`),
    import(`${base}/firebase-ai.js`),
    import(`${base}/firebase-app-check.js`)
  ]);
  mods = { appM, authM, fsM, fnM, aiM, acM };
  app = appM.initializeApp(cfg.firebase);
  if (cfg.appCheckSiteKey) {
    acM.initializeAppCheck(app, {
      provider: new acM.ReCaptchaEnterpriseProvider(cfg.appCheckSiteKey),
      isTokenAutoRefreshEnabled: true
    });
  }
  auth = authM.getAuth(app);
  auth.languageCode = 'ko';
  db = fsM.getFirestore(app);
  fns = fnM.getFunctions(app, cfg.functionsRegion || 'asia-northeast3');
  ai = aiM.getAI(app, { backend: new aiM.GoogleAIBackend(), useLimitedUseAppCheckTokens: !!cfg.appCheckSiteKey });
  await new Promise(res => {
    let first = true;
    authM.onAuthStateChanged(auth, u => {
      currentUser = u;
      userListeners.forEach(f => { try { f(u); } catch (e) { console.error(e); } });
      if (first) { first = false; res(); }
    });
  });
  return { configured: true };
})();

function needConfig() {
  if (!configured) throw new Error('서비스 준비 중이에요. (Firebase 설정이 아직 연결되지 않았어요)');
}

async function signInGoogle() {
  await ready; needConfig();
  const p = new mods.authM.GoogleAuthProvider();
  // 이름·사진 등 추가 정보는 요청하지 않아요 (기본 로그인 범위만)
  p.setCustomParameters({ prompt: 'select_account' });
  const r = await mods.authM.signInWithPopup(auth, p);
  return r.user;
}
/* 소셜 로그인: google · facebook · kakao(OIDC) — 이름·사진 등 추가 정보는 요청하지 않아요 */
async function signInWith(id) {
  await ready; needConfig();
  const A = mods.authM;
  let p;
  if (id === 'google') { p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); }
  else if (id === 'facebook') p = new A.FacebookAuthProvider();
  else if (id === 'kakao') p = new A.OAuthProvider('oidc.kakao');
  else throw new Error('지원하지 않는 로그인 방식이에요.');
  const r = await A.signInWithPopup(auth, p);
  return r.user;
}
async function signInWithToken(token) {
  await ready; needConfig();
  const r = await mods.authM.signInWithCustomToken(auth, token);
  return r.user;
}
async function signInAnon() {
  await ready; needConfig();
  if (currentUser) return currentUser;
  const r = await mods.authM.signInAnonymously(auth);
  return r.user;
}
async function signOut() { await ready; if (auth) await mods.authM.signOut(auth); }

async function call(name, data = {}) {
  await ready; needConfig();
  try {
    const r = await mods.fnM.httpsCallable(fns, name, { limitedUseAppCheckTokens: !!cfg.appCheckSiteKey })(data);
    return r.data;
  } catch (e) {
    const err = new Error(e.message || '요청을 처리하지 못했어요.');
    err.code = e.code; err.details = e.details;
    throw err;
  }
}

async function getMyDoc() {
  await ready; needConfig();
  if (!currentUser) return null;
  const snap = await mods.fsM.getDoc(mods.fsM.doc(db, 'users', currentUser.uid));
  return snap.exists() ? snap.data() : null;
}
async function updateMyDoc(fields) {
  await ready; needConfig();
  if (!currentUser) throw new Error('로그인이 필요해요.');
  await mods.fsM.updateDoc(mods.fsM.doc(db, 'users', currentUser.uid), fields);
}

/* Gemini 호출 (Firebase AI Logic). 반환: { text, grounding } */
async function generate({ model, contents, system, json = false, temperature = 0.7, timeoutMs = 25000, search = false }) {
  await ready; needConfig();
  const params = {
    model,
    generationConfig: { temperature, ...(json && !search ? { responseMimeType: 'application/json' } : {}) }
  };
  if (system) params.systemInstruction = { parts: [{ text: system }] };
  if (search) params.tools = [{ googleSearch: {} }];
  const m = mods.aiM.getGenerativeModel(ai, params, { timeout: timeoutMs });
  try {
    const r = await m.generateContent({ contents });
    const cand = r.response.candidates?.[0];
    const text = (cand?.content?.parts || []).map(p => p.text || '').join('').trim();
    return { text, grounding: cand?.groundingMetadata || null };
  } catch (e) {
    const st = e?.customErrorData?.status || Number((/\b(4\d\d|5\d\d)\b/.exec(String(e?.message)) || [])[1]) || 0;
    const err = new Error(String(e?.message || e));
    err.status = st;
    err.timeout = /timeout|abort/i.test(String(e?.message)) || e?.name === 'AbortError';
    throw err;
  }
}

if (cfg.demoMode && !configured) {
  const { makeDemo } = await import('./demo.js');
  window.FB = makeDemo(cfg);
} else window.FB = {
  ready, configured,
  get user() { return currentUser; },
  onUser(f) { userListeners.push(f); if (currentUser !== null) f(currentUser); },
  signInGoogle, signInWith, signInWithToken, signInAnon, signOut, call, getMyDoc, updateMyDoc, generate
};
window.dispatchEvent(new Event('fb-loaded'));
