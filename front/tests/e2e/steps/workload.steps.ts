import { createBdd } from 'playwright-bdd';
import { test, expect, getMock } from '../support/fixtures';
import type { ApiMock } from '../support/apiMock';
import { WorkloadPage } from '../pages/workload.page';
import type { LifecycleActionName } from '../pages/workload.page';
import { workload, testNamespace } from '../fixtures/test-data';
import { scenarioState } from '../support/world';
import { snapshotCspResources, orphanReport } from '../support/orphanResources';
import {
  armListRefusals,
  armShiftRows,
  dropFromList,
  MOCK_BULK_INFRA_IDS,
} from '../support/mocks/mci';

const { Given, When, Then } = createBdd(test);

/**
 * The infra targeted for force deletion. It is set in the step that checks the failure reason, and used by
 * the force-delete and orphan-report steps.
 * (A force delete leaves CSP resources behind, so we must hold on to which infra it was until the end to build the report.)
 */
let forceDeleteTarget: string | null = null;

/**
 * Workload steps (infra MCI + node VMs + load test).
 *
 * ★ Current design: infra lookup goes through cm-beetle (ListInfra), deletion via DeleteInfra,
 *   identifiers are infraId/nodeId. Load testing goes through cm-ant (Runloadtest, etc.).
 *
 * URLs and selectors live in WorkloadPage (the Page Object), not in this file.
 * Both the unit tests and the migration scenarios reuse these steps.
 */

// ─────────────────────────────────────────────────────────────
// MCI (infra) list and detail — ListInfra / cm-beetle/GetInfra
// ─────────────────────────────────────────────────────────────

/** Step "open the workload infra list" — enter the list screen and confirm loading */
Given('워크로드 인프라 목록을 연다', async ({ page }) => {
  const wl = new WorkloadPage(page);
  await wl.gotoMci();
  await wl.expectMciListLoaded();
});

/** Step "the infra list is loaded" — confirm the ListInfra result rendered */
Then('인프라 목록이 조회된다', async ({ page }) => {
  await new WorkloadPage(page).expectMciListLoaded();
});

/** Step "the {infra} infra appears in the list" */
Then('{string} 인프라가 목록에 보인다', async ({ page }, infraName: string) => {
  await new WorkloadPage(page).expectMciVisible(infraName);
});

/**
 * Step "at least three infras are in the list".
 *
 * The lookup limit only bites from the third infra on, so a check that runs against one or two
 * rows proves nothing. This step makes the precondition explicit instead of trusting the mock.
 */
Then('목록에 인프라가 3개 이상 보인다', async ({ page }) => {
  expect(await new WorkloadPage(page).mciRowCount()).toBeGreaterThanOrEqual(3);
});

/**
 * Step "no per-infra detail lookup happened".
 *
 * Reads the recorded outbound calls, not the screen. The screen looked right even while the
 * per-infra lookups were breaking it (BAR-1637), so the request count is the only honest witness.
 */
Then('인프라별 상세 조회가 발생하지 않았다', async () => {
  const mock = getMock();
  expect(
    mock,
    'this step needs the @mock tier — the call log lives on the mock',
  ).not.toBeNull();
  const detailCalls = (mock as ApiMock).calls.filter(
    c => c.operationId === 'cm-beetle/GetInfra',
  );
  expect(
    detailCalls.map(c => c.body?.pathParams?.infraId),
    'entering the list must not look up each infra separately',
  ).toEqual([]);
});

/** Step "the detail of {infra} was looked up once" — the server tab is where a detail lookup belongs. */
Then(
  '{string} 인프라의 상세 조회가 한 번 발생했다',
  // playwright-bdd reads the fixtures it must inject from this destructuring pattern, so the
  // first argument has to stay an object pattern even when the step needs no fixture — naming
  // it `_` makes spec generation fail outright.
  // eslint-disable-next-line no-empty-pattern
  async ({}, infraName: string) => {
    const mock = getMock();
    expect(mock, 'this step needs the @mock tier').not.toBeNull();
    await expect
      .poll(
        () =>
          (mock as ApiMock).calls.filter(
            c =>
              c.operationId === 'cm-beetle/GetInfra' &&
              c.body?.pathParams?.infraId === infraName,
          ).length,
        { timeout: 15_000 },
      )
      .toBe(1);
    // Guard against looking up the wrong infra alongside the right one.
    expect(
      (mock as ApiMock).calls
        .filter(c => c.operationId === 'cm-beetle/GetInfra')
        .map(c => c.body?.pathParams?.infraId),
    ).toEqual([infraName]);
  },
);

