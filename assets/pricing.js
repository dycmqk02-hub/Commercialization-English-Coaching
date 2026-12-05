/* 요금제 · 결제
 * 카드 정보는 토스페이먼츠 결제창에서만 입력돼요. 저희 서버에는 카드 번호가 오지 않고,
 * 토스가 발급한 "빌링키"(자동결제용 열쇠)만 관리자 전용 저장소에 보관해요.
 */
'use strict';
renderChrome('pricing');
const root = $('#root');
const planOf = id => CFG.plans.find(p => p.id === id);
const fmtD = ms => { const d = new Date(ms); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };

const DEMO = !!CFG.demoMode;
function planCards(current) {
  return `<div class="plans">${CFG.plans.filter(p => p.visible && p.kind === 'sub').map(p => `
    <section class="card plan ${current === p.id ? 'sel' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <h2 style="font-size:22px;margin:0">${esc(p.name)} <span class="muted" style="font-size:15px">${esc(p.ko)}</span></h2>
        <span class="tag ${p.id === 'flex' ? 'hot' : 'free'}">${esc(p.badge)}</span>
      </div>
      <div class="price">${won(p.price)}<small> / 월</small></div>
      <div class="muted">${esc(p.dsc)}</div>
      <ul>
        <li>30분 코칭 세션 ${p.perDay === 1 ? '<strong>하루 1회</strong> (한 달 최대 ' + p.perCycle + '회)' : `<strong>하루 최대 ${p.perDay}회, 한 달 ${p.perCycle}회</strong>`}</li>
        <li><strong>실시간 음성 대화</strong> · 녹음 기반 발음·억양 채점</li>
        <li>내 목소리 녹음 바로 내려받기</li>
        <li>내 직업 맞춤 20개 챕터 + 240개 기본 챕터 (영어 면접 포함)</li>
        <li>상세 리포트 (PDF 저장)</li>
      </ul>
      ${current === p.id ? '<button type="button" class="btn btn-lg" disabled>이용 중인 요금제</button>'
        : `<button type="button" class="btn btn-primary btn-lg" data-plan="${p.id}">${current ? '다음 결제일부터 이 요금제로' : '이 요금제로 시작하기'}</button>`}
    </section>`).join('')}</div>`;
}

function passCard(sub) {
  const p = CFG.plans.find(x => x.kind === 'pass' && x.visible);
  if (!p) return '';
  const busy = sub && ['active', 'past_due'].includes(sub.status);
  return `<div class="section-head"><h2 class="section-title">면접이 코앞이라면</h2></div>
    <section class="card plan">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <h2 style="font-size:22px;margin:0">${esc(p.name)}</h2><span class="tag hot">${esc(p.badge)}</span>
      </div>
      <div class="price">${won(p.price)}<small> / 7일 · 한 번 결제</small></div>
      <div class="muted">${esc(p.dsc)}</div>
      <ul>
        <li><strong>Job Interview 과정 60개 대화</strong> 전용 (3개 레벨 × 20개 · 자기소개·지원 동기·강점·약점·STAR 답변·연봉 협상·화상 면접)</li>
        <li>하루 최대 10회 · 7일이면 60개 대화를 모두 연습할 수 있어요</li>
        <li>내 직무에 맞춘 면접관 역할, <strong>실시간 음성 대화</strong>와 녹음 기반 발음·억양 채점</li>
        <li>자동결제 없이 7일 뒤 끝나요 · 다른 과정은 월 요금제에서 이용</li>
      </ul>
      ${busy ? '<button type="button" class="btn btn-lg" disabled>이용 중인 요금제가 끝난 뒤 구매할 수 있어요</button>'
        : `<button type="button" class="btn btn-primary btn-lg" data-pass="${p.id}">7일 패스 구매하기</button>`}
    </section>`;
}

const INFO = `
  <div class="section-head"><h2 class="section-title">결제 안내</h2></div>
  <div class="card legal" style="padding:22px 26px">
    <ul style="margin:0">
      <li>월 요금제의 카드는 <strong>처음 한 번만</strong> 토스페이먼츠 결제창에서 등록해요. 카드 번호는 토스페이먼츠가 암호화해 보관하고, 저희 서버에는 저장되지 않아요.</li>
      <li>첫 결제일부터 한 달이 이용 기간이에요. 매달 같은 날 자동으로 결제되고, 그날 횟수가 새로 채워져요.</li>
      <li>남은 횟수는 다음 달로 넘어가지 않아요. 하루 횟수는 한국 시간 자정에 초기화돼요.</li>
      <li>언제든 해지할 수 있어요. 해지해도 이미 결제한 기간이 끝날 때까지 이용할 수 있어요.</li>
      <li>면접 7일 패스는 한 번만 결제하고 자동결제되지 않아요.</li>
      <li>환불과 공정 사용 정책은 <a href="terms.html#refund">이용약관</a>을 확인해 주세요.</li>
    </ul>
  </div>`;

