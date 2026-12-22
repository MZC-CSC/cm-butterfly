import { Page, expect, Locator } from '@playwright/test';
import { TablePagination } from '../support/pagination';
import { snap } from '../support/screenshot';
import { workflowData } from '../fixtures/test-data';
import { humanClick, humanFill } from '../support/humanize';
import { spotlight, spotlightText } from '../support/spotlight';
import { describe as writeDescription } from '../support/describe';
import { openScreen } from '../support/navigate';

/**
 * WorkflowPage — the "where/how" layer of the workflow management (cm-cicada) domain.
 *
 * ★ Screen locations (URLs) and elements (selectors) are gathered here in one place.
 *   Scenarios (.feature) and steps carry only "intent", and the impact of screen changes is isolated to this file.
 *
 * Target screens (3):
 *   - Workflow list/detail/run/history    /main/workflow-management/workflows
 *   - Workflow template list               /main/workflow-management/workflow-templates
 *   - Task Component list/detail           /main/workflow-management/task-components
 *
 * cm-cicada type/spec transition: a TaskComponent has a { type, spec } schema with 5 types
 * (http · http_xcom · bash · ssh · trigger_workflow). Workflow creation is composed of a
 * template + type/spec tasks in the SequentialDesigner (designer/editor).
 *
 * ⚠️ Sections without data-testid: the workflow domain .vue files currently have no data-testid.
 *   BAR-880 (selector stabilization) — data-testid has been added at the key points of the workflow domain:
 *     workflow-list-table · taskcomponent-list-table · workflow-template-list-table ·
 *     workflow-viewer-view-json-btn (open JSON from Run Status) · workflow-json-viewer (viewer body).
 *   Even if screen text or DOM structure changes, these testids locate elements precisely. Only sections
 *   that still lack a testid keep a role/text fallback, and the fallback is removed as testids are added.
 */
export class WorkflowPage {
  /** ★ Screen location (URL) */
  static readonly workflowsPath = '/main/workflow-management/workflows';
  static readonly templatesPath =
    '/main/workflow-management/workflow-templates';
  static readonly taskComponentsPath =
    '/main/workflow-management/task-components';

  constructor(private readonly page: Page) {}

  // ─────────────────────────────────────────────────────────────────────────
  // Common elements
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * List table — each screen uses its *own* testid.
   * If multiple screens share the same testid, it becomes ambiguous which table is meant,
   * and it grabs the wrong place when the screen changes. (BAR-880 — selector stabilization)
   */
  // The table testid differs per screen. Because a new Page Object is created for each step,
  // we must not hold "the current screen" as instance state — each method points at its own table directly.
  private table(testId: string): Locator {
    return this.page.getByTestId(testId);
  }

  private get workflowTable(): Locator {
    return this.table('workflow-list-table');
  }

  private get templateTable(): Locator {
    return this.table('workflow-template-list-table');
  }

  private get taskComponentTable(): Locator {
    return this.table('taskcomponent-list-table');
  }

  /** Table data rows (excluding the header) */
  private rowsOf(table: Locator): Locator {
    return table.locator('tbody tr');
  }

  private rowByTextIn(table: Locator, text: string): Locator {
    return this.rowsOf(table).filter({ hasText: text }).first();
  }

  /**
   * The workflow list's search input (mirinae PQuerySearch, scoped to this table).
   *
   * mirinae renders the search box inside PToolboxTable, so a data-testid cannot be attached to the
   * actual <input> without modifying mirinae. We scope to the table's testid and target mirinae's own
   * structural class (.p-query-search input) — the same "target the framework's stable class, not
   * screen text" approach the rest of these page objects use (e.g. `.p-context-menu-item`).
   */
  private get workflowSearchInput(): Locator {
    return this.workflowTable
      .locator('.p-query-search input, .p-search input')
      .first();
  }

  /** Remove any existing query-tag chips so a new search is not AND-ed with a stale one. */
  private async clearWorkflowSearch(): Promise<void> {
    const deleteAll = this.workflowTable
      .locator('.p-query-search-tags .delete-btn')
      .first();
    if (await deleteAll.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await humanClick(deleteAll).catch(() => {});
    }
  }

  /**
   * Reveal a workflow row via the list's SEARCH box (the scenario path).
   *
   * ★ Why — the workflow list is never pruned, so linear-paging it to find a just-created row grew
   *   into a ~10-minute hang as runs accumulated. The scenario always knows the exact workflow name,
   *   so we filter to the single row instead of paging. The list loads the full set into the store and
   *   filters client-side on the query tag (useToolboxTableModel.applyQueryTags), so a match is found
   *   regardless of which page the row would otherwise land on.
   *
   * @returns 1 (the filtered result is a single-page view). Throws if the row never appears after
   *   filtering, which the paging fallback in revealWorkflow() then handles.
   */
  private async revealWorkflowBySearch(query: string): Promise<number> {
    await expect(this.workflowTable).toBeVisible({ timeout: 15_000 });
    await this.clearWorkflowSearch();
    await humanClick(this.workflowSearchInput);
    await humanFill(this.workflowSearchInput, query);
    await this.workflowSearchInput.press('Enter');
    await expect(this.rowByText(query)).toBeVisible({ timeout: 15_000 });
    return 1;
  }

  /**
   * Actually bring the workflow row into view in the list.
   *
   * Prefer the search box (scenario path — the created workflow's name is known). If search somehow
   * does not narrow (kept as a safety net, and for functional tests that assert on pre-seeded data),
   * fall back to paging the whole list.
   */
  private async revealWorkflow(name: string): Promise<number> {
    await expect(this.workflowTable).toBeVisible({ timeout: 15_000 });
    const pager = new TablePagination(this.page, this.workflowTable);
    const { total } = await pager.status();

    // One page? Then the row is already on screen and a person clicks it.
    //
    // ★ Searching is for finding what you cannot see. With three rows in front of you, typing a
    //   name you just chose into the search box is not what anyone does - and the recording was
    //   doing it two and three times per workflow. Search earns its place once the list pages.
    if (total <= 1) {
      await expect(this.rowByText(name)).toBeVisible({ timeout: 15_000 });
      return 1;
    }

    const viaSearch = await this.revealWorkflowBySearch(name).catch(() => null);
    if (viaSearch !== null) return viaSearch;
    // Search did not narrow it - page through 15 rows at a time.
    return pager.expectRowSomewhere(this.rowByText(name), name);
  }

  /** Default (workflow list) table — backward-compatible helper */
  private get rows(): Locator {
    return this.rowsOf(this.workflowTable);
  }

  private rowByText(text: string): Locator {
    return this.rowByTextIn(this.workflowTable, text);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 0) Run status viewer (Run Status tab)
  //
  //   We do not check state by *color*. A node emits its own state via data-state,
  //   so we assert on that directly — the test survives even when the design changes.
  //   (Convention: cm-butterfly/design/07-DESIGN/DESIGN-E2E-SELECTORS.md)
  // ─────────────────────────────────────────────────────────────────────────

  /** For debugging — bring the workflow row into view in the list */
  async revealWorkflowPublic(name: string): Promise<number> {
    return this.revealWorkflow(name);
  }

  /** Pick a workflow and open the Run Status tab */
  async openRunViewer(workflowName: string, force = false): Promise<void> {
    // Already looking at it? Then stop.
    //
    // ★ `force` skips that shortcut. After saving a cloned workflow the list selects the copy while
    //   the viewer below is still showing the workflow it was copied from, so "the row is already
    //   selected" is true without the viewer having caught up - the run started was the copy's, but
    //   the parameters on screen belonged to the original. Opening it the way a person does, by
    //   pressing the row, loads the whole thing. (2026-07-31)
    //
    // ★ After running a workflow we are on its Run Status, and this went back to the list, found the
    //   row again, clicked it and re-opened the tab - on screen it reads as running the thing a
    //   second time. If the viewer is up and the selected row is this workflow, there is nothing
    //   to open.
    const viewer = this.page.getByTestId('workflow-run-viewer');
    if (
      !force &&
      (await viewer.isVisible({ timeout: 1_000 }).catch(() => false))
    ) {
      const selected = this.rowByText(workflowName).first();
      const cls = (await selected.getAttribute('class').catch(() => '')) ?? '';
      if (cls.includes('selected')) {
        await expect(this.page.getByTestId('workflow-run-graph')).toBeVisible({
          timeout: 15_000,
        });
        return;
      }
    }

    await this.revealWorkflow(workflowName);
    await humanClick(this.rowByText(workflowName));
    await humanClick(this.page.getByRole('tab', { name: 'Run Status' }));
    await expect(this.page.getByTestId('workflow-run-viewer')).toBeVisible({
      timeout: 15_000,
    });
    await expect(this.page.getByTestId('workflow-run-graph')).toBeVisible({
      timeout: 15_000,
    });
    // With many workflows the list fills the screen and the run status opens below it. A check that the
    // viewer exists passes either way, but a viewer cannot see it: bring it on screen
    // (2026-12-21 re-take - fourteen workflows hid every run status below the fold).
    await this.page
      .getByTestId('workflow-run-viewer')
      .scrollIntoViewIfNeeded()
      .catch(() => {});
  }

  /**
   * Watch the run on the Run Status screen until it ends, the way a person waits for it.
   *
   * The viewer polls the run on its own and shows the run's state on the badge beside the run
   * history ("Running" → "Success" / "Failed"). That badge is what is read here — the progress bar
   * is drawn only while a run is in flight and is gone once it ends, so it cannot say how it ended.
   * Nothing here asks the backend: if the screen stops updating, this waits out and fails, which is
   * the point — a run that finished but never shows as finished is a defect the reader would hit.
   */
  async waitRunEndOnScreen(
    workflowName: string,
    timeoutMs: number,
  ): Promise<string> {
    await this.openRunViewer(workflowName, true);
    const badge = this.page.getByTestId('workflow-run-state');
    let state = '';
    await expect
      .poll(
        async () => {
          state = ((await badge.innerText().catch(() => '')) ?? '').trim();
          return state;
        },
        {
          timeout: timeoutMs,
          intervals: [10_000],
          message: `"${workflowName}" 의 실행이 화면에서 끝나지 않았다`,
        },
      )
      .toMatch(/^(success|failed)$/i);
    return state.toLowerCase();
  }

  /** A task node in the graph */
  runNode(taskName: string): Locator {
    return this.page.locator(
      `[data-testid="workflow-run-node"][data-task-name="${taskName}"]`,
    );
  }

  /** Whether the node's run state matches the expectation (asserted by state value, not color) */
  async expectTaskState(taskName: string, state: string): Promise<void> {
    await expect(this.runNode(taskName)).toHaveAttribute('data-state', state, {
      timeout: 20_000,
    });
  }

  async selectTask(taskName: string): Promise<void> {
    await humanClick(this.runNode(taskName));
    await expect(
      this.page.getByTestId('workflow-run-task-detail'),
    ).toBeVisible();
  }