/** Step "select the {infra} infra" */
When('{string} 인프라를 선택한다', async ({ page }, infraName: string) => {
  await new WorkloadPage(page).selectMci(infraName);
});

/** Step "the infra detail is shown" — confirm the cm-beetle/GetInfra detail table */
Then('인프라 상세 정보가 보인다', async ({ page }) => {
  await new WorkloadPage(page).openDetailTab();
});

/** Step "open the server list of the {infra} infra" — select the infra, then enter the server tab */
When(
  '{string} 인프라의 서버 목록을 연다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    await wl.selectMci(infraName);
    await wl.openServerTab();
  },
);

/** Step "the {node} node appears in the server list" */
Then(
  '{string} 노드가 서버 목록에 보인다',
  async ({ page }, nodeName: string) => {
    await new WorkloadPage(page).expectNodeVisible(nodeName);
  },
);

/** Step "select the {node} node" — click the node card (activates the info / load-test tabs) */
When('{string} 노드를 선택한다', async ({ page }, nodeName: string) => {
  await new WorkloadPage(page).selectNode(nodeName);
});

// ─────────────────────────────────────────────────────────────
// Deletion — DeleteInfra (@costly / destructive)
// ─────────────────────────────────────────────────────────────

/** Step "delete the {infra} infra" — select -> delete modal -> keyword confirmation -> confirm */
When('{string} 인프라를 삭제한다', async ({ page }, infraName: string) => {
  const wl = new WorkloadPage(page);
  await wl.selectMci(infraName);
  await wl.openDeleteModal();
  await wl.confirmDelete(infraName, 'normal');
});

/** Step "the {infra} infra disappears from the list" — re-fetch the list after deletion and confirm */
Then(
  '{string} 인프라가 목록에서 사라진다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.expectMciListLoaded();
    // Confirm the row is absent after re-fetching
    await expect(wl.mciRow(infraName)).toHaveCount(0, { timeout: 20_000 });
  },
);

// ── BAR-1444 asynchronous deletion flow ──────────────────────────────────

/** Step "deleting the {infra} infra shows a deletion-in-progress screen" — select -> modal -> confirm -> confirm progress */
When(
  '{string} 인프라를 삭제하면 삭제 처리 중 화면이 뜬다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    await wl.selectMci(infraName);
    await wl.openDeleteModal();
    // Sent without closing what comes up — this step is about the progress screen being there,
    // and `confirmDelete` closes it on the way out (BAR-1717).
    await wl.sendDelete(infraName, 'normal');
    await wl.expectDeleteInProgress();
  },
);

/** Step "the {infra} infra is deleted and disappears from the list" — refresh the list until done and confirm absence (all pages) */
Then(
  '{string} 인프라가 삭제되어 목록에서 사라진다',
  async ({ page }, infraName: string) => {
    await new WorkloadPage(page).expectInfraGone(infraName);
  },
);

/**
 * Step "request the delete of {infra}" — go through the modal and confirm, without asserting
 * what comes next.
 *
 * Separate from the in-progress step because this one is used where the request is *refused*:
 * nothing goes into progress, so waiting for that screen would fail on the very thing the
 * scenario is there to check.
 */
When(
  '{string} 인프라의 삭제를 요청한다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    await wl.selectMci(infraName);
    await wl.openDeleteModal();
    await wl.confirmDelete(infraName, 'normal');
  },
);

/** Step "close the deletion-in-progress modal" — [Close] on the progress step. Return to the list and look at the delete-status column. */
When('삭제 처리 중 모달을 닫는다', async ({ page }) => {
  await new WorkloadPage(page).closeDeleteModal();
});

/**
 * Step "in the list, the delete status of {infra} shows as \"in progress\""
 *
 * Read from that infra's own row. Looking for the state anywhere in the column cannot tell one
 * row from another, and a mixed selection is exactly the case where another row is already in
 * that state before the request under test goes out (BAR-1717).
 */
Then(
  '목록에서 {string} 의 삭제 상태가 {string} 으로 보인다',
  async ({ page }, infraName: string, status: string) => {
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.expectMciListLoaded();
    await wl.expectRowDeleteStatusOf(infraName, status as '진행 중' | '에러');
  },
);

