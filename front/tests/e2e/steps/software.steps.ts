import { createBdd } from 'playwright-bdd';
import { APIRequestContext, Page } from '@playwright/test';
import { getSessionToken } from '../support/apiWait';
import { test, expect } from '../support/fixtures';
import { config, testNamespace, getUser } from '../fixtures/test-data';
import { scenarioState } from '../support/world';
import { WorkflowPage } from '../pages/workflow.page';

const { Then } = createBdd(test);

/**
 * Step for verifying software migration results.
 *
 * ★ What it judges — **whether our side (the console) called correctly.**
 *
 *   Whether the software actually all installed is cm-grasshopper's job, and right now it works
 *   for some software and not for others. Failing e2e over that would light it red every time even
 *   though the console is fine, hiding the regressions on our side that we actually care about.
 *
 *   So we split it this way.
 *
 *   | Situation | Verdict |
 *   |-----------|---------|
 *   | grasshopper has no record of our execution / the target isn't our infra | **Fail** — we called wrong |
 *   | The result screen (View SW) doesn't appear or errors out | **Fail** — the console can't show the result |
 *   | The execution record exists and the screen shows results, but some software failed | **Pass + report** — grasshopper's job |
 *
 *   Either way, per-software success/failure is recorded in the report. "We ran it and this is what
 *   came out" is this test's deliverable.
 */

// The console keeps one session per user: a second login (even through the API) replaces the
// stored refresh token, and the browser's own refresh then fails with 403 once its access token
// expires after an hour - the user is logged out in the middle of a long step (2026-12-16, an IBM
// connection add of 55 minutes). So the token is the browser's own session, never a new login.
async function loginToken(page: Page): Promise<string> {
  return getSessionToken(page);
}

interface SwStatus {
  software_name: string;
  software_version?: string;
  software_install_type?: string;
  status: string;
  error_message?: string;
}

/** Execution list — which execution targets which node */
async function fetchExecutions(
  request: APIRequestContext,
  token: string,
): Promise<any[]> {
  const res = await request.post(
    `${config.baseURL}/api/cm-grasshopper/List-Software-Migration-Status`,
    { headers: { Authorization: `Bearer ${token}` }, data: {} },
  );
  if (!res.ok()) return [];
  const rd = (await res.json().catch(() => null))?.responseData;
  return Array.isArray(rd) ? rd : (rd?.status_list ?? []);
}

/** Execution detail — per-software status (the exact API the console's result screen uses) */
async function fetchExecutionDetail(
  request: APIRequestContext,
  token: string,
  executionId: string,
): Promise<any | null> {
  const res = await request.post(
    `${config.baseURL}/api/cm-grasshopper/Get-Software-Migration-Status`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: { pathParams: { executionId } },
    },
  );
  if (!res.ok()) return null;
  return (await res.json().catch(() => null))?.responseData ?? null;
}

/** The *node id* of the infra this scenario created — the key for singling out the execution. */
async function fetchOurNodeId(
  request: APIRequestContext,
  token: string,
): Promise<string> {
  const res = await request.post(`${config.baseURL}/api/cm-beetle/GetInfra`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      pathParams: {
        nsId: testNamespace.id,
        infraId: scenarioState.infraId ?? scenarioState.infraName,
      },
    },
  });
  const body = await res.json().catch(() => null);
  const infra = body?.responseData?.data ?? body?.responseData ?? {};
  return (infra.node ?? [])[0]?.id ?? '';
}

/**
 * Pick only this scenario's executions.
 *
 * ★ It can't be filtered by name or by node id.
 *
 *   cm-beetle always creates the target infra with the same name (`infra101`), and cb-tumblebug
 *   **reassigns the same node id** to that infra's nodes (`vm-<subgroup>-1`). So grasshopper records
 *   left by earlier executions look identical to this one by both name and node. Two past executions
 *   were in fact picked up as this one.
 *
 *   The only thing that distinguishes them is the **time** — only those started after the moment we
 *   ran the workflow are ours. (We allow a 2-minute margin for clock skew and delay.)
 */
const CLOCK_SKEW_MS = 2 * 60_000;

function isOurs(execution: any, nodeId: string): boolean {
  const since = (scenarioState.swRunStartedAt ?? 0) - CLOCK_SKEW_MS;
  const startedAt = Date.parse(execution?.started_at ?? '');
  if (!Number.isFinite(startedAt) || startedAt < since) return false;

  return (execution?.target_mappings ?? []).some(
    (m: any) =>
      m?.target?.node_id === nodeId &&
      m?.target?.namespace_id === testNamespace.id,
  );
}

