import { Page, expect, Locator } from '@playwright/test';
import { TablePagination } from '../support/pagination';
import { humanClick, humanFill } from '../support/humanize';
import { openScreen } from '../support/navigate';

/**
 * WorkloadPage — Page Object for the workload operations screen (infra MCI + node VM + load test).
 *
 * ★ The scenarios (.feature) only carry the *intent*, such as "look up the infra / run a load test",
 *   while the screen location (URL) and elements (selectors) are gathered in this single file.
 *   → When the screen changes, only this file is edited and the Korean scenarios stay as they are.
 *
 * ★ Currency update (feat-bf-deps-001):
 *   - MCI (infra) lookup goes through cm-beetle — list operationId `ListInfra`, detail `cm-beetle/GetInfra`.
 *   - Deletion is `DeleteInfra`. The identifier keys are `infraId`/`nodeId` (not the old mciId/vmId).
 *   - Load testing is cm-ant — `Runloadtest`, `Getlastloadtestexecutionstate`,
 *     `Getlastloadtestresult`, `Getlastloadtestmetrics`, scenario catalog `*LoadTestScenarioCatalog*`.
 *
 * Prefer data-testid, and where it is not yet assigned (BAR-880) fall back to the actual .vue markup (placeholder/role/text).
 */
export class WorkloadPage {
  /** ★ Screen location (URL) — routing: /main → workload-operations → mci-wls */
  static readonly mciPath = '/main/workload-operations/mci-wls';

  constructor(private readonly page: Page) {}

  // ─────────────────────────────────────────────────────────────
  // Navigation
  // ─────────────────────────────────────────────────────────────

  /**
   * Navigate to the infra (MCI) workload screen.
   *
   * One click, like every other list: Infra Workloads sits directly under the Workload Operations
   * category in the sidebar (api/conf/menu.yaml).
   */
  async gotoMci(): Promise<void> {
    await openScreen(this.page, 'mciwls', WorkloadPage.mciPath);
    await expect(this.mciTable).toBeVisible({ timeout: 15_000 });
  }

  // ─────────────────────────────────────────────────────────────
  // MCI (infra) list — ListInfra (via cm-beetle)
  // ─────────────────────────────────────────────────────────────

  /** Infra list table (p-toolbox-table) */
  private get mciTable(): Locator {
    return this.page.getByTestId('mci-list-table');
  }

  /**
   * Target an infra row by the identifier the list carries on it.
   *
   * Only the identifier - no falling back to the visible name. A fallback would keep this passing
   * when the identifier stops being rendered, which is the moment we most need to be told.
   */
  mciRow(infraId: string): Locator {
    return this.page
      .locator(
        `tr:has([data-infra-id="${infraId}"]), tr:has([data-infra-uid="${infraId}"])`,
      )
      .first();
  }

  /** List loading complete (spinner gone, table shown) */
  async expectMciListLoaded(): Promise<void> {
    await expect(this.mciTable).toBeVisible({ timeout: 20_000 });
  }

  /** Verify a given infra appears in the list. Workflow run → DAG → cm-beetle migration
   *  takes time to create the MCI in tumblebug, and since the list does not auto-refetch,
   *  an MCI created after the list loads will not show up just by waiting. Periodically
   *  refresh the page and keep checking until the row appears (up to ~10 min for provisioning delay). */
  async expectMciVisible(infraName: string): Promise<void> {
    const deadline = Date.now() + 600_000;
    for (;;) {
      if (
        await this.mciRow(infraName)
          .isVisible()
          .catch(() => false)
      )
        return;
      if (Date.now() > deadline) break;
      await this.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await this.expectMciListLoaded().catch(() => {});
      await this.page.waitForTimeout(10_000);
    }
    await expect(this.mciRow(infraName)).toBeVisible({ timeout: 20_000 });
  }

  /**
   * How many infras the list is showing.
   *
   * Counted by the row's select cell — there is exactly one per infra, and an empty-state row
   * carries none, so a list with nothing in it reads as 0 rather than 1.
   */
  async mciRowCount(): Promise<number> {
    await this.expectMciListLoaded();
    return this.mciTable.locator('td.select-checkbox').count();
  }

  /** Select an infra row (checkbox) — selecting it enables the detail/server tabs. Limited to the single checkbox in the row. */
  async selectMci(infraName: string): Promise<void> {
    // Selecting is a toggle, so pressing an already-selected row *deselects* it - and the detail
    // panel goes with it.
    //
    // ★ This used to be hidden. Every step began by navigating to the list again, which threw the
    //   selection away, so a second `selectMci` always started from nothing. Now that navigating to
    //   the screen you are already on does nothing, the selection survives between steps and the
    //   second press was turning it off. Nobody clicks a row they have already chosen.
    if (await this.isMciSelected(infraName)) return;

    await humanClick(
      this.mciRow(infraName)
        .locator('td.select-checkbox .p-checkbox, input[type="checkbox"]')
        .first(),
    );
  }

  /**
   * Choose this infra and nothing else, so its detail opens.
   *
   * `selectMci` adds to the selection (a bulk delete relies on that), and the list keeps what was
   * chosen while you stay on the screen. Choosing a second infra after a first one leaves both
   * ticked, and with two chosen the detail panel shows nothing - the Server tab is not there to
   * press (2026-12-15, the second load test). Other rows are cleared first. mirinae marks a chosen
   * row with `tr-selected`, not `selected`.
   */
  async selectOnlyMci(infraName: string): Promise<void> {
    const others = this.page.locator(
      `tr.tr-selected:not(:has([data-infra-id="${infraName}"])):not(:has([data-infra-uid="${infraName}"]))`,
    );
    for (let n = await others.count(); n > 0; n = await others.count()) {
      await humanClick(
        others
          .first()
          .locator('td.select-checkbox .p-checkbox, input[type="checkbox"]')
          .first(),
      );
      await expect(others).toHaveCount(n - 1, { timeout: 5_000 });
    }
    await this.selectMci(infraName);
  }

