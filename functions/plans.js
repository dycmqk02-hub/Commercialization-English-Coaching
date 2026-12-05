// dayUnit: 환불 시 경과 1일 금액 (월 요금제는 달의 실제 일수와 관계없이 30일로 계산 → 60,000 ÷ 30)
// 요금제 — assets/config.js 의 plans 와 반드시 같은 값으로 맞춰요. (서버 값이 실제 결제·한도·환불의 기준)
module.exports = {
  daily: { id: 'daily', kind: 'sub', name: 'Daily', price: 60000, months: 1, perDay: 1, perCycle: 31, refundUnit: 2000, dayUnit: 2000 },
  flex: { id: 'flex', kind: 'sub', name: 'Flex', price: 60000, months: 1, perDay: 3, perCycle: 25, refundUnit: 2400, dayUnit: 2000 },
  pass7: { id: 'pass7', kind: 'pass', name: '면접 7일 패스', price: 63000, days: 7, perDay: 10, perCycle: 60, refundUnit: 1050, dayUnit: 9000, onlyCategory: 'interview' },
  daily_year: { id: 'daily_year', kind: 'sub', name: 'Daily 연간', price: 700000, months: 12, perDay: 1, perCycle: 31, refundUnit: 2000, dayUnit: 1944, hidden: true },
  flex_year: { id: 'flex_year', kind: 'sub', name: 'Flex 연간', price: 700000, months: 12, perDay: 3, perCycle: 25, refundUnit: 2400, dayUnit: 1944, hidden: true }
};
