/* Erun's English Coaching (상용) — 앱 로직 (Vanilla JS)
 * 대화·교정·퀴즈·발음 평가: Google Gemini — Firebase AI Logic 경유 (브라우저에 API 키 없음)
 * 로그인·구독·세션 횟수: Firebase Auth + Cloud Functions
 * 듣기/말하기: 브라우저 음성 인식(Web Speech API, en-US) + 음성 합성(en-US)
 * 저장: 이 브라우저의 localStorage
 */
'use strict';

/* ───────────────────────── 저장소 ───────────────────────── */
const STORE_KEY = 'erun_ec_v1';
const DEFAULT_SETTINGS = {
  textModel: (window.APP_CONFIG || {}).models?.text || 'gemini-3.8-flash',
  liteModel: (window.APP_CONFIG || {}).models?.lite || 'gemini-3.5-flash-lite',
  voiceURI: '',
  rate: 0.95,
  level: 'beginner',
  convMin: 15, fixMin: 10, quizMin: 5,
  profile: ''
};
// 예전 버전을 쓰던 사용자(회계사)의 프로필 — 업데이트할 때 한 번만 옮겨 저장
const LEGACY_PROFILE = '회계감사, 전산감사(IT 감사·ITGC), 품질관리를 하는 한국인 회계사(CPA)';

const DB = {
  data: null,
  load() {
    const raw = localStorage.getItem(STORE_KEY);
    this.existed = raw !== null; // 이 브라우저에서 예전에 쓴 적이 있는지
    try { this.data = JSON.parse(raw) || {}; } catch { this.data = {}; }
    this.data.settings = Object.assign({}, DEFAULT_SETTINGS, this.data.settings || {});
    // 모델은 운영자 설정(config.js)을 항상 따름
    this.data.settings.textModel = DEFAULT_SETTINGS.textModel;
    this.data.settings.liteModel = DEFAULT_SETTINGS.liteModel;
    delete this.data.settings.apiKey;
    this.data.sessions = this.data.sessions || [];
    this.data.meta = this.data.meta || {};
    return this.data;
  },
  save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(this.data)); }
    catch (e) { toast('브라우저 저장 공간에 저장하지 못했어요: ' + e.message); }
  },
  get settings() { return this.data.settings; },
  get sessions() { return this.data.sessions; }
};
DB.load();

/* ───────────────────────── 유틸 ───────────────────────── */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Number(n) || 0));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, '0');
const fmtTime = s => `${pad(Math.floor(Math.max(0, s) / 60))}:${pad(Math.max(0, s) % 60)}`;
const levelOf = id => LEVELS.find(l => l.id === id);
const catOf = id => CATEGORIES.find(c => c.id === id);
const chapterOf = id => CHAPTERS.find(c => c.id === id);
const fmtDate = iso => { const d = new Date(iso); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
const fmtClock = d => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

/* ───────────────────────── 학습자 프로필(직업·업무 분야) ───────────────────────── */
const profileText = () => (DB.settings.profile || '').trim();
// 맞춤 챕터 종류: 'work'(직장인) 또는 'academic'(대학생)
const bizKind = () => (hasBizRaw() && DB.data.bizCustom.kind) || 'work';
function hasBizRaw() { return !!(profileText() && DB.data.bizCustom && DB.data.bizCustom.profile === profileText()); }
const isAcademic = () => hasBizRaw() && bizKind() === 'academic';
const learnerDesc = () => !profileText() ? 'a Korean adult learner'
  : isAcademic() ? `a Korean university student (adult). Details written by the learner, may be in Korean: ${profileText()}`
  : `a Korean professional. Job / field (written by the learner, may be in Korean): ${profileText()}`;
// 지금 프로필로 만든 Business 챕터가 있는지
const hasBiz = () => hasBizRaw();
const bizVer = () => hasBiz() ? DB.data.bizCustom.ver : -1;

function applyProfile() {
  const custom = hasBiz() ? DB.data.bizCustom : null;
  CHAPTERS.filter(c => c.category === 'business').forEach(c => {
    const row = custom ? custom.rows[c.number - 1] : null;
    c.title = row ? row[['beginner', 'intermediate', 'advanced'].indexOf(c.level)] : `Chapter ${c.number}`;
    c.area = row ? row[3] : '';
    c.locked = !row;
  });
  const bc = catOf('business');
  const academic = custom && custom.kind === 'academic';
  bc.name = academic ? 'Academic English' : 'Business English';
  bc.ko = academic ? '학업' : '비즈니스';
  bc.dsc = custom
    ? `${academic ? '내 전공 맞춤' : '내 업무 맞춤'}: ${profileText()}`
    : '설정에서 내 직업·업무 분야를 입력하면 맞춤 챕터 20개가 만들어져요';
}

/* 이용권이 특정 과정만 허용하면 그 과정 id (면접 7일 패스 → 'interview') */
function onlyCategory() {
  const sub = ACCOUNT.me && ACCOUNT.me.subscription;
  const p = sub && (window.APP_CONFIG.plans || []).find(x => x.id === sub.plan);
  return (p && p.onlyCategory) || null;
}
function passLockedHtml() {
  return `<h2 id="modal-title" style="font-size:22px">면접 7일 패스 전용</h2>
    <p class="notice" style="margin-top:14px">면접 7일 패스로는 <strong>Job Interview 과정 60개 대화</strong>만 이용할 수 있어요. 다른 과정은 월 요금제에서 열려요.</p>
    <div class="btn-row" style="margin-top:14px"><a class="btn btn-primary" href="pricing.html">요금제 보기</a><button type="button" class="btn" data-close>닫기</button></div>`;
}
function bizLockedHtml() {
  return `<h2 id="modal-title" style="font-size:22px">Business · Academic English</h2>
    <p class="notice" style="margin-top:14px">이 과정은 내 직업(대학생이면 전공)에 맞춰 만들어져요. 설정 › 내 직업·업무 분야에 하는 일을 적고 <strong>저장하고 Business 챕터 만들기</strong>를 눌러 주세요.</p>
    <div class="btn-row" style="margin-top:14px"><a class="btn btn-primary" href="#/settings" data-close>설정으로</a><button type="button" class="btn" data-close>닫기</button></div>`;
}

/* 초·중·고등학생인지 단어로 먼저 검사 (Gemini 판단과 별도로 항상 적용) */
function looksUnder18(text) {
  const t = String(text).toLowerCase().replace(/\s+/g, ' ');
  // 교사·학부모·강사처럼 학생을 가르치거나 돌보는 어른은 제외
  if (/(교사|선생|교직|학부모|부모|엄마|아빠|강사|과외|튜터|teacher|parent|tutor|instructor|mom|dad)/.test(t)) return false;
  const patterns = [
    /초등학생|중학생|고등학생|초딩|중딩|고딩|예비\s?중|예비\s?고/,
    /(초등|중|고등)학교\s?[1-6]\s?학년/,
    /(초|중|고)\s?[1-6](학년)?(\s|,|$|이|생)/,
    /(초|중|고)등\s?[1-6]/,
    /elementary (school )?student|middle school(er| student)|high school(er| student)|junior high|(\d{1,2})(th|st|nd|rd) grader|grade \d{1,2} student|freshman in high school|\bteen(?:ager)?s?\b|\bteenaged?\b/
  ];
  return patterns.some(re => re.test(t)) || ageUnder18(t);
}

/* 나이를 적은 경우: 0~17세(살)이면 차단. 예) 14살, 만 14세, 열네 살, 14 years old, age 14 */
function ageUnder18(t) {
  // 17세기(century), 2세 경영인, 세대 같은 말은 나이가 아님
  const s = t.replace(/\d+\s?세기|\d+\s?세\s?경영|\d+\s?세대/g, ' ');
  const nums = [];
  let m;
  const reKo = /(?:만\s?)?(\d{1,3})\s?(?:살|세)(?!트|기|대|금)/g;              // 14살, 만 14세
  while ((m = reKo.exec(s))) nums.push(+m[1]);
  const reEn = /\b(\d{1,3})[\s-]?(?:years?|yrs?)[\s-]?old\b|\b(\d{1,3})\s?(?:y\/o|yo)\b|\bage[ds]?\s?:?\s?(\d{1,3})\b|\bi'?\s?a?m\s(\d{1,3})\b(?!\s?(?:years? (?:of|in)|yrs? of|months?|weeks?|days?|hours?|%))/g;
  while ((m = reEn.exec(s))) nums.push(+(m[1] || m[2] || m[3] || m[4]));
  // 순우리말 나이: 한 살 ~ 열일곱 살
  const native = { '한': 1, '두': 2, '세': 3, '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9, '열': 10, '열한': 11, '열두': 12, '열세': 13, '열네': 14, '열다섯': 15, '열여섯': 16, '열일곱': 17 };
  const reNat = /(열한|열두|열세|열네|열다섯|열여섯|열일곱|다섯|여섯|일곱|여덟|아홉|한|두|세|네|열)\s?살(?!림|균|충|생|코|처분|사)/g;
  while ((m = reNat.exec(s))) nums.push(native[m[1]]);
  // 영어로 쓴 나이: zero ~ seventeen years old
  const words = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen'];
  const reW = new RegExp(`\\b(${words.join('|')})[\\s-]?(?:years?[\\s-]?old|y\\/o)\\b|\\bi'?\\s?a?m\\s(${words.join('|')})\\b`, 'g');
  while ((m = reW.exec(s))) nums.push(words.indexOf(m[1] || m[2]));
  if (/미성년|under\s?18|minor\b/.test(s)) return true;
  return nums.some(n => n >= 0 && n <= 17);
}

async function buildBizChapters() {
  if (!profileText()) throw new Error('직업이나 업무 분야를 먼저 적어 주세요.');
  if (looksUnder18(profileText())) throw new Error('이 앱은 만 18세 이상만 쓸 수 있어요. 초·중·고등학생용 과정은 제공하지 않아요.');
  // 1) 입력 내용이 직장인인지, 대학생인지, 18세 미만 학생인지 판단
  const k = await gemini({
    model: DB.settings.liteModel, json: true, temperature: 0,
    contents: [userMsg(
`Classify this learner description (may be in Korean): "${profileText()}"
Return JSON only: {"type":"worker" | "university_student" | "under_18_student", "major":"major in English if a university student, else empty"}
university_student includes college, graduate school and community college students. under_18_student means elementary, middle or high school students, or anyone whose stated age is 0-17 (for example "14살", "만 15세", "16 years old"). Teachers, tutors and parents of students are "worker".`)]
  });
  const type = String(k.type || 'worker');
  if (type === 'under_18_student') throw new Error('이 앱은 만 18세 이상만 쓸 수 있어요. 초·중·고등학생용 과정은 제공하지 않아요.');
  const academic = type === 'university_student';
  const plan = academic
    ? `Design 20 Academic English speaking chapters for this university student.
Learner: a Korean university student (adult). Details (may be in Korean): ${profileText()}${k.major ? `. Major: ${k.major}` : ''}
The chapters must be realistic situations at an American university, spoken in English, tailored to this major.
Cover, in this order: introducing yourself in class (1), group-project video meetings on Zoom or Teams from scheduling to wrap-up (2-5), asking a teammate to do something by chat or email and checking it was done (6-7), office hours with a professor (8), emailing a professor or TA (9), the core academic work of this major such as lectures, labs, seminars, readings, papers and data (10-16, the most major-specific part), academic integrity, peer review and feedback (17-18), presenting a final project (19), an internship or job interview related to this major (20).`
    : `Design 20 Business English speaking chapters for this learner.
Learner: ${learnerDesc()}
The chapters must be realistic, everyday situations of THIS job in an American or global workplace, spoken in English.
Cover, in this order: introductions (1), video meetings on Teams or Zoom from invite to wrap-up (2-5), asking a coworker to do something by email or chat and checking it was done (6-7), reporting to a manager (8), requests to clients, customers or other teams (9), the core tasks of this job (10-16, the most job-specific part), quality, compliance or review (17-18), presenting results (19), helping or managing a team member (20).`;
  // 2) 챕터 20개 만들기
  const r = await gemini({
    model: DB.settings.textModel, json: true, temperature: 0.7, timeoutMs: 60000,
    contents: [userMsg(
`${plan}
For each chapter write three titles on the same theme: Beginner (CEFR A2, simple), Intermediate (B1-B2), Advanced (C1, harder situation). Each title max 10 words, in English.
Also give a short Korean label for the area (2-6 Korean characters).
Return JSON only: {"chapters":[{"area_ko":"","beginner":"","intermediate":"","advanced":""}]} with exactly 20 items.`)]
  });
  const rows = (r.chapters || []).slice(0, 20).map(c => [c.beginner, c.intermediate, c.advanced, c.area_ko].map(x => String(x || '').trim()));
  if (rows.length < 20 || rows.some(x => !x[0] || !x[1] || !x[2])) throw new Error('챕터를 20개 다 만들지 못했어요. 다시 눌러 주세요.');
  DB.data.bizCounter = (DB.data.bizCounter || 0) + 1;
  DB.data.bizCustom = { profile: profileText(), kind: academic ? 'academic' : 'work', rows, ver: DB.data.bizCounter, createdAt: new Date().toISOString() };
  // 프로필이 바뀌면 챕터 자료를 다시 만들도록 캐시를 지움
  DB.data.meta = {};
  DB.save();
  applyProfile();
  return academic;
}

function bestScore(chapterId) {
  const isBiz = /-business-/.test(chapterId);
  const s = DB.sessions.filter(x => x.chapterId === chapterId && (!isBiz || (x.biz || 0) === bizVer()));
  return s.length ? Math.max(...s.map(x => x.total)) : null;
}

/* ───────────────────────── Gemini ───────────────────────── */
class QuotaError extends Error {}

/* 서버가 바쁠 때(503·500) 잠깐 기다렸다가 자동으로 다시 시도하고,
 * 그래도 안 되면 다른 모델로 한 번 더 시도 */
class BusyError extends Error {}
const busyUntil = {}; // 바빴던 모델은 5분 동안 건너뜀
let onGeminiWait = null; // 재시도 중임을 화면에 알리는 함수
async function gemini(opts) {
  const waits = [1000, 2500];
  const tryModel = async model => {
    for (let i = 0; ; i++) {
      try { return await geminiOnce({ ...opts, model }); }
      catch (e) {
        if (!(e instanceof BusyError) || e.timeout || i >= waits.length) throw e;
        onGeminiWait && onGeminiWait(`서버가 바빠서 다시 시도 중 (${i + 2}/${waits.length + 1})`);
        await sleep(waits[i]);
      }
    }
  };
  const backup = opts.model === DB.settings.textModel ? DB.settings.liteModel : DB.settings.textModel;
  const canBackup = backup && backup !== opts.model;
  // 최근에 바빴던 모델이면 바로 대체 모델부터
  if (canBackup && (busyUntil[opts.model] || 0) > Date.now()) {
    try { return await tryModel(backup); } catch { /* 원래 모델로 다시 */ }
  }
  try { return await tryModel(opts.model); }
  catch (e) {
    if (e instanceof BusyError && canBackup) {
      busyUntil[opts.model] = Date.now() + 5 * 60 * 1000;
      onGeminiWait && onGeminiWait(`${backup}로 바꿔서 시도 중`);
      try { return await tryModel(backup); } catch { /* 아래에서 원래 오류를 알림 */ }
    }
    throw e;
  }
}

/* 연결 테스트용: 지정한 모델만, 바쁘면 몇 번 재시도(다른 모델로 바꾸지 않음) */
async function geminiOnceRetry(model) {
  const waits = [1500, 4000];
  for (let i = 0; ; i++) {
    try { return await geminiOnce({ model, contents: [userMsg('Reply with exactly: OK')], temperature: 0 }); }
    catch (e) { if (!(e instanceof BusyError) || i >= waits.length) throw e; await sleep(waits[i]); }
  }
}

async function geminiOnce({ model, contents, system, json = false, temperature = 0.7, timeoutMs = 25000, search = false }) {
  await fbReady();
  let r;
  try {
    r = await window.FB.generate({ model, contents, system, json, temperature, timeoutMs, search });
  } catch (e) {
    if (e.timeout) throw Object.assign(new BusyError(`AI가 ${Math.round(timeoutMs / 1000)}초 안에 답하지 않았어요. 잠시 뒤 다시 시도해 주세요.`), { timeout: true });
    if (e.status === 429) throw new QuotaError('요청이 너무 많아요. 1분쯤 뒤에 다시 시도해 주세요. (공정 사용 정책의 분당 한도)');
    if ([500, 502, 503, 504].includes(e.status)) throw new BusyError('지금 AI 서버가 바빠요. 1~2분 뒤 다시 시도해 주세요.');
    if (e.status === 401 || e.status === 403) throw new Error('로그인이 만료됐거나 허용되지 않은 접속이에요. 새로고침 후 다시 로그인해 주세요.');
    throw new Error('AI 요청에 실패했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.');
  }
  const text = r.text;
  if (!text) throw new Error('AI가 빈 답을 보냈어요. 다시 시도해 주세요.');
  if (search) {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    let parsed;
    try { parsed = JSON.parse(text.slice(a, b + 1)); }
    catch { throw new Error('뉴스 검색 결과를 해석하지 못했어요. 다시 시도해 주세요.'); }
    return { data: parsed, grounding: r.grounding };
  }
  if (!json) return text;
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new Error('AI 응답을 해석하지 못했어요. 다시 시도해 주세요.');
  }
}

/* Firebase 모듈 준비 대기 */
function fbReady() {
  return new Promise(res => {
    if (window.FB) return window.FB.ready.then(res);
    window.addEventListener('fb-loaded', () => window.FB.ready.then(res), { once: true });
  });
}

/* ───────────────────────── 계정 · 구독 · 세션 횟수 ───────────────────────── */
const ACCOUNT = { me: null, usage: null };
const PLAN_OF = id => ((window.APP_CONFIG || {}).plans || []).find(p => p.id === id);
const fmtYmd = ms => { const d = new Date(ms); return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`; };
function usageLine() {
  const u = ACCOUNT.usage, sub = ACCOUNT.me && ACCOUNT.me.subscription;
  if (!u || !sub) return '';
  return `오늘 남은 세션 <strong>${u.remainingToday}</strong>회 · 이번 이용 기간 남은 세션 <strong>${u.remainingCycle}</strong>회 (~${fmtYmd(sub.periodEnd)})`;
}
async function refreshAccount() {
  ACCOUNT.me = await window.FB.getMyDoc();
  try { ACCOUNT.usage = await window.FB.call('getUsage', {}); } catch { ACCOUNT.usage = null; }
}
/* 로그인·구독 확인. 통과하면 true */
/* 가입 전 무료 체험 리포트를 내 기록으로 옮김 */
function importTrialReports() {
  let list = [];
  try { list = JSON.parse(localStorage.getItem('erun_trial_reports') || '[]'); } catch { /* ignore */ }
  if (!list.length) return;
  DB.data.trialReports = (DB.data.trialReports || []).concat(list).slice(-20);
  DB.save();
  try { localStorage.removeItem('erun_trial_reports'); } catch { /* ignore */ }
  setTimeout(() => toast(`무료 체험 리포트 ${list.length}개를 내 기록에 저장했어요.`, 5000), 800);
}
function trialReportHtml(t) {
  const d = t.report || {};
  const li = (arr, f) => (arr || []).length ? `<ul>${arr.map(f).join('')}</ul>` : '<p class="muted small" style="margin:0">해당 없음</p>';
  return `<p class="muted small" style="margin:0 0 6px">${esc(t.date || '')} · ${esc(t.topic || '')}</p>
    <p style="margin:0 0 8px">${esc(d.overall_ko || '')}</p>
    <h4 style="margin:10px 0 4px">Grammar</h4>${li(d.grammar, g => `<li>${esc(g.original)} → <strong>${esc(g.corrected)}</strong> <span class="small muted">${esc(g.reason_ko)}</span></li>`)}
    <h4 style="margin:10px 0 4px">Vocabulary</h4>${li(d.vocabulary, v => `<li><strong>${esc(v.expression)}</strong> — ${esc(v.meaning_ko)}</li>`)}
    <h4 style="margin:10px 0 4px">Pronunciation</h4>${li(d.pronunciation, x => `<li><strong>${esc(x.word)}</strong> ${esc(x.ipa)} <span class="small muted">${esc(x.tip_ko)}</span></li>`)}
    <h4 style="margin:10px 0 4px">Intonation</h4>${li(d.intonation, x => `<li>${esc(x.stress || x.sentence)} <span class="small muted">${esc(x.tip_ko)}</span></li>`)}`;
}
function openTrialReports() {
  const list = (DB.data.trialReports || []).slice().reverse();
  openModal(`<h2 id="modal-title" style="font-size:20px">무료 체험 리포트</h2>${list.map(t => `<div class="card" style="box-shadow:none;margin-top:12px">${trialReportHtml(t)}</div>`).join('')}`);
}

async function gate() {
  const v = $('#view');
  v.innerHTML = '<div class="card" style="margin-top:20px"><span class="spinner"></span> 계정을 확인하는 중…</div>';
  await fbReady();
  if (!window.FB.configured) {
    v.innerHTML = '<div class="card notice" style="margin-top:20px">서비스 준비 중이에요. 잠시 뒤 다시 와 주세요.</div>';
    return false;
  }
  const u = window.FB.user;
  if (!u || u.isAnonymous) { location.replace('signup.html?mode=login'); return false; }
  await refreshAccount();
  if (!ACCOUNT.me || !ACCOUNT.me.ageVerified) { location.replace('signup.html'); return false; }
  const st = ACCOUNT.me.subscription && ACCOUNT.me.subscription.status;
  if (st !== 'active' && st !== 'past_due') { location.replace('pricing.html?checkout=1'); return false; }
  importTrialReports();
  return true;
}
const userMsg = text => ({ role: 'user', parts: [{ text }] });

/* ───────────────────────── 음성: 듣기/말하기/녹음 ───────────────────────── */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

let voices = [];
function loadVoices() {
  voices = (window.speechSynthesis?.getVoices() || []).filter(v => /^en[-_]US/i.test(v.lang));
}
if ('speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.onvoiceschanged = () => {
    const before = voices.length;
    loadVoices();
    if (!before && voices.length && location.hash.startsWith('#/settings')) viewSettings($('#view'));
  };
}
function pickVoice() {
  const want = DB.settings.voiceURI;
  return voices.find(v => v.voiceURI === want)
    || voices.find(v => /Google US English/i.test(v.name))
    || voices.find(v => /Aria|Jenny|Guy|Natural/i.test(v.name))
    || voices[0] || null;
}
function speak(text) {
  return new Promise(resolve => {
    if (!('speechSynthesis' in window) || !text) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    const v = pickVoice(); if (v) u.voice = v;
    u.rate = Number(DB.settings.rate) || 1;
    u.onend = u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}
const stopSpeaking = () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); };

class Listener {
  constructor() { this.active = false; }
  start(onInterim) {
    if (!SR) throw new Error('이 브라우저는 음성 인식을 지원하지 않아요. Chrome 또는 Edge를 써주세요.');
    stopSpeaking();
    this.final = ''; this.error = null; this.active = true;
    const r = new SR();
    r.lang = 'en-US'; r.interimResults = true; r.continuous = true; r.maxAlternatives = 1;
    r.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) this.final += t + ' '; else interim += t;
      }
      onInterim && onInterim((this.final + interim).trim());
    };
    r.onerror = e => { this.error = e.error; };
    this.done = new Promise(res => { r.onend = () => { this.active = false; res(this.final.trim()); }; });
    this.r = r;
    r.start();
    return this.done;
  }
  stop() { if (this.r && this.active) this.r.stop(); return this.done || Promise.resolve(''); }
  abort() { if (this.r) { try { this.r.abort(); } catch { /* ignore */ } } this.active = false; }
}

class Recorder {
  async start() {
    stopSpeaking();
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];
    this.rec = new MediaRecorder(this.stream);
    this.rec.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
    this.stopped = new Promise(res => { this.rec.onstop = res; });
    this.rec.start();
  }
  async stop() {
    if (!this.rec) return null;
    this.rec.stop();
    await this.stopped;
    this.stream.getTracks().forEach(t => t.stop());
    const blob = new Blob(this.chunks, { type: this.rec.mimeType || 'audio/webm' });
    this.lastBlob = blob; // 원본 녹음 (내려받기용)
    return blobToWavBase64(blob);
  }
}

/* 녹음(webm)을 16 kHz 모노 WAV로 바꿔 base64로 — Gemini 오디오 입력용 */
async function blobToWavBase64(blob) {
  const ab = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const decoded = await ctx.decodeAudioData(ab);
  ctx.close();
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = decoded; src.connect(off.destination); src.start();
  const out = await off.startRendering();
  const pcm = out.getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { base64: btoa(bin), seconds: decoded.duration };
}

/* ───────────────────────── 타이머 ───────────────────────── */
class Countdown {
  constructor(sec, onTick, onEnd) { this.left = sec; this.onTick = onTick; this.onEnd = onEnd; this.paused = false; }
  start() {
    this.onTick(this.left);
    this.id = setInterval(() => {
      if (this.paused) return;
      this.left--; this.onTick(this.left);
      if (this.left <= 0) { this.stop(); this.onEnd && this.onEnd(); }
    }, 1000);
  }
  toggle() { this.paused = !this.paused; return this.paused; }
  stop() { clearInterval(this.id); }
}

/* ───────────────────────── 모달 ───────────────────────── */
function openModal(html) {
  $('#modal-body').innerHTML = html;
  $('#modal').hidden = false;
  document.body.style.overflow = 'hidden';
  const f = $('#modal-body button, #modal-body a'); if (f) f.focus();
}
function closeModal() {
  $('#modal').hidden = true;
  document.body.style.overflow = '';
  stopSpeaking();
}
document.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

/* ───────────────────────── 라우터 ───────────────────────── */
let S = null; // 진행 중인 세션
const routes = { home: viewHome, learn: viewLearn, score: viewScore, settings: viewSettings, session: viewSession, result: viewResult };

/* ───────────────────────── 내 목소리 녹음 (즉시 내려받기 전용, 서버에 보관 안 함) ───────────────────────── */
let LAST_REC = null; // { recordId, files: [{ name, blob }], downloaded: Set }
function recAdd(name, blob) {
  if (!S || !blob || !blob.size) return;
  S.recFiles = S.recFiles || [];
  S.recFiles.push({ name, blob });
}
const recExt = blob => /ogg/.test(blob.type) ? 'ogg' : /mp4|aac/.test(blob.type) ? 'm4a' : 'webm';
async function convRecStart() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream);
    const chunks = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise(res => { rec.onstop = res; });
    rec.start(1000);
    S.convRec = { stream, rec, chunks, stopped };
  } catch { /* 녹음을 못 해도 세션은 계속 */ }
}
async function convRecStop() {
  const c = S && S.convRec; if (!c) return;
  S.convRec = null;
  try { if (c.rec.state !== 'inactive') c.rec.stop(); await c.stopped; } catch { /* ignore */ }
  c.stream.getTracks().forEach(t => t.stop());
  const blob = new Blob(c.chunks, { type: c.rec.mimeType || 'audio/webm' });
  recAdd(`erun_대화녹음_${kstStamp()}.${recExt(blob)}`, blob);
}
const kstStamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`; };
function recDownload(f) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f.blob); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
window.addEventListener('beforeunload', e => {
  if (LAST_REC && LAST_REC.downloaded.size < LAST_REC.files.length) { e.preventDefault(); e.returnValue = ''; }
});