// ── Sending several at once (BAR-1719) ───────────────────────────────────

/** Step "pick {a}..{e} and open the delete dialog" — five at a time, the notice threshold. */
When(
  '{string} {string} {string} {string} {string} 를 골라 삭제 모달을 연다',
  async ({ page }, a: string, b: string, c: string, d: string, e: string) => {
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.expectMciListLoaded();
    await wl.selectMcis([a, b, c, d, e]);
    await wl.openDeleteModal();
  },
);

/** Step "pick {a} and {b} and open the delete dialog" — below the notice threshold. */
When(
  '{string} {string} 를 골라 삭제 모달을 연다',
  async ({ page }, a: string, b: string) => {
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.expectMciListLoaded();
    await wl.selectMcis([a, b]);
    await wl.openDeleteModal();
  },
);

/** Step "the notice about how long submitting takes is shown" */
Then('접수 시간 안내가 보인다', async ({ page }) => {
  await new WorkloadPage(page).expectSubmitNotice();
});

/** Step "cancel from the notice" */
When('안내에서 취소한다', async ({ page }) => {
  await new WorkloadPage(page).cancelFromNotice();
});

/** Step "acknowledge the notice and carry on" */
When('안내를 확인하고 계속한다', async ({ page }) => {
  await new WorkloadPage(page).continueFromNotice();
});

/** Step "no delete request went out for {infra}" — the notice was declined. */
Then(
  '{string} 에는 삭제 요청이 나가지 않았다',
  // eslint-disable-next-line no-empty-pattern
  async ({}, infraName: string) => {
    expect(
      mockCalls().calls.filter(
        c =>
          c.operationId === DELETE_INFRA_OP &&
          c.body?.pathParams?.infraId === infraName,
      ).length,
      'cancelling the notice must not send anything',
    ).toBe(0);
  },
);

/** Step "the submitting screen is up" */
Then('접수 진행 화면이 뜬다', async ({ page }) => {
  await new WorkloadPage(page).expectDispatchStep();
});

/** Step "you cannot navigate away while submitting" */
Then('접수 중에는 다른 화면으로 이동할 수 없다', async ({ page }) => {
  await new WorkloadPage(page).expectBackgroundBlocked();
});

/** Step "once submitting finishes it turns into the deleting screen" */
Then('접수가 끝나면 삭제 처리 중 화면으로 바뀐다', async ({ page }) => {
  await new WorkloadPage(page).expectDeleteInProgress();
});

// ── Taken on acceptance, and sent again when turned away (BAR-1722) ──────

/**
 * Step "request the delete of {infra} and stay on the submitting screen".
 *
 * Separate from "request the delete" because that one waits for the deleting screen and closes
 * it on the way out. Waiting for it means waiting out every refusal and every pause between
 * them, so by the time the step returns there is nothing left to look at — which is exactly
 * what the scenarios about the waiting need to see. This one clicks confirm and returns.
 */
When(
  '{string} 인프라의 삭제를 요청하고 접수 화면에 머무른다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    await wl.selectMci(infraName);
    await wl.openDeleteModal();
    await wl.sendDelete(infraName, 'normal');
  },
);

/** Step "the retry notice is shown" */
Then('재시도 안내가 보인다', async ({ page }) => {
  await new WorkloadPage(page).expectRetryNotice();
});

/** Step "the retry count reads {n} of {max}" */
Then(
  '재시도 횟수가 {int}\\/{int} 로 보인다',
  async ({ page }, attempt: number, maxRetries: number) => {
    await new WorkloadPage(page).expectRetryCount(attempt, maxRetries);
  },
);

/**
 * Step "a delete request went out for each of the {n} picked".
 *
 * Read from the requests themselves rather than from the count on the submitting screen. That
 * count is right — it moves as each acceptance arrives — but the submitting is over in a moment
 * now, so by the time anything reads it the screen has moved on. What a dropped request would
 * look like is a target with no request against it, and that is what is checked.
 */
// eslint-disable-next-line no-empty-pattern
Then('고른 {int} 건 모두 삭제 요청이 나갔다', async ({}, total: number) => {
  const sent = mockCalls().calls.filter(c => c.operationId === DELETE_INFRA_OP);
  const targets = MOCK_BULK_INFRA_IDS.slice(0, total);
  const missing = targets.filter(
    id => !sent.some(c => c.body?.pathParams?.infraId === id),
  );
  expect(missing, 'every picked workload must have been requested').toEqual([]);
});

