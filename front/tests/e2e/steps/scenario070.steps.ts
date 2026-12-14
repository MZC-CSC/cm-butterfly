import { createBdd } from 'playwright-bdd';
import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { scenarioState } from '../support/world';
import { CspSourcePage } from '../pages/cspSource.page';
import { WorkloadPage } from '../pages/workload.page';
import { SourceServicesPage } from '../pages/sourceServices.page';
import { cspAccess } from '../support/cspAccess';
import { recall, remember } from '../support/handoff';
import { uniqueName } from '../support/naming';
import {
  humanClick,
  humanFill,
  scrollThroughSlowly,
} from '../support/humanize';
import { WorkflowPage } from '../pages/workflow.page';
import { getUser, testNamespace } from '../fixtures/test-data';
import { resolveParam } from '../support/scenarioParams';

/**
 * Steps of the v0.7.0 integration scenario that the v0.6.0 one has no words for: taking the
 * infrastructure a migration built and treating it as a *cloud* source, so it can be migrated
 * again to another cloud (CSP -> CSP).
 */
const { Given, When, Then } = createBdd(test);

async function apiToken(request: APIRequestContext): Promise<string> {
  const u = getUser('cmiguser');
  const res = await request.post('/api/auth/login', {
    data: { request: { id: u.id, password: u.password } },
  });
  const body: any = await res.json();
  return body?.responseData?.access_token ?? body?.access_token ?? '';
}

/**
 * The cloud source service a run works from.
 *
 * Where the cloud's credential is ours, the run registers the service itself and a viewer sees it
 * done. Where it is not - the consortium keeps its keys to itself and registers the service on our
 * behalf - the run is told the service's name (TEST_CLOUD_SOURCE_<CSP>) and picks it up instead.
 * Either way the run ends up with the same thing: a selected cloud source service for that cloud
 * and region.
 */
Given(
  '클라우드 소스 서비스 {string} 를 {string} {string} 로 준비한다',
  async ({ page }, base: string, cspParam: string, regionParam: string) => {
    const csp = resolveParam(cspParam);
    const region = resolveParam(regionParam);
    const sources = new SourceServicesPage(page);
    const given = process.env[`TEST_CLOUD_SOURCE_${csp.toUpperCase()}`];

    if (given) {
      await sources.gotoCloud();
      await sources.selectGroup(given);
      scenarioState.sourceGroupName = given;
      remember('cloud-source', given);
      return;
    }

    const access = cspAccess();
    expect(
      access.provider,
      `${csp} 의 크리덴셜이 없다 — 이 환경에서는 그 CSP 의 클라우드 소스 서비스를 미리 등록하고 ` +
        `TEST_CLOUD_SOURCE_${csp.toUpperCase()} 로 이름을 넘긴다`,
    ).toBe(csp);
    const name = uniqueName(base);
    const csps = new CspSourcePage(page);
    await sources.gotoCloud();
    await csps.openCspRegistration();
    await csps.selectProvider(csp);
    await csps.fill(name, { ...access, region });
    await csps.register();
    await csps.expectGroupShownAsCloud(name, { ...access, region });
    await sources.selectGroup(name);
    scenarioState.sourceGroupName = name;
    remember('cloud-source', name);
  },
);

/**
 * Register the servers the software migration is tried on, one per kind of install, from a file.
 *
 * The scenario's point is that every kind of software makes it across - packages (Nginx, NFS,
 * MariaDB), containers (MariaDB, Tomcat) and hand-installed binaries (Apache, Tomcat) - so the
 * servers carrying them are the environment's, not the scenario's. TEST_SW_SOURCES names them as
 * `name=private-ip` pairs; they share one SSH user and key (TEST_SOURCE_SSH_USER,
 * TEST_SOURCE_PRIVATE_KEY).
 */