  /** Open the selected task's log (an attempt number can be specified) */
  async openTaskLog(tryNumber?: number): Promise<Locator> {
    const button = tryNumber
      ? this.page.locator(
          `[data-testid="workflow-run-log-try"][data-try="${tryNumber}"]`,
        )
      : this.page.getByTestId('workflow-run-log-try').first();
    await humanClick(button);
    // The full log is collapsed. It must be expanded to see the content.
    await humanClick(this.page.getByText('Full log'));
    const log = this.page.getByTestId('workflow-run-log');
    await expect(log).toBeVisible({ timeout: 20_000 });
    return log;
  }

  /** Progress indicator — whether it is running, and how many of how many have finished */
  get runProgress() {
    return this.page.getByTestId('workflow-run-progress');
  }

  get runProgressCount() {
    return this.page.getByTestId('workflow-run-progress-count');
  }

  /**
   * "Still running" indicators. The progress bar only moves when a task finishes, so during a
   * long task these are the only things that keep moving — which task is being waited on, and
   * how long it has been.
   *
   * Only present while the run is in flight, so assert on them *during* a run, not after.
   */
  get runningIndicator(): Locator {
    return this.page.getByTestId('workflow-run-running');
  }

  /**
   * The layer shown from the moment Run is pressed until the new run can be drawn. It covers
   * the graph, which still shows the *previous* run until then.
   */
  get runStarting(): Locator {
    return this.page.getByTestId('workflow-run-starting');
  }

  /** "Running: <task>" or "Waiting for the next task to start" */
  get runningTasksText(): Locator {
    return this.page.getByTestId('workflow-run-running-tasks');
  }

  /** The elapsed counter. It must actually change — a frozen one proves nothing */
  get runElapsed(): Locator {
    return this.page.getByTestId('workflow-run-elapsed');
  }

  /**
   * Spinners drawn on running task nodes. Count them rather than checking a style —
   * the rotation is CSS, which tells you nothing about which task is running.
   */
  get runNodeSpinners(): Locator {
    return this.page.getByTestId('workflow-run-node-spinner');
  }

  /** Which run is currently being viewed */
  get runMeta() {
    return this.page.getByTestId('workflow-run-meta');
  }

  get failureSummary(): Locator {
    return this.page.getByTestId('workflow-run-failure');
  }

  /**
   * Open the re-run confirmation.
   *
   * What gets re-run is decided by *the engine looking at the actual execution graph*, not the diagram
   * on screen. So instead of running, it first fetches the target list for confirmation, and this method
   * returns that list.
   */
  async previewRerun(scope: 'only' | 'after'): Promise<Locator> {
    await humanClick(
      this.page.locator(
        `[data-testid="workflow-rerun-scope"][data-scope="${scope}"]`,
      ),
    );
    await expect(this.page.getByTestId('workflow-rerun-confirm')).toBeVisible({
      timeout: 20_000,
    });
    return this.page.getByTestId('workflow-rerun-target');
  }

  /**
   * Re-run all failures of the run — independent of the selected task, so it sits alongside the
   * run-level actions (not the task detail panel).
   */
  async previewRerunFailed(): Promise<Locator> {
    await humanClick(this.page.getByTestId('workflow-rerun-failed-btn'));
    await expect(this.page.getByTestId('workflow-rerun-confirm')).toBeVisible({
      timeout: 20_000,
    });
    return this.page.getByTestId('workflow-rerun-target');
  }

  async confirmRerun(): Promise<void> {
    await humanClick(this.page.getByTestId('workflow-rerun-ok'));
    await expect(this.page.getByTestId('workflow-rerun-confirm')).toBeHidden();
  }

  async cancelRerun(): Promise<void> {
    await humanClick(this.page.getByTestId('workflow-rerun-cancel'));
    await expect(this.page.getByTestId('workflow-rerun-confirm')).toBeHidden();
  }

  /** New run — not re-running the selected run, but running the workflow from scratch */
  async openNewRunConfirm(): Promise<Locator> {
    await humanClick(this.page.getByTestId('workflow-viewer-run-btn'));
    const modal = this.page.getByTestId('workflow-run-confirm');
    await expect(modal).toBeVisible();
    return modal;
  }

  /** Cloning creates another workflow, so it goes through a confirmation */
  async openCloneConfirm(): Promise<Locator> {
    await humanClick(this.page.getByTestId('workflow-clone-edit-btn'));
    const modal = this.page.getByTestId('workflow-clone-confirm');
    await expect(modal).toBeVisible();
    return modal;
  }

  /**
   * Copy the workflow on screen and open the copy for editing.
   *
   * The console has no "save as", and a workflow that has already run cannot be edited in place -
   * so this is the only way to keep the original and vary it. The button appears once there is
   * run history. The backend names the copy `{original}_copy`; the caller renames it.
   */
  async cloneAndEdit(): Promise<void> {
    const button = this.page.getByTestId('workflow-clone-edit-btn');
    await expect(
      button,
      'Clone & Edit 버튼이 없다 — 실행 이력이 있는 워크플로우에서만 나타난다',
    ).toBeVisible({ timeout: 30_000 });
    await humanClick(button);

    const confirm = this.page.getByTestId('workflow-clone-confirm');
    await expect(confirm).toBeVisible({ timeout: 15_000 });
    await humanClick(this.page.getByTestId('workflow-clone-confirm-ok'));

    await this.expectDesignerOpen();
  }

  /**
   * Open everything the panel folded away.
   *
   * The editor collapses arrays and objects deeper than two levels so the form stays readable, so a
   * test that reads the rendered fields cannot see the values that decide the outcome. A person
   * clicks to open them; so do we.
   *
   * The toggles carry no test identifier, so they are found by the component's own class names.
   */
  async expandAllParams(maxRounds = 6): Promise<number> {
    let opened = 0;
    for (let round = 0; round < maxRounds; round++) {
      const closed = this.page.locator(
        '[data-testid="wf-task-editor"] button.btn-collapse, [data-testid="wf-task-editor"] button.btn-item-collapse',
      );
      const count = await closed.count().catch(() => 0);
      let clickedThisRound = 0;
      for (let i = 0; i < count; i++) {
        const button = closed.nth(i);
        const label = (await button.innerText().catch(() => '')).trim();
        if (!label.includes('\u25b6')) continue;
        await button.click({ timeout: 5_000 }).catch(() => {});
        clickedThisRound++;
        opened++;
        await this.page.waitForTimeout(12);
      }
      if (clickedThisRound === 0) break;
    }
    await this.page.waitForTimeout(400);
    return opened;
  }

  /** Rename the task whose edit panel is open. */
  async renameSelectedTask(name: string): Promise<void> {
    const field = this.page.getByTestId('wf-task-name');
    await expect(field).toBeVisible({ timeout: 15_000 });
    await humanFill(field, name);
    await this.page.waitForTimeout(400);
  }

  /** Set a value on the open edit panel, addressed by the spec key it belongs to. */
  async setTaskSpec(key: string, value: string): Promise<void> {
    const field = this.page.getByTestId(`wf-task-spec-${key}`);
    await expect(field).toBeVisible({ timeout: 15_000 });
    await humanFill(field, value);
    await this.page.waitForTimeout(400);
  }

  /** A task node in the run graph, by its name. */
  taskNode(name: string): Locator {
    return this.page
      .getByTestId('workflow-run-node')
      .filter({ hasText: name })
      .first();
  }

  /** Select a task in the run graph so its detail and parameters open. */
  async pickTask(name: string): Promise<void> {
    const node = this.taskNode(name);
    await node.scrollIntoViewIfNeeded().catch(() => {});
    await humanClick(node);
    await expect(this.page.getByTestId('workflow-run-task-detail')).toBeVisible(
      {
        timeout: 15_000,
      },
    );
  }

  async cancelClone(): Promise<void> {
    await humanClick(this.page.getByTestId('workflow-clone-confirm-cancel'));
    await expect(this.page.getByTestId('workflow-clone-confirm')).toBeHidden();
  }

  async cancelNewRun(): Promise<void> {
    await humanClick(this.page.getByTestId('workflow-run-confirm-cancel'));
    await expect(this.page.getByTestId('workflow-run-confirm')).toBeHidden();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 1) Workflow list
  // ─────────────────────────────────────────────────────────────────────────

  async gotoWorkflows(): Promise<void> {
    await openScreen(
      this.page,
      'workflows',
      WorkflowPage.workflowsPath,
      'workflow-list-table',
    );
    await this.expectWorkflowsLoaded();
  }

  /** Confirm the list screen loaded — header "Workflows" + table shown */
  async expectWorkflowsLoaded(): Promise<void> {
    await expect(this.page.getByTestId('workflow-page-header')).toBeVisible({
      timeout: 15_000,
    });
    await expect(this.workflowTable).toBeVisible({ timeout: 15_000 });
  }

  /** Number of workflows returned (row count) */
  async workflowCount(): Promise<number> {
    return this.rows.count();
  }

  async expectWorkflowVisible(name: string): Promise<void> {
    await this.revealWorkflow(name);
    await expect(this.rowByText(name)).toBeVisible({ timeout: 15_000 });
  }

  /** Select a row → show the detail panel */
  async selectWorkflow(name: string): Promise<void> {
    await this.revealWorkflow(name);
    await humanClick(this.rowByText(name));
    // ★ Tab-independent anchor. The detail panel now defaults to the Run Status tab
    //   (WorkflowsPage.vue mainTabState.activeTab='runViewer', commits 3d38731/29ba0f5), so waiting
    //   for "Workflow Information" (the Details tab body) no longer fires. Wait for the run viewer
    //   body — present when the default tab is active — or, failing that, the PTab tab strip, either
    //   of which proves the row's detail actually opened.
    await expect(
      this.page
        .getByTestId('workflow-run-viewer')
        .or(this.page.getByRole('tab', { name: 'Run Status' }))
        .first(),
    ).toBeVisible({ timeout: 15_000 });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 2) Workflow creation — designer/editor (SequentialDesigner)
  // ─────────────────────────────────────────────────────────────────────────

  /** Root container of the designer/editor modal */
  private get designer(): Locator {
    return this.page.getByTestId('workflow-designer');
  }

  private get designerNameInput(): Locator {
    return (
      this.page
        .locator(
          'input[data-testid="workflow-name-input"], textarea[data-testid="workflow-name-input"]',
        )
        // The first text input in the editor header (Workflow Name)
        .or(this.page.locator('.workflow-tool-header input').first())
    );
  }

  private get designerTemplateDropdown(): Locator {
    return this.page.getByTestId('workflow-template-select');
  }

  private get designerSaveButton(): Locator {
    return this.page.getByTestId('workflow-designer-save');
  }

  /**
   * Open the workflow designer (editor).
   * In the current UI the creation entry point is the "Workflow Tool" modal in the detail, or migration add-mode.
   * (The Add button in the list toolbox is still disabled) → recommend adding data-testid `workflow-create`.
   */
  async openDesigner(): Promise<void> {
    const createBtn = this.page.getByTestId('workflow-create');
    await humanClick(createBtn.first());
    await expect(this.designer).toBeVisible({ timeout: 15_000 });
  }

  async expectDesignerOpen(): Promise<void> {
    await expect(this.designer).toBeVisible({ timeout: 15_000 });
  }