function navigate() {
  const route = (location.hash.replace(/^#\//, '') || 'home').split('/')[0];
  // 받지 않은 녹음이 있으면 경고 (떠나면 다시 받을 수 없음)
  if (LAST_REC && route !== 'result' && LAST_REC.downloaded.size < LAST_REC.files.length) {
    if (!confirm('아직 내려받지 않은 녹음이 있어요.\n이 화면을 떠나면 녹음은 삭제되어 다시 받을 수 없어요. 그래도 떠날까요?')) {
      history.replaceState(null, '', '#/result/' + LAST_REC.recordId);
      return;
    }
    LAST_REC = null;
  } else if (LAST_REC && route !== 'result') LAST_REC = null;
  if (S && S.active && route !== 'session' && route !== 'result') {
    if (!confirm('진행 중인 세션을 그만둘까요? 지금까지의 내용은 저장되지 않아요.')) {
      history.replaceState(null, '', '#/session');
      return;
    }
    endSession();
  }
  $$('.main-nav a').forEach(a => a.classList.toggle('active', a.dataset.nav === route));
  const fn = routes[route] || viewHome;
  fn($('#view'));
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { if (ACCOUNT.me) navigate(); });

/* ───────────────────────── 오늘의 뉴스 (Gemini + Google 검색) ───────────────────────── */
// 우선 언론사(사용자 지정). 같은 기사면 정치적으로 중립에 가까운 곳을 고르도록 Gemini에 지시
const NEWS_OUTLETS = [
  { name: 'PBS News', domains: ['pbs.org'] },
  { name: 'ABC News', domains: ['abcnews.go.com', 'abcnews.com', 'abc.com'] },
  { name: 'NBC News', domains: ['nbcnews.com'] },
  { name: 'CBS News', domains: ['cbsnews.com'] },
  { name: 'CNN', domains: ['cnn.com'] },
  { name: 'The New York Times', domains: ['nytimes.com'] },
  { name: 'The Washington Post', domains: ['washingtonpost.com'] },
  { name: 'The Wall Street Journal', domains: ['wsj.com'] },
  { name: 'USA Today', domains: ['usatoday.com'] },
  { name: 'AP News', domains: ['apnews.com'] },
  { name: 'Reuters', domains: ['reuters.com'] },
  { name: 'NPR', domains: ['npr.org'] },
  { name: 'Bloomberg', domains: ['bloomberg.com'] }
];
const NEWS_BACKUP = []; // 보조 언론사 없음 — 모두 1순위
const localDay = iso => { const d = new Date(iso); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const newsToday = () => (DB.data.news && DB.data.news.date === todayKey() && DB.data.news.items.length) ? DB.data.news : null;
let newsLoading = null;
const SHORT_OUTLET = { 'The New York Times': 'NYT', 'The Washington Post': 'WaPo', 'The Wall Street Journal': 'WSJ', 'USA Today': 'USA Today', 'PBS News': 'PBS', 'ABC News': 'ABC', 'NBC News': 'NBC', 'CBS News': 'CBS', 'AP News': 'AP' };
const shortOutlet = o => SHORT_OUTLET[o] || o;

function applyNews() {
  const n = newsToday();
  CHAPTERS.filter(c => c.news).forEach(c => {
    const it = n ? n.items[c.number - 1] : null;
    c.newsItem = it || null;
    c.title = it ? it.headline : `Today's News #${c.number}`;
  });
}

function linkFor(outlet, chunks) {
  const all = [...NEWS_OUTLETS, ...NEWS_BACKUP];
  const o = all.find(x => x.name.toLowerCase() === String(outlet).toLowerCase())
    || all.find(x => String(outlet).toLowerCase().includes(x.name.toLowerCase().replace(/^the /, '').split(' ')[0]));
  if (!o) return null;
  const hit = (chunks || []).find(c => c.web && o.domains.some(d => (c.web.title || '').toLowerCase().includes(d) || (c.web.uri || '').toLowerCase().includes(d)));
  return hit ? hit.web.uri : null;
}

async function loadNews(force = false) {
  if (!force && newsToday()) return newsToday();
  if (newsLoading) return newsLoading;
  newsLoading = (async () => {
    const r = await gemini({
      model: DB.settings.textModel, search: true, temperature: 1, timeoutMs: 90000,
      contents: [userMsg(
`Use Google Search to find the 3 most important news stories for American readers published in the last 24 hours. Today is ${todayKey()} (Korea time).
Source rules:
1. Take stories from these outlets: ${NEWS_OUTLETS.map(o => o.name).join(', ')}. Only if fewer than 3 stories can be found from them, you may use another major U.S. or international news organization.
2. When several outlets cover the same story, list that story once, credited to the outlet that independent media-bias ratings (for example AllSides and Ad Fontes Media) place closest to the political center. Do not use opinion columns, editorials or analysis pieces; use straight news reports.
Topics: include at least 1 story on the economy, business or markets; for the others pick different topics (politics/policy, world, technology, health/science, culture/sports). Avoid stories centered on graphic violence.
Write every headline and summary in your own words. Do not copy sentences from the articles. Keep the summaries factual and balanced.
Return only JSON, no other text:
{"items":[{"headline":"short headline in your own words (max 12 words)","outlet":"outlet name exactly as written above","topic":"Economy|Business|Politics|World|Technology|Health|Science|Culture|Sports","summary":"3-4 plain factual sentences in your own words","key_words":[{"en":"useful English word or phrase from the story","ko":"its Korean meaning as used in this story (one short meaning)"}] (exactly 5),"published":"YYYY-MM-DD"}]}
Order the items by importance.`)]
    });
    const chunks = r.grounding?.groundingChunks || [];
    const items = (r.data.items || []).slice(0, 3).map(it => ({
      headline: String(it.headline || '').trim(),
      outlet: String(it.outlet || '').trim(),
      topic: String(it.topic || '').trim(),
      summary: String(it.summary || '').trim(),
      key_words: (it.key_words || []).slice(0, 5).map(k => typeof k === 'string' ? { en: k, ko: '' } : { en: String(k.en || ''), ko: String(k.ko || '') }).filter(k => k.en),
      published: String(it.published || ''),
      url: linkFor(it.outlet, chunks)
    })).filter(it => it.headline && it.summary);
    if (!items.length) throw new Error('오늘 뉴스를 찾지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    DB.data.news = {
      date: todayKey(), fetchedAt: new Date().toISOString(), items,
      entryHtml: r.grounding?.searchEntryPoint?.renderedContent || ''
    };
    // 오늘 뉴스가 바뀌면 이전 뉴스 챕터 자료는 지움
    Object.keys(DB.data.meta).filter(k => k.includes('@')).forEach(k => { if (!k.endsWith('@' + todayKey()) || force) delete DB.data.meta[k]; });
    DB.save();
    applyNews();
    // 홈 화면이 열려 있으면 뉴스 칸도 새로 그림
    const box = $('#news-box');
    if (box) { box.innerHTML = newsSectionHtml(); bindCommon(box); bindNews(box, () => viewHome($('#view'))); }
    return DB.data.news;
  })();
  try { return await newsLoading; } finally { newsLoading = null; }
}

// Google 검색 기능을 쓸 때 함께 보여줘야 하는 '검색 제안' 영역
function entryFrame() {
  const n = newsToday();
  if (!n || !n.entryHtml) return '';
  const doc = `<base target="_blank"><style>body{margin:0}</style>${n.entryHtml}`;
  return `<iframe class="g-entry" title="Google 검색 제안" sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${esc(doc)}"></iframe>`;
}

function newsSectionHtml() {
  const n = newsToday();
  if (!n) {
    return `<div class="card">
      <p style="margin:0 0 12px">PBS, ABC, NBC, CBS, CNN, 뉴욕타임스, 워싱턴포스트, 월스트리트저널, USA투데이, AP, 로이터, NPR, 블룸버그 기사를 우선으로, Gemini가 Google 검색으로 오늘의 주요 뉴스 3개를 골라요. 같은 기사는 정치적으로 중립에 가까운 언론사 것을 써요.</p>
      <div class="btn-row"><button type="button" class="btn btn-primary" id="news-load">오늘 뉴스 불러오기</button></div>
      <p class="small muted" style="margin:10px 0 0">하루 한 번 검색하고 저장해 둬요. 1분쯤 걸릴 수 있어요.</p>
    </div>`;
  }
  const lv = DB.settings.level;
  const fetched = new Date(n.fetchedAt);
  return `<div class="grid-3">${n.items.slice(0, 3).map((it, i) => `
      <button type="button" class="card c-card" data-preview="${lv}-small-${i + 1}">
        <span class="c-top"><span class="c-ko">${esc(it.outlet)}</span><span class="tag hot">${esc(it.topic || 'NEWS')}</span></span>
        <span class="c-name" style="font-size:17px">${esc(it.headline)}</span>
        <span class="c-dsc">${esc(it.summary.split('. ')[0])}.</span>
      </button>`).join('')}</div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap">
      <span class="small muted">Google 검색으로 찾은 뉴스 · ${fmtClock(fetched).slice(0, 5)} 기준 · Small Talk 1~3번에서도 열 수 있어요</span>
      <button type="button" class="btn btn-sm" id="news-refresh">다시 불러오기</button>
    </div>
    ${entryFrame()}`;
}

function bindNews(root, after) {
  const go = async (btn, force) => {
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> 뉴스를 검색하는 중…';
    try { await loadNews(force); toast('오늘 뉴스를 불러왔어요.'); }
    catch (e) { toast(e.message, 6000); }
    after();
  };
  const l = $('#news-load', root); if (l) l.addEventListener('click', () => go(l, false));
  const r = $('#news-refresh', root); if (r) r.addEventListener('click', () => go(r, true));
}

/* ───────────────────────── 홈 ───────────────────────── */
function recommendChapter() {
  const last = DB.sessions[DB.sessions.length - 1];
  const level = last ? last.level : DB.settings.level;
  const only = onlyCategory();
  const cat = only || (last ? last.category : 'daily');
  const order = only ? [only] : [cat, ...CATEGORIES.map(c => c.id).filter(c => c !== cat)];
  for (const c of order) {
    const ch = CHAPTERS.find(x => x.level === level && x.category === c && !x.news && !x.locked && bestScore(x.id) === null);
    if (ch) return ch;
  }
  return CHAPTERS.find(x => x.level === level && !x.news && !x.locked && (!only || x.category === only));
}

function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }

function viewHome(root) {
  const rec = recommendChapter();
  const last = DB.sessions[DB.sessions.length - 1];
  const last7 = DB.sessions.slice(-7).map(s => s.total);
  const days = new Set(DB.sessions.map(s => s.date.slice(0, 10))).size;
  const lv = levelOf(rec.level), cat = catOf(rec.category);


  root.innerHTML = `
    ${ACCOUNT.me && ACCOUNT.me.subscription && ACCOUNT.me.subscription.status === 'past_due' ? `<p class="notice" style="margin-bottom:18px">자동결제에 실패했어요. <a href="pricing.html">요금제 화면</a>에서 카드를 다시 등록해 주세요.</p>` : ''}
    ${usageLine() ? `<p class="notice info" style="margin-bottom:18px">${usageLine()}${onlyCategory() ? '<br>면접 7일 패스 · Job Interview 과정 60개 대화를 이용할 수 있어요.' : ''}</p>` : ''}
    ${(DB.data.trialReports || []).length ? `<p class="small" style="margin:-8px 0 18px"><a href="#" id="trial-reports">📄 무료 체험 리포트 ${DB.data.trialReports.length}개 보기</a></p>` : ''}
    ${!hasBiz() ? `<p class="notice info" style="margin-bottom:18px"><a href="#/settings">설정</a>에서 내 직업·업무 분야(대학생이면 전공)를 적으면 Business English 또는 Academic English 20개 챕터가 내 일에 맞게 만들어져요.</p>` : ''}
    ${!SR ? `<p class="notice" style="margin-bottom:18px">이 브라우저는 음성 인식을 지원하지 않아요. <strong>Chrome 또는 Edge</strong>로 열어주세요.</p>` : ''}
    <section class="hero">
      <div class="hero-main">
        <span class="eyebrow">오늘의 추천 챕터 · ${esc(lv.name)} · ${esc(cat.name)}</span>
        <h1>${rec.number}. ${esc(rec.title)}</h1>
        <span class="meta">대화 ${DB.settings.convMin}분 · 교정 ${DB.settings.fixMin}분 · 퀴즈 ${DB.settings.quizMin}분</span>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-lg" data-preview="${rec.id}">30분 학습 시작</button>
          <a class="btn btn-lg" href="#/learn">다른 챕터 고르기</a>
        </div>
      </div>
      <section class="card score-box" aria-labelledby="score-h">
        <div class="head">
          <h2 id="score-h">Score</h2>
          <a href="#/score" class="small">점수 그래프 보기 →</a>
        </div>
        <div class="grid-2" style="gap:10px">
          <div class="stat"><div class="label">지난 세션 점수</div><div class="value">${last ? last.total : '-'}<small>/20</small></div></div>
          <div class="stat"><div class="label">최근 7회 평균</div><div class="value">${last7.length ? avg(last7).toFixed(1) : '-'}<small>/20</small></div></div>
        </div>
        <p class="small muted" style="margin:12px 0 0">학습한 날 ${days}일 · 총 ${DB.sessions.length}회</p>
      </section>
    </section>

    <div class="section-head">
      <div><h2 class="section-title">${esc(levelOf(DB.settings.level).name)} 과정</h2><span class="muted small">카드를 누르면 20개 챕터가 열려요</span></div>
      <a href="#/learn" class="small">레벨 바꾸기 →</a>
    </div>
    <div class="grid-3">${categoryCards(DB.settings.level)}</div>

    <div class="section-head"><h2 class="section-title">오늘의 뉴스 Top 3</h2><span class="muted small">${esc(levelOf(DB.settings.level).name)} 레벨로 열려요</span></div>
    <div id="news-box">${newsSectionHtml()}</div>

    <div class="section-head"><h2 class="section-title">자주 묻는 질문</h2></div>
    <div class="card" style="padding:6px 22px">${faqHtml()}</div>
  `;
  bindCommon(root);
  bindNews(root, () => viewHome(root));
  const tr = $('#trial-reports', root); if (tr) tr.addEventListener('click', e => { e.preventDefault(); openTrialReports(); });
}

function categoryCards(levelId) {
  return CATEGORIES.map(cat => {
    const chs = CHAPTERS.filter(c => c.level === levelId && c.category === cat.id);
    const done = chs.filter(c => bestScore(c.id) !== null).length;
    return `
      <button type="button" class="card c-card" data-course="${levelId}|${cat.id}">
        <span class="c-top"><span class="c-ko">${esc(cat.ko)}</span><span class="tag ${cat.tag}">${cat.tag.toUpperCase()}</span></span>
        <span class="c-name">${esc(cat.name)}</span>
        <span class="c-dsc">${esc(cat.dsc)}</span>
        <span class="progress" aria-hidden="true"><span style="width:${(done / 20) * 100}%"></span></span>
        <span class="c-count">${done}/20 완료</span>
      </button>`;
  }).join('');
}

const FAQ = [
  ['어떻게 진행되나요?', '챕터를 고르면 30분 세션이 시작돼요. ① 대화 15분: 마이크 버튼을 누르고 영어로 말한 뒤 다시 누르면 Erun이 미국식 영어로 답해요. ② 교정 10분: 내가 한 문장의 문법을 고치고, 문장을 읽으면 Gemini가 단어별로 발음을 평가해요. ③ 퀴즈 5분: 대화 퀴즈(10점), 객관식(5점), 주관식(5점).'],
  ['내 대화는 어디로 가나요?', '대화와 발음 녹음은 AI 처리를 위해 Google Gemini(유료 등급)로 보내지고, Google의 AI 학습에는 쓰이지 않아요. 저희 서버에는 대화와 녹음을 저장하지 않으며, 점수와 리포트는 이 기기의 브라우저에만 저장돼요. 그래도 실명, 회사·고객사 이름, 실제 금액은 말하지 마세요.'],
  ['내 목소리 녹음은 어떻게 받나요?', '세션 중 내 목소리(대화 15분, 발음 연습)를 이 기기에서만 녹음해요. 세션을 마치면 결과 화면에서 바로 내려받을 수 있어요. 녹음은 서버에 저장하지 않아서 결과 화면을 떠나거나 새로고침하면 사라지고 다시 받을 수 없어요.'],
  ['세션 횟수는 어떻게 세나요?', '"30분 세션 시작"을 누를 때 1회가 차감돼요. 시작 후 3분 안에 대화 없이 나가면 차감이 취소되고, 같은 세션을 40분 안에 다시 열면 새로 차감하지 않아요. 하루 횟수는 한국 시간 자정에, 기간 횟수는 매달 결제일에 새로 채워져요.'],
  ['결과 리포트는 어떻게 받나요?', '결과 화면에서 리포트를 복사하거나, PDF 또는 텍스트 파일로 저장할 수 있어요.'],
  ['Business English 챕터는 어떻게 만들어지나요?', '설정 › 내 직업·업무 분야에 하는 일을 적고 "저장하고 맞춤 챕터 만들기"를 누르면, Gemini가 그 일에 맞는 20개 챕터(레벨별 3단계)를 만들어 이 브라우저에 저장해요. 대학생이라고 적으면 과정 이름이 Academic English로 바뀌고 전공에 맞는 수업·과제·발표 챕터가 만들어지며, Small Talk 상대도 대학 친구가 돼요. 이 앱은 만 18세 이상만 쓸 수 있어요.'],
  ['오늘의 뉴스는 어떻게 고르나요?', 'Gemini가 Google 검색으로 지난 24시간 기사를 찾아요. PBS, ABC, NBC, CBS, CNN, 뉴욕타임스, 워싱턴포스트, 월스트리트저널, USA투데이, AP, 로이터, NPR, 블룸버그를 우선으로 하고, 부족할 때만 다른 주요 언론사를 써요. 같은 기사는 AllSides·Ad Fontes 같은 언론 성향 평가에서 중립에 가까운 언론사 것을 고르도록 지시해요. 요약은 Gemini가 쓴 글이라 틀릴 수 있으니 중요한 내용은 원문을 확인하세요.'],
  ['학습 기록을 다른 PC나 브라우저로 옮길 수 있나요?', '네. 설정 › 기록 내보내기로 파일을 받은 뒤, 다른 PC나 브라우저에서 설정 › 기록 가져오기를 하면 돼요.'],
];
function faqHtml() {
  return FAQ.map(([q, a], i) => `
    <div class="faq-item">
      <button type="button" class="faq-q" aria-expanded="false" aria-controls="faq-${i}">${esc(q)}</button>
      <div class="faq-a" id="faq-${i}"><div>${esc(a)}</div></div>
    </div>`).join('');
}

function bindCommon(root) {
  $$('[data-course]', root).forEach(b => b.addEventListener('click', () => {
    const [lv, cat] = b.dataset.course.split('|'); openCourse(lv, cat);
  }));
  $$('[data-preview]', root).forEach(b => b.addEventListener('click', () => openPreview(b.dataset.preview)));
  $$('.faq-q', root).forEach(b => b.addEventListener('click', () => {
    const open = b.getAttribute('aria-expanded') !== 'true';
    b.setAttribute('aria-expanded', String(open));
    $('#' + b.getAttribute('aria-controls')).classList.toggle('open', open);
  }));
}

/* ───────────────────────── 학습(레벨·카테고리) ───────────────────────── */
function viewLearn(root) {
  const lv = DB.settings.level;
  root.innerHTML = `
    <h1 class="section-title" style="font-size:26px">학습</h1>
    <p class="muted" style="margin:0 0 18px">레벨을 고르고 카테고리 카드를 누르세요.</p>
    <div class="segment" role="tablist" aria-label="레벨">
      ${LEVELS.map(l => `<button type="button" role="tab" aria-selected="${l.id === lv}" data-level="${l.id}">${l.name}</button>`).join('')}
    </div>
    <p class="muted small" style="margin:10px 0 22px">CEFR ${esc(levelOf(lv).cefr)} · ${esc(levelOf(lv).ko)}</p>
    <div class="grid-3">${categoryCards(lv)}</div>
  `;
  $$('[data-level]', root).forEach(b => b.addEventListener('click', () => {
    DB.settings.level = b.dataset.level; DB.save(); viewLearn(root);
  }));
  bindCommon(root);
}

function openCourse(levelId, catId) {
  if (catId === 'business' && !hasBiz()) { openModal(bizLockedHtml()); return; }
  const cat = catOf(catId), lv = levelOf(levelId);
  const chs = CHAPTERS.filter(c => c.level === levelId && c.category === catId);
  const nextId = (chs.find(c => !c.news && bestScore(c.id) === null) || {}).id;
  openModal(`
    <h2 id="modal-title" style="font-size:22px">${esc(cat.name)}</h2>
    <p class="muted" style="margin:4px 0 0">${esc(lv.name)} (CEFR ${esc(lv.cefr)}) · ${esc(cat.dsc)}</p>
    ${catId === 'small' ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap">
      <span class="small muted">${newsToday() ? `오늘의 뉴스 ${newsToday().items.length}개 · ${fmtClock(new Date(newsToday().fetchedAt)).slice(0, 5)} 기준` : '오늘 뉴스를 아직 불러오지 않았어요. 뉴스 챕터를 누르면 검색해요.'}</span>
      <button type="button" class="btn btn-sm" id="course-news">${newsToday() ? '뉴스 다시 불러오기' : '오늘 뉴스 불러오기'}</button>
    </div>` : ''}
    <ul class="chapter-list">
      ${chs.map(c => {
        const best = bestScore(c.id);
        const todayBest = c.news ? Math.max(-1, ...DB.sessions.filter(x => x.chapterId === c.id && localDay(x.date) === todayKey()).map(x => x.total)) : -1;
        const tag = c.news ? (todayBest >= 0 ? `<span class="tag done">${todayBest}/20</span>` : c.newsItem ? `<span class="tag hot">${esc(shortOutlet(c.newsItem.outlet))}</span>` : '<span class="tag off">NEWS</span>')
          : best !== null ? `<span class="tag done">${best}/20</span>`
          : c.id === nextId ? '<span class="tag next">NEXT</span>' : '';
        return `<li><button type="button" data-ch="${c.id}">
          <span class="n">${c.number}</span>
          <span class="t">${esc(c.title)}${c.area ? `<span class="a">${esc(c.area)}</span>` : ''}${c.newsItem ? `<span class="a">${esc(c.newsItem.topic)}</span>` : ''}</span>${tag}
        </button></li>`;
      }).join('')}
    </ul>
    ${catId === 'small' ? entryFrame() : ''}`);
  $$('#modal-body [data-ch]').forEach(b => b.addEventListener('click', () => openPreview(b.dataset.ch)));
  const cn = $('#course-news');
  if (cn) cn.addEventListener('click', async () => {
    cn.disabled = true; cn.innerHTML = '<span class="spinner"></span> 검색 중…';
    try { await loadNews(!!newsToday()); } catch (e) { toast(e.message, 6000); }
    openCourse(levelId, catId);
  });
}

/* 챕터 자료(상황, 핵심 표현, AI 역할)를 Gemini로 만들고 캐시 */
async function getMeta(ch) {
  if (ch.news) return getNewsMeta(ch);
  if (DB.data.meta[ch.id]) return DB.data.meta[ch.id];
  const lv = levelOf(ch.level), cat = catOf(ch.category);
  const m = await gemini({
    model: DB.settings.liteModel, json: true, temperature: 0.8,
    contents: [userMsg(
`Create material for an American English speaking lesson.
Level: ${lv.name} (CEFR ${lv.cefr}). Category: ${cat.name}. Chapter: "${ch.title}".
Learner: ${learnerDesc()}.
${ch.category === 'interview'
    ? "Make it a realistic English job interview at an American or global company for the learner's target role (based on the learner's job or major; if unknown, a general office role). The AI partner is the interviewer; the learner is the candidate. target_expressions should be useful answer phrases (e.g. for the STAR method)."
    : ch.category === 'business'
    ? (isAcademic()
      ? "Make it a realistic situation at an American university for this student's major (classes, office hours, group projects, emails spoken aloud, as fits the title)."
      : "Make it a realistic workplace situation of the learner's job (video calls, emails or chats spoken aloud, as fits the title), using the real terms of that field.")
    : ch.category === 'small' && isAcademic()
      ? "The AI partner is the learner's college friend or classmate at an American university; set the chat on campus or after class."
      : "Make it a realistic situation in the United States. Do not make it about the learner's job unless the title is about work."}
Return JSON only:
{"scenario_ko":"2 Korean sentences describing the situation and the learner's goal",
 "ai_role":"short English description of the AI partner's role",
 "target_expressions":["5 natural American English expressions for this level"],
 "opening_line":"the AI partner's first line, 1-2 short sentences, ending with a question"}`)]
  });
  const meta = {
    scenario_ko: String(m.scenario_ko || ''),
    ai_role: String(m.ai_role || 'a friendly conversation partner'),
    target_expressions: (m.target_expressions || []).slice(0, 5).map(String),
    opening_line: String(m.opening_line || "Hi! How's it going?")
  };
  DB.data.meta[ch.id] = meta; DB.save();
  return meta;
}

async function getNewsMeta(ch) {
  const key = `${ch.id}@${todayKey()}`;
  if (DB.data.meta[key]) return DB.data.meta[key];
  const it = ch.newsItem;
  const lv = levelOf(ch.level);
  const m = await gemini({
    model: DB.settings.liteModel, json: true, temperature: 0.8,
    contents: [userMsg(
`Create material for an American English small-talk lesson about today's news.
Level: ${lv.name} (CEFR ${lv.cefr}). Learner: ${learnerDesc()}.
News (${it.outlet}, ${it.topic}): ${it.headline}. ${it.summary}
Situation: ${isAcademic() ? 'the learner chats about this news with an American college friend or classmate after class.' : 'the learner chats about this news with an American coworker at the coffee machine.'}
Use only the facts in the news summary. Keep it balanced; no political opinions.
Return JSON only:
{"scenario_ko":"2 Korean sentences: a short Korean summary of the news and the learner's goal in the chat",
 "ai_role":"short English description of the coworker",
 "target_expressions":["5 natural American English expressions for talking about news at this level"],
 "opening_line":"the coworker's first line, 1-2 short sentences, mentioning the news and ending with a question"}`)]
  });
  const meta = {
    scenario_ko: String(m.scenario_ko || ''),
    ai_role: String(m.ai_role || (isAcademic() ? 'a friendly American classmate' : 'a friendly American coworker')),
    target_expressions: (m.target_expressions || []).slice(0, 5).map(String),
    opening_line: String(m.opening_line || 'Hey, did you see the news this morning?'),
    news: it
  };
  DB.data.meta[key] = meta; DB.save();
  return meta;
}

async function openPreview(chId) {
  const ch = chapterOf(chId);
  if (onlyCategory() && ch.category !== onlyCategory()) { openModal(passLockedHtml()); return; }
  if (ch.locked) { openModal(bizLockedHtml()); return; }
  const lv = levelOf(ch.level), cat = catOf(ch.category);
  openModal(`<h2 id="modal-title" style="font-size:22px">${ch.number}. ${esc(ch.title)}</h2>
    <p class="muted" style="margin:4px 0 16px">${esc(lv.name)} · ${esc(cat.name)}${ch.area ? ' · ' + esc(ch.area) : ''}</p>
    <p><span class="spinner"></span> ${ch.news && !ch.newsItem ? '오늘의 뉴스를 검색하는 중… (1분쯤 걸릴 수 있어요)' : '챕터 자료를 준비하는 중…'}</p>`);
  let meta;
  try {
    if (ch.news && !ch.newsItem) {
      await loadNews();
      if (!ch.newsItem) throw new Error(`오늘은 뉴스가 ${newsToday() ? newsToday().items.length : 0}개만 검색됐어요. 다른 번호를 골라주세요.`);
    }
    meta = await getMeta(ch);
  }
  catch (e) {
    $('#modal-body').innerHTML = `<h2 id="modal-title" style="font-size:22px">${esc(ch.title)}</h2>
      <p class="notice" style="margin-top:14px">${esc(e.message)}</p>
      <div class="btn-row" style="margin-top:14px"><a class="btn btn-primary" href="#/settings" data-close>설정으로</a></div>`;
    return;
  }
  $('#modal-body').innerHTML = `
    <h2 id="modal-title" style="font-size:22px">${ch.number}. ${esc(ch.title)}</h2>
    <p class="muted" style="margin:4px 0 14px">${esc(lv.name)} · ${esc(cat.name)}${ch.area ? ' · ' + esc(ch.area) : ''}</p>
    ${ch.news && ch.newsItem ? `<div class="card" style="box-shadow:none;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:center"><strong>${esc(ch.newsItem.outlet)}</strong><span class="tag hot">${esc(ch.newsItem.topic)}</span></div>
      <p style="margin:8px 0">${esc(ch.newsItem.summary)}</p>
      <p class="small muted" style="margin:0">요약은 Gemini가 쓴 글이에요. ${ch.newsItem.url ? `<a href="${esc(ch.newsItem.url)}" target="_blank" rel="noopener">원문 기사 보기 →</a>` : `<a href="https://www.google.com/search?q=${encodeURIComponent(ch.newsItem.headline + ' ' + ch.newsItem.outlet)}" target="_blank" rel="noopener">Google에서 원문 찾기 →</a>`}</p>
      ${ch.newsItem.key_words.length ? `<p class="small" style="margin:8px 0 0">단어: ${ch.newsItem.key_words.map(k => typeof k === 'string' ? esc(k) : `${esc(k.en)}${k.ko ? ` (${esc(k.ko)})` : ''}`).join(' · ')}</p>` : ''}
    </div>${entryFrame()}` : ''}
    <div class="reason">${esc(meta.scenario_ko)}</div>
    <h3 style="font-size:16px;margin-top:18px">핵심 표현 5개</h3>
    <ul class="expr-list">${meta.target_expressions.map((x, i) => `
      <li><span>${esc(x)}</span><button type="button" class="btn btn-sm" data-say="${i}">듣기</button></li>`).join('')}
    </ul>
    <div class="btn-row" style="margin-top:20px">
      <button type="button" class="btn btn-primary btn-lg" id="go-session">30분 세션 시작</button>
      <button type="button" class="btn btn-lg" data-close>닫기</button>
    </div>`;
  $$('#modal-body [data-say]').forEach(b => b.addEventListener('click', () => speak(meta.target_expressions[+b.dataset.say])));
  $('#go-session').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (!SR) { toast('Chrome 또는 Edge에서 열어주세요. 음성 인식이 필요해요.'); return; }
    b.disabled = true; b.innerHTML = '<span class="spinner"></span> 세션 확인 중…';
    try {
      const r = await window.FB.call('startSession', { chapterId: ch.id });
      ACCOUNT.usage = r;
      closeModal();
      startSession(ch, meta, r.sessionId);
      if (!r.reused) toast(`세션 1회를 사용했어요 · 오늘 남은 ${r.remainingToday}회 · 기간 남은 ${r.remainingCycle}회`, 5000);
    } catch (err) {
      toast(err.message, 7000);
      b.disabled = false; b.textContent = '30분 세션 시작';
    }
  });
}

/* ───────────────────────── 세션 ───────────────────────── */
function startSession(ch, meta, sessionId) {
  if (!SR) { toast('Chrome 또는 Edge에서 열어주세요. 음성 인식이 필요해요.'); return; }
  S = {
    sessionId,
    active: true, ch, meta, phase: 'talk',
    turns: [{ role: 'ai', text: meta.opening_line }],
    showText: true, showKo: false, listener: new Listener(), timer: null,
    fix: null, fixIdx: 0, pron: [], pronIdx: 0, fixTab: 'grammar',
    quiz: null, quizStep: 0, convQ: null, conv: null, mc: null, short: null,
    scores: { conv: 0, mc: 0, short: 0 }, startedAt: new Date().toISOString()
  };
  location.hash = '#/session';
}
function endSession(completed) {
  if (!S) return;
  // 끝까지 마치지 않고 나가면 서버에 알림 (시작 3분 안 + 대화 없음이면 횟수 복구)
  if (S.sessionId && S.active) {
    const spoke = S.turns ? S.turns.filter(t => t.role === 'me').length : 0;
    window.FB.call(completed ? 'finishSession' : 'abortSession', { sessionId: S.sessionId, spokenTurns: spoke }).then(r => { if (r && r.usage) ACCOUNT.usage = r.usage; }).catch(() => {});
  }
  S.active = false;
  if (S.timer) S.timer.stop();
  if (S.listener) S.listener.abort();
  if (S.recorder) { try { S.recorder.stop(); } catch { /* ignore */ } }
  if (S.convRec) { try { S.convRec.rec.stop(); S.convRec.stream.getTracks().forEach(t => t.stop()); } catch { /* ignore */ } S.convRec = null; }
  stopSpeaking();
}

function stepsHtml(phase) {
  const ph = ['talk', 'fix', 'quiz'];
  const idx = ph.indexOf(phase);
  const names = [`1 대화 ${DB.settings.convMin}분`, `2 교정 ${DB.settings.fixMin}분`, `3 퀴즈 ${DB.settings.quizMin}분`];
  return `<div class="steps">${names.map((n, i) => `<div class="s ${i === idx ? 'on' : i < idx ? 'done' : ''}"><i></i>${n}</div>`).join('')}</div>`;
}

function viewSession(root) {
  if (!S || !S.active) { location.hash = '#/learn'; return; }
  if (S.phase === 'talk') renderTalk(root);
  else if (S.phase === 'fix') renderFix(root);
  else renderQuiz(root);
}

function setTimer(min, onEnd) {
  if (S.timer) S.timer.stop();
  S.timer = new Countdown(min * 60, left => {
    const el = $('#timer'); if (!el) return;
    el.textContent = fmtTime(left);
    el.classList.toggle('warn', left <= 60);
  }, onEnd);
  S.timer.start();
}

/* 1) 대화 */
function convSystem() {
  const { ch, meta } = S, lv = levelOf(ch.level);
  return `You are Erun, a friendly American conversation partner. Speak only American English.
Level: ${lv.name} (CEFR ${lv.cefr}). Chapter: ${ch.title}. Scenario: ${meta.scenario_ko}. Your role: ${meta.ai_role}.
Use these expressions naturally: ${meta.target_expressions.join('; ')}.
${meta.news ? `Today's news to talk about (${meta.news.outlet}): ${meta.news.headline}. ${meta.news.summary}
Use only these facts; if asked for details beyond them, say you only read a short summary. Stay neutral and do not share political opinions.` : ''}
Learner: ${learnerDesc()}.
${ch.category === 'interview'
  ? "You are the interviewer (a friendly but professional American hiring manager). Ask one interview question at a time that fits the chapter, follow up on the learner's answers like a real interviewer (ask for examples, results, numbers), and keep the learner doing most of the talking. Do not give feedback during the interview."
  : ch.category === 'business'
  ? (isAcademic() ? "Play a realistic counterpart at the learner's American university (professor, TA, classmate or interviewer, as fits the chapter) and use the academic terms of the learner's major naturally." : "Play a realistic counterpart from the learner's workplace and use the American terms of the learner's field naturally.")
  : ch.category === 'small' && isAcademic() ? "You are the learner's American college friend or classmate. Keep it casual, like friends talking on campus. Bring up classes only if it fits." : "Outside Business chapters, talk about everyday life; bring up the learner's job only if the learner does."}
This is a spoken conversation: reply in 1-3 short sentences, plain text only, no lists, no emojis, no stage directions.
Keep the learner talking at least 60% of the time; ask one question at a time.
Beginner: short sentences, common words. Intermediate: natural, ask why/how. Advanced: natural speed, idioms, challenge politely.
Do not correct mistakes during the conversation. Stay on the scenario.
Each learner message ends with [Elapsed: N of ${DB.settings.convMin} minutes]; start wrapping up near the end. Never mention the elapsed tag.`;
}

function renderTalk(root) {
  const { ch } = S, lv = levelOf(ch.level), cat = catOf(ch.category);
  root.innerHTML = `
    ${stepsHtml('talk')}
    <div class="session-grid">
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px">
          <h1 style="font-size:20px">${ch.number}. ${esc(ch.title)}</h1>
          <span class="status-pill" id="status">대기</span>
        </div>
        <div class="chat" id="chat" aria-live="polite"></div>
        <div class="composer">
          <button type="button" class="mic" id="mic" aria-label="말하기 시작">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>
          </button>
          <input id="typed" type="text" placeholder="말 대신 입력해도 돼요 (Enter로 보내기)" aria-label="영어로 입력">
          <button type="button" class="btn" id="send">보내기</button>
        </div>
        <p class="small muted" style="margin:8px 0 0">마이크 버튼을 누르고 말한 뒤, 빨간 마이크나 보내기를 누르면 보내져요. 단축키: 스페이스바(입력칸 밖에서)</p>
      </section>
      <aside class="side">
        <div class="card" style="text-align:center">
          <div class="muted small">${esc(lv.name)} · ${esc(cat.name)}</div>
          <div class="timer" id="timer">${fmtTime(DB.settings.convMin * 60)}</div>
          <div class="muted small">남은 시간</div>
        </div>
        <div class="card btn-row" style="flex-direction:column">
          <button type="button" class="btn" id="hint">힌트 보기</button>
          <button type="button" class="btn" id="subs" aria-pressed="true">자막 켬</button>
          <button type="button" class="btn" id="trans" aria-pressed="${S.showKo}">${S.showKo ? '한국어 해석 끄기' : '한국어 해석 보기'}</button>
          <button type="button" class="btn" id="pause">일시정지</button>
          <button type="button" class="btn btn-dark" id="to-fix">대화 끝내고 교정으로</button>
        </div>
        <div class="card">
          <h3 style="font-size:15px;margin-bottom:6px">핵심 표현</h3>
          <ul class="expr-list" style="margin:0">${S.meta.target_expressions.map(x => `<li style="font-size:14px">${esc(x)}</li>`).join('')}</ul>
        </div>
      </aside>
    </div>`;

  drawChat();
  const st = t => { const el = $('#status'); el.className = 'status-pill ' + (t[1] || ''); el.textContent = t[0]; };
  S.setStatus = st;

  $('#mic').addEventListener('click', toggleMic);
  $('#send').addEventListener('click', sendTyped);
  $('#typed').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) sendTyped(); });
  S.keyHandler = e => {
    if (e.code === 'Space' && S && S.phase === 'talk' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'BUTTON') {
      e.preventDefault(); toggleMic();
    }
  };
  document.addEventListener('keydown', S.keyHandler);
  $('#subs').addEventListener('click', e => {
    S.showText = !S.showText;
    e.currentTarget.textContent = S.showText ? '자막 켬' : '자막 끔';
    e.currentTarget.setAttribute('aria-pressed', String(S.showText));
    drawChat();
  });
  $('#trans').addEventListener('click', e => {
    S.showKo = !S.showKo;
    e.currentTarget.textContent = S.showKo ? '한국어 해석 끄기' : '한국어 해석 보기';
    e.currentTarget.setAttribute('aria-pressed', String(S.showKo));
    drawChat();
    if (S.showKo) translateTurns();
  });
  $('#pause').addEventListener('click', e => {
    const p = S.timer.toggle();
    e.currentTarget.textContent = p ? '다시 시작' : '일시정지';
    if (p) { stopSpeaking(); S.listener.abort(); }
  });
  $('#hint').addEventListener('click', showHint);
  $('#to-fix').addEventListener('click', () => goFix());

  if (!S.talkStarted) {
    convRecStart();
    S.talkStarted = true;
    setTimer(DB.settings.convMin, () => {
      toast('대화 시간이 끝났어요. 교정으로 넘어갑니다.');
      setTimeout(() => goFix(), 1500);
    });
    st(['말하는 중', 'speaking']);
    speak(S.turns[0].text).then(() => st(['내 차례', 'listening']));
  } else {
    // 다시 그릴 때 타이머 표시만 갱신
    $('#timer').textContent = fmtTime(S.timer.left);
  }
}

function drawChat(interim) {
  const chat = $('#chat'); if (!chat) return;
  chat.innerHTML = S.turns.map((t, i) => `
    <div class="bubble ${t.role} ${t.role === 'ai' && !S.showText ? 'hidden-text' : ''}">
      <span class="who">${t.role === 'ai' ? 'Erun' : '나'}</span>
      <span class="txt">${esc(t.text)}</span>
      ${t.role === 'ai' && S.showKo ? `<span class="ko">${t.ko ? esc(t.ko) : (t.koFail ? '해석을 가져오지 못했어요.' : '해석 중…')}</span>` : ''}
      ${t.role === 'ai' ? `<div class="replay"><button type="button" class="btn btn-sm" data-replay="${i}">다시 듣기</button></div>` : ''}
    </div>`).join('') + (interim ? `<div class="bubble me interim"><span class="who">나</span>${esc(interim)}</div>` : '')
    + (S.failed && !interim ? `<div class="notice" style="align-self:stretch">Erun의 답을 받지 못했어요. <button type="button" class="btn btn-sm btn-primary" id="retry-reply">다시 받기</button> 또는 다시 말해도 돼요.</div>` : '');
  $$('[data-replay]', chat).forEach(b => b.addEventListener('click', () => speak(S.turns[+b.dataset.replay].text)));
  const rr = $('#retry-reply', chat); if (rr) rr.addEventListener('click', () => { if (!S.busy) getReply(); });
  chat.scrollTop = chat.scrollHeight;
}

async function toggleMic() {
  if (!S || S.phase !== 'talk' || S.busy) return;
  if (S.timer.paused) { toast('일시정지 중이에요. 다시 시작을 눌러주세요.'); return; }
  const mic = $('#mic');
  if (!S.listener.active) {
    try {
      mic.classList.add('rec'); mic.setAttribute('aria-label', '말하기 끝내기');
      S.setStatus(['듣는 중', 'listening']);
      const done = S.listener.start(t => drawChat(t));
      const text = await done; // 버튼을 다시 누르거나 브라우저가 멈추면 끝남
      mic.classList.remove('rec'); mic.setAttribute('aria-label', '말하기 시작');
      if (S.listener.error && S.listener.error !== 'no-speech' && S.listener.error !== 'aborted') {
        toast(S.listener.error === 'not-allowed' ? '마이크 권한을 허용해 주세요.' : '음성 인식 오류: ' + S.listener.error);
      }
      if (text) await userTurn(text); else { drawChat(); S.setStatus(['내 차례', 'listening']); }
    } catch (e) { mic.classList.remove('rec'); toast(e.message); }
  } else {
    S.listener.stop();
  }
}

function sendTyped() {
  // 마이크로 듣는 중이면 보내기 = 말한 내용 보내기
  if (S.listener.active) { S.listener.stop(); return; }
  const el = $('#typed'); const t = el.value.trim();
  if (S.busy) { toast('Erun이 답을 준비하고 있어요. 잠시만 기다려 주세요.'); return; }
  if (!t) { toast('마이크 버튼을 눌러 말하거나, 입력칸에 영어로 써주세요.'); return; }
  el.value = '';
  userTurn(t);
}

async function userTurn(text) {
  S.turns.push({ role: 'me', text });
  drawChat();
  await getReply();
}

async function getReply() {
  S.busy = true; S.failed = false; S.setStatus(['생각 중', 'thinking']);
  const elapsed = Math.round((DB.settings.convMin * 60 - S.timer.left) / 60);
  const contents = S.turns.map((t, i) => ({
    role: t.role === 'ai' ? 'model' : 'user',
    parts: [{ text: t.role === 'me' && i === S.turns.length - 1 ? `${t.text}\n[Elapsed: ${elapsed} of ${DB.settings.convMin} minutes]` : t.text }]
  }));
  // Gemini는 user로 시작해야 해서, 첫 AI 인사 앞에 시작 신호를 넣음
  contents.unshift(userMsg('(The learner joins the conversation.)'));
  // 같은 역할이 연달아 오면 하나로 합침
  const merged = [];
  contents.forEach(c => {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === c.role) prev.parts[0].text += '\n' + c.parts[0].text;
    else merged.push({ role: c.role, parts: [{ text: c.parts[0].text }] });
  });
  onGeminiWait = msg => { if (S && S.phase === 'talk') S.setStatus([msg, 'thinking']); };
  try {
    const reply = await gemini({ model: DB.settings.textModel, contents: merged, system: convSystem(), temperature: 0.8 });
    if (!S || S.phase !== 'talk') return;
    S.turns.push({ role: 'ai', text: reply.replace(/\[Elapsed[^\]]*\]/g, '').trim() });
    drawChat();
    if (S.showKo) translateTurns();
    S.setStatus(['말하는 중', 'speaking']);
    await speak(S.turns[S.turns.length - 1].text);
  } catch (e) {
    toast(e.message, 6000);
    if (S) { S.failed = true; drawChat(); }
  } finally {
    onGeminiWait = null;
    if (S) { S.busy = false; if (S.phase === 'talk') S.setStatus(S.failed ? ['답을 못 받았어요', ''] : ['내 차례', 'listening']); }
  }
}

/* Erun이 한 말을 한국어로 해석 (해석 보기를 켰을 때만, 아직 해석 안 된 말만) */
async function translateTurns() {
  if (!S || S.translating) return;
  const todo = S.turns.filter(t => t.role === 'ai' && !t.ko);
  if (!todo.length) return;
  S.translating = true;
  todo.forEach(t => { t.koFail = false; });
  try {
    const r = await gemini({
      model: DB.settings.liteModel, json: true, temperature: 0.2,
      contents: [userMsg(`Translate each English line into natural Korean (해요체), keeping the meaning exact. Return JSON only: {"ko":["...", ...]} in the same order.
${todo.map((t, i) => `${i + 1}. ${t.text}`).join('\n')}`)]
    });
    (r.ko || []).forEach((k, i) => { if (todo[i] && k) todo[i].ko = String(k); });
    todo.forEach(t => { if (!t.ko) t.koFail = true; });
  } catch (e) {
    todo.forEach(t => { t.koFail = true; });
    toast(e.message);
  } finally {
    if (S) { S.translating = false; if (S.phase === 'talk') drawChat(); }
  }
  // 해석하는 동안 새로 들어온 말이 있으면 이어서 해석
  if (S && S.showKo && S.turns.some(t => t.role === 'ai' && !t.ko && !t.koFail)) translateTurns();
}

async function showHint() {
  const btn = $('#hint'); btn.disabled = true;
  try {
    const h = await gemini({
      model: DB.settings.liteModel, json: true,
      contents: [userMsg(`Conversation so far:\n${S.turns.map(t => (t.role === 'ai' ? 'Erun: ' : 'Learner: ') + t.text).join('\n')}\n\nSuggest ONE natural thing the learner (level ${levelOf(S.ch.level).name}) could say next, in American English. Return JSON {"en":"...","ko":"Korean meaning"}.`)]
    });
    openModal(`<h2 id="modal-title" style="font-size:20px">힌트</h2>
      <p style="font-size:18px;margin:14px 0 6px">${esc(h.en)}</p><p class="muted">${esc(h.ko)}</p>
      <div class="btn-row" style="margin-top:14px"><button type="button" class="btn" id="hint-say">듣기</button><button type="button" class="btn btn-primary" data-close>닫기</button></div>`);
    $('#hint-say').addEventListener('click', () => speak(h.en));
  } catch (e) { toast(e.message); }
  finally { btn.disabled = false; }
}

/* 2) 교정 */
async function goFix() {
  await convRecStop();
  if (!S || S.phase !== 'talk') return;
  S.listener.abort(); stopSpeaking();
  if (S.keyHandler) document.removeEventListener('keydown', S.keyHandler);
  S.phase = 'fix';
  const root = $('#view');
  root.innerHTML = `${stepsHtml('fix')}<div class="card"><span class="spinner"></span> 내가 한 말을 분석하는 중…</div>`;
  const mine = S.turns.filter(t => t.role === 'me').map(t => t.text);
  try {
    if (!mine.length) throw new Error('EMPTY');
    const r = await gemini({
      model: DB.settings.textModel, json: true, temperature: 0.3,
      contents: [userMsg(
`You are an American English teacher. Learner level: ${levelOf(S.ch.level).name}.
Learner's sentences (spoken, transcribed):
${mine.map((t, i) => `${i + 1}. ${t}`).join('\n')}
Return JSON only:
{"grammar":[{"original":"","corrected":"","reason_ko":"one Korean sentence"}],
 "vocabulary":[{"expression":"","meaning_ko":"","example_en_us":""}],
 "pronunciation_targets":["short sentences"]}
Rules: grammar up to 8 items, most important first; only real errors or very unnatural phrasing.
vocabulary: exactly 5 better American expressions related to what the learner tried to say.
pronunciation_targets: exactly 5 short correct American English sentences (max 12 words) built from the learner's own sentences, containing words Koreans often mispronounce. American English only.`)]
    });
    S.fix = {
      grammar: (r.grammar || []).slice(0, 8),
      vocabulary: (r.vocabulary || []).slice(0, 5),
      targets: (r.pronunciation_targets || []).slice(0, 5)
    };
  } catch (e) {
    if (e.message !== 'EMPTY') toast(e.message, 5000);
    S.fix = { grammar: [], vocabulary: [], targets: S.meta.target_expressions.slice(0, 5) };
  }
  if (!S.fix.targets.length) S.fix.targets = S.meta.target_expressions.slice(0, 5);
  S.pron = S.fix.targets.map(t => ({ sentence: t, first: null, after: null }));
  // 교정 시간이 끝나도 자동으로 넘어가지 않음 — 안내만 하고 '퀴즈로' 버튼을 눌러야 넘어감
  setTimer(DB.settings.fixMin, () => {
    S.fixOver = true;
    toast('교정 시간이 끝났어요. 남은 교정을 마치고 준비되면 퀴즈로 넘어가세요.', 6000);
    const n = $('#fix-over'); if (n) n.hidden = false;
  });
  renderFix(root);
}

