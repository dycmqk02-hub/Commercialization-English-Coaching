/* English Coach PC — 챕터 데이터 (3레벨 × 4카테고리 × 20챕터 = 240) */
'use strict';

const LEVELS = [
  { id: 'beginner', name: 'Beginner', cefr: 'A2', ko: '짧은 문장으로 기본적인 일상 표현' },
  { id: 'intermediate', name: 'Intermediate', cefr: 'B1–B2', ko: '익숙한 주제로 의견을 말하고 이유를 설명' },
  { id: 'advanced', name: 'Advanced', cefr: 'C1', ko: '추상적인 주제, 뉘앙스, 격식 있는 표현' }
];

const CATEGORIES = [
  { id: 'daily', name: 'Daily Conversation', ko: '일상회화', dsc: '식당·병원·은행처럼 미국 생활에서 부딪히는 상황을 해결하는 대화', tag: 'free' },
  { id: 'small', name: 'Small Talk', ko: '스몰토크', dsc: '오늘의 뉴스 3개 + 미국인이 자주 하는 잡담 화제 17개', tag: 'hot' },
  { id: 'business', name: 'Business English', ko: '비즈니스', dsc: '내 직업에 맞춘 업무 영어 (설정에서 직업 입력)', tag: 'new' },
  { id: 'interview', name: 'Job Interview', ko: '영어 면접', dsc: '자기소개부터 압박 질문·연봉 협상까지, 내 직무에 맞춘 영어 면접 연습', tag: 'hot' }
];

