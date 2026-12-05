/* Erun's English Coaching — Cloud Functions
 * 회원가입(만 18세 확인), 토스페이먼츠 자동결제(빌링), 세션 횟수 제한, 무료 체험 제한, 탈퇴
 *
 * 비밀값: firebase functions:secrets:set TOSS_SECRET_KEY
 * 선택 환경변수(functions/.env): ENFORCE_APP_CHECK=false  (App Check 설정 전 테스트할 때만)
 */
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { setGlobalOptions, logger } = require('firebase-functions/v2');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const crypto = require('crypto');
const PLANS = require('./plans');

admin.initializeApp();
const db = admin.firestore();
const { FieldValue } = admin.firestore;

const REGION = 'asia-northeast3'; // 서울 — assets/config.js 의 functionsRegion 과 같아야 해요
setGlobalOptions({ region: REGION, maxInstances: 10 });
const TOSS_SECRET = defineSecret('TOSS_SECRET_KEY');
const NAVER_SECRET = defineSecret('NAVER_CLIENT_SECRET'); // 네이버 로그인을 켤 때만 필요
const APP_CHECK = process.env.ENFORCE_APP_CHECK !== 'false';
const callOpts = (extra = {}) => ({ enforceAppCheck: APP_CHECK, ...extra });

const MIN = 60 * 1000, DAY = 24 * 60 * MIN;
const REUSE_MS = 40 * MIN;        // 같은 세션을 40분 안에 다시 열면 새로 차감하지 않음
const REFUND_MS = 3 * MIN;        // 시작 3분 안에 대화 없이 나가면 차감 취소
const GRACE_MS = 3 * DAY;         // 결제 실패 후 재시도 기간
const TRIAL_PER_NETWORK = 3, TRIAL_PER_DEVICE = 1;

/* ───────── 공통 도우미 ───────── */
const kstDay = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
function addMonthKst(ms, n = 1) {
  // 한국 시간 기준 같은 날짜의 n달 뒤 (없는 날짜면 그 달 마지막 날)
  const k = new Date(ms + 9 * 3600 * 1000);
  const y = k.getUTCFullYear(), m = k.getUTCMonth(), d = k.getUTCDate();
  const last = new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate();
  const t = Date.UTC(y, m + n, Math.min(d, last), k.getUTCHours(), k.getUTCMinutes(), k.getUTCSeconds());
  return t - 9 * 3600 * 1000;
}
// 이용 횟수를 새로 채우는 기준 시점: 월 요금제는 결제일, 연간은 매달 결제일과 같은 날, 패스는 구매 시점
function cycleStartFor(sub, now = Date.now()) {
  const p = PLANS[sub && sub.plan];
  if (!p || p.kind === 'pass' || !(p.months > 1)) return sub.periodStart;
  let start = sub.periodStart;
  for (let i = 1; i < p.months; i++) { const next = addMonthKst(sub.periodStart, i); if (next > now) break; start = next; }
  return start;
}
function member(req) {
  if (!req.auth) throw new HttpsError('unauthenticated', '로그인이 필요해요.');
  if (req.auth.token.firebase && req.auth.token.firebase.sign_in_provider === 'anonymous')
    throw new HttpsError('permission-denied', '회원가입 후 이용할 수 있어요.');
  return req.auth.uid;
}
function planOf(id, { allowHidden = false } = {}) {
  const p = PLANS[id];
  if (!p) throw new HttpsError('invalid-argument', '요금제를 확인해 주세요.');
  if (p.hidden && !allowHidden) throw new HttpsError('failed-precondition', '지금은 판매하지 않는 요금제예요.');
  return p;
}
async function toss(path, body, method = 'POST', idem) {
  const auth = Buffer.from(TOSS_SECRET.value() + ':').toString('base64');
  const res = await fetch('https://api.tosspayments.com' + path, {
    method,
    headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `결제 오류 (${res.status})`);
    err.tossCode = data.code;
    throw err;
  }
  return data;
}
function usageView(sub, usage, now = Date.now()) {
  const p = PLANS[sub && sub.plan];
  if (!p) return { remainingToday: 0, remainingCycle: 0 };
  const u = usage || {};
  const cycleCount = u.cycleStart === cycleStartFor(sub, now) ? (u.cycleCount || 0) : 0;
  const dayCount = u.day === kstDay(now) ? (u.dayCount || 0) : 0;
  const remainingCycle = Math.max(0, p.perCycle - cycleCount);
  return { remainingToday: Math.max(0, Math.min(p.perDay - dayCount, remainingCycle)), remainingCycle, perDay: p.perDay, perCycle: p.perCycle };
}
function canUse(sub, now = Date.now()) {
  if (!sub) return false;
  if (sub.status === 'active') return now < sub.periodEnd;
  if (sub.status === 'past_due') return now < sub.periodEnd + GRACE_MS;
  return false;
}
const ADJ = ['열공하는', '꾸준한', '용감한', '말 잘하는', '부지런한', '호기심 많은', '씩씩한', '차분한', '반짝이는', '성실한'];
const ANI = ['펭귄', '수달', '여우', '고래', '부엉이', '다람쥐', '판다', '돌고래', '고양이', '사슴'];
const randomNick = () => `${ADJ[crypto.randomInt(ADJ.length)]} ${ANI[crypto.randomInt(ANI.length)]} ${crypto.randomInt(1000, 10000)}`;

