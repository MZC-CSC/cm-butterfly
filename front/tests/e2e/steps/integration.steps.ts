import { preferredSpecs, resolveParam } from '../support/scenarioParams';
import { Page } from '@playwright/test';
import { createBdd } from 'playwright-bdd';
import { test, expect } from '../support/fixtures';
import { JsonEditorPage } from '../pages/jsonEditor.page';
import { ModelsPage } from '../pages/models.page';
import { WorkflowPage } from '../pages/workflow.page';
import { NotificationPage } from '../pages/notification.page';
import { WorkloadPage } from '../pages/workload.page';
import { SourceServicesPage, Connection } from '../pages/sourceServices.page';
import {
  config,
  testNamespace,
  sourceServers,
  targetSpec,
  workflowData,
  workload,
  descriptions,
} from '../fixtures/test-data';
import { uniqueName } from '../support/naming';
import { snap } from '../support/screenshot';
import { spotlight } from '../support/spotlight';
import { getSessionToken } from '../support/apiWait';
import { scenarioState } from '../support/world';
import { recall, remember } from '../support/handoff';
import { humanClick } from '../support/humanize';
import { openScreen } from '../support/navigate';
import { confirmLoadTestResult } from './perf.steps';

const { Given, When, Then } = createBdd(test);

/**
 * Steps for the v0.6.0 integration scenario.
 *
 * What separates this from the per-screen steps is that it is *watched*. Each scenario in
 * 통합시나리오-v060.feature is one recording take, so these steps do the things a person would do
 * on screen - open the guide, drag the help panel, duplicate a firewall row - rather than the
 * shortest route to an assertion.
 *
 * Two rules learned in the 2026-07-24 ETRI run are wired in here and must not be softened:
 *   - a workflow reporting `success` proves nothing (the closing notify task runs on all_done, so
 *     a failed migration still ends green), and
 *   - a software workflow finishing proves nothing either - grasshopper installs asynchronously.
 * Both are judged by their real result instead.
 */

// ── 구간1: the migration guide and the help panel ───────────────────────

When('마이그레이션 가이드 화면을 열면', async ({ page }) => {
  await openScreen(page, 'migrationguide', '/main/migration-guide');
});

Then('마이그레이션 가이드가 보인다', async ({ page }) => {
  await expect(page.getByTestId('migration-guide-page')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByTestId('migration-guide-steps')).toBeVisible();
});

/** Read down the page and come back up - the pause is what makes it readable on the recording. */
Given('가이드를 아래로 훑어보고 다시 위로 올린다', async ({ page }) => {
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(700);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(700);
  await page.mouse.wheel(0, -1_200);
  await page.waitForTimeout(500);
});

/**
 * Enter through the diagram rather than the left menu.
 *
 * The guide numbers the steps and each one is a link to the screen that does it, so following it is
 * how someone arrives the first time. Jumping straight to the menu would skip the part of the
 * product that is meant to show you the order.
 */
const GUIDE_BLOCKS: Record<string, string> = {
  '소스 서비스': 'migration-guide-step-source-service',
  '소스 모델': 'migration-guide-step-source-model',
  '타깃 모델': 'migration-guide-step-target-model',
  '워크플로우 생성': 'migration-guide-step-create-workflow',
  '워크플로우 실행': 'migration-guide-step-run-workflow',
};

When('가이드에서 {string} 블록을 클릭하면', async ({ page }, label: string) => {
  const testId = GUIDE_BLOCKS[label];
  expect(testId, `가이드에 "${label}" 블록이 정의돼 있지 않다`).toBeTruthy();
  await humanClick(page.getByTestId(testId));
});

When('도움말을 열면', async ({ page }) => {
  await humanClick(page.getByTestId('help-toggle'));
  await expect(page.getByTestId('help-panel')).toBeVisible({ timeout: 15_000 });
});

Then('도움말에 현재 화면 설명이 보인다', async ({ page }) => {
  await expect(page.getByTestId('help-title')).toBeVisible({ timeout: 15_000 });
  // The panel used to describe the list behind whatever was open on top of it. An empty body is
  // the shape that failure took, so it is what this checks.
  await expect(page.getByTestId('help-body')).not.toBeEmpty();
});

/**
 * 폭을 넓혔다 줄인다 — 다만 *천천히*.
 *
 * ★ 끄는 동안 화면 대부분이 매 프레임 바뀌는데, 녹화기의 비트레이트가 낮아 그 순간 글자가 뭉개진다.
 *   정지 화면은 깨끗한데(색 있는 화소 0개) 끄는 13~15초 구간만 2천 개가 넘게 나왔다. 나중에 다시
 *   인코딩해도 복구되지 않으므로 *찍을 때* 프레임 간 변화량을 줄이는 수밖에 없다. 걸음을 잘게 나눠
 *   조금씩 움직이면 같은 거리를 가도 한 프레임이 담는 변화가 작아진다. (2026-07-31)
 */
Given('도움말 패널의 폭을 넓혔다 줄인다', async ({ page }) => {
  const box = await page.getByTestId('help-resizer').first().boundingBox();
  if (!box) return;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x - 220, y, { steps: 60 });
  await page.waitForTimeout(500);
  await page.mouse.move(box.x + 60, y, { steps: 60 });
  await page.mouse.up();
  await page.waitForTimeout(500);
});

When('도움말 도킹을 해제하면', async ({ page }) => {
  await humanClick(page.getByTestId('help-detach'));
});

/**
 * Floating is a state, and the only thing that carries it is the class the panel switches to. The
 * panel now also exposes `data-docked`, which says the same thing without depending on how the
 * style is written; either one answering is enough.
 */
Then('도움말이 떠 있는 창으로 바뀐다', async ({ page }) => {
  await expect(page.getByTestId('help-panel')).toHaveAttribute(
    'data-docked',
    'false',
    { timeout: 10_000 },
  );
});

Given('도움말 창을 다른 위치로 옮긴다', async ({ page }) => {
  const box = await page.getByTestId('help-header').first().boundingBox();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  // A short move. It used to travel 300 across and 180 down, which threw the window far enough
  // that the next step read a stale handle position.
  await page.mouse.move(box.x - 120, box.y + 90, { steps: 40 });
  await page.mouse.up();
  await page.waitForTimeout(600);
});

/**
 * Widen the floating window by its left edge.
 *
 * ★ Two things have to be true for this to look like what it is, and neither was.
 *
 *   The handle has to be read *after* the window has settled from being moved. Reading it too
 *   early gives the position it used to be at, so the drag starts from empty space and the window
 *   grows with the cursor nowhere near it - on the recording that reads as impossible.
 *
 *   And the cursor has to travel the way the edge does. The handle sits on the left edge
 *   (`.help-resizer`, `left: 0`, `col-resize`), so widening means going left - straight left.
 *   The old drag also went 120 down, which changes nothing and leaves the pointer wandering
 *   diagonally while only the width moves. (2026-08-14, from watching the take)
 */
