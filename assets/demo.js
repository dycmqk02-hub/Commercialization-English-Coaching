/* 데모 모드 (config.js 의 demoMode: true, Firebase 미설정일 때만 사용)
 * - Firebase·토스 없이 전체 흐름(체험 → 가입 → 결제 → 학습 → 환불)을 이 브라우저 안에서 흉내 내요.
 * - AI 대화는 운영자 본인의 무료 Gemini API 키로 Google에 직접 요청해요. 키는 이 브라우저(localStorage)에만 저장돼요.
 * - 가입·결제·이용 횟수는 실제 서버가 아니라 이 브라우저에만 저장되는 테스트용 값이에요.
 * - 실제 서비스를 열 때는 config.js 에서 demoMode 를 false 로 바꾸세요.
 */
const STORE = 'erun_demo_state', KEY = 'erun_demo_key', DAY = 86400000;

function load() { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } }
function save(s) { localStorage.setItem(STORE, JSON.stringify(s)); }
function err(code, message) { const e = new Error(message); e.code = code; return e; }
const kstDay = (ms = Date.now()) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const ymd = ms => kstDay(ms).replace(/-/g, '.');
function addMonthKst(ms, n = 1) {
  const k = new Date(ms + 9 * 3600000);
  const y = k.getUTCFullYear(), m = k.getUTCMonth(), d = k.getUTCDate();
  const last = new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate();
  return Date.UTC(y, m + n, Math.min(d, last), k.getUTCHours(), k.getUTCMinutes(), k.getUTCSeconds()) - 9 * 3600000;
}