  /**
   * Is this row already chosen?
   *
   * mirinae does not put the state on a standard input - the row carries a `selected` class
   * (DESIGN-MIRINAE §1.5), so that is what is read rather than `isChecked()`.
   */
  private async isMciSelected(infraName: string): Promise<boolean> {
    const cls = await this.mciRow(infraName)
      .first()
      .getAttribute('class')
      .catch(() => null);
    return (cls ?? '').includes('selected');
  }

  // ─────────────────────────────────────────────────────────────
  // MCI detail — cm-beetle/GetInfra
  // ─────────────────────────────────────────────────────────────

  // MciPage now carries per-tab e2e markers (mci-tab-detail / mci-tab-server) inside the mirinae
  // PTab tab via its `extra` slot. mirinae renders each tab as a <li role="tab">, so we click the
  // tab element that *contains* our marker (getByRole('tab') filtered by the testid), and keep the
  // role/name match as a fallback for older builds without the marker.
  private get detailTab(): Locator {
    return this.page
      .getByRole('tab')
      .filter({ has: this.page.getByTestId('mci-tab-detail') })
      .or(this.page.getByRole('tab', { name: /detail/i }))
      .first();
  }
  private get serverTab(): Locator {
    return this.page
      .getByRole('tab')
      .filter({ has: this.page.getByTestId('mci-tab-server') })
      .or(this.page.getByRole('tab', { name: /server/i }))
      .first();
  }
  private get mciDetailTable(): Locator {
    return this.page.getByTestId('mci-detail-table');
  }

  /** Open the detail tab and verify the detail info table */
  async openDetailTab(): Promise<void> {
    await humanClick(this.detailTab);
    await expect(this.mciDetailTable).toBeVisible({ timeout: 15_000 });
  }

  /** Open the server (node) tab */
  async openServerTab(): Promise<void> {
    await humanClick(this.serverTab);
  }

  // ─────────────────────────────────────────────────────────────
  // Node (VM) list — keyed by nodeId from the MCI detail response
  // ─────────────────────────────────────────────────────────────

  /** Node (VM) card (p-select-card, card text = node name) */
  nodeCard(nodeName: string): Locator {
    return this.page
      .getByTestId(`vm-card-${nodeName}`)
      .or(this.page.locator('.vmList-card', { hasText: nodeName }));
  }

  /** A node card in the server list (any name) — nodes created by migration have generated names (vm-...), so the name is unknown. */
  private get anyNodeCard(): Locator {
    return this.page.locator('.vmList-card');
  }

  /**
   * Verify a node appears in the server list. Since cm-beetle/tumblebug generates the
   * migration-created node name (vm-...), it cannot be known in advance, so if the card
   * with the given name is not present we verify by "a node card exists".
   */
  async expectNodeVisible(nodeName: string): Promise<void> {
    await expect(
      this.nodeCard(nodeName).or(this.anyNodeCard).first(),
    ).toBeVisible({
      timeout: 20_000,
    });
  }

  /**
   * Select a node by clicking its card.
   *
   * ★ This used to click `nodeCard(name).or(anyNodeCard).first()`. A union picks the first match in
   *   page order, so it clicked the first card even when the named one was there - with five servers
   *   the load test went to the wrong machine (2026-12-15). A named card is now required; only an
   *   empty name, from callers that cannot know the generated name, takes the first card.
   */
  async selectNode(nodeName: string): Promise<void> {
    if (!nodeName) {
      await humanClick(this.anyNodeCard.first());
      return;
    }
    const card = this.nodeCard(nodeName).first();
    await expect(card, `서버 카드 ${nodeName} 이 목록에 없다`).toBeVisible({
      timeout: 20_000,
    });
    await humanClick(card);
  }

  // ─────────────────────────────────────────────────────────────
  // Deletion — DeleteInfra (@costly / destructive)
  // ─────────────────────────────────────────────────────────────

  private get actionDropdown(): Locator {
    return this.page.getByTestId('mci-action-dropdown');
  }
  /**
   * The Delete item in the action dropdown.
   *
   * mirinae PSelectDropdown renders the menu as `.p-context-menu-item` spans but **does not add a role attribute.**
   * So getByRole('menuitem') does not match it, and searching the whole page for the 'Delete' text catches
   * several nested spans, causing a strict-mode violation.
   *
   * So we *narrow the scope to the dropdown that has the testid* and grab it by the design system's item class.
   * (The 'Delete' label comes from our own actionMenus array, so it is independent of on-screen wording changes.)
   */
  /**
   * The delete button in the table toolbar.
   *
   * It used to be an item in the action dropdown; it now sits beside refresh, where every other
   * list in the console keeps it. The toolbar has no slot for that spot, so the button is mounted
   * into it at runtime — the testid travels with it, which is what this holds on to.
   */
  private get deleteToolbarButton(): Locator {
    return this.page.getByTestId('mci-delete-action');
  }
  private get deleteModal(): Locator {
    return this.page.getByTestId('mci-delete-modal');
  }
  private get deleteConfirmInput(): Locator {
    return this.deleteModal
      .locator(
        'input[data-testid="mci-delete-confirm-keyword"], textarea[data-testid="mci-delete-confirm-keyword"]',
      )
      .or(this.deleteModal.getByRole('textbox'))
      .or(this.deleteModal.locator('input').last());
  }
  /**
   * The confirm (Delete) button of the delete modal.
   *
   * With BAR-1444 the modal became a 3-stage async flow (confirm/progress/error) and renders its footer as a custom slot.
   * Each button carries a testid, so we grab it by that (the previous default `.confirm-button` button no longer exists).
   */
  private get deleteConfirmButton(): Locator {
    return this.page.getByTestId('wl-delete-confirm');
  }
  /** The close button of the progress/error stages. */
  private get deleteCloseButton(): Locator {
    return this.page.getByTestId('wl-delete-close');
  }
  /** The retry button of the error stage (returns to the selection screen). */
  private get deleteRetryButton(): Locator {
    return this.page.getByTestId('wl-delete-retry');
  }
  /** The force-delete button of the error stage. */
  private get deleteForceEnterButton(): Locator {
    return this.page.getByTestId('wl-delete-force-enter');
  }
  /** The progress-stage container (deletion in progress). */
  private get deleteProgress(): Locator {
    return this.page.getByTestId('mci-delete-progress');
  }
  /** The error-stage container (a prior deletion failed). */
  private get deleteErrorDialog(): Locator {
    return this.page.getByTestId('mci-delete-error');
  }
  /** The delete-status cell of a list row (in progress/error). */
  private mciRowDeleteStatus(): Locator {
    return this.page.getByTestId('wl-row-delete-status');
  }