/* ───────── 회원가입: 만 18세 확인 (생년월일은 저장하지 않음) ───────── */
exports.completeSignup = onCall(callOpts(), async req => {
  const uid = member(req);
  const { birth, agreeTerms, agreePrivacy, agreeAge, agreeOverseas, termsVersion } = req.data || {};
  if (!(agreeTerms && agreePrivacy && agreeAge && agreeOverseas)) throw new HttpsError('invalid-argument', '필수 약관에 모두 동의해 주세요.');
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birth || ''));
  if (!m) throw new HttpsError('invalid-argument', '생년월일을 확인해 주세요.');
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const today = kstDay().split('-').map(Number);
  let age = today[0] - y;
  if (today[1] < mo || (today[1] === mo && today[2] < d)) age--;
  if (y < 1900 || age > 120) throw new HttpsError('invalid-argument', '생년월일을 확인해 주세요.');
  if (age < 18) {
    await admin.auth().deleteUser(uid).catch(() => {});
    throw new HttpsError('permission-denied', '이 서비스는 만 18세 이상만 이용할 수 있어요.');
  }
  const ref = db.doc(`users/${uid}`);
  const now = Date.now();
  const snap = await ref.get();
  const consent = { terms: true, privacy: true, age: true, overseas: true, version: String(termsVersion || ''), at: now };
  if (snap.exists) {
    await ref.update({ ageVerified: true, ageCheckedAt: now, consent });
    return { nickname: snap.data().nickname };
  }
  const nickname = randomNick();
  await ref.set({ nickname, ageVerified: true, ageCheckedAt: now, consent, createdAt: now, subscription: { status: 'none' } });
  return { nickname };
});

/* ───────── 네이버 로그인 (Firebase 기본 지원이 아니라 서버에서 로그인 토큰을 만들어 줌) ─────────
 * 네이버에서 받은 고유 ID는 해시로 바꿔 UID로만 쓰고, 이름·이메일 등은 요청하지 않아요.
 * 환경변수(functions/.env): NAVER_CLIENT_ID=... / 비밀값: NAVER_CLIENT_SECRET */
exports.naverLogin = onCall(callOpts({ secrets: [NAVER_SECRET] }), async req => {
  const { code, state } = req.data || {};
  const id = process.env.NAVER_CLIENT_ID;
  if (!id) throw new HttpsError('failed-precondition', '네이버 로그인 준비 중이에요.');
  if (!code || !state) throw new HttpsError('invalid-argument', '로그인 정보가 없어요.');
  const tq = new URLSearchParams({ grant_type: 'authorization_code', client_id: id, client_secret: NAVER_SECRET.value(), code, state });
  const tok = await (await fetch('https://nid.naver.com/oauth2.0/token?' + tq)).json().catch(() => ({}));
  if (!tok.access_token) throw new HttpsError('unauthenticated', '네이버 로그인 확인에 실패했어요.');
  const me = await (await fetch('https://openapi.naver.com/v1/nid/me', { headers: { Authorization: 'Bearer ' + tok.access_token } })).json().catch(() => ({}));
  const nid = me && me.response && me.response.id;
  if (!nid) throw new HttpsError('unauthenticated', '네이버 계정 정보를 확인하지 못했어요.');
  const uid = 'naver_' + crypto.createHash('sha256').update('naver:' + nid).digest('hex').slice(0, 28);
  const token = await admin.auth().createCustomToken(uid, { provider: 'naver' });
  return { token };
});