Given('도움말 창의 크기를 키운다', async ({ page }) => {
  const handle = page.getByTestId('help-resizer').first();
  // Let the move finish before asking where the edge is.
  await page.waitForTimeout(400);
  const box = await handle.boundingBox();
  if (!box) return;

  const y = box.y + box.height / 2;
  // Arrive on the handle first, so the pointer is visibly on the edge it is about to pull.
  await page.mouse.move(box.x + box.width / 2, y, { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.down();
  await page.mouse.move(box.x - 220, y, { steps: 60 });
  await page.mouse.up();
  await page.waitForTimeout(400);
});

Given('도움말을 닫는다', async ({ page }) => {
  await humanClick(page.getByTestId('help-close'));
  await expect(page.getByTestId('help-panel')).toBeHidden({ timeout: 10_000 });
});

// ── 구간2: registering source connections from a file ───────────────────

/** The connection details for one of the two source servers, by the group name the scenario uses. */
function connectionFor(
  groupName: string,
  server: 'nano' | 'micro',
): Connection {
  const s = sourceServers[server];
  return {
    name: `${uniqueName(groupName)}-${server}`,
    ip: s.ip,
    sshPort: s.sshPort,
    user: s.sshUser,
    password: s.privateKey ? undefined : s.password || undefined,
    privateKey: s.privateKey || undefined,
  };
}

/**
 * Register a group from a file rather than one connection at a time.
 *
 * Both servers go in together, which is what the file route is for, and the same two are also
 * registered singly in the steps that follow - so the scenario ends with three groups covering both
 * ways of getting connections in.
 */
When(
  '소스 연결정보 CSV로 {string} 그룹을 등록하면',
  async ({ page }, groupName: string) => {
    const name = uniqueName(groupName);
    const source = new SourceServicesPage(page);
    await source.goto();
    await source.createSourceGroupImportingConnections(name, [
      connectionFor(groupName, 'nano'),
      connectionFor(groupName, 'micro'),
    ]);
    scenarioState.sourceGroupName = name;
  },
);

Then(
  '설치된 소프트웨어를 {string} 작업에서 확인한다',
  async ({ page }, taskName: string) => {
    const wf = new WorkflowPage(page);
    const name = recall('sw-workflow') ?? scenarioState.softwareWorkflowName;
    expect(
      name,
      '소프트웨어 마이그레이션 워크플로우를 알 수 없다 — 앞 구간이 먼저 실행돼야 한다',
    ).toBeTruthy();

    await wf.gotoWorkflows();
    await wf.openRunViewer(name as string);
    // ★ 런 그래프의 노드는 *작업 이름*(run_software_migration)으로 그려진다. 컴포넌트 이름
    //   (grasshopper_task_software_migration)은 디자이너 캔버스에서 쓰는 것이라 여기서는 잡히지 않는다.
    const installed = await wf.showInstalledSoftware(taskName);
    console.log(`[소프트웨어] 화면에서 확인한 설치 항목 ${installed} 건`);
    expect(installed, '설치 목록이 비어 있다').toBeGreaterThan(0);
  },
);

Then(
  '{string} 그룹의 연결 목록에 파일로 넣은 서버가 모두 보인다',
  async ({ page }, groupName: string) => {
    const source = new SourceServicesPage(page);
    await source.goto();
    await source.showImportedConnections(uniqueName(groupName), [
      connectionFor(groupName, 'nano').name,
      connectionFor(groupName, 'micro').name,
    ]);
  },
);

/** Register one server on its own - the other way in, and the group the scenario collects from. */
Given(
  '소스 서비스에 {string} 소스서버를 {string} 로 등록한다',
  async ({ page }, groupName: string, server: string) => {
    const kind = server === 'micro' ? 'micro' : 'nano';
    const name = uniqueName(groupName);
    const source = new SourceServicesPage(page);
    await source.goto();
    await source.createSourceGroupWithConnection(
      name,
      connectionFor(groupName, kind),
    );
    scenarioState.sourceGroupName = name;
  },
);

Then('소스그룹 목록에 {string} 이 보인다', async ({ page }, name: string) => {
  const source = new SourceServicesPage(page);
  await source.goto();
  await source.expectGroupListed(uniqueName(name));
});

/**
 * The size out of a spec id, in capitals, for putting in a description.
 *
 * A spec reads `aws+ap-northeast-2+t3a.medium`; what a person wants to see written down is the
 * machine type. Naming it in the model's own description means the choice is readable from the
 * list, without opening the JSON to find out which one this is.
 */
function specLabel(spec?: string): string {
  if (!spec) return '';
  const size = spec.split('+').pop() ?? spec;
  return `\n선택한 스펙 : ${size.toUpperCase()}`;
}

// ── 구간3·4: recommending against a named CSP and region ────────────────

/**
 * Recommend for a given CSP and region and save the result.
 *
 * Only candidates with every value filled in are eligible. A candidate missing its spec or image
 * saves without complaint and then fails at workflow run time, which reads as a product fault when
 * it is really the candidate we picked.
 */
When(
  '{string} {string} 로 타깃 인프라를 추천받아 {string} 타깃 모델로 저장하면',
  async (
    { page },
    cspParam: string,
    regionParam: string,
    modelName: string,
  ) => {
    await recommendAndSaveTarget(
      page,
      resolveParam(cspParam),
      resolveParam(regionParam),
      modelName,
    );
  },
);

/** Recommend a target for the current planning model on one CSP and save it under this name. */
async function recommendAndSaveTarget(
  page: Page,
  csp: string,
  region: string,
  modelName: string,
): Promise<void> {
  {
    const models = new ModelsPage(page);
    // Saving the collected result leaves you on the source *services* screen. The recommendation
    // starts from the source model's own detail, so go there and open the model first.
    await models.gotoSourceModels();

    // Recommendation runs on a planning model (a source model is read-only); an earlier step records it.
    expect(
      scenarioState.planningModelName,
      '추천할 계획 모델이 없다 - 소스 모델을 계획 모델로 저장해야 한다',
    ).toBeTruthy();
    await models.selectModel(scenarioState.planningModelName!);
    await models.openRecommend();
    await models.selectProvider(csp);
    await models.selectRegion(region);
    // Ask for more candidates than the default. A small source narrows what comes back, and the
    // ones with a blank spec or image are unusable - a wider list is what makes a complete one
    // likely to be there at all.
    await models.setCandidateLimit(
      Number(process.env.TEST_RECOMMEND_LIMIT || 20),
    );
    await models.runRecommend();
    const picked = await models.selectCompleteCandidate(
      targetSpec.maxClass,
      preferredSpecs(csp),
    );
    scenarioState.lastRecommendedSpec = picked.spec;
    await models.saveAsTargetModel(
      uniqueName(modelName),
      descriptions.targetModelRecommended + specLabel(picked.spec),
    );
  }
}

// ── the firewall edits (the point of the whole scenario) ────────────────

/**
 * Open port 5555 by copying the rule that already allows 22.
 *
 * Duplicating is deliberate. The collected rule carries protocol, direction and CIDR that the model
 * expects; typing a rule by hand would test the keyboard rather than the product, and any field
 * left out would surface much later as an infra that comes up unreachable.
 */
/**
 * Copy the rule that already allows 22 and change the copy's port to 5555.
 *
 * The rule is an item of an array, and only array items can be duplicated - the port field itself
 * has no copy of its own. So the port row is what we search for, but the item *containing* it is
 * what gets duplicated, and the port on the new item is what gets changed.
 */
async function openPortByDuplicating(page: Page): Promise<void> {
  const editor = new JsonEditorPage(page);
  await editor.switchToTable();
  await editor.search('22');
  await editor.enableFilter();

  const portRow = editor.row('22');
  await expect(
    portRow,
    '방화벽에 22번 규칙이 없다 — 소스 서버에 방화벽이 설정돼 있어야 수집에 잡힌다',
  ).toBeVisible({ timeout: 15_000 });

  const item = await editor.enclosingItem(portRow);
  await editor.duplicateRow(item);

  // The copy is the second row now matching 22; changing it leaves the original alone.
  const copy = editor.rowsMatching('22').nth(1);
  await editor.setRowValue(copy, '5555');

  // Now show that it is there.
  //
  // ★ The grid is filtered to rows matching 22, so the moment the copy becomes 5555 it drops out of
  //   the view - on screen the rule appears to have been typed and then lost, and nothing says the
  //   port was added. Searching for the new value brings it back into a view that contains only it,
  //   which is the thing worth looking at.
  await editor.search('5555');
  const added = editor.row('5555');
  await expect(
    added,
    '5555 규칙이 추가되지 않았다 — 복제한 행의 포트가 바뀌지 않았을 수 있다',
  ).toBeVisible({ timeout: 10_000 });

  // Point at it. Someone who has never used the console will not spot one changed number in a table
  // of ports on their own.
  await spotlight(page, added);

  await editor.closeSearch();
}

When(
  '소스 모델의 방화벽에 22번 규칙을 복제해 5555 포트를 추가하면',
  async ({ page }) => {
    await new JsonEditorPage(page).openFromSourceModel();
    await openPortByDuplicating(page);
  },
);

When(
  '{string} 타깃 모델의 방화벽에 22번 규칙을 복제해 5555 포트를 추가하면',
  async ({ page }, modelName: string) => {
    const models = new ModelsPage(page);
    await models.gotoTargetModels();
    await models.selectModel(uniqueName(modelName));

    await new JsonEditorPage(page).openFromTargetModel();
    await openPortByDuplicating(page);
  },
);

/** Ports a load test needs on the server it measures: the service it hits and cm-ant's metric agent. */
const LOAD_TEST_PORTS = [String(workload.loadTest.port), '5555'];

/**
 * Open the load-test ports on the security group of one server in a target model, where missing.
 *
 * Whatever the source's firewall looked like, the ports the test needs are added at model time. The
 * server's group is found from the model itself - its node group is named after the source's private
 * address (ng-ip-10-0-1-11-...), and the cloud-to-cloud model has a single group - and the rule is
 * reached by its path in the grid, so a "22" somewhere else in the document cannot be edited by
 * mistake. A missing port is added by duplicating an inbound tcp rule of the same group and changing
 * its port; one already there is only shown.
 *
 * The grid can copy an entry but not create one in an empty list, so a group with no rules at all
 * cannot be given a port here - that is reported rather than worked around.
 */
async function openLoadTestPorts(
  page: Page,
  modelName: string,
  source: string,
): Promise<void> {
  const token = await getSessionToken(page);
  const call = async (op: string, data: Record<string, unknown>) => {
    const res = await page.request.post(`/api/${op}`, {
      headers: { Authorization: `Bearer ${token}` },
      data,
    });
    expect(res.ok(), `${op} 실패: ${res.status()}`).toBeTruthy();
    return (await res.json())?.responseData;
  };
  const name = uniqueName(modelName);
  const list = await call('cm-damselfly/GetModels', {
    queryParams: { modelStage: 'target' },
  });
  const found = (list ?? []).find((m: any) => m?.userModelName === name);
  expect(found, `목표 모델 "${name}" 이 없다`).toBeTruthy();
  const model = await call('cm-damselfly/GetInfraModel', {
    pathParams: { id: found.id },
    queryParams: { modelType: 'cloud' },
  });
  const cim = model?.cloudInfraModel ?? model ?? {};
  const groups: any[] = cim.targetInfra?.nodeGroups ?? [];
  const ip = (process.env.TEST_SW_SOURCES ?? '')
    .split(',')
    .map(x => x.trim().split('='))
    .find(([n]) => n === source)?.[1];
  // A model recommended from a cloud source (track b) names its node groups after the addresses
  // of the cloud VMs it was collected from, not after the on-premise servers. There the server is
  // followed one hop: its node in track a's infra (named after the on-premise address) gives the
  // private address the cloud VM has, and that names the group.
  let groupIp = ip;
  let chainVmName = '';
  let chainIds: string[] = [];
  const chainInfra = modelName.startsWith('infra-b')
    ? recall('infra:a')
    : undefined;
  if (ip && chainInfra) {
    const infra: any = await call('cm-beetle/GetInfra', {
      pathParams: { nsId: testNamespace.id, infraId: chainInfra },
    });
    const nodes: any[] = (infra?.data ?? infra ?? {}).node ?? [];
    const from = nodes.find(n =>
      String(n.id ?? '').includes(`ip-${ip.replace(/\./g, '-')}`),
    );
    expect(
      from?.privateIP,
      `${chainInfra} 에서 ${source}(${ip}) 에서 온 노드의 사설 IP 를 찾지 못했다`,
    ).toBeTruthy();
    groupIp = String(from.privateIP);
    chainVmName = String(from.cspResourceName ?? '');
    // Alibaba's host name is "iZ" + the instance id without its "i-" (ng-izmj74…), so the id's
    // tail is a name the group can carry too.
    const rid = String(from.cspResourceId ?? '').toLowerCase();
    chainIds = [
      chainVmName.toLowerCase(),
      rid.replace(/[^a-z0-9]/g, ''),
      rid.split(/[-/]/).pop() ?? '',
    ].filter(x => x.length >= 8);
    console.log(
      `[ports] ${source} → ${chainInfra} 의 ${from.id} (${groupIp}, ${chainVmName})`,
    );
  }
  // The group is named after the collected host name: ip-10-0-1-106 on AWS, the VM name
  // (tbh221…) on clouds whose host name is the VM name (NCP, GCP …).
  const ng =
    (groupIp &&
      groups.find(g =>
        String(g.name ?? '').includes(`ip-${groupIp!.replace(/\./g, '-')}-`),
      )) ||
    groups.find(g =>
      chainIds.some(id =>
        String(g.name ?? '')
          .toLowerCase()
          .includes(id),
      ),
    ) ||
    (groups.length === 1 ? groups[0] : undefined);
  expect(
    ng,
    `${name} 에서 ${source} 서버의 노드 그룹을 찾지 못했다`,
  ).toBeTruthy();
  const sgName = (ng.securityGroupIds ?? [])[0];
  const sgs: any[] = cim.targetSecurityGroupList ?? [];
  const i = sgs.findIndex(g => g?.name === sgName || g?.id === sgName);
  expect(i, `${name} 에 보안그룹 ${sgName} 이 없다`).toBeGreaterThanOrEqual(0);
  const rules: any[] = sgs[i].firewallRules ?? [];
  const open = (port: string) =>
    rules.some(
      r =>
        String(r.Direction ?? '').toLowerCase() === 'inbound' &&
        ['tcp', 'all', '*'].includes(String(r.Protocol ?? '').toLowerCase()) &&
        String(r.Ports ?? '') === port,
    );
  const missing = LOAD_TEST_PORTS.filter(p => !open(p));
  console.log(
    `[ports] ${name} · ${source} → ${sgName}: 이미 열림 ${LOAD_TEST_PORTS.filter(open).join(',') || '없음'}, 추가 ${missing.join(',') || '없음'}`,
  );

  const models = new ModelsPage(page);
  await models.gotoTargetModels();
  await models.selectModel(name);
  const editor = new JsonEditorPage(page);
  await editor.openFromTargetModel();
  await editor.switchToTable();

  if (missing.length) {
    expect(
      rules.length,
      `${sgName} 에 규칙이 하나도 없어 화면에서 복제할 수 없다 — 편집기는 빈 목록에 항목을 새로 만들 수 없다`,
    ).toBeGreaterThan(0);
    let j = rules.findIndex(
      r =>
        String(r.Direction ?? '').toLowerCase() === 'inbound' &&
        String(r.Protocol ?? '').toLowerCase() === 'tcp' &&
        r.CIDR === '0.0.0.0/0',
    );
    const exact = j >= 0;
    if (j < 0) j = 0;
    await humanClick(
      page.getByRole('button', { name: 'Expand all', exact: true }).first(),
    );
    const base = `$.targetSecurityGroupList.${i}.firewallRules`;
    for (const port of missing) {
      const item = page.getByTestId(`json-grid-row-${base}.${j}`);
      await item.scrollIntoViewIfNeeded();
      await editor.duplicateRow(item);
      // The copy lands right below the original, at j + 1.
      const field = (k: string) =>
        page.getByTestId(`json-grid-row-${base}.${j + 1}.${k}`);
      await field('Ports').scrollIntoViewIfNeeded();
      await editor.setRowValue(field('Ports'), port);
      if (!exact) {
        await editor.setRowValue(field('Direction'), 'inbound');
        await editor.setRowValue(field('Protocol'), 'tcp');
        await editor.setRowValue(field('CIDR'), '0.0.0.0/0');
      }
    }
  }
  // Show where the agent port is, whether just added or already there.
  await editor.search('5555');
  const shown = editor.row('5555');
  await expect(shown, '5555 규칙이 보이지 않는다').toBeVisible({
    timeout: 10_000,
  });
  await spotlight(page, shown);
  await editor.closeSearch();
}

When(
  '{string} 타깃 모델에서 {string} 서버의 보안그룹에 부하 측정 포트를 열면',
  async ({ page }, modelName: string, source: string) => {
    await openLoadTestPorts(page, modelName, source);
  },
);

When('{string} 커스텀 모델로 저장하면', async ({ page }, name: string) => {
  const saved = uniqueName(name);
  await new JsonEditorPage(page).saveAsCustom(
    saved,
    descriptions.sourceModel5555,
  );
  // An edited infra source model is saved as a planning model derived from it.
  scenarioState.planningModelName = saved;
});

When('{string} 커스텀 타깃 모델로 저장하면', async ({ page }, name: string) => {
  // The two target models are saved for different reasons - one only opens a port, the other also
  // raises the spec - so they do not get the same explanation. Either way the spec that will be
  // used is written into the description, so the list says which machine this model builds.
  const raisedSpec = name.includes('up');
  await new JsonEditorPage(page).saveAsCustom(
    uniqueName(name),
    (raisedSpec
      ? descriptions.targetModelSpecUp
      : descriptions.targetModel5555) +
      specLabel(scenarioState.lastRecommendedSpec),
  );
});

// ── checking the rule carried through, in table mode ────────────────────

When(
  '{string} 타깃 모델을 테이블 모드에서 {string} 로 검색하면',
  async ({ page }, modelName: string, query: string) => {
    const models = new ModelsPage(page);
    await models.gotoTargetModels();
    await models.selectModel(uniqueName(modelName));

    const editor = new JsonEditorPage(page);
    await editor.openFromTargetModel();
    await editor.switchToTable();
    await editor.search(query);
    await editor.enableFilter();
  },
);

Then('검색 결과에 5555 방화벽 규칙이 보인다', async ({ page }) => {
  await new JsonEditorPage(page).expectRowVisible('5555');
});

Given('JSON 편집기를 닫는다', async ({ page }) => {
  await new JsonEditorPage(page).close();
});

Given('검색을 해제한다', async ({ page }) => {
  await new JsonEditorPage(page).closeSearch();
});

/**
 * Raise the spec of the recommended target.
 *
 * The recommendation follows the source, and the source here is deliberately small. A 512MB target
 * could not finish the software migration in the ETRI run - CPU saturation left it part-installed -
 * while the same run on 4GB completed every package. The install lands on this infra, so the spec
 * goes up before it is built rather than after it stalls.
 */
When('타깃 모델의 스펙을 4GB 급으로 변경하면', async ({ page }) => {
  const editor = new JsonEditorPage(page);
  await editor.openFromTargetModel();
  await editor.switchToTable();
  await editor.search('specId');
  await editor.enableFilter();

  // A spec is written provider+region+size, and only the size changes. Replacing the whole value
  // would take the region with it and the migration would go looking for a machine type in the
  // wrong place.
  const size = process.env.TEST_TARGET_SPEC_SIZE || 't3a.large';
  const current = await editor.readRowValue('specId');
  const parts = current.split('+');
  const next =
    parts.length > 1 ? [...parts.slice(0, -1), size].join('+') : size;
  console.log(`[seg4] 스펙 ${current} → ${next}`);
  // The model now builds this, so this is what its description should say.
  scenarioState.lastRecommendedSpec = next;

  // Only the size at the end changes, so only that is retyped - the caret goes to the end, the old
  // size is backspaced away and the new one typed in its place.
  const oldSize = parts.length > 1 ? parts[parts.length - 1] : current;
  await editor.replaceRowValueTail(editor.rowByKey('specId'), oldSize, size);

  const specRow = editor.rowByKey('specId');
  await expect(specRow, `스펙이 ${next} 로 바뀌지 않았다`).toContainText(size, {
    timeout: 10_000,
  });
  await spotlight(page, specRow);

  await editor.closeSearch();
});

// ── 구간3·5: workflows that do not collide with each other ──────────────

/**
 * Wait until airflow has picked up the workflow's DAG.
 *
 * Saving only writes the DAG to disk; airflow parses it on its own schedule, and a run fired before
 * that is rejected outright. Retrying is not an option - an attempt that does land builds another
 * instance - so this waits for a signal instead of sitting out a fixed two minutes.
 *
 * The signal is the workflow's *run list*: cm-cicada answers it from airflow, so while the DAG is
 * still unknown the call fails, and once it is parsed the call answers (with nothing in it, since
 * it has never run). Falls through at the deadline rather than failing - the run is the real check.
 */
async function waitForDagRegistered(page: Page, name: string): Promise<void> {
  const token = await getSessionToken(page);
  const auth = { Authorization: `Bearer ${token}` };
  const started = Date.now();
  // ★ 두 기다림은 각자의 시한을 갖는다.
  //
  //   하나로 묶어 두었더니, 앞의 기다림이 시한 가까이 쓰면 뒤의 기다림에는 남는 시간이 없었다.
  //   그리고 파싱에 걸리는 시간은 그날 서버가 얼마나 바쁜지에 달려 있어 일정하지 않다 — 늘
  //   1분 안쪽이던 것이 3분을 넘긴 날, 정작 워크플로우는 잠시 뒤 멀쩡히 등록됐는데 촬영만 한
  //   구간을 잃었다. 사람이 기다려 주는 만큼은 기다린다. (2026-08-01)
  const idDeadline = started + 6 * 60_000;

  // Ask for the id until it answers. A workflow that was saved a moment ago is not always there on
  // the first call, and a single attempt that missed used to drop into a blind two-minute sleep -
  // which is two minutes of a frozen screen in the recording, every time it happened.
  let wfId = '';
  while (!wfId && Date.now() < idDeadline) {
    wfId = await page.request
      .post(`${config.baseURL}/api/cm-cicada/Get-Workflow-By-Name`, {
        headers: auth,
        data: { pathParams: { wfName: name } },
      })
      .then(r => r.json())
      .then(b => b?.responseData?.data?.id ?? b?.responseData?.id ?? '')
      .catch(() => '');
    if (!wfId) await page.waitForTimeout(3_000);
  }

  if (!wfId) {
    // Say so rather than sleeping and running anyway. Running before the DAG is parsed is rejected
    // outright, and retrying is not an option - an attempt that does land builds another instance.
    throw new Error(
      `워크플로우 "${name}" 의 id 를 ${Math.round((Date.now() - started) / 1000)}초 동안 찾지 못했다. ` +
        'DAG 가 등록되기 전에 실행하면 거부되므로 여기서 멈춘다. ' +
        '몇 분을 기다려도 안 되면 기다림이 짧은 것이 아니라 airflow 의 dag-processor 가 죽어 ' +
        '아무것도 읽어 가지 않는 것이다 — 08-주의사항 C-21.',
    );
  }

  const readyDeadline = Date.now() + 3 * 60_000;
  while (Date.now() < readyDeadline) {
    const ready = await page.request
      .post(`${config.baseURL}/api/cm-cicada/Get-Workflow-Runs`, {
        headers: auth,
        data: { pathParams: { wfId } },
      })
      .then(r => r.ok())
      .catch(() => false);
    if (ready) break;
    await page.waitForTimeout(3_000);
  }

  console.log(
    `[workflow] DAG 등록 확인까지 ${Math.round((Date.now() - started) / 1000)}초`,
  );
  // No blind grace here. Registered and runnable are not the same instant, but the screen says
  // which it is - the Run button appears when the viewer decides the workflow is ready - so the
  // waiting belongs there, where it ends the moment it can. Fifteen seconds of a still screen is
  // fifteen seconds of the recording spent on nothing.
}

/**
 * What this track's workflow is for, in the words that go in the Description box.
 *
 * Each track reaches the same place by a different route, and the description is the only thing on
 * screen that says which route this one took. Reading four workflows with the same name shape and
 * no explanation tells a viewer nothing.
 */
function trackDescription(track: string): string {
  switch (track) {
    case '1':
      return descriptions.infraWorkflowPlain;
    case '2':
      return descriptions.infraWorkflow5555SpecUp;
    case '3':
      return descriptions.infraWorkflowCloned;
    default:
      return descriptions.infraWorkflow5555;
  }
}

/**
 * Create and run a migration workflow with a naming prefix.
 *
 * Without it the second track fails. What the recommendation produces is named the same whatever the
 * CSP - `vnet-01`, `sg-01`, `sshkey-01` - and cm-beetle reuses an existing name in the namespace
 * without checking which connection it belongs to, so the second migration ends up handed the first
 * CSP's subnet. `nameSeed` prefixes every resource, references included; up to 20 characters,
 * alphanumerics and hyphens.
 */
When(
  '{string} 타깃 모델로 {string} 번 트랙 이름으로 마이그레이션 워크플로우를 생성하고 실행하면',
  async ({ page }, targetModelName: string, track: string) => {
    const seed = trackSeed(track);
    const models = new ModelsPage(page);
    const wf = new WorkflowPage(page);
    // The seed already carries the day and the time to the second, which is what keeps two runs
    // apart. Appending the epoch on top of it put `migrate-t1-260730-064253-1785393773057` on
    // screen - the same moment written twice, in a form nobody reads.
    const name = `${workflowData.createNamePrefix}-${seed}`;

    await models.openWorkflowEditorFromTarget(uniqueName(targetModelName));
    await wf.expectDesignerOpen();
    await wf.fillWorkflowName(name, trackDescription(track));
    await wf.selectTaskInDesigner(workflowData.infraMigrationTask);
    await wf.setTaskParam('query', 'nameSeed', seed);

    await wf.saveWorkflow();

    // cm-cicada only writes the DAG on save; airflow picks it up on its own schedule, and running
    // before that is rejected outright. We cannot simply retry - every attempt at a migration
    // workflow that does land builds another instance - so we wait for airflow to report the DAG
    // instead of sitting out a fixed two minutes. It is usually ready well before that.
    // Saving leaves us on this workflow's Run Status - the app selects it and switches tabs. So we
    // stay: wait here until airflow has the DAG, then press Run on the screen already in front of
    // us. Going out to the list and searching for a name we just typed is four steps to arrive
    // where we were.
    await waitForDagRegistered(page, name);
    await wf.runHere();

    scenarioState.softwareWorkflowName = name;

    // Find what was actually created rather than assuming what it will be called. The name comes
    // from the prefix plus whatever the target model carries, so guessing it is a rule that holds
    // only until the naming changes - and it cannot tell this run's infrastructure from one left
    // behind by an earlier one. The id is read back and handed to the segments that follow.
    remember(`workflow:${track}`, name);
    remember('workflow:last', name);

    // The log scene belongs to the first track. It is the same three clicks on every run, and
    // repeating it four times is time a viewer spends on something already understood.
    const infraId = await waitForInfraCreated(page, seed, wf, track === '1');
    scenarioState.infraName = infraId;
    scenarioState.infraId = infraId;
    remember(`infra:${track}`, infraId);
  },
);

/**
 * Take a workflow that has already run, copy it, and change the copy.
 *
 * ★ This is the third route to the same place, and the only one that never touches a model. The
 *   console has no "save as" - editing a workflow with run history is blocked and the screen points
 *   you here - so Clone & Edit is how a person varies something that already worked.
 *
 * The copy needs its own `nameSeed` before it runs. Without it the clone inherits the original's
 * prefix and cm-beetle hands it the first run's subnet and security group, so the port and spec
 * changed here would land on resources that already exist and nothing would look different.
 */
When(
  '{string} 번 트랙 워크플로우를 복제해 포트와 스펙을 바꾸고 {string} 번 트랙으로 실행하면',
  async ({ page }, from: string, track: string) => {
    const seed = trackSeed(track);
    const name = `${workflowData.createNamePrefix}-${seed}`;
    const wf = new WorkflowPage(page);

    const origin = recall(`workflow:${from}`);
    expect(
      origin,
      `${from} 번 트랙 워크플로우를 알 수 없다 — 그 워크플로우를 만드는 구간이 먼저 실행돼야 한다`,
    ).toBeTruthy();

    await wf.gotoWorkflows();
    await wf.openRunViewer(origin as string);
    await wf.cloneAndEdit();

    // The copy arrives as `{original}_copy`. Give it a name of its own and say what it is for.
    await wf.fillWorkflowName(name, trackDescription(track));

    await wf.selectTaskInDesigner(workflowData.infraMigrationTask);
    await wf.setTaskParam('query', 'nameSeed', seed);

    // Both edits happen here, in the workflow, on a model nobody touched.
    const port = process.env.TEST_WF_PORT_OVERRIDE || '6666';
    const replaced = await wf.setPortInWorkflow('5555', port);
    console.log(`[트랙${track}] 워크플로우에서 포트 ${replaced} → ${port}`);

    const spec = await wf.setSpecInWorkflow(
      process.env.TEST_WF_SPEC_OVERRIDE || 't3a.small',
    );
    scenarioState.workflowSpec = spec;
    console.log(`[트랙${track}] 워크플로우에서 스펙 → ${spec}`);

    // Show what else is in there before leaving the panel.
    await wf.scrollThroughParams();

    await wf.saveWorkflow();
    await waitForDagRegistered(page, name);

    // ★ 저장한 뒤에도 화면이 *원본* 에 남아 있을 수 있다.
    //
    //   새 워크플로우를 만들 때는 저장이 끝나면 앱이 그것을 골라 Run Status 로 옮겨 준다. 복제본을
    //   편집해 저장한 경우에는 앞서 고른 행(원본)이 그대로 남았고, 그 자리에서 Run 을 누르면
    //   **원본이 다시 돌아간다.** 실제로 그렇게 원본의 두 번째 실행이 시작됐고, 판정은 원본의
    //   파라미터를 읽어 "바꾼 값이 없다"고 했다 — 정작 복제본에는 제대로 들어가 있었다.
    //   그래서 복제본을 이름으로 명시해 연 다음 실행한다. (2026-07-31)
    await wf.gotoWorkflows();
    // 목록에서 복제본 행을 실제로 눌러 연다 — 선택 상태만 보고 건너뛰면 뷰어가 원본을 그린 채로 남는다.
    await wf.openRunViewer(name, true);
    await wf.runHere();

    remember(`workflow:${track}`, name);
    remember('workflow:last', name);
    remember(`port:${track}`, port);

    const infraId = await waitForInfraCreated(page, seed, wf);
    scenarioState.infraName = infraId;
    scenarioState.infraId = infraId;
    remember(`infra:${track}`, infraId);
  },
);

/**
 * Wait until the migration has produced an infrastructure, and return its id.
 *
 * The prefix is what tells this run's infrastructure apart from the others in the namespace - it is
 * given to the workflow precisely so that the names do not collide - so it is what we match on,
 * and the id that comes back is what everything downstream uses.
 */
async function waitForInfraCreated(
  page: Page,
  seed: string,
  wf?: WorkflowPage,
  withLog = false,
): Promise<string> {
  const token = await getSessionToken(page);
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    const infras = await page.request
      .post(`${config.baseURL}/api/cm-beetle/ListInfra`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { pathParams: { nsId: testNamespace.id } },
      })
      .then(r => r.json())
      .then(b => b?.responseData?.data?.infra ?? [])
      .catch(() => []);
    const mine = (infras as any[]).find((i: any) =>
      String(i?.id ?? '').startsWith(`${seed}-`),
    );
    // ★ 레코드가 생겼다고 다 된 것이 아니다.
    //
    //   인프라는 장비가 아직 하나도 뜨지 않아도 레코드로 먼저 남고, 전량 실패해도 남는다. 그것을
    //   "만들어졌다"로 읽으면 뒤따르는 판정이 `Creating` 인 것을 붙잡고 "정상이 아니다"라고 하거나,
    //   실패한 것을 성공으로 넘긴다. 실제로 둘 다 겪었다. 만들기가 끝날 때까지 기다린다 —
    //   끝났는지는 상태가 Creating 을 벗어났는지로 본다. 실패로 끝난 것도 반환한다: 무엇이 잘못됐는지는
    //   그 다음 판정이 말해야 하고, 여기서 삼키면 원인이 사라진다. (2026-07-31)
    if (mine?.id && !/creating/i.test(String(mine.status ?? ''))) {
      console.log(`[인프라] ${mine.id} = ${mine.status}`);
      return mine.id;
    }

    // Keep the graph in view while the wait goes on, and keep doing it.
    //
    // The viewer redraws itself every three seconds and the page returns to the top each time, so
    // the tasks turning green scroll off the bottom - the one thing worth watching during these
    // minutes leaves the screen. Putting it back once per poll is not enough: the view is at the
    // top for most of the twenty seconds in between. So the wait is spent watching, not sleeping.
    // Spend the wait on the run rather than in front of it. The graph stays in view, and every
    // other round we open the task that just finished and its log - the viewer has all of it, and
    // minutes of a still screen is the one thing a recording cannot afford.
    for (let i = 0; i < 7; i++) {
      await wf?.revealWholeRunGraph().catch(() => {});
      if (i === 2 || i === 5) {
        // The log is opened on one run only - see openTaskLog. Every track shows the graph and the
        // task detail; only the track that asked for it goes as far as the log.
        await wf?.browseRunWhileWaiting(withLog && i === 5).catch(() => {});
      }
      await page.waitForTimeout(3_000);
    }
  }
  throw new Error(`"${seed}" 접두어로 만들어진 인프라를 찾지 못했다`);
}