/* [Beginner, Intermediate, Advanced] */
const CHAPTERS_RAW = {
  daily: [
    ['Introducing yourself', 'Getting to know a new neighbor', 'Making a first impression at a party'],
    ['Ordering at a café', 'Customizing an order, dietary needs', 'Fixing a wrong order politely'],
    ['Ordering at a restaurant', 'Splitting the check and tipping', 'Complaining about service tactfully'],
    ['Grocery shopping', 'Comparing products and deals', 'Returning a defective item'],
    ['Asking for directions', 'Using transit and transfers', 'Handling a missed connection'],
    ['Taking a taxi or Uber', 'Renting a car', 'Reporting a minor car accident'],
    ['Hotel check-in', 'Requesting a room change', 'Negotiating a refund for a bad stay'],
    ['At the airport', 'Flight delays and rebooking', 'Filing a lost luggage claim'],
    ["Booking a doctor's appointment", 'Describing symptoms', 'Discussing treatment and insurance'],
    ['At the pharmacy', 'Asking about side effects', 'Sorting out a prescription problem'],
    ['Shopping for clothes and sizes', 'Exchanges and store policies', 'Disputing a charge'],
    ['Opening a bank account', 'Credit cards and fees', 'Reporting fraud on your card'],
    ['Mailing a package', 'Tracking a late delivery', 'Claiming a damaged package'],
    ['Getting a phone plan', 'Troubleshooting with customer service', 'Canceling a contract'],
    ['Viewing an apartment', 'Understanding a lease', 'Resolving a repair dispute with a landlord'],
    ['At the hair salon', 'Describing the style you want', 'Fixing a bad haircut'],
    ['Making plans with friends', 'Rescheduling plans', 'Declining an invitation gracefully'],
    ['Joining a gym', 'Setting goals with a trainer', 'Canceling a membership'],
    ['Calling 911', 'Reporting a lost wallet', 'Filing a police report for theft'],
    ['At the DMV', 'Government paperwork and appointments', 'Jury duty and civic duties']
  ],
  small: [
    ...Array.from({ length: 3 }, (_, i) => {
      const t = `Today's News #${i + 1}`;
      return [t, t, t];
    }),
    ['Weather: today and the forecast', 'Weather: seasons and regions', 'Weather: climate and daily life'],
    ['Weekend plans', 'Weekend plans: what you did last weekend', 'Weekend plans: work-life balance'],
    ['Sports: your favorite team', 'Sports: talking about a game', 'Sports: athletes and league issues'],
    ['TV shows: what you watch', 'TV shows: recommendations and reviews', 'TV shows: critiquing a series'],
    ['Food: what you like', 'Food: restaurant recommendations', 'Food: comparing food cultures'],
    ['Travel: places you have been', 'Travel: plans and stories', 'Travel: philosophy and overtourism'],
    ['Pets: your pet', 'Pets: funny pet stories', 'Pets: adoption and responsibility'],
    ['Hobbies: what you do for fun', 'Hobbies: how you got started', 'Hobbies: what they mean to you'],
    ['Holidays: what you do on holidays', 'Holidays: family traditions', 'Holidays: commercialization'],
    ['Work and commute', 'Work: remote work experiences', 'Work: the future of work'],
    ['Coffee: your morning routine', 'Coffee: favorite coffee shops and orders', 'Coffee culture and daily habits'],
    ['Movies: what you watched recently', 'Movies: recommending a movie', 'Movies: reviews, awards and streaming'],
    ['Music: what you listen to', 'Music: concerts and live shows', 'Music: tastes across generations'],
    ['Your neighborhood', 'Home: moving and renovation stories', 'Housing: city life vs the suburbs'],
    ['Exercise: staying active', 'Fitness: gym routines and running', 'Wellness: sleep, stress and burnout'],
    ['Shopping: what you bought', 'Shopping: deals and Black Friday', 'Shopping: online vs in-store habits'],
    ['Tech: your phone and favorite apps', 'Tech: new gadgets and smart homes', 'Tech: screen time and digital habits']
  ],
  // Business: 실제 챕터는 설정의 '내 직업·업무 분야'로 만들어짐. 아래 목록은 예전 버전(회계사) 사용자의 기록을 옮길 때만 씀
  interview: [
    ['Introducing yourself in an interview', 'Walking through your resume', 'Delivering a compelling elevator pitch'],
    ['Why do you want this job?', 'Why this company and this role', "Aligning your goals with the company's strategy"],
    ['Talking about your strengths', 'Strengths with concrete examples', 'Strengths that set you apart'],
    ['Talking about a weakness', 'Weaknesses and how you improve', 'Turning a weakness into a growth story'],
    ['Describing your past job', 'Explaining your responsibilities', 'Quantifying your impact'],
    ['Talking about teamwork', 'A time you worked on a team', 'Leading a cross-functional team'],
    ['Solving a problem at work', 'A challenge you overcame (STAR)', 'A complex problem with trade-offs'],
    ['Talking about a mistake', 'Learning from a failure', 'Owning a high-stakes failure'],
    ['Working with a difficult coworker', 'Resolving a conflict', 'Managing conflict with senior stakeholders'],
    ['Talking about your skills', 'Technical skills for the role', 'Deep-dive technical questions'],
    ['Where do you see yourself in 5 years?', 'Your career goals', 'Long-term vision and leadership'],
    ['Working under pressure', 'Meeting tight deadlines', 'Prioritizing competing demands'],
    ['Why are you leaving your job?', 'Explaining a career change', 'Explaining gaps and pivots'],
    ['Answering a salary question', 'Discussing salary expectations', 'Negotiating an offer'],
    ['Video interview basics', 'Answering on Zoom or Teams', 'Handling technical issues gracefully'],
    ['Asking the interviewer questions', 'Smart questions to ask', 'Questions that show strategic thinking'],
    ['A phone screening call', 'A recruiter screening', 'A screening with the hiring manager'],
    ['What would you do if…?', 'Situational questions', 'Solving a live case question'],
    ['A panel interview', 'Answering several interviewers', 'A final-round panel with executives'],
    ['Ending the interview', 'Thank-you email and follow-up call', 'Handling the offer call']
  ],
  business: [
    ['Introducing yourself as an auditor', 'Introducing the engagement team at kickoff', 'Presenting the audit approach to the audit committee'],
    ['Sending a Teams meeting invite', 'Scheduling across time zones with the client and component teams', 'Rescheduling a meeting with the CFO diplomatically'],
    ['Opening a Teams call: sound check and agenda', 'Leading a Teams kickoff meeting', 'Facilitating a Teams call with the client, component auditors and IT specialists'],
    ['Screen sharing and fixing tech issues', 'Managing questions, time and the parking lot', 'Steering a tense Teams meeting back on track'],
    ['Closing the call and confirming next steps', 'Summarizing action items, owners and due dates', 'Presenting the meeting summary to the engagement partner'],
    ['Asking a staff member to send an email', 'Delegating a PBC request email with clear instructions', 'Delegating a sensitive email to the client and setting expectations'],
    ['Checking whether staff sent the email', 'Following up on overdue work with your team', 'Addressing repeated delays with a team member'],
    ['Telling your manager the email was sent', 'Updating your manager on open items', 'Escalating an issue to the engagement partner'],
    ['Requesting documents from the client (PBC list)', 'Chasing late PBC items politely', 'Pushing back when the client keeps missing deadlines'],
    ['Asking basic process questions', 'Performing a walkthrough of the revenue process', 'Probing inconsistencies found in a walkthrough'],
    ['Explaining how you select samples', 'Discussing control test results and exceptions', 'Evaluating a control deficiency with management'],
    ['Asking for user access lists', 'Testing user access reviews and terminations', 'Discussing segregation of duties conflicts with IT'],
    ['Asking about system changes', 'Testing program change management', 'Challenging weak change controls'],
    ['Asking for system reports', 'Validating key reports (IPE) for completeness and accuracy', 'Discussing SOC 1 reports and complementary user entity controls'],
    ['Asking for invoices and supporting evidence', 'Discussing proposed audit adjustments', 'Negotiating audit adjustments with the CFO'],
    ['Explaining materiality in simple terms', 'Discussing accounting estimates and assumptions', "Challenging management's impairment and going concern assumptions"],
    ['Responding to review notes', 'Clearing review notes with your manager', 'Leading an engagement quality review discussion'],
    ['Explaining independence confirmations', 'Consulting on a difficult accounting issue', 'Running a root cause analysis of an inspection finding (ISQM 1)'],
    ['Thanking the client at the end of fieldwork', 'Presenting management letter points', 'Presenting key audit matters to the audit committee'],
    ['Onboarding a new team member', 'Giving feedback to a staff auditor', 'Coaching in a performance review']
  ]
};

const BUSINESS_AREAS = ['소개', 'Teams 초대', 'Teams 시작', 'Teams 진행', 'Teams 마무리', '이메일 지시', '직원 확인', '상사 보고', '고객 요청', '회계감사', '통제테스트', '전산감사', '전산감사', '전산감사', '실증절차', '회계추정', '품질관리', '품질관리', '결과 보고', '팀 관리'];

function buildChapters() {
  const list = [];
  LEVELS.forEach((lv, li) => {
    CATEGORIES.forEach(cat => {
      CHAPTERS_RAW[cat.id].forEach((row, i) => {
        const isNews = cat.id === 'small' && i < 3;
        list.push({
          id: `${lv.id}-${cat.id}-${i + 1}`,
          level: lv.id,
          category: cat.id,
          number: i + 1,
          title: row[li],
          area: cat.id === 'business' ? BUSINESS_AREAS[i] : '',
          news: isNews
        });
      });
    });
  });
  return list;
}

const CHAPTERS = buildChapters();
