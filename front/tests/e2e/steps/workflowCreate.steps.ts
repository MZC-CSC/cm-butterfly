import { createBdd } from 'playwright-bdd';
import { test, expect } from '../support/fixtures';
import { WorkflowPage } from '../pages/workflow.page';
import { uniqueName } from '../support/naming';
import { getSessionToken, resolveWorkflowIdByName } from '../support/apiWait';
import { deleteWorkflowById } from '../support/seedWorkflow';

const { Given, When, Then } = createBdd(test);

/**
 * Starting a workflow from the Workflows list (Add), with no target model behind it.
 *
 * Everything is done and judged on screen. Nothing is run - the workflows are only saved, and
 * removed at the end.
 */
const made: { name: string; canvas: string[] } = { name: '', canvas: [] };

async function startNew(page: import('@playwright/test').Page) {
  made.name = '';
  made.canvas = [];
  await new WorkflowPage(page).startNewWorkflowFromList();
}

Given('워크플로우 목록에서 새 워크플로우를 시작한다', async ({ page }) => {
  await startNew(page);
});

When('워크플로우 목록에서 새 워크플로우를 시작하면', async ({ page }) => {
  await startNew(page);
});

Then('빈 캔버스의 워크플로우 디자이너가 열린다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await expect(wf.designerRoot).toBeVisible();
  expect(
    await wf.canvasTaskNames(),
    '새 워크플로우의 캔버스가 비어 있지 않다',
  ).toEqual([]);
});

Then('워크플로우 템플릿을 고를 수 있다', async ({ page }) => {
  // mirinae marks a disabled dropdown with a class only, so judge by what opening it does.
  const wf = new WorkflowPage(page);
  await wf.templateDropdown.click();
  await expect(
    page
      .getByRole('option', { name: '_v2_example_xcom_workflow' })
      .or(
        wf.templateDropdown.getByText('_v2_example_xcom_workflow', {
          exact: true,
        }),
      )
      .first(),
  ).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');
});

Given(
  '팔레트에서 {string} 를 빈 캔버스에 놓는다',
  async ({ page }, component: string) => {
    const wf = new WorkflowPage(page);
    await wf.dropFromPaletteOnEmptyCanvas(component);
    const names = await wf.canvasTaskNames();
    expect(names.length, '끌어다 놓았는데 캔버스에 태스크가 없다').toBe(1);
    made.canvas = names;
  },
);

Given(
  '새 워크플로우 이름을 {string} 로 적는다',
  async ({ page }, base: string) => {
    made.name = uniqueName(base);
    await new WorkflowPage(page).fillWorkflowName(made.name);
  },
);

When('템플릿 {string} 을 고르면', async ({ page }, template: string) => {
  const wf = new WorkflowPage(page);
  await wf.selectTemplate(template);
  await expect
    .poll(async () => (await wf.canvasTaskNames()).length, { timeout: 15_000 })
    .toBeGreaterThan(0);
  made.canvas = await wf.canvasTaskNames();
});

Then(
  '캔버스에 다음 태스크가 놓인다',
  async ({ page }, table: { raw(): string[][] }) => {
    const expected = table.raw().map(r => r[0]);
    const names = await new WorkflowPage(page).canvasTaskNames();
    for (const name of expected) {
      expect(
        names.some(n => n.includes(name)),
        `캔버스에 "${name}" 가 없다 — ${names.join(', ')}`,
      ).toBe(true);
    }
  },
);

Then('적어 둔 이름이 그대로다', async ({ page }) => {
  const value = await page
    .locator(
      'input[data-testid="workflow-name-input"], [data-testid="workflow-name-input"] input',
    )
    .first()
    .inputValue();
  expect(value).toBe(made.name);
});

When('저장 버튼을 누르면', async ({ page }) => {
  await new WorkflowPage(page).pressSave();
});

Then(
  '{string} 안내가 보이고 디자이너는 열려 있다',
  async ({ page }, text: string) => {
    const wf = new WorkflowPage(page);
    expect(await wf.errorToastText()).toContain(text);
    await expect(wf.designerRoot).toBeVisible();
  },
);

When('새 워크플로우를 저장하면', async ({ page }) => {
  await new WorkflowPage(page).saveWorkflow();
});

Then('목록에 새 워크플로우가 보인다', async ({ page }) => {
  await new WorkflowPage(page).expectWorkflowVisible(made.name);
});

Then(
  '새 워크플로우의 실행 상태 화면이 열리고 놓은 태스크가 그대로 있다',
  async ({ page }) => {
    const viewer = page.getByTestId('workflow-run-viewer');
    await expect(viewer).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('workflow-run-graph')).toBeVisible({
      timeout: 20_000,
    });
    // The graph is drawn after the definition is read - wait for it, then compare with the canvas.
    await expect(page.getByTestId('workflow-run-node').first()).toBeVisible({
      timeout: 20_000,
    });
    const nodes = await page
      .getByTestId('workflow-run-node')
      .evaluateAll(els => els.map(e => e.getAttribute('data-task-name') ?? ''));
    expect(
      [...nodes].sort(),
      `실행 상태 화면의 태스크가 캔버스에 놓은 것과 다르다 — 화면 ${nodes.join(', ')}`,
    ).toEqual([...made.canvas].sort());
  },
);

Then('새로 만든 워크플로우를 지운다', async ({ page }) => {
  if (!made.name) return;
  const token = await getSessionToken(page);
  const id = await resolveWorkflowIdByName({
    request: page.request,
    token,
    name: made.name,
  });
  if (id) await deleteWorkflowById({ request: page.request, token, id });
});
