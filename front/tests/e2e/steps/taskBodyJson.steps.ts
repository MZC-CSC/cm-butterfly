import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../support/fixtures';
import { WorkflowPage } from '../pages/workflow.page';
import { uniqueName } from '../support/naming';
import { getSessionToken, resolveWorkflowIdByName } from '../support/apiWait';
import { deleteWorkflowById } from '../support/seedWorkflow';

const { When, Then } = createBdd(test);

// A component that sends a body without describing its fields (cm-cicada's example echo) takes
// its body as JSON written by hand. cm-cicada sends a literal JSON request_body as is and fills
// any ${task.$.path} in it from the earlier task's result.

const TEMPLATE = '_v2_example_xcom_workflow';
const SECOND = 'echo_via_xcom';
const SECOND_COMPONENT = '_v2_example_post_echo_xcom';
const BODY = '{"picked": "${fetch_sample_data.$.id}", "note": "typed by hand"}';

let made = '';

When(
  '예제 템플릿의 echo_via_xcom 본문을 JSON 으로 직접 적어 저장한다',
  async ({ page }) => {
    const wf = new WorkflowPage(page);
    made = uniqueName('e2e-t2t-json');
    await wf.gotoWorkflows();
    await wf.openDesigner();
    await wf.fillWorkflowName(made);
    await wf.selectTemplate(TEMPLATE);
    await wf.selectTaskInDesigner(SECOND_COMPONENT, SECOND);
    const panel = wf.taskEditorPanel;
    await panel.getByTestId('wf-body-source-fields').check();
    const input = panel.getByTestId('wf-body-json-input');
    await expect(input).toBeVisible({ timeout: 10_000 });

    // Not valid JSON yet: an error is shown and nothing is kept.
    await input.fill('{"picked": ');
    await expect(panel.getByTestId('wf-body-json-error')).toBeVisible();

    await input.fill(BODY);
    await expect(panel.getByTestId('wf-body-json-error')).toHaveCount(0);
    await wf.closeTaskEditor();
    await wf.saveWorkflow();
    await wf.expectWorkflowVisible(made);
  },
);

Then('다시 열면 적은 JSON 본문이 그대로 보인다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.gotoWorkflows();
  await wf.selectWorkflow(made);
  await wf.openEditorFromDetail();
  await wf.selectTaskInDesigner(SECOND_COMPONENT, SECOND);
  const panel = wf.taskEditorPanel;
  await expect(panel.getByTestId('wf-body-source-fields')).toBeChecked();
  const text = await panel.getByTestId('wf-body-json-input').inputValue();
  expect(JSON.parse(text)).toEqual(JSON.parse(BODY));
  await wf.closeTaskEditor();
  await page.getByTestId('workflow-designer-cancel').click();
  await expect(page.getByTestId('workflow-designer')).toBeHidden({
    timeout: 15_000,
  });
});

When('JSON 본문을 적은 워크플로우를 실행한다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.gotoWorkflows();
  await wf.runWorkflow(made);
  const state = await wf.waitForRunSettled(5 * 60_000);
  expect(state, 'the run did not end in success').toMatch(/success/);
});

Then(
  '두 번째 태스크가 참조를 앞 태스크의 값으로 바꿔 보냈다',
  async ({ page }) => {
    const wf = new WorkflowPage(page);
    await wf.pickTask(SECOND);
    await wf.openTaskLog();
    const log = page.getByTestId('workflow-run-log').first();
    await expect(log).toContainText('Request Body', { timeout: 20_000 });
    await expect(log).toContainText('"picked": "example-001"');
    await expect(log).toContainText('typed by hand');
  },
);

Then('JSON 본문을 적은 워크플로우를 지운다', async ({ page }) => {
  if (!made) return;
  const token = await getSessionToken(page);
  const id = await resolveWorkflowIdByName({
    request: page.request,
    token,
    name: made,
  });
  if (id) await deleteWorkflowById({ request: page.request, token, id });
});
