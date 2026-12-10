import { test, expect, Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { getUser } from '../fixtures/test-data';
import { LoginPage } from '../pages/login.page';
import { WorkflowPage } from '../pages/workflow.page';
import { installCursor } from '../support/cursor';
import { humanClick } from '../support/humanize';
import { getSessionToken, resolveWorkflowIdByName } from '../support/apiWait';
import { deleteWorkflowById } from '../support/seedWorkflow';

/**
 * One take through the three ways a task takes an earlier task's result, on cm-cicada's
 * example workflow `_v2_example_task_reference_workflow`:
 *
 *   echo_whole_result     the whole result of fetch_sample_data is the body
 *   echo_one_item         one item of it (payload) is the body
 *   echo_composed_fields  each body field takes one value of it
 *
 * Each way is picked on screen, the workflow is saved and run, and the log of each task shows
 * the body cm-cicada actually sent. The assertions only keep the recording honest.
 *
 * Run:
 *   E2E_DEMO_PACE=1 E2E_DEMO_BEAT_MS=900 BASE_URL=http://<host> \
 *   npx playwright test tests/e2e/demos/task-reference-3ways.demo.ts \
 *     --config=tests/e2e/playwright.demo.config.ts
 */

const TEMPLATE = '_v2_example_task_reference_workflow';
const SOURCE = 'fetch_sample_data';
const BEAT = Number(process.env.E2E_DEMO_BEAT_MS ?? 900);
const SHOTS = path.resolve(
  process.env.E2E_DEMO_SHOT_DIR ?? 'tests/e2e/test-results/task-reference-3ways',
);

let shotNo = 0;
async function shot(page: Page, name: string): Promise<void> {
  shotNo += 1;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({
    path: path.join(SHOTS, `${String(shotNo).padStart(2, '0')}-${name}.png`),
  });
}

async function beat(page: Page, count = 1): Promise<void> {
  await page.waitForTimeout(BEAT * count);
}

/** Open the value list from `opener`, pick `nodePath` of the source task, and apply it. */
async function pick(page: Page, opener: string, nodePath: string, name: string) {
  await humanClick(page.getByTestId(opener));
  await expect(page.getByTestId('wf-ref-popover')).toBeVisible({ timeout: 15_000 });
  await beat(page);
  const node = page.getByTestId(`wf-ref-node-${SOURCE}-${nodePath}`).first();
  await expect(node).toBeVisible({ timeout: 15_000 });
  await humanClick(node);
  await beat(page);
  await shot(page, `${name}-picked`);
  await beat(page, 2);
  await humanClick(page.getByTestId('wf-ref-apply'));
  await expect(page.getByTestId('wf-ref-popover')).toBeHidden({ timeout: 15_000 });
  await beat(page);
  // Picking stays on after a value is applied; leave it so the next task can be opened.
  const stop = page.getByTestId('wf-ref-pick-cancel');
  if (await stop.isVisible()) {
    await humanClick(stop);
    await beat(page);
  }
}

test('three ways to take an earlier task result', async ({ page }) => {
  test.setTimeout(900_000);
  await installCursor(page);

  const user = getUser('cmiguser');
  const login = new LoginPage(page);
  await login.goto();
  await login.login(user.id, user.password);
  await login.expectLoggedIn();

  const wf = new WorkflowPage(page);
  const name = `t2t-3ways-${String(Date.now()).slice(-6)}`;

  try {
    // ── 0. A new workflow from the example template ─────────────────────────
    await wf.gotoWorkflows();
    await wf.openDesigner();
    await wf.fillWorkflowName(name);
    await wf.selectTemplate(TEMPLATE);
    await expect(page.locator('.sqd-step-task').first()).toBeVisible({ timeout: 20_000 });
    await beat(page, 2);
    await shot(page, 'template-opened');

    // ── 1. The first task: nothing runs before it ───────────────────────────
    await wf.selectTaskInDesigner('', SOURCE);
    await beat(page, 2);
    await shot(page, 'first-task-get');
    await beat(page);

    // ── 2. The whole result as the body ─────────────────────────────────────
    await wf.selectTaskInDesigner('', 'echo_whole_result');
    await expect(page.getByTestId('wf-ref-whole')).toBeVisible({ timeout: 15_000 });
    await beat(page, 2);
    await pick(page, 'wf-ref-whole-edit', '$', 'whole-result');
    await expect(page.getByTestId('wf-ref-whole')).toContainText(SOURCE);
    await shot(page, 'whole-result-set');
    await beat(page, 2);

    // ── 3. One item of the result as the body ───────────────────────────────
    await wf.selectTaskInDesigner('', 'echo_one_item');
    await expect(page.getByTestId('wf-ref-whole')).toBeVisible({ timeout: 15_000 });
    await beat(page, 2);
    await pick(page, 'wf-ref-whole-edit', '$.payload', 'one-item');
    await expect(page.getByTestId('wf-ref-whole')).toContainText('payload');
    await shot(page, 'one-item-set');
    await beat(page, 2);

    // ── 4. Each field takes one value ───────────────────────────────────────
    await wf.selectTaskInDesigner('', 'echo_composed_fields');
    await expect(page.getByTestId('wf-field-ref-body_params.id')).toBeVisible({
      timeout: 15_000,
    });
    await beat(page, 2);
    await shot(page, 'fields-with-references');
    // Clear one and pick it again, to show where a value comes from.
    await humanClick(page.getByTestId('wf-field-ref-clear-body_params.value'));
    await beat(page);
    await pick(page, 'wf-field-ref-add-body_params.value', '$.payload.value', 'field-value');
    await expect(page.getByTestId('wf-field-ref-body_params.value')).toContainText(
      'payload.value',
    );
    await shot(page, 'fields-set');
    await beat(page, 2);

    await wf.closeTaskEditor();
    await wf.saveWorkflow();
    await wf.expectWorkflowVisible(name);
    await beat(page);

    // ── 5. Run, and read what each task sent ────────────────────────────────
    await wf.runWorkflow(name);
    const state = await wf.waitForRunSettled(5 * 60_000);
    expect(state, 'the run did not end in success').toMatch(/success/);
    await beat(page, 2);
    await shot(page, 'run-succeeded');

    const expectations: Array<[string, string[]]> = [
      ['echo_whole_result', ['"id": "example-001"', '"tag": "demo"']],
      ['echo_one_item', ['"value": 42', '"tag": "demo"']],
      ['echo_composed_fields', ['"id": "example-001"', '"name": "sample-record"', '"value": 42']],
    ];
    for (const [task, texts] of expectations) {
      await wf.pickTask(task);
      await wf.openTaskLog();
      const log = page.getByTestId('workflow-run-log').first();
      await expect(log).toContainText('=== Response ===', { timeout: 30_000 });
      for (const t of texts) await expect(log).toContainText(t);
      // Bring the sent body and the response into view so the recording shows them.
      await log.getByText('=== Response ===').first().scrollIntoViewIfNeeded();
      await page.mouse.wheel(0, 120);
      await beat(page, 4);
      await shot(page, `log-${task}`);
    }
  } finally {
    const token = await getSessionToken(page);
    const id = await resolveWorkflowIdByName({ request: page.request, token, name });
    if (id) await deleteWorkflowById({ request: page.request, token, id });
  }
});
