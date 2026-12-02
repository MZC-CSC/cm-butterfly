import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createBdd } from 'playwright-bdd';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { WorkflowPage } from '../pages/workflow.page';
import { uniqueName } from '../support/naming';
import { getSessionToken, resolveWorkflowIdByName } from '../support/apiWait';
import {
  deleteWorkflowById,
  seedWorkflowFromTemplate,
} from '../support/seedWorkflow';
import { config } from '../fixtures/test-data';

const { Given, When, Then } = createBdd(test);

/**
 * Exporting a workflow to a JSON file and importing it back.
 *
 * The bar is the round trip: what is exported and imported again must save as the same definition.
 * The original is made through the console's own proxy, exported from View JSON as a person would,
 * imported through the screen, saved, and then both definitions are read back and compared.
 */
const state: {
  originName: string;
  originId: string;
  exportedPath: string;
  savedName: string;
} = { originName: '', originId: '', exportedPath: '', savedName: '' };

const SCRIPT_MARKER = 'e2e workflow import round trip';
const SCRIPT_PLAIN = `#!/bin/bash\necho "${SCRIPT_MARKER}"\nuptime`;

/** A name unique to this scenario: the run id keeps runs apart, the clock keeps scenarios apart. */
function scenarioName(base: string): string {
  return `${uniqueName(base)}-${Date.now().toString(36)}`;
}

function tempFile(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-import-'));
  return path.join(dir, name);
}