/** Step "the seconds left tick down" — on the delete dialog. */
Then('남은 시간이 1초씩 줄어든다', async ({ page }) => {
  await new WorkloadPage(page).expectRetrySecondsCountingDown(
    'mci-delete-retry-seconds',
  );
});

/**
 * Step "have the list lookup turned away {n} times, then reload".
 *
 * Armed and reloaded in one step because the arming has to be in place before the screen asks.
 * The reload is what makes it ask: the background has already loaded the list, and a lookup
 * that has been answered is not one that can be turned away.
 */
When(
  '목록 조회가 {int} 번 거절되도록 하고 화면을 새로고침한다',
  async ({ page }, count: number) => {
    armListRefusals(count);
    await page.reload();
  },
);

/** Step "the list's retry notice is shown" */
Then('목록 재시도 안내가 보인다', async ({ page }) => {
  await new WorkloadPage(page).expectListRetryNotice();
});

/** Step "the list's retry count reads {n} of {max}" */
Then(
  '목록 재시도 횟수가 {int}\\/{int} 로 보인다',
  async ({ page }, attempt: number, maxRetries: number) => {
    await new WorkloadPage(page).expectListRetryCount(attempt, maxRetries);
  },
);

/** Step "the list's seconds left tick down" */
Then('목록의 남은 시간이 1초씩 줄어든다', async ({ page }) => {
  await new WorkloadPage(page).expectRetrySecondsCountingDown(
    'mci-list-retry-seconds',
  );
});

// ── Deleting a mixed selection (BAR-1717) ────────────────────────────────

/** Step "pick {a} and {b} together and open the delete dialog" */
When(
  '{string} 와 {string} 를 함께 골라 삭제 모달을 연다',
  async ({ page }, first: string, second: string) => {
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.expectMciListLoaded();
    await wl.selectMcis([first, second]);
    await wl.openDeleteModal();
  },
);

/** Step "the confirm step opens and covers {n} workloads" */
Then(
  '확인 단계가 열리고 삭제 대상은 {int}건이다',
  async ({ page }, count: number) => {
    const wl = new WorkloadPage(page);
    await wl.expectDeleteConfirmStep();
    await wl.expectDeleteTargetCount(count);
  },
);

/** Step "{infra} is said to be left out of this request" */
Then(
  '{string} 는 이번 요청에서 빠진다고 안내한다',
  async ({ page }, infraName: string) => {
    await new WorkloadPage(page).expectDeleteExcluded(infraName);
  },
);

/** Step "type {phrase} as the confirm phrase and send the delete" */
When(
  '{string} 를 확인 문구로 입력해 삭제를 요청한다',
  async ({ page }, keyword: string) => {
    await new WorkloadPage(page).sendDelete(keyword, 'normal');
  },
);

/**
 * Step "a delete request went out for {infra}"
 *
 * Read from what left the browser, not from the list.
 *
 * The list would be the roundabout way here — its delete-status cell is driven by the tracker
 * polling cm-beetle for a request id the mock invented, so on a machine with a real cm-beetle
 * the status resolves to "cannot say" within a poll or two and the cell empties. That says
 * nothing about whether the request went out, which is the whole question.
 */
Then(
  '{string} 에 삭제 요청이 나갔다',
  // eslint-disable-next-line no-empty-pattern
  async ({}, infraName: string) => {
    await expect
      .poll(
        () =>
          mockCalls().calls.filter(
            c =>
              c.operationId === DELETE_INFRA_OP &&
              c.body?.pathParams?.infraId === infraName,
          ).length,
        { timeout: 15_000 },
      )
      .toBe(1);
  },
);

/** Step "no second delete request went out for {infra}" — the duplicate guard held. */
Then(
  '{string} 에는 삭제 요청이 다시 나가지 않았다',
  // eslint-disable-next-line no-empty-pattern
  async ({}, infraName: string) => {
    expect(
      mockCalls().calls.filter(
        c =>
          c.operationId === DELETE_INFRA_OP &&
          c.body?.pathParams?.infraId === infraName,
      ).length,
      'a delete already running must not be requested again',
    ).toBe(1);
  },
);