async function render() {
  root.innerHTML = '<div class="card"><span class="spinner"></span> 불러오는 중…</div>';
  await waitFB();
  const u = window.FB.configured ? window.FB.user : null;
  let me = null;
  if (isMember(u)) me = await window.FB.getMyDoc().catch(() => null);
  const sub = me && me.subscription;
  const active = sub && (sub.status === 'active' || sub.status === 'past_due');
  root.innerHTML = `
    <h1>요금제</h1>
    <p class="lead">매달 결제하고, 그달 동안 30분 코칭 세션을 이용해요.</p>
    ${active ? `<div class="card" style="margin-bottom:18px">
        <strong>현재 구독:</strong> ${esc(planOf(sub.plan)?.name || sub.plan)} · ${sub.status === 'past_due' ? '<span style="color:var(--red)">결제 실패 — 카드를 다시 등록해 주세요</span>' : '이용 중'}
        · 이용 기간 ${fmtD(sub.periodStart)} ~ ${fmtD(sub.periodEnd)}
        ${sub.nextPlan && sub.nextPlan !== sub.plan ? ` · 다음 결제부터 ${esc(planOf(sub.nextPlan)?.name)}` : ''}
        ${planOf(sub.plan)?.kind === 'pass' ? ' · 단건 결제 (자동결제 없음)' : sub.cancelAtPeriodEnd ? ' · <span style="color:var(--amber)">해지 예약됨 (기간 끝까지 이용 가능)</span>' : ''}
        <div class="btn-row" style="margin-top:12px">
          <a class="btn btn-primary" href="app.html">학습하러 가기</a>
          ${planOf(sub.plan)?.kind === 'pass' ? '' : sub.cancelAtPeriodEnd ? '<button type="button" class="btn" id="resume">해지 취소</button>' : '<button type="button" class="btn" id="cancel">구독 해지</button>'}
          <button type="button" class="btn" id="refund">환불 요청</button>
          ${sub.status === 'past_due' ? '<button type="button" class="btn btn-dark" data-plan="' + sub.plan + '" data-recard="1">카드 다시 등록</button>' : ''}
        </div></div>` : ''}
    ${DEMO ? '<p class="notice info" style="margin-bottom:16px">데모 모드예요. 결제 버튼을 눌러도 실제로 결제되지 않고, 이용권이 이 브라우저에만 바로 적용돼요.</p>' : ''}
    ${planCards(active && planOf(sub.plan)?.kind === 'sub' ? sub.plan : null)}
    ${passCard(sub)}
    ${INFO}`;
  $$('[data-pass]').forEach(b => b.addEventListener('click', () => buyPass(b.dataset.pass, me)));
  $$('[data-plan]').forEach(b => b.addEventListener('click', () => choose(b.dataset.plan, me, active && planOf(sub.plan)?.kind === 'sub' && !b.dataset.recard)));
  const c = $('#cancel'); if (c) c.addEventListener('click', async () => {
    if (!confirm('구독을 해지할까요? 이번 이용 기간이 끝날 때까지는 계속 이용할 수 있어요.')) return;
    try { await window.FB.call('cancelSubscription', {}); toast('해지가 예약됐어요.'); render(); } catch (e) { toast(e.message); }
  });
  const rf = $('#refund'); if (rf) rf.addEventListener('click', refundFlow);
  const r = $('#resume'); if (r) r.addEventListener('click', async () => {
    try { await window.FB.call('resumeSubscription', {}); toast('해지 예약을 취소했어요.'); render(); } catch (e) { toast(e.message); }
  });
}

/* 환불: 예상 금액을 먼저 보여 주고 확인을 받음 */
async function refundFlow() {
  openModal('<p><span class="spinner"></span> 환불 금액을 계산하는 중…</p>');
  let r;
  try { r = await window.FB.call('refundPreview', {}); }
  catch (e) { openModal(`<p class="notice">${esc(e.message)}</p>`); return; }
  if (!r.eligible) {
    openModal(`<h2 id="modal-title" style="font-size:20px">환불할 수 없어요</h2><p>${esc(r.reason)}</p>
      <p class="small muted">환불 기준은 <a href="terms.html#refund">이용약관 제5조</a>에 있어요. 해지만 하면 남은 기간까지 이용할 수 있어요.</p>
      <div class="btn-row"><button type="button" class="btn" data-close>닫기</button></div>`);
    return;
  }
  const detail = r.used === 0 ? '이번 이용 기간에 세션을 사용하지 않아 <strong>전액</strong> 환불돼요.'
    : `사용 ${r.used}회 × ${won(r.unit)} = ${won(r.usedAmt)} / 경과 ${r.elapsedDays}일 × ${won(r.dayUnit)} = ${won(r.elapsedAmt)}<br>큰 금액 <strong>${won(r.deduct)}</strong>을 빼고 환불해요.`;
  openModal(`<h2 id="modal-title" style="font-size:20px">환불 예상 금액</h2>
    <div class="price" style="font-size:30px;font-weight:700;margin:8px 0">${won(r.refund)} <small class="muted" style="font-size:14px">/ 결제 ${won(r.price)}</small></div>
    <p class="small">${detail}</p>
    <p class="notice">환불하면 구독이 <strong>바로 끝나고</strong> 더는 세션을 이용할 수 없어요.</p>
    <div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-dark" id="rf-go">${won(r.refund)} 환불받기</button><button type="button" class="btn" data-close>취소</button></div>`);
  $('#rf-go').addEventListener('click', async e => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = '<span class="spinner"></span> 처리 중…';
    try { const x = await window.FB.call('requestRefund', {}); closeModal(); toast(`${won(x.refund)} 환불을 요청했어요. 카드사에 따라 3~7영업일 걸려요.`, 7000); render(); }
    catch (err) { toast(err.message, 7000); b.disabled = false; b.textContent = '다시 시도'; }
  });
}