/**
 * What state the infrastructure is actually in, asked of the thing that built it.
 *
 * The console's list shows a row whether or not any machine came up, so the row is not the answer.
 */
async function getInfraStatus(page: Page, infraId: string): Promise<string> {
  const token = await getSessionToken(page);
  return page.request
    .post(`${config.baseURL}/api/cm-beetle/ListInfra`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { pathParams: { nsId: testNamespace.id } },
    })
    .then(r => r.json())
    .then(b => b?.responseData?.data?.infra ?? [])
    .then((list: any[]) => {
      const mine = list.find((i: any) => String(i?.id ?? '') === infraId);
      return String(mine?.status ?? '알 수 없음');
    })
    .catch(() => '조회 실패');
}

/** The infra a given track created, by the prefix its workflow was given. */
function infraFor(track: string): string {
  const id = recall(`infra:${track}`);
  expect(
    id,
    `${track} 번 트랙이 만든 인프라를 알 수 없다 — 그 인프라를 만드는 구간이 먼저 실행돼야 한다`,
  ).toBeTruthy();
  return id as string;
}

/**
 * Check the tasks, not the run.
 *
 * The closing notify task carries `trigger_rule: all_done`, so it runs whatever happened before it
 * and its success finishes the DAG green. In the ETRI run NCP's `infra_migration` failed while the
 * workflow reported success; reading only the run state would have recorded that as a pass.
 */