async function proxy(
  request: APIRequestContext,
  token: string,
  operation: string,
  data: Record<string, unknown>,
) {
  const res = await request.post(
    `${config.baseURL}/api/cm-cicada/${operation}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      data,
    },
  );
  expect(
    res.ok(),
    `${operation} 실패: ${res.status()} ${await res.text()}`,
  ).toBe(true);
  return (await res.json())?.responseData;
}

async function readDefinition(page: Page, id: string) {
  // The list reads the console's own store. get-workflow also asks Airflow, which does not know a
  // workflow until it has parsed the new DAG - a few seconds after a save it answers 400.
  const token = await getSessionToken(page);
  const list = await proxy(page.request, token, 'list-workflow', {});
  const hit = (Array.isArray(list) ? list : []).find((w: any) => w?.id === id);
  expect(hit, `워크플로우 ${id} 가 목록에 없다`).toBeTruthy();
  return hit?.data?.task_groups ?? [];
}

/*
  The parts of a definition that decide what runs: which tasks, of which component, after which
  others, with which values. Group names and descriptions are left out — the editor regroups tasks
  by their dependencies when it draws them, so those can change without changing what runs.
*/
function comparable(taskGroups: any[]) {
  const tasks: any[] = [];
  const walk = (groups: any[]) =>
    (groups ?? []).forEach(group => {
      (group?.tasks ?? []).forEach((task: any) => tasks.push(task));
      walk(group?.task_groups ?? []);
    });
  walk(taskGroups);
  const parse = (value: unknown) => {
    if (typeof value !== 'string') return value ?? null;
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  };
  // The editor writes `{}` where a value was absent, on every save (not only after an import).
  // Absent and empty send the same thing, so they compare equal.
  const orEmpty = (value: unknown) => {
    if (value === undefined || value === null || value === '') return null;
    if (
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value as object).length === 0
    ) {
      return null;
    }
    return value;
  };
  return tasks
    .map(task => ({
      name: task.name,
      task_component: task.task_component,
      dependencies: [...(task.dependencies ?? [])].sort(),
      request_body: orEmpty(parse(task.spec?.request_body)),
      path_params: orEmpty(task.spec?.path_params),
      query_params: orEmpty(task.spec?.query_params),
    }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

function originTaskNames(taskGroups: any[]): string[] {
  return comparable(taskGroups).map(t => t.name);
}

Given(
  '템플릿 {string} 로 만든 원본 워크플로우가 있다',
  async ({ page }, template: string) => {
    state.originName = scenarioName('e2e-wf-export-origin');
    state.savedName = '';
    const token = await getSessionToken(page);
    state.originId = await seedWorkflowFromTemplate({
      request: page.request,
      token,
      templateName: template,
      name: state.originName,
    });
    expect(state.originId, '원본 워크플로우를 만들지 못했다').not.toBe('');
  },
);

Given('스크립트 태스크가 든 원본 워크플로우가 있다', async ({ page }) => {
  state.originName = scenarioName('e2e-wf-export-script');
  state.savedName = '';
  const token = await getSessionToken(page);
  const created = await proxy(page.request, token, 'create-workflow', {
    request: {
      name: state.originName,
      data: {
        description: 'e2e — workflow import round trip',
        task_groups: [
          {
            name: 'tg1',
            description: 'task group',
            tasks: [
              {
                name: 'run_script_task',
                task_component: 'cicada_task_run_script',
                spec: {
                  request_body: JSON.stringify({
                    ns_id: 'default',
                    infra_id: 'infra101',
                    node_id: 'node1',
                    content: Buffer.from(SCRIPT_PLAIN).toString('base64'),
                  }),
                },
                dependencies: [],
              },
            ],
          },
        ],
      },
    },
  });
  state.originId = created?.id ?? '';
  expect(state.originId, '원본 워크플로우를 만들지 못했다').not.toBe('');
});

Given('원본 워크플로우를 View JSON 에서 파일로 내보낸다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.gotoWorkflows();
  await wf.openJsonViewer(state.originName);
  state.exportedPath = tempFile('exported-workflow.json');
  const suggested = await wf.exportJsonFromViewer(state.exportedPath);
  expect(suggested, '내보낸 파일 이름이 .json 이 아니다').toMatch(/\.json$/);
  expect(fs.statSync(state.exportedPath).size).toBeGreaterThan(0);
  // Leave View JSON the way a person would; it covers the list while open.
  await wf.closeJsonViewer();
  await wf.gotoWorkflows();
});

Given('내보낸 파일의 스크립트는 읽을 수 있는 글자로 들어 있다', async () => {
  const text = fs.readFileSync(state.exportedPath, 'utf8');
  expect(
    text,
    '내보낸 파일에 스크립트가 평문으로 없다 — View JSON 이 풀어서 보여 주는 것을 그대로 내보내야 한다',
  ).toContain(SCRIPT_MARKER);
});

When('워크플로우 목록에서 내보낸 파일을 가져오면', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.importFromList(state.exportedPath);
  await expect(wf.designerRoot).toBeVisible({ timeout: 20_000 });
});

Then('편집기 캔버스에 원본의 태스크가 놓인다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  const expected = originTaskNames(await readDefinition(page, state.originId));
  await expect
    .poll(async () => [...(await wf.canvasTaskNames())].sort(), {
      timeout: 15_000,
      message: '캔버스의 태스크가 원본과 다르다',
    })
    .toEqual([...expected].sort());
});

When(
  '가져온 워크플로우를 {string} 이름으로 저장하면',
  async ({ page }, base: string) => {
    const wf = new WorkflowPage(page);
    state.savedName = scenarioName(base);
    await wf.fillWorkflowName(state.savedName);
    await wf.saveWorkflow();
  },
);

Then('저장된 워크플로우의 정의가 원본과 같다', async ({ page }) => {
  const token = await getSessionToken(page);
  const savedId = await resolveWorkflowIdByName({
    request: page.request,
    token,
    name: state.savedName,
  });
  expect(savedId, `저장한 "${state.savedName}" 를 찾지 못했다`).toBeTruthy();
  expect(savedId, '가져와 저장했는데 원본을 덮어썼다').not.toBe(state.originId);

  const origin = comparable(await readDefinition(page, state.originId));
  const saved = comparable(await readDefinition(page, savedId as string));
  expect(saved, '내보냈다 가져와 저장한 정의가 원본과 다르다').toEqual(origin);
});

When('편집기의 Import 로 내보낸 파일을 고르면', async ({ page }) => {
  await new WorkflowPage(page).importInEditor(state.exportedPath);
});

Then('캔버스를 바꿀지 묻는다', async ({ page }) => {
  await expect(new WorkflowPage(page).importConfirmBody).toBeVisible({
    timeout: 10_000,
  });
});

When('바꾸기로 하면', async ({ page }) => {
  await new WorkflowPage(page).answerImportConfirm(true);
});

When('바꾸지 않기로 하면', async ({ page }) => {
  await new WorkflowPage(page).answerImportConfirm(false);
});

Then('캔버스에는 놓아 둔 태스크만 있다', async ({ page }) => {
  const names = await new WorkflowPage(page).canvasTaskNames();
  expect(names.length, `캔버스가 바뀌었다 — ${names.join(', ')}`).toBe(1);
});

When(
  '워크플로우 목록에서 {string} 파일을 내용 {string} 으로 가져오면',
  async ({ page }, fileName: string, content: string) => {
    const filePath = tempFile(fileName);
    fs.writeFileSync(filePath, content);
    await new WorkflowPage(page).importFromList(filePath);
  },
);

Then('가져오기 문제로 {string} 이 보인다', async ({ page }, text: string) => {
  await expect(new WorkflowPage(page).listImportProblem).toContainText(text, {
    timeout: 10_000,
  });
});

Then('워크플로우 편집기는 열리지 않는다', async ({ page }) => {
  await expect(new WorkflowPage(page).designerRoot).toBeHidden();
});

Then('이 시나리오에서 만든 워크플로우를 지운다', async ({ page }) => {
  const token = await getSessionToken(page);
  if (state.savedName) {
    const id = await resolveWorkflowIdByName({
      request: page.request,
      token,
      name: state.savedName,
    });
    if (id) await deleteWorkflowById({ request: page.request, token, id });
  }
  if (state.originId) {
    await deleteWorkflowById({
      request: page.request,
      token,
      id: state.originId,
    });
  }
});
