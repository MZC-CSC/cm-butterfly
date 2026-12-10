import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../support/fixtures';
import { WorkflowPage } from '../pages/workflow.page';

const { When, Then } = createBdd(test);

// cm-cicada passes an earlier task's result as the body through request_body alone, whether or
// not the component describes its body fields. Its own example (_v2_example_xcom_workflow) is the
// case: echo_via_xcom has no body fields and takes fetch_sample_data's whole result.

When(
  '{string} 템플릿으로 워크플로우 도구를 열고 {string} 태스크를 고른다',
  async ({ page }, template: string, taskName: string) => {
    const wf = new WorkflowPage(page);
    await wf.openDesigner();
    await wf.selectTemplate(template);
    await wf.selectTaskInDesigner('', taskName);
  },
);

Then(
  '본문 출처에서 앞 태스크 결과를 고를 수 있고 저장된 참조 {string} 이 보인다',
  async ({ page }, reference: string) => {
    const panel = new WorkflowPage(page).taskEditorPanel;
    await expect(panel.getByTestId('wf-no-body-params')).toHaveCount(0);
    const whole = panel.getByTestId('wf-body-source-whole');
    await expect(whole).toBeEnabled();
    await expect(whole).toBeChecked();
    await expect(panel.getByTestId('wf-ref-whole')).toContainText(reference);
  },
);

Then('필드 채우기는 채울 필드가 없어 고를 수 없다', async ({ page }) => {
  const panel = new WorkflowPage(page).taskEditorPanel;
  await expect(panel.getByTestId('wf-body-source-fields')).toBeDisabled();
});