async function choose(planId, me, isChange) {
  if (!window.FB.configured) return toast('서비스 준비 중이에요.');
  if (!isMember(window.FB.user) || !me || !me.ageVerified) { location.href = 'signup.html'; return; }
  if (isChange) {
    try { await window.FB.call('changePlan', { plan: planId }); toast('다음 결제일부터 요금제가 바뀌어요.'); render(); } catch (e) { toast(e.message); }
    return;
  }
  const cur = me.subscription;
  if (cur && cur.status === 'active' && Date.now() < cur.periodEnd && planOf(cur.plan)?.kind === 'pass'
    && !confirm('면접 7일 패스를 이용 중이에요. 월 요금제를 시작하면 패스의 남은 기간과 횟수는 사라져요. 계속할까요?')) return;
  if (DEMO) {
    const p0 = planOf(planId);
    if (!confirm(`[데모] ${p0.name} ${won(p0.price)}/월 결제를 흉내 낼까요? 실제 결제는 일어나지 않아요.`)) return;
    location.href = `checkout-success.html?plan=${encodeURIComponent(planId)}&authKey=demo&customerKey=demo`;
    return;
  }
  if (!CFG.tossClientKey) return toast('결제 연결 준비 중이에요. (토스페이먼츠 키 미설정)');
  if (typeof TossPayments !== 'function') return toast('결제창을 불러오지 못했어요. 새로고침해 주세요.');
  const p = planOf(planId);
  if (!confirm(`${p.name} 요금제 ${won(p.price)}/월로 시작할까요?\n카드 등록 후 첫 달 요금이 바로 결제돼요.`)) return;
  try {
    const { customerKey } = await window.FB.call('prepareCheckout', { plan: planId });
    const toss = TossPayments(CFG.tossClientKey);
    const payment = toss.payment({ customerKey });
    const base = location.href.replace(/[^/]*$/, '');
    await payment.requestBillingAuth({
      method: 'CARD',
      successUrl: `${base}checkout-success.html?plan=${encodeURIComponent(planId)}`,
      failUrl: `${base}checkout-fail.html`
    });
  } catch (e) {
    if (e && e.code === 'USER_CANCEL') toast('결제를 취소했어요.');
    else toast((e && e.message) || '결제창을 열지 못했어요.', 6000);
  }
}

/* 면접 7일 패스: 토스 일반 결제 (카드 정보는 저장하지 않아요) */
async function buyPass(planId, me) {
  if (!window.FB.configured && !DEMO) return toast('서비스 준비 중이에요.');
  if (!isMember(window.FB.user) || !me || !me.ageVerified) { location.href = 'signup.html'; return; }
  const p = planOf(planId);
  if (!confirm(`${p.name} ${won(p.price)}을 결제할까요?\n7일 동안 이용하고 자동결제되지 않아요.`)) return;
  try {
    const o = await window.FB.call('preparePass', { plan: planId });
    const base = location.href.replace(/[^/]*$/, '');
    if (DEMO) { location.href = `checkout-success.html?type=pass&orderId=${o.orderId}&amount=${o.amount}&paymentKey=demo`; return; }
    if (!CFG.tossClientKey || typeof TossPayments !== 'function') return toast('결제 연결 준비 중이에요.');
    const payment = TossPayments(CFG.tossClientKey).payment({ customerKey: o.customerKey });
    await payment.requestPayment({
      method: 'CARD',
      amount: { currency: 'KRW', value: o.amount },
      orderId: o.orderId, orderName: o.orderName,
      successUrl: `${base}checkout-success.html?type=pass`,
      failUrl: `${base}checkout-fail.html`
    });
  } catch (e) {
    if (e && e.code === 'USER_CANCEL') toast('결제를 취소했어요.');
    else toast((e && e.message) || '결제창을 열지 못했어요.', 6000);
  }
}

render().then(() => {
  // 가입 직후 "결제하고 시작하기"로 들어오면 요금제 선택 안내
  if (new URLSearchParams(location.search).get('checkout') === '1') toast('요금제를 골라 결제하면 바로 시작할 수 있어요.');
});