Then('워크플로우의 작업별 상태가 모두 정상이다', async ({ page }) => {
  // 복제해서 만든 길은 이름을 `remember` 로만 남긴다 — 그쪽도 받아 준다.
  const name = recall('workflow:last') ?? scenarioState.softwareWorkflowName;
  expect(
    name,
    '먼저 워크플로우를 생성·실행하는 단계가 있어야 한다',
  ).toBeTruthy();

  // Reads what has happened so far rather than waiting for the run to end. Provisioning carries on
  // in the background; holding here would spend minutes watching a progress bar when the next piece
  // of work could be under way. A task that has already failed shows up now, and the rest is judged
  // later from what was actually built.
  // ★ 이미 그 실행을 보고 있으면 아무 데도 가지 않는다.
  //
  //   여기까지 오는 길은 언제나 "워크플로우를 만들고 실행한" 직후라, 화면에는 그 실행 상태가 떠
  //   있다. 그런데 목록에서 다시 찾아 열게 두었더니 — 목록이 여러 쪽으로 늘어나면서 그 행이 지금
  //   쪽에 없으면 "선택돼 있지 않다"고 판단해 검색까지 갔다. 화면에 멀쩡히 떠 있는 것을 두고
  //   목록으로 나갔다 검색해서 돌아오는 장면이 되고, 보는 쪽에서는 무엇을 하는지 알 수 없다.
  //   (2026-07-31)
  const wf = new WorkflowPage(page);
  const graph = page.getByTestId('workflow-run-graph');
  if (!(await graph.isVisible({ timeout: 2_000 }).catch(() => false))) {
    await wf.openRunViewer(name as string);
  }
  const failed = graph.locator(
    '[data-state="failed"], [data-state="upstream_failed"]',
  );
  expect(
    await failed.count(),
    '워크플로우 전체 상태가 success 여도 개별 작업이 실패했을 수 있다 — Run Status 의 작업별 상태로 판정한다',
  ).toBe(0);
});

// ── 구간5: the completion notice ────────────────────────────────────────

/**
 * The badge is what says a notification arrived - the list only exists once the panel is opened.
 * Waiting on the list without opening it waits for something that cannot appear.
 */
Given('워크플로우 완료 알림이 도착한다', async ({ page }) => {
  // 종이 아니라 **개수**를 기다린다.
  //
  // ★ `notification-badge` 는 종 자체라 알림이 하나도 없어도 늘 보인다. 이 대기가 통했던 것은
  //   앞 구간이 남긴 알림이 항상 있었기 때문이고, 시작할 때 알림함을 비우게 되자 곧바로
  //   드러났다 — 종은 보이는데 목록은 비어 있어 다음 단계가 열자마자 실패했다.
  //   `notification-count` 는 count > 0 일 때만 그려지므로, 그것이 나타나는 것이 곧 도착이다.
  await expect(page.getByTestId('notification-count')).toBeVisible({
    timeout: 10 * 60_000,
  });
});

When('알림을 열어 확인하면', async ({ page }) => {
  const notifications = new NotificationPage(page);
  await notifications.open();
  await notifications.waitForAnyItem(60_000);

  const item = page.getByTestId('notification-item').first();
  // Remember which notice this is. Confirming marks that one read, and that is what the next step
  // has to check - not the badge, which stays lit while any other notice is still unread.
  scenarioState.notificationId =
    (await item.getAttribute('data-notification-id')) ?? '';
  await humanClick(item);
  // A beat to read what it says before it is marked read.
  await page.waitForTimeout(1_200);
});

/**
 * Read the notices until none are left unread, and the badge goes.
 *
 * One confirmation is not enough. Each segment is its own run against the same account, so by the
 * time this one gets here the earlier workflow has left a notice of its own - confirming a single
 * item still leaves the badge showing, which read as the product failing to mark anything read.
 * It was doing exactly what it should.
 */
Then('알림이 읽음으로 처리된다', async ({ page }) => {
  await humanClick(page.getByTestId('notification-confirm'));

  // The notice we confirmed leaves the list - that is what being read looks like here.
  //
  // Waiting for the badge to go out instead was wrong: each segment is its own run against the
  // same account, so an earlier workflow has already left a notice of its own, and the badge
  // rightly stays lit for it. The product was marking things read all along.
  const confirmed = page.locator(
    `[data-testid="notification-item"][data-notification-id="${scenarioState.notificationId}"]`,
  );
  await expect(confirmed).toHaveCount(0, { timeout: 15_000 });
});

// ── 구간6: what actually got built ──────────────────────────────────────

/**
 * The security group is the only place that proves the port edit survived the whole chain - model,
 * recommendation, workflow, provisioning. The scenario opens 5555 twice by two different routes, so
 * this is what tells the two apart from a pair of infras that merely came up.
 */
Then(
  '{string} 번 트랙이 만든 인프라의 보안그룹에 5555 포트가 열려 있다',
  async ({ page, request }, track: string) => {
    const infraName = infraFor(track);
    const token = await getSessionToken(page);
    const nsId = testNamespace.id;

    const infraRes = await request.post(
      `${config.baseURL}/api/cm-beetle/GetInfra`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { pathParams: { nsId, infraId: infraName } },
      },
    );
    const infraBody = await infraRes.json().catch(() => ({}));
    const infra =
      infraBody?.responseData?.data ?? infraBody?.responseData ?? {};
    const sgIds: string[] = (infra.node ?? [])[0]?.securityGroupIds ?? [];
    expect(
      sgIds.length,
      `${infraName} 의 노드에서 보안그룹을 찾지 못했다 — 인프라가 아직 만들어지지 않았을 수 있다`,
    ).toBeGreaterThan(0);

    const ports: string[] = [];
    for (const sgId of sgIds) {
      const res = await request.post(
        `${config.baseURL}/api/cb-tumblebug/GetSecurityGroup`,
        {
          headers: { Authorization: `Bearer ${token}` },
          data: { pathParams: { nsId, securityGroupId: sgId } },
        },
      );
      const body = await res.json().catch(() => ({}));
      const sg = body?.responseData?.data ?? body?.responseData ?? {};
      for (const rule of sg.firewallRules ?? []) {
        // The port field is named differently at each layer, and reading the wrong one yields
        // undefined for every rule - which reads as "the port is not open" and is a convincing
        // way to report a working product as broken.
        //   source model  firewallTable[].dstPorts
        //   target model  firewallRules[].Ports
        //   security group (cb-tumblebug)  firewallRules[].Port
        const port = rule?.Port ?? rule?.Ports ?? rule?.ports;
        if (port !== undefined && port !== null) ports.push(String(port));
      }
    }

    expect(
      ports.join(','),
      `${infraName} 의 보안그룹에 5555 가 없다 — 모델 단계에서 넣은 방화벽 규칙이 인프라까지 오지 않았다`,
    ).toContain('5555');
  },
);

/**
 * The naming prefix a track's infrastructure is built with.
 *
 * Date, run and track number, so that no two runs produce the same names - and so that a glance at
 * a resource says roughly when it was made. A fixed prefix collides with itself the second time it
 * is used, and cm-beetle reuses an existing resource when it finds one under the name it wants, so
 * the second run quietly attaches to the first run's network instead of failing outright.
 *
 * The stamp is the date and the time, so the name says when it was made down to the second and two
 * runs on the same day cannot land on the same one. Prefixes take at most 20 characters of
 * alphanumerics and hyphens, which this stays inside: `t1-260729-184430`.
 */
/** Day and time to the second - enough to tell two runs apart, short enough to read on screen. */
function stamp(): string {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  return (
    `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}` +
    `-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`
  );
}

function trackSeed(track: string): string {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, '0');
  const day = `${String(d.getFullYear()).slice(2)}${p2(d.getMonth() + 1)}${p2(d.getDate())}`;
  const time = `${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`;
  return `t${track}-${day}-${time}`;
}

// ── 구간6: what a track actually built ──────────────────────────────────

/**
 * These name the *track* rather than the infrastructure, and look up what that track created.
 *
 * The scenario used to write the name out - `awsb-infra101` - which is the prefix plus whatever the
 * target model happens to carry. That only holds while the naming rule holds, and it cannot tell
 * this run's infrastructure from a leftover with the same name. The id is recorded when the
 * migration finishes and read back here.
 */
Then(
  '{string} 번 트랙이 만든 인프라가 목록에 보인다',
  async ({ page }, track: string) => {
    const infraId = infraFor(track);
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.expectMciVisible(infraId);

    // ★ 목록에 있다는 것만으로는 아무것도 증명하지 못한다.
    //
    //   인프라는 장비가 한 대도 뜨지 않아도 *레코드*로 남는다. AWS 가 그 가용영역에 스펙 용량이
    //   없어 전량 실패한 적이 있는데, 그때도 행은 그대로 목록에 있었고 이 검사는 통과했다 —
    //   "네 대가 다 만들어졌다"고 말하면서 그중 하나는 빈 껍데기였다. 실제로 돌고 있는지까지 본다.
    const status = await getInfraStatus(page, infraId);
    console.log(`[인프라] ${infraId} = ${status}`);
    expect(
      status,
      `${track} 번 트랙 인프라가 정상 상태가 아니다 (${status}) — 목록에 보이는 것과 실제로 떠 있는 것은 다르다`,
    ).toMatch(/Running/i);
  },
);

Given(
  '{string} 번 트랙이 만든 인프라를 선택한다',
  async ({ page }, track: string) => {
    const infraId = infraFor(track);
    scenarioState.infraName = infraId;
    scenarioState.infraId = infraId;
    await new WorkloadPage(page).selectMci(infraId);
  },
);

Given(
  '{string} 번 트랙이 만든 인프라를 삭제한다',
  async ({ page }, track: string) => {
    const infraId = infraFor(track);
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.selectMci(infraId);
    await wl.openDeleteModal();
    // The last delete of the run gets a longer hold - there is nothing after it to watch, and this
    // is where the progress dialog can actually be read.
    await wl.confirmDelete(infraId, 'normal', track === '2' ? 10_000 : 1_500);
    await wl.waitUntilMciGone(infraId);
  },
);

// Where the resources must stay for the testers to look at (the consortium's environment), the
// infra is suspended rather than deleted (2026-12-14).
Given(
  '{string} 번 트랙이 만든 인프라를 일시 중지한다',
  async ({ page }, track: string) => {
    const infraId = infraFor(track);
    const wl = new WorkloadPage(page);
    await wl.stopInstance(infraId);
    await wl.expectLifecycleModalClosed();
    await wl.waitUntilSuspended(infraId);
  },
);

// ── 구간7·8: software, judged by the install rather than the run ────────

When(
  '{string} 타깃 SW 모델로 {string} 번 트랙이 만든 인프라에 소프트웨어 마이그레이션 워크플로우를 생성하고 실행하면',
  async ({ page }, swModelName: string, track: string) => {
    const infraName = infraFor(track);
    scenarioState.infraName = infraName;
    scenarioState.infraId = infraName;
    scenarioState.swRunStartedAt = Date.now();
    const models = new ModelsPage(page);
    const wf = new WorkflowPage(page);
    const name = `${workflowData.createNamePrefix}-sw-${stamp()}`;

    await models.openWorkflowEditorFromTarget(uniqueName(swModelName));
    await wf.expectDesignerOpen();
    await wf.fillWorkflowName(name, descriptions.softwareWorkflow);
    await wf.selectTaskInDesigner(workflowData.softwareMigrationTask);
    await wf.setTaskParam('query', 'infraId', infraName);
    await wf.saveWorkflow();

    // Same as the infra workflow: saving leaves us on this one's Run Status, so we wait here for
    // airflow to have the DAG and press Run without going anywhere.
    await waitForDagRegistered(page, name);
    await wf.runHere();
    scenarioState.softwareWorkflowName = name;
    // The next segment is a separate run, so it cannot see this variable. It needs the name to know
    // which workflow to watch while the install goes on.
    remember('sw-workflow', name);
    remember('workflow:last', name);
  },
);

