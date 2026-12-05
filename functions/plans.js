// 요금제 — assets/config.js 의 plans 와 반드시 같은 값으로 맞춰요. (서버 값이 실제 결제·한도의 기준)
module.exports = {
  daily: { id: 'daily', name: 'Daily', price: 60000, perDay: 1, perCycle: 31 },
  flex: { id: 'flex', name: 'Flex', price: 60000, perDay: 3, perCycle: 25 }
};