  /** Enter a name + select a template, then save */
  async fillWorkflowName(name: string, description?: string): Promise<void> {
    await humanFill(this.designerNameInput, name);

    // What this workflow is for. The editor has a description box beside the name and it was going
    // in empty, so the list afterwards shows a row of names and nothing else.
    if (description) {
      await writeDescription(
        this.page,
        // mirinae 의 PTextInput 은 겉을 한 겹 감싼다. data-testid 는 그 껍데기에 붙으므로 값을
        // 넣을 수 있는 것은 안쪽 input 이다. 폴백으로 껍데기를 함께 두면 문서 순서상 껍데기가
        // 먼저 잡혀 계속 같은 오류가 난다.
        this.page
          .getByTestId('workflow-description-input')
          .locator('input')
          .first(),
        description,
      );
    }
  }

  async selectTemplate(templateName: string): Promise<void> {
    await humanClick(this.designerTemplateDropdown);
    await humanClick(
      this.page
        .getByRole('option', { name: templateName })
        .or(this.page.getByText(templateName, { exact: false }).last()),
    );
  }

  async saveWorkflow(): Promise<void> {
    await humanClick(this.designerSaveButton);
    // Confirm via the save-success toast (Success) or the modal closing
    await expect(this.designer).toBeHidden({ timeout: 15_000 });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 2-1) Workflow tool — editing task parameters
  //
  // Selecting a task in the designer opens an edit panel on the right, where you can modify the
  // path/query parameters and body of the API that task calls. For a migration task, values like the
  // *name of the infra to be created*, the namespace, and CSP/region live here.
  //
  // Running with only defaults tells us nothing about whether this screen actually works. Only by
  // changing a value, saving, and checking that it is created as changed have we verified the workflow tool.
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Select a task on the designer canvas to open the edit panel.
   *
   * The canvas is drawn as SVG by sequential-workflow-designer. Since the elements are created by the
   * library we cannot attach a testid, but each step gets a `sqd-type-{task component name}` class. That
   * name is *our data* (task_component), not screen text, so it does not wobble when the screen changes.
   * We target it with that.
   */
  async selectTaskInDesigner(
    taskComponentName: string,
    taskName?: string,
  ): Promise<void> {
    await expect(this.designer).toBeVisible({ timeout: 20_000 });
    // 같은 컴포넌트를 쓰는 작업이 여럿이면 첫 번째가 원하는 그것이 아니다 — 이름으로 좁힌다.
    //
    // 이름으로 고를 때는 컴포넌트 클래스를 함께 걸지 않는다. 클래스는 컴포넌트 이름을 그대로
    // 붙인 것이라 `_` 로 시작하는 예제 컴포넌트에서는 잡히지 않는 경우가 있었다 — 노드에 적힌
    // 이름이 우리가 아는 값이므로 그것으로 충분하다.
    // 이름으로 거르면 그 이름을 *품고 있는* 바깥 상자(TaskGroup·Parallel)까지 함께 걸린다.
    // 바깥을 누르면 아무 일도 일어나지 않으므로 가장 안쪽 것을 잡는다.
    const step = taskName
      ? this.designer
          .locator('.sqd-step-task')
          .filter({ hasText: taskName })
          .last()
      : this.designer
          .locator(`.sqd-step-task.sqd-type-${taskComponentName}`)
          .first();
    await humanClick(step);
    await expect(this.taskEditor).toBeVisible({ timeout: 15_000 });
  }

  /** Close the properties panel with its own X (the library's toggle). */
  async closeTaskEditor(): Promise<void> {
    await humanClick(this.page.locator('.sqd-smart-editor-toggle').first());
    await expect(this.taskEditor).toBeHidden({ timeout: 10_000 });
  }

  /** The settings bar at the top of every properties panel. */
  get panelSettings(): Locator {
    return this.page.getByTestId('wf-panel-settings');
  }

  /** "Open properties when a task is selected" - a plain checkbox kept in the browser. */
  get panelAutoOpen(): Locator {
    return this.page.getByTestId('wf-panel-auto-open');
  }

  async setPanelAutoOpen(enabled: boolean): Promise<void> {
    await this.panelAutoOpen.setChecked(enabled);
  }

  /** Open the properties panel with the library's own toggle, without selecting anything. */
  async openEditorByToggle(): Promise<void> {
    await humanClick(this.page.locator('.sqd-smart-editor-toggle').first());
    await expect(this.panelSettings).toBeVisible({ timeout: 10_000 });
  }

  /** Click a task on the canvas without assuming the panel will open. */
  async clickTaskOnCanvas(taskName: string): Promise<void> {
    await humanClick(
      this.designer
        .locator('.sqd-step-task')
        .filter({ hasText: taskName })
        .last(),
    );
  }

  /** Whether the properties panel for a task is on screen. */
  get taskEditorPanel(): Locator {
    return this.taskEditor;
  }

  /** Task edit panel */
  private get taskEditor(): Locator {
    return this.page.getByTestId('wf-task-editor');
  }

  /** path parameter input (e.g. nsId) */
  private pathParam(key: string): Locator {
    return this.page.getByTestId(`wf-path-param-${key}`);
  }

  /** query parameter input (e.g. nameSeed) */
  private queryParam(key: string): Locator {
    return this.page.getByTestId(`wf-query-param-${key}`);
  }

  /**
   * body parameter input. Targeted by schema path — e.g. `targetInfra.name`, `targetCloud.csp`.
   * (The testid is assigned in the form `wf-field-body_params.{path}`.)
   */
  private bodyParam(path: string): Locator {
    return this.page.getByTestId(`wf-field-body_params.${path}`);
  }

  /** Read the current value in the edit panel — used to confirm "what the default is" in the default-value scenario */
  async readTaskParam(
    kind: 'path' | 'query' | 'body',
    key: string,
  ): Promise<string> {
    const field =
      kind === 'path'
        ? this.pathParam(key)
        : kind === 'query'
          ? this.queryParam(key)
          : this.bodyParam(key);
    await expect(field).toBeVisible({ timeout: 15_000 });
    return field.inputValue();
  }

  /** Change a value in the edit panel */
  async setTaskParam(
    kind: 'path' | 'query' | 'body',
    key: string,
    value: string,
  ): Promise<void> {
    const field =
      kind === 'path'
        ? this.pathParam(key)
        : kind === 'query'
          ? this.queryParam(key)
          : this.bodyParam(key);
    await expect(field).toBeVisible({ timeout: 15_000 });
    await humanFill(field, value);
    // Give the input time to reflect into the model (input event → parent state update).
    await this.page.waitForTimeout(500);
  }

  /**
   * Change the instance spec here, in the workflow, rather than in the model.
   *
   * ★ The point is to show the third link in the chain: a value set in the workflow overrides what
   *   the model carried, and the machine comes out the way the workflow said. The model's own spec
   *   stays as it was.
   *
   * The spec lives inside an array in the request body (`targetInfra.nodeGroups[].specId`), and the
   * field identifiers follow that path, so rather than guess the index we look for the field whose
   * value looks like a spec - `provider+region+size`. Only the size at the end is retyped, the same
   * way it is done in the model editor.
   */
  /**
   * Read every body field's path and value in **one** round trip.
   *
   * ★ Asking each field separately is what made the recording crawl. After expanding there are
   *   nearly eight hundred of them, and reading a path and a value from each is sixteen hundred
   *   journeys to the browser and back - minutes of a screen doing nothing while the test hunts.
   *   The browser can hand the whole lot over at once; the search then happens here, instantly, and
   *   only the field that matters is touched. (2026-07-31)
   */
  /**
   * The input carrying this identifier.
   *
   * ★ 앞머리(`wf-field-`)를 떼면 안 된다. 화면이 붙이는 식별자는 그것까지 포함한 전체이고
   *   (`RecursiveFormField.vue`), 떼어 낸 이름을 가진 요소는 어디에도 없다. 그런데 클릭에는
   *   시한이 없어서 *없는 것을 기다리다* 15초를 채우고 죽는다 — "못 찾았다"가 아니라 "눌리지
   *   않는다"로 보이니 원인이 엉뚱한 곳(접힘·가려짐)으로 짚인다. 실제로 그렇게 두 번 헤맸다.
   *   여기를 지나는 길은 트랙3(복제 후 편집)뿐이라 그동안 드러나지 않았다. (2026-08-01)
   */
  bodyField(path: string): Locator {
    return this.page.locator(`[data-testid="${path}"]`);
  }

  private async readBodyFields(): Promise<{ path: string; value: string }[]> {
    return this.page
      .locator('[data-testid^="wf-field-body_params."]')
      .evaluateAll(els =>
        els.map(el => ({
          path: el.getAttribute('data-testid') ?? '',
          value: (el as HTMLInputElement | HTMLTextAreaElement).value ?? '',
        })),
      )
      .catch(() => []);
  }

  /**
   * Open everything the panel folded away.
   *
   * The editor collapses arrays and objects deeper than two levels so the form stays readable. For
   * a migration that hides the two values that decide the outcome - the node's spec and the
   * firewall ports - behind ▶ toggles, so a test that reads the rendered fields finds neither. That
   * is the panel doing its job, not a defect: a person clicks to open them.
   *
   * So we click too. Keep pressing whatever still shows ▶ until nothing does, then the fields are
   * in the DOM and can be read and edited like any other.
   *
   * The toggles carry no test identifier, so they are found by the component's own class names
   * (`btn-collapse` for an array or object, `btn-item-collapse` for one item of an array).
   */
  async expandAllParams(maxRounds = 6): Promise<number> {
    let opened = 0;

    for (let round = 0; round < maxRounds; round++) {
      const closed = this.taskEditor.locator(
        'button.btn-collapse, button.btn-item-collapse',
      );
      const count = await closed.count().catch(() => 0);

      let clickedThisRound = 0;
      for (let i = 0; i < count; i++) {
        const button = closed.nth(i);
        const label = (await button.innerText().catch(() => '')).trim();
        // ▶ is closed, ▼ is open.
        if (!label.includes('\u25b6')) continue;
        await button.click({ timeout: 5_000 }).catch(() => {});
        clickedThisRound++;
        opened++;
        // ★ 여기서는 사람 흉내를 내지 않는다.
        //
        //   접힌 것이 이백 개 가까이라, 한 칸씩 사람처럼 열면 화면에는 *줄이 하나씩 색을 바꾸며
        //   내려가는* 몇 분짜리 장면이 남는다. 사람이 휠을 굴릴 때 그런 그림은 나오지 않으므로
        //   보는 쪽에서는 무슨 일인지 알 수 없다. 여는 것은 준비 과정이니 빨리 지나가고, 실제로
        //   보여줄 것은 그 다음의 편집이다. (2026-07-31)
        await this.page.waitForTimeout(12);
      }

      // Opening one level reveals the next, so go round again until a pass changes nothing.
      if (clickedThisRound === 0) break;
    }

    await this.page.waitForTimeout(400);
    return opened;
  }