/** Step "trying to delete the {infra} infra again shows an already-in-progress notice" — duplicate-delete guard */
When(
  '{string} 인프라를 다시 삭제하려 하면 이미 처리 중 안내가 나온다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    // Closing the modal re-renders the list and clears the selection, so re-select first.
    await wl.reselectAndTriggerDelete(infraName);
    await wl.expectDeleteAlreadyInProgress();
  },
);

/** Step "open the delete modal of the {infra} infra" — opens only the modal, sends no request. */
When(
  '{string} 인프라의 삭제 모달을 연다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    await wl.selectMci(infraName);
    await wl.openDeleteModal();
  },
);

/**
 * Step "the modal blocks the background so you cannot navigate away"
 *
 * Judged by whether an element is *actually clickable*, not whether it is visible. If the modal covers the
 * background, the click attempt should be blocked and fail.
 */
Then('모달이 배경을 막아 다른 화면으로 이동할 수 없다', async ({ page }) => {
  await new WorkloadPage(page).expectBackgroundBlocked();
});

/** Step "refresh the screen" */
When('화면을 새로고침한다', async ({ page }) => {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page
    .waitForLoadState('networkidle', { timeout: 30_000 })
    .catch(() => {});
});

/**
 * Step "the screen is not locked and can be operated"
 *
 * ★ Why check this — if the modal closed but only the overlay remains, the screen behaves as if frozen while
 *   *looking normal to the eye.* Element presence does not catch it, so we assert on actual clickability.
 */
Then('화면이 잠기지 않고 조작할 수 있다', async ({ page }) => {
  await new WorkloadPage(page).expectScreenInteractive();
});

/** A synonymous step to absorb the Korean particle difference "ro/euro" (the "shows as error" phrasing). */
Then(
  '목록에서 {string} 의 삭제 상태가 {string} 로 보인다',
  async ({ page }, infraName: string, status: string) => {
    const wl = new WorkloadPage(page);
    await wl.gotoMci();
    await wl.expectMciListLoaded();
    await wl.expectRowDeleteStatusOf(infraName, status as '진행 중' | '에러');
  },
);

/** Step "trying to delete the {infra} infra again shows the failure reason along with recovery options" */
When(
  '{string} 인프라를 다시 삭제하려 하면 실패 사유와 함께 복구 선택지가 나온다',
  async ({ page }, infraName: string) => {
    const wl = new WorkloadPage(page);
    forceDeleteTarget = infraName;
    await wl.selectMci(infraName);
    await wl.triggerDeleteMenu();
    await wl.expectDeleteErrorDialog();
  },
);

/**
 * Step "running a force delete shows a deletion-in-progress screen"
 *
 * ★ A force delete leaves CSP resources behind. Once deleted there is no way to tell what remains, so *just
 *   before* running it we take a snapshot of the resource IDs (the orphan-report step below uses this snapshot).
 */
When('강제 삭제를 실행하면 삭제 처리 중 화면이 뜬다', async ({ page }) => {
  const wl = new WorkloadPage(page);
  const target = forceDeleteTarget;
  if (target) {
    await snapshotCspResources(page, testNamespace.id, target);
  }
  await wl.forceDeleteFromError();
  await wl.expectDeleteInProgress();
});

/** Step "record the CSP resources left by the force delete in the result report" — orphan-resource post-processing report */
Then('강제 삭제로 남은 CSP 리소스를 결과서에 기록한다', async () => {
  if (!forceDeleteTarget) {
    throw new Error('대상 인프라를 알 수 없어 고아 리포트를 만들 수 없다.');
  }
  const md = orphanReport(
    forceDeleteTarget,
    '강제 삭제(force) 수행 — 시나리오',
  );
  // Emit the report body to the test log so it can be copied verbatim into the result report.
  console.log(md);
});

// ─────────────────────────────────────────────────────────────
// Lifecycle control — GetControlInfra / GetControlInfraNode (cb-tumblebug)
//
// These steps assert on the *requests that went out*, read from the mock's call log. The screen
// here holds no state of its own — it sends one call per target and shows the answer — so the
// place a mistake can hide is the request. A wrong subsystem prefix is the sharpest example:
// cm-beetle has no control endpoint at all, and the 404 that comes back reads like "no such
// workload", which turns a routing slip into a phantom resource problem.
// ─────────────────────────────────────────────────────────────

