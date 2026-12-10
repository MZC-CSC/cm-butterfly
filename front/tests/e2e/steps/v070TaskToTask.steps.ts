import { createBdd } from 'playwright-bdd';
import { test, expect } from '../support/fixtures';
import { WorkflowPage } from '../pages/workflow.page';
import { uniqueName } from '../support/naming';
import { spotlight } from '../support/spotlight';
import { getSessionToken, resolveWorkflowIdByName } from '../support/apiWait';
import { deleteWorkflowById } from '../support/seedWorkflow';

const { When, Then } = createBdd(test);

/**
 * Task to Task: a task takes the result of a task that ran before it.
 *
 * cm-cicada ships a sample for this (`_v2_example_xcom_workflow`): `fetch_sample_data` GETs a fixed record
 * from cm-cicada's own example API, and `echo_via_xcom` POSTs whatever it was handed back to an echo
 * endpoint. Its request body is the name of the first task - "the whole response of that task".
 *
 * The sample calls nothing outside cm-cicada, so it costs no cloud resources and runs in seconds. That is
 * why it is a segment of its own rather than a step inside a migration.
 *
 * What proves it worked is the log of the second task: the engine prints the value it pulled from the
 * first task, the body it sent and the response. The run viewer's Result box only knows software
 * migration results, so the log is where this is visible on screen.
 */

const TEMPLATE = '_v2_example_xcom_workflow';
const FIRST = 'fetch_sample_data';
const SECOND = 'echo_via_xcom';
const SECOND_COMPONENT = '_v2_example_post_echo_xcom';

// The sample's fixed record - what the second task must hand back.
const SAMPLE_ID = 'example-001';
const SAMPLE_VALUE = '"value": 42';

let made = '';

When(
  'Task to Task 샘플 템플릿으로 {string} 워크플로우를 만든다',
  async ({ page }, base: string) => {
    const wf = new WorkflowPage(page);
    made = uniqueName(base);

    await wf.gotoWorkflows();
    await wf.openDesigner();
    await wf.fillWorkflowName(
      made,
      'Task to Task sample: the second task sends the result of the first one',
    );
    await wf.selectTemplate(TEMPLATE);
    await expect(
      page
        .getByTestId('workflow-designer')
        .locator('.sqd-step-task')
        .filter({ hasText: SECOND }),
    ).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1_500);

    // Open the second task: its body is the first task's name - "take that task's whole result".
    await wf.selectTaskInDesigner(SECOND_COMPONENT, SECOND);
    await spotlight(page, wf.taskEditorPanel).catch(() => {});
    await page.waitForTimeout(3_000);
    await wf.closeTaskEditor();

    await wf.saveWorkflow();
    await wf.expectWorkflowVisible(made);
  },
);

When('만든 Task to Task 워크플로우를 실행한다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.runWorkflow(made);
  const state = await wf.waitForRunSettled(5 * 60_000);
  expect(state, 'the sample run did not end in success').toMatch(/success/);
  await page.waitForTimeout(1_500);
});

Then(
  '두 번째 태스크가 첫 번째 태스크의 결과를 그대로 받아 보냈다',
  async ({ page }) => {
    const wf = new WorkflowPage(page);

    // Both tasks ended green.
    await wf.expectTaskState(FIRST, 'success');
    await wf.expectTaskState(SECOND, 'success');

    // The second task's log shows the value it took, the body it sent and the reply.
    await wf.pickTask(SECOND);
    await wf.openTaskLog();
    const log = page.getByTestId('workflow-run-log').first();
    await expect(log).toContainText('xcom data', { timeout: 20_000 });
    await expect(log).toContainText('Request Body');
    await expect(log).toContainText(SAMPLE_ID);
    await expect(log).toContainText(SAMPLE_VALUE);
    await page.waitForTimeout(2_000);
  },
);

Then('만든 Task to Task 워크플로우를 지운다', async ({ page }) => {
  if (!made) return;
  const token = await getSessionToken(page);
  const id = await resolveWorkflowIdByName({
    request: page.request,
    token,
    name: made,
  });
  if (id) await deleteWorkflowById({ request: page.request, token, id });
});