  async setSpecInWorkflow(size: string): Promise<string> {
    await this.expandAllParams();

    // ★ Only the node's own spec counts, and it is found by its *path*.
    //
    //   This used to take the first field whose value looked like `provider+region+size`. What it
    //   found was `targetSpecList[0].id` - an entry in the candidate catalogue, which decides
    //   nothing. The machine's spec is `targetInfra.nodeGroups[].specId`, and that stayed as it
    //   was. The check then passed because it only asked whether the string appeared *somewhere*
    //   in the parameters, and it did: in the box this method had just typed it into.
    //
    //   So the search is by path now, and a miss is an error rather than a silent fallback onto
    //   something else that happens to match. (2026-07-31)
    const all = await this.readBodyFields();
    const found = all.find(
      f =>
        /nodeGroups/.test(f.path) &&
        /specId$/.test(f.path) &&
        // `aws+ap-northeast-2+t3a.medium` - three parts, the last one the size.
        /^[a-z0-9-]+\+[a-z0-9-]+\+\S+$/i.test(f.value),
    );

    if (found) {
      const field = this.bodyParam(found.path);
      const value = found.value;
      {
        const parts = value.split('+');
        const oldSize = parts[parts.length - 1];
        if (oldSize === size) return value;

        await field.click();
        await field.press('End');
        for (let n = 0; n < oldSize.length; n++) {
          await field.press('Backspace');
          await this.page.waitForTimeout(26);
        }
        await field.pressSequentially(size, { delay: 55 });
        await this.page.waitForTimeout(500);

        const next = [...parts.slice(0, -1), size].join('+');
        await spotlight(this.page, field);
        return next;
      }
    }

    throw new Error(
      '워크플로우 편집기에 노드 스펙 칸(targetInfra.nodeGroups[].specId)이 없다.\n' +
        '편집기는 객체 배열 안의 객체 배열을 펼치지 않아 이 값을 그리지 않는다 — ' +
        '카탈로그(targetSpecList)의 비슷한 값을 대신 고치면 아무 일도 일어나지 않는다.',
    );
  }

  /**
   * Change a firewall port here, in the workflow.
   *
   * Same idea as the spec: the model decided one thing and the workflow says another, and what
   * comes out follows the workflow. The port sits in the request body under the security group's
   * rules, and the field identifiers follow that path.
   *
   * ★ The field is found by its *path*, not by its value. A bare `22` matches a dozen things in a
   *   migration body - counts, sizes, minutes - and retyping the wrong one changes something nobody
   *   is watching. The port fields are the ones whose path ends in a port, and the layers spell it
   *   differently (`dstPorts`, `Ports`, `Port`), so the path is matched loosely and the value
   *   exactly.
   *
   * @returns the port that was replaced
   */
  async setPortInWorkflow(from: string, to: string): Promise<string> {
    await this.expandAllParams();

    // 화면이 움직인다는 것을 먼저 한 번 보이고, 그 다음에 칸을 찾는다.
    //
    // 순서가 반대였다. 칸을 먼저 잡아 두고 굴렸더니, 굴리는 사이에 그 칸이 다시 접혀 눌리지
    // 않았다 — 요소는 있는데 보이지 않으니 클릭이 끝나지 않고 15초를 채우고 죽었다. 굴리기를
    // 끝낸 *뒤에* 찾으면 그 자리에 있는 것을 잡는다. (2026-08-01)
    await this.scrollThroughParams();
    await this.expandAllParams();

    const all = await this.readBodyFields();
    const found = all.find(
      f => /port/i.test(f.path) && f.value.trim() === from,
    );

    if (found) {
      const field = this.bodyParam(found.path);
      const value = found.value.trim();

      await field.scrollIntoViewIfNeeded().catch(() => {});
      await field.click();
      await field.press('End');
      for (let n = 0; n < value.length; n++) {
        await field.press('Backspace');
        await this.page.waitForTimeout(26);
      }
      await field.pressSequentially(to, { delay: 60 });
      await this.page.waitForTimeout(500);

      await spotlight(this.page, field);
      return value;
    }

    throw new Error(
      `워크플로우 본문에서 ${from} 번 포트 필드를 찾지 못했다 — 방화벽 규칙이 본문에 실렸는지 확인한다`,
    );
  }

  /**
   * Say which availability zone the subnet should sit in.
   *
   * The recommendation leaves this blank, so the connection's default zone is used - and if that
   * zone has no capacity for the chosen machine type, every VM fails to create. The error names a
   * zone that does have capacity, and this is where that answer goes.
   *
   * The field is `targetVNet.subnetInfoList[].zone`; it is folded away by default like everything
   * else that deep, so the panel is opened first.
   *
   * @returns how many subnets were given the zone
   */
  async setSubnetZone(zone: string): Promise<number> {
    await this.expandAllParams();

    const fields = this.page.locator(
      '[data-testid^="wf-field-body_params."][data-testid*="subnetInfoList"][data-testid$="zone"]',
    );
    const count = await fields.count();
    if (count === 0) {
      throw new Error(
        '워크플로우 본문에 서브넷 존 칸(targetVNet.subnetInfoList[].zone)이 없다',
      );
    }

    for (let i = 0; i < count; i++) {
      const field = fields.nth(i);
      await field.scrollIntoViewIfNeeded().catch(() => {});
      await field.click();
      await field.pressSequentially(zone, { delay: 55 });
      await this.page.waitForTimeout(400);
      await spotlight(this.page, field);
    }
    return count;
  }

  /**
   * Copy the workflow on screen and open the copy for editing.
   *
   * ★ The console has no "save as". Editing a workflow that has already run is blocked outright -
   *   the editor shows a notice telling you to do exactly this - so the only way to keep the
   *   original and vary it is Clone & Edit, and the button only appears once there is run history.
   *
   * The backend names the copy `{original}_copy`; the caller renames it in the editor.
   */
  async cloneAndEdit(): Promise<void> {
    const button = this.page.getByTestId('workflow-clone-edit-btn');
    await expect(
      button,
      'Clone & Edit 버튼이 없다 — 실행 이력이 있는 워크플로우에서만 나타난다',
    ).toBeVisible({ timeout: 30_000 });
    await humanClick(button);

    const confirm = this.page.getByTestId('workflow-clone-confirm');
    await expect(confirm).toBeVisible({ timeout: 15_000 });
    // Hold on the question for a beat - it says what is about to happen, and it is the answer to
    // "why is there suddenly a second workflow with almost the same name".
    await this.page.waitForTimeout(1_000);
    await humanClick(this.page.getByTestId('workflow-clone-confirm-ok'));

    await this.expectDesignerOpen();
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 3) Workflow run + state polling (History)
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Run the workflow already open in Run Status.
   *
   * ★ Saving a workflow leaves you *here*. `WorkflowsPage.handleSavedWorkflow` selects the new
   *   workflow and switches to the Run Status tab, so the thing to press is on screen the moment
   *   the editor closes. The recording used to leave for the list, search for the name, pick the
   *   row and come back - four steps to reach the screen it was already looking at.
   *
   * Waits for the viewer to report the workflow runnable rather than sitting out a fixed grace.
   */
  async runHere(): Promise<void> {
    await expect(this.page.getByTestId('workflow-run-viewer')).toBeVisible({
      timeout: 30_000,
    });

    const runButton = this.page
      .getByTestId('workflow-viewer-run-first-btn')
      .or(this.page.getByTestId('workflow-viewer-run-btn'))
      .first();
    await expect(runButton).toBeVisible({ timeout: 5 * 60_000 });
    await expect(runButton).toBeEnabled({ timeout: 5 * 60_000 });
    await humanClick(runButton);

    await expect(this.page.getByTestId('workflow-run-confirm')).toBeVisible({
      timeout: 15_000,
    });
    await humanClick(this.page.getByTestId('workflow-run-confirm-ok'));
    await expect(this.page.getByTestId('workflow-run-confirm')).toBeHidden({
      timeout: 15_000,
    });

    await this.revealWholeRunGraph();
  }

  /**
   * Run a workflow from Run Status - open the row, press Run there, confirm.
   *
   * ★ Not the list's Run button. Both start the same run, but they leave you in different places:
   *   the list button fires and leaves you looking at the list, so the run is already under way by
   *   the time anyone opens the detail. Pressing Run inside Run Status means the graph is already
   *   on screen when the tasks start turning, which is both what a person would do and the only way
   *   the progress is actually watchable.
   *
   * The button's testid depends on whether the workflow has run before: a first run offers only
   * "Run", a workflow with history offers "Start new run" beside re-run and clone. Either is taken.
   */
  async runWorkflow(name?: string): Promise<void> {
    if (!name) {
      await humanClick(this.page.getByTestId('workflow-run-btn'));
      return;
    }

    await this.selectWorkflow(name);

    // The buttons only render once the viewer knows the workflow is runnable ('ready').
    const runButton = this.page
      .getByTestId('workflow-viewer-run-first-btn')
      .or(this.page.getByTestId('workflow-viewer-run-btn'))
      .first();
    await expect(runButton).toBeVisible({ timeout: 60_000 });
    await expect(runButton).toBeEnabled({ timeout: 60_000 });
    await humanClick(runButton);

    await expect(this.page.getByTestId('workflow-run-confirm')).toBeVisible({
      timeout: 15_000,
    });
    await humanClick(this.page.getByTestId('workflow-run-confirm-ok'));
    await expect(this.page.getByTestId('workflow-run-confirm')).toBeHidden({
      timeout: 15_000,
    });

    await this.revealWholeRunGraph();
  }

  /**
   * Show that a value we set earlier is what this task will run with.
   *
   * ★ This is the point of the whole walkthrough: a port opened on the source model reaches the
   *   target model, the target model reaches the workflow, and the workflow is what builds the
   *   machine. Saying so is not the same as showing it - so we select the task, open its parameters
   *   and point at the value itself.
   *
   * The panel prints the task's saved parameters as key/value, so the value is searched for as text
   * within it rather than by a path into the JSON, which changes shape between task types.
   */
  async showParamValue(taskName: string, value: string): Promise<void> {
    await this.pickTask(taskName, false);

    const params = this.page.getByTestId('workflow-run-params');
    await expect(params).toBeVisible({ timeout: 15_000 });

    const hit = params
      .locator('.run-viewer__param-value', {
        hasText: value,
      })
      .first();
    await expect(
      hit,
      `워크플로우 파라미터에 "${value}" 가 없다 — 앞 단계에서 바꾼 값이 여기까지 오지 않았다`,
    ).toBeVisible({ timeout: 15_000 });

    // ★ 덩어리가 아니라 *그 값이 있는 줄*을 짚는다.
    //
    //   파라미터는 path·query·body 세 덩어리이고 각 덩어리가 JSON 통째로 한 <pre> 에 들어 있다.
    //   "값이 들어 있는 요소"를 두르면 요청 본문 전체를 두르게 되고, 화면에서는 아무것도 가리키지
    //   않은 채 스크롤만 하는 것으로 보인다. (2026-07-31)
    const pointed = await spotlightText(this.page, hit, value);
    if (!pointed) await spotlight(this.page, hit);

    await this.scrollThroughParams(params);
  }