const DELETE_INFRA_OP = 'cm-beetle/DeleteInfra';
const CONTROL_INFRA_OP = 'cb-tumblebug/GetControlInfra';
const CONTROL_NODE_OP = 'cb-tumblebug/GetControlInfraNode';

/** The mock's call log, with a clear failure when the scenario forgot the @mock tier. */
function mockCalls(): ApiMock {
  const mock = getMock();
  expect(
    mock,
    'this step needs the @mock tier — the call log lives on the mock',
  ).not.toBeNull();
  return mock as ApiMock;
}

/** Step "choose the {action} action for the workload" — the list toolbar's action menu. */
When('워크로드 {string} 동작을 고른다', async ({ page }, action: string) => {
  await new WorkloadPage(page).chooseInfraAction(action as LifecycleActionName);
});

/** Step "choose the {action} action for the server" — the server tab's action menu. */
When('서버 {string} 동작을 고른다', async ({ page }, action: string) => {
  await new WorkloadPage(page).chooseNodeAction(action as LifecycleActionName);
});

/** Step "choose Force" — skips cb-tumblebug's state checks; deletes nothing. */
When('Force 를 고른다', async ({ page }) => {
  await new WorkloadPage(page).chooseForceMethod();
});

/** Step "type {keyword} as the confirmation" — required by the destructive action. */
When('확인 문구로 {string} 를 입력한다', async ({ page }, keyword: string) => {
  await new WorkloadPage(page).fillLifecycleKeyword(keyword);
});

/** Step "confirm the action" — presses the modal's action button. */
When('동작을 확인한다', async ({ page }) => {
  await new WorkloadPage(page).confirmLifecycle();
});

/** Step "the run button is blocked" — judged by class, not by isEnabled (DESIGN-MIRINAE §1.6). */
Then('실행 버튼이 막혀 있다', async ({ page }) => {
  expect(
    await new WorkloadPage(page).isLifecycleConfirmBlocked(),
    'the destructive action should stay blocked until the name is typed',
  ).toBeTruthy();
});

/** Step "the run button is released". */
Then('실행 버튼이 풀린다', async ({ page }) => {
  await expect
    .poll(() => new WorkloadPage(page).isLifecycleConfirmBlocked(), {
      timeout: 10_000,
    })
    .toBeFalsy();
});

/** Step "a warning says the status does not match" — shown before the request, not after a refusal. */
Then('상태가 맞지 않는다는 안내가 보인다', async ({ page }) => {
  await new WorkloadPage(page).expectLifecycleStateWarning();
});

/** Step "the lifecycle dialog closes" — it closes itself only when every target was accepted. */
Then('라이프사이클 창이 닫힌다', async ({ page }) => {
  await new WorkloadPage(page).expectLifecycleModalClosed();
});

/** Step "an infra {action} control request went out for {infra}". */
Then(
  '{string} 에 인프라 {string} 제어 요청이 나갔다',
  // eslint-disable-next-line no-empty-pattern
  async ({}, infraName: string, action: string) => {
    await expect
      .poll(
        () =>
          mockCalls().calls.filter(
            c =>
              c.operationId === CONTROL_INFRA_OP &&
              c.body?.pathParams?.infraId === infraName &&
              c.body?.queryParams?.action === action,
          ).length,
        { timeout: 15_000 },
      )
      .toBe(1);
  },
);

/** Step "a node {action} control request went out for {node}". */
Then(
  '{string} 에 노드 {string} 제어 요청이 나갔다',
  // eslint-disable-next-line no-empty-pattern
  async ({}, nodeName: string, action: string) => {
    await expect
      .poll(
        () =>
          mockCalls().calls.filter(
            c =>
              c.operationId === CONTROL_NODE_OP &&
              c.body?.pathParams?.nodeId === nodeName &&
              c.body?.queryParams?.action === action,
          ).length,
        { timeout: 15_000 },
      )
      .toBe(1);
  },
);

/**
 * Step "no infra control request went out".
 *
 * Acting on one server must not quietly move the whole workload. Both calls come from the same
 * screen and neither leaves a different mark on it, so only the request log can tell them apart.
 */
// eslint-disable-next-line no-empty-pattern
Then('인프라 제어 요청은 나가지 않았다', async ({}) => {
  expect(
    mockCalls().calls.filter(c => c.operationId === CONTROL_INFRA_OP),
    'a single server was targeted, so the whole workload must not have been controlled',
  ).toEqual([]);
});