const TERMINAL =
  /^(finished|failed|success|succeeded|completed|finished with error)$/i;

/**
 * Step "then the software migration results are retrieved"
 *
 * Waits until grasshopper finishes, then collects per-software results into the report.
 * The only thing judged as a failure is *when our call was wrong*.
 */
Then(
  '소프트웨어 마이그레이션 결과가 조회된다',
  async ({ page, request, $testInfo }) => {
    test.setTimeout(60 * 60_000);
    const token = await loginToken(page);
    const infraId = scenarioState.infraId ?? scenarioState.infraName;

    // 0) The node id created this time — needed to distinguish from records left by earlier executions (the infra name is always the same).
    const nodeId =
      scenarioState.nodeId || (await fetchOurNodeId(request, token));
    scenarioState.nodeId = nodeId;
    expect(
      nodeId,
      `"${infraId}" 의 노드 id를 확인하지 못했다 — 인프라 생성이 끝나지 않았을 수 있다.`,
    ).toBeTruthy();

    // 1) Wait until an execution targeting our node is found. If none is found, we called wrong.
    let ours: any[] = [];
    for (let i = 0; i < 20 && ours.length === 0; i++) {
      ours = (await fetchExecutions(request, token)).filter(e =>
        isOurs(e, nodeId),
      );
      if (ours.length === 0) await new Promise(r => setTimeout(r, 30_000));
    }

    expect(
      ours.length,
      `cm-grasshopper에 이번 노드(${nodeId} / ${infraId})를 대상으로 하는 마이그레이션 실행이 없다 — ` +
        '워크플로우 툴에서 넣은 nsId·infraId 가 grasshopper까지 전달되지 않았다(우리 쪽 호출 문제).',
    ).toBeGreaterThan(0);

    scenarioState.swExecutionIds = ours.map(e => e.execution_id);
    console.log(
      `[sw] ${ours.length} execution(s) targeting this node (${nodeId}): ${scenarioState.swExecutionIds.join(', ')}`,
    );

    // 2) Wait until it finishes (up to 45 minutes). If it doesn't finish, report the results up to that point.
    const deadline = Date.now() + 45 * 60_000;
    let rows: SwStatus[] = [];
    let settled = false;
    for (;;) {
      rows = [];
      let allDone = true;
      for (const id of scenarioState.swExecutionIds) {
        const detail = await fetchExecutionDetail(request, token, id);
        for (const m of detail?.target_mappings ?? []) {
          if (!TERMINAL.test(m?.status ?? '')) allDone = false;
          rows.push(...(m?.software_migration_status_list ?? []));
        }
      }
      if (allDone && rows.length > 0) {
        settled = true;
        break;
      }
      if (Date.now() > deadline) break;
      await new Promise(r => setTimeout(r, 60_000));
    }

    scenarioState.swMigrationRows = rows;

    // 3) Format the results into something human-readable and attach it to the report.
    const done = rows.filter(r => /finish|success|complete/i.test(r.status));
    const failed = rows.filter(r => /fail|error/i.test(r.status));
    const md = [
      '# 소프트웨어 마이그레이션 결과',
      '',
      `- 대상 인프라: ${infraId} (namespace ${testNamespace.id})`,
      `- 실행: ${scenarioState.swExecutionIds.join(', ')}`,
      `- 종료 여부: ${settled ? '종료' : '**시간 내 미종료(45분)** — 그 시점까지의 결과'}`,
      '',
      `| 전체 | 성공 | 실패 |`,
      `|------|------|------|`,
      `| ${rows.length} | ${done.length} | ${failed.length} |`,
      '',
      ...(failed.length
        ? [
            '## 실패한 소프트웨어',
            '',
            '| 소프트웨어 | 설치방식 | 상태 | 오류 |',
            '|-----------|---------|------|------|',
            ...failed
              .slice(0, 40)
              .map(
                r =>
                  `| ${r.software_name} | ${r.software_install_type ?? '-'} | ${r.status} | ${(r.error_message ?? '').slice(0, 160).replace(/\|/g, '/')} |`,
              ),
          ]
        : ['소프트웨어 전부 성공.']),
    ].join('\n');

    await $testInfo.attach('소프트웨어-마이그레이션-결과', {
      body: md,
      contentType: 'text/markdown',
    });
    console.log('\n' + md + '\n');

    // 4) Don't fail here — per-software success/failure is grasshopper's job, and we verify and report the results.
    //    But *if no software was processed at all*, grasshopper never received the request, so we suspect our side.
    expect(
      rows.length,
      '소프트웨어 마이그레이션 대상이 하나도 없다 — 타깃 SW 모델이 비어 있거나 요청 본문이 잘못 갔다(우리 쪽 문제).',
    ).toBeGreaterThan(0);
  },
);

