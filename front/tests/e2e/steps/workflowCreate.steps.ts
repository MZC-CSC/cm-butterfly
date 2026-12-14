import { createBdd } from 'playwright-bdd';
import { test, expect } from '../support/fixtures';
import { WorkflowPage } from '../pages/workflow.page';
import { uniqueName } from '../support/naming';
import { config } from '../fixtures/test-data';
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

// ── A task dropped from the palette: its path and query fields ──────────────

async function openDroppedTask(page: import('@playwright/test').Page) {
  // What was dropped goes last; its name is given by the library, so take it by position.
  await page.locator('.sqd-step-task').last().click();
  await expect(page.getByTestId('wf-task-editor')).toBeVisible({
    timeout: 15_000,
  });
}

Given('놓은 태스크를 선택한다', async ({ page }) => {
  await openDroppedTask(page);
});

When('놓은 태스크를 선택하면', async ({ page }) => {
  await openDroppedTask(page);
});

Then('{string} 경로 칸이 보인다', async ({ page }, key: string) => {
  await expect(page.getByTestId(`wf-path-param-${key}`)).toBeVisible();
});

Then('{string} 질의 칸이 보인다', async ({ page }, key: string) => {
  await expect(page.getByTestId(`wf-query-param-${key}`)).toBeVisible();
});

Given('태스크 이름을 {string} 로 바꾼다', async ({ page }, name: string) => {
  await new WorkflowPage(page).renameSelectedTask(name);
});

Given(
  '{string} 경로 칸에 {string} 를 적는다',
  async ({ page }, key: string, value: string) => {
    await new WorkflowPage(page).setTaskParam('path', key, value);
  },
);

Given(
  '{string} 질의 칸에 {string} 를 적는다',
  async ({ page }, key: string, value: string) => {
    await new WorkflowPage(page).setTaskParam('query', key, value);
  },
);

/** The definition cm-cicada stored, read back - the screen showing a value is not the same as it being saved. */
async function storedTask(
  page: import('@playwright/test').Page,
  taskName: string,
): Promise<any> {
  const token = await getSessionToken(page);
  const id = await resolveWorkflowIdByName({
    request: page.request,
    token,
    name: made.name,
  });
  expect(id, `저장한 워크플로우 "${made.name}" 를 찾지 못했다`).toBeTruthy();
  // Read it from the list: getting one workflow also asks airflow, which has not parsed the new
  // DAG right after saving.
  const list = await page.request
    .post(`${config.baseURL}/api/cm-cicada/list-workflow`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {},
    })
    .then(r => r.json())
    .then(b => b?.responseData ?? []);
  const wf = (Array.isArray(list) ? list : []).find((w: any) => w?.id === id);
  const tasks = (wf?.data?.task_groups ?? []).flatMap(
    (g: any) => g?.tasks ?? [],
  );
  const task = tasks.find((t: any) => t?.name === taskName);
  expect(task, `저장된 정의에 "${taskName}" 태스크가 없다`).toBeTruthy();
  return task;
}

Then(
  '저장된 {string} 태스크의 경로 {string} 는 {string} 이다',
  async ({ page }, taskName: string, key: string, value: string) => {
    const task = await storedTask(page, taskName);
    expect(task?.spec?.path_params?.[key]).toBe(value);
  },
);

Then(
  '저장된 {string} 태스크의 질의 {string} 는 {string} 이다',
  async ({ page }, taskName: string, key: string, value: string) => {
    const task = await storedTask(page, taskName);
    expect(task?.spec?.query_params?.[key]).toBe(value);
  },
);