/** Step "the last control request carried no force". */
// eslint-disable-next-line no-empty-pattern
Then('마지막 제어 요청에 force 가 실리지 않았다', async ({}) => {
  const mock = mockCalls();
  const last =
    mock.lastCall(CONTROL_INFRA_OP) ?? mock.lastCall(CONTROL_NODE_OP);
  expect(last, 'no control request was recorded').toBeTruthy();
  expect(
    last?.body?.queryParams?.force,
    'force was never chosen, so it must not have been sent',
  ).toBeUndefined();
});

/** Step "the last control request carried force". */
// eslint-disable-next-line no-empty-pattern
Then('마지막 제어 요청에 force 가 실렸다', async ({}) => {
  const mock = mockCalls();
  const last =
    mock.lastCall(CONTROL_INFRA_OP) ?? mock.lastCall(CONTROL_NODE_OP);
  expect(last, 'no control request was recorded').toBeTruthy();
  expect(last?.body?.queryParams?.force).toBe('true');
});

// ─────────────────────────────────────────────────────────────
// Load test — Runloadtest / Getlastloadtest* (@costly)
// ─────────────────────────────────────────────────────────────

/** Step "run a load test on the {node} node" — Evaluate Perf tab -> Load Config -> run */
When(
  '{string} 노드로 부하테스트를 실행한다',
  async ({ page }, nodeName: string) => {
    const wl = new WorkloadPage(page);
    await wl.selectNode(nodeName);
    await wl.openEvaluatePerfTab();
    await wl.openLoadConfig();
    await wl.fillLoadConfig(workload.loadTest);
    await wl.submitLoadConfig();
  },
);

/** Step "the load-test result is displayed" — confirm the summary table and result/resource metrics rendered */
Then('부하테스트 결과가 표시된다', async ({ page }) => {
  await new WorkloadPage(page).expectLoadTestResult(
    scenarioState.infraName ?? workload.infraName,
    workload.nodeName,
  );
});

// ─────────────────────────────────────────────────────────────
// Scenario catalog — *LoadTestScenarioCatalog*
// ─────────────────────────────────────────────────────────────

/** Step "save the load-test scenario template {name}" */
When(
  '부하테스트 시나리오 템플릿 {string}을 저장한다',
  async ({ page }, name: string) => {
    const wl = new WorkloadPage(page);
    // The scenario-template button is on the Evaluate Perf tab of the node detail.
    await wl.openEvaluatePerfTab();
    await wl.openScenarioTemplates();
    await wl.saveScenarioTemplate(name);
  },
);

/** Step "the scenario template {name} appears in the catalog" */
Then(
  '시나리오 템플릿 {string}이 카탈로그에 보인다',
  async ({ page }, name: string) => {
    await new WorkloadPage(page).expectScenarioTemplate(name);
  },
);

// ─────────────────────────────────────────────────────────────
// ★ Migration scenario reuse — verify instance creation / stop
// ─────────────────────────────────────────────────────────────

/**
 * Step "then the target EC2 instance is created successfully"
 * Confirm that the infra (and node) created by the migration actually exists in the workload list.
 * Based on workload.infraName / workload.nodeName from fixtures/test-data.ts.
 */
Then('타깃 EC2 인스턴스가 정상 생성된다', async ({ page }) => {
  // If the infra was renamed in the workflow tool, we must verify against *that name*.
  // Looking only at the fixed name (infra101) would not tell us whether the rename actually took effect.
  const infraName = scenarioState.infraName ?? workload.infraName;
  await new WorkloadPage(page).expectInstanceCreated(
    infraName,
    workload.nodeName,
  );

  // The infra verified here is the target of the later steps (software migration, remote command, load test).
  // In cb-tumblebug/cm-beetle, an infra's id is its name.
  scenarioState.infraName = infraName;
  scenarioState.infraId = infraName;
});

/**
 * Step "then the created infra reaches the Running state"
 * The node name is chosen by cm-beetle, so it is hard to assert in advance. So here we only confirm that
 * *the infra (MCI) exists and the node is Running* (we do not match the node name). We look it up by the
 * name changed in the workflow tool (scenarioState.infraName).
 */
Then('생성된 인프라가 Running 상태가 된다', async ({ page }) => {
  const infraName = scenarioState.infraName ?? workload.infraName;
  await new WorkloadPage(page).expectInstanceCreated(infraName);
  scenarioState.infraId = infraName;
});