function renderFix(root) {
  const g = S.fix.grammar;
  root.innerHTML = `
    ${stepsHtml('fix')}
    <div class="session-grid">
      <section class="card">
        <div class="segment" role="tablist" aria-label="교정" style="margin-bottom:18px">
          <button type="button" role="tab" aria-selected="${S.fixTab === 'grammar'}" data-tab="grammar">문법 ${g.length ? `${Math.min(S.fixIdx + 1, g.length)}/${g.length}` : ''}</button>
          <button type="button" role="tab" aria-selected="${S.fixTab === 'pron'}" data-tab="pron">발음·따라 말하기 ${S.pronIdx + 1}/${S.pron.length}</button>
        </div>
        <div id="fix-body"></div>
      </section>
      <aside class="side">
        <div class="card" style="text-align:center">
          <div class="muted small">교정</div>
          <div class="timer" id="timer">${fmtTime(S.timer.left)}</div>
          <div class="muted small">남은 시간</div>
        </div>
        <div class="card btn-row" style="flex-direction:column">
          <p class="notice" id="fix-over" ${S.fixOver ? '' : 'hidden'} style="margin:0">교정 시간이 끝났어요. 더 연습해도 되고, 준비되면 아래 버튼으로 퀴즈를 시작하세요.</p>
          <button type="button" class="btn btn-dark" id="to-quiz">교정 끝내고 퀴즈로</button>
        </div>
        ${S.fix.vocabulary.length ? `<div class="card"><h3 style="font-size:15px;margin-bottom:8px">오늘의 표현</h3>
          <ul class="item-list">${S.fix.vocabulary.map(v => `<li><div class="to">${esc(v.expression)}</div><div class="small muted">${esc(v.meaning_ko)}</div></li>`).join('')}</ul></div>` : ''}
      </aside>
    </div>`;
  $$('[data-tab]', root).forEach(b => b.addEventListener('click', () => { S.fixTab = b.dataset.tab; renderFix(root); }));
  $('#to-quiz').addEventListener('click', goQuiz);
  if (S.fixTab === 'grammar') renderGrammar(); else renderPron();
}

