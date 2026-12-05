/* 30초 온보딩 무료 체험: 텍스트 채팅 2분 30초 + 리포트 30초
 * - 가입 없이 익명 로그인으로 시작 (서버에는 체험 횟수만 기록)
 * - 대화는 가벼운 모델, 리포트는 기본 모델 (원가 통제)
 * - 읽어 주기는 브라우저 기본 음성(TTS)
 */
'use strict';
renderChrome('trial');
const T = CFG.trial;
const root = $('#trial-root');
const pref = (() => { try { return JSON.parse(localStorage.getItem('erun_trial_pref') || '{}'); } catch { return {}; } })();
const topicOf = trialTopic;
const state = { turns: [], left: T.chatSeconds, timer: null, busy: false, ended: false, autoSpeak: true, remaining: null };

/* 기본 음성 읽기 */
function speakEn(text) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  const v = speechSynthesis.getVoices().find(x => /^en[-_]US/i.test(x.lang) && /Google|Natural|Aria|Jenny/i.test(x.name))
    || speechSynthesis.getVoices().find(x => /^en[-_]US/i.test(x.lang));
  if (v) u.voice = v;
  u.rate = 0.95;
  speechSynthesis.speak(u);
}

function setupView() {
  const sel = topicOf(pref.topic).id;
  root.innerHTML = `
    <div class="narrow">
      <span class="tag new">30초 온보딩</span>
      <h1 style="margin-top:10px">가입 없이 첫 영어 대화</h1>
      <p class="lead">주제를 고르면 바로 시작해요. 면접·비즈니스 주제는 직업이나 전공을 적으면 거기에 맞춰 대화해요. 2분 30초 텍스트 대화 후 30초 안에 리포트를 받아요.</p>
      <div class="card" id="setup">
        ${topicPickerHtml(sel, pref.job, 'topic')}
        <div class="btn-row"><button type="button" class="btn btn-primary btn-lg" id="go">대화 시작</button></div>
        <p class="small muted" style="margin:10px 0 0">무료 체험은 한 사람당 ${T.lifetimeMax || 3}번까지예요.</p>
      </div>
    </div>`;
  const read = bindTopicPicker($('#setup'), 'topic');
  $('#go').addEventListener('click', () => {
    const v = read(); if (!v) return;
    Object.assign(pref, v);
    try { localStorage.setItem('erun_trial_pref', JSON.stringify(pref)); } catch { /* ignore */ }
    start();
  });
}

function systemPrompt() {
  const t = topicOf(pref.topic);
  const job = pref.job ? `The learner's job or major (may be in Korean): ${pref.job}.` : '';
  const scenes = {
    'daily-kpop': `You are Erun, a friendly American friend. You chat casually about K-pop: favorite artists, songs, concerts, fandom. Do not bring up work or school unless the learner does.`,
    'interview': `You are Erun, a friendly but professional American hiring manager interviewing the learner in English for a role that fits their job or major (if they are a student, an entry-level or internship role in their field). Ask one interview question at a time: start with "tell me about yourself", then motivation, strengths, and a short behavioral question. Follow up on the answers like a real interviewer (ask for an example or a result). Do not give feedback during the interview.`,
    'biz-meeting': `You are Erun, a friendly American counterpart of the learner. If the learner is a student, you are a classmate or teaching assistant at an American university; otherwise a coworker or client. Together you are arranging an online meeting on Teams or Zoom (purpose, date and time, time zone, attendees, agenda, sending the invite). Make the purpose fit the learner's job or major.`
  };
  return `${scenes[t.id]}
${job}
Speak natural American English for an intermediate Korean learner. Reply in 1-2 short sentences and ask one question at a time. Plain text only, no emojis or lists.
Do not correct mistakes during the chat. The chat lasts about 2.5 minutes; keep it moving.`;
}
function opening() {
  return {
    'daily-kpop': "Hey! I heard you're into K-pop. Who's your favorite artist right now?",
    'interview': "Hi, thanks for coming in today. I'm Erun, and I'll be interviewing you. Let's start simple: could you tell me a little about yourself?",
    'biz-meeting': "Hi! Thanks for jumping on. I'd like to set up a quick online meeting with you this week. What would you like to cover, and what day works for you?"
  }[topicOf(pref.topic).id];
}