  /**
   * Scroll down through the parameter panel so the rest of the values are seen.
   *
   * Pointing at one value and stopping there leaves a viewer wondering what else is in the list.
   * The panel is what the workflow will run with, so it is worth reading to the end.
   */
  async scrollThroughParams(panel?: Locator): Promise<void> {
    const params = panel ?? this.page.getByTestId('workflow-run-params');
    if (!(await params.isVisible({ timeout: 5_000 }).catch(() => false)))
      return;

    // Which element actually scrolls.
    //
    // ★ This used to watch `window.scrollY`. The body does not move - the request body is long but
    //   it scrolls *inside its own box* - so the reading was 0 before and 0 after, the loop decided
    //   nothing had happened and stopped after a single notch.
    const scrollable = await params
      .evaluateHandle((el: Element) => {
        const find = (node: Element | null): Element | null => {
          while (node) {
            if (node.scrollHeight - node.clientHeight > 8) return node;
            const inner = Array.from(node.querySelectorAll('*')).find(
              c => c.scrollHeight - c.clientHeight > 8,
            );
            if (inner) return inner;
            node = node.parentElement;
          }
          return null;
        };
        return find(el);
      })
      .catch(() => null);

    const target = scrollable?.asElement() ?? null;
    if (!target) {
      // Everything already fits.
      await this.page.waitForTimeout(600);
      return;
    }

    // ★ Put the pointer *on the thing that moves*.
    //
    //   The pointer used to be parked over the middle of the panel while the list underneath
    //   scrolled - on the recording the content slides on its own with the cursor sitting
    //   somewhere else entirely, which reads as the screen moving by itself rather than as
    //   someone scrolling it. The wheel also only turns what is under the pointer, so aiming at
    //   the scrolling element is what makes the wheel work at all. (2026-07-31)
    const box = await target.boundingBox().catch(() => null);
    if (box) {
      await this.page.mouse.move(
        box.x + box.width / 2,
        box.y + Math.min(box.height / 2, 260),
      );
      await this.page.waitForTimeout(250);
    }

    const progress = () =>
      target
        .evaluate((el: Element) => ({
          top: el.scrollTop,
          max: el.scrollHeight - el.clientHeight,
        }))
        .catch(() => null);

    const start = await progress();
    if (!start || start.max <= 8) {
      await this.page.waitForTimeout(600);
      return;
    }

    // ★ 끝까지 내려가지 않는다.
    //
    //   화면이 움직인다는 것만 보이면 된다. 끝까지 훑으면 찾는 시간이 그대로 영상에 남는데, 사람이
    //   실제로 하는 일은 한두 번 굴려 보고 필요한 자리로 바로 가는 것이다. 나머지는 편집으로 잘린
    //   것처럼 보이면 되므로, 몇 칸만 굴리고 멈춘다. (2026-07-31)
    const notches = Number(process.env.E2E_PARAM_SCROLL_NOTCHES || 6);

    let previous = -1;
    for (let i = 0; i < notches; i++) {
      const at = await progress();
      if (!at) break;
      if (at.top >= at.max - 4) break;
      if (at.top === previous) {
        // The wheel is not reaching it - drive the element itself. The pointer is already on it,
        // so what moves and what is being pointed at still agree.
        await target
          .evaluate((el: Element) => {
            el.scrollTop += 200;
          })
          .catch(() => {});
      } else {
        await this.page.mouse.wheel(0, 200);
      }
      previous = at.top;
      await this.page.waitForTimeout(180);
    }

    await this.page.waitForTimeout(500);
  }

  /** A task node in the run graph, by its name. */
  taskNode(name: string): Locator {
    return this.page
      .getByTestId('workflow-run-node')
      .filter({ hasText: name })
      .first();
  }

  /**
   * Select a task in the run graph and point at it.
   *
   * The graph is what the re-run controls act on - which task is selected decides what they will
   * do - so the selection is worth showing rather than just performing.
   */
  async pickTask(name: string, highlight = true): Promise<void> {
    const node = this.taskNode(name);
    await node.scrollIntoViewIfNeeded().catch(() => {});
    if (highlight) await spotlight(this.page, node);
    await humanClick(node);
    await expect(this.page.getByTestId('workflow-run-task-detail')).toBeVisible(
      {
        timeout: 15_000,
      },
    );
  }

  /**
   * Re-run from the selected task, at the given scope, and confirm.
   *
   * `only` runs that task again on its own; `after` runs it and everything that depends on it. The
   * screen shows which tasks it would run before doing anything, which is the part worth seeing -
   * so the list is left up for a moment before confirming.
   */
  async rerunFromSelected(scope: 'only' | 'after'): Promise<void> {
    const button = this.page.locator(
      `[data-testid="workflow-rerun-scope"][data-scope="${scope}"]`,
    );

    // ★ 누르기 전에 그 버튼 위에서 잠깐 멈춘다.
    //
    //   작업을 고르자마자 확인 창이 떠 버리면, 보는 사람은 *무엇을 눌러서* 그 창이 떴는지 알 수
    //   없다. 커서가 버튼에 닿고 한 박자 쉬었다 눌러야 누른 것이 보인다. (2026-07-31)
    await button.scrollIntoViewIfNeeded().catch(() => {});
    await humanClick(button, { pauseBeforeMs: 700 });

    const confirm = this.page.getByTestId('workflow-rerun-confirm');
    await expect(confirm).toBeVisible({ timeout: 20_000 });
    await spotlight(
      this.page,
      this.page.getByTestId('workflow-rerun-target').first(),
    );
    await humanClick(this.page.getByTestId('workflow-rerun-ok'));
    await expect(confirm).toBeHidden({ timeout: 20_000 });
  }

  /** The "Re-run failed tasks" button above the graph - everything that failed in this run. */
  async rerunAllFailed(): Promise<void> {
    const button = this.page.getByTestId('workflow-rerun-failed-btn');
    await expect(button).toBeVisible({ timeout: 20_000 });
    await expect(button).toBeEnabled({ timeout: 20_000 });
    await spotlight(this.page, button);
    // 같은 이유로 한 박자 두고 누른다 — 확인 창이 곧바로 뜨므로.
    await humanClick(button, { pauseBeforeMs: 700 });

    const confirm = this.page.getByTestId('workflow-rerun-confirm');
    if (await confirm.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await humanClick(this.page.getByTestId('workflow-rerun-ok'));
      await expect(confirm).toBeHidden({ timeout: 20_000 });
    }
  }