  /**
   * Open the delete modal via action dropdown → Delete.
   *
   * Whether the modal opened is judged by an *actually visible element* (the confirm-keyword input).
   * The `mci-delete-modal` testid is on the PButtonModal wrapper, so it is not caught as a visible element
   * (this is the same trap already hit with the load-config modal and the model save form, so we handle it the same way).
   */
  async openDeleteModal(): Promise<void> {
    await this.triggerDeleteMenu();
    await expect(this.deleteConfirmInput.first()).toBeVisible({
      timeout: 15_000,
    });
  }

  /**
   * Types the confirm phrase and presses Delete — and stops there.
   *
   * Kept apart from `confirmDelete` because that one goes on to close the progress dialog, which
   * makes it unusable for anything that wants to *look* at the dialog. A step that asked for the
   * progress screen and then asserted it was showing could never pass: it had already been
   * closed on the way (three scenarios were red on that alone).
   *
   * The phrase is whatever the dialog is asking for — one target's name, several names, or a
   * phrase carrying the count — so it is passed in rather than assumed (BAR-1717).
   */
  async sendDelete(
    keyword: string,
    method: 'normal' | 'force' = 'normal',
  ): Promise<void> {
    if (method === 'force') {
      const forceRadio = this.deleteModal.getByTestId(
        'mci-delete-method-force',
      );
      await humanClick(forceRadio);
    }
    await humanFill(this.deleteConfirmInput.first(), keyword);
    await humanClick(this.deleteConfirmButton.first());
  }

  /**
   * Confirm deletion — after choosing the deletion method (normal/force), type the infra name as the confirm keyword and confirm.
   * (For a single selection, the confirm keyword = the infra name.)
   */
  /**
   * Watch the list until the infrastructure is gone.
   *
   * The list follows a delete on its own: while a workload on screen is being deleted it reads the
   * list again every 10 seconds (MciList model, `followDeletes`, since 2026-08-04), so the row
   * changes state and leaves without anyone pressing refresh. This used to press refresh every
   * 8 seconds, from before the list did that - in a recording it was a pointer clicking the same
   * icon over and over for no visible reason. Now it only watches, as a person would.
   *
   * If the row never leaves, that is the screen failing to follow the delete - reported as a
   * failure here rather than covered by a refresh (docs/08 C-1-1).
   */
  async waitUntilMciGone(
    infraName: string,
    timeoutMs = 20 * 60_000,
  ): Promise<void> {
    await expect(
      this.mciRow(infraName),
      `"${infraName}" 인프라가 삭제되지 않았다 — 목록에 여전히 남아 있다`,
    ).toBeHidden({ timeout: timeoutMs });
  }

  async confirmDelete(
    infraName: string,
    method: 'normal' | 'force' = 'normal',
    holdMs = 1_500,
  ): Promise<void> {
    await this.sendDelete(infraName, method);

    // Close the progress dialog once it appears.
    //
    // Deleting cloud resources takes minutes and the dialog stays up for the whole of it, over the
    // screen. Anything after this - selecting the other infrastructure, moving to another screen -
    // is blocked while it is open, which is how the cleanup segment failed: it went to delete the
    // second infrastructure and could not reach the menu.
    //
    // The dialog says so itself: closing it does not stop the delete, and the list carries the
    // state in its Delete Status column. So this is what a person does here too.
    await expect(this.deleteProgress).toBeVisible({ timeout: 30_000 });
    // Wait out the hold the dialog puts on Close (BAR-1717).
    await this.waitDeleteCloseReleased();

    // Then let it be seen before closing it.
    //
    // The dialog is where a person learns that deleting keeps going after the dialog is gone - and
    // the recording used to close it the instant it appeared, so nobody could read it. `hold` is
    // longer on the last delete of a run, where there is nothing after it to watch.
    await this.page.waitForTimeout(holdMs);

    await humanClick(this.deleteCloseButton.first());
    await expect(this.deleteProgress).toBeHidden({ timeout: 15_000 });
  }

  /**
   * Waits out the hold the dialog puts on Close right after a request goes out (BAR-1717).
   *
   * The dialog stays put for a few seconds so the request has time to be written down before
   * anyone can walk away from it. Clicking through that hold does nothing — and mirinae marks a
   * held button with a class rather than the standard `disabled` attribute, so `isEnabled()`
   * answers "yes" the whole time (DESIGN-MIRINAE §1.6). The class is what has to be read.
   */
  private async waitDeleteCloseReleased(timeoutMs = 20_000): Promise<void> {
    await expect
      .poll(
        async () => {
          const button = this.deleteCloseButton.first();
          if ((await button.count()) === 0) return true; // already gone
          return button.evaluate(
            el => !el.className.split(/\s+/).includes('disabled'),
          );
        },
        {
          timeout: timeoutMs,
          message: 'the delete dialog never released its Close button',
        },
      )
      .toBe(true);
  }