async function start() {
  root.innerHTML = `<div class="card narrow"><span class="spinner"></span> 체험을 준비하는 중…</div>`;
  await waitFB();
  if (!window.FB.configured) { root.innerHTML = `<div class="card narrow notice">서비스 준비 중이라 지금은 체험할 수 없어요.</div>`; return; }
  try {
    if (!window.FB.user) await window.FB.signInAnon();
    const r = await window.FB.call('trialStart', {});
    state.remaining = r && typeof r.remaining === 'number' ? r.remaining : null;
  } catch (e) {
    root.innerHTML = `<div class="card narrow"><p class="notice">${esc(e.message)}</p>
      <div class="btn-row" style="margin-top:14px"><a class="btn btn-primary" href="signup.html">회원가입하고 계속하기</a><a class="btn" href="index.html">처음으로</a></div></div>`;
    return;
  }
  state.turns = [{ role: 'ai', text: opening() }];
  chatView();
  if (state.autoSpeak) speakEn(state.turns[0].text);
  state.timer = setInterval(() => {
    state.left--;
    const el = $('#t-left'); if (el) { el.textContent = fmt(state.left); el.classList.toggle('warn', state.left <= 30); }
    if (state.left <= 0) endChat();
  }, 1000);
}
const fmt = s => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

function chatView() {
  const t = topicOf(pref.topic);
  root.innerHTML = `
    <div class="trial-wrap">
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
          <h1 style="font-size:20px;margin:0">${esc(t.cat)} · ${esc(t.title)}</h1>
          <span class="status-pill" id="st">내 차례</span>
        </div>
        <div class="chat trial-chat" id="chat" aria-live="polite"></div>
        <div class="composer" id="composer">
          <input id="msg" type="text" maxlength="300" placeholder="영어로 입력하고 Enter" aria-label="영어로 입력">
          <button type="button" class="btn btn-primary" id="send">보내기</button>
        </div>
      </section>
      <aside class="side">
        <div class="card" style="text-align:center">
          <div class="muted small">무료 체험 · 텍스트 채팅</div>
          <div class="timer" id="t-left">${fmt(state.left)}</div>
          <div class="muted small">남은 시간</div>
          ${state.remaining !== null ? `<div class="small muted" style="margin-top:6px">남은 무료 체험 ${state.remaining}회</div>` : ''}
        </div>
        <div class="card btn-row" style="flex-direction:column">
          <button type="button" class="btn" id="auto" aria-pressed="true">자동 읽어주기 켬</button>
          <button type="button" class="btn btn-dark" id="end">대화 끝내고 리포트 받기</button>
        </div>
        <div class="card small muted">무료 체험은 텍스트 채팅이에요. <strong>실시간 음성 대화</strong> 15분과 녹음 기반 발음 채점은 구독 회원에게 열려요.</div>
      </aside>
    </div>`;
  draw();
  $('#send').addEventListener('click', send);
  $('#msg').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) send(); });
  $('#end').addEventListener('click', endChat);
  $('#auto').addEventListener('click', e => {
    state.autoSpeak = !state.autoSpeak;
    e.currentTarget.textContent = state.autoSpeak ? '자동 읽어주기 켬' : '자동 읽어주기 끔';
    e.currentTarget.setAttribute('aria-pressed', String(state.autoSpeak));
  });
  $('#msg').focus();
}

function draw(extra = '') {
  const chat = $('#chat'); if (!chat) return;
  chat.innerHTML = state.turns.map((t, i) => t.role === 'report' ? t.html : `
    <div class="bubble ${t.role}">
      <span class="who">${t.role === 'ai' ? 'Erun' : '나'}</span><span class="txt">${esc(t.text)}</span>
      ${t.role === 'ai' ? `<div class="replay"><button type="button" class="btn btn-sm" data-say="${i}">듣기</button></div>` : ''}
    </div>`).join('') + extra;
  $$('[data-say]', chat).forEach(b => b.addEventListener('click', () => speakEn(state.turns[+b.dataset.say].text)));
  $$('[data-en]', chat).forEach(b => b.addEventListener('click', () => speakEn(b.dataset.en)));
  chat.scrollTop = chat.scrollHeight;
}

