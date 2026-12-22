import { createBdd } from 'playwright-bdd';
import type { Page } from '@playwright/test';
import { getSessionToken } from '../support/apiWait';
import { test, expect } from '../support/fixtures';
import { scenarioState } from '../support/world';
import { CspSourcePage } from '../pages/cspSource.page';
import { WorkloadPage } from '../pages/workload.page';
import { SourceServicesPage } from '../pages/sourceServices.page';
import { cspAccess } from '../support/cspAccess';
import { recall, remember } from '../support/handoff';
import { uniqueName } from '../support/naming';
import { snap } from '../support/screenshot';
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

// The console keeps one session per user: a second login (even through the API) replaces the
// stored refresh token, and the browser's own refresh then fails with 403 once its access token
// expires after an hour - the user is logged out in the middle of a long step (2026-12-16, an IBM
// connection add of 55 minutes). So the token is the browser's own session, never a new login.
async function apiToken(page: Page): Promise<string> {
  return getSessionToken(page);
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
    // The detail and the connection list open below the group list, out of view. Scroll down to
    // each of them so the viewer sees the registered group and its servers, not only the tab clicks.
    const tab = page.getByRole('tab', { name: /Connections/i });
    await scrollThroughSlowly(tab);
    await page.waitForTimeout(1_500);
    await humanClick(tab);
    const table = page.getByTestId('source-connection-list-table');
    for (const s of (process.env.TEST_SW_SOURCES ?? '').split(',')) {
      const server = s.split('=')[0]?.trim();
      if (server)
        await expect(table).toContainText(`${name}-${server}`, {
          timeout: 60_000,
        });
    }
    await scrollThroughSlowly(table);
    await page.waitForTimeout(2_500);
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
  async ({ page, $testInfo }, track: string) => {
    const infraId = recall(`infra:${track}`);
    expect(
      infraId,
      `${track} 번 트랙이 만든 인프라를 알 수 없다 — 그 인프라를 만드는 구간이 먼저 실행돼야 한다`,
    ).toBeTruthy();

    const token = await apiToken(page);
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
    // TEST_CHAIN_SOURCE=all takes every node, so the cloud-to-cloud step moves the same set of
    // servers the on-premise step did.
    const nodes: any[] = infra.node ?? [];
    const chainSource = process.env.TEST_CHAIN_SOURCE;
    let picked: any[];
    if (chainSource === 'all') {
      const expected = (process.env.TEST_SW_SOURCES ?? '')
        .split(',')
        .filter(s => s.trim()).length;
      expect(
        nodes.length,
        `${infraId} 의 노드 수가 소스 서버 수(${expected})와 다르다`,
      ).toBe(expected);
      picked = nodes;
    } else {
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
      picked = [node];
    }
    const vmIds: string[] = picked.map(n => String(n.cspResourceId ?? ''));
    for (const [i, n] of picked.entries()) {
      expect(
        vmIds[i],
        `${infraId} 의 노드 ${n.id} 에 CSP 자원 ID 가 없다`,
      ).not.toBe('');
      expect(
        n.nodeUserName ?? '',
        `${infraId} 의 노드 ${n.id} 에 접속 계정이 없다`,
      ).not.toBe('');
    }
    // The add dialog takes one SSH user and key for everything picked at once. A migrated infra
    // has one key and one user per cloud, so this holds; if it ever does not, say so.
    const user: string = picked[0].nodeUserName ?? '';
    const sshKeyId: string = picked[0].sshKeyId ?? '';
    expect(
      new Set(picked.map(n => `${n.nodeUserName}|${n.sshKeyId}`)).size,
      `${infraId} 의 노드들이 접속 계정·키를 함께 쓰지 않는다`,
    ).toBe(1);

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
    // Resuming a take that was cut off after the connections were made (2026-12-16, IBM: 71 minutes
    // of agent installs) must not add them again - the picker locks registered VMs. When every VM is
    // a connection already, the dialog is skipped and the step goes on to what was saved.
    const listSaved = async (): Promise<Set<string>> => {
      const gl: any = await page.request
        .post('/api/cm-honeybee/List-Source-Group', { headers, data: {} })
        .then(r => r.json())
        .catch(() => ({}));
      const id = ((gl?.responseData?.source_group ?? []) as any[]).find(
        g => g.name === name,
      )?.id;
      if (!id) return new Set();
      const cl: any = await page.request
        .post('/api/cm-honeybee/List-Connection-Info', {
          headers,
          data: { pathParams: { sgId: id } },
        })
        .then(r => r.json())
        .catch(() => ({}));
      return new Set(
        ((cl?.responseData?.connection_info ?? []) as any[]).map(c =>
          String(c.resource_id ?? ''),
        ),
      );
    };
    const already = await listSaved();
    const resumed = vmIds.every(id => already.has(id));
    let closed = true;
    let modal = page.getByTestId('csp-connection-modal-body');
    let alert = page
      .locator('.p-toast-alert .alert-contents.alert', { hasText: /failed/i })
      .first();
    if (resumed) {
      console.log(
        `[연결 추가] ${vmIds.length}대 모두 이미 연결돼 있다 — 이어서 진행`,
      );
    } else {
      await csp.openCspConnectionModal();
      await csp.discoverAndPick(vmIds[0]);
      for (const id of vmIds.slice(1)) await csp.pickDiscovered(id);
      await humanClick(page.getByTestId('csp-connection-with-ssh'));
      await humanFill(
        page.locator('input[data-testid="csp-connection-ssh-user"]'),
        user,
      );
      // A key is pasted, not typed.
      await page
        .locator('textarea[data-testid="csp-connection-ssh-private-key"]')
        .fill(privateKey);
      // What was saved is read back from cm-honeybee, not assumed from the click. When the console
      // refuses some of the picked VMs that is a product defect: it is recorded (annotation, handoff,
      // console line) and the scenario goes on with the connections that were saved, so the rest of
      // the migration is still tried (user decision 2026-12-15). Example: Azure VM ids share a 50-char
      // prefix, so every connection gets the same name and cm-honeybee keeps only the first.
      // Each VM with SSH is added one after another and installs the collector agent, so the dialog
      // stays busy for a while per VM (about a minute each on GCP, two and a half on Alibaba). Wait for it to finish: it closes
      // when every one was saved, or stays open with an error alert when some were refused.
      await humanClick(
        page.locator('button', {
          has: page.getByTestId('csp-connection-confirm'),
        }),
      );
      modal = page.getByTestId('csp-connection-modal-body');
      // Only the dialog's own refusal counts: it raises an error alert titled "failed" listing the
      // VMs it could not add. Any other alert (a session refresh after an hour, for one) is not it -
      // reading one of those as a refusal judged a VM refused while it was still being added.
      alert = page
        .locator('.p-toast-alert .alert-contents.alert', { hasText: /failed/i })
        .first();
      // IBM (au-syd) took about 14 minutes per VM on 2026-12-15: the agent binary is copied over SSH
      // from Seoul to Sydney. So up to 20 minutes per VM, and the test's own limit grows with it.
      const addWaitMs = (60 + 1_200 * vmIds.length) * 1_000;
      $testInfo.setTimeout($testInfo.timeout + addWaitMs);
      const addStart = Date.now();
      await expect
        .poll(
          async () =>
            (await modal.isHidden().catch(() => false)) ||
            (await alert.isVisible().catch(() => false)),
          { timeout: addWaitMs, intervals: [5_000] },
        )
        .toBe(true);
      console.log(
        `[연결 추가] ${vmIds.length}대 ${Math.round((Date.now() - addStart) / 1000)}초`,
      );
      closed = await modal.isHidden().catch(() => false);
    }
    const groups: any = await page.request
      .post('/api/cm-honeybee/List-Source-Group', { headers, data: {} })
      .then(r => r.json())
      .catch(() => ({}));
    const sgId: string =
      ((groups?.responseData?.source_group ?? []) as any[]).find(
        g => g.name === name,
      )?.id ?? '';
    expect(sgId, `소스 서비스 ${name} 의 ID 를 읽지 못했다`).not.toBe('');
    const conns: any = await page.request
      .post('/api/cm-honeybee/List-Connection-Info', {
        headers,
        data: { pathParams: { sgId } },
      })
      .then(r => r.json())
      .catch(() => ({}));
    const saved = new Set(
      ((conns?.responseData?.connection_info ?? []) as any[]).map(c =>
        String(c.resource_id ?? ''),
      ),
    );
    const added = vmIds.filter(id => saved.has(id));
    const refused = vmIds.filter(id => !saved.has(id));
    if (!closed) {
      const msg = (await alert.innerText().catch(() => '')).trim();
      await page.screenshot({
        path: $testInfo.outputPath('46-연결추가-일부거절.png'),
      });
      console.log(`[결함] 연결 추가 창이 닫히지 않았다: ${msg.slice(0, 300)}`);
      await humanClick(
        page.locator('button', {
          has: page.getByTestId('csp-connection-cancel'),
        }),
      ).catch(() => page.keyboard.press('Escape'));
    }
    if (refused.length) {
      const text = `${name}: VM ${vmIds.length}대 중 ${added.length}대만 연결로 저장됐다 (거절 ${refused.join(', ')})`;
      console.log(`[결함] ${text}`);
      $testInfo.annotations.push({ type: '제품 결함', description: text });
      remember(`defect:connection:${track}`, text);
    }
    expect(
      added.length,
      `${name} 에 연결이 하나도 저장되지 않았다`,
    ).toBeGreaterThan(0);
    // Which source servers made it, so later checks look only for their software.
    const servers = picked
      .filter(n => added.includes(String(n.cspResourceId ?? '')))
      .map(n => {
        const hit = (process.env.TEST_SW_SOURCES ?? '')
          .split(',')
          .map(x => x.trim().split('='))
          .find(
            ([, sip]) =>
              sip &&
              String(n.id ?? '').includes(`ip-${sip.replace(/\./g, '-')}-`),
          );
        return hit?.[0] ?? String(n.id);
      });
    remember(`chain-servers:${track}`, servers.join(','));
    remember(`cloud-node:${track}`, added.join(','));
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
 * The kinds checked on cloud B follow what was chained: the WordPress server alone shows nginx,
 * every source server (TEST_CHAIN_SOURCE=all) shows the same kinds segment 3b checks. Judged as
 * the step above: every row of each kind has an outcome.
 */
Then(
  '클라우드 B 로 옮긴 서버들의 소프트웨어 설치 결과가 유형마다 나와 있다',
  async ({ page: _page }) => {
    // The kinds each source server carries. Only the servers whose connection was saved on the
    // cloud source (chain-servers:a) went across, so only theirs are looked for.
    const KINDS: Record<string, string[]> = {
      'sw-wordpress': ['nginx', 'mariadb'],
      'sw-nfs': ['nfs'],
      'sw-container': ['mariadb', 'tomcat'],
      'sw-legacy-tomcat': ['tomcat'],
      'sw-legacy-apache': ['httpd'],
    };
    const chained = (recall('chain-servers:a') ?? '')
      .split(',')
      .filter(Boolean);
    const parts =
      process.env.TEST_CHAIN_SOURCE === 'all'
        ? [...new Set(chained.flatMap(s => KINDS[s] ?? []))]
        : ['nginx'];
    expect(
      parts.length,
      '클라우드 B 로 옮긴 서버를 알 수 없다',
    ).toBeGreaterThan(0);
    const defect = recall('defect:connection:a');
    if (defect) console.log(`[결함 반영] ${defect}`);
    const rows: any[] = scenarioState.swMigrationRows ?? [];
    for (const part of parts) {
      const hits = rows.filter(r =>
        String(r.software_name ?? '')
          .toLowerCase()
          .includes(part),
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
    }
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
    // Show the lineage rows, not only check them: the detail opens below the list
    await value('Target Model')
      .scrollIntoViewIfNeeded()
      .catch(() => {});
    await page.waitForTimeout(2_000);
    await snap(page, `${track}-출처모델`);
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
  await page
    .getByTestId('workflow-run-viewer')
    .scrollIntoViewIfNeeded()
    .catch(() => {});
  await page.waitForTimeout(1_500); // let the finished run be seen before leaving
  await snap(page, `${name}-실행결과`);
});

/** Scroll the infra detail (Detail tab) to its end so every field is on screen once. */
Then('인프라 상세를 끝까지 내려 본다', async ({ page }) => {
  await scrollThroughSlowly(page.getByTestId('mci-detail-table'));
  await page.waitForTimeout(1_500);
});

/** Scroll the selected server's detail to its end so every field is on screen once. */
Then('노드 상세를 끝까지 내려 본다', async ({ page }) => {
  await snap(page, '노드상세');
  await scrollThroughSlowly(page.getByTestId('node-info-spec'));
  await page.waitForTimeout(1_500);
});