/* ───────── 결제 준비: 토스 결제창에 쓸 무작위 고객 키 ───────── */
exports.prepareCheckout = onCall(callOpts(), async req => {
  const uid = member(req);
  planOf((req.data || {}).plan);
  const user = await db.doc(`users/${uid}`).get();
  if (!user.exists || !user.data().ageVerified) throw new HttpsError('failed-precondition', '회원가입을 먼저 마쳐 주세요.');
  const ref = db.doc(`billing/${uid}`);
  const b = await ref.get();
  let customerKey = b.exists && b.data().customerKey;
  if (!customerKey) { customerKey = 'cus_' + crypto.randomUUID().replace(/-/g, ''); await ref.set({ customerKey, createdAt: Date.now() }, { merge: true }); }
  return { customerKey };
});

/* 결제 + 구독 시작/연장 */
async function chargeAndActivate(uid, planId, billing, startMs) {
  const p = planOf(planId, { allowHidden: true });
  if (p.kind !== 'sub') throw new Error('자동결제 요금제가 아니에요.');
  const orderId = `erun_${uid.slice(0, 6)}_${Date.now()}`;
  const pay = await toss(`/v1/billing/${encodeURIComponent(billing.billingKey)}`, {
    customerKey: billing.customerKey, amount: p.price, orderId,
    orderName: `Erun's English Coaching ${p.name} ${p.months}개월`
  }, 'POST', orderId);
  const periodStart = startMs, periodEnd = addMonthKst(startMs, p.months);
  await db.doc(`payments/${orderId}`).set({ uid, plan: p.id, amount: p.price, paymentKey: pay.paymentKey || '', status: pay.status || '', approvedAt: pay.approvedAt || '', periodStart, periodEnd, createdAt: Date.now() });
  await db.doc(`billing/${uid}`).set({ lastPayment: { orderId, paymentKey: pay.paymentKey || '', amount: p.price, periodStart, periodEnd, refunded: false } }, { merge: true });
  await db.doc(`users/${uid}`).update({
    subscription: { status: 'active', plan: p.id, nextPlan: p.id, periodStart, periodEnd, cancelAtPeriodEnd: false, failCount: 0, updatedAt: Date.now() }
  });
  return { p, periodStart, periodEnd };
}
const ymd = ms => kstDay(ms).replace(/-/g, '.');

/* ───────── 카드 등록(빌링키 발급) + 첫 결제 ───────── */
exports.issueBilling = onCall(callOpts({ secrets: [TOSS_SECRET] }), async req => {
  const uid = member(req);
  const { authKey, customerKey, plan } = req.data || {};
  const p = planOf(plan);
  if (p.kind !== 'sub') throw new HttpsError('invalid-argument', '자동결제 요금제를 선택해 주세요.');
  const bref = db.doc(`billing/${uid}`);
  const b = await bref.get();
  if (!b.exists || b.data().customerKey !== customerKey || !authKey) throw new HttpsError('permission-denied', '결제 정보가 맞지 않아요. 다시 시도해 주세요.');
  let issued;
  try { issued = await toss('/v1/billing/authorizations/issue', { authKey, customerKey }); }
  catch (e) { throw new HttpsError('aborted', '카드 등록에 실패했어요: ' + e.message); }
  const num = String((issued.card && issued.card.number) || issued.cardNumber || '');
  const billing = {
    customerKey, billingKey: issued.billingKey,
    cardCompany: issued.cardCompany || '', last4: num.replace(/\D/g, '').slice(-4), updatedAt: Date.now()
  };
  await bref.set(billing, { merge: true });
  const user = (await db.doc(`users/${uid}`).get()).data() || {};
  const sub = user.subscription || {};
  const cardLabel = `${billing.cardCompany || '카드'} ${billing.last4 ? '···' + billing.last4 : ''}`.trim();
  // 이미 이용 중이면 카드만 바꿈
  if (sub.status === 'active' && Date.now() < sub.periodEnd && PLANS[sub.plan] && PLANS[sub.plan].kind === 'sub') {
    return { planName: planOf(sub.plan, { allowHidden: true }).name, amount: 0, cardLabel, periodText: `${ymd(sub.periodStart)} ~ ${ymd(sub.periodEnd)} (카드만 변경)` };
  }
  // 결제 실패 상태면 밀린 기간부터, 아니면 지금부터
  const start = sub.status === 'past_due' ? sub.periodEnd : Date.now();
  try {
    const r = await chargeAndActivate(uid, sub.status === 'past_due' ? (sub.nextPlan || p.id) : p.id, billing, start);
    return { planName: r.p.name, amount: r.p.price, cardLabel, periodText: `${ymd(r.periodStart)} ~ ${ymd(r.periodEnd)}` };
  } catch (e) {
    throw new HttpsError('aborted', '결제에 실패했어요: ' + e.message);
  }
});

