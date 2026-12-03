// 브라우저 플레이 회귀 시나리오 (#1): 화면 전환 · 새로고침 복원 · 클립보드 대체 동작.
import { test, expect } from '@playwright/test';
import { ACTIONS, LIVES_KEY, createLife, takeAction, currentEvent, resolveEvent, requirements, recordLife } from '../game/dist/life-engine.js';

// 정해진 시드로 목표에 도달할 때까지 살아 본 뒤 기록한 삶(완성 기록 화면용).
function finishedLife(seed = 42) {
  const ids = Object.keys(ACTIONS);
  let state = createLife(seed), pick = seed;
  for (let step = 0; !(state.achieved && !state.pending); step++) {
    if (step > 5000) throw new Error('목표에 도달하지 못했습니다');
    pick = (Math.imul(pick, 1664525) + 1013904223) >>> 0;
    if (state.pending) {
      const options = currentEvent(state).options.map((o, i) => [o, i]).filter(([o]) => !requirements(state, o).length && !o.finish);
      state = resolveEvent(state, options[pick % options.length][1]);
      continue;
    }
    const doable = ids.filter(id => !requirements(state, ACTIONS[id]).length);
    state = takeAction(state, doable[pick % doable.length]);
  }
  return recordLife(state);
}

async function seedRecord(page) {
  const state = finishedLife();
  await page.goto('/');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [LIVES_KEY, JSON.stringify([{ key: 'e2e', date: '2026-12-03T00:00:00.000Z', state }])]);
  // 같은 문서 안의 해시 이동은 저장소를 다시 읽지 않으므로 새로 불러온다.
  await page.goto('/#records');
  await page.reload();
  await expect(page.locator('#record-count')).toHaveText('1');
  await page.locator('[data-life-record="0"]').click();
  return state;
}

test('홈 → 플레이 → 기록 → 재료 화면을 오가고 뒤로 가기도 화면을 되돌린다', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('선택으로 다시 쓰는 삶 · 갈림');
  await expect(page.locator('[data-nav="home"]')).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: '이 삶에 들어가기' }).click();
  await expect(page).toHaveURL(/#play$/);
  await expect(page).toHaveTitle('지금 살아가는 삶 · 갈림');
  await expect(page.locator('#life-room')).toBeVisible();
  await expect(page.locator('#elapsed-weeks')).toHaveText('살아온 0주');

  await page.locator('[data-nav="records"]').click();
  await expect(page.getByRole('heading', { level: 1, name: '당신이 남긴 삶' })).toBeVisible();
  await expect(page.locator('[data-nav="records"]')).toHaveAttribute('aria-current', 'page');

  await page.locator('[data-nav="about"]').click();
  await expect(page.getByRole('heading', { level: 1, name: '선택이 모여, 삶이 됩니다.' })).toBeVisible();
  await expect(page.locator('[data-nav="records"]')).not.toHaveAttribute('aria-current', 'page');

  await page.goBack();
  await expect(page).toHaveURL(/#records$/);
  await expect(page.getByRole('heading', { level: 1, name: '당신이 남긴 삶' })).toBeVisible();
  await page.goBack();
  await expect(page.locator('#life-room')).toBeVisible();
});

test('한 주의 행동과 입력 중인 공책 제목이 새로고침 뒤에도 남는다', async ({ page }) => {
  await page.goto('/#play');
  await expect(page.locator('#elapsed-weeks')).toHaveText('살아온 0주');
  await page.locator('[data-activity]:not(:disabled)').first().click();
  await expect(page.locator('#elapsed-weeks')).toHaveText('살아온 1주');
  // 첫 주에 사건이 열렸다면 미뤄 두고 공책을 연다.
  if (await page.locator('#event-dialog').evaluate(d => d.open)) await page.locator('#event-dialog [value="later"]').click();

  await page.locator('[data-action="notebook"]').click();
  // 제목은 입력이 멈춘 뒤 저장한다. 그 전에 새로고침해도 탭을 떠날 때(pagehide·visibilitychange) 저장해야 한다.
  await page.locator('#book-title').fill('비 오는 창가');
  await page.reload();

  await expect(page).toHaveURL(/#play$/);
  await expect(page.locator('#elapsed-weeks')).toHaveText('살아온 1주');
  await expect(page.locator('#room-project')).toHaveText('작업 노트 《비 오는 창가》');
});

test('클립보드를 쓸 수 없으면 기록 글을 선택해 복사할 수 있는 창을 연다', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new DOMException('blocked', 'NotAllowedError')) },
    });
  });
  const state = await seedRecord(page);
  await page.locator('[data-action="copy-record"]').click();

  const dialog = page.locator('#record-dialog');
  await expect(dialog).toBeVisible();
  const text = page.locator('#record-text');
  await expect(text).toHaveValue(new RegExp(`^갈림 · .+\\n살아온 ${state.week}주`));
  await expect(text).toHaveValue(/「갈림」 © 2026 jeiel85 · CC BY 4\.0/);
  // 전체가 선택돼 있어야 사용자가 바로 복사할 수 있다.
  expect(await text.evaluate(t => [t.selectionStart, t.selectionEnd, t.value.length])).toEqual([0, (await text.inputValue()).length, (await text.inputValue()).length]);
  await dialog.getByRole('button', { name: '닫기' }).click();
  await expect(dialog).toBeHidden();
});

test('클립보드를 쓸 수 있으면 바로 복사하고 알린다', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const state = await seedRecord(page);
  await page.locator('[data-action="copy-record"]').click();
  await expect(page.locator('#notice')).toHaveText('삶의 기록을 복사했어요.');
  await expect(page.locator('#record-dialog')).toBeHidden();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(`살아온 ${state.week}주`);
  expect(copied).toContain(state.log.at(-1).title);
});
