/* 소개·체험·가입·결제 페이지 공통 스크립트 */
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CFG = window.APP_CONFIG;
const won = n => '₩' + Number(n).toLocaleString('ko-KR');

let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('#toast'); if (!t) return alert(msg);
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* Firebase 모듈이 준비될 때까지 기다림 */
function waitFB() {
  return new Promise(res => {
    if (window.FB) return window.FB.ready.then(res);
    window.addEventListener('fb-loaded', () => window.FB.ready.then(res), { once: true });
  });
}
const isMember = u => !!(u && !u.isAnonymous);

/* 공통 머리글·바닥글 */
function renderChrome(active) {
  const h = $('#site-header');
  if (h) h.innerHTML = `
    <div class="wrap header-inner">
      <a href="index.html" class="brand" aria-label="Erun's English Coaching 홈">
        <span class="logo-mark">Erun's English Coaching</span>
        <span class="brand-sub">Speak Easy, Grow Daily</span>
      </a>
      <nav class="main-nav" aria-label="주 메뉴">
        <a href="index.html" class="${active === 'about' ? 'active' : ''}">서비스 소개</a>
        <a href="pricing.html" class="${active === 'pricing' ? 'active' : ''}">요금제</a>
        <a href="trial.html" class="${active === 'trial' ? 'active' : ''}">무료 체험</a>
        <a href="signup.html" class="cta" id="nav-account">시작하기</a>
      </nav>
    </div>`;
  const f = $('#site-footer');
  if (f) f.innerHTML = `
    <div class="wrap">
      <div><a href="terms.html">이용약관</a> · <a href="privacy.html"><strong>개인정보처리방침</strong></a> · <a href="pricing.html">요금제</a></div>
      <div class="small" style="margin-top:6px">Erun Education Inc. · 만 18세 이상 이용 가능 · AI 대화는 Google Gemini로 처리돼요</div>
      <div class="copyright">Copyright © 2026 Erun Education Inc. All rights reserved.</div>
    </div>`;
  if (!(window.APP_CONFIG.firebase || {}).apiKey) {
    const b = document.createElement('div');
    b.className = 'setup-banner';
    b.textContent = '서비스 준비 중이에요. (운영자 안내: assets/config.js 에 Firebase 설정을 넣으면 가입·체험·결제가 동작해요)';
    document.body.prepend(b);
  }
  waitFB().then(() => {
    const a = $('#nav-account'); if (!a) return;
    window.FB.onUser(u => {
      if (isMember(u)) { a.textContent = '내 학습'; a.href = 'app.html'; }
      else { a.textContent = '시작하기'; a.href = 'signup.html'; }
    });
  });
}

/* 모달 */
function openModal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeModal() { $('#modal').hidden = true; document.body.style.overflow = ''; }
document.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#modal') && !$('#modal').hidden) closeModal(); });

/* 30초 온보딩 팝업 */
const TRIAL_TOPICS = [
  { id: 'biz-meeting', cat: 'Business English', title: '온라인 미팅 일정 잡기', dsc: '내 직업에 맞춘 동료·고객과 Teams/Zoom 미팅 일정을 잡는 대화' },
  { id: 'daily-kpop', cat: 'Daily Conversation', title: 'K-POP 이야기', dsc: '미국인 친구와 좋아하는 K-POP 가수·노래 이야기' }
];
function openOnboarding() {
  const saved = (() => { try { return JSON.parse(localStorage.getItem('erun_trial_pref') || '{}'); } catch { return {}; } })();
  const sel = saved.topic || TRIAL_TOPICS[0].id;
  openModal(`
    <div class="onb">
      <span class="tag new">30초면 시작</span>
      <h2 id="modal-title" style="font-size:24px;margin:10px 0 4px">가입 없이 바로, 첫 영어 대화</h2>
      <p class="muted" style="margin:0">직업을 적고 주제를 고르면 끝. 2분 30초 대화하고 30초 만에 리포트를 받아요.</p>
      <div class="steps3"><span>① 직업 입력</span><span>② 주제 선택</span><span>③ 대화 시작</span></div>
      <div class="form-row">
        <label for="onb-job">내 직업 <span class="muted small">(선택)</span></label>
        <input id="onb-job" type="text" maxlength="80" value="${esc(saved.job || '')}" placeholder="예) 회계법인 감사팀 회계사, 반도체 해외영업">
        <span class="hint">회사명·실명은 적지 마세요.</span>
      </div>
      <div class="topic-list" role="radiogroup" aria-label="주제">
        ${TRIAL_TOPICS.map(t => `
          <label class="topic ${t.id === sel ? 'sel' : ''}">
            <input type="radio" name="onb-topic" value="${t.id}" ${t.id === sel ? 'checked' : ''}>
            <span><b>${esc(t.cat)} · ${esc(t.title)}</b><small>${esc(t.dsc)}</small></span>
          </label>`).join('')}
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary btn-lg" id="onb-go">1클릭으로 대화 시작</button>
        <a class="btn btn-lg" href="signup.html">바로 회원가입</a>
      </div>
      <p class="small muted" style="margin:12px 0 0">무료 체험은 텍스트 채팅이에요. 실시간 음성 대화와 상세 교정 리포트는 구독 회원에게 열려요.
        <button type="button" class="btn btn-sm" id="onb-hide" style="margin-left:6px">오늘 하루 보지 않기</button></p>
    </div>`);
  $$('#modal-body .topic').forEach(l => l.addEventListener('change', () => {
    $$('#modal-body .topic').forEach(x => x.classList.toggle('sel', x.querySelector('input').checked));
  }));
  $('#onb-go').addEventListener('click', () => {
    const job = $('#onb-job').value.trim();
    const topic = ($('#modal-body input[name=onb-topic]:checked') || {}).value || TRIAL_TOPICS[0].id;
    try { localStorage.setItem('erun_trial_pref', JSON.stringify({ job, topic })); } catch { /* ignore */ }
    location.href = `trial.html?start=1`;
  });
  $('#onb-hide').addEventListener('click', () => {
    try { localStorage.setItem('erun_onb_hide', new Date().toISOString().slice(0, 10)); } catch { /* ignore */ }
    closeModal();
  });
}
function maybeAutoOnboarding() {
  let hiddenToday = false, seen = false;
  try { hiddenToday = localStorage.getItem('erun_onb_hide') === new Date().toISOString().slice(0, 10); } catch { /* ignore */ }
  try { seen = sessionStorage.getItem('erun_onb_seen') === '1'; sessionStorage.setItem('erun_onb_seen', '1'); } catch { /* ignore */ }
  if (!hiddenToday && !seen) setTimeout(openOnboarding, 400);
}
