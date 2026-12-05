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
    if (window.APP_CONFIG.demoMode) {
      b.innerHTML = '🧪 <strong>데모 모드</strong> · 가입·결제는 이 브라우저 안에서만 흉내 내고, AI는 내 무료 Gemini API 키로 동작해요. <a href="#" id="demo-key">API 키 바꾸기</a> · <a href="#" id="demo-reset">데모 초기화</a>';
      document.body.prepend(b);
      waitFB().then(() => {
        $('#demo-key').addEventListener('click', e => { e.preventDefault(); window.FB.clearKey(); toast('다음 AI 요청 때 새 키를 물어볼게요.'); });
        $('#demo-reset').addEventListener('click', e => { e.preventDefault(); if (confirm('데모 가입·결제·체험 횟수와 API 키를 모두 지울까요?')) { window.FB.resetDemo(); location.href = 'index.html'; } });
      });
    } else {
      b.textContent = '서비스 준비 중이에요. (운영자 안내: assets/config.js 에 Firebase 설정을 넣으면 가입·체험·결제가 동작해요)';
      document.body.prepend(b);
    }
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

/* 기기 표시값: 저장 공간 세 곳(localStorage·쿠키·IndexedDB)에 나눠 두고, 하나라도 남아 있으면 되살려요.
 * 무작위 값이라 개인을 알아볼 수 없고, 무료 체험 횟수 확인에만 써요. */
async function deviceId() {
  const KEY = 'erun_did', ok = v => /^[a-z0-9]{24,40}$/.test(v || '');
  const idb = (mode, val) => new Promise(res => {
    try {
      const r = indexedDB.open('erun', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => res(null);
      r.onsuccess = () => {
        try {
          const tx = r.result.transaction('kv', mode), st = tx.objectStore('kv');
          if (mode === 'readonly') { const g = st.get(KEY); g.onsuccess = () => res(g.result || null); g.onerror = () => res(null); }
          else { st.put(val, KEY); tx.oncomplete = () => res(val); tx.onerror = () => res(null); }
        } catch { res(null); }
      };
    } catch { res(null); }
  });
  let id = null;
  try { id = localStorage.getItem(KEY); } catch { /* ignore */ }
  if (!ok(id)) id = (document.cookie.match(/(?:^|; )erun_did=([a-z0-9]+)/) || [])[1];
  if (!ok(id)) id = await idb('readonly');
  if (!ok(id)) id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(KEY, id); } catch { /* ignore */ }
  document.cookie = `erun_did=${id}; max-age=${60 * 60 * 24 * 400}; path=/; SameSite=Lax`;
  await idb('readwrite', id);
  return id;
}

/* 30초 온보딩 팝업 — ① 주제 선택 → ② (면접·비즈니스만) 직업/전공 입력 → ③ 대화 시작 */
const TRIAL_TOPICS = [
  { id: 'daily-kpop', cat: 'Daily Conversation', title: 'K-POP 수다', dsc: '미국인 친구와 좋아하는 K-POP 가수·노래 이야기', needsJob: false },
  { id: 'interview', cat: 'Job Interview', title: '영어 면접 맛보기', dsc: '내 직무·전공에 맞춘 면접관과 자기소개·지원 동기 답해 보기', needsJob: true },
  { id: 'biz-meeting', cat: 'Business / Academic English', title: '온라인 미팅 잡기', dsc: '동료·고객(또는 교수·팀원)과 Zoom/Teams 미팅 일정 잡기', needsJob: true }
];
const trialTopic = id => TRIAL_TOPICS.find(t => t.id === id) || TRIAL_TOPICS[0];
/* 주제 고르기 + 직업/전공 입력 (팝업·체험 페이지 공용) */
function topicPickerHtml(sel, job, name) {
  return `
    <div class="topic-list" role="radiogroup" aria-label="주제">
      ${TRIAL_TOPICS.map(t => `
        <label class="topic ${t.id === sel ? 'sel' : ''}">
          <input type="radio" name="${name}" value="${t.id}" ${t.id === sel ? 'checked' : ''}>
          <span><b>${esc(t.cat)} · ${esc(t.title)}</b><small>${esc(t.dsc)}</small></span>
        </label>`).join('')}
    </div>
    <div class="form-row job-row" ${trialTopic(sel).needsJob ? '' : 'hidden'} style="margin-top:14px">
      <label for="${name}-job">내 직업 또는 전공</label>
      <input id="${name}-job" type="text" maxlength="80" value="${esc(job || '')}" placeholder="예) 반도체 해외생산, 상장사 재무팀 팀원, 컴퓨터공학 전공">
      <span class="hint">면접 질문과 미팅 상황을 여기에 맞춰요. 회사명·실명은 적지 마세요.</span>
    </div>`;
}
/* 반환: 값 읽기 함수 — 직업이 필요한데 비어 있으면 null */
function bindTopicPicker(box, name) {
  const jobRow = box.querySelector('.job-row');
  box.querySelectorAll('.topic').forEach(l => l.addEventListener('change', () => {
    box.querySelectorAll('.topic').forEach(x => x.classList.toggle('sel', x.querySelector('input').checked));
    const t = trialTopic((box.querySelector(`input[name=${name}]:checked`) || {}).value);
    jobRow.hidden = !t.needsJob;
    if (t.needsJob) jobRow.querySelector('input').focus();
  }));
  return () => {
    const topic = (box.querySelector(`input[name=${name}]:checked`) || {}).value || TRIAL_TOPICS[0].id;
    const job = jobRow.querySelector('input').value.trim();
    if (trialTopic(topic).needsJob && !job) { toast('직업이나 전공을 적어 주세요.'); jobRow.querySelector('input').focus(); return null; }
    return { topic, job };
  };
}
function openOnboarding() {
  const saved = (() => { try { return JSON.parse(localStorage.getItem('erun_trial_pref') || '{}'); } catch { return {}; } })();
  const sel = trialTopic(saved.topic).id;
  openModal(`
    <div class="onb">
      <span class="tag new">30초면 시작</span>
      <h2 id="modal-title" style="font-size:24px;margin:10px 0 4px">가입 없이 바로, 첫 영어 대화</h2>
      <p class="muted" style="margin:0">주제를 고르면 끝. 2분 30초 대화하고 30초 만에 리포트를 받아요.</p>
      <div class="steps3"><span>① 주제 선택</span><span>② 직업·전공 입력 <small>(면접·비즈니스)</small></span><span>③ 대화 시작</span></div>
      ${topicPickerHtml(sel, saved.job, 'onb-topic')}
      <div class="btn-row">
        <button type="button" class="btn btn-primary btn-lg" id="onb-go">1클릭으로 대화 시작</button>
        <a class="btn btn-lg" href="signup.html">바로 회원가입</a>
      </div>
      <p class="small muted" style="margin:12px 0 0">무료 체험은 텍스트 채팅이에요. 실시간 음성 대화와 상세 교정 리포트는 구독 회원에게 열려요.
        <button type="button" class="btn btn-sm" id="onb-hide" style="margin-left:6px">오늘 하루 보지 않기</button></p>
    </div>`);
  const read = bindTopicPicker($('#modal-body'), 'onb-topic');
  $('#onb-go').addEventListener('click', () => {
    const v = read(); if (!v) return;
    try { localStorage.setItem('erun_trial_pref', JSON.stringify(v)); } catch { /* ignore */ }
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