  /** Wait until the run is not running any more, and answer with what it ended as. */
  async waitForRunSettled(timeoutMs = 8 * 60_000): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    let state = '';
    while (Date.now() < deadline) {
      state = (await this.latestRunStateText()).trim().toLowerCase();
      if (/success|failed/.test(state)) return state;
      await this.revealWholeRunGraph().catch(() => {});
      await this.page.waitForTimeout(3_000);
    }
    return state;
  }

  /**
   * Spend the wait looking at the run instead of staring at it.
   *
   * A migration takes minutes, and the recording used to hold still for all of them. But the run is
   * doing something the whole time - tasks turn green one after another - and the viewer will show
   * what each one produced: its state, its result, its log. So while we wait, we walk the tasks
   * that have finished, open the newest one, and open its log if there is one.
   *
   * Nothing here decides anything. It reads, and if a piece is not there it moves on - the point is
   * to show the screen working, not to assert on it. Judgement happens in the steps.
   */
  async browseRunWhileWaiting(withLog = false): Promise<void> {
    const nodes = this.page.getByTestId('workflow-run-node');
    const count = await nodes.count().catch(() => 0);
    if (count === 0) return;

    // The most recently finished task - the one a person would look at.
    let target = -1;
    for (let i = count - 1; i >= 0; i--) {
      const text =
        (await nodes
          .nth(i)
          .innerText()
          .catch(() => '')) || '';
      if (/success|running|failed/i.test(text)) {
        target = i;
        break;
      }
    }
    if (target < 0) return;

    await humanClick(nodes.nth(target)).catch(() => {});

    const detail = this.page.getByTestId('workflow-run-task-detail');
    if (!(await detail.isVisible({ timeout: 5_000 }).catch(() => false)))
      return;
    await this.page.waitForTimeout(1_200);

    if (withLog) await this.openTaskLog();
  }

  /**
   * Open what the software migration task produced, from the task itself.
   *
   * ★ The run viewer puts a Result section on the task detail, and for a software migration that is
   *   a button onto the installed list. Judging the install by an API call is what keeps the test
   *   honest, but it happens where nobody can see it - on the recording the migration simply ends
   *   and the next thing starts. This is the screen a person would open to answer the same question.
   *
   * @param taskName the task in the run graph that did the installing
   */
  /**
   * The software a run installed, read off the screen the way a person checks it.
   *
   * Opens the task's result, waits until the screen stops showing "Auto-refreshing" (the list keeps
   * refreshing while any item is ready/installing) and reads the Status column of every page. Nothing
   * here asks the backend - the API is for finding out why when this disagrees with it.
   * waitMs 0 only checks that the result screen opens and shows its list (a pre-check of the screens).
   */
  async readInstalledSoftwareOnScreen(
    taskName: string,
    waitMs: number,
  ): Promise<{
    total: number;
    finished: number;
    failed: string[];
    pending: number;
  }> {
    await this.pickTask(taskName, false);
    const button = this.page.getByTestId('workflow-run-result-sw-btn');
    await expect(button, '설치 결과 버튼이 없다').toBeVisible({
      timeout: 30_000,
    });
    await spotlight(this.page, button);
    await humanClick(button);
    const overlay = this.page.getByTestId('sw-migration-overlay');
    await expect(overlay).toBeVisible({ timeout: 30_000 });
    const table = this.page.getByTestId('sw-migration-table');
    await expect(table).toBeVisible({ timeout: 30_000 });
    if (waitMs > 0) {
      await expect(
        this.page.getByTestId('sw-migration-auto-refresh'),
        '설치가 화면에서 끝나지 않았다 (Auto-refreshing 이 사라지지 않음)',
      ).toBeHidden({ timeout: waitMs });
    }
    await this.page.waitForTimeout(1_200);
    await snap(this.page, `설치결과-${taskName}`);
    const pages = new TablePagination(this.page, table);
    const out = { total: 0, finished: 0, failed: [] as string[], pending: 0 };
    for (let guard = 0; guard < 20; guard++) {
      await this.scrollThroughParams(table);
      const rows = table.locator('tbody tr');
      const n = await rows.count();
      for (let i = 0; i < n; i++) {
        const cells = rows.nth(i).locator('td');
        const text = (
          (await rows
            .nth(i)
            .innerText()
            .catch(() => '')) || ''
        ).toLowerCase();
        const name = (
          (await cells
            .nth(1)
            .innerText()
            .catch(() => '')) || ''
        ).trim();
        out.total++;
        if (/\bfailed\b/.test(text)) out.failed.push(name);
        else if (/\bfinished\b/.test(text)) out.finished++;
        else out.pending++;
      }
      if (!(await pages.next())) break;
    }
    const back = overlay.locator('.page-top button').first();
    if (await back.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await humanClick(back);
      await expect(overlay).toBeHidden({ timeout: 15_000 });
    }
    return out;
  }

  async showInstalledSoftware(taskName: string): Promise<number> {
    await this.pickTask(taskName, false);

    const button = this.page.getByTestId('workflow-run-result-sw-btn');
    await expect(
      button,
      '설치 결과 버튼이 없다 — 소프트웨어 마이그레이션 작업에 실행 ID가 붙지 않았다',
    ).toBeVisible({ timeout: 30_000 });
    await spotlight(this.page, button);
    await humanClick(button);

    const overlay = this.page.getByTestId('sw-migration-overlay');
    await expect(overlay).toBeVisible({ timeout: 30_000 });

    const table = this.page.getByTestId('sw-migration-table');
    await expect(table).toBeVisible({ timeout: 30_000 });

    // Read down the list. This is the answer to "did it actually install", and one screenful of it
    // is not the whole answer.
    await this.page.waitForTimeout(1_200);
    await this.scrollThroughParams(table);

    const rows = await table
      .locator('tbody tr')
      .count()
      .catch(() => 0);

    // ★ Close it before leaving.
    //
    //   This is a full-screen overlay. Left open it covers the top bar, and the next step - reading
    //   the notice that says the job finished - waits fifteen seconds for a bell it can see but
    //   cannot reach. Nothing reports "an overlay is in the way"; the click simply never becomes
    //   possible, and the timeout names the bell rather than what is covering it. Same shape as the
    //   model editor. (2026-07-31)
    const back = overlay.locator('.page-top button').first();
    if (await back.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await humanClick(back);
      await expect(overlay).toBeHidden({ timeout: 15_000 });
    }

    return rows;
  }

  /**
   * Open the selected task's log and expand it.
   *
   * ★ Shown once, not on every run. It is the same three clicks whichever workflow you are looking
   *   at, and repeating it in all four tracks is four minutes of a viewer watching something they
   *   have already understood. The caller decides which run gets it.
   */
  async openTaskLog(): Promise<void> {
    // `Try 1` is the first attempt; a task that never ran has no log to open.
    const tryButton = this.page.getByTestId('workflow-run-log-try').first();
    if (!(await tryButton.isVisible({ timeout: 5_000 }).catch(() => false)))
      return;

    await spotlight(this.page, tryButton).catch(() => {});
    await humanClick(tryButton).catch(() => {});
    await this.page.waitForTimeout(1_500);

    // "Full log" is a details element - open it so the log is actually on screen.
    const full = this.page.locator('.run-viewer__log-details summary').first();
    if (await full.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await humanClick(full).catch(() => {});
      await this.page.waitForTimeout(1_200);
    }

    // Read down it. The log is why the panel was opened, and one screenful is where the
    // interesting part usually is not.
    const log = this.page.getByTestId('workflow-run-log').first();
    if (await log.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await this.scrollThroughParams(log);
    }
  }

  /**
   * Scroll down until the whole run graph is on screen.
   *
   * The graph sits below the run header, so at the top of the page only its first tasks show and
   * the tasks that run later are off the bottom - the part worth watching is the part you cannot
   * see. Scrolled with the wheel, a notch at a time, because that is how it is done by hand and
   * because the graph is still laying itself out while the run starts.
   */
  async revealWholeRunGraph(): Promise<void> {
    const graph = this.page.getByTestId('workflow-run-graph');
    if (!(await graph.isVisible({ timeout: 30_000 }).catch(() => false)))
      return;

    // The wheel turns whatever is under the pointer, and the pointer was last on the confirmation
    // button. Put it on the graph first, or the notches go to something that does not scroll.
    const box = await graph.boundingBox();
    if (box) {
      await this.page.mouse.move(
        box.x + box.width / 2,
        box.y + Math.min(box.height / 2, 200),
      );
    }

    const lastNode = this.page.getByTestId('workflow-run-node').last();
    const bottomOf = () =>
      lastNode
        .evaluate((el: Element) => el.getBoundingClientRect().bottom)
        .catch(() => 0);

    let previous = await bottomOf();
    for (let i = 0; i < 12; i++) {
      const visible = await lastNode
        .evaluate((el: Element) => {
          const r = el.getBoundingClientRect();
          return r.bottom > 0 && r.bottom <= window.innerHeight;
        })
        .catch(() => false);
      if (visible) return;

      await this.page.mouse.wheel(0, 260);
      await this.page.waitForTimeout(200);

      const now = await bottomOf();
      // Nothing moved twice running - the view is as far down as it goes, and turning the wheel
      // at a wall for another ten notches only makes the recording sit still.
      if (Math.abs(now - previous) < 2 && i > 0) return;
      previous = now;
    }
  }

  /**
   * Run a cost-safe workflow, retrying until a run history entry actually appears.
   *
   * When cm-cicada creates a workflow it writes the DAG YAML to disk, and airflow periodically parses and
   * registers it. Firing a run before registration (within roughly a minute) is rejected with "provided
   * dag_id is not exist" — running a just-created workflow immediately lands exactly in that window. So we
   * press a few more times until a history entry appears.
   *
   * ⚠️ For cost-safe workflows only. Using it on a migration workflow adds an EC2 instance with every press.
   */
  async runWorkflowUntilHistoryAppears(
    name: string,
    attempts = 6,
  ): Promise<void> {
    for (let i = 1; i <= attempts; i++) {
      await this.gotoWorkflows();
      await this.runWorkflow(name);

      await this.selectWorkflow(name);
      await this.openHistoryTab();
      const started = await this.page
        .getByTestId('workflow-run-state')
        .first()
        .isVisible({ timeout: 30_000 })
        .catch(() => false);
      if (started) return;

      // The DAG is not registered yet — wait a bit and try again.
      await this.page.waitForTimeout(30_000);
    }
    throw new Error(
      `"${name}" 워크플로우를 ${attempts}번 실행했지만 실행 이력이 잡히지 않았다. ` +
        'airflow가 DAG를 등록하지 못했을 수 있다(dag_id is not exist / DagBag import 오류 확인).',
    );
  }

  /** Switch Details/History tabs — mirinae PTab selected uniquely by ARIA role(tab) (a text fallback double-matches spans) */
  async openHistoryTab(): Promise<void> {
    await humanClick(this.page.getByRole('tab', { name: /History/i }));
    await expect(
      this.page.getByText('Workflow History', { exact: false }).first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  /** Wait until at least one run history entry appears on the History tab */
  async expectRunHistoryPresent(): Promise<void> {
    // Confirm via the State cell of the run history.
    // Previously it looked at this.rows (= rows of the *workflow list* table), but that table is always
    // present regardless of history, so it always passed even with no runs at all (a meaningless check).
    await expect(
      this.page.getByTestId('workflow-run-state').first(),
    ).toBeVisible({
      timeout: 60_000,
    });
  }

  /**
   * Poll the latest run's state until a terminal state (success/failed) and return it.
   * cm-cicada triggers an Airflow DAG run, so the state transitions queued→running→success.
   * The state (=IWorkflowRun.state) in the get-workflow-runs response is shown in the History table's State column.
   */
  async pollLatestRunState(
    timeoutMs = workflowData.runPollTimeoutMs,
  ): Promise<string> {
    const deadline = Date.now() + timeoutMs;
    const terminal = new RegExp(
      `^(${workflowData.terminalStates.join('|')})$`,
      'i',
    );
    // Just watch. Run Status refreshes itself every three seconds ("Auto-refreshing · 3s",
    // workflowRunViewerModel's useIntervalFn), so reloading the page to see the state change is
    // both unnecessary and destructive: each reload throws the screen away and redraws it, which is
    // the white flash that runs through the recording, and it lands back on the default tab.
    let state = '';
    while (Date.now() < deadline) {
      state = (await this.latestRunStateText()).trim().toLowerCase();
      if (terminal.test(state)) return state;
      // Each redraw returns the page to the top; put the graph back where it can be seen.
      await this.revealWholeRunGraph().catch(() => {});
      await this.page.waitForTimeout(3_000);
    }
    return state;
  }

  /** State cell text of the latest (first) run row */
  private async latestRunStateText(): Promise<string> {
    const stateCell = this.page.getByTestId('workflow-run-state');
    if ((await stateCell.count()) === 0) return '';
    return (await stateCell.first().textContent()) ?? '';
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 3-1) Software migration result screen (History → View SW)
  //
  // The "View SW" button on a run history row appears only when that run has a software migration task.
  // Pressing it shows per-software results (name·version·install type·status·error) in a table — this is
  // exactly *the screen where the user confirms* whether the migration happened.
  // ─────────────────────────────────────────────────────────────────────────

  private get viewSwButton(): Locator {
    return this.page.getByTestId('workflow-view-sw').first();
  }
  private get swOverlay(): Locator {
    return this.page.getByTestId('sw-migration-overlay');
  }
  private get swTable(): Locator {
    return this.page.getByTestId('sw-migration-table');
  }
  private get swError(): Locator {
    return this.page.getByTestId('sw-migration-error');
  }

  /**
   * Whether the "View SW" button is shown in the run history (= whether the console recognized an SW migration task).
   * A single, non-throwing visibility check — no reload loop. Callers that want a best-effort, time-bounded probe
   * pass a short timeout; the button being absent within that window is a valid answer (returns false).
   */
  /**
   * Close every open software migration result screen. It is a full-screen overlay that covers the
   * menu, and the View SW path leaves it open (the run-result path closes its own); two can end up
   * stacked. Closed from the top one down with its back button.
   */
  async closeSoftwareMigrationOverlays(): Promise<void> {
    // Count only the shown ones: a hidden copy of the overlay stays in the DOM after it is closed.
    const shown = this.page.locator(
      '[data-testid="sw-migration-overlay"]:visible',
    );
    for (let i = 0; i < 5; i += 1) {
      const count = await shown.count();
      if (count === 0) return;
      await humanClick(
        shown
          .nth(count - 1)
          .locator('.page-top button')
          .first(),
      );
      await expect(shown).toHaveCount(count - 1, { timeout: 15_000 });
    }
    await expect(shown).toHaveCount(0);
  }

  async hasSoftwareMigrationResult(timeoutMs = 30_000): Promise<boolean> {
    return this.viewSwButton
      .isVisible({ timeout: timeoutMs })
      .catch(() => false);
  }

  /**
   * Poll the run history until the "View SW" button appears, reloading between tries.
   *
   * ★ Why not a single wait: the front (WorkflowHistory.vue) detects SW-migration runs *client-side* — after the run
   *   table loads it fetches each run's task instances sequentially (Get-Task-Instances, with a 100ms gap per run) and
   *   only then flips runHasSwTask[runId], which is what gates the button (`v-if="runHasSwTask[...]"`). A plain 30s wait
   *   can elapse before that per-run fetch finishes, so we reload the History tab periodically to restart the detection
   *   and give it more chances. Non-throwing — returns whether the button ultimately showed.
   */
  async waitSoftwareMigrationButton(timeoutMs = 120_000): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      if (
        await this.viewSwButton.isVisible({ timeout: 8_000 }).catch(() => false)
      ) {
        return true;
      }
      if (Date.now() > deadline) return false;
      // Same reason as pollLatestRunState - the viewer keeps itself current.
      await this.page.waitForTimeout(3_000);
    }
  }

  /**
   * Open the software migration result screen from the run history.
   * Timeouts are parametrized so a best-effort (report-only) caller can keep the whole observation short.
   */
  async openSoftwareMigrationResult(
    overlayTimeoutMs = 20_000,
    contentTimeoutMs = 60_000,
  ): Promise<void> {
    await humanClick(this.viewSwButton);
    await expect(this.swOverlay).toBeVisible({ timeout: overlayTimeoutMs });
    // Either the table is drawn, or if it could not be fetched an error appears — one of the two must show.
    await expect(this.swTable.or(this.swError).first()).toBeVisible({
      timeout: contentTimeoutMs,
    });
  }

  /**
   * Wait with the result screen open until nothing is still installing.
   *
   * The screen re-reads by itself every few seconds while any package reads "ready" or
   * "installing", and shows "Auto-refreshing" while it does. When that label is gone the screen
   * has stopped waiting, which is the moment a person would read the result.
   */
  async waitSoftwareMigrationSettledOnScreen(timeoutMs: number): Promise<void> {
    await expect(
      this.page.getByTestId('sw-migration-auto-refresh'),
      '결과 화면이 설치 진행 중 표시를 끝내지 않았다',
    ).toBeHidden({ timeout: timeoutMs });
  }

  /** "Total Software" on the result screen — the count the reader is told */
  async softwareMigrationTotal(): Promise<number> {
    const text = await this.page
      .getByTestId('sw-migration-total-software')
      .innerText();
    return Number(text.trim());
  }

  /**
   * Read every row of the result table, page by page, as a person scrolling through it would.
   *
   * ★ The table shows 15 rows a page. Reading only the first page made 41 installed packages look
   *   like 15, and the rest looked "missing from the screen" (2026-11-30).
   */
  async readAllSoftwareMigrationRows(): Promise<
    { name: string; status: string; error: string }[]
  > {
    const pager = new TablePagination(this.page, this.swTable);
    const out: { name: string; status: string; error: string }[] = [];
    for (;;) {
      out.push(...(await this.readSoftwareMigrationRows()));
      if (!(await pager.next())) break;
    }
    return out;
  }

  /** The error text if the result screen showed an error (empty string if none) */
  async softwareMigrationErrorText(): Promise<string> {
    if (!(await this.swError.isVisible().catch(() => false))) return '';
    return ((await this.swError.textContent()) ?? '').trim();
  }

  /**
   * Read the rows of the result table — column order: No · Software · Version · Install Type · Status · NS · Infra · Node · Error
   * Take what the screen shows as-is and compare it against the API response (if they differ, the screen is lying).
   */
  async readSoftwareMigrationRows(): Promise<
    { name: string; status: string; error: string }[]
  > {
    const rows = this.swTable.locator('tbody tr');
    const out: { name: string; status: string; error: string }[] = [];
    for (let i = 0; i < (await rows.count()); i++) {
      const cells = (await rows.nth(i).locator('td').allInnerTexts()).map(t =>
        t.trim(),
      );
      if (cells.length < 5) continue;
      out.push({ name: cells[1], status: cells[4], error: cells[8] ?? '' });
    }
    return out;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 4) JSON viewer (Custom & View Workflow)
  // ─────────────────────────────────────────────────────────────────────────

  private get jsonViewer(): Locator {
    return this.page.getByTestId('workflow-json-viewer');
  }

  async expectJsonViewerVisible(): Promise<void> {
    await expect(this.jsonViewer).toBeVisible({ timeout: 15_000 });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 5) Workflow template list
  // ─────────────────────────────────────────────────────────────────────────

  async gotoTemplates(): Promise<void> {
    await openScreen(
      this.page,
      'workflowtemplates',
      WorkflowPage.templatesPath,
    );
    await expect(this.templateTable).toBeVisible({ timeout: 15_000 });
  }

  async templateCount(): Promise<number> {
    return this.rowsOf(this.templateTable).count();
  }

  async expectTemplateVisible(name: string): Promise<void> {
    await expect(this.rowByTextIn(this.templateTable, name)).toBeVisible({
      timeout: 15_000,
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 6) Task Component list (type/spec schema)
  // ─────────────────────────────────────────────────────────────────────────

  async gotoTaskComponents(): Promise<void> {
    await openScreen(
      this.page,
      'taskcomponents',
      WorkflowPage.taskComponentsPath,
    );
    await this.expectTaskComponentsLoaded();
  }

  async expectTaskComponentsLoaded(): Promise<void> {
    await expect(
      this.page.getByTestId('taskcomponent-page-header'),
    ).toBeVisible({ timeout: 15_000 });
    await expect(this.taskComponentTable).toBeVisible({ timeout: 15_000 });
  }

  async taskComponentCount(): Promise<number> {
    return this.rowsOf(this.taskComponentTable).count();
  }

  async expectTaskComponentVisible(name: string): Promise<void> {
    await expect(this.rowByTextIn(this.taskComponentTable, name)).toBeVisible({
      timeout: 15_000,
    });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 7) Workflow JSON viewer (cm-cicada type/spec — run_script base64 decode)
  // ─────────────────────────────────────────────────────────────────────────
  //
  // The console stores the script of a task whose task_component is `cicada_task_run_script` as base64,
  // and the JSON viewer decodes it into a human-readable form. As cm-cicada moved to the type/spec schema,
  // the location of that value shifted from `task.request_body` → `task.spec.request_body`.
  // If the viewer fails to read the new location, a base64 blob is exposed on screen as-is.

  /**
   * Select a workflow and press View JSON to open the viewer.
   *
   * Selecting a workflow opens Run Status, and View JSON lives there; the Details link the
   * test used to press was removed when Run Status became the entry point.
   */
  async openJsonViewer(name: string): Promise<void> {
    await this.revealWorkflow(name);
    await humanClick(this.rowByText(name));
    const link = this.page.getByTestId('workflow-viewer-view-json-btn').first();
    await expect(link).toBeVisible({ timeout: 15_000 });
    // Scroll it into view and press it. It used to be opened with a DOM-level click because the
    // detail panel can sit outside the viewport - but that skips the pointer entirely, and a
    // recording then shows the screen operating itself. Bringing it into view is what a person does.
    await link.scrollIntoViewIfNeeded();
    await humanClick(link);
    await expect(this.page.getByTestId('workflow-json-viewer')).toBeVisible({
      timeout: 15_000,
    });
  }

  /** The JSON text shown in the viewer */
  async jsonViewerText(): Promise<string> {
    return this.page.locator('body').innerText();
  }

  /**
   * Verify the script is shown decoded.
   * @param marker text contained in the original script (appears on screen once decoded)
   * @param base64Prefix the leading part of the encoded original (must not appear on screen if decoded)
   */
  async expectScriptDecoded(
    marker: string,
    base64Prefix: string,
  ): Promise<void> {
    const text = await this.jsonViewerText();
    expect(
      text,
      'run_script 내용이 디코드되어 보여야 한다(spec.request_body 경로)',
    ).toContain(marker);
    expect(text, 'base64 원본이 그대로 노출되면 안 된다').not.toContain(
      base64Prefix,
    );
  }

  /**
   * Open the editor for the workflow whose detail panel is showing.
   *
   * A workflow that uses something the designer cannot draw opens a confirm first, offering the JSON
   * view instead. We are editing on the canvas, so that would mean the workflow under test is the
   * wrong one — say so rather than quietly taking the other door.
   */
  async openEditorFromDetail(): Promise<void> {
    await humanClick(this.page.getByTestId('workflow-viewer-edit-btn'));
    const unsupported = this.page.getByTestId(
      'workflow-unsupported-edit-confirm',
    );
    if (await unsupported.isVisible({ timeout: 2_000 }).catch(() => false)) {
      throw new Error(
        '이 워크플로우는 디자이너로 열 수 없다고 나온다 — 캔버스 검증 대상이 아니다',
      );
    }
    await expect(this.designer).toBeVisible({ timeout: 20_000 });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Taking a value from a task that runs earlier
  //
  // A field can be filled from an earlier task's result instead of being typed
  // in. What is stored is a reference; the value arrives when the workflow runs.
  // Only tasks that run before the one being edited may be picked — the engine
  // accepts a reference to any task by name, so this is the console's job.
  // ─────────────────────────────────────────────────────────────────────────

  /** Where the body comes from: filled in field by field, or one earlier result. */
  get bodySourceFields(): Locator {
    return this.page.getByTestId('wf-body-source-fields');
  }

  /**
   * 앞선 태스크에서 가져오기.
   *
   * 이 하나가 곧 고르기 시작이다 — 고르면 캔버스가 밝아지고 목록 창이 함께 열린다.
   * 예전에는 "결과 전체" 라디오와 "가져오기" 버튼이 따로 있었으나 같은 일의 두 입구였다.
   */
  get bodySourceWhole(): Locator {
    return this.page.getByTestId('wf-body-source-whole');
  }

  get pickOnCanvas(): Locator {
    return this.bodySourceWhole;
  }

  /** The plain input for a body field, addressed by its schema path. */
  bodyParamInput(path: string): Locator {
    return this.page.getByTestId(`wf-field-body_params.${path}`);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Dragging a component out of the palette
  //
  // A workflow can also be built by hand — drag a component from the Toolbox onto the canvas. That
  // is a different path into the same editor from "make a workflow from a target model", and the
  // task that lands this way carries no values at all, so what the panel shows is decided entirely
  // by the component's schema.
  // ─────────────────────────────────────────────────────────────────────────

  /** One component in the Toolbox, by the name printed on it. */
  paletteItem(component: string): Locator {
    return this.page
      .locator('.sqd-toolbox-item, [class*="toolbox"] [class*="item"]')
      .filter({ hasText: component })
      .first();
  }

  /**
   * Drag a component from the palette onto the canvas.
   *
   * The library binds its own pointer handlers, so a synthesised drag event does not reach it —
   * the move has to be made with real pointer steps. Fewer than a few intermediate moves and the
   * library reads it as a click rather than a drag.
   */
  async dragFromPalette(component: string, dropOn?: string): Promise<void> {
    const item = this.paletteItem(component);
    await expect(item, `팔레트에 "${component}" 가 없다`).toBeVisible({
      timeout: 15_000,
    });
    const target = dropOn
      ? this.designer
          .locator('.sqd-step-task')
          .filter({ hasText: dropOn })
          .last()
      : this.designer.locator('.sqd-step-task').last();
    await expect(target).toBeVisible({ timeout: 15_000 });

    const from = await item.boundingBox();
    const to = await target.boundingBox();
    if (!from || !to)
      throw new Error('팔레트 항목이나 놓을 자리를 찾지 못했다');

    await this.page.mouse.move(
      from.x + from.width / 2,
      from.y + from.height / 2,
    );
    await this.page.mouse.down();
    for (let step = 1; step <= 12; step += 1) {
      await this.page.mouse.move(
        from.x + ((to.x + to.width / 2 - from.x) * step) / 12,
        from.y + ((to.y + to.height - from.y) * step) / 12,
        { steps: 2 },
      );
    }
    await this.page.mouse.up();
    await this.page.waitForTimeout(600);
  }

  /**
   * Drop a component from the palette onto an empty canvas.
   *
   * With no task yet there is nothing to drop beside, so the drop goes on the place the library
   * shows while something is being dragged (`.sqd-placeholder`). It only appears once a drag has
   * started, so it is looked up after the pointer is already moving.
   */
  async dropFromPaletteOnEmptyCanvas(component: string): Promise<void> {
    // The library listens for mousedown on the item itself (`.sqd-toolbox-item`); pressing the
    // list around it starts a text selection instead of a drag.
    const item = this.page
      .locator('.sqd-toolbox-item')
      .filter({ hasText: new RegExp(`^\\s*${component}\\s*$`) })
      .first();
    await item.scrollIntoViewIfNeeded();
    await expect(item, `팔레트에 "${component}" 가 없다`).toBeVisible({
      timeout: 15_000,
    });
    const from = await item.boundingBox();
    const area = await this.designer.boundingBox();
    if (!from || !area) throw new Error('팔레트 항목이나 캔버스를 찾지 못했다');

    await this.page.mouse.move(
      from.x + from.width / 2,
      from.y + from.height / 2,
    );
    await this.page.mouse.down();
    const midX = area.x + area.width / 2;
    const midY = area.y + area.height / 2;
    for (let step = 1; step <= 8; step += 1) {
      await this.page.mouse.move(
        from.x + ((midX - from.x) * step) / 8,
        from.y + ((midY - from.y) * step) / 8,
        { steps: 2 },
      );
    }
    const placeholder = this.designer.locator('.sqd-placeholder').first();
    await expect(
      placeholder,
      '끌기 중에 놓을 자리가 나타나지 않았다',
    ).toBeVisible({
      timeout: 5_000,
    });
    const to = await placeholder.boundingBox();
    if (!to) throw new Error('놓을 자리의 위치를 읽지 못했다');
    await this.page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
      steps: 6,
    });
    await this.page.mouse.up();
    await this.page.waitForTimeout(600);
  }

  /** Names written on the tasks currently on the canvas. */
  async canvasTaskNames(): Promise<string[]> {
    // The tasks are SVG, which has no innerText - read the text nodes.
    return this.designer
      .locator('.sqd-step-task')
      .evaluateAll(els => els.map(e => (e.textContent ?? '').trim()));
  }

  /** The error toast's text, once it shows. */
  async errorToastText(): Promise<string> {
    const toast = this.page
      .locator('.p-toast-alert .alert-contents.alert')
      .last();
    await expect(toast).toBeVisible({ timeout: 15_000 });
    return (await toast.innerText()).trim();
  }

  /** Start a new workflow from the list's Add. */
  async startNewWorkflowFromList(): Promise<void> {
    await humanClick(this.page.getByTestId('workflow-create'));
    await expect(this.designer).toBeVisible({ timeout: 20_000 });
  }

  /** Press Save and leave the editor open - for the cases that must not save. */
  async pressSave(): Promise<void> {
    await humanClick(this.designerSaveButton);
  }

  get designerRoot(): Locator {
    return this.designer;
  }

  get templateDropdown(): Locator {
    return this.designerTemplateDropdown;
  }

  /** Said in place of the button when nothing runs before this task. */
  get noEarlierTaskNote(): Locator {
    return this.page.getByTestId('wf-ref-none-available');
  }

  /** The value list. */
  get referencePicker(): Locator {
    return this.page.getByTestId('wf-ref-popover');
  }

  /** Button on a field that opens the value list for it. */
  referenceAdd(fieldPath: string): Locator {
    return this.page.getByTestId(`wf-field-ref-add-body_params.${fieldPath}`);
  }

  /** A field already filled from an earlier task. */
  referenceValue(fieldPath: string): Locator {
    return this.page.getByTestId(`wf-field-ref-body_params.${fieldPath}`);
  }

  referenceClear(fieldPath: string): Locator {
    return this.page.getByTestId(`wf-field-ref-clear-body_params.${fieldPath}`);
  }

  /** Tasks lit up on the canvas while a value is being chosen. */
  get pickableTasks(): Locator {
    return this.page.locator('.sqd-step-task.sqd-pick-allowed');
  }

  /**
   * Start choosing, then take the value from a task on the canvas.
   *
   * Pressing rather than dragging: both end in the same place, and a press is
   * what someone reaches for when dragging is awkward.
   */
  async pickTaskOnCanvas(taskName: string): Promise<void> {
    await humanClick(this.pickOnCanvas);
    await expect(this.pickableTasks.first()).toBeVisible({ timeout: 10_000 });
    const target = this.pickableTasks.filter({ hasText: taskName }).last();
    await humanClick(target);
    await expect(this.referencePicker).toBeVisible({ timeout: 10_000 });
  }

  /** Names of the tasks that can be picked right now. */
  async pickableTaskNames(): Promise<string[]> {
    return this.pickableTasks.evaluateAll(nodes =>
      nodes.map(node => node.getAttribute('data-pick-name') ?? ''),
    );
  }

  /** Narrow the value list. It searches across every earlier task at once. */
  async searchReferenceValue(term: string): Promise<void> {
    await this.page.getByTestId('wf-ref-search').fill(term);
  }

  /** Choose one value out of an earlier task's result. */
  async chooseReferenceValue(taskName: string, path: string): Promise<void> {
    await humanClick(this.page.getByTestId(`wf-ref-node-${taskName}-${path}`));
  }

  /** What will be stored once this is applied. */
  async referencePreview(): Promise<string> {
    return (await this.page.getByTestId('wf-ref-preview').innerText()).trim();
  }

  /** Whether the chosen value fits the field it is going into. */
  async referenceTypeCheck(): Promise<string> {
    return (await this.page.getByTestId('wf-ref-typecheck').innerText()).trim();
  }

  async applyReference(): Promise<void> {
    await humanClick(this.page.getByTestId('wf-ref-apply'));
    await expect(this.referencePicker).toBeHidden({ timeout: 10_000 });
  }

  async cancelReference(): Promise<void> {
    await humanClick(this.page.getByTestId('wf-ref-cancel'));
  }

  /** One earlier task's block inside the value list. */
  referenceSource(taskName: string): Locator {
    return this.page.getByTestId(`wf-ref-source-${taskName}`);
  }

  /** Said instead of values when a task does not describe what it returns. */
  referenceNoSchema(taskName: string): Locator {
    return this.page.getByTestId(`wf-ref-no-schema-${taskName}`);
  }

  /** Values still on screen after a search. */
  async visibleReferenceValueLabels(): Promise<string[]> {
    return this.referencePicker
      .locator('[data-testid^="wf-ref-node-"] .rp-name')
      .evaluateAll(nodes => nodes.map(node => node.textContent?.trim() ?? ''));
  }

  /**
   * Typing a reference in by hand, in the one-line form cm-cicada reads:
   * `task` for the whole result, `task.$.path` for one value of it.
   */
  async enterReferenceByHand(reference: string): Promise<void> {
    const box = this.page.getByTestId('wf-ref-manual-input');
    if (!(await box.isVisible())) {
      await humanClick(this.referencePicker.locator('.rp-manual > summary'));
    }
    await box.fill(reference);
  }

  /** The short note under the direct-entry box. */
  get referenceManualHelp(): Locator {
    return this.page.getByTestId('wf-ref-manual-help');
  }

  /** The "?" next to Body Parameters and the note it opens. */
  get bodyHelpToggle(): Locator {
    return this.page.getByTestId('wf-body-help-toggle');
  }

  get bodyHelp(): Locator {
    return this.page.getByTestId('wf-body-help');
  }

  /** What hovering the purple button on a field shows. */
  referenceAddHelp(field: string): Locator {
    return this.referenceAdd(field).locator('.btn-ref-help');
  }

  /** The whole body coming from one earlier task. */
  get wholeBodyReference(): Locator {
    return this.page.getByTestId('wf-ref-whole');
  }

  /** What that task will actually be sent. */
  get wholeBodyRows(): Locator {
    return this.page.locator('[data-testid^="wf-ref-whole-row-"]');
  }

  /** Note in the panel counting fields that point at a task running later. */
  get invalidReferenceSummary(): Locator {
    return this.page.getByTestId('wf-ref-invalid-summary');
  }

  /** A field marked red because it points at a task that does not run first. */
  invalidReferenceField(fieldPath: string): Locator {
    return this.page.getByTestId(
      `wf-field-ref-invalid-body_params.${fieldPath}`,
    );
  }

  /**
   * One line of the notice: which task, which field.
   *
   * The notice names the field as it sits in the body — no `body_params.` in front, unlike the field
   * itself on the panel, which is addressed by its place in the form.
   */
  brokenReferenceRow(taskName: string, fieldPath: string): Locator {
    return this.page.getByTestId(`wf-broken-ref-row-${taskName}-${fieldPath}`);
  }

  /** Shown when a workflow reads a task that does not run first. */
  get brokenReferenceNotice(): Locator {
    return this.page.getByTestId('wf-broken-ref-notice');
  }

  async dismissBrokenReferenceNotice(): Promise<void> {
    await humanClick(this.page.getByTestId('wf-broken-ref-close'));
    await expect(this.brokenReferenceNotice).toBeHidden({ timeout: 10_000 });
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Import / Export of a workflow as a JSON file
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Press Export in the open View JSON and save the download to `targetPath`.
   * Judged by the file the browser actually received, not by the button.
   */
  async exportJsonFromViewer(targetPath: string): Promise<string> {
    const viewer = this.page.getByTestId('workflow-json-viewer');
    const button = viewer.getByTestId('json-editor-export');
    await expect(button).toBeVisible({ timeout: 15_000 });
    const [download] = await Promise.all([
      this.page.waitForEvent('download', { timeout: 15_000 }),
      humanClick(button),
    ]);
    await download.saveAs(targetPath);
    return download.suggestedFilename();
  }

  /** Leave View JSON with Cancel. It covers the list, so buttons underneath cannot be pressed while it is open. */
  async closeJsonViewer(): Promise<void> {
    const cancel = this.page.getByTestId('workflow-json-viewer-cancel');
    await humanClick(cancel);
    await expect(this.page.getByTestId('workflow-json-viewer')).toBeHidden({
      timeout: 15_000,
    });
  }

  /** Press a button that opens the file picker and hand it `filePath`, as a person picking the file would. */
  private async pickFileWith(button: Locator, filePath: string): Promise<void> {
    await expect(button).toBeVisible({ timeout: 15_000 });
    const [chooser] = await Promise.all([
      this.page.waitForEvent('filechooser', { timeout: 15_000 }),
      humanClick(button),
    ]);
    await chooser.setFiles(filePath);
  }

  /** Import on the workflow list. */
  async importFromList(filePath: string): Promise<void> {
    await this.pickFileWith(this.page.getByTestId('workflow-import'), filePath);
  }

  /** Import inside the workflow editor. */
  async importInEditor(filePath: string): Promise<void> {
    await this.pickFileWith(
      this.page.getByTestId('workflow-editor-import'),
      filePath,
    );
  }

  get listImportProblem(): Locator {
    return this.page.getByTestId('workflow-import-problem');
  }

  /** The "replace the canvas?" question. The modal wrapper's testid is not a visible element, so judge by its body. */
  get importConfirmBody(): Locator {
    return this.page.getByTestId('workflow-editor-import-confirm-body');
  }

  async answerImportConfirm(replace: boolean): Promise<void> {
    await expect(this.importConfirmBody).toBeVisible({ timeout: 10_000 });
    const modal = this.page
      .locator('.p-button-modal')
      .filter({ has: this.importConfirmBody });
    // PButtonModal's own footer buttons.
    const button = modal.locator(
      replace ? '.confirm-button' : '.cancel-button',
    );
    await humanClick(button);
    await expect(this.importConfirmBody).toBeHidden({ timeout: 10_000 });
  }
}