/* ───────── 매일 09:00(한국 시간) 자동결제 갱신 ───────── */
exports.renewSubscriptions = onSchedule({ schedule: '0 9 * * *', timeZone: 'Asia/Seoul', secrets: [TOSS_SECRET] }, async () => {
  const now = Date.now();
  const snap = await db.collection('users').where('subscription.periodEnd', '<=', now).get();
  for (const doc of snap.docs) {
    const uid = doc.id, sub = doc.data().subscription || {};
    if (sub.status !== 'active' && sub.status !== 'past_due') continue;
    if (sub.cancelAtPeriodEnd || (PLANS[sub.plan] && PLANS[sub.plan].kind === 'pass')) {
      await doc.ref.update({ 'subscription.status': 'canceled', 'subscription.updatedAt': now });
      continue;
    }
    const b = await db.doc(`billing/${uid}`).get();
    if (!b.exists || !b.data().billingKey) { await doc.ref.update({ 'subscription.status': 'canceled', 'subscription.updatedAt': now }); continue; }
    try {
      await chargeAndActivate(uid, sub.nextPlan || sub.plan, b.data(), sub.periodEnd);
    } catch (e) {
      const failCount = (sub.failCount || 0) + 1;
      logger.warn('renew failed', { uid, failCount, code: e.tossCode });
      await doc.ref.update({ 'subscription.status': failCount >= 3 ? 'canceled' : 'past_due', 'subscription.failCount': failCount, 'subscription.updatedAt': now });
    }
  }
});

/* ───────── 구독 관리 ───────── */
exports.cancelSubscription = onCall(callOpts(), async req => {
  const uid = member(req);
  await db.doc(`users/${uid}`).update({ 'subscription.cancelAtPeriodEnd': true, 'subscription.updatedAt': Date.now() });
  return { ok: true };
});
exports.resumeSubscription = onCall(callOpts(), async req => {
  const uid = member(req);
  await db.doc(`users/${uid}`).update({ 'subscription.cancelAtPeriodEnd': false, 'subscription.updatedAt': Date.now() });
  return { ok: true };
});
exports.changePlan = onCall(callOpts(), async req => {
  const uid = member(req);
  const p = planOf((req.data || {}).plan);
  if (p.kind !== 'sub') throw new HttpsError('invalid-argument', '월 요금제끼리만 바꿀 수 있어요.');
  const cur = ((await db.doc(`users/${uid}`).get()).data() || {}).subscription || {};
  if (!PLANS[cur.plan] || PLANS[cur.plan].kind !== 'sub') throw new HttpsError('failed-precondition', '이용 중인 월 요금제가 없어요.');
  await db.doc(`users/${uid}`).update({ 'subscription.nextPlan': p.id, 'subscription.updatedAt': Date.now() });
  return { ok: true };
});

/* ───────── 환불 ─────────
 * 미사용: 전액 / 사용: 결제액 - max(사용 세션 수 × 1회 금액, 경과일수 × 1일 금액) / 월 요금제 남은 기간 7일 미만: 불가
 * 1일 금액은 달의 실제 일수와 관계없이 한 달 30일로 계산 (60,000 ÷ 30 = 2,000원) */