export function makeDemo(cfg) {
  const PLANS = Object.fromEntries((cfg.plans || []).map(p => [p.id, p]));
  const listeners = [];
  let st = load();
  const user = () => st.user || null;
  const me = () => (st.user && st.docs && st.docs[st.user.uid]) || null;
  const setMe = d => { st.docs = st.docs || {}; st.docs[st.user.uid] = d; save(st); };
  const emit = () => listeners.forEach(f => f(user()));
  const needMember = () => { if (!st.user || st.user.isAnonymous) throw err('unauthenticated', '로그인이 필요해요.'); return me() || {}; };
  const canUse = sub => sub && ['active', 'past_due'].includes(sub.status) && Date.now() < sub.periodEnd;
  const cycleStart = (sub, now = Date.now()) => {
    const p = PLANS[sub.plan];
    if (!p || p.kind === 'pass' || !(p.months > 1)) return sub.periodStart;
    let s = sub.periodStart;
    for (let i = 1; i < p.months; i++) { const n = addMonthKst(sub.periodStart, i); if (n > now) break; s = n; }
    return s;
  };
  function usageView(u) {
    const sub = u.subscription, p = sub && PLANS[sub.plan];
    if (!p) return { remainingToday: 0, remainingCycle: 0 };
    const us = u.usage || {};
    const cycleCount = us.cycleStart === cycleStart(sub) ? (us.cycleCount || 0) : 0;
    const dayCount = us.day === kstDay() ? (us.dayCount || 0) : 0;
    const remainingCycle = Math.max(0, p.perCycle - cycleCount);
    return { remainingToday: Math.max(0, Math.min(p.perDay - dayCount, remainingCycle)), remainingCycle, perDay: p.perDay, perCycle: p.perCycle };
  }
  function activate(u, planId) {
    const p = PLANS[planId], now = Date.now();
    const end = p.kind === 'pass' ? now + p.days * DAY : addMonthKst(now, p.months || 1);
    u.subscription = { status: 'active', plan: p.id, nextPlan: null, periodStart: now, periodEnd: end, cancelAtPeriodEnd: p.kind === 'pass', failCount: 0 };
    u.lastPayment = { amount: p.price, periodStart: now, periodEnd: end, refunded: false };
    u.usage = { cycleStart: now, cycleCount: 0, day: kstDay(now), dayCount: 0, open: null };
    return { planName: p.name, amount: p.price, cardLabel: '데모 카드 ···0000', periodText: `${ymd(now)} ~ ${ymd(end)}` };
  }
  function refund(u) {
    const sub = u.subscription, lp = u.lastPayment, now = Date.now();
    const no = reason => ({ eligible: false, reason });
    if (!canUse(sub) || !lp || lp.refunded) return no('환불할 결제가 없어요.');
    const plan = PLANS[sub.plan] || {};
    const remainingDays = Math.ceil((sub.periodEnd - now) / DAY);
    if (plan.kind !== 'pass' && remainingDays < 7) return no(`이용 기간이 ${Math.max(0, remainingDays)}일 남아 환불할 수 없어요. (남은 기간 7일 미만 환불 불가)`);
    const price = lp.amount, unit = plan.refundUnit || Math.round(price / 30);
    const us = u.usage || {};
    const used = us.cycleStart === cycleStart(sub) ? (us.cycleCount || 0) : 0;
    const periodDays = Math.round((sub.periodEnd - sub.periodStart) / DAY);
    const elapsedDays = Math.max(1, Math.ceil((now - sub.periodStart) / DAY));
    if (used === 0) return { eligible: true, refund: price, price, used, unit, elapsedDays, periodDays, usedAmt: 0, elapsedAmt: 0, deduct: 0, rule: '미사용 전액 환불' };
    const dayUnit = plan.dayUnit || Math.round(price / 30);
    const usedAmt = used * unit, elapsedAmt = Math.min(price, elapsedDays * dayUnit);
    const deduct = Math.max(usedAmt, elapsedAmt), r = Math.max(0, price - deduct);
    return { eligible: r > 0, reason: r > 0 ? '' : '공제 후 환불 금액이 없어요.', refund: r, price, used, unit, dayUnit, elapsedDays, periodDays, usedAmt, elapsedAmt, deduct, rule: usedAmt >= elapsedAmt ? '사용분 공제' : '경과분 공제' };
  }

  const handlers = {
    completeSignup(d) {
      if (!st.user || st.user.isAnonymous) throw err('unauthenticated', '로그인이 필요해요.');
      const [y, m, dd] = String(d.birth || '').split('-').map(Number);
      const t = new Date(); let age = t.getFullYear() - y;
      if (t.getMonth() + 1 < m || (t.getMonth() + 1 === m && t.getDate() < dd)) age--;
      if (!(age >= 18)) { st.user = null; save(st); emit(); throw err('permission-denied', '만 18세 이상만 가입할 수 있어요.'); }
      const nickname = me()?.nickname || ['Sunny', 'Brave', 'Calm', 'Happy'][Math.floor(Math.random() * 4)] + ' Learner ' + Math.floor(100 + Math.random() * 900);
      setMe(Object.assign(me() || {}, { nickname, ageVerified: true, consent: { termsVersion: d.termsVersion, at: Date.now() } }));
      return { nickname };
    },
    getUsage() { return usageView(needMember()); },
    prepareCheckout() { needMember(); return { customerKey: 'demo' }; },
    issueBilling(d) {
      const u = needMember(); const p = PLANS[d.plan];
      if (!p || p.kind !== 'sub') throw err('invalid-argument', '요금제를 확인해 주세요.');
      const r = activate(u, p.id); setMe(u); return r;
    },
    preparePass(d) {
      const u = needMember(); const p = PLANS[d.plan];
      if (!p || p.kind !== 'pass') throw err('invalid-argument', '패스 상품을 선택해 주세요.');
      if (canUse(u.subscription)) throw err('failed-precondition', '이미 이용 중인 요금제가 있어요. 이용 기간이 끝난 뒤 구매해 주세요.');
      return { orderId: `demo_${Date.now()}`, amount: p.price, orderName: p.name, customerKey: 'demo' };
    },
    confirmPass() {
      const u = needMember(); if (canUse(u.subscription)) throw err('failed-precondition', '이미 이용 중인 요금제가 있어요.');
      const r = activate(u, 'pass7'); setMe(u); return r;
    },
    cancelSubscription() { const u = needMember(); u.subscription.cancelAtPeriodEnd = true; setMe(u); return { ok: true }; },
    resumeSubscription() { const u = needMember(); u.subscription.cancelAtPeriodEnd = false; setMe(u); return { ok: true }; },
    changePlan(d) { const u = needMember(); u.subscription.nextPlan = d.plan; setMe(u); return { ok: true }; },
    refundPreview() { return refund(needMember()); },
    requestRefund() {
      const u = needMember(); const r = refund(u);
      if (!r.eligible) throw err('failed-precondition', r.reason);
      u.lastPayment.refunded = true; u.subscription.status = 'canceled'; u.subscription.periodEnd = Date.now(); setMe(u);
      return { refund: r.refund };
    },
    startSession(d) {
      const u = needMember(), sub = u.subscription, p = sub && PLANS[sub.plan], now = Date.now();
      if (!canUse(sub) || !p) throw err('failed-precondition', '이용 중인 요금제가 없어요.');
      if (p.onlyCategory && !String(d.chapterId).includes(`-${p.onlyCategory}-`)) throw err('permission-denied', '면접 7일 패스로는 Job Interview 과정만 이용할 수 있어요.');
      const cs = cycleStart(sub, now);
      const us = Object.assign({ cycleStart: cs, cycleCount: 0, day: kstDay(now), dayCount: 0, open: null }, u.usage || {});
      if (us.cycleStart !== cs) { us.cycleStart = cs; us.cycleCount = 0; }
      if (us.day !== kstDay(now)) { us.day = kstDay(now); us.dayCount = 0; }
      if (us.open && us.open.chapterId === d.chapterId && now - us.open.startedAt < 40 * 60000) {
        u.usage = us; setMe(u); return { sessionId: us.open.id, reused: true, usage: usageView(u) };
      }
      if (us.dayCount >= p.perDay) throw err('resource-exhausted', `오늘 세션 ${p.perDay}회를 모두 썼어요. 내일(한국 시간 자정) 다시 채워져요.`);
      if (us.cycleCount >= p.perCycle) throw err('resource-exhausted', `이번 이용 기간의 세션 ${p.perCycle}회를 모두 썼어요.`);
      us.dayCount++; us.cycleCount++;
      us.open = { id: 's' + now, chapterId: d.chapterId, startedAt: now };
      u.usage = us; setMe(u);
      return { sessionId: us.open.id, reused: false, usage: usageView(u) };
    },
    abortSession(d) {
      const u = needMember(), us = u.usage || {};
      let refunded = false;
      if (us.open && us.open.id === d.sessionId && !(d.spokenTurns > 0) && Date.now() - us.open.startedAt < 3 * 60000) {
        us.dayCount = Math.max(0, us.dayCount - 1); us.cycleCount = Math.max(0, us.cycleCount - 1); refunded = true;
      }
      us.open = null; u.usage = us; setMe(u);
      return { refunded, usage: usageView(u) };
    },
    finishSession() { const u = needMember(); if (u.usage) u.usage.open = null; setMe(u); return { ok: true, usage: usageView(u) }; },
    trialStart() {
      const max = (cfg.trial && cfg.trial.lifetimeMax) || 3;
      st.trialCount = st.trialCount || 0;
      if (st.trialCount >= max) throw err('resource-exhausted', '무료 체험을 모두 이용했어요. 회원가입하면 바로 이어서 연습할 수 있어요.');
      st.trialCount++; save(st);
      return { ok: true };
    },
    deleteAccount() { needMember(); delete st.docs[st.user.uid]; st.user = null; save(st); emit(); return { ok: true }; },
    naverLogin() { throw err('unavailable', '데모 모드에서는 네이버 로그인을 흉내만 내요.'); }
  };

  async function signInWith(provider) {
    const uid = 'demo_' + provider;
    st.user = { uid, isAnonymous: false, providerId: provider, displayName: '데모 사용자' };
    save(st); emit(); return st.user;
  }

  async function generate({ model, contents, system, json = false, temperature = 0.7, timeoutMs = 25000, search = false }) {
    let key = localStorage.getItem(KEY);
    if (!key) {
      key = (window.prompt('[데모 모드] 무료 Gemini API 키를 붙여넣어 주세요.\n(aistudio.google.com 에서 무료로 발급 · 이 브라우저에만 저장돼요)') || '').trim();
      if (!key) { const e = new Error('Gemini API 키가 필요해요.'); e.status = 401; throw e; }
      localStorage.setItem(KEY, key);
    }
    const body = { contents, generationConfig: { temperature, ...(json && !search ? { responseMimeType: 'application/json' } : {}) } };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (search) body.tools = [{ googleSearch: {} }];
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body), signal: ctl.signal
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (r.status === 400 || r.status === 403) { if (/API key/i.test(j?.error?.message || '')) localStorage.removeItem(KEY); }
        const e = new Error(j?.error?.message || `Gemini 오류 (${r.status})`); e.status = r.status; throw e;
      }
      const cand = j.candidates?.[0];
      return { text: (cand?.content?.parts || []).map(p => p.text || '').join('').trim(), grounding: cand?.groundingMetadata || null };
    } catch (e) {
      if (e.name === 'AbortError') { const x = new Error('응답 시간이 초과됐어요.'); x.timeout = true; throw x; }
      throw e;
    } finally { clearTimeout(t); }
  }

  return {
    demo: true,
    ready: Promise.resolve({ configured: true }),
    configured: true,
    get user() { return user(); },
    onUser(f) { listeners.push(f); f(user()); },
    signInGoogle: () => signInWith('google'),
    signInWith,
    async signInWithToken() { return signInWith('naver'); },
    async signInAnon() { if (!st.user) { st.user = { uid: 'demo_anon', isAnonymous: true }; save(st); emit(); } return st.user; },
    async signOut() { st.user = null; save(st); emit(); },
    async call(name, data = {}) {
      const h = handlers[name];
      if (!h) throw err('unimplemented', `데모 모드에서 지원하지 않는 기능이에요: ${name}`);
      await new Promise(r => setTimeout(r, 150));
      return JSON.parse(JSON.stringify(h(data) ?? null));
    },
    async getMyDoc() { return st.user && !st.user.isAnonymous ? JSON.parse(JSON.stringify(me())) : null; },
    async updateMyDoc(fields) { needMember(); setMe(Object.assign(me() || {}, fields)); },
    generate,
    resetDemo() { localStorage.removeItem(STORE); localStorage.removeItem(KEY); localStorage.removeItem('erun_trial_reports'); st = {}; emit(); },
    clearKey() { localStorage.removeItem(KEY); }
  };
}
