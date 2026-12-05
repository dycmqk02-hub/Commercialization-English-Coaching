/* 회원가입 / 로그인
 * - Google 로그인만 (비밀번호를 저장하지 않아요)
 * - 만 18세 이상 확인: 생년월일로 나이를 계산하고 서버에서 다시 확인한 뒤, 생년월일은 저장하지 않고 "확인됨"만 남겨요
 * - 저장 정보: 무작위 닉네임, 연령 확인 여부, 약관 동의 버전·시각 (이름·전화번호·성별·생년월일 저장 안 함)
 */
'use strict';
renderChrome('signup');
const root = $('#root');
const params = new URLSearchParams(location.search);
const GOOGLE_SVG = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

/* 로그인 수단 (config.js 의 loginProviders 에서 켠 것만 보여요) */
const PROVIDERS = [
  { id: 'google', label: 'Google', icon: GOOGLE_SVG, style: '' },
  { id: 'kakao', label: '카카오', icon: '<b style="font-size:18px">K</b>', style: 'background:#FEE500;border-color:#FEE500;color:#191919' },
  { id: 'naver', label: '네이버', icon: '<b style="font-size:18px">N</b>', style: 'background:#03C75A;border-color:#03C75A;color:#fff' },
  { id: 'facebook', label: 'Facebook', icon: '<b style="font-size:18px">f</b>', style: 'background:#1877F2;border-color:#1877F2;color:#fff' }
].filter(p => CFG.demoMode && !(CFG.firebase || {}).apiKey ? true : (CFG.loginProviders || { google: true })[p.id]);
const providerButtons = (verb, disabled) => `<div class="btn-row" style="flex-direction:column;align-items:stretch;max-width:360px">${PROVIDERS.map(p =>
  `<button type="button" class="gbtn" data-provider="${p.id}" style="${p.style}" ${disabled ? 'disabled' : ''}>${p.icon} ${esc(p.label)}로 ${verb}</button>`).join('')}</div>`;

/* 네이버는 서버에서 로그인 토큰을 받아오는 방식이라 페이지를 이동해요 */
function naverRedirect() {
  if (!CFG.naverClientId) { toast('네이버 로그인 준비 중이에요.'); return; }
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  sessionStorage.setItem('erun_naver_state', state);
  const redirect = location.href.replace(/[^/]*$/, '') + 'naver-callback.html';
  location.href = `https://nid.naver.com/oauth2.0/authorize?response_type=code&client_id=${encodeURIComponent(CFG.naverClientId)}&redirect_uri=${encodeURIComponent(redirect)}&state=${state}`;
}
async function providerSignIn(id) {
  await waitFB();
  if (id === 'naver' && !window.FB.demo) { naverRedirect(); return null; }
  return window.FB.signInWith(id);
}
async function finishSignup(pending) {
  const r = await window.FB.call('completeSignup', {
    birth: pending.birth, agreeTerms: true, agreePrivacy: true, agreeAge: true, agreeOverseas: true, termsVersion: CFG.termsVersion
  });
  sessionStorage.removeItem('erun_pending_signup');
  doneView(r.nickname);
}

function ageOn(birth, today = new Date()) {
  const [y, m, d] = birth.split('-').map(Number);
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < m || (today.getMonth() + 1 === m && today.getDate() < d)) age--;
  return age;
}