function computeRefund(sub, usage, last, now = Date.now()) {
  const no = reason => ({ eligible: false, reason });
  if (!sub || !['active', 'past_due'].includes(sub.status)) return no('환불할 수 있는 구독이 없어요.');
  if (!last || last.refunded || last.periodStart !== sub.periodStart) return no('이번 이용 기간의 결제 기록을 찾지 못했어요. 고객센터로 문의해 주세요.');
  const plan = PLANS[sub.plan] || {};
  const remainingDays = Math.ceil((sub.periodEnd - now) / DAY);
  if (plan.kind !== 'pass' && remainingDays < 7) return no(`이용 기간이 ${Math.max(0, remainingDays)}일 남아 환불할 수 없어요. (남은 기간 7일 미만 환불 불가)`);
  if (remainingDays <= 0) return no('이용 기간이 끝나 환불할 수 없어요.');
  const price = last.amount;
  const unit = plan.refundUnit || Math.round(price / 30);
  const used = usage && usage.cycleStart === cycleStartFor(sub, now) ? (usage.cycleCount || 0) : 0;
  const periodDays = Math.max(1, Math.round((sub.periodEnd - sub.periodStart) / DAY));
  const elapsedDays = Math.min(periodDays, Math.floor((now - sub.periodStart) / DAY) + 1);
  if (used === 0) return { eligible: true, refund: price, price, used, unit, elapsedDays, periodDays, usedAmt: 0, elapsedAmt: 0, deduct: 0, rule: '미사용 전액 환불' };
  const usedAmt = used * unit;
  const dayUnit = plan.dayUnit || Math.round(price / 30);
  const elapsedAmt = Math.min(price, elapsedDays * dayUnit);
  const deduct = Math.max(usedAmt, elapsedAmt);
  const refund = Math.max(0, Math.floor(price - deduct));
  if (refund <= 0) return no('사용분과 경과분을 빼면 환불할 금액이 없어요.');
  return { eligible: true, refund, price, used, unit, dayUnit, elapsedDays, periodDays, usedAmt, elapsedAmt, deduct, rule: usedAmt >= elapsedAmt ? '사용분 공제' : '경과분 공제' };
}
exports.refundPreview = onCall(callOpts(), async req => {
  const uid = member(req);
  const [u, b] = await Promise.all([db.doc(`users/${uid}`).get(), db.doc(`billing/${uid}`).get()]);
  const ud = u.data() || {};
  return computeRefund(ud.subscription, ud.usage, b.exists ? b.data().lastPayment : null);
});
exports.requestRefund = onCall(callOpts({ secrets: [TOSS_SECRET] }), async req => {
  const uid = member(req);
  const uref = db.doc(`users/${uid}`), bref = db.doc(`billing/${uid}`);
  const [u, b] = await Promise.all([uref.get(), bref.get()]);
  const ud = u.data() || {}, last = b.exists ? b.data().lastPayment : null;
  const r = computeRefund(ud.subscription, ud.usage, last);
  if (!r.eligible) throw new HttpsError('failed-precondition', r.reason);
  try {
    await toss(`/v1/payments/${encodeURIComponent(last.paymentKey)}/cancel`, { cancelReason: '고객 요청 환불', cancelAmount: r.refund }, 'POST', `refund_${last.orderId}`);
  } catch (e) {
    throw new HttpsError('aborted', '환불 처리에 실패했어요: ' + e.message);
  }
  const now = Date.now();
  await uref.update({ 'subscription.status': 'refunded', 'subscription.cancelAtPeriodEnd': true, 'subscription.periodEnd': now, 'subscription.updatedAt': now, 'usage.open': null });
  await bref.update({ 'lastPayment.refunded': true, 'lastPayment.refundAmount': r.refund, 'lastPayment.refundedAt': now });
  await db.doc(`payments/${last.orderId}`).update({ refundAmount: r.refund, refundedAt: now }).catch(() => {});
  return { refund: r.refund };
});

/* ───────── 세션 횟수 ───────── */
exports.getUsage = onCall(callOpts(), async req => {
  const uid = member(req);
  const u = (await db.doc(`users/${uid}`).get()).data() || {};
  return usageView(u.subscription, u.usage);
});