/**
 * Step "and stop the created instance"
 * Cost protection — no terminate, only suspend/stop. Reused in the migration scenario cleanup step.
 */
Given('생성된 인스턴스를 중지한다', async ({ page }) => {
  await new WorkloadPage(page).stopInstance(workload.infraName);
});

/**
 * Step "and stop the created infra" — stop it by the name changed in the workflow tool (scenarioState.infraName).
 * Per the §6-4 policy: after verification, the infra is *only stopped, not deleted* (models and connections are preserved too).
 */
Given('생성된 인프라를 중지한다', async ({ page }) => {
  const infraName = scenarioState.infraName ?? workload.infraName;
  await new WorkloadPage(page).stopInstance(infraName);
});

// ─────────────────────────────────────────────────────────────
// ★ Scenario reuse — verify the detail and nodes of the created infra
//
// These two checks only hold if the infra is *actually alive*. The only way to create an infra is the
// migration workflow (= EC2 provisioning), so isolating them as functional (@unit) tests left no one to
// create it, and they always died on timeout. So we run them inside the scenario that actually creates the
// infra, while the data is still alive.
// ─────────────────────────────────────────────────────────────

/** Step "and the detail of the created infra is shown" — cm-beetle/GetInfra detail */
Given('생성된 인프라의 상세 정보가 보인다', async ({ page }) => {
  const wl = new WorkloadPage(page);
  await wl.gotoMci();
  await wl.expectMciListLoaded();
  await wl.selectMci(scenarioState.infraName ?? workload.infraName);
  await wl.openDetailTab();
});

/** Step "and the node list of the created infra is shown" — server (node) tab */
Given('생성된 인프라의 노드 목록이 보인다', async ({ page }) => {
  const wl = new WorkloadPage(page);
  // ⚠️ Do not call selectMci again here — row selection is a checkbox toggle, so pressing again on what a
  //    previous step already selected *clears the selection*. Once cleared, the Detail/Server tabs disappear
  //    and the server tab cannot be found. (This actually failed that way.) Reuse the selected state that the
  //    previous step ("the detail is shown") left in place.
  await wl.openServerTab();
  await wl.expectNodeVisible(workload.nodeName);
});

/** Step "first clean up the workload left by a previous run" — if a dead infra with the same name (infra101) remains, remove it before starting */
Given('앞선 실행이 남긴 워크로드를 정리한다', async ({ page }) => {
  await new WorkloadPage(page).removeStaleInfra(workload.infraName);
});

// ── The selection follows the rows (BAR-2490) ─────────────────────────────

/** Step "put three neighbouring infras at the top of the list" */
Given('목록 맨 위에 이웃한 인프라 세 개를 둔다', async ({ page }) => {
  armShiftRows();
  // Opening the screen we are already on does nothing, so the list is read again by reloading.
  await page.reload();
  const wl = new WorkloadPage(page);
  await wl.expectMciListLoaded();
  await expect(wl.mciRow('mock-shift-c')).toBeVisible({ timeout: 20_000 });
});

/**
 * Step "wait until {infra} leaves the list".
 *
 * No navigation and no reload here - both would throw the selection away and hide the defect.
 * The row has to go on the screen's own background re-read, the one that runs while a delete is
 * in progress.
 */
When(
  '{string} 가 목록에서 빠질 때까지 기다린다',
  async ({ page }, infraName: string) => {
    dropFromList(infraName);
    await expect(new WorkloadPage(page).mciRow(infraName)).toHaveCount(0, {
      timeout: 30_000,
    });
  },
);

/** Step "select {infra} and nothing else" - the other rows are cleared first, as a person would */
When('{string} 인프라만 선택한다', async ({ page }, infraName: string) => {
  await new WorkloadPage(page).selectOnlyMci(infraName);
});

/** Step "press the delete button" - on whatever is selected now, without choosing again */
When('휴지통을 눌러 삭제 모달을 연다', async ({ page }) => {
  await new WorkloadPage(page).openDeleteModal();
});

/** Step "the dialog acts on {infra} and nothing else" */
Then('삭제 대상은 {string} 하나뿐이다', async ({ page }, infraName: string) => {
  await new WorkloadPage(page).expectDeleteTargetNames([infraName]);
});