/**
 * Step "and the software migration result screen shows per-software status"
 *
 * The execution history's "View SW" → the result screen. This is the path where the user *sees* the results.
 *
 * ★ Report-only (non-fatal) — the load test must not depend on software migration.
 *
 *   The authoritative software check is the grasshopper API step above (소프트웨어 마이그레이션 결과가 조회된다):
 *   it already failed the scenario if *our call was wrong* (no execution targeting our node / empty target). This
 *   console step re-confirms the *screen* the user would look at, but it is **report-only**: the "View SW" button is
 *   gated by a flaky client-side task-instance fetch (runHasSwTask), and whether the console renders it is not a good
 *   gate for the (independent) load test that follows. So we poll the button, capture what the screen shows and how it
 *   compares to the API, attach it all to the report — and never throw. The load test proceeds regardless.
 *
 *   (Load test independence: CLAUDE §"redesign" / BAR-1595 — infra migration success + the API SW verdict are the gates;
 *    the console SW screen is observation only.)
 */
Then(
  '소프트웨어 마이그레이션 결과 화면에 소프트웨어별 상태가 보인다',
  async ({ page, $testInfo }) => {
    // No setTimeout here — this report-only step must NOT cap the scenario budget.
    // The total budget is set once at the first step (login: 40 min); by the time we
    // reach here the earlier apiWaits have already spent a chunk of it, so re-capping
    // to 10 min would blow the test before the (independent) load-test steps run.
    const wf = new WorkflowPage(page);

    const notes: string[] = [];
    let shown: { name: string; status: string; error: string }[] = [];
    let screenError = '';
    let buttonSeen = false;

    try {
      await wf.gotoWorkflows();
      if (scenarioState.softwareWorkflowName) {
        await wf.selectWorkflow(scenarioState.softwareWorkflowName);
      }
      await wf.openHistoryTab();

      // Single short probe (no reload loop) — this observation is best-effort and must not eat the
      // scenario budget the (independent) load test still needs. If the "View SW" button isn't there
      // quickly, record "not shown (report-only)" and move on.
      buttonSeen = await wf.hasSoftwareMigrationResult(15_000);
      if (!buttonSeen) {
        notes.push(
          '실행 이력에 "View SW" 버튼이 빠르게 나타나지 않았다 — 콘솔이 이 실행을 소프트웨어 마이그레이션으로 인식하지 못했다(리포트만; API 판정이 권위).',
        );
      } else {
        // Short, bounded open so the whole step stays well under a minute even on the happy path.
        await wf.openSoftwareMigrationResult(5_000, 8_000);
        screenError = await wf.softwareMigrationErrorText();
        if (screenError) {
          notes.push(`결과 화면 오류: ${screenError}`);
        }
        shown = await wf.readSoftwareMigrationRows();
        console.log(
          `[sw] result screen ${shown.length} row(s) — ${shown
            .slice(0, 5)
            .map(r => `${r.name}:${r.status}`)
            .join(', ')}${shown.length > 5 ? ' …' : ''}`,
        );
        if (shown.length === 0) {
          notes.push(
            '결과 화면에 소프트웨어가 한 줄도 없다 — API는 결과를 주는데 화면이 못 그리고 있다(리포트만).',
          );
        }
        // Cross-check the API rows against the screen (does the screen match what the API said?).
        const fromApi = new Set(
          (scenarioState.swMigrationRows ?? []).map(
            (r: SwStatus) => r.software_name,
          ),
        );
        const missing = [...fromApi].filter(
          name => !shown.some(s => s.name === name),
        );
        if (missing.length > 0) {
          notes.push(
            `API가 알려준 소프트웨어가 화면에 없다: ${missing.slice(0, 10).join(', ')}`,
          );
        }
      }
    } catch (e) {
      notes.push(`결과 화면 확인 중 예외(리포트만): ${(e as Error).message}`);
    }

    const md = [
      '# 소프트웨어 마이그레이션 결과 화면(View SW) — 관찰(리포트 전용)',
      '',
      '> 이 단계는 **실패를 유발하지 않는다**. 소프트웨어 마이그레이션의 권위 판정은 위 API 단계이며, 부하테스트는 이 화면 결과와 무관하게 진행된다.',
      '',
      `- "View SW" 버튼 표시: **${buttonSeen ? '표시됨' : '표시되지 않음'}**`,
      `- 화면 오류: ${screenError ? `\`${screenError}\`` : '없음'}`,
      `- 화면에 표시된 소프트웨어 행 수: **${shown.length}**`,
      ...(shown.length
        ? [
            '',
            '| 소프트웨어 | 상태 |',
            '|-----------|------|',
            ...shown.slice(0, 40).map(r => `| ${r.name} | ${r.status} |`),
          ]
        : []),
      ...(notes.length
        ? ['', '## 관찰 메모', '', ...notes.map(n => `- ${n}`)]
        : []),
    ].join('\n');

    await $testInfo.attach('소프트웨어-마이그레이션-결과-화면', {
      body: md,
      contentType: 'text/markdown',
    });
    console.log('\n' + md + '\n');
  },
);

/**
 * Step "then on the software migration result screen every package shows as finished"
 *
 * The verdict comes from the screen the reader looks at — History → View SW — not from the
 * backend. Every page of the table is read, the row count has to match the "Total Software" the
 * screen states, and every row has to read finished. Whatever does not is listed in the report.
 */
Then(
  '소프트웨어 마이그레이션 결과 화면에서 모든 소프트웨어가 완료로 보인다',
  async ({ page, $testInfo }) => {
    const wf = new WorkflowPage(page);
    const name = scenarioState.softwareWorkflowName;
    expect(
      name,
      '소프트웨어 마이그레이션 워크플로우가 만들어지지 않았다',
    ).toBeTruthy();

    await wf.gotoWorkflows();
    await wf.selectWorkflow(name!);
    await wf.openHistoryTab();
    expect(
      await wf.waitSoftwareMigrationButton(120_000),
      '실행 이력에 "View SW" 버튼이 나타나지 않았다 — 화면이 이 실행을 소프트웨어 마이그레이션으로 알아보지 못했다',
    ).toBe(true);
    await wf.openSoftwareMigrationResult();

    const screenError = await wf.softwareMigrationErrorText();
    expect(screenError, `결과 화면에 오류가 표시됐다: ${screenError}`).toBe('');

    // The workflow ends once cm-grasshopper takes the job; the packages install after that, so the
    // screen opens on "ready". It re-reads by itself while anything is pending and says so — wait,
    // with the screen open, until it has nothing left to wait for.
    test.setTimeout(120 * 60_000);
    await wf.waitSoftwareMigrationSettledOnScreen(45 * 60_000);

    const total = await wf.softwareMigrationTotal();
    const rows = await wf.readAllSoftwareMigrationRows();
    const notFinished = rows.filter(r => !/^finished$/i.test(r.status));

    const md = [
      '# 소프트웨어 마이그레이션 결과 화면(View SW)',
      '',
      `- 화면의 Total Software: **${total}**`,
      `- 모든 쪽에서 읽은 행: **${rows.length}**`,
      `- finished 가 아닌 행: **${notFinished.length}**`,
      '',
      '| 소프트웨어 | 상태 | 오류 |',
      '|-----------|------|------|',
      ...rows.map(
        r =>
          `| ${r.name} | ${r.status} | ${(r.error || '-').slice(0, 120).replace(/\|/g, '/')} |`,
      ),
    ].join('\n');
    await $testInfo.attach('소프트웨어-마이그레이션-결과-화면', {
      body: md,
      contentType: 'text/markdown',
    });
    console.log('\n' + md + '\n');

    expect(total, '결과 화면에 소프트웨어가 하나도 없다').toBeGreaterThan(0);
    expect(
      rows.length,
      `화면이 말하는 Total(${total})과 표에 실제로 나온 행 수(${rows.length})가 다르다`,
    ).toBe(total);
    expect(
      notFinished.map(r => `${r.name}:${r.status}`),
      '완료되지 않은 소프트웨어가 화면에 있다',
    ).toEqual([]);
  },
);
