import { createBdd } from 'playwright-bdd';
import { test, expect } from '../support/fixtures';
import { humanClick } from '../support/humanize';

const { Given, When, Then } = createBdd(test);

/*
  The collect step is decided by what cm-honeybee returns for each source group's refined infra.
  Fixing that answer makes the step state independent of what the server happens to hold.
*/
const REFINED_INFRA = '**/api/cm-honeybee/get-infra-info-source-group-refined';

async function answerRefinedInfra(
  page: import('@playwright/test').Page,
  nodes: unknown[],
) {
  await page.route(REFINED_INFRA, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        responseData: { onpremiseInfraModel: { nodes } },
        status: { code: 200, message: 'OK' },
      }),
    }),
  );
}

Given('아직 아무것도 수집하지 않은 상태다', async ({ page }) => {
  await answerRefinedInfra(page, []);
});

Given('수집한 노드가 있는 상태다', async ({ page }) => {
  await answerRefinedInfra(page, [{ hostname: 'e2e-collected-node' }]);
});

Then('수집 단계가 완료로 보인다', async ({ page }) => {
  await expect(
    page.getByTestId('migration-guide-step-collect'),
  ).toHaveAttribute('data-step-state', 'done', { timeout: 20_000 });
});

/**
 * 진행 안내 — 완료 조건 표시와 도움말 튜토리얼 펼치기.
 *
 * 단계 *번호* 는 그 환경에 무엇이 들어 있느냐에 따라 달라지므로 단언하지 않는다.
 * 여기서 확인하는 것은 **어느 단계에 있든 완료 조건과 현재 충족 상태가 함께 보이는가**다 —
 * 그 둘이 없어서 "소스그룹만 등록했는데 왜 안 넘어가지"가 안내 결함처럼 읽혔다.
 *
 * 식별자로만 잡는다. 문구로 잡으면 안내 문장을 다듬을 때마다 깨지고,
 * 폴백을 두면 식별자가 사라져도 통과해 버린다(tests/e2e/docs/08-주의사항 §C-1·C-2).
 */

Then('현재 단계에 완료 조건이 보인다', async ({ page }) => {
  const completion = page.locator('[data-testid$="-completion"]').first();
  await expect(completion).toBeVisible({ timeout: 15_000 });
  await expect(completion).not.toBeEmpty();
});

Then('현재 단계에 지금까지 충족한 내용이 보인다', async ({ page }) => {
  const progress = page.locator('[data-testid$="-progress"]').first();
  await expect(progress).toBeVisible({ timeout: 15_000 });
  await expect(progress).toContainText('So far');
});

Then('도움말 상단에 완료 조건이 보인다', async ({ page }) => {
  const completion = page.getByTestId('help-guided-completion');
  await expect(completion).toBeVisible({ timeout: 15_000 });
  await expect(completion).not.toBeEmpty();
});

Then('도움말 상단에 지금까지 충족한 내용이 보인다', async ({ page }) => {
  await expect(page.getByTestId('help-guided-progress')).toContainText(
    'So far',
    {
      timeout: 15_000,
    },
  );
});

/*
  펼침 여부는 *스텝 목록이 있는가*로 본다.

  토글 버튼의 aria-expanded 만 보면 속성만 바뀌고 본문은 그대로인 경우를 잡지 못한다.
  읽으려는 것은 절차이므로, 절차가 실제로 화면에 있는지로 판정한다.
*/
Then(
  '{string} 도움말 절차 {int} 은 접혀 있다',
  async ({ page }, groupId: string, index: number) => {
    await expect(
      page.getByTestId(`help-section-toggle-${groupId}-${index}`),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByTestId(`help-section-steps-${groupId}-${index}`),
    ).toHaveCount(0);
  },
);

When(
  '{string} 도움말 절차 {int} 의 제목을 누르면',
  async ({ page }, groupId: string, index: number) => {
    await humanClick(
      page.getByTestId(`help-section-toggle-${groupId}-${index}`),
    );
  },
);

Then(
  '{string} 도움말 절차 {int} 이 펼쳐진다',
  async ({ page }, groupId: string, index: number) => {
    const steps = page.getByTestId(`help-section-steps-${groupId}-${index}`);
    await expect(steps).toBeVisible({ timeout: 10_000 });
    expect(await steps.locator('li').count()).toBeGreaterThan(0);
  },
);

/** 버튼 이름을 화면과 같은 모양으로 그려 둔 조각. 캡처가 아니라 마크업이라 낡지 않는다. */
Then('펼쳐진 절차에 화면 버튼 모양의 표시가 보인다', async ({ page }) => {
  const chip = page.locator('.help-chip-btn').first();
  await expect(chip).toBeVisible({ timeout: 10_000 });
  await expect(chip).not.toBeEmpty();
});

/*
  The welcome and the first-visit redirect are for a console with nothing registered. Step 1 also
  covers "a source service with no connection under it", and that state was being greeted with
  "There is nothing here yet" (v0.7.0 web integration test, #13). The source group list is fixed
  here so the case does not depend on what the server holds.
*/
const LIST_SOURCE_GROUP = '**/api/cm-honeybee/list-source-group';

async function answerSourceGroups(
  page: import('@playwright/test').Page,
  groups: unknown[],
) {
  await page.route(LIST_SOURCE_GROUP, route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        responseData: { source_group: groups },
        status: { code: 200, message: 'OK' },
      }),
    }),
  );
}

Given('소스 서비스는 있고 연결은 없는 상태다', async ({ page }) => {
  await answerSourceGroups(page, [
    {
      id: 'e2e-group-without-connection',
      name: 'e2e-group-without-connection',
      connection_info_status_count: { connection_info_total: 0 },
    },
  ]);
});

Given('소스 서비스가 하나도 없는 상태다', async ({ page }) => {
  await answerSourceGroups(page, []);
});

/*
  The welcome is remembered in the browser, and read once when the console loads, so the
  reader's choice is cleared and the console loaded again - as a first visit in a new browser.
*/
Given('이 브라우저에서 환영 창을 아직 보지 않았다', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.removeItem('cmig.guidedSetup.welcomeSeen');
    localStorage.removeItem('cmig.guidedSetup.off');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
});

Then('환영 창이 뜨지 않는다', async ({ page }) => {
  await expect(page.getByTestId('migration-guide-page')).toBeVisible({
    timeout: 20_000,
  });
  // The guide decides the welcome once its progress is read; wait for a step to be marked current.
  await expect(
    page.locator(
      '[data-testid^="migration-guide-step-"][data-step-state="current"]',
    ),
  ).toHaveCount(1, { timeout: 20_000 });
  await expect(page.getByTestId('guided-setup-welcome')).toHaveCount(0);
});

Then('환영 창이 뜬다', async ({ page }) => {
  await expect(page.getByTestId('guided-setup-welcome')).toBeVisible({
    timeout: 20_000,
  });
});

Then('첫 단계가 연결을 추가하라고 안내한다', async ({ page }) => {
  const step = page.getByTestId('migration-guide-step-source-service');
  await expect(step).toHaveAttribute('data-step-state', 'current', {
    timeout: 20_000,
  });
  await expect(step).toContainText('Register Source Connection');
});