async function send() {
  if (state.busy || state.ended) return;
  const inp = $('#msg'); const text = inp.value.trim();
  if (!text) return;
  const mine = state.turns.filter(t => t.role === 'me').length;
  if (mine >= T.maxTurns) { toast('체험 대화 횟수를 다 썼어요. 리포트를 받아 보세요.'); return endChat(); }
  inp.value = '';
  state.turns.push({ role: 'me', text });
  draw();
  state.busy = true; $('#st').textContent = '생각 중'; $('#st').className = 'status-pill thinking';
  try {
    const contents = [{ role: 'user', parts: [{ text: '(The learner joins the chat.)' }] }];
    state.turns.forEach(t => contents.push({ role: t.role === 'ai' ? 'model' : 'user', parts: [{ text: t.text }] }));
    const r = await window.FB.generate({ model: CFG.models.lite, contents, system: systemPrompt(), temperature: 0.8, timeoutMs: 20000 });
    if (state.ended) return;
    state.turns.push({ role: 'ai', text: r.text || 'Sorry, could you say that again?' });
    draw();
    if (state.autoSpeak) speakEn(state.turns[state.turns.length - 1].text);
  } catch (e) {
    toast(/429/.test(e.message) || e.status === 429 ? '지금 체험 이용자가 많아요. 잠시 뒤 다시 보내 주세요.' : '답을 받지 못했어요. 다시 보내 주세요.');
    state.turns.pop(); inp.value = text; draw();
  } finally {
    state.busy = false;
    const st = $('#st'); if (st) { st.textContent = '내 차례'; st.className = 'status-pill listening'; }
  }
}