/**
 * Wait for the install, not for the workflow.
 *
 * grasshopper takes the request and installs asynchronously, so the workflow is done as soon as it
 * has handed the job over - 4.4 seconds in the ETRI run, with the install barely started. This is
 * the long stretch that is deliberately left out of the recording.
 */
/**
 * Wait for the install, not for the screen.
 *
 * grasshopper takes the request and installs asynchronously, so the workflow is finished as soon as
 * it has handed the job over - 4.4 seconds in the ETRI run, with the install barely started. The
 * results button does not exist yet at that point either, so watching for it waits on the wrong
 * thing; the install list is what actually moves.
 *
 * This is the long stretch deliberately left out of the recording.
 */
/**
 * Confirm the install has been taken on, and leave it running.
 *
 * grasshopper installs asynchronously and takes several minutes over it. Sitting here would spend
 * that time watching, when the only thing that matters at this point is that the work was accepted -
 * the outcome is read in the next segment, from the install list. That is also what a person does:
 * start it, go and do something else, come back to the result.
 */
Then('소프트웨어 설치가 시작된다', async ({ page }) => {
  const token = await getSessionToken(page);
  const deadline = Date.now() + 5 * 60_000;
  while (Date.now() < deadline) {
    const list = await readSoftwareStatuses(
      page,
      token,
      undefined,
      scenarioState.infraName,
    );
    if (list.length) {
      console.log(`[seg7] 설치 착수 확인 — 대상 ${list.length}개`);
      return;
    }
    await page.waitForTimeout(15_000);
  }
  throw new Error(
    '소프트웨어 설치가 시작되지 않았다 — grasshopper 에 실행 기록이 없다',
  );
});

/**
 * Wait for the install to settle, then report what happened.
 *
 * Called at the start of the segment that reads the result, so the waiting happens where the answer
 * is needed rather than where the work was started.
 */
Given(
  '{string} 번 트랙이 만든 인프라의 소프트웨어 설치가 끝나기를 기다린다',
  async ({ page }, track: string) => {
    const infraName = infraFor(track);
    scenarioState.infraName = infraName;
    scenarioState.infraId = infraName;

    // Wait where the work is shown.
    //
    // ★ This step used to poll an API and nothing else, so the screen stayed on whatever the last
    //   segment had left up - the source services list - for the entire install. That was most of
    //   the take: minutes of a list nobody was using. The software migration workflow's Run Status
    //   is the screen this is happening on, so we open it and stay there.
    const wf = new WorkflowPage(page);
    const swWorkflow = recall('sw-workflow');
    if (swWorkflow) {
      await wf.gotoWorkflows();
      await wf.selectWorkflow(swWorkflow).catch(() => {});
      await wf.revealWholeRunGraph().catch(() => {});
    }

    // An install of 71 items on NCP took over 40 minutes (2026-12-16, GCP -> NCP), past the 40-minute
    // budget the login step gives every scenario. Give the install its own two hours.
    test.setTimeout(150 * 60_000);
    const token = await getSessionToken(page);
    const deadline = Date.now() + 120 * 60_000;
    let last = '';
    let round = 0;
    while (Date.now() < deadline) {
      const list = await readSoftwareStatuses(
        page,
        token,
        undefined,
        infraName,
      );
      if (list.length) {
        const done = list.filter(s => s.status === 'finished').length;
        const failed = list.filter(s => s.status === 'failed');
        const pending = list.filter(
          s => s.status !== 'finished' && s.status !== 'failed',
        );
        const line = `${done}/${list.length} 완료, ${failed.length} 실패, ${pending.length} 남음`;
        if (line !== last) {
          console.log(`[seg8] ${line}`);
          last = line;
        }
        if (!pending.length) {
          scenarioState.swMigrationRows = list;
          return;
        }
      }
      // Spend the wait on the run rather than in front of it - same as the infra wait.
      for (let i = 0; i < 10; i++) {
        if (swWorkflow) {
          await wf.revealWholeRunGraph().catch(() => {});
          if (round % 3 === 1 && i === 4) {
            await wf.browseRunWhileWaiting().catch(() => {});
          }
        }
        await page.waitForTimeout(3_000);
      }
      round++;
    }
    throw new Error('소프트웨어 설치가 한 시간 안에 끝나지 않았다');
  },
);

/**
 * The per-software rows grasshopper reports for a run.
 *
 * Two calls, because the two endpoints answer different questions. The list gives one entry per
 * run with its target and overall state but *no* per-software detail; the detail only comes from
 * asking for a specific execution. So when we do not already hold an id - each segment runs on its
 * own and remembers nothing - the run is found by the infra it installed onto, newest first.
 */
async function readSoftwareStatuses(
  page: Page,
  token: string,
  executionId?: string,
  infraName?: string,
): Promise<
  Array<{ software_name: string; status: string; error_message?: string }>
> {
  const auth = { Authorization: `Bearer ${token}` };
  const post = (op: string, data: unknown) =>
    page.request
      .post(`${config.baseURL}/api/cm-grasshopper/${op}`, {
        headers: auth,
        data,
      })
      .then(r => r.json())
      .then(b => b?.responseData)
      .catch(() => null);

  let id = executionId;
  if (!id) {
    const runs = (await post('List-Software-Migration-Status', {})) ?? [];
    const forInfra = (Array.isArray(runs) ? runs : []).filter((run: any) =>
      (run?.target_mappings ?? []).some(
        (m: any) => !infraName || m?.target?.infra_id === infraName,
      ),
    );
    // Newest last in the list, so take it from the end.
    id = forInfra[forInfra.length - 1]?.execution_id;
  }
  if (!id) return [];

  const detail = await post('Get-Software-Migration-Status', {
    pathParams: { executionId: id },
  });
  return ((detail as any)?.target_mappings ?? []).flatMap(
    (m: any) => m?.software_migration_status_list ?? [],
  );
}

/**
 * Read the install list for an infra, from grasshopper.
 *
 * The scenario says the install is judged by what was installed, not by the workflow or the screen
 * - so this asks the service that did the installing. It also names the infra for the steps after
 * it, which matters because each segment is run on its own and starts with nothing remembered.
 */
Given(
  '{string} 번 트랙이 만든 인프라의 소프트웨어 설치 결과를 조회한다',
  async ({ page }, track: string) => {
    const infraName = infraFor(track);
    scenarioState.infraName = infraName;
    scenarioState.infraId = infraName;

    const token = await getSessionToken(page);
    const rows = await readSoftwareStatuses(
      page,
      token,
      scenarioState.swExecutionIds?.[0],
      infraName,
    );
    expect(
      rows.length,
      `${infraName} 에 대한 소프트웨어 설치 기록이 없다 — 마이그레이션이 실행되지 않았다`,
    ).toBeGreaterThan(0);
    scenarioState.swMigrationRows = rows;

    const done = rows.filter(r => r.status === 'finished').length;
    const failed = rows.filter(r => r.status === 'failed');
    console.log(
      `[seg8] 설치 ${done}/${rows.length} 완료, 실패 ${failed.length}건`,
    );
  },
);

Then(
  '소프트웨어 마이그레이션 결과에 {string} 가 설치 성공으로 보인다',
  async ({ page: _page }, software: string) => {
    const rows = scenarioState.swMigrationRows ?? [];
    const row = rows.find((r: any) => r.software_name === software);
    expect(
      row,
      `설치 목록에 ${software} 가 없다 — 소스에서 수집되지 않았을 수 있다`,
    ).toBeTruthy();
    expect(
      row.status,
      `${software} 설치가 끝나지 않았거나 실패했다: ${row.status} ${row.error_message ?? ''}`,
    ).toBe('finished');
  },
);

/**
 * Run a load test against one named server of a migrated infra.
 *
 * The server is the one that came from the named source (TEST_SW_SOURCES "name=ip"): cb-tumblebug
 * names a node after its source's private address (ng-ip-10-0-1-11-...). The cloud-to-cloud track is
 * built from the chain source alone, so its only node is that server even though its name carries
 * the address it had on the first cloud.
 *
 * cm-ant has one shared load generator and refuses a second run while one is going (BAR-1414), so
 * servers are tested one after another: the result step waits for this run to finish first.
 */
Given(
  '{string} 번 트랙이 만든 인프라의 {string} 서버에 부하 테스트를 실행한다',
  async ({ page }, track: string, source: string) => {
    await runLoadTestOn(page, track, source);
  },
);

async function runLoadTestOn(
  page: Page,
  track: string,
  source: string,
): Promise<void> {
  {
    const infraName = infraFor(track);
    scenarioState.infraName = infraName;
    scenarioState.infraId = infraName;

    const token = await getSessionToken(page);
    const infra = await page.request
      .post(`${config.baseURL}/api/cm-beetle/GetInfra`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { pathParams: { nsId: testNamespace.id, infraId: infraName } },
      })
      .then(r => r.json())
      .then(b => b?.responseData?.data ?? b?.responseData ?? {})
      .catch(() => ({}));
    const nodes: any[] = infra.node ?? [];
    const ip = (process.env.TEST_SW_SOURCES ?? '')
      .split(',')
      .map(x => x.trim().split('='))
      .find(([n]) => n === source)?.[1];
    expect(ip, `TEST_SW_SOURCES 에 ${source} 가 없다`).toBeTruthy();
    let node = nodes.find(n =>
      String(n.id ?? '').includes(`ip-${ip!.replace(/\./g, '-')}`),
    );
    if (
      !node &&
      nodes.length === 1 &&
      source === process.env.TEST_CHAIN_SOURCE
    ) {
      node = nodes[0];
    }
    expect(node, `${infraName} 에 ${source} 에서 온 서버가 없다`).toBeTruthy();
    const host = node.publicIP ?? '';
    expect(host, `${node.id} 의 공인 주소를 찾지 못했다`).toBeTruthy();
    scenarioState.nodeId = node.id;
    scenarioState.nodePublicIp = host;
    console.log(
      `[seg9] 부하 대상 ${source} → ${node.id} (${host}:${workload.loadTest.port})`,
    );

    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.selectOnlyMci(infraName);
    await wl.openServerTab();
    await wl.selectNode(node.id ?? '');
    await wl.runLoadTest({ ...workload.loadTest, targetHost: host });
  }
}

/**
 * Run a load test against the migrated infra.
 *
 * The load settings live on the *node*, not on the infra - ticking the infra row leaves the button
 * out of reach. And the target address has to be looked up: each segment runs on its own, so
 * nothing is remembered from the run that created the machine.
 */
Given(
  '{string} 번 트랙이 만든 인프라에 부하 테스트를 실행한다',
  async ({ page }, track: string) => {
    const infraName = infraFor(track);
    scenarioState.infraName = infraName;
    scenarioState.infraId = infraName;

    const token = await getSessionToken(page);
    const infra = await page.request
      .post(`${config.baseURL}/api/cm-beetle/GetInfra`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { pathParams: { nsId: testNamespace.id, infraId: infraName } },
      })
      .then(r => r.json())
      .then(b => b?.responseData?.data ?? b?.responseData ?? {})
      .catch(() => ({}));
    const node = (infra.node ?? [])[0] ?? {};
    const host = node.publicIP ?? '';
    expect(host, `${infraName} 의 노드 주소를 찾지 못했다`).toBeTruthy();
    scenarioState.nodeId = node.id;
    scenarioState.nodePublicIp = host;
    console.log(
      `[seg8] 부하 대상 ${node.id} (${host}:${workload.loadTest.port})`,
    );

    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.selectMci(infraName);
    await wl.openServerTab();
    await wl.selectNode(node.id ?? '');
    await wl.runLoadTest({ ...workload.loadTest, targetHost: host });
  },
);

// ── 재실행 시연: 병렬 샘플에서 일부만 실패시켜 버튼이 무엇을 하는지 보여준다 ──
//
// 실제 마이그레이션으로는 이걸 보여줄 수 없다. 실패를 만들려면 자원을 만들다 말아야 하고, 그건
// 비용과 뒷정리를 남긴다. 그래서 bash 만 쓰는 샘플을 따로 둔다 — 두 갈래가 나란히 돌고 한쪽만
// 실패하므로, "이 작업만" 과 "이 작업부터 아래로" 의 차이가 화면에서 그대로 보인다.
//
// 샘플은 미리 등록돼 있어야 한다(fixtures/sample-parallel-failure-workflow.json).

Given('실패 샘플 워크플로우를 연다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.gotoWorkflows();
  await wf.selectWorkflow(workflowData.failureSampleName);
  await wf.revealWholeRunGraph();
});

When('실패 샘플 워크플로우를 실행한다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.runHere();
  const state = await wf.waitForRunSettled();
  expect(state, '샘플이 실패로 끝나야 재실행을 보여줄 수 있다').toContain(
    'failed',
  );
});

When('실패한 {string} 작업만 다시 실행한다', async ({ page }, task: string) => {
  const wf = new WorkflowPage(page);
  await wf.pickTask(task);
  await wf.rerunFromSelected('only');
  await wf.waitForRunSettled();
});

