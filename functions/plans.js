// 요금제 — assets/config.js 의 plans 와 반드시 같은 값으로 맞춰요. (서버 값이 실제 결제·한도·환불의 기준)
module.exports = {
  daily: { id: 'daily', kind: 'sub', name: 'Daily', price: 60000, months: 1, perDay: 1, perCycle: 31, refundUnit: 2000 },
  flex: { id: 'flex', kind: 'sub', name: 'Flex', price: 60000, months: 1, perDay: 3, perCycle: 25, refundUnit: 2400 },
  pass7: { id: 'pass7', kind: 'pass', name: '면접 7일 패스', price: 105000, days: 7, perDay: 10, perCycle: 60, refundUnit: 1750, onlyCategory: 'interview' },
  daily_year: { id: 'daily_year', kind: 'sub', name: 'Daily 연간', price: 700000, months: 12, perDay: 1, perCycle: 31, refundUnit: 2000, hidden: true },
  flex_year: { id: 'flex_year', kind: 'sub', name: 'Flex 연간', price: 700000, months: 12, perDay: 3, perCycle: 25, refundUnit: 2400, hidden: true }
};