  /**
   * Verify that the delete modal closes on its own.
   *
   * ★ This observes the *screen behavior*, which is separate from whether the resource was actually deleted.
   *   After the confirm button is pressed, the delete modal holds one request synchronously and waits. Deleting
   *   an infra actually removes cloud resources, which takes several minutes, and the modal stays open the whole time.
   *   On failure it does not close the modal either.
   *
   *   A failure here **is a screen defect, not a wrong test.** We do not soften the assertion; we surface it as is.
   *   Whether the resource was actually deleted is checked separately by expectInfraGone() below — even if the screen
   *   does not close, the resource may have been removed.
   *
   * @returns true if it closed. false if it never closed (the caller records it as a defect).
   */
  async deleteModalClosed(timeoutMs = 3 * 60_000): Promise<boolean> {
    return this.deleteConfirmInput
      .first()
      .isHidden({ timeout: timeoutMs })
      .catch(() => false);
  }

  // ── BAR-1444 async delete flow ──────────────────────────────────────────────

  /** After pressing delete, whether the modal switched to "deletion in progress" (progress). */
  async expectDeleteInProgress(): Promise<void> {
    await expect(this.deleteProgress).toBeVisible({ timeout: 15_000 });
  }

  /** [Close] on the progress/error stage. Return to the list and look at the delete-status column. */
  async closeDeleteModal(): Promise<void> {
    await this.waitDeleteCloseReleased();
    await humanClick(this.deleteCloseButton);
  }

  // ── Deleting a mixed selection (BAR-1717) ──────────────────────────────

  /** Selects several rows at once, in the order given. */
  async selectMcis(infraNames: string[]): Promise<void> {
    for (const name of infraNames) {
      await this.selectMci(name);
    }
  }

  // ── Sending several at once (BAR-1719) ───────────────────────────────

  /** The notice shown before a large selection is sent. */
  async expectSubmitNotice(): Promise<void> {
    await expect(this.page.getByTestId('mci-delete-notice')).toBeVisible({
      timeout: 15_000,
    });
  }

  /** [Cancel] on the notice — nothing has been sent at this point. */
  async cancelFromNotice(): Promise<void> {
    await humanClick(this.page.getByTestId('wl-delete-notice-cancel'));
    await expect(this.page.getByTestId('mci-delete-notice')).toBeHidden({
      timeout: 10_000,
    });
  }

  /** [Continue] on the notice. */
  async continueFromNotice(): Promise<void> {
    await humanClick(this.page.getByTestId('wl-delete-notice-continue'));
  }

  /**
   * The submitting step, where the requests are going out one at a time.
   *
   * Short-lived by design — a couple of targets take a few seconds — so this is checked as soon
   * as the request is sent rather than after anything else.
   */
  async expectDispatchStep(): Promise<void> {
    await expect(this.page.getByTestId('mci-delete-dispatch')).toBeVisible({
      timeout: 15_000,
    });
  }

  /**
   * Whether the screen says a request is waiting to go out again.
   *
   * Being turned away is not a failure, and a pause with nothing on screen is the same thing
   * to look at as one that has stopped — so the wait is what is checked, by its own marker
   * rather than by the wording, which is free to change.
   */
  async expectRetryNotice(): Promise<void> {
    await expect(this.page.getByTestId('mci-delete-retry-notice')).toBeVisible({
      timeout: 15_000,
    });
  }

  /** Which attempt the screen says it is on, as shown ("Retry 1/3"). */
  async expectRetryCount(attempt: number, maxRetries: number): Promise<void> {
    await expect(this.page.getByTestId('mci-delete-retry-count')).toHaveText(
      `Retry ${attempt}/${maxRetries}`,
      { timeout: 15_000 },
    );
  }

  /**
   * Whether the *list* says its lookup is waiting to go out again.
   *
   * Checked in its own right rather than through the dialog's marker: the wait belongs to the
   * loading state here — it is drawn inside the spinner, not beside it — and putting it there
   * is the point. A notice next to a screen that is still working reads as though it had
   * stopped.
   */
  async expectListRetryNotice(): Promise<void> {
    await expect(this.page.getByTestId('mci-list-retry-notice')).toBeVisible({
      timeout: 15_000,
    });
  }

  /** Which attempt the list says it is on, as shown ("Retry 1/3"). */
  async expectListRetryCount(
    attempt: number,
    maxRetries: number,
  ): Promise<void> {
    await expect(this.page.getByTestId('mci-list-retry-count')).toHaveText(
      `Retry ${attempt}/${maxRetries}`,
      { timeout: 15_000 },
    );
  }

  /**
   * Whether the seconds left actually move.
   *
   * A number that never changes is the same thing to look at as a screen that has stopped, so
   * what is checked is that it *counts* — read once, then read again and expect it lower. A
   * frozen counter passes any check that only looks at it once.
   */
  async expectRetrySecondsCountingDown(testId: string): Promise<void> {
    const seconds = this.page.getByTestId(testId);
    await expect(seconds).toBeVisible({ timeout: 15_000 });
    const first = Number(await seconds.innerText());
    expect(first).toBeGreaterThan(1);
    await expect
      .poll(async () => Number(await seconds.innerText()), { timeout: 10_000 })
      .toBeLessThan(first);
  }

  /** Whether the dialog opened at the confirm step (rather than jumping to progress). */
  async expectDeleteConfirmStep(): Promise<void> {
    await expect(this.page.getByTestId('mci-delete-confirm')).toBeVisible({
      timeout: 15_000,
    });
  }