When(
  '{string} 작업부터 아래로 모두 다시 실행한다',
  async ({ page }, task: string) => {
    const wf = new WorkflowPage(page);
    await wf.pickTask(task);
    await wf.rerunFromSelected('after');
    await wf.waitForRunSettled();
  },
);

When('실패한 작업을 모두 다시 실행한다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.rerunAllFailed();
  await wf.waitForRunSettled();
});

Then('워크플로우는 여전히 실패로 남는다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  const state = await wf.waitForRunSettled();
  // 샘플의 실패 작업은 언제나 실패한다 - 재실행이 결과를 바꾸지 않는 것이 정상이고,
  // 여기서 보여주려는 것은 결과가 아니라 *어떤 작업이 다시 돌았는가* 다.
  expect(state).toContain('failed');
});

// ── 값이 다음 단계까지 살아 있는지 ──────────────────────────────────────
//
// 이 시나리오가 보여주려는 것은 화면 조작이 아니라 *값이 이어진다*는 것이다. 소스 모델에서 연
// 포트가 타깃 모델에 남고, 타깃 모델이 워크플로우로 넘어가고, 그 워크플로우가 실제 장비를
// 만든다. 말로는 이어졌다고 할 수 있지만 화면에서 짚어 주지 않으면 보는 사람은 알 수 없다.

/**
 * Open the task's parameters and read down them, without singling anything out.
 *
 * For the track that changes nothing there is no value to point at - but what the recommendation
 * filled in is exactly what the other three tracks are measured against, so it is worth seeing.
 */
Then(
  '워크플로우의 {string} 작업 파라미터를 훑어본다',
  async ({ page }, taskName: string) => {
    const wf = new WorkflowPage(page);
    await wf.pickTask(taskName, false);
    await wf.scrollThroughParams();
  },
);

// ── 구간11: 용량 부족으로 실패한 인프라를 존을 바꿔 다시 만든다 ──────────
//
// 기존 로직은 그대로 둔다. 어느 존이 비었고 어디로 옮겨야 하는지는 CSP 마다 다르고 응답 문구에서
// 읽어 내는 것이라, 자동으로 고르는 규칙을 둘 근거가 없다. 사람이 메시지를 읽고 판단하는 일이므로
// 그 판단을 화면에서 보여 주는 것으로 갈음한다.

Given('실패한 인프라 마이그레이션 워크플로우를 연다', async ({ page }) => {
  const name = process.env.TEST_FAILED_WORKFLOW ?? recall('workflow:4');
  expect(
    name,
    '실패한 워크플로우 이름이 필요하다 — TEST_FAILED_WORKFLOW 로 넘긴다',
  ).toBeTruthy();

  const wf = new WorkflowPage(page);
  await wf.gotoWorkflows();
  await wf.openRunViewer(name as string, true);
  remember('workflow:failed', name as string);
});

Then(
  '실패한 작업의 로그에서 용량 부족과 대신 쓸 존을 읽는다',
  async ({ page }) => {
    const wf = new WorkflowPage(page);
    // 런 그래프의 노드는 *작업 이름*으로 그려진다 (컴포넌트 이름이 아니다).
    await wf.pickTask('infra_migration', false);
    await wf.openTaskLog();

    const log = page.getByTestId('workflow-run-log').first();
    await expect(log).toBeVisible({ timeout: 15_000 });
    const text = (await log.innerText().catch(() => '')) || '';

    expect(
      text,
      '실패 로그에 용량 부족 안내가 없다 — 다른 이유로 실패한 실행이다',
    ).toMatch(/InsufficientInstanceCapacity/i);

    // ★ 쓸 존을 *메시지에서 읽는다*.
    //
    //   박아 넣으면 "읽고 판단한다"가 성립하지 않는다. AWS 는 어느 존이 비었고 어디로 가면 되는지를
    //   응답에 함께 적어 준다 — "...(ap-northeast-2a). ... or choosing ap-northeast-2c."
    //   그 문구 형식은 AWS 것이라 다른 CSP 에는 그대로 통하지 않는다. 그래서 이것을 제품 로직으로
    //   삼지 않고, 사람이 하는 판단을 그대로 따라 하는 *선택적* 시나리오로만 둔다.
    const requested = text.match(
      /Availability Zone you requested\s*\(([^)]+)\)/i,
    )?.[1];
    const suggested = text.match(/choosing\s+([A-Za-z0-9-]+)/i)?.[1];

    console.log(`[구간11] 요청했던 존: ${requested ?? '읽지 못함'}`);
    console.log(`[구간11] 안내받은 존: ${suggested ?? '읽지 못함'}`);

    expect(
      suggested,
      '로그에서 대신 쓸 존을 읽지 못했다 — 안내 문구 형식이 달라졌을 수 있다',
    ).toBeTruthy();

    remember('zone:suggested', suggested as string);
  },
);

When(
  '그 워크플로우를 복제해 안내받은 존으로 바꿔 실행하면',
  async ({ page }) => {
    const zone = recall('zone:suggested');
    expect(zone, '앞 단계에서 읽은 존이 없다').toBeTruthy();

    const seed = trackSeed('z');
    const name = `${workflowData.createNamePrefix}-${seed}`;
    const wf = new WorkflowPage(page);

    await wf.cloneAndEdit();
    await wf.fillWorkflowName(name, descriptions.infraWorkflowZoneFixed);

    await wf.selectTaskInDesigner(workflowData.infraMigrationTask);
    await wf.setTaskParam('query', 'nameSeed', seed);

    const subnets = await wf.setSubnetZone(zone as string);
    console.log(`[구간11] 서브넷 ${subnets} 곳에 존 ${zone} 지정`);

    await wf.saveWorkflow();
    await waitForDagRegistered(page, name);
    await wf.gotoWorkflows();
    await wf.openRunViewer(name, true);
    await wf.runHere();

    remember('workflow:last', name);
    const infraId = await waitForInfraCreated(page, seed, wf);
    remember('infra:z', infraId);
    scenarioState.infraName = infraId;
    scenarioState.infraId = infraId;
  },
);

Then('존을 바꿔 만든 인프라가 정상이다', async ({ page }) => {
  const infraId = recall('infra:z');
  expect(infraId, '존을 바꿔 만든 인프라를 알 수 없다').toBeTruthy();

  const wl = new WorkloadPage(page);
  await wl.gotoMci();
  await wl.expectMciVisible(infraId as string);

  const status = await getInfraStatus(page, infraId as string);
  console.log(`[구간11] ${infraId} = ${status}`);
  expect(
    status,
    `존을 바꿔 만든 인프라가 정상 상태가 아니다 (${status})`,
  ).toMatch(/Running/i);
});

Given('존을 바꿔 만든 인프라를 삭제한다', async ({ page }) => {
  const infraId = recall('infra:z');
  if (!infraId) return;
  const wl = new WorkloadPage(page);
  await wl.gotoMci();
  await wl.selectMci(infraId as string);
  await wl.openDeleteModal();
  await wl.confirmDelete(infraId as string, 'normal', 10_000);
  await wl.waitUntilMciGone(infraId as string);
});

// ── 알림: 일이 끝났음을 확인하고 치우는 것까지가 그 작업의 마지막 ──────
//
// 알림이 날아오는 것으로 끝내면 보는 사람은 그게 무슨 알림이었는지 모른다. 열어서 읽고, 한 박자
// 두고, 읽음으로 처리해 배지를 끄는 데까지가 사람이 하는 일이다. 다음 구간의 알림함이 앞
// 구간 것으로 어수선해지지 않는 효과도 있다.

Given('알림함을 비운다', async ({ page }) => {
  await new NotificationPage(page).clearAll();
});

/**
 * Close out the job by finding *its* notice, not whatever is on top.
 *
 * The environment produces system notices of its own, so "the newest one" is regularly something
 * else entirely. The workflow name is in the message, which is what makes it findable.
 *
 * Not fatal if it never turns up - the job was already judged by its real result, and a missing
 * announcement is not worth losing a take over.
 */
/**
 * Stay on the run status screen until the notice arrives.
 *
 * A long job announces itself when it finishes, and this is the one place in the walkthrough that
 * shows it happening. Waiting here rather than wandering off means the screen does not change
 * while nothing is happening - the wait is one still frame, easy to cut, and what follows starts
 * exactly when the notice appears.
 *
 * Nothing is asserted about the wait itself; the step after this is the one that opens it.
 */
Given('실행 화면에서 완료 알림이 올 때까지 기다린다', async ({ page }) => {
  const count = page.getByTestId('notification-count');
  const arrived = await count
    .waitFor({ state: 'visible', timeout: 10 * 60_000 })
    .then(
      () => true,
      () => false,
    );
  console.log(
    arrived ? '[알림] 도착 — 화면에 배지가 떴다' : '[알림] 오지 않았다',
  );
});

Then('완료 알림을 읽고 지운다', async ({ page }) => {
  const notifications = new NotificationPage(page);
  const mine = recall(`workflow:last`) ?? scenarioState.softwareWorkflowName;
  const found = mine
    ? await notifications.readAndClearFor(mine as string)
    : false;
  if (!found) {
    console.log(`[알림] "${mine ?? '이름 없음'}" 알림을 찾지 못해 넘어간다`);
  }
});

Then('알림이 몇 건 남았는지 확인한다', async ({ page }) => {
  const notifications = new NotificationPage(page);
  await notifications.open();
  const left = await notifications.count();
  console.log(`[알림] 남은 알림 ${left} 건`);
  // 하나도 없으면 보여줄 것이 없다 — 앞 구간들이 실제로 돌았는지부터 의심할 자리다.
  expect(
    left,
    '남은 알림이 없다 — 앞 구간이 알림을 남기지 않았다',
  ).toBeGreaterThan(0);
});

Then('알림을 하나씩 열어 확인하고 지운다', async ({ page }) => {
  const cleared = await new NotificationPage(page).readAndClearEachOne();
  console.log(`[알림] ${cleared} 건을 하나씩 확인하고 지웠다`);
  expect(cleared, '지울 알림이 하나도 없다').toBeGreaterThan(0);
});

/**
 * Clear what is left in one press.
 *
 * Reading a notice and closing it has already been shown by the step before this. Repeating it
 * down the whole stack adds nothing and leaves the cursor travelling to a row and back for each
 * one - which is what a person avoids by pressing "Mark all read".
 */
Then('남은 알림을 모두 비운다', async ({ page }) => {
  await new NotificationPage(page).clearAll();
});

Then('알림함이 비었다', async ({ page }) => {
  await new NotificationPage(page).expectEmpty();
});

// ── 구간6b 보강: 만들어진 서버를 노드 상세에서 확인한다 ───────────────────────

/**
 * Open the node detail of the infrastructure a track built.
 *
 * Why here rather than in the workflow: the values a person changed - the spec, the port - are
 * carried in the workflow's request body, and reading them there means expanding folded panels
 * and scrolling for a string. The node detail says what was actually created, in one place.
 */
When(
  '{string} 번 트랙이 만든 인프라의 노드 상세를 열면',
  async ({ page }, track: string) => {
    const infraId = infraFor(track);
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.selectMci(infraId);
    // The detail opens on its Detail tab; the server cards are on the Server tab.
    await wl.openServerTab();
    await wl.selectNode('');
  },
);

/**
 * The fields that say what was built.
 *
 * Each is checked for a real value, not merely for being on screen: the row renders either way,
 * and a field read under the wrong name comes out as the placeholder. That is exactly how the
 * region row would have failed - the response spells it lower case while the declared type said
 * otherwise - and nothing would have complained.
 */
Then(
  '노드 상세에 사양·이미지·네트워크·CSP 자원 ID 가 보인다',
  async ({ page }) => {
    const fields = [
      'node-info-spec',
      'node-info-image',
      'node-info-vnet',
      'node-info-subnet',
      'node-info-sshkey',
      'node-info-disk',
      'node-info-region',
      'node-info-csp-resource-id',
    ];
    for (const testId of fields) {
      const cell = page.getByTestId(testId).first();
      await expect(cell, `${testId} 가 화면에 없다`).toBeVisible({
        timeout: 20_000,
      });
      const text = ((await cell.textContent()) ?? '').trim();
      expect(
        text,
        `${testId} 가 비어 있다 — 필드 이름이 응답과 어긋났을 수 있다`,
      ).not.toBe('');
      expect(text, `${testId} 가 값 대신 자리표시자다`).not.toBe('--');
    }
  },
);

/** Expand a security group - the call goes out at this click, not before. */
When('노드 상세에서 보안 그룹을 펼치면', async ({ page }) => {
  const toggle = page.locator('[data-testid^="node-sg-toggle-"]').first();
  await expect(toggle, '보안 그룹이 없다').toBeVisible({ timeout: 20_000 });
  await humanClick(toggle);
});

/**
 * The port a person added to the model, read from the rules of the group that was created.
 *
 * This is the check the scenario used to make against the workflow's request body. There it only
 * proved that we had *asked* for the port; here it proves the security group actually carries it.
 */
Then(
  '보안 그룹 규칙에 {string} 포트가 보인다',
  async ({ page }, port: string) => {
    const ports = page.locator('[data-testid^="node-sg-rule-port-"]');
    await expect(ports.first(), '보안 그룹 규칙이 그려지지 않았다').toBeVisible(
      {
        timeout: 20_000,
      },
    );
    const values = await ports.allTextContents();
    const found = values.some(v => v.split(/[^0-9]+/).includes(port));
    expect(
      found,
      `보안 그룹 규칙에 ${port} 이 없다 — 규칙: ${values.join(', ')}`,
    ).toBe(true);
  },
);