exports.startSession = onCall(callOpts(), async req => {
  const uid = member(req);
  const chapterId = String((req.data || {}).chapterId || '').slice(0, 60);
  const ref = db.doc(`users/${uid}`);
  return db.runTransaction(async tx => {
    const now = Date.now();
    const u = (await tx.get(ref)).data() || {};
    const sub = u.subscription;
    if (!canUse(sub, now)) throw new HttpsError('failed-precondition', sub && sub.status === 'active' ? '이용 기간이 끝나 결제를 갱신하는 중이에요. 잠시 뒤 다시 시도해 주세요.' : '구독 중인 요금제가 없어요. 요금제 화면에서 결제해 주세요.');
    const p = PLANS[sub.plan];
    if (p && p.onlyCategory && !chapterId.includes(`-${p.onlyCategory}-`)) throw new HttpsError('permission-denied', '면접 7일 패스로는 Job Interview 과정만 이용할 수 있어요.');
    const cs = cycleStartFor(sub, now);
    let usage = Object.assign({ cycleStart: cs, cycleCount: 0, day: kstDay(now), dayCount: 0, open: null }, u.usage || {});
    if (usage.cycleStart !== cs) { usage.cycleStart = cs; usage.cycleCount = 0; }
    if (usage.day !== kstDay(now)) { usage.day = kstDay(now); usage.dayCount = 0; }
    // 새로고침 등으로 같은 세션을 다시 열면 차감하지 않음
    if (usage.open && usage.open.chapterId === chapterId && now - usage.open.startedAt < REUSE_MS) {
      return { sessionId: usage.open.id, reused: true, ...usageView(sub, usage, now) };
    }
    if (usage.cycleCount >= p.perCycle) throw new HttpsError('resource-exhausted', p.kind === 'pass'
      ? `패스의 세션 ${p.perCycle}회를 모두 썼어요. 월 요금제로 이어서 연습할 수 있어요.`
      : `이번 이용 기간의 세션 ${p.perCycle}회를 모두 썼어요. 다음 달(${ymd(p.months > 1 ? addMonthKst(cs, 1) : sub.periodEnd)})에 다시 채워져요.`);
    if (usage.dayCount >= p.perDay) throw new HttpsError('resource-exhausted', `오늘 이용 가능한 세션(하루 ${p.perDay}회)을 모두 썼어요. 한국 시간 자정에 다시 채워져요.`);
    usage.cycleCount++; usage.dayCount++;
    usage.open = { id: crypto.randomUUID(), chapterId, startedAt: now };
    tx.update(ref, { usage });
    return { sessionId: usage.open.id, reused: false, ...usageView(sub, usage, now) };
  });
});

exports.abortSession = onCall(callOpts(), async req => {
  const uid = member(req);
  const { sessionId, spokenTurns } = req.data || {};
  const ref = db.doc(`users/${uid}`);
  return db.runTransaction(async tx => {
    const now = Date.now();
    const u = (await tx.get(ref)).data() || {};
    const usage = u.usage || {};
    if (!usage.open || usage.open.id !== sessionId) return { refunded: false, usage: usageView(u.subscription, usage, now) };
    let refunded = false;
    if (now - usage.open.startedAt < REFUND_MS && !(Number(spokenTurns) > 0)) {
      usage.cycleCount = Math.max(0, (usage.cycleCount || 0) - 1);
      if (usage.day === kstDay(usage.open.startedAt)) usage.dayCount = Math.max(0, (usage.dayCount || 0) - 1);
      refunded = true;
    }
    usage.open = null;
    tx.update(ref, { usage });
    return { refunded, usage: usageView(u.subscription, usage, now) };
  });
});

exports.finishSession = onCall(callOpts(), async req => {
  const uid = member(req);
  const { sessionId } = req.data || {};
  const ref = db.doc(`users/${uid}`);
  const u = (await ref.get()).data() || {};
  if (u.usage && u.usage.open && u.usage.open.id === sessionId) await ref.update({ 'usage.open': null });
  return { usage: usageView(u.subscription, u.usage) };
});