When(
  '소프트웨어 유형별 소스 서버를 파일로 {string} 그룹에 등록하면',
  async ({ page }, base: string) => {
    const pairs = (process.env.TEST_SW_SOURCES ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(s => s.split('=') as [string, string]);
    expect(
      pairs.length,
      'TEST_SW_SOURCES 가 없다 — "이름=사설IP" 를 쉼표로 이어 넘긴다',
    ).toBeGreaterThan(0);
    const key = process.env.TEST_SOURCE_PRIVATE_KEY ?? '';
    expect(key, 'TEST_SOURCE_PRIVATE_KEY 가 없다').toContain('PRIVATE KEY');
    const name = uniqueName(base);
    const source = new SourceServicesPage(page);
    await source.goto();
    await source.createSourceGroupImportingConnections(
      name,
      pairs.map(([server, ip]) => ({
        name: `${name}-${server}`,
        ip,
        sshPort: process.env.TEST_SOURCE_SSH_PORT || '22',
        user: process.env.TEST_SOURCE_SSH_USER || 'ubuntu',
        privateKey: key,
      })),
    );
    scenarioState.sourceGroupName = name;
    remember('sw-source-count', String(pairs.length));
  },
);

Then(
  '{string} 그룹의 연결 목록에 소프트웨어 유형별 소스 서버가 모두 보인다',
  async ({ page }, base: string) => {
    const name = uniqueName(base);
    const sources = new SourceServicesPage(page);
    await sources.selectGroup(name);
    await humanClick(page.getByRole('tab', { name: /Connections/i }));
    const table = page.getByTestId('source-connection-list-table');
    for (const s of (process.env.TEST_SW_SOURCES ?? '').split(',')) {
      const server = s.split('=')[0]?.trim();
      if (server)
        await expect(table).toContainText(`${name}-${server}`, {
          timeout: 60_000,
        });
    }
  },
);

Given('클라우드 소스 서비스를 선택한다', async ({ page }) => {
  const name = scenarioState.sourceGroupName ?? recall('cloud-source');
  expect(
    name,
    '클라우드 소스 서비스를 알 수 없다 — 그것을 준비하는 구간이 먼저 실행돼야 한다',
  ).toBeTruthy();
  const sources = new SourceServicesPage(page);
  await sources.gotoCloud();
  await sources.selectGroup(name!);
  scenarioState.sourceGroupName = name!;
});

/**
 * Add the node a track built as a connection of the cloud source service, with SSH.
 *
 * Without SSH the source collector reads only what the cloud reports about the VM, and the
 * software collection stays locked. The node was made by cb-tumblebug, which also made its key
 * pair and keeps the private key; the console has no screen that shows it, so it is read from
 * there - the same key a person would have saved when the node was created. The user is the one
 * cb-tumblebug set on the node (cb-user), not the source server's.
 *
 * The address is not typed: the add dialog takes the public IP the cloud reports for the VM.
 * The node sits in a network of its own that the platform cannot reach privately, so the
 * public address is the one that works (checked 2026-12-09).
 */
When(
  '{string} 번 트랙이 만든 인프라의 노드를 SSH 접속 정보와 함께 연결로 추가한다',
  async ({ page }, track: string) => {
    const infraId = recall(`infra:${track}`);
    expect(
      infraId,
      `${track} 번 트랙이 만든 인프라를 알 수 없다 — 그 인프라를 만드는 구간이 먼저 실행돼야 한다`,
    ).toBeTruthy();

    const token = await apiToken(page.request);
    const headers = { Authorization: `Bearer ${token}` };
    const nsId = testNamespace.id;
    const infraRes = await page.request.post('/api/cm-beetle/GetInfra', {
      headers,
      data: { pathParams: { nsId, infraId } },
    });
    const infraBody: any = await infraRes.json().catch(() => ({}));
    const infra =
      infraBody?.responseData?.data ?? infraBody?.responseData ?? {};
    // With several servers migrated, take the one that came from TEST_CHAIN_SOURCE (a name in
    // TEST_SW_SOURCES). cb-tumblebug names a migrated node after the source's private address
    // (ng-ip-172-31-7-0-…), which is how it is told apart. Without it, the first node.
    const nodes: any[] = infra.node ?? [];
    const chainSource = process.env.TEST_CHAIN_SOURCE;
    const chainIp = (process.env.TEST_SW_SOURCES ?? '')
      .split(',')
      .map(s => s.trim().split('='))
      .find(([n]) => n === chainSource)?.[1];
    const node =
      (chainIp
        ? nodes.find(n =>
            String(n.id ?? '').includes(`ip-${chainIp.replace(/\./g, '-')}`),
          )
        : nodes[0]) ?? {};
    if (chainIp)
      expect(
        node.id,
        `${chainSource}(${chainIp}) 에서 온 노드가 ${infraId} 에 없다`,
      ).toBeTruthy();
    const vmId: string = node.cspResourceId ?? '';
    const user: string = node.nodeUserName ?? '';
    const sshKeyId: string = node.sshKeyId ?? '';
    expect(vmId, `${infraId} 의 노드에 CSP 자원 ID 가 없다`).not.toBe('');
    expect(user, `${infraId} 의 노드에 접속 계정이 없다`).not.toBe('');

    const keyRes = await page.request.post('/api/cb-tumblebug/GetSshKey', {
      headers,
      data: { pathParams: { nsId, sshKeyId } },
    });
    const keyBody: any = await keyRes.json().catch(() => ({}));
    const privateKey: string =
      (keyBody?.responseData ?? keyBody)?.privateKey ?? '';
    expect(
      privateKey,
      `${sshKeyId} 의 개인키를 읽지 못했다 (HTTP ${keyRes.status()})`,
    ).toContain('PRIVATE KEY');

    const name = scenarioState.sourceGroupName ?? recall('cloud-source');
    const sources = new SourceServicesPage(page);
    await sources.selectGroup(name!);
    const csp = new CspSourcePage(page);
    await humanClick(page.getByRole('tab', { name: /Connections/i }));
    await csp.openCspConnectionModal();
    await csp.discoverAndPick(vmId);
    await humanClick(page.getByTestId('csp-connection-with-ssh'));
    await humanFill(
      page.locator('input[data-testid="csp-connection-ssh-user"]'),
      user,
    );
    // A key is pasted, not typed.
    await page
      .locator('textarea[data-testid="csp-connection-ssh-private-key"]')
      .fill(privateKey);
    await csp.addPickedResources();
    await expect(
      page.getByTestId('source-connection-list-table'),
    ).toContainText(`vm-${vmId}`, { timeout: 60_000 });
    remember(`cloud-node:${track}`, vmId);
  },
);

/**
 * Save what was collected from the cloud source service under a name of the run's own.
 *
 * The on-premise step names the models after the source group. A cloud source service the
 * consortium registered keeps one fixed name across runs, so naming after it would collide on
 * the second run.
 */
When(
  '수집된 클라우드 소스 정보를 {string} 계획 모델로 저장한다',
  async ({ page }, base: string) => {
    const name = uniqueName(base);
    await new SourceServicesPage(page).saveCollectedInfraAsSourceModel(name);
    scenarioState.sourceModelName = `${name}-source`;
    scenarioState.planningModelName = name;
  },
);

Then(
  '{string} 번 트랙의 노드가 클라우드 소스 연결로 수집 가능하다',
  async ({ page }, track: string) => {
    const vmId = recall(`cloud-node:${track}`);
    const csp = new CspSourcePage(page);
    await csp.openGroupDetailTab();
    // SSH went through, so the software collection is open as well as the infra one.
    await csp.expectCollectOpen('source-group-collect-infra-trigger');
    await csp.expectCollectOpen('source-group-collect-sw-trigger');
    expect(vmId).toBeTruthy();
  },
);

/**
 * One kind of software, checked by a part of its name.
 *
 * Collected names differ by install type - a package name, a container image, a service a
 * binary install registered - and by version, so the scenario names the part that says what it
 * is (`tomcat`, `mariadb`) and every row carrying it must have finished.
 */
Then(
  '이름에 {string} 이 들어간 소프트웨어가 모두 설치 성공으로 보인다',
  async ({ page: _page }, part: string) => {
    const rows: any[] = scenarioState.swMigrationRows ?? [];
    const hits = rows.filter(r =>
      String(r.software_name ?? '')
        .toLowerCase()
        .includes(part.toLowerCase()),
    );
    expect(
      hits.length,
      `설치 목록에 이름에 ${part} 가 들어간 항목이 없다 — 수집된 이름: ${rows
        .map(r => r.software_name)
        .join(', ')}`,
    ).toBeGreaterThan(0);
    for (const r of hits)
      expect(
        r.status,
        `${r.software_name} 설치가 끝나지 않았거나 실패했다: ${r.status} ${r.error_message ?? ''}`,
      ).toBe('finished');
  },
);

/**
 * One kind of software has a result - success or failure - for every row carrying its name.
 *
 * What the portal is judged on here is that the migration finished and reported each install, not
 * that every install worked: an install that fails on the target is the installer's problem (the
 * 2026-12-14 run had a binary Tomcat refuse to start because a copied PID file pointed at another
 * process). So a failed row does not stop the scenario. It is counted, its reason is kept, and the
 * summary step below reports how many succeeded and failed and why (2026-12-14 user decision).
 */
Then(
  '이름에 {string} 이 들어간 소프트웨어의 설치 결과가 나와 있다',
  async ({ page: _page }, part: string) => {
    const rows: any[] = scenarioState.swMigrationRows ?? [];
    const hits = rows.filter(r =>
      String(r.software_name ?? '')
        .toLowerCase()
        .includes(part.toLowerCase()),
    );
    expect(
      hits.length,
      `설치 목록에 이름에 ${part} 가 들어간 항목이 없다 — 수집된 이름: ${rows
        .map(r => r.software_name)
        .join(', ')}`,
    ).toBeGreaterThan(0);
    for (const r of hits)
      expect(
        ['finished', 'failed'],
        `${r.software_name} 설치가 아직 끝나지 않았다: ${r.status}`,
      ).toContain(r.status);
    const kinds = (scenarioState.swResultKinds ??= [] as string[]);
    if (!kinds.includes(part)) kinds.push(part);
  },
);

/**
 * Report the install result: how many succeeded, how many failed, and why each failure failed.
 *
 * The scenario passes either way. Failures are attached to the report and added as annotations so
 * they are not lost in a green run, and they are the material handed to the backend side.
 */
Then(
  '소프트웨어 설치 결과를 성공·실패 건수와 실패 사유로 남긴다',
  async ({ page: _page, $testInfo }) => {
    const rows: any[] = scenarioState.swMigrationRows ?? [];
    expect(rows.length, '설치 결과가 없다').toBeGreaterThan(0);
    const kinds: string[] = scenarioState.swResultKinds ?? [];
    const byKind = kinds.map(part => {
      const hits = rows.filter(r =>
        String(r.software_name ?? '')
          .toLowerCase()
          .includes(part.toLowerCase()),
      );
      return {
        kind: part,
        total: hits.length,
        succeeded: hits.filter(r => r.status === 'finished').length,
        failed: hits.filter(r => r.status === 'failed').length,
      };
    });
    const failures = rows
      .filter(r => r.status === 'failed')
      .map(r => ({
        software: r.software_name,
        reason: r.error_message ?? '',
      }));
    const summary = {
      infra: scenarioState.infraName,
      total: rows.length,
      succeeded: rows.filter(r => r.status === 'finished').length,
      failed: failures.length,
      byKind,
      failures,
    };
    console.log(
      `[설치 결과] ${summary.total}개 중 ${summary.succeeded}개 성공, ${summary.failed}개 실패`,
    );
    for (const f of failures)
      console.log(`[설치 실패] ${f.software}: ${f.reason}`);
    for (const f of failures)
      $testInfo.annotations.push({
        type: '설치 실패',
        description: `${f.software}: ${f.reason}`,
      });
    await $testInfo.attach('소프트웨어-설치-결과', {
      body: JSON.stringify(summary, null, 2),
      contentType: 'application/json',
    });
    scenarioState.swResultKinds = [];
  },
);

/**
 * The infra detail names the models the infra came from.
 *
 * cm-beetle records the source and target model on the infra as labels, and the detail shows
 * them by name. Right after a migration the screen used to show "-" or "(model not found)": the
 * model list was read before the models existed, and cb-tumblebug reports a new infra as Running
 * a while before its labels show in a lookup. The detail now reads again until they are there,
 * so this waits for the names rather than reading them once.
 */
Then(
  '{string} 번 트랙이 만든 인프라의 상세에 출처 모델이 이름으로 보인다',
  async ({ page }, track: string) => {
    const infraId = recall(`infra:${track}`);
    expect(infraId, `${track} 번 트랙이 만든 인프라를 알 수 없다`).toBeTruthy();
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.selectMci(infraId!);
    // The detail opens on its Detail tab, which is where the lineage is. It is read here first,
    // before the Server tab is visited, so the recording does not go Detail -> Server -> Detail.
    await wl.openDetailTab();
    const value = (key: string) =>
      page
        .locator('tr.def-row')
        .filter({
          has: page.locator('td.key', {
            hasText: new RegExp(`^\\s*${key}\\s*$`),
          }),
        })
        .locator('td.value-wrapper');
    await expect(value('Source Model')).toContainText(/-source \(/, {
      timeout: 120_000,
    });
    await expect(value('Source Model')).not.toContainText('model not found');
    await expect(value('Target Model')).not.toContainText('model not found');
    await expect(value('Target Model')).toContainText(/\(/);
  },
);

/**
 * Stay on the run screen until the run ends.
 *
 * The general rule is not to wait for a run (docs/08 C-4): the scenario only checks that nothing
 * has failed so far and moves on. The v0.7.0 recording is shown to people, and there a migration
 * that leaves while its tasks are still running reads as unfinished, so these segments wait on
 * the screen - the same badge a person watches - and only then go to the workload.
 *
 * If the run screen is already up it stays there; reopening it from the list would put a trip
 * out to the list and back into the recording.
 */
Then('워크플로우 실행이 화면에서 끝날 때까지 기다린다', async ({ page }) => {
  const name = recall('workflow:last') ?? scenarioState.softwareWorkflowName;
  expect(
    name,
    '먼저 워크플로우를 생성·실행하는 단계가 있어야 한다',
  ).toBeTruthy();
  test.setTimeout(90 * 60_000);
  const wf = new WorkflowPage(page);
  const graph = page.getByTestId('workflow-run-graph');
  if (!(await graph.isVisible({ timeout: 2_000 }).catch(() => false))) {
    await wf.openRunViewer(name as string);
  }
  const badge = page.getByTestId('workflow-run-state').first();
  let state = '';
  await expect
    .poll(
      async () => {
        state = ((await badge.innerText().catch(() => '')) ?? '').trim();
        return state;
      },
      {
        timeout: 30 * 60_000,
        intervals: [5_000],
        message: `"${name}" 의 실행이 화면에서 끝나지 않았다`,
      },
    )
    .toMatch(/^(success|failed)$/i);
  expect(
    state.toLowerCase(),
    `"${name}" 실행이 화면에서 ${state} 로 끝났다`,
  ).toBe('success');
  await page.waitForTimeout(1_500); // let the finished run be seen before leaving
});

/** Scroll the infra detail (Detail tab) to its end so every field is on screen once. */
Then('인프라 상세를 끝까지 내려 본다', async ({ page }) => {
  await scrollThroughSlowly(page.getByTestId('mci-detail-table'));
  await page.waitForTimeout(1_500);
});

/** Scroll the selected server's detail to its end so every field is on screen once. */
Then('노드 상세를 끝까지 내려 본다', async ({ page }) => {
  await scrollThroughSlowly(page.getByTestId('node-info-spec'));
  await page.waitForTimeout(1_500);
});