function renderGrammar() {
  const body = $('#fix-body'), g = S.fix.grammar;
  if (!g.length) {
    body.innerHTML = `<p class="notice ok">문법 오류가 거의 없었어요. 발음 연습으로 넘어가세요.</p>
      <div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-primary" id="go-pron">발음 연습으로</button></div>`;
    $('#go-pron').addEventListener('click', () => { S.fixTab = 'pron'; renderFix($('#view')); });
    return;
  }
  const it = g[S.fixIdx];
  body.innerHTML = `
    <div class="fix-card">
      <div><div class="lbl" style="color:var(--amber)">내가 한 말</div><div class="orig">${esc(it.original)}</div></div>
      <div><div class="lbl" style="color:var(--green)">교정문 (American English)</div><div class="corr">${esc(it.corrected)}</div></div>
      <div class="reason">${esc(it.reason_ko)}</div>
      <div class="btn-row">
        <button type="button" class="btn" id="g-listen">미국식 발음 듣기</button>
        <button type="button" class="btn btn-primary" id="g-say">교정문 소리 내어 말하기</button>
      </div>
      <div id="g-heard" class="small muted"></div>
      <div class="btn-row" style="justify-content:space-between">
        <button type="button" class="btn" id="g-prev" ${S.fixIdx === 0 ? 'disabled' : ''}>이전</button>
        ${S.fixIdx < g.length - 1 ? '<button type="button" class="btn btn-dark" id="g-next">다음</button>' : '<button type="button" class="btn btn-dark" id="go-pron">발음 연습으로</button>'}
      </div>
    </div>`;
  $('#g-listen').addEventListener('click', () => speak(it.corrected));
  $('#g-say').addEventListener('click', async e => {
    const b = e.currentTarget, out = $('#g-heard');
    if (S.listener.active) { S.listener.stop(); return; }
    b.textContent = '말하기 끝내기';
    try {
      const heard = await S.listener.start(t => { out.textContent = '듣는 중: ' + t; });
      const norm = s => s.toLowerCase().replace(/[^a-z' ]/g, '').replace(/\s+/g, ' ').trim();
      const ok = heard && norm(heard) === norm(it.corrected);
      out.innerHTML = heard ? `${ok ? '<span style="color:var(--green);font-weight:700">잘했어요!</span>' : '<span style="color:var(--amber);font-weight:700">조금 달라요.</span>'} 인식된 문장: ${esc(heard)}` : '목소리가 들리지 않았어요.';
    } catch (err) { toast(err.message); }
    b.textContent = '교정문 소리 내어 말하기';
  });
  $('#g-prev').addEventListener('click', () => { S.fixIdx--; renderFix($('#view')); });
  const nx = $('#g-next'); if (nx) nx.addEventListener('click', () => { S.fixIdx++; renderFix($('#view')); });
  const gp = $('#go-pron'); if (gp) gp.addEventListener('click', () => { S.fixTab = 'pron'; renderFix($('#view')); });
}

async function evaluatePron(sentence, audio) {
  return gemini({
    model: DB.settings.textModel, json: true, temperature: 0.1, timeoutMs: 45000,
    contents: [{ role: 'user', parts: [
      { inlineData: { mimeType: 'audio/wav', data: audio.base64 } },
      { text:
`You are an American English pronunciation coach. The audio is a Korean learner reading this sentence:
"${sentence}"
Rate each word against standard General American pronunciation. Be consistent and strict but fair.
Return JSON only:
{"overall":0-100,"heard":"what you heard",
 "words":[{"word":"","score":0-100,"us_ipa":"/.../","issue_ko":"one short Korean tip, empty if fine"}],
 "intonation_ko":"one Korean sentence about stress and intonation"}` }
    ] }]
  });
}

function renderPron() {
  const body = $('#fix-body');
  const p = S.pron[S.pronIdx];
  const res = p.after || p.first;
  const sel = S.selWord ?? -1;
  const wordsHtml = res ? res.words.map((w, i) =>
    `<button type="button" class="w ${w.score < 80 ? 'low' : ''} ${i === sel ? 'sel' : ''}" data-w="${i}" title="${w.score}점">${esc(w.word)}</button>`).join(' ')
    : esc(p.sentence);
  const sw = res && sel >= 0 ? res.words[sel] : null;
  body.innerHTML = `
    <div class="fix-card">
      <div><div class="lbl muted">읽을 문장 · 단어를 누르면 발음 팁</div><div class="words">${wordsHtml}</div></div>
      ${res ? `<div class="small muted"><span style="color:var(--green);font-weight:700">●</span> 80점 이상 &nbsp; <span style="color:var(--amber);font-weight:700">●</span> 교정 필요</div>` : ''}
      ${sw ? `<div class="card" style="box-shadow:none;border-color:var(--blue)"><div style="display:flex;justify-content:space-between;align-items:baseline"><strong style="font-size:20px">${esc(sw.word)}</strong><span class="muted">${esc(sw.us_ipa)} · ${sw.score}점</span></div>
        <p style="margin:6px 0 10px">${esc(sw.issue_ko || '좋아요.')}</p><button type="button" class="btn btn-sm" id="w-say">이 단어 듣기 (US)</button></div>` : ''}
      ${res && res.intonation_ko ? `<div class="reason">억양: ${esc(res.intonation_ko)}</div>` : ''}
      <div class="score-pair">
        <div class="stat"><div class="label">처음</div><div class="value ${p.first ? (p.first.overall < 80 ? 'low' : 'ok') : ''}">${p.first ? p.first.overall : '-'}</div></div>
        <div class="stat"><div class="label">따라 말한 뒤</div><div class="value ${p.after ? (p.after.overall < 80 ? 'low' : 'ok') : ''}">${p.after ? p.after.overall : '-'}</div></div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" id="p-native">원어민 듣기 (US)</button>
        <button type="button" class="btn btn-primary" id="p-rec">${p.first ? '따라 말하기 녹음' : '문장 읽고 녹음'}</button>
      </div>
      <div id="p-status" class="small muted">점수는 Gemini가 듣고 매긴 대략적인 값이에요.</div>
      <div class="btn-row" style="justify-content:space-between">
        <button type="button" class="btn" id="p-prev" ${S.pronIdx === 0 ? 'disabled' : ''}>이전</button>
        ${S.pronIdx < S.pron.length - 1 ? '<button type="button" class="btn btn-dark" id="p-next">다음 문장</button>' : '<button type="button" class="btn btn-dark" id="p-quiz">퀴즈로</button>'}
      </div>
    </div>`;
  $$('[data-w]', body).forEach(b => b.addEventListener('click', () => { S.selWord = +b.dataset.w; renderPron(); }));
  const ws = $('#w-say'); if (ws) ws.addEventListener('click', () => speak(sw.word));
  $('#p-native').addEventListener('click', () => speak(p.sentence));
  $('#p-rec').addEventListener('click', async e => {
    const b = e.currentTarget, st = $('#p-status');
    if (!S.recorder) {
      try {
        S.recorder = new Recorder(); await S.recorder.start();
        b.textContent = '녹음 끝내기'; b.classList.add('btn-dark'); st.textContent = '녹음 중… 문장을 읽고 버튼을 눌러주세요.';
      } catch (err) { S.recorder = null; toast('마이크를 쓸 수 없어요: ' + err.message); }
      return;
    }
    b.disabled = true; st.innerHTML = '<span class="spinner"></span> 발음을 평가하는 중…';
    try {
      const recObj = S.recorder;
      const audio = await recObj.stop(); S.recorder = null;
      recAdd(`erun_발음연습${S.pronIdx + 1}_${p.first ? '따라말하기' : '처음'}_${kstStamp()}.${recExt(recObj.lastBlob || new Blob())}`, recObj.lastBlob);
      if (!audio || audio.seconds < 0.6) throw new Error('녹음이 너무 짧아요. 다시 해주세요.');
      const r = await evaluatePron(p.sentence, audio);
      const clean = {
        overall: Math.round(clamp(r.overall, 0, 100)),
        words: (r.words || []).map(w => ({ word: String(w.word || ''), score: Math.round(clamp(w.score, 0, 100)), us_ipa: String(w.us_ipa || ''), issue_ko: String(w.issue_ko || '') })),
        intonation_ko: String(r.intonation_ko || '')
      };
      if (!p.first) p.first = clean; else p.after = clean;
      const lowIdx = clean.words.findIndex(w => w.score < 80);
      S.selWord = lowIdx;
      if (S.phase === 'fix') renderFix($('#view'));
    } catch (err) {
      S.recorder = null; toast(err.message, 5000);
      if ($('#p-rec')) { b.disabled = false; b.textContent = p.first ? '따라 말하기 녹음' : '문장 읽고 녹음'; st.textContent = ''; }
    }
  });
  $('#p-prev').addEventListener('click', () => { S.pronIdx--; S.selWord = -1; renderFix($('#view')); });
  const pn = $('#p-next'); if (pn) pn.addEventListener('click', () => { S.pronIdx++; S.selWord = -1; renderFix($('#view')); });
  const pq = $('#p-quiz'); if (pq) pq.addEventListener('click', goQuiz);
}

/* 3) 퀴즈 */
async function goQuiz() {
  if (!S || S.phase !== 'fix') return;
  if (S.recorder) { try { await S.recorder.stop(); } catch { /* ignore */ } S.recorder = null; }
  S.listener.abort(); stopSpeaking();
  S.phase = 'quiz';
  const root = $('#view');
  root.innerHTML = `${stepsHtml('quiz')}<div class="card"><span class="spinner"></span> 오늘 배운 내용으로 퀴즈를 만드는 중…</div>`;
  try {
    const q = await gemini({
      model: DB.settings.textModel, json: true, temperature: 0.6,
      contents: [userMsg(
`Create a quiz from today's session. Level: ${levelOf(S.ch.level).name}. Chapter: ${S.ch.title}. Scenario: ${S.meta.scenario_ko}.
Corrections: ${JSON.stringify(S.fix.grammar.slice(0, 5))}
Expressions: ${JSON.stringify(S.fix.vocabulary.length ? S.fix.vocabulary.map(v => v.expression) : S.meta.target_expressions)}
Return JSON only:
{"conversation_q":{"question_en":"a spoken question that fits the chapter situation","follow_up_en":"a natural follow-up question","model_answer":"model answer to the first question"},
 "mc":{"question":"","options":["","","",""],"answer_index":0,"explanation_ko":""},
 "short":{"prompt_ko":"Korean sentence the learner must say in English, using the target expression","target_expression":"","model_answer":""}}
American English only.`)]
    });
    S.quiz = q;
  } catch (e) {
    toast(e.message, 5000);
    S.quiz = null;
  }
  S.quizStep = 0;
  S.convQ = { turns: [], stage: 0 };
  setTimer(DB.settings.quizMin, () => toast('퀴즈 시간이 끝났어요. 남은 문항을 마무리해 주세요.', 5000));
  renderQuiz(root);
}

function renderQuiz(root) {
  if (!S.quiz) {
    root.innerHTML = `${stepsHtml('quiz')}<div class="card"><p class="notice">퀴즈를 만들지 못했어요.</p>
      <div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-primary" id="retry">다시 시도</button><button type="button" class="btn" id="skip">퀴즈 없이 결과 보기</button></div></div>`;
    $('#retry').addEventListener('click', () => { S.phase = 'fix'; goQuiz(); });
    $('#skip').addEventListener('click', finishSession);
    return;
  }
  const labels = ['대화 퀴즈 · 듣고 말하기 (10점)', '객관식 (5점)', '주관식 영작 (5점)'];
  root.innerHTML = `
    ${stepsHtml('quiz')}
    <div class="session-grid">
      <section class="card">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:14px">
          <h1 style="font-size:20px">${labels[S.quizStep]}</h1><span class="muted">${S.quizStep + 1}/3</span>
        </div>
        <div id="quiz-body"></div>
      </section>
      <aside class="side">
        <div class="card" style="text-align:center">
          <div class="muted small">퀴즈</div>
          <div class="timer" id="timer">${fmtTime(S.timer.left)}</div>
          <div class="muted small">남은 시간</div>
        </div>
        <div class="card">
          <div class="bars">
            <span>대화</span><span class="progress"><span style="width:${S.scores.conv * 10}%"></span></span><span>${S.scores.conv}/10</span>
            <span>객관식</span><span class="progress"><span style="width:${S.scores.mc * 20}%"></span></span><span>${S.scores.mc}/5</span>
            <span>주관식</span><span class="progress"><span style="width:${S.scores.short * 20}%"></span></span><span>${S.scores.short}/5</span>
          </div>
        </div>
      </aside>
    </div>`;
  [quizConv, quizMc, quizShort][S.quizStep]();
}

function quizConv() {
  const body = $('#quiz-body'), q = S.quiz.conversation_q, c = S.convQ;
  const qs = [q.question_en, q.follow_up_en];
  const bubbles = [];
  for (let i = 0; i <= Math.min(c.stage, 1); i++) {
    bubbles.push(`<div class="bubble ai"><span class="who">Erun · ${i === 0 ? '음성 질문' : '이어지는 질문'}</span>${esc(qs[i])}
      <div class="replay"><button type="button" class="btn btn-sm" data-rq="${i}">다시 듣기</button></div></div>`);
    if (c.turns[i]) bubbles.push(`<div class="bubble me"><span class="who">나 · 음성 답변</span>${esc(c.turns[i])}</div>`);
  }
  const graded = S.conv;
  body.innerHTML = `
    <div class="chat" style="min-height:0;max-height:none">${bubbles.join('')}<div id="q-interim"></div></div>
    ${!graded ? `<div class="btn-row" style="margin-top:14px">
        <button type="button" class="btn btn-primary btn-lg" id="q-mic">${c.stage > 1 ? '채점 중…' : '답변 말하기'}</button>
      </div>` : `
      <div class="card" style="margin-top:16px;border:2px solid var(--blue)">
        <div style="display:flex;justify-content:space-between;align-items:baseline"><strong>채점 결과</strong><span style="font-size:28px;font-weight:700">${S.scores.conv}<small class="muted" style="font-size:14px">/10</small></span></div>
        <div class="bars" style="margin:12px 0">
          <span>질문에 맞는 답</span><span class="progress"><span style="width:${graded.task_fit / 4 * 100}%"></span></span><span>${graded.task_fit}/4</span>
          <span>문법</span><span class="progress"><span style="width:${graded.grammar / 3 * 100}%"></span></span><span>${graded.grammar}/3</span>
          <span>어휘·표현</span><span class="progress"><span style="width:${graded.vocabulary / 3 * 100}%"></span></span><span>${graded.vocabulary}/3</span>
        </div>
        ${graded.weak.length ? `<div class="notice">부족한 부분: ${graded.weak.map(esc).join(' / ')}</div>` : ''}
        <p style="margin:10px 0 0"><strong style="color:var(--green)">모범 답안</strong> ${esc(graded.model)}</p>
      </div>
      <div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-dark btn-lg" id="q-next">다음: 객관식</button></div>`}`;
  $$('[data-rq]', body).forEach(b => b.addEventListener('click', () => speak(qs[+b.dataset.rq])));
  const mic = $('#q-mic');
  if (mic) {
    if (c.stage > 1) mic.disabled = true;
    mic.addEventListener('click', async () => {
      if (S.listener.active) { S.listener.stop(); return; }
      mic.textContent = '답변 끝내기'; mic.classList.add('btn-dark');
      try {
        const text = await S.listener.start(t => { $('#q-interim').innerHTML = `<div class="bubble me interim"><span class="who">나</span>${esc(t)}</div>`; });
        if (!text) { toast('목소리가 들리지 않았어요. 다시 말해주세요.'); quizConv(); return; }
        c.turns[c.stage] = text; c.stage++;
        if (c.stage === 1) { quizConv(); speak(q.follow_up_en); }
        else { quizConv(); await gradeConv(); }
      } catch (err) { toast(err.message); quizConv(); }
    });
  }
  const nx = $('#q-next'); if (nx) nx.addEventListener('click', () => { S.quizStep = 1; renderQuiz($('#view')); });
  if (!c.spoken) { c.spoken = true; speak(q.question_en); }
}

async function gradeConv() {
  const q = S.quiz.conversation_q, c = S.convQ;
  try {
    const g = await gemini({
      model: DB.settings.textModel, json: true, temperature: 0.2,
      contents: [userMsg(
`Grade a Korean learner's spoken answers (transcribed). Level: ${levelOf(S.ch.level).name}.
Q1: ${q.question_en}
A1: ${c.turns[0]}
Q2: ${q.follow_up_en}
A2: ${c.turns[1]}
Return JSON only: {"task_fit":0-4,"grammar":0-3,"vocabulary":0-3,"weak_points_ko":["short Korean points with the fix"],"model_answer":"a model answer to Q1 in American English"}`)]
    });
    S.conv = {
      task_fit: Math.round(clamp(g.task_fit, 0, 4)), grammar: Math.round(clamp(g.grammar, 0, 3)), vocabulary: Math.round(clamp(g.vocabulary, 0, 3)),
      weak: (g.weak_points_ko || []).map(String).slice(0, 4), model: String(g.model_answer || q.model_answer || '')
    };
    S.scores.conv = S.conv.task_fit + S.conv.grammar + S.conv.vocabulary;
  } catch (e) {
    toast(e.message, 5000);
    c.stage = 1; c.turns.length = 1;
  }
  if (S && S.phase === 'quiz') renderQuiz($('#view'));
}

function quizMc() {
  const body = $('#quiz-body'), m = S.quiz.mc;
  const answered = S.mc;
  body.innerHTML = `
    <p style="font-size:17px;font-weight:600;margin:0 0 14px">${esc(m.question)}</p>
    <div class="opt-list">${(m.options || []).map((o, i) => {
      let cls = '';
      if (answered) { if (i === Number(m.answer_index)) cls = 'right'; else if (i === answered.pick) cls = 'wrong'; }
      return `<button type="button" data-opt="${i}" class="${cls}" ${answered ? 'disabled' : ''}>${String.fromCharCode(65 + i)}. ${esc(o)}</button>`;
    }).join('')}</div>
    ${answered ? `<p class="notice ${answered.ok ? 'ok' : ''}" style="margin-top:14px">${answered.ok ? '정답이에요! +5점' : `오답이에요. 정답은 ${String.fromCharCode(65 + Number(m.answer_index))}예요.`} ${esc(m.explanation_ko)}</p>
      <div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-dark btn-lg" id="q-next">다음: 주관식</button></div>` : ''}`;
  $$('[data-opt]', body).forEach(b => b.addEventListener('click', () => {
    const pick = +b.dataset.opt, ok = pick === Number(m.answer_index);
    S.mc = { pick, ok }; S.scores.mc = ok ? 5 : 0; renderQuiz($('#view'));
  }));
  const nx = $('#q-next'); if (nx) nx.addEventListener('click', () => { S.quizStep = 2; renderQuiz($('#view')); });
}

function quizShort() {
  const body = $('#quiz-body'), s = S.quiz.short, r = S.short;
  body.innerHTML = `
    <p style="font-size:17px;font-weight:600;margin:0 0 6px">다음 문장을 영어로 쓰세요.</p>
    <p style="font-size:18px;margin:0 0 6px">${esc(s.prompt_ko)}</p>
    <p class="muted small" style="margin:0 0 12px">꼭 쓸 표현: <strong>${esc(s.target_expression)}</strong></p>
    <textarea class="answer" id="short-a" ${r ? 'disabled' : ''} aria-label="영작 답안">${r ? esc(r.answer) : ''}</textarea>
    ${!r ? `<div class="btn-row" style="margin-top:12px"><button type="button" class="btn btn-primary btn-lg" id="short-go">제출</button></div>` : `
      <div class="card" style="margin-top:14px;border:2px solid var(--blue)">
        <div style="display:flex;justify-content:space-between;align-items:baseline"><strong>채점 결과</strong><span style="font-size:26px;font-weight:700">${S.scores.short}<small class="muted" style="font-size:14px">/5</small></span></div>
        <div class="bars" style="margin:12px 0">
          <span>의미 전달</span><span class="progress"><span style="width:${r.meaning / 2 * 100}%"></span></span><span>${r.meaning}/2</span>
          <span>문법</span><span class="progress"><span style="width:${r.grammar / 2 * 100}%"></span></span><span>${r.grammar}/2</span>
          <span>목표 표현</span><span class="progress"><span style="width:${r.target * 100}%"></span></span><span>${r.target}/1</span>
        </div>
        <p style="margin:0 0 6px"><strong>교정문</strong> ${esc(r.corrected)}</p>
        <p style="margin:0 0 6px"><strong style="color:var(--green)">모범 답안</strong> ${esc(s.model_answer)}</p>
        <p class="muted" style="margin:0">${esc(r.feedback)}</p>
      </div>
      <div class="btn-row" style="margin-top:14px"><button type="button" class="btn btn-dark btn-lg" id="q-done">결과 보기</button></div>`}`;
  const go = $('#short-go');
  if (go) go.addEventListener('click', async () => {
    const ans = $('#short-a').value.trim();
    if (!ans) { toast('답을 써주세요.'); return; }
    go.disabled = true; go.innerHTML = '<span class="spinner"></span> 채점 중';
    try {
      const g = await gemini({
        model: DB.settings.textModel, json: true, temperature: 0.2,
        contents: [userMsg(
`Grade this English writing by a Korean learner. Task (Korean): ${s.prompt_ko}. Target expression: ${s.target_expression}.
Answer: ${ans}
Return JSON only: {"meaning":0-2,"grammar":0-2,"target_used":0-1,"corrected":"corrected American English sentence","feedback_ko":"one Korean sentence"}`)]
      });
      S.short = {
        answer: ans, meaning: Math.round(clamp(g.meaning, 0, 2)), grammar: Math.round(clamp(g.grammar, 0, 2)), target: Math.round(clamp(g.target_used, 0, 1)),
        corrected: String(g.corrected || ''), feedback: String(g.feedback_ko || '')
      };
      S.scores.short = S.short.meaning + S.short.grammar + S.short.target;
      renderQuiz($('#view'));
    } catch (e) { toast(e.message, 5000); go.disabled = false; go.textContent = '제출'; }
  });
  const done = $('#q-done'); if (done) done.addEventListener('click', finishSession);
}

/* ───────────────────────── 결과 ───────────────────────── */
function finishSession() {
  window.__pendingRec = (S.recFiles || []).slice();
  const sc = S.scores;
  // 교정 단계에서 발음이 약했던 단어를 모두 모음 (처음 녹음과 따라 말한 녹음 둘 다 반영)
  const pronMap = new Map();
  S.pron.forEach(p => {
    ['first', 'after'].forEach(k => {
      const r = p[k]; if (!r) return;
      r.words.forEach(w => {
        const key = String(w.word).toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
        if (!key) return;
        const cur = pronMap.get(key) || { word: String(w.word).replace(/[.,!?;:"]+$/, ''), ipa: '', tip: '', first: null, score: null };
        if (k === 'first') { cur.first = cur.first == null ? w.score : Math.min(cur.first, w.score); cur.score = cur.score == null ? w.score : Math.min(cur.score, w.score); }
        else cur.score = w.score; // 따라 말한 뒤 점수가 최신 점수
        if (w.us_ipa) cur.ipa = w.us_ipa;
        if (w.issue_ko) cur.tip = w.issue_ko;
        pronMap.set(key, cur);
      });
    });
  });
  let pronItems = [...pronMap.values()]
    .filter(x => (x.first ?? x.score) < 80 || x.score < 80)
    .sort((x, y) => (x.first ?? x.score) - (y.first ?? y.score))
    .slice(0, 10)
    .map(x => ({ word: x.word, ipa: x.ipa, score: x.score, first: x.first != null && x.first !== x.score ? x.first : null, tip: x.tip }));
  // 억양: 연습한 문장별 전체 점수와 억양 팁
  const intoItems = S.pron.filter(p => p.after || p.first)
    .map(p => ({ sentence: p.sentence, score: (p.after || p.first).overall, first: p.after ? p.first.overall : null, tip: (p.after || p.first).intonation_ko }));
  const rec = {
    id: Date.now().toString(36),
    date: new Date().toISOString(),
    level: S.ch.level, category: S.ch.category, chapterId: S.ch.id, title: S.ch.title,
    ...(S.ch.category === 'business' ? { biz: bizVer() } : {}),
    conv: sc.conv, mc: sc.mc, short: sc.short, total: sc.conv + sc.mc + sc.short,
    items: {
      grammar: S.fix.grammar.slice(0, 5).map(g => ({ from: g.original, to: g.corrected, why: g.reason_ko })),
      vocab: S.fix.vocabulary.slice(0, 5).map(v => ({ expr: v.expression, ko: v.meaning_ko, ex: v.example_en_us })),
      pron: pronItems.slice(0, 10),
      intonation: intoItems
    },
    transcript: S.turns.map(t => ({ role: t.role, text: t.text }))
  };
  DB.sessions.push(rec); DB.save();
  endSession(true);
  S = null;
  if (window.__pendingRec && window.__pendingRec.length) LAST_REC = { recordId: rec.id, files: window.__pendingRec, downloaded: new Set() };
  window.__pendingRec = null;
  location.hash = '#/result/' + rec.id;
}

/* 결과 리포트를 인쇄용 페이지로 만들어 브라우저 인쇄 창을 띄움 → 'PDF로 저장' 선택 */
function printReport(r) {
  const lv = levelOf(r.level), cat = catOf(r.category);
  const d = new Date(r.date);
  const when = `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const rows = (arr, f) => arr.length ? arr.map(f).join('') : '<tr><td colspan="3" class="muted">이번 세션에는 항목이 없어요.</td></tr>';
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8">
<title>Erun's English Coaching 리포트 ${r.date.slice(0, 10)}</title>
<style>
  @page { size: A4; margin: 16mm 15mm; }
  * { box-sizing: border-box; }
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; font-family: "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif; color: #111827; font-size: 11pt; line-height: 1.55; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #0B1F4B; padding-bottom: 8px; }
  .brand { background: #1D4ED8; color: #fff; font-weight: 800; letter-spacing: .5px; padding: 4px 10px; border-radius: 6px; font-size: 10pt; }
  h1 { font-size: 17pt; margin: 14px 0 2px; }
  .meta { color: #4B5563; font-size: 10pt; }
  .score { display: flex; gap: 10px; margin: 14px 0 6px; }
  .score div { flex: 1; border: 1px solid #D1D5DB; border-radius: 8px; padding: 8px 12px; }
  .score .main { background: #0B1F4B; color: #fff; border-color: #0B1F4B; }
  .score b { display: block; font-size: 20pt; line-height: 1.2; }
  .score span { font-size: 9.5pt; opacity: .85; }
  h2 { font-size: 12.5pt; margin: 18px 0 6px; color: #1E3A8A; break-after: avoid; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5pt; }
  th, td { text-align: left; vertical-align: top; padding: 6px 8px; border-bottom: 1px solid #E5E7EB; }
  th { background: #EFF4FF; font-size: 9.5pt; color: #1E3A8A; }
  tr { break-inside: avoid; }
  .from { color: #B45309; }
  .to { font-weight: 700; }
  .muted { color: #6B7280; }
  .chat p { margin: 0 0 5px; break-inside: avoid; }
  .chat .who { display: inline-block; width: 46px; font-weight: 700; color: #1D4ED8; }
  .chat .me .who { color: #111827; }
  footer { margin-top: 18px; padding-top: 6px; border-top: 1px solid #E5E7EB; color: #6B7280; font-size: 9pt; }
</style></head><body>
<header><span class="brand">Erun's English Coaching</span><span class="meta">${esc(when)}</span></header>
<h1>${esc(r.title)}</h1>
<div class="meta">${esc(lv.name)} (CEFR ${esc(lv.cefr)}) · ${esc(cat.name)} · ${esc(r.chapterId.split('-').pop())}번 챕터</div>
<div class="score">
  <div class="main"><span>오늘 점수</span><b>${r.total} / 20</b></div>
  <div><span>대화 퀴즈</span><b>${r.conv} / 10</b></div>
  <div><span>객관식</span><b>${r.mc} / 5</b></div>
  <div><span>주관식</span><b>${r.short} / 5</b></div>
</div>
<h2>Today's Grammar</h2>
<table><thead><tr><th style="width:36%">내가 한 말</th><th style="width:36%">교정문</th><th>이유</th></tr></thead><tbody>
${rows(r.items.grammar, g => `<tr><td class="from">${esc(g.from)}</td><td class="to">${esc(g.to)}</td><td>${esc(g.why || '')}</td></tr>`)}
</tbody></table>
<h2>Today's Vocabulary</h2>
<table><thead><tr><th style="width:30%">표현</th><th style="width:25%">뜻</th><th>예문 (American English)</th></tr></thead><tbody>
${rows(r.items.vocab, v => `<tr><td class="to">${esc(v.expr)}</td><td>${esc(v.ko)}</td><td>${esc(v.ex || '')}</td></tr>`)}
</tbody></table>
<h2>Today's Pronunciation</h2>
<table><thead><tr><th style="width:36%">단어·문장</th><th style="width:22%">미국식 발음 · 점수</th><th>팁</th></tr></thead><tbody>
${rows(r.items.pron, p => `<tr><td class="to">${esc(p.word)}</td><td>${esc(p.ipa || '')} · ${p.first != null ? `${p.first}점 → ` : ''}${p.score}점</td><td>${esc(p.tip || '')}</td></tr>`)}
</tbody></table>
<h2>Today's Intonation</h2>
<table><thead><tr><th style="width:42%">문장</th><th style="width:22%">점수 (처음 → 따라 말한 뒤)</th><th>억양 팁</th></tr></thead><tbody>
${rows(r.items.intonation || [], p => `<tr><td class="to">${esc(p.sentence)}</td><td>${p.first != null ? `${p.first}점 → ` : ''}${p.score}점</td><td>${esc(p.tip || '')}</td></tr>`)}
</tbody></table>
${r.transcript && r.transcript.length ? `<h2>대화 기록</h2><div class="chat">${r.transcript.map(t => `<p class="${t.role}"><span class="who">${t.role === 'ai' ? 'Erun' : '나'}</span>${esc(t.text)}</p>`).join('')}</div>` : ''}
<footer>Erun's English Coaching · 개인 학습용 리포트 · © 2026 Erun Education Inc.</footer>
</body></html>`;
  const old = document.getElementById('print-frame'); if (old) old.remove();
  const f = document.createElement('iframe');
  f.id = 'print-frame';
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(f);
  const doc = f.contentWindow.document;
  doc.open(); doc.write(html); doc.close();
  // 문서 제목이 PDF 파일 이름이 되도록 잠깐 바꿈
  const prevTitle = document.title;
  document.title = `Erun's English Coaching 리포트 ${r.date.slice(0, 10)}`;
  setTimeout(() => {
    f.contentWindow.focus();
    f.contentWindow.print();
    document.title = prevTitle;
  }, 300);
  toast("인쇄 창에서 대상(프린터)을 'PDF로 저장'으로 고르고 저장을 누르세요.", 6000);
}

function reportText(r) {
  const lv = levelOf(r.level), cat = catOf(r.category);
  const L = [];
  L.push(`[Erun's English Coaching] ${fmtDate(r.date)} · ${lv.name} · ${cat.name} · ${r.title}`);
  L.push(`오늘 점수 ${r.total}/20 (대화 ${r.conv}/10, 객관식 ${r.mc}/5, 주관식 ${r.short}/5)`, '');
  L.push("■ Today's Grammar");
  r.items.grammar.forEach((g, i) => L.push(`${i + 1}. ${g.from} → ${g.to}${g.why ? ` (${g.why})` : ''}`));
  if (!r.items.grammar.length) L.push('- 큰 오류 없음');
  L.push('', "■ Today's Vocabulary");
  r.items.vocab.forEach((v, i) => L.push(`${i + 1}. ${v.expr} — ${v.ko}${v.ex ? ` / ${v.ex}` : ''}`));
  L.push('', "■ Today's Pronunciation");
  r.items.pron.forEach((p, i) => L.push(`${i + 1}. ${p.word} ${p.ipa} (${p.first != null ? `${p.first}점 → ` : ''}${p.score}점) ${p.tip || ''}`.trim()));
  L.push('', "■ Today's Intonation");
  (r.items.intonation || []).forEach((p, i) => L.push(`${i + 1}. ${p.sentence} (${p.first != null ? `${p.first}점 → ` : ''}${p.score}점) ${p.tip || ''}`.trim()));
  return L.join('\n');
}

function recCardHtml(r) {
  if (!LAST_REC || LAST_REC.recordId !== r.id) {
    return `<p class="small muted" style="margin:14px 0 0">🎙️ 내 목소리 녹음은 세션을 마친 직후 이 화면에서만 내려받을 수 있어요. (서버에 보관하지 않아요)</p>`;
  }
  const size = b => b.size > 1048576 ? (b.size / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(b.size / 1024)) + 'KB';
  return `<section class="card" style="margin-top:18px;border:2px solid var(--amber)">
    <h2 style="font-size:17px;margin:0 0 6px">🎙️ 내 목소리 녹음 내려받기</h2>
    <p class="notice" style="margin:0 0 12px"><strong>지금 바로 받으세요.</strong> 녹음은 서버에 저장하지 않아서, 이 화면을 떠나거나 새로고침하면 사라지고 <strong>다시 받을 수 없어요.</strong></p>
    <ul class="item-list">${LAST_REC.files.map((f, i) => `<li style="display:flex;justify-content:space-between;align-items:center;gap:10px">
      <span>${esc(f.name)} <span class="small muted">${size(f.blob)}</span></span>
      <button type="button" class="btn btn-sm ${LAST_REC.downloaded.has(i) ? '' : 'btn-primary'}" data-recdl="${i}">${LAST_REC.downloaded.has(i) ? '받음 ✓' : '내려받기'}</button></li>`).join('')}</ul>
    <div class="btn-row" style="margin-top:10px"><button type="button" class="btn btn-dark" id="rec-all">모두 내려받기 (${LAST_REC.files.length}개)</button></div>
  </section>`;
}

function viewResult(root) {
  const id = location.hash.split('/')[2];
  const r = DB.sessions.find(s => s.id === id) || DB.sessions[DB.sessions.length - 1];
  if (!r) { location.hash = '#/home'; return; }
  const lv = levelOf(r.level), cat = catOf(r.category);
  const tab = root.dataset.tab || 'grammar';
  const lists = {
    grammar: r.items.grammar.map(g => `<li><div class="from">${esc(g.from)}</div><div class="to">→ ${esc(g.to)}</div>${g.why ? `<div class="small muted">${esc(g.why)}</div>` : ''}</li>`),
    vocab: r.items.vocab.map(v => `<li><div class="to">${esc(v.expr)} <span class="muted" style="font-weight:400">— ${esc(v.ko)}</span></div>${v.ex ? `<div class="small muted">${esc(v.ex)}</div>` : ''}</li>`),
    pron: r.items.pron.map(p => `<li><div class="to">${esc(p.word)} <span class="muted" style="font-weight:400">${esc(p.ipa)} · ${p.first != null ? `${p.first}점 → ` : ''}${p.score}점</span></div>${p.tip ? `<div class="small muted">${esc(p.tip)}</div>` : ''}</li>`),
    into: (r.items.intonation || []).map(p => `<li><div class="to">${esc(p.sentence)} <span class="muted" style="font-weight:400">· ${p.first != null ? `${p.first}점 → ` : ''}${p.score}점</span></div>${p.tip ? `<div class="small muted">${esc(p.tip)}</div>` : ''}</li>`)
  };
  root.innerHTML = `
    <p class="muted" style="margin:0 0 10px">${fmtDate(r.date)} · ${esc(lv.name)} · ${esc(cat.name)} · ${r.chapterId.split('-').pop()}. ${esc(r.title)}</p>
    <section class="result-hero">
      <div><div style="opacity:.9">오늘 점수</div><div class="big">${r.total}<small>/20</small></div></div>
      <div class="sub"><span>대화 ${r.conv}/10</span><span>객관식 ${r.mc}/5</span><span>주관식 ${r.short}/5</span></div>
    </section>
    ${recCardHtml(r)}
    <div class="grid-2" style="margin-top:18px;align-items:start">
      <section class="card">
        <div class="segment" role="tablist" aria-label="오늘의 정리" style="margin-bottom:14px">
          <button type="button" role="tab" data-rt="grammar" aria-selected="${tab === 'grammar'}">Grammar</button>
          <button type="button" role="tab" data-rt="vocab" aria-selected="${tab === 'vocab'}">Vocabulary</button>
          <button type="button" role="tab" data-rt="pron" aria-selected="${tab === 'pron'}">Pronunciation</button>
          <button type="button" role="tab" data-rt="into" aria-selected="${tab === 'into'}">Intonation</button>
        </div>
        <ul class="item-list">${lists[tab].join('') || (tab === 'pron' && (r.items.intonation || []).length ? '<li class="muted">발음이 약한 단어가 없었어요. 👍</li>' : '') || '<li class="muted">이번 세션에는 항목이 없어요.</li>'}</ul>
      </section>
      <section class="card">
        <h2 style="font-size:17px;margin-bottom:10px">리포트</h2>
        <p class="muted small" style="margin:0 0 12px">리포트를 복사하거나 PDF·텍스트 파일로 저장하세요.</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="r-copy">리포트 복사</button>
          <button type="button" class="btn" id="r-pdf">PDF로 저장</button>
          <button type="button" class="btn" id="r-save">텍스트 파일 저장</button>
        </div>
        <div class="btn-row" style="margin-top:18px">
          <a class="btn" href="#/home">홈으로</a>
          <a class="btn btn-dark" href="#/score">점수 보기</a>
        </div>
      </section>
    </div>`;
  $$('[data-rt]', root).forEach(b => b.addEventListener('click', () => { root.dataset.tab = b.dataset.rt; viewResult(root); }));
  $$('[data-recdl]', root).forEach(b => b.addEventListener('click', () => {
    const i = +b.dataset.recdl; recDownload(LAST_REC.files[i]); LAST_REC.downloaded.add(i);
    b.textContent = '받음 ✓'; b.classList.remove('btn-primary');
  }));
  const ra = $('#rec-all', root); if (ra) ra.addEventListener('click', async () => {
    for (let i = 0; i < LAST_REC.files.length; i++) { recDownload(LAST_REC.files[i]); LAST_REC.downloaded.add(i); await sleep(600); }
    $$('[data-recdl]', root).forEach(b => { b.textContent = '받음 ✓'; b.classList.remove('btn-primary'); });
    toast('녹음을 모두 내려받았어요. 다운로드 폴더를 확인하세요.');
  });
  $('#r-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(reportText(r)); toast(`리포트를 복사했어요 · ${fmtClock(new Date())}`); }
    catch { toast('복사하지 못했어요. 파일 저장을 이용해 주세요.'); }
  });
  $('#r-pdf').addEventListener('click', () => printReport(r));
  $('#r-save').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([reportText(r)], { type: 'text/plain;charset=utf-8' }));
    a.download = `english-coach-${r.date.slice(0, 10)}.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  delete root.dataset.tab;
}

/* ───────────────────────── 점수 대시보드 ───────────────────────── */
const scoreFilter = { level: 'all', category: 'all', period: '30' };

function viewScore(root) {
  const f = scoreFilter;
  const since = f.period === 'all' ? 0 : Date.now() - Number(f.period) * 864e5;
  let rows = DB.sessions.filter(s => (f.level === 'all' || s.level === f.level) && (f.category === 'all' || s.category === f.category) && Date.parse(s.date) >= since);
  if (f.period === '7') rows = DB.sessions.filter(s => (f.level === 'all' || s.level === f.level) && (f.category === 'all' || s.category === f.category)).slice(-7);
  const totals = rows.map(r => r.total);
  root.innerHTML = `
    <h1 class="section-title" style="font-size:26px">점수</h1>
    <div class="filters" style="margin:12px 0 18px">
      <select id="f-level" aria-label="레벨"><option value="all">레벨: 전체</option>${LEVELS.map(l => `<option value="${l.id}" ${f.level === l.id ? 'selected' : ''}>${l.name}</option>`).join('')}</select>
      <select id="f-cat" aria-label="카테고리"><option value="all">카테고리: 전체</option>${CATEGORIES.map(c => `<option value="${c.id}" ${f.category === c.id ? 'selected' : ''}>${c.name}</option>`).join('')}</select>
      <select id="f-period" aria-label="기간">
        <option value="7" ${f.period === '7' ? 'selected' : ''}>최근 7회</option>
        <option value="30" ${f.period === '30' ? 'selected' : ''}>최근 30일</option>
        <option value="all" ${f.period === 'all' ? 'selected' : ''}>전체</option>
      </select>
    </div>
    <div class="grid-4">
      <div class="stat card"><div class="label">누적 평균</div><div class="value">${totals.length ? avg(totals).toFixed(1) : '-'}<small>/20</small></div></div>
      <div class="stat card"><div class="label">최근 7회 평균</div><div class="value">${totals.length ? avg(totals.slice(-7)).toFixed(1) : '-'}<small>/20</small></div></div>
      <div class="stat card"><div class="label">최고점</div><div class="value">${totals.length ? Math.max(...totals) : '-'}<small>/20</small></div></div>
      <div class="stat card"><div class="label">세션 수</div><div class="value">${rows.length}</div></div>
    </div>
    <section class="card chart-wrap" style="margin-top:18px">
      <h2 style="font-size:17px;margin-bottom:8px">${rows.length >= 2 ? `합계 ${rows[0].total}점 → ${rows[rows.length - 1].total}점` : '세션별 점수'}</h2>
      ${rows.length ? lineChart(rows) : '<p class="muted">아직 기록이 없어요. 세션을 끝내면 여기에 쌓여요.</p>'}
      <div class="legend">
        <span><i style="border-color:var(--blue)"></i>합계 /20</span>
        <span><i style="border-color:#6B7280"></i>대화 /10</span>
        <span><i style="border-color:#9CA3AF;border-top-style:dashed"></i>객관식 /5</span>
        <span><i style="border-color:#9CA3AF;border-top-style:dotted"></i>주관식 /5</span>
      </div>
    </section>
    <div class="grid-2" style="margin-top:18px;align-items:start">
      <section class="card">
        <h2 style="font-size:17px;margin-bottom:12px">챕터 진도</h2>
        ${LEVELS.map(l => `<div style="margin-bottom:12px"><strong style="font-size:14px">${l.name}</strong>
          ${CATEGORIES.map(c => {
            const n = CHAPTERS.filter(x => x.level === l.id && x.category === c.id && bestScore(x.id) !== null).length;
            return `<div class="bars" style="grid-template-columns:150px minmax(0,1fr) 44px;margin-top:6px"><span class="small">${c.name}</span><span class="progress"><span style="width:${n * 5}%"></span></span><span class="small">${n}/20</span></div>`;
          }).join('')}</div>`).join('')}
      </section>
      <section class="card">
        <h2 style="font-size:17px;margin-bottom:6px">리포트 기록</h2>
        ${rows.length ? `<table class="hist"><thead><tr><th>날짜</th><th>챕터</th><th>점수</th></tr></thead><tbody>
          ${rows.slice().reverse().slice(0, 15).map(r => `<tr><td>${fmtDate(r.date)}</td><td><a href="#/result/${r.id}">${esc(r.title)}</a></td><td>${r.total}/20</td></tr>`).join('')}
        </tbody></table>` : '<p class="muted">기록이 없어요.</p>'}
      </section>
    </div>`;
  $('#f-level').addEventListener('change', e => { f.level = e.target.value; viewScore(root); });
  $('#f-cat').addEventListener('change', e => { f.category = e.target.value; viewScore(root); });
  $('#f-period').addEventListener('change', e => { f.period = e.target.value; viewScore(root); });
}

function lineChart(rows) {
  const W = 1000, H = 300, L = 44, R = 20, T = 16, B = 40;
  const n = rows.length;
  const x = i => n === 1 ? L + (W - L - R) / 2 : L + i * (W - L - R) / (n - 1);
  const y = v => T + (H - T - B) * (1 - v / 20);
  const line = (key, color, width, dash) => `<polyline fill="none" stroke="${color}" stroke-width="${width}" ${dash ? `stroke-dasharray="${dash}"` : ''} stroke-linejoin="round" points="${rows.map((r, i) => `${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(' ')}"/>`;
  const grid = [0, 5, 10, 15, 20].map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#E5E7EB"/><text x="${L - 10}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="#4B5563">${v}</text>`).join('');
  const step = Math.ceil(n / 10);
  const xl = rows.map((r, i) => i % step === 0 || i === n - 1 ? `<text x="${x(i)}" y="${H - 14}" text-anchor="middle" font-size="12" fill="#4B5563">${fmtDate(r.date).replace('월 ', '/').replace('일', '')}</text>` : '').join('');
  const dots = rows.map((r, i) => `<circle cx="${x(i)}" cy="${y(r.total)}" r="4.5" fill="#1D4ED8"><title>${fmtDate(r.date)} ${esc(r.title)}: 합계 ${r.total}, 대화 ${r.conv}, 객관식 ${r.mc}, 주관식 ${r.short}</title></circle>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="세션별 점수 꺾은선 그래프">${grid}${xl}
    ${line('short', '#9CA3AF', 1.5, '2 3')}${line('mc', '#9CA3AF', 1.5, '6 4')}${line('conv', '#6B7280', 1.5)}${line('total', '#1D4ED8', 3)}${dots}</svg>`;
}

/* ───────────────────────── 설정 ───────────────────────── */
function viewSettings(root) {
  const s = DB.settings;
  loadVoices();
  root.innerHTML = `
    <h1 class="section-title" style="font-size:26px">설정</h1>
    <div class="grid-2" style="margin-top:16px;align-items:start">
      <section class="card">
        <h2 style="font-size:17px;margin-bottom:14px">내 계정</h2>
        <p style="margin:0 0 6px"><strong>${esc((ACCOUNT.me && ACCOUNT.me.nickname) || '')}</strong> <span class="muted small">(무작위 닉네임)</span></p>
        ${(() => {
          const sub = ACCOUNT.me && ACCOUNT.me.subscription;
          if (!sub) return '<p class="muted">구독 정보가 없어요.</p>';
          const p = PLAN_OF(sub.plan);
          return `<p style="margin:0 0 6px">요금제: <strong>${esc(p ? p.name + ' · ' + p.dsc : sub.plan)}</strong></p>
            <p style="margin:0 0 6px">이용 기간: ${fmtYmd(sub.periodStart)} ~ ${fmtYmd(sub.periodEnd)}${p && p.kind === 'pass' ? ' <span class="muted">(단건 · 자동결제 없음)</span>' : sub.cancelAtPeriodEnd ? ' <span style="color:var(--amber)">(해지 예약됨)</span>' : ''}</p>
            <p class="small muted" style="margin:0 0 12px">${usageLine()}</p>`;
        })()}
        <div class="btn-row">
          <a class="btn btn-primary" href="pricing.html">구독 관리</a>
          <button type="button" class="btn" id="a-logout">로그아웃</button>
          <button type="button" class="btn" id="a-delete" style="color:var(--red)">회원 탈퇴</button>
        </div>
        <p class="notice" style="margin-top:14px">대화에 실명, 회사·고객사 이름, 실제 금액은 말하지 마세요. 공정 사용 정책은 <a href="terms.html#fair-use">이용약관</a>에 있어요.</p>
      </section>
      <section class="card">
        <h2 style="font-size:17px;margin-bottom:14px">음성</h2>
        <div class="form-row">
          <label for="s-voice">미국식 영어 목소리</label>
          <select id="s-voice">
            <option value="">자동 선택</option>
            ${voices.map(v => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === s.voiceURI ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}
          </select>
          <span class="hint">${voices.length ? `영어(미국) 목소리 ${voices.length}개를 찾았어요.` : '영어(미국) 목소리가 없어요. Windows 설정 › 시간 및 언어 › 음성에서 영어(미국) 음성을 추가하세요.'}</span>
        </div>
        <div class="form-row">
          <label for="s-rate">말 속도 <span id="s-rate-v">${s.rate}</span></label>
          <input id="s-rate" type="range" min="0.7" max="1.2" step="0.05" value="${s.rate}">
        </div>
        <div class="btn-row"><button type="button" class="btn" id="s-voice-test">목소리 들어보기</button></div>
        <p class="small muted" style="margin:12px 0 0">음성 인식: ${SR ? '<span style="color:var(--green);font-weight:700">사용 가능</span>' : '<span style="color:var(--red);font-weight:700">지원 안 됨 — Chrome 또는 Edge를 쓰세요</span>'}</p>

        <h2 style="font-size:17px;margin:24px 0 10px">학습 기록</h2>
        <p class="small muted" style="margin:0 0 10px">세션 ${DB.sessions.length}회가 이 브라우저에 저장돼 있어요.</p>
        <div class="btn-row">
          <button type="button" class="btn" id="d-export">기록 내보내기</button>
          <label class="btn" for="d-import" style="cursor:pointer">기록 가져오기</label>
          <input id="d-import" type="file" accept="application/json" class="sr">
          <button type="button" class="btn" id="d-reset" style="color:var(--red)">기록 모두 지우기</button>
        </div>
      </section>
    </div>
    <section class="card" style="margin-top:18px">
      <h2 style="font-size:17px;margin-bottom:6px">내 직업·업무 분야</h2>
      <p class="small muted" style="margin:0 0 14px">여기 적은 내용에 맞춰 Erun의 대화 상황과 맞춤 과정 20개 챕터가 바뀌어요. 대학생이면 Business English 대신 Academic English가 돼요. 회사명이나 실명은 적지 마세요.</p>
      <div class="form-row">
        <label for="s-profile">직업과 하는 일</label>
        <textarea id="s-profile" class="answer" style="min-height:80px" placeholder="직업과 자주 하는 일을 적어 주세요">${esc(s.profile || '')}</textarea>
        <span class="hint">구체적으로 적을수록 좋아요: 직무, 자주 하는 일, 만나는 사람(고객·상사·해외 팀), 쓰는 도구. (예: 반도체 회사 해외영업 담당. 미국 고객사와 화상회의, 견적·납기 협상, 클레임 대응을 해요.) 대학생이면 전공도 적어 주세요. (예: 대학생, 경영학 전공) 이 앱은 만 18세 이상만 쓸 수 있어요.</span>
      </div>
      <p class="small" id="p-state" style="margin:0 0 12px">${hasBiz()
        ? `지금 내용으로 만든 <strong>맞춤 ${esc(catOf('business').name)} 챕터</strong>를 쓰고 있어요. (${fmtDate(DB.data.bizCustom.createdAt)} 저장)`
        : '<span style="color:var(--amber);font-weight:700">아직 맞춤 챕터를 만들지 않았어요.</span> 하는 일을 적고 아래 버튼을 눌러 주세요.'}</p>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" id="p-build">저장하고 맞춤 챕터 만들기</button>
      </div>
      <p class="small muted" style="margin:12px 0 0">맞춤 챕터를 새로 만들면 그 전 챕터의 진도 표시는 사라져요. 점수 기록은 점수 화면에 그대로 남아요.</p>
    </section>`;

  const saveForm = () => {
    s.voiceURI = $('#s-voice').value;
    s.rate = Number($('#s-rate').value);
    DB.save();
  };
  $('#a-logout').addEventListener('click', async () => { await window.FB.signOut(); location.href = 'index.html'; });
  $('#a-delete').addEventListener('click', async e => {
    if (!confirm('정말 탈퇴할까요? 구독이 바로 해지되고 계정 정보가 삭제돼요. 이 기기의 학습 기록도 지워요.')) return;
    const b = e.currentTarget; b.disabled = true; b.textContent = '처리 중…';
    try {
      await window.FB.call('deleteAccount', {});
      try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
      await window.FB.signOut().catch(() => {});
      alert('탈퇴가 완료됐어요. 그동안 이용해 주셔서 고마워요.');
      location.href = 'index.html';
    } catch (err) { toast(err.message, 6000); b.disabled = false; b.textContent = '회원 탈퇴'; }
  });
  $('#p-build').addEventListener('click', async e => {
    const b = e.currentTarget;
    const v = $('#s-profile').value.trim();
    if (!v) { toast('직업이나 업무 분야를 적어 주세요.'); return; }
    saveForm();
    if (hasBiz() && v === profileText() && !confirm('같은 내용으로 만든 챕터가 이미 있어요. 새로 만들까요? 진도 표시는 0부터 다시 시작해요.')) return;
    s.profile = v; DB.save();
    const today = new Date().toISOString().slice(0, 10);
    const bc = DB.data.bizBuilds && DB.data.bizBuilds.day === today ? DB.data.bizBuilds.n : 0;
    if (bc >= 3) { toast('맞춤 챕터는 하루 3번까지 다시 만들 수 있어요. (공정 사용 정책)'); return; }
    DB.data.bizBuilds = { day: today, n: bc + 1 }; DB.save();
    b.disabled = true; b.innerHTML = '<span class="spinner"></span> 맞춤 챕터 20개를 만드는 중…';
    try { const ac = await buildBizChapters(); toast(`${ac ? 'Academic' : 'Business'} English 챕터 20개를 만들었어요.`); viewSettings(root); openCourse(DB.settings.level, 'business'); }
    catch (err) { toast(err.message, 7000); applyProfile(); b.disabled = false; b.textContent = '저장하고 맞춤 챕터 만들기'; }
  });
  $('#s-rate').addEventListener('input', e => { $('#s-rate-v').textContent = e.target.value; saveForm(); });
  $('#s-voice').addEventListener('change', saveForm);
  $('#s-voice-test').addEventListener('click', () => { saveForm(); speak("Hi, I'm Erun. Let's practice American English together."); });
  $('#d-export').addEventListener('click', () => {
    const a = document.createElement('a');
    const data = { sessions: DB.sessions, meta: DB.data.meta, exportedAt: new Date().toISOString() };
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    a.download = 'english-coach-records.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#d-import').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const d = JSON.parse(await file.text());
      if (!Array.isArray(d.sessions)) throw new Error('형식이 맞지 않아요');
      const ids = new Set(DB.sessions.map(x => x.id));
      d.sessions.forEach(x => { if (!ids.has(x.id)) DB.sessions.push(x); });
      DB.sessions.sort((a, b) => a.date.localeCompare(b.date));
      Object.assign(DB.data.meta, d.meta || {});
      DB.save(); toast('기록을 가져왔어요.'); viewSettings(root);
    } catch (err) { toast('가져오지 못했어요: ' + err.message); }
  });
  $('#d-reset').addEventListener('click', () => {
    if (!confirm('학습 기록과 점수를 모두 지울까요? 되돌릴 수 없어요.')) return;
    DB.data.sessions = []; DB.save(); toast('기록을 지웠어요.'); viewSettings(root);
  });
}

/* ───────────────────────── 시작 ───────────────────────── */
/* Small Talk 구성 변경(뉴스 10 + 잡담 10 → 뉴스 3 + 잡담 17)에 맞춰 예전 기록 번호를 옮김 */
(function migrateSmallTalk() {
  if (DB.data.smallV2) return;
  DB.sessions.forEach(x => {
    const m = /^(\w+)-small-(\d+)$/.exec(x.chapterId || '');
    if (!m) return;
    const n = Number(m[2]);
    if (n >= 11) x.chapterId = `${m[1]}-small-${n - 7}`;          // 잡담 11~20 → 4~13
    else if (n >= 4) x.chapterId = `${m[1]}-small-oldnews-${n}`;  // 예전 뉴스 4~10번은 진도에서 제외
  });
  Object.keys(DB.data.meta).forEach(k => { if (/-small-/.test(k)) delete DB.data.meta[k]; });
  delete DB.data.news; // 새 형식(단어 뜻 포함)으로 다시 검색
  DB.data.smallV2 = true;
  DB.save();
})();
/* 예전 버전 사용자: 프로필을 회계사 내용으로 저장하고, 기존 회계사 Business 챕터(data.js)를 내 맞춤 챕터로 옮김 */
(function migrateProfile() {
  if (DB.data.profileV2) return;
  if (DB.existed && !profileText()) {
    DB.settings.profile = LEGACY_PROFILE;
    const rows = [];
    for (let n = 1; n <= 20; n++) {
      const t = lv => CHAPTERS.find(c => c.id === `${lv}-business-${n}`).title;
      rows.push([t('beginner'), t('intermediate'), t('advanced'), BUSINESS_AREAS[n - 1]]);
    }
    DB.data.bizCustom = { profile: LEGACY_PROFILE, kind: 'work', rows, ver: 0, createdAt: new Date().toISOString() };
  }
  DB.data.profileV2 = true;
  DB.save();
})();
applyProfile();
applyNews();
gate().then(ok => { if (ok) navigate(); });