/* ───────── 무료 체험 제한 (가입 불필요) ─────────
 * 화면에는 횟수를 알리지 않고, 아래 중 하나라도 걸리면 막아요.
 * ① 기기: 익명 계정 · 기기 표시값(브라우저 저장 공간 3곳) 각각 평생 3회 — 한쪽만 지워도 다른 쪽으로 걸러요
 * ② 같은 네트워크: 1시간 5회 · 하루 20회 (공용 와이파이 오탐을 줄이려고 평생 제한이 아닌 속도 제한만)
 * ③ 하루 전체 예산: TRIAL_DAILY_BUDGET_KRW(기본 100,000원) ÷ 체험 1회 예상 비용 TRIAL_COST_KRW(기본 100원) = 하루 1,000회
 * ④ App Check(reCAPTCHA Enterprise): 프로그램으로 자동 반복 요청 차단 */
const TRIAL_LIFETIME = 3, TRIAL_IP_HOUR = 5, TRIAL_IP_DAY = 20;
const TRIAL_DAILY_MAX = Math.floor(Number(process.env.TRIAL_DAILY_BUDGET_KRW || 100000) / Number(process.env.TRIAL_COST_KRW || 100));
exports.trialStart = onCall(callOpts(), async req => {
  if (!req.auth) throw new HttpsError('unauthenticated', '잠시 뒤 다시 시도해 주세요.');
  const did = String((req.data || {}).deviceId || '');
  if (!/^[a-z0-9]{24,40}$/.test(did)) throw new HttpsError('invalid-argument', '페이지를 새로 고친 뒤 다시 시도해 주세요.');
  const fwd = String(req.rawRequest.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || req.rawRequest.ip || 'unknown';
  // 네트워크 주소는 원래 값으로 되돌릴 수 없는 해시로만 저장하고 이틀 뒤 자동 삭제
  const netId = crypto.createHash('sha256').update(`${ip}|${process.env.GCLOUD_PROJECT}`).digest('hex').slice(0, 32);
  const now = Date.now(), today = kstDay(now), hour = Math.floor(now / 3600000);
  const uidRef = db.doc(`trials/d_${req.auth.uid}`), didRef = db.doc(`trials/v_${did}`);
  const netRef = db.doc(`trials/n_${netId}`), budRef = db.doc(`trials/budget_${today}`);
  const year = admin.firestore.Timestamp.fromMillis(now + 365 * DAY), twoDays = admin.firestore.Timestamp.fromMillis(now + 2 * DAY);
  const DONE = '무료 체험을 모두 이용했어요. 회원가입하면 바로 이어서 연습할 수 있어요.';
  await db.runTransaction(async tx => {
    const [u, v, n, g] = await Promise.all([tx.get(uidRef), tx.get(didRef), tx.get(netRef), tx.get(budRef)]);
    const cnt = d => (d.exists ? d.data().count || 0 : 0);
    if (cnt(u) >= TRIAL_LIFETIME || cnt(v) >= TRIAL_LIFETIME) throw new HttpsError('resource-exhausted', DONE);
    const nd = n.exists ? n.data() : {};
    const hourCount = nd.hour === hour ? nd.hourCount || 0 : 0, dayCount = nd.day === today ? nd.dayCount || 0 : 0;
    if (dayCount >= TRIAL_IP_DAY) throw new HttpsError('resource-exhausted', DONE);
    if (hourCount >= TRIAL_IP_HOUR) throw new HttpsError('resource-exhausted', '지금 같은 곳에서 체험이 몰리고 있어요. 잠시 뒤 다시 시도하거나 회원가입 후 이용해 주세요.');
    if (cnt(g) >= TRIAL_DAILY_MAX) throw new HttpsError('resource-exhausted', '오늘 무료 체험이 마감됐어요. 내일 다시 오시거나 회원가입하면 바로 이용할 수 있어요.');
    tx.set(uidRef, { count: FieldValue.increment(1), expireAt: year }, { merge: true });
    tx.set(didRef, { count: FieldValue.increment(1), expireAt: year }, { merge: true });
    tx.set(netRef, { hour, hourCount: hourCount + 1, day: today, dayCount: dayCount + 1, expireAt: twoDays });
    tx.set(budRef, { count: FieldValue.increment(1), expireAt: twoDays }, { merge: true });
  });
  return { ok: true };
});

/* ───────── 면접 7일 패스 (단건 결제) ───────── */
exports.preparePass = onCall(callOpts(), async req => {
  const uid = member(req);
  const p = planOf((req.data || {}).plan);
  if (p.kind !== 'pass') throw new HttpsError('invalid-argument', '패스 상품을 선택해 주세요.');
  const u = (await db.doc(`users/${uid}`).get()).data() || {};
  if (!u.ageVerified) throw new HttpsError('failed-precondition', '회원가입을 먼저 마쳐 주세요.');
  if (canUse(u.subscription)) throw new HttpsError('failed-precondition', '이미 이용 중인 요금제가 있어요. 이용 기간이 끝난 뒤 구매해 주세요.');
  const bref = db.doc(`billing/${uid}`);
  const b = await bref.get();
  let customerKey = b.exists && b.data().customerKey;
  if (!customerKey) { customerKey = 'cus_' + crypto.randomUUID().replace(/-/g, ''); await bref.set({ customerKey, createdAt: Date.now() }, { merge: true }); }
  const orderId = `erunpass_${uid.slice(0, 6)}_${Date.now()}`;
  await db.doc(`orders/${orderId}`).set({ uid, plan: p.id, amount: p.price, status: 'ready', createdAt: Date.now() });
  return { orderId, amount: p.price, orderName: `Erun's English Coaching ${p.name}`, customerKey };
});
exports.confirmPass = onCall(callOpts({ secrets: [TOSS_SECRET] }), async req => {
  const uid = member(req);
  const { paymentKey, orderId, amount } = req.data || {};
  const oref = db.doc(`orders/${String(orderId || '')}`);
  const o = await oref.get();
  if (!o.exists || o.data().uid !== uid || o.data().status !== 'ready') throw new HttpsError('permission-denied', '주문 정보가 맞지 않아요.');
  if (Number(amount) !== o.data().amount) throw new HttpsError('invalid-argument', '결제 금액이 맞지 않아요.');
  const p = planOf(o.data().plan);
  let pay;
  try { pay = await toss('/v1/payments/confirm', { paymentKey, orderId, amount: o.data().amount }, 'POST', orderId); }
  catch (e) { await oref.update({ status: 'failed' }); throw new HttpsError('aborted', '결제 승인에 실패했어요: ' + e.message); }
  const now = Date.now(), periodEnd = now + p.days * DAY;
  await oref.update({ status: 'paid', paymentKey: pay.paymentKey || paymentKey, approvedAt: pay.approvedAt || '' });
  await db.doc(`payments/${orderId}`).set({ uid, plan: p.id, amount: p.price, paymentKey: pay.paymentKey || paymentKey, status: pay.status || '', approvedAt: pay.approvedAt || '', periodStart: now, periodEnd, createdAt: now });
  await db.doc(`billing/${uid}`).set({ lastPayment: { orderId, paymentKey: pay.paymentKey || paymentKey, amount: p.price, periodStart: now, periodEnd, refunded: false } }, { merge: true });
  await db.doc(`users/${uid}`).update({ subscription: { status: 'active', plan: p.id, nextPlan: null, periodStart: now, periodEnd, cancelAtPeriodEnd: true, failCount: 0, updatedAt: now } });
  const card = pay.card ? `${pay.card.issuerCode ? '' : ''}${pay.card.number ? '···' + String(pay.card.number).replace(/\D/g, '').slice(-4) : ''}` : '';
  return { planName: p.name, amount: p.price, cardLabel: card, periodText: `${ymd(now)} ~ ${ymd(periodEnd)}` };
});

/* ───────── 회원 탈퇴 ───────── */
exports.deleteAccount = onCall(callOpts({ secrets: [TOSS_SECRET] }), async req => {
  const uid = member(req);
  const bref = db.doc(`billing/${uid}`);
  const b = await bref.get();
  if (b.exists && b.data().billingKey) {
    // 토스에 등록된 자동결제 키 삭제 (실패해도 저희 쪽 키는 지워져 더는 결제되지 않아요)
    await toss(`/v1/billing/${encodeURIComponent(b.data().billingKey)}`, null, 'DELETE').catch(e => logger.warn('billing key delete failed', { uid, msg: e.message }));
  }
  await bref.delete();
  await db.doc(`users/${uid}`).delete();
  // 결제 기록(payments)은 전자상거래법에 따라 5년 보관 — 이메일 등 개인정보는 들어 있지 않아요
  await admin.auth().deleteUser(uid);
  return { ok: true };
});