function formView() {
  const maxDate = new Date(); maxDate.setFullYear(maxDate.getFullYear() - 18);
  root.innerHTML = `
    <span class="tag new">회원가입</span>
    <h1 style="margin-top:10px">소셜 계정으로 1분 가입</h1>
    <p class="lead">비밀번호도, 이름·전화번호도 받지 않아요. 가입 후 바로 결제하고 시작할 수 있어요.</p>
    <div class="card">
      <h2 style="font-size:17px;margin:0 0 10px">1. 만 18세 이상 확인</h2>
      <div class="form-row">
        <label for="birth">생년월일</label>
        <input id="birth" type="date" max="${maxDate.toISOString().slice(0, 10)}" min="1900-01-01">
        <span class="hint">나이 확인에만 쓰고 저장하지 않아요. 이 서비스는 만 18세 이상만 이용할 수 있어요.</span>
      </div>
      <h2 style="font-size:17px;margin:18px 0 6px">2. 약관 동의</h2>
      <label class="check-row"><input type="checkbox" id="all"><strong>모두 동의</strong></label>
      <label class="check-row"><input type="checkbox" class="agree" id="a-terms"><span>[필수] 이용약관 동의 (공정 사용 정책 포함)</span><a href="terms.html" target="_blank">보기</a></label>
      <label class="check-row"><input type="checkbox" class="agree" id="a-privacy"><span>[필수] 개인정보 수집·이용 동의</span><a href="privacy.html" target="_blank">보기</a></label>
      <label class="check-row"><input type="checkbox" class="agree" id="a-age"><span>[필수] 만 18세 이상입니다</span></label>
      <label class="check-row"><input type="checkbox" class="agree" id="a-overseas"><span>[필수] AI 처리를 위한 개인정보 국외 이전 동의 (Google Gemini)</span><a href="privacy.html#overseas" target="_blank">보기</a></label>
      <h2 style="font-size:17px;margin:18px 0 10px">3. 가입</h2>
      ${providerButtons('가입하기', true)}
      <p class="small muted" id="why" style="margin:10px 0 0">생년월일을 넣고 필수 항목에 모두 동의하면 버튼이 켜져요.</p>
    </div>
    <p class="small muted" style="margin-top:14px">이미 회원이신가요? <a href="signup.html?mode=login">로그인</a></p>`;
  const check = () => {
    const b = $('#birth').value;
    const okAge = b && ageOn(b) >= 18;
    const okAgree = $$('.agree').every(x => x.checked);
    $('#all').checked = okAgree;
    $$('[data-provider]').forEach(x => { x.disabled = !(okAge && okAgree); });
    $('#why').textContent = b && !okAge ? '만 18세 미만은 가입할 수 없어요.' : (okAge && okAgree ? '준비됐어요. 가입할 계정을 선택해 주세요.' : '생년월일을 넣고 필수 항목에 모두 동의하면 버튼이 켜져요.');
  };
  $('#birth').addEventListener('change', check);
  $('#birth').addEventListener('input', check);
  $$('.agree').forEach(x => x.addEventListener('change', check));
  $('#all').addEventListener('change', e => { $$('.agree').forEach(x => { x.checked = e.target.checked; }); check(); });
  $$('[data-provider]').forEach(btn => btn.addEventListener('click', async e => {
    const b = e.currentTarget; b.disabled = true;
    const pending = { birth: $('#birth').value };
    sessionStorage.setItem('erun_pending_signup', JSON.stringify(pending));
    try {
      const u = await providerSignIn(b.dataset.provider);
      if (u) await finishSignup(pending);
    } catch (err) {
      if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') toast('로그인 창이 닫혔어요.');
      else if (err.code === 'auth/account-exists-with-different-credential') toast('같은 이메일로 다른 로그인 수단에 이미 가입되어 있어요. 그 수단으로 로그인해 주세요.', 7000);
      else toast(err.message, 6000);
      b.disabled = false;
    }
  }));
}

function doneView(nickname, already) {
  root.innerHTML = `
    <div class="card done-box">
      <div style="font-size:44px">🎉</div>
      <h1 style="font-size:26px">${already ? '이미 가입되어 있어요' : '가입이 끝났어요'}</h1>
      <p class="lead">${esc(nickname || '')}님, 이제 결제하면 바로 30분 코칭을 시작할 수 있어요.</p>
      ${(() => { try { const n = JSON.parse(localStorage.getItem('erun_trial_reports') || '[]').length; return n ? `<p class="notice info">무료 체험 리포트 ${n}개가 이 계정으로 옮겨져요. 학습을 시작하면 홈에서 볼 수 있어요.</p>` : ''; } catch { return ''; } })()}
      <div class="btn-row" style="justify-content:center">
        <a class="btn btn-primary btn-lg" href="pricing.html?checkout=1">결제하고 시작하기</a>
        <a class="btn btn-lg" href="app.html">내 학습으로</a>
      </div>
      <p class="small muted" style="margin-top:14px">닉네임은 무작위로 만들었어요. 실명은 저장하지 않아요.</p>
    </div>`;
}

async function routeAfterLogin() {
  const me = await window.FB.getMyDoc();
  if (!me || !me.ageVerified) { toast('가입 절차를 마저 진행해 주세요.'); formView(); return; }
  location.href = me.subscription && me.subscription.status === 'active' ? 'app.html' : 'pricing.html';
}

function loginView() {
  root.innerHTML = `
    <h1>로그인</h1>
    <p class="lead">가입할 때 쓴 계정으로 로그인해요.</p>
    <div class="card">${providerButtons('로그인', false)}
      <p class="small muted" style="margin:12px 0 0">아직 회원이 아니신가요? <a href="signup.html">회원가입</a></p></div>`;
  $$('[data-provider]').forEach(btn => btn.addEventListener('click', async e => {
    try {
      sessionStorage.removeItem('erun_pending_signup');
      const u = await providerSignIn(e.currentTarget.dataset.provider);
      if (u) await routeAfterLogin();
    } catch (err) { toast(err.message, 6000); }
  }));
}

(async () => {
  root.innerHTML = '<div class="card"><span class="spinner"></span> 확인 중…</div>';
  await waitFB();
  if (!window.FB.configured) { params.get('mode') === 'login' ? loginView() : formView(); return; }
  const u = window.FB.user;
  if (isMember(u)) {
    const me = await window.FB.getMyDoc().catch(() => null);
    if (me && me.ageVerified) return doneView(me.nickname, true);
    // 네이버 로그인에서 돌아온 경우: 가입 중이던 내용으로 마무리
    const pending = (() => { try { return JSON.parse(sessionStorage.getItem('erun_pending_signup') || 'null'); } catch { return null; } })();
    if (pending && params.get('after') === 'naver') {
      try { return await finishSignup(pending); } catch (err) { toast(err.message, 6000); }
    }
  }
  params.get('mode') === 'login' ? loginView() : formView();
})();