/**
 * The spec of the machine that was built.
 *
 * The scenario used to read this from the workflow's request body, which only says what was
 * asked for. What matters is what came out - and that is what this row carries.
 */
Then('노드 상세의 사양이 {string} 이다', async ({ page }, spec: string) => {
  const cell = page.getByTestId('node-info-spec').first();
  await expect(cell, '사양 칸이 화면에 없다').toBeVisible({ timeout: 20_000 });
  await expect(cell, `사양이 ${spec} 이 아니다`).toContainText(spec, {
    timeout: 10_000,
  });
});

// ── v0.7.0 구간8: a workflow put together by hand, one task taking the other's result ──

/**
 * A new workflow whose first task looks up a target model and whose second migrates it, the body
 * of the second filled field by field from the first task's result.
 *
 * ★ The workflow a target model generates looks the same on the canvas, but it does not use Task
 *   to Task: its migration body is a copy of the model taken when the workflow was made, and the
 *   lookup's result goes nowhere. Here the person builds it from Add, so the migration gets
 *   whatever the lookup returns when it runs - which is the point of the feature. (2026-12-14
 *   user decision; analysis ANALYSIS-BAR-2387-구간8-직접조립워크플로우-TaskToTask)
 */
const T2T_LOOKUP = 'get_target_model';
const T2T_MIGRATE = 'migrate_infra';
// Each body field comes from the lookup's `cloudInfraModel`; `lineage` from its top level, so the
// infra still names the models it came from.
const T2T_FIELDS: Array<[string, string]> = [
  ['description', '$.cloudInfraModel.description'],
  ['status', '$.cloudInfraModel.status'],
  ['targetCloud', '$.cloudInfraModel.targetCloud'],
  ['targetInfra', '$.cloudInfraModel.targetInfra'],
  ['targetK8sCluster', '$.cloudInfraModel.targetK8sCluster'],
  ['targetVNet', '$.cloudInfraModel.targetVNet'],
  ['targetSshKey', '$.cloudInfraModel.targetSshKey'],
  ['targetSpecList', '$.cloudInfraModel.targetSpecList'],
  ['targetOsImageList', '$.cloudInfraModel.targetOsImageList'],
  ['targetSecurityGroupList', '$.cloudInfraModel.targetSecurityGroupList'],
  ['lineage', '$.lineage'],
];

async function targetModelId(page: Page, name: string): Promise<string> {
  const token = await getSessionToken(page);
  const models = await page.request
    .post(`${config.baseURL}/api/cm-damselfly/GetModels`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { queryParams: { modelStage: 'target' } },
    })
    .then(r => r.json())
    .then(b => b?.responseData ?? [])
    .catch(() => []);
  const hit = (Array.isArray(models) ? models : []).find(
    (m: any) => m?.userModelName === name,
  );
  expect(hit?.id, `목표 모델 "${name}" 이 cm-damselfly 에 없다`).toBeTruthy();
  return hit.id as string;
}

/** Open the task that was dropped last and give it a name a person would choose. */
async function nameDroppedTask(page: Page, wf: WorkflowPage, name: string) {
  await humanClick(page.locator('.sqd-step-task').last());
  await expect(wf.taskEditorPanel).toBeVisible({ timeout: 15_000 });
  await wf.renameSelectedTask(name);
}

Given(
  '새 워크플로우에 {string} 타깃 모델을 조회하는 태스크를 놓는다',
  async ({ page }, model: string) => {
    const wf = new WorkflowPage(page);
    const modelName = uniqueName(model);
    const id = await targetModelId(page, modelName);
    await wf.gotoWorkflows();
    await wf.startNewWorkflowFromList();
    const name = `t2t-${stamp()}`;
    await wf.fillWorkflowName(
      name,
      `Look up target model ${modelName} and migrate it with the result`,
    );
    await wf.dropFromPaletteOnEmptyCanvas(
      'damselfly_task_get_cloud_infra_model',
    );
    await nameDroppedTask(page, wf, T2T_LOOKUP);
    await wf.setTaskParam('path', 'id', id);
    await wf.setTaskParam('query', 'modelType', 'cloud');
    scenarioState.t2tWorkflowName = name;
  },
);

Given('그 뒤에 마이그레이션 태스크를 놓는다', async ({ page }) => {
  const wf = new WorkflowPage(page);
  await wf.dragFromPalette('beetle_task_infra_migration', T2T_LOOKUP);
  await nameDroppedTask(page, wf, T2T_MIGRATE);
  const seed = trackSeed('t2t');
  await wf.setTaskParam('path', 'nsId', testNamespace.id);
  await wf.setTaskParam('query', 'nameSeed', seed);
  scenarioState.t2tSeed = seed;
  // Show what a dropped component starts with: the API's example values in every body field.
  await page
    .getByTestId('wf-field-ref-add-body_params.description')
    .scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
});

/**
 * ★ A component dropped from the palette starts with the API's example values in every body field, and
 *   whatever is not replaced goes out as it is - the example NLB entry pointed at a node group called
 *   "string" and cm-beetle refused the whole request (2026-12-14). The model has no NLB, so the entry
 *   is removed, on screen, as a person would have to today.
 */
Given('쓰지 않는 NLB 예시 항목을 지운다', async ({ page }) => {
  const toggle = page.getByTestId('wf-toggle-body_params.targetNlbList');
  const remove = page.getByTestId(
    'wf-array-remove-body_params.targetNlbList[0]',
  );
  if (!(await remove.isVisible().catch(() => false))) {
    await toggle.scrollIntoViewIfNeeded();
    await humanClick(toggle);
  }
  await expect(remove).toBeVisible({ timeout: 10_000 });
  await remove.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1200);
  for (let i = 0; i < 5 && (await remove.isVisible().catch(() => false)); i++)
    await humanClick(remove);
  await expect(remove).toHaveCount(0);
  await page.waitForTimeout(800);
});

When('본문을 조회 결과에서 필드마다 고르면', async ({ page }) => {
  const wf = new WorkflowPage(page);
  for (const [field, path] of T2T_FIELDS) {
    await wf.referenceAdd(field).scrollIntoViewIfNeeded();
    await humanClick(wf.referenceAdd(field));
    await expect(wf.referencePicker).toBeVisible({ timeout: 15_000 });
    await wf.chooseReferenceValue(T2T_LOOKUP, path);
    await page.waitForTimeout(600);
    await wf.applyReference();
    // Picking stays on after a value is applied; leave it before the next field.
    const stop = page.getByTestId('wf-ref-pick-cancel');
    if (await stop.isVisible().catch(() => false)) await humanClick(stop);
    await expect(wf.referenceValue(field)).toContainText(
      path.replace('$.', ''),
    );
  }
});

Then(
  '마이그레이션 본문의 칸들이 조회 태스크의 값으로 표시된다',
  async ({ page }) => {
    const wf = new WorkflowPage(page);
    for (const [field] of T2T_FIELDS)
      await expect(wf.referenceValue(field)).toContainText(T2T_LOOKUP);
  },
);

When('직접 만든 워크플로우를 저장하고 실행하면', async ({ page }) => {
  const wf = new WorkflowPage(page);
  const name = scenarioState.t2tWorkflowName as string;
  await wf.closeTaskEditor().catch(() => {});
  await wf.saveWorkflow();
  await waitForDagRegistered(page, name);
  await wf.runHere();
  remember('workflow:t2t', name);
  remember('workflow:last', name);
  const infraId = await waitForInfraCreated(
    page,
    scenarioState.t2tSeed as string,
    wf,
  );
  scenarioState.infraName = infraId;
  scenarioState.infraId = infraId;
  remember('infra:t2t', infraId);
});

/** Segment 8b runs on our environment only, so the clean-up deletes its infra only when there is one. */
Given('구간 8b 를 돌렸다면 그 인프라를 삭제한다', async ({ page }) => {
  const infraId = recall('infra:t2t');
  if (!infraId) return;
  const wl = new WorkloadPage(page);
  await wl.gotoMci();
  await wl.selectMci(infraId);
  await wl.openDeleteModal();
  await wl.confirmDelete(infraId, 'normal', 1_500);
  await wl.waitUntilMciGone(infraId);
});

// ── 대상 CSP 마다: 같은 소스를 CSP 별로 옮긴다 (실행은 이어서, 결과는 모아서) ──────────────

/**
 * The CSPs this run migrates to, as `csp:region` pairs (TEST_TARGET_CSPS). Defaults to cloud A and B.
 *
 * The same five servers go to every CSP on the list. A recommendation answers for one CSP at a
 * time, so each CSP gets its own target model and workflow; the workflows are started one after
 * another without waiting, and the infra is waited for afterwards, all at once. A CSP that fails
 * is recorded and the rest carry on.
 */
function targetCsps(): { csp: string; region: string }[] {
  const raw =
    process.env.TEST_TARGET_CSPS ||
    `${process.env.CSP_A || 'aws'}:${process.env.REGION_A || 'ap-northeast-2'},` +
      `${process.env.CSP_B || 'gcp'}:${process.env.REGION_B || 'asia-northeast3'}`;
  return raw
    .split(',')
    .map(x => x.trim())
    .filter(Boolean)
    .map(x => {
      const [csp, region] = x.split(':');
      return { csp: csp.trim(), region: (region ?? '').trim() };
    });
}

/** nameSeed allows 20 characters, so a CSP is shortened to two letters in it (taw-261215-061500). */
const CSP_SEED: Record<string, string> = {
  aws: 'aw',
  azure: 'az',
  gcp: 'gc',
  ncp: 'nc',
  alibaba: 'al',
  ibm: 'ib',
  nhn: 'nh',
  tencent: 'tc',
};

function cspList(key: string): string[] {
  return JSON.parse(recall(key) || '[]');
}

/** Whether a target model of that name is in cm-damselfly already (read, not clicked). */
async function targetModelExists(page: Page, name: string): Promise<boolean> {
  const token = await getSessionToken(page);
  const res = await page.request.post('/api/cm-damselfly/GetModels', {
    headers: { Authorization: `Bearer ${token}` },
    data: { queryParams: { modelStage: 'target' } },
  });
  const list = ((await res.json().catch(() => ({})))?.responseData ??
    []) as any[];
  return list.some(m => m?.userModelName === name);
}

When(
  '계획 모델로 대상 CSP 마다 인프라 마이그레이션을 시작한다',
  async ({ page }) => {
    const plan = scenarioState.planningModelName;
    const started: string[] = [];
    for (const { csp, region } of targetCsps()) {
      try {
        scenarioState.planningModelName = plan;
        const base = `infra-${csp}`;
        await recommendAndSaveTarget(page, csp, region, base);
        const withPorts = `${base}-5555`;
        const seed = trackSeed(CSP_SEED[csp] ?? csp.slice(0, 2));
        const name = `${workflowData.createNamePrefix}-${seed}`;
        // A click in this stretch timed out now and then on a headed take (alibaba 12-15, ibm 12-16)
        // and never in isolation. The screen is put back (editor closed) and the stretch is tried
        // once more; the custom model is saved only if the first try did not get that far. Where it
        // failed is logged with a screenshot so the next one can be pinned down (2026-12-16).
        for (let attempt = 1; ; attempt++) {
          try {
            await openLoadTestPorts(page, base, 'sw-wordpress');
            await snap(page, `${csp}-5555`);
            if (!(await targetModelExists(page, uniqueName(withPorts))))
              await new JsonEditorPage(page).saveAsCustom(
                uniqueName(withPorts),
                descriptions.targetModel5555 +
                  specLabel(scenarioState.lastRecommendedSpec),
              );
            else await new JsonEditorPage(page).close().catch(() => {});
            const models = new ModelsPage(page);
            const wf = new WorkflowPage(page);
            await models.openWorkflowEditorFromTarget(uniqueName(withPorts));
            await wf.expectDesignerOpen();
            await wf.fillWorkflowName(name, descriptions.infraWorkflow5555);
            await wf.selectTaskInDesigner(workflowData.infraMigrationTask);
            await wf.setTaskParam('query', 'nameSeed', seed);
            await wf.saveWorkflow();
            await waitForDagRegistered(page, name);
            await wf.runHere();
            await page.waitForTimeout(1_500);
            await snap(page, `${csp}-인프라-실행`);
            break;
          } catch (e) {
            const where =
              String((e as Error)?.stack ?? '')
                .split('\n')
                .find(l => /\/(pages|steps|support)\//.test(l))
                ?.trim() ?? '';
            console.log(
              `[csp] ${csp} 시도 ${attempt} 실패 — ${String((e as Error)?.message ?? e).split('\n')[0]} @ ${where}`,
            );
            await page
              .screenshot({
                path: test.info().outputPath(`csp-${csp}-try${attempt}.png`),
              })
              .catch(() => {});
            if (attempt >= 2) throw e;
            await new JsonEditorPage(page).close().catch(() => {});
            await page.keyboard.press('Escape').catch(() => {});
          }
        }
        remember(`seed:${csp}`, seed);
        remember(`workflow:${csp}`, name);
        started.push(csp);
        console.log(`[csp] ${csp} 인프라 마이그레이션 시작 — ${name}`);
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).split('\n')[0];
        remember(`fail:${csp}`, `infra start: ${msg}`);
        console.log(`[csp] ${csp} 시작 실패 — ${msg}`);
        expect
          .soft(false, `${csp} 인프라 마이그레이션을 시작하지 못했다: ${msg}`)
          .toBe(true);
        await new JsonEditorPage(page).close().catch(() => {});
      }
    }
    scenarioState.planningModelName = plan;
    remember('csps:started', JSON.stringify(started));
    expect(started.length, '어느 CSP 로도 시작하지 못했다').toBeGreaterThan(0);
  },
);