  /** Whether the confirm step says the given infra is being left out of this request. */
  async expectDeleteExcluded(infraName: string): Promise<void> {
    await expect(
      this.page.getByTestId('mci-delete-excluded-notice'),
    ).toBeVisible({ timeout: 10_000 });
    await expect(
      this.page
        .getByTestId('mci-delete-target-inflight')
        .filter({ hasText: infraName })
        .first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  /** How many workloads the confirm step says this request covers. */
  async expectDeleteTargetCount(count: number): Promise<void> {
    const noun = count === 1 ? '1 workload' : `${count} workloads`;
    await expect(this.page.getByTestId('mci-delete-target-count')).toHaveText(
      new RegExp(`${noun}\\s+will be deleted`),
      { timeout: 10_000 },
    );
  }

  /**
   * The delete status of one named row.
   *
   * The unqualified check looks for the state anywhere in the column, which cannot tell one row
   * from another — and a mixed selection is precisely a case where one row is already in that
   * state before the request under test goes out.
   */
  async expectRowDeleteStatusOf(
    infraName: string,
    text: '진행 중' | '에러',
  ): Promise<void> {
    const onScreen = text === '진행 중' ? /In progress/i : /Failed/i;
    await expect(
      this.mciRow(infraName)
        .getByTestId('wl-row-delete-status')
        .filter({ hasText: onScreen })
        .first(),
    ).toBeVisible({ timeout: 30_000 });
  }

  /** Whether it opened at the error stage (a prior deletion failed). */
  async expectDeleteErrorDialog(): Promise<void> {
    await expect(this.deleteErrorDialog).toBeVisible({ timeout: 15_000 });
  }

  /** [Retry] on the error stage — returns to the selection screen. */
  async retryDelete(): Promise<void> {
    await humanClick(this.deleteRetryButton);
    await expect(this.deleteConfirmInput.first()).toBeVisible({
      timeout: 10_000,
    });
  }

  /** [Force delete] on the error stage. */
  async forceDeleteFromError(): Promise<void> {
    await humanClick(this.deleteForceEnterButton);
  }

  /**
   * Whether the modal is blocking the background — judged by *whether it can actually be clicked*.
   *
   * You cannot tell from element visibility alone. Even when a modal overlay is covering it, the background
   * element remains in the DOM and is "visible". You have to attempt a click and see whether it is blocked.
   */
  async expectBackgroundBlocked(): Promise<void> {
    const menuItem = this.page
      .getByRole('link', { name: /source services/i })
      .or(this.page.getByText('Source Services', { exact: true }))
      .first();
    const clickable = await menuItem
      .click({ trial: true, timeout: 3_000 })
      .then(() => true)
      .catch(() => false);
    expect(
      clickable,
      'The modal is open but the background menu is clickable — the modal is failing to block the background.',
    ).toBeFalsy();
  }

  /**
   * Whether the screen is operable — i.e. no leftover overlay is swallowing clicks.
   *
   * ★ The real risk is when the modal is gone but only the overlay remains. The screen looks fine but nothing
   *   is clickable, so the user perceives it as frozen. This is caught neither by eye nor by element existence,
   *   so we actually click an operable element in the list.
   */
  async expectScreenInteractive(): Promise<void> {
    await expect(this.mciTable).toBeVisible({ timeout: 15_000 });
    const clickable = await this.actionDropdown
      .click({ trial: true, timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    expect(
      clickable,
      'The list is visible but interaction is blocked — a leftover overlay has locked the screen.',
    ).toBeTruthy();
  }

  /**
   * Press the toolbar's delete button without waiting for the confirm input — if the target is
   * already being deleted, the dialog opens on the progress step and there is no input to wait for.
   *
   * ★ The button does nothing while no row is selected, so pressing it would leave no dialog and
   *   "the dialog did not appear" would be blamed on the product. The selection is checked here
   *   instead, and a cleared one is reported as what it is.
   */
  async triggerDeleteMenu(): Promise<void> {
    await expect(this.deleteToolbarButton).toBeVisible({ timeout: 15_000 });
    // mirinae marks a selected row with `tr-selected` (PDataTable) — a checkbox is not a real
    // input here, so `isChecked()` would answer false either way (DESIGN-MIRINAE §1.5).
    const selected = await this.mciTable.locator('tr.tr-selected').count();
    expect(
      selected,
      'nothing is selected — the delete button does nothing (select the rows again first)',
    ).toBeGreaterThan(0);
    await humanClick(this.deleteToolbarButton);
  }

  /**
   * Select the row again and open the delete menu.
   *
   * Closing the modal re-renders the list and **clears the selection.** So when attempting deletion a second time —
   * such as "try to delete an in-progress target again" — you must select again first.
   */
  async reselectAndTriggerDelete(infraName: string): Promise<void> {
    await this.selectMci(infraName);
    await this.page.waitForTimeout(500);
    await this.triggerDeleteMenu();
  }

  /**
   * "Already in progress" — trying to delete a target whose deletion is in progress does not start a new modal;
   * it opens at the progress stage and shows an informational banner.
   */
  async expectDeleteAlreadyInProgress(): Promise<void> {
    await expect(this.deleteProgress).toBeVisible({ timeout: 15_000 });
    await expect(
      this.page.getByText('이미 처리 중인 삭제가 있습니다').first(),
    ).toBeVisible({ timeout: 10_000 });
  }

  /**
   * Revisit the list to verify the infra *actually* disappeared.
   * The list does not auto-refresh, so we refresh and look. This is the real result of the deletion.
   *
   * ★ Always scan *every page*. The list is chunked at 15 rows, so judging "it's gone" from page 1 alone
   *   misjudges an infra that is alive on a later page as deleted. That has actually passed before, and EC2
   *   instances kept running the whole time. A delete confirmation must mean *the resource is truly gone*.
   */
  async expectInfraGone(
    infraName: string,
    timeoutMs = 12 * 60_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      await this.gotoMci().catch(() => {});
      await this.expectMciListLoaded().catch(() => {});
      const pager = new TablePagination(this.page, this.mciTable);
      if (await pager.isRowAbsent(this.mciRow(infraName))) return;
      expect(
        Date.now() < deadline,
        `The "${infraName}" infra was never deleted (it is still in the list).`,
      ).toBeTruthy();
      await this.page.waitForTimeout(20_000);
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Load test — Evaluate Perf tab of the node detail + Load Config modal (@costly)
  // ─────────────────────────────────────────────────────────────

  private get evaluatePerfTab(): Locator {
    // ★ Scope to the node-detail tab strip (mirinae PButtonTab renders the tabs as
    //   `.p-button-tab .button-group button`). A bare getByRole('button', {name:/evaluate perf/i})
    //   also matches the *disabled placeholder* button of the same name on MciPage's Detail tab
    //   (MciPage.vue:70-78), which would either wrong-match or trip strict mode. PButtonTab renders
    //   its tabs from a prop with no slot, so a data-testid cannot be attached to the tab button
    //   without modifying mirinae; scoping to the tab strip disambiguates it cleanly instead.
    return this.page
      .getByTestId('vm-tab-evaluatePerf')
      .or(
        this.page
          .locator('.p-button-tab .button-group button')
          .filter({ hasText: /evaluate perf/i }),
      )
      .first();
  }
  private get loadConfigButton(): Locator {
    // Prefer the "Load Config" button (text button) on the node detail's default tab (Information); the Evaluate Perf tab button (testid) is also allowed.
    return this.page
      .getByRole('button', { name: /load config/i })
      .or(this.page.getByTestId('vm-load-config-open'))
      .first();
  }
  private get loadConfigModal(): Locator {
    return this.page.getByTestId('load-config-modal');
  }
  private get scenarioTemplatesButton(): Locator {
    return this.page.getByTestId('vm-scenario-templates-open');
  }

  /** Open the Evaluate Perf (load test) tab from the node detail */
  async openEvaluatePerfTab(): Promise<void> {
    await humanClick(this.evaluatePerfTab);
  }

  /** The confirm (Confirm/Run) button of the load-config modal — PButtonModal's default confirm button (.confirm-button) */
  private get loadConfigConfirmButton(): Locator {
    return this.page.locator('.p-button-modal .confirm-button');
  }

  /** Open the Load Config modal. The PButtonModal wrapper testid is not caught as a visible element, so verify via the first input field. */
  async openLoadConfig(): Promise<void> {
    await humanClick(this.loadConfigButton);
    await expect(
      this.page.locator(
        'input[data-testid="load-config-scenario-name"], textarea[data-testid="load-config-scenario-name"]',
      ),
    ).toBeVisible({ timeout: 15_000 });
  }

  /** Enter the load settings — to protect against cost, only fill light values (vu/duration, etc.) */
  async fillLoadConfig(cfg: {
    scenarioName: string;
    targetHost: string;
    port: string;
    path: string;
    virtualUsers: string;
    duration: string;
    rampUpTime: string;
    rampUpSteps: string;
  }): Promise<void> {
    const m = this.loadConfigModal;

    // ★ Use only testid — no placeholder fallback.
    //   We used to add a fallback like `.or(getByPlaceholder('Time'))`, but 'Time' matched both the "Time" and
    //   "Test Run Time" inputs, dying with a strict-mode violation. On-screen wording can change at any time, so
    //   we do not rely on it. All the needed testids are already assigned in the screen source.
    const field = (testid: string): Locator =>
      m.locator(
        `input[data-testid="${testid}"], textarea[data-testid="${testid}"]`,
      );

    await humanFill(field('load-config-scenario-name'), cfg.scenarioName);

    // The target host is auto-filled with the selected node's IP. If an auto value is present we do not overwrite it,
    // and only fill it as a fallback when it is empty.
    const targetHost = field('load-config-target-host');
    const autoHost = await targetHost.inputValue().catch(() => '');
    if (!autoHost && cfg.targetHost) {
      await humanFill(targetHost, cfg.targetHost);
    }

    await humanFill(field('load-config-port'), cfg.port);
    await humanFill(field('load-config-path'), cfg.path);
    await humanFill(field('load-config-virtual-users'), cfg.virtualUsers);
    await humanFill(field('load-config-duration'), cfg.duration);
    await humanFill(field('load-config-rampup-time'), cfg.rampUpTime);
    await humanFill(field('load-config-rampup-steps'), cfg.rampUpSteps);
  }

  /** Run the load test (Runloadtest) — click PButtonModal's default confirm button */
  async submitLoadConfig(): Promise<void> {
    await humanClick(this.loadConfigConfirmButton.last());
  }

  /**
   * Run a load test from the node detail in one go: Evaluate Perf tab → Load Config modal → enter settings → run.
   * (Called by the scenario step in perf.steps.) The node must have been selected with selectNode before this call.
   */
  async runLoadTest(cfg: {
    scenarioName: string;
    targetHost: string;
    port: string;
    path: string;
    virtualUsers: string;
    duration: string;
    rampUpTime: string;
    rampUpSteps: string;
  }): Promise<void> {
    // Right after selecting a node, the default tab (Information) has the Load Config button, so open it directly without switching tabs.
    await this.openLoadConfig();
    await this.fillLoadConfig(cfg);
    await this.submitLoadConfig();
  }

  // ─────────────────────────────────────────────────────────────
  // Load test results — Getlastloadtestresult / Getlastloadtestmetrics
  // ─────────────────────────────────────────────────────────────

  /** Aggregation Table */
  private get aggregationTable(): Locator {
    return this.page.getByTestId('load-test-aggregation-table');
  }
  /** Result metric chart */
  private get resultMetric(): Locator {
    return this.page.getByTestId('load-test-result-metric');
  }
  /** Resource Metric chart */
  private get resourceMetric(): Locator {
    return this.page.getByTestId('load-test-resource-metric');
  }

  /**
   * Verify that the load-test results (aggregation table · result chart · resource chart) have rendered.
   *
   * Results do not appear the moment you press run — cm-ant applies the load (10s per the settings), then collects
   * and aggregates the results, and resource metrics are only gathered after a PerfMon agent is installed on the
   * target node. Altogether it takes several minutes. Cutting it off at 30s would judge "still aggregating" as a
   * failure rather than "no results".
   *
   * So we refresh the screen and wait until the results appear. All three must show to pass —
   * the aggregation table (performance numbers) · result chart · resource chart.
   */
  async expectLoadTestResult(
    infraName: string,
    nodeName: string,
    timeoutMs = 10 * 60_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const ok = await this.aggregationTable
        .isVisible({ timeout: 10_000 })
        .catch(() => false);
      if (ok) break;

      if (Date.now() > deadline) {
        await expect(
          this.aggregationTable,
          'The load-test aggregation results never appeared (check the cm-ant run/aggregation status).',
        ).toBeVisible({ timeout: 30_000 });
        break;
      }

      await this.page.waitForTimeout(15_000);

      // ★ Do not just refresh.
      //   Infra/node selection is screen state, so refreshing clears the selection and the performance tab itself disappears.
      //   Then the aggregation table is never shown, and we misjudge "no results" (it actually failed that way —
      //   even though the cm-ant load test had succeeded).
      //   To see the results again, the selection must be rebuilt from scratch.
      await this.gotoMci();
      await this.expectMciListLoaded();
      await this.selectOnlyMci(infraName);
      await this.openServerTab();
      await this.selectNode(nodeName);
      await this.openEvaluatePerfTab().catch(() => {});
    }

    await expect(
      this.resultMetric,
      'The load-test result chart is missing',
    ).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      this.resourceMetric,
      'The resource metric chart is missing',
    ).toBeVisible({
      timeout: 60_000,
    });
  }

  // ─────────────────────────────────────────────────────────────
  // Scenario catalog — *LoadTestScenarioCatalog*
  // ─────────────────────────────────────────────────────────────

  private get scenarioTemplateModal(): Locator {
    return this.page.getByTestId('scenario-template-modal');
  }

  /** Open the scenario template (catalog) management modal */
  async openScenarioTemplates(): Promise<void> {
    await humanClick(this.scenarioTemplatesButton);
    await expect(this.scenarioTemplateModal).toBeVisible();
  }

  /** Save a scenario template (CreateLoadTestScenarioCatalog) */
  async saveScenarioTemplate(name: string): Promise<void> {
    const m = this.scenarioTemplateModal;
    // testid only — do not rely on on-screen wording (placeholder).
    await humanFill(
      m.locator(
        'input[data-testid="scenario-template-name"], textarea[data-testid="scenario-template-name"]',
      ),
      name,
    );
    // We used to only build the locator here and stop (no .click()), so the save never actually happened.
    await humanClick(m.getByTestId('scenario-template-save'));
  }

  /** Verify a given template is shown in the list tab */
  async expectScenarioTemplate(name: string): Promise<void> {
    await expect(
      this.scenarioTemplateModal.getByText(name, { exact: false }),
    ).toBeVisible({ timeout: 15_000 });
  }

  // ─────────────────────────────────────────────────────────────
  // ★ Migration scenario reuse — verify instance creation / stop
  // ─────────────────────────────────────────────────────────────

  /**
   * Verify that the nodes of the migration-created infra are *actually up*.
   *
   * ★ The row being visible is not enough.
   *   cm-beetle always names the target infra `infra101`. So if an infra left over from a prior run is still there,
   *   a row with the same name appears even if this run created nothing. There have been cases of passing on a
   *   Terminated-node infra as "EC2 created successfully" — a classic false pass.
   *
   *   So we go as far as checking the status column is *Running*. The list's Status shows like "Running:1 (R:1/1)",
   *   and when dead it becomes "Terminated:1 (R:0/1)".
   */
  async expectInstanceCreated(
    infraName: string,
    nodeName?: string,
  ): Promise<void> {
    await this.gotoMci();
    await this.expectMciListLoaded();
    await this.expectMciVisible(infraName);

    // Provisioning takes time — refresh and wait until it becomes Running.
    const deadline = Date.now() + 15 * 60_000;
    for (;;) {
      const text =
        (await this.mciRow(infraName)
          .innerText()
          .catch(() => '')) || '';
      if (/Running:\s*[1-9]/.test(text)) break;
      expect(
        Date.now() < deadline,
        `The nodes of the "${infraName}" infra never reached Running. Current status: ${text.replace(/\s+/g, ' ').trim()}`,
      ).toBeTruthy();
      await this.page.waitForTimeout(15_000);
      await this.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await this.expectMciListLoaded().catch(() => {});
    }

    if (nodeName) {
      await this.selectMci(infraName);
      await this.openServerTab();
      await this.expectNodeVisible(nodeName);
    }
  }

  /**
   * Delete an infra of the same name left over from a prior run.
   *
   * Because cm-beetle always names the target `infra101`, a leftover dead infra cannot be distinguished from this
   * run's result (that is what caused the false pass above). Clean it up before starting the scenario.
   */
  async removeStaleInfra(infraName: string): Promise<void> {
    await this.gotoMci();
    await this.expectMciListLoaded();
    // Scan every page for leftovers too — looking at page 1 only misses leftovers on later pages.
    const pager = new TablePagination(this.page, this.mciTable);
    if (await pager.isRowAbsent(this.mciRow(infraName))) {
      return; // Nothing left — proceed as-is
    }
    console.log(
      `[scenario] Cleaning up the "${infraName}" infra left over from a prior run before starting.`,
    );
    await this.selectMci(infraName);
    await this.openDeleteModal();
    // Force Delete removes only the metadata and leaves the EC2 (charges keep accruing). Do the pre-cleanup with Normal too.
    await this.confirmDelete(infraName, 'normal');

    // The modal not closing is a known screen defect (it holds one request synchronously and does not close even on failure).
    // Here this is a *pre-cleanup* to set up the scenario, so we only record the defect and proceed.
    // The defect itself is judged properly in the cleanup step of the main scenario.
    if (!(await this.deleteModalClosed())) {
      console.warn(
        '[scenario] The delete modal did not close on its own (screen defect). Whether it was actually deleted is re-checked in the list.',
      );
    }
    await this.expectInfraGone(infraName);
  }

  /**
   * Stop (suspend/stop) the created infra — no terminate, to protect against charges.
   *
   * Goes through the same Suspend the screen offers, and confirms it, rather than only opening the
   * menu. Opening the menu is not stopping anything; leaving it there would have this step report
   * success while the instance kept running and kept charging.
   */
  async stopInstance(infraName: string): Promise<void> {
    await this.gotoMci();
    await this.expectMciListLoaded();
    await this.selectMci(infraName);
    await this.chooseInfraAction('suspend');
    await this.confirmLifecycle();
  }

  /**
   * Watch the list until every node of the infra reads Suspended.
   *
   * The Status column reads like "Suspended:2 (R:0/2)". Judged from the row text, as a person reads it,
   * with a reload between looks since the list does not follow a suspend on its own.
   */
  async waitUntilSuspended(
    infraName: string,
    timeoutMs = 10 * 60_000,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const text =
        (await this.mciRow(infraName)
          .innerText()
          .catch(() => '')) || '';
      if (/Suspended:\s*[1-9]/.test(text) && !/Running:\s*[1-9]/.test(text)) {
        return;
      }
      expect(
        Date.now() < deadline,
        `The nodes of the "${infraName}" infra never all reached Suspended. Current status: ${text.replace(/\s+/g, ' ').trim()}`,
      ).toBeTruthy();
      await this.page.waitForTimeout(15_000);
      await this.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await this.expectMciListLoaded().catch(() => {});
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Lifecycle control — GetControlInfra / GetControlInfraNode (cb-tumblebug)
  // ─────────────────────────────────────────────────────────────

  private get vmActionDropdown(): Locator {
    return this.page.getByTestId('vm-action-dropdown');
  }

  /** The confirm step of the lifecycle modal (what it does, the targets, Normal/Force). */
  private get lifecycleConfirm(): Locator {
    return this.page.getByTestId('wl-lifecycle-confirm');
  }
  /** The progress step — one row per target with the answer that came back. */
  private get lifecycleProgress(): Locator {
    return this.page.getByTestId('wl-lifecycle-progress');
  }
  private get lifecycleOkButton(): Locator {
    return this.page.getByTestId('wl-lifecycle-ok');
  }
  private get lifecycleKeywordInput(): Locator {
    return this.page.locator(
      'input[data-testid="wl-lifecycle-confirm-keyword"], textarea[data-testid="wl-lifecycle-confirm-keyword"]',
    );
  }

  /**
   * Open the action menu and pick a lifecycle action, leaving the modal on its confirm step.
   *
   * The modal is judged open by its confirm *content*, never by the modal testid — that one sits on
   * the PButtonModal wrapper, which is not a visible element (DESIGN-MIRINAE §1.4).
   */
  async chooseInfraAction(action: LifecycleActionName): Promise<void> {
    await humanClick(this.actionDropdown);
    await humanClick(this.page.getByTestId(`mci-action-${action}`));
    await expect(this.lifecycleConfirm).toBeVisible({ timeout: 15_000 });
  }

  /** The same, for a single server on the Server tab. A server must already be selected. */
  async chooseNodeAction(action: LifecycleActionName): Promise<void> {
    await humanClick(this.vmActionDropdown);
    await humanClick(this.page.getByTestId(`vm-action-${action}`));
    await expect(this.lifecycleConfirm).toBeVisible({ timeout: 15_000 });
  }

  /** Choose Force in the confirm step. */
  async chooseForceMethod(): Promise<void> {
    await humanClick(this.page.getByTestId('wl-lifecycle-method-force'));
  }

  /** Type the name a destructive action asks for. */
  async fillLifecycleKeyword(keyword: string): Promise<void> {
    await humanFill(this.lifecycleKeywordInput.first(), keyword);
  }

  /**
   * Whether the confirm button is currently blocked.
   *
   * ★ Read from the class, not from `isEnabled()`. mirinae renders a disabled PButton with a class
   *   and no `disabled` attribute, so the standard API answers "enabled" for a button that is in
   *   fact refusing clicks — and the test reports a working guard as broken (DESIGN-MIRINAE §1.6).
   */
  async isLifecycleConfirmBlocked(): Promise<boolean> {
    return this.lifecycleOkButton
      .first()
      .evaluate(el => el.className.split(/\s+/).includes('disabled'));
  }

  /** Press the confirm button. */
  async confirmLifecycle(): Promise<void> {
    await humanClick(this.lifecycleOkButton.first());
  }

  /** The warning shown when a target's status does not normally allow the chosen action. */
  async expectLifecycleStateWarning(): Promise<void> {
    await expect(
      this.page.getByTestId('wl-lifecycle-state-warning'),
    ).toBeVisible({ timeout: 10_000 });
  }

  /** Whether the modal closed itself — which it does only when every target was accepted. */
  async expectLifecycleModalClosed(): Promise<void> {
    await expect(this.lifecycleConfirm).toBeHidden({ timeout: 30_000 });
    await expect(this.lifecycleProgress).toBeHidden({ timeout: 30_000 });
  }

  /** A target's outcome row — `accepted` or `failed`. */
  lifecycleResult(targetName: string): Locator {
    return this.page.locator(
      `[data-testid="wl-lifecycle-result"][data-name="${targetName}"]`,
    );
  }
}

/** The lifecycle actions the console exposes; also the `action` value sent to cb-tumblebug. */
export type LifecycleActionName = 'suspend' | 'resume' | 'reboot' | 'terminate';
