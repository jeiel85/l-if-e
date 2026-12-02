// 장기 플레이 비용 측정 (#5): 수백~수천 주를 살았을 때 진행 저장(JSON 직렬화)·완료 기록 복사·
// 보관 크기가 얼마나 되는지 잰다. 사용: node scripts/measure-long-life.mjs [주 수...]
import { ACTIONS, createLife, takeAction, currentEvent, resolveEvent, requirements } from '../game/dist/life-engine.js';

const ids = Object.keys(ACTIONS);
function live(weeks, seed = 7) {
  let state = createLife(seed), pick = seed;
  while (state.week < weeks) {
    pick = (Math.imul(pick, 1664525) + 1013904223) >>> 0;
    if (state.pending) {
      const options = currentEvent(state).options;
      const allowed = options.map((o, i) => [o, i]).filter(([o]) => !requirements(state, o).length && !o.finish);
      state = resolveEvent(state, allowed[pick % allowed.length][1]);
      continue;
    }
    const doable = ids.filter(id => !requirements(state, ACTIONS[id]).length);
    state = takeAction(state, doable[pick % doable.length]);
  }
  return state;
}
const time = (fn, n = 200) => { fn(); const t = performance.now(); for (let i = 0; i < n; i++) fn(); return (performance.now() - t) / n; };
const weeksList = process.argv.slice(2).map(Number).filter(Boolean);
console.log('weeks | log entries | life JSON KB | stringify ms | structuredClone ms | 20 lives JSON KB | stringify(20 lives) ms');
for (const weeks of weeksList.length ? weeksList : [100, 500, 1000, 3000]) {
  const state = live(weeks);
  const json = JSON.stringify(state);
  const lives = Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, date: new Date().toISOString(), state }));
  const livesJson = JSON.stringify(lives);
  console.log([
    weeks, state.log.length, (json.length * 2 / 1024).toFixed(0), time(() => JSON.stringify(state)).toFixed(3),
    time(() => structuredClone(state)).toFixed(3), (livesJson.length * 2 / 1024).toFixed(0), time(() => JSON.stringify(lives), 20).toFixed(2),
  ].join(' | '));
}