Then('대상 CSP 마다 인프라가 만들어지기를 기다린다', async ({ page }) => {
  // On screen, as a person does it (2026-12-21 review - the backend used to be polled here):
  // the workflow's completion notice arrives in the bell, it is read and confirmed, then the infra's
  // row in Infra Workloads is read - its name is the infra id, its status must say every node runs.
  const ok: string[] = [];
  const notifications = new NotificationPage(page);
  const wl = new WorkloadPage(page);
  for (const csp of cspList('csps:started')) {
    const seed = recall(`seed:${csp}`) as string;
    const wfName = recall(`workflow:${csp}`) as string;
    try {
      const noticed = await notifications.readAndClearFor(wfName, 40 * 60_000);
      console.log(
        `[csp] ${csp} 완료 알림 ${noticed ? '확인' : '없음'} — ${wfName}`,
      );
      await wl.gotoMci();
      await wl.expectMciListLoaded();
      // Inside the Infra Workloads table only: the notification list also carries the workflow name
      // (migrate-<seed>), and a hidden row there was taken first (2026-12-21, gcp and nhn).
      const row = page
        .getByTestId('mci-list-table')
        .locator('tbody tr', { hasText: seed })
        .first();
      let text = '';
      const until = Date.now() + 15 * 60_000;
      for (;;) {
        // A slow CSP (gcp, nhn) can still be provisioning when an earlier notice is read: its row
        // appears minutes later, so refresh the list and look again rather than give up after a minute
        // (2026-12-22, both infras came up at Running 5/5 two to five minutes after the check).
        // isVisible() does not wait: waitFor does
        if (
          !(await row.waitFor({ state: 'visible', timeout: 60_000 }).then(
            () => true,
            () => false,
          ))
        ) {
          if (Date.now() > until) {
            await expect(
              row,
              `${csp} 인프라(${seed})가 목록에 없다`,
            ).toBeVisible({ timeout: 5_000 });
          }
          console.log(
            `[csp] ${csp} 인프라가 아직 목록에 없다 — 잠시 후 다시 본다`,
          );
          await page.waitForTimeout(30_000);
          await page.reload();
          await wl.expectMciListLoaded();
          continue;
        }
        text = ((await row.innerText().catch(() => '')) || '').replace(
          /\s+/g,
          ' ',
        );
        const m = text.match(/Running:(\d+) \(R:(\d+)\/(\d+)\)/);
        if ((m && m[2] === m[3]) || Date.now() > until) break;
        // Some CSPs bring the last node up a few minutes after the others: look again later
        console.log(
          `[csp] ${csp} 화면 상태: ${text.slice(0, 120)} — 잠시 후 다시 본다`,
        );
        await page.waitForTimeout(30_000);
        await page.reload();
        await wl.expectMciListLoaded();
      }
      const infraId = (text.match(new RegExp(`${seed}-[a-z0-9]+`)) ?? [
        `${seed}-infra101`,
      ])[0];
      remember(`infra:${csp}`, infraId);
      await snap(page, `${csp}-인프라-목록`);
      if (/Running:(\d+) \(R:(\d+)\/\2\)/.test(text)) {
        ok.push(csp);
        console.log(
          `[csp] ${csp} 인프라 ${infraId} 화면: ${text.match(/Running:\S+ \(R:\S+\)/)?.[0]}`,
        );
      } else {
        remember(`fail:${csp}`, `infra: ${text.slice(0, 120)}`);
        expect
          .soft(
            false,
            `${csp} 인프라가 화면에서 정상으로 보이지 않는다: ${text.slice(0, 120)}`,
          )
          .toBe(true);
      }
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).split('\n')[0];
      remember(`fail:${csp}`, `infra: ${msg}`);
      expect
        .soft(false, `${csp} 인프라를 화면에서 확인하지 못했다: ${msg}`)
        .toBe(true);
    }
  }
  remember('csps:infra-ok', JSON.stringify(ok));
  // The chain segments start from cloud A's infra.
  const a = process.env.CSP_A || 'aws';
  if (ok.includes(a)) remember('infra:a', recall(`infra:${a}`) as string);
  await wl.gotoMci();
  await wl.expectMciListLoaded();
  console.log(
    `[csp] 인프라 성공 ${ok.join(',') || '없음'} / 시작 ${cspList('csps:started').join(',')}`,
  );
  expect(ok.length, '인프라가 만들어진 CSP 가 없다').toBeGreaterThan(0);
});

When(
  '{string} 타깃 SW 모델로 인프라가 만들어진 CSP 마다 소프트웨어 마이그레이션을 시작한다',
  async ({ page }, swModelName: string) => {
    const started: string[] = [];
    for (const csp of cspList('csps:infra-ok')) {
      try {
        const infraName = recall(`infra:${csp}`) as string;
        const name = `${workflowData.createNamePrefix}-sw-${CSP_SEED[csp] ?? csp}-${stamp()}`;
        const models = new ModelsPage(page);
        const wf = new WorkflowPage(page);
        await models.openWorkflowEditorFromTarget(uniqueName(swModelName));
        await wf.expectDesignerOpen();
        await wf.fillWorkflowName(name, descriptions.softwareWorkflow);
        await wf.selectTaskInDesigner(workflowData.softwareMigrationTask);
        await wf.setTaskParam('query', 'infraId', infraName);
        await snap(page, `${csp}-sw-워크플로우`);
        await wf.saveWorkflow();
        await waitForDagRegistered(page, name);
        await wf.runHere();
        await page.waitForTimeout(1_500);
        await snap(page, `${csp}-sw-실행`);
        remember(`sw-workflow:${csp}`, name);
        started.push(csp);
        console.log(`[csp] ${csp} 소프트웨어 마이그레이션 시작 — ${name}`);
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).split('\n')[0];
        remember(`fail:${csp}`, `sw start: ${msg}`);
        expect
          .soft(
            false,
            `${csp} 소프트웨어 마이그레이션을 시작하지 못했다: ${msg}`,
          )
          .toBe(true);
      }
    }
    remember('csps:sw-started', JSON.stringify(started));
    expect(
      started.length,
      '어느 CSP 에도 소프트웨어 마이그레이션을 시작하지 못했다',
    ).toBeGreaterThan(0);
  },
);

/**
 * Wait for every CSP's install and leave the count and the failures for each.
 *
 * Judged by the install having an outcome for every item, as the single-CSP segment does - a
 * failed item is a result to report, not a reason to stop. The last CSP's run is left on screen.
 */
Then('CSP 마다 소프트웨어 설치가 끝나면 결과를 남긴다', async ({ page }) => {
  // The way a person follows it (2026-12-21 review): open the software workflow's Run Status and
  // scroll it into view, watch it; once run_software_migration has finished, open "view install
  // result" and look at the list - in progress or done. Go round the CSPs again every few minutes
  // (or when a completion notice arrives) until every list has stopped refreshing. The recording then
  // holds both the screens in progress and the final ones. Nothing here asks the backend.
  // E2E_SW_WAIT=0 goes round once (a pre-check that the screens open).
  const once = process.env.E2E_SW_WAIT === '0';
  const wf = new WorkflowPage(page);
  const notifications = new NotificationPage(page);
  const done = new Map<string, string>();
  const csps = cspList('csps:sw-started');
  const deadline = Date.now() + 90 * 60_000;
  for (let round = 1; ; round++) {
    for (const csp of csps) {
      if (done.has(csp)) continue;
      const name = recall(`sw-workflow:${csp}`) as string;
      if (!name) {
        done.set(csp, `${csp}: 워크플로우 없음`);
        continue;
      }
      await wf.gotoWorkflows();
      await wf.openRunViewer(name, true);
      await page.waitForTimeout(2_500);
      await snap(page, `${csp}-sw-실행상태-${round}`);
      const task = wf.runNode('run_software_migration');
      const state =
        (await task.getAttribute('data-state').catch(() => '')) ?? '';
      console.log(
        `[csp] ${round}회차 ${csp} run_software_migration = ${state || '?'}`,
      );
      if (!/success|failed/i.test(state)) continue;
      const r = await wf.readInstalledSoftwareOnScreen(
        'run_software_migration',
        0,
      );
      const line = `${csp}: ${r.finished}/${r.total} 완료, 실패 ${r.failed.length}건${r.failed.length ? ' — ' + r.failed.join(', ') : ''}${r.pending ? `, 진행 중 ${r.pending}건` : ''}`;
      console.log(`[csp] ${round}회차 화면 설치 결과 ${line}`);
      if (r.total > 0 && r.pending === 0) done.set(csp, line);
      await page.waitForTimeout(1_500);
    }
    if (once || done.size === csps.length || Date.now() > deadline) break;
    // Wait for the next thing worth looking at: a completion notice, or a few minutes
    const noticed = await notifications
      .readAndClearFor('', 3 * 60_000)
      .catch(() => false);
    if (!noticed) await page.waitForTimeout(1_000);
  }
  const summary = csps.map(c => done.get(c) ?? `${c}: 화면에서 끝나지 않음`);
  for (const l of summary) console.log(`[csp] 최종 ${l}`);
  remember('csps:sw-summary', JSON.stringify(summary));
  if (!once)
    for (const c of csps)
      expect
        .soft(done.has(c), `${c} 설치 결과가 화면에서 끝나지 않았다`)
        .toBe(true);
});

When(
  '인프라가 만들어진 CSP 마다 {string} 서버에 차례로 부하 테스트를 실행하고 결과를 확인한다',
  async ({ page, request, $testInfo }, source: string) => {
    for (const csp of cspList('csps:infra-ok')) {
      try {
        remember(`infra:${csp}`, recall(`infra:${csp}`) as string);
        await runLoadTestOn(page, csp, source);
        await confirmLoadTestResult(page, request, $testInfo);
        await page.screenshot({
          path: $testInfo.outputPath(`90-${csp}-부하결과.png`),
          fullPage: false,
        });
        console.log(`[csp] ${csp} 부하 결과 확인`);
      } catch (e) {
        const msg = String((e as Error)?.message ?? e).split('\n')[0];
        remember(`fail:${csp}`, `load: ${msg}`);
        expect.soft(false, `${csp} 부하 테스트: ${msg}`).toBe(true);
      }
    }
  },
);

Then('대상 CSP 마다 만든 인프라를 삭제한다', async ({ page }) => {
  const wl = new WorkloadPage(page);
  for (const csp of cspList('csps:started')) {
    const infraId = recall(`infra:${csp}`);
    if (!infraId) continue;
    try {
      await wl.gotoMci();
      await wl.selectOnlyMci(infraId);
      await wl.openDeleteModal();
      await wl.confirmDelete(infraId, 'normal', 1_500);
    } catch (e) {
      const msg = String((e as Error)?.message ?? e).split('\n')[0];
      expect.soft(false, `${csp} 인프라 삭제: ${msg}`).toBe(true);
    }
  }
  for (const csp of cspList('csps:started')) {
    const infraId = recall(`infra:${csp}`);
    if (infraId)
      await wl
        .waitUntilMciGone(infraId)
        .catch(e =>
          expect
            .soft(false, `${csp} 인프라가 사라지지 않았다: ${e}`)
            .toBe(true),
        );
  }
  // End on the list with every one of them gone - a viewer has to see the deletion finish, not the
  // moment the last row drops out (2026-12-21 review: the film ended on its caption over black).
  await wl.gotoMci();
  await wl.expectMciListLoaded();
  await snap(page, '삭제-완료-빈목록');
  await page.waitForTimeout(4_000);
});

/**
 * The chain's infra, when the chain segment made one. The multi-CSP clean-up must not stop on a
 * chain that failed - the per-CSP infra after it would be left running.
 */
Then(
  '{string} 번 트랙이 만든 인프라가 있으면 삭제한다',
  async ({ page }, track: string) => {
    const infraId = recall(`infra:${track}`);
    if (!infraId) {
      console.log(`[csp] ${track} 트랙 인프라 없음 — 건너뜀`);
      return;
    }
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.selectOnlyMci(infraId);
    await wl.openDeleteModal();
    await wl.confirmDelete(infraId, 'normal', 1_500);
    await wl.waitUntilMciGone(infraId);
  },
);

/**
 * Open the Run Status of the infra workflow made for one CSP in the per-CSP segment, so the checks
 * written for a single track (run ends on screen, every task fine, infra and node detail) can run for
 * each CSP in turn. M2 starts the seven runs without waiting; this is where a person checks them.
 */
Given(
  '{string} 인프라 워크플로우의 실행 화면을 연다',
  async ({ page }, csp: string) => {
    const name = recall(`workflow:${csp}`) as string;
    // A run that targets fewer CSPs (TEST_TARGET_CSPS) made no workflow for the others: not a failure.
    test.skip(
      !cspList('csps:started').includes(csp),
      `${csp} 는 이번 실행의 대상 CSP 가 아니다`,
    );
    expect(
      name,
      `${csp} 인프라 워크플로우를 알 수 없다 — 구간M2 가 먼저 실행돼야 한다`,
    ).toBeTruthy();
    remember('workflow:last', name);
    const wf = new WorkflowPage(page);
    await wf.gotoWorkflows();
    await wf.openRunViewer(name, true);
  },
);