async function endChat() {
  if (state.ended) return;
  state.ended = true;
  clearInterval(state.timer);
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  const comp = $('#composer'); if (comp) comp.remove();
  const endBtn = $('#end'); if (endBtn) endBtn.disabled = true;
  const mine = state.turns.filter(t => t.role === 'me').map(t => t.text);
  if (!mine.length) { draw(`<div class="notice">대화를 하지 않아서 리포트를 만들 수 없어요.</div>`); return showCta(); }
  let left = T.reportSeconds;
  draw(`<div class="bubble ai"><span class="who">Erun</span><span class="spinner"></span> 리포트를 만드는 중… <span id="rep-left">${left}</span>초</div>`);
  const tick = setInterval(() => { left--; const el = $('#rep-left'); if (el) el.textContent = Math.max(0, left); }, 1000);
  try {
    const r = await window.FB.generate({
      model: CFG.models.text, json: true, temperature: 0.3, timeoutMs: T.reportSeconds * 1000,
      contents: [{ role: 'user', parts: [{ text:
`You are an American English coach. A Korean learner chatted in writing (text only, no audio).
Learner's sentences:
${mine.map((t, i) => `${i + 1}. ${t}`).join('\n')}
Return JSON only:
{"overall_ko":"2 short Korean sentences of encouraging overall feedback",
 "grammar":[{"original":"","corrected":"","reason_ko":"one Korean sentence"}],
 "vocabulary":[{"expression":"a more natural American expression the learner could use","meaning_ko":"","example":"short example"}],
 "pronunciation":[{"word":"a word from the learner's sentences that Koreans often mispronounce","ipa":"/American IPA/","tip_ko":"one short Korean tip"}],
 "intonation":[{"sentence":"one of the learner's sentences, corrected","stress":"the same sentence with STRESSED words in CAPS and ↗ or ↘ at the end","tip_ko":"one Korean sentence"}]}
Limits: grammar up to 3 (only real errors), vocabulary 3, pronunciation 3, intonation 1-2. Since there is no audio, pronunciation and intonation are guides based on the words used, not a score.` }] }]
    });
    clearInterval(tick);
    const d = JSON.parse(r.text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
    saveTrialReport(d);
    state.turns.push({ role: 'report', html: reportHtml(d) });
    draw();
  } catch (e) {
    clearInterval(tick);
    draw(`<div class="notice">리포트를 만들지 못했어요. (${esc(e.message)})</div>`);
  }
  showCta();
}

function reportHtml(d) {
  const li = (arr, f) => (arr || []).length ? `<ul>${arr.map(f).join('')}</ul>` : '<p class="muted small" style="margin:0">해당 없음 👍</p>';
  return `<div class="bubble ai report-bubble" style="max-width:100%">
    <span class="who">Erun · 체험 리포트</span>
    <p style="margin:4px 0 0">${esc(d.overall_ko || '')}</p>
    <h4>Grammar</h4>${li(d.grammar, g => `<li><span class="from" style="text-decoration:line-through;color:var(--amber)">${esc(g.original)}</span> → <strong>${esc(g.corrected)}</strong><br><span class="small muted">${esc(g.reason_ko)}</span></li>`)}
    <h4>Vocabulary</h4>${li(d.vocabulary, v => `<li><strong>${esc(v.expression)}</strong> — ${esc(v.meaning_ko)} <button type="button" class="btn btn-sm" data-en="${esc(v.example || v.expression)}">듣기</button><br><span class="small muted">${esc(v.example || '')}</span></li>`)}
    <h4>Pronunciation <span class="small muted">(발음 주의 단어 · 텍스트 기반 안내)</span></h4>${li(d.pronunciation, p => `<li><strong>${esc(p.word)}</strong> ${esc(p.ipa)} <button type="button" class="btn btn-sm" data-en="${esc(p.word)}">듣기</button><br><span class="small muted">${esc(p.tip_ko)}</span></li>`)}
    <h4>Intonation <span class="small muted">(강세·억양 가이드)</span></h4>${li(d.intonation, t => `<li>${esc(t.stress || t.sentence)} <button type="button" class="btn btn-sm" data-en="${esc(t.sentence)}">듣기</button><br><span class="small muted">${esc(t.tip_ko)}</span></li>`)}
    <p class="small muted" style="margin:10px 0 0">구독 회원은 실제 녹음을 듣고 단어별 발음·억양 점수를 받아요.</p>
  </div>`;
}

/* 가입하면 내 기록으로 옮겨지도록 이 브라우저에 잠시 보관 */
function saveTrialReport(d) {
  const t = topicOf(pref.topic);
  try {
    const list = JSON.parse(localStorage.getItem('erun_trial_reports') || '[]');
    list.push({ date: new Date().toISOString().slice(0, 10), topic: `${t.cat} · ${t.title}`, job: t.needsJob ? pref.job : '', report: d });
    localStorage.setItem('erun_trial_reports', JSON.stringify(list.slice(-5)));
    state.saved = true;
  } catch { /* ignore */ }
}

function showCta() {
  const side = $('.side');
  if (!side) return;
  side.insertAdjacentHTML('afterbegin', `
    <div class="card cta-card">
      <h3 style="font-size:17px;margin:0 0 6px">방금 나눈 대화 리포트를 저장하려면 지금 바로 회원가입하세요</h3>
      <p class="small muted" style="margin:0 0 12px">${state.saved ? '가입하면 이 리포트가 내 학습 기록에 그대로 옮겨져요. ' : ''}회원은 실시간 음성 대화 15분, 녹음 기반 발음 채점, 내 직업 맞춤 챕터를 이용할 수 있어요.</p>
      <div class="btn-row" style="flex-direction:column">
        <a class="btn btn-primary btn-lg" href="signup.html?from=trial">회원가입하고 리포트 저장</a>
        <a class="btn" href="pricing.html">요금제 보기</a>
      </div>
    </div>`);
}

if (new URLSearchParams(location.search).get('start') === '1' && pref.topic) start();
else setupView();
