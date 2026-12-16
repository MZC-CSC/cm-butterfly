import { Locator, Page, expect } from '@playwright/test';
import { humanClick, humanFill } from '../support/humanize';
import type { CspAccess } from '../support/cspAccess';
import { RegionSelectControl } from './regionSelect.page';
import { SourceServicesPage } from './sourceServices.page';

/**
 * CSP 유형 소스 서비스 — 고객 클라우드 계정을 소스로 등록하고, 그 계정에 실제로 있는
 * 자원을 골라 커넥션으로 만든다. 목록 이동·선택·삭제는 SourceServicesPage 를 쓴다.
 *
 * 미리내 함정(DESIGN-MIRINAE)
 *  - 드롭다운 항목은 role 이 없어 `.p-context-menu-item` 으로, 그 드롭다운 안에서 찾는다.
 *  - 버튼 비활성은 클래스뿐이라 `isEnabled()` 를 쓰지 않고 클래스로 판정한다(§1.6).
 *  - 자원 목록의 선택 여부는 체크박스가 아니라 행의 `data-selected` 로 본다(§1.5).
 */
export class CspSourcePage {
  constructor(private readonly page: Page) {}

  private get providerDropdown(): Locator {
    return this.page.getByTestId('csp-source-provider');
  }

  private get specStatus(): Locator {
    return this.page.getByTestId('csp-source-spec-status');
  }

  /** 필수 인증 항목. 선택 키(버킷용 S3 키)는 data-optional 로 따로 그려진다. */
  private get credentialInputs(): Locator {
    return this.page.locator(
      'input[data-testid^="csp-source-credential-"]:not([data-optional="true"])',
    );
  }

  private get optionalInputs(): Locator {
    return this.page.locator(
      'input[data-testid^="csp-source-credential-"][data-optional="true"]',
    );
  }

  private get loadRegionsButton(): Locator {
    return this.page.getByTestId('csp-source-load-regions');
  }

  private get addButton(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('source-service-confirm'),
    });
  }

  /** 리전은 목록에서만 고른다(타이핑은 목록을 좁힐 뿐). */
  get region(): RegionSelectControl {
    return new RegionSelectControl(this.page, 'csp-source-region');
  }

  /** 존 칸. 고른 존은 표시 문구가 아니라 루트의 `data-value` 로 판정한다. */
  private get zoneRoot(): Locator {
    return this.page.getByTestId('csp-source-zone');
  }

  async zoneValue(): Promise<string> {
    return (await this.zoneRoot.getAttribute('data-value')) ?? '';
  }

  /** 고른 리전의 존 목록에서 첫 번째 존을 고르고 그 이름을 돌려준다. */
  async pickFirstZone(): Promise<string> {
    await expect(this.zoneRoot).toBeVisible({ timeout: 15_000 });
    const control = new RegionSelectControl(this.page, 'csp-source-zone');
    const [zone] = await control.allOptions();
    if (!zone) throw new Error('고른 리전에 존이 없다');
    await control.pick(zone);
    return zone;
  }

  // ── 편집 창 — 리전·존·크리덴셜 (클라우드 유형만) ─────────────────────

  private get editConfirmButton(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('source-service-edit-confirm'),
    });
  }

  /** 그룹을 골라 편집 창을 연다. 클라우드 유형이면 리전·크리덴셜 칸이 함께 나온다. */
  async openEdit(groupName: string): Promise<void> {
    await new SourceServicesPage(this.page).selectGroup(groupName);
    await humanClick(
      this.page.getByRole('button', { name: 'Edit', exact: true }).first(),
    );
    await expect(this.page.getByTestId('csp-source-edit')).toBeVisible({
      timeout: 15_000,
    });
  }

  /** 저장된 크리덴셜로 그 계정의 리전 목록을 다시 읽는다. */
  async loadEditRegions(): Promise<void> {
    const button = this.page.getByTestId('csp-source-edit-load-regions');
    await humanClick(button);
    await expect(button).not.toHaveClass(/loading/, { timeout: 60_000 });
    await expect(
      this.page.getByTestId('csp-source-edit-region-error'),
    ).toHaveCount(0);
  }

  async pickFirstEditZone(): Promise<string> {
    const control = new RegionSelectControl(this.page, 'csp-source-edit-zone');
    const [zone] = await control.allOptions();
    if (!zone) throw new Error('고른 리전에 존이 없다');
    await control.pick(zone);
    return zone;
  }

  async setReplaceCredential(): Promise<void> {
    await humanClick(
      this.page.getByTestId('csp-source-edit-replace-credential'),
    );
    await expect(
      this.page.locator('input[data-testid^="csp-source-edit-credential-"]'),
    ).not.toHaveCount(0, { timeout: 15_000 });
  }

  /** 미리내 버튼의 비활성은 클래스뿐이다(DESIGN-MIRINAE §1.6). */
  async isEditConfirmEnabled(): Promise<boolean> {
    const cls = (await this.editConfirmButton.getAttribute('class')) ?? '';
    return !cls.split(/\s+/).includes('disabled');
  }

  async fillEditCredential(access: CspAccess): Promise<void> {
    const inputs = this.page.locator(
      'input[data-testid^="csp-source-edit-credential-"]:not([data-optional="true"])',
    );
    const count = await inputs.count();
    if (count !== 2) {
      throw new Error(
        `${access.provider} 의 인증 항목이 ${count}개다 — 이 테스트는 access/secret 2개인 CSP 만 다룬다`,
      );
    }
    await humanFill(inputs.nth(0), access.accessKey);
    await humanFill(inputs.nth(1), access.secretKey);
  }

  /** 편집을 저장하고 수정 요청 본문을 돌려준다. 창이 닫혀야 저장된 것이다. */
  async confirmEdit(): Promise<Record<string, any>> {
    const sent = this.page.waitForRequest(
      req =>
        req.method() === 'POST' && req.url().includes('Update-Source-Group'),
    );
    await humanClick(this.editConfirmButton);
    const body = (await sent).postDataJSON()?.request ?? {};
    await expect(this.page.getByTestId('csp-source-edit')).toHaveCount(0, {
      timeout: 30_000,
    });
    return body;
  }

  private get resourceList(): Locator {
    return this.page.getByTestId('csp-connection-resource-list');
  }

  /** 등록 모달을 열고 유형을 클라우드로 고른다. 유형은 등록할 때 정한다. */
  async openCspRegistration(): Promise<void> {
    await humanClick(this.page.getByTestId('source-group-add'));
    await expect(this.page.getByTestId('source-service-type')).toBeVisible({
      timeout: 15_000,
    });
    await humanClick(this.page.getByTestId('source-service-type-csp').first());
    await expect(this.providerDropdown).toBeVisible({ timeout: 15_000 });
  }

  async expectProviderOffered(provider: string): Promise<void> {
    await humanClick(this.providerDropdown);
    await expect(this.providerItem(provider)).toBeAttached({ timeout: 15_000 });
    await this.page.keyboard.press('Escape');
  }

  private providerItem(provider: string): Locator {
    return this.providerDropdown
      .locator('.p-context-menu-item', {
        hasText: new RegExp(`^\\s*${provider}\\s*$`),
      })
      .first();
  }

  /** CSP 를 고르면 그 CSP 의 인증 항목이 서버(cm-honeybee)가 준 대로 그려진다. */
  async selectProvider(provider: string): Promise<void> {
    await humanClick(this.providerDropdown);
    await humanClick(this.providerItem(provider));
    await expect(this.specStatus).toContainText('field(s) required', {
      timeout: 20_000,
    });
  }

  async credentialFieldCount(): Promise<number> {
    return this.credentialInputs.count();
  }

  async optionalFieldCount(): Promise<number> {
    await expect(this.page.getByTestId('csp-source-optional-note')).toBeVisible(
      { timeout: 15_000 },
    );
    return this.optionalInputs.count();
  }

  /** 버킷을 기본 인증으로 읽는 CSP(aws 등)에는 선택 키 칸과 그 안내가 아예 없다. */
  async expectNoOptionalFields(): Promise<void> {
    await expect(this.page.getByTestId('csp-source-optional-note')).toHaveCount(
      0,
    );
    await expect(this.optionalInputs).toHaveCount(0);
  }

  async fillOptional(index: number, value: string): Promise<void> {
    await humanFill(this.optionalInputs.nth(index), value);
  }

  async expectOptionalPairError(): Promise<void> {
    await expect(
      this.page.getByTestId('csp-source-optional-error'),
    ).toBeVisible({ timeout: 10_000 });
  }

  /** 미리내 버튼의 비활성은 클래스뿐이다(DESIGN-MIRINAE §1.6). */
  async isLoadRegionsEnabled(): Promise<boolean> {
    const cls = (await this.loadRegionsButton.getAttribute('class')) ?? '';
    return !cls.split(/\s+/).includes('disabled');
  }

  async fillCredential(access: CspAccess): Promise<void> {
    const count = await this.credentialInputs.count();
    if (count !== 2) {
      throw new Error(
        `${access.provider} 의 인증 항목이 ${count}개다 — 이 테스트는 access/secret 2개인 CSP 만 다룬다`,
      );
    }
    await humanFill(this.credentialInputs.nth(0), access.accessKey);
    await humanFill(this.credentialInputs.nth(1), access.secretKey);
  }

  /**
   * 리전은 입력한 인증으로 그 계정에서 읽어 온다(cm-honeybee POST /csp/{name}/region).
   * 읽기가 끝나 오류가 없고 목록이 열렸을 때까지 기다린다.
   */
  async loadRegions(): Promise<void> {
    await humanClick(this.loadRegionsButton);
    await expect(this.loadRegionsButton).not.toHaveClass(/loading/, {
      timeout: 60_000,
    });
    await expect(this.page.getByTestId('csp-source-region-error')).toHaveCount(
      0,
    );
  }

  async isAddEnabled(): Promise<boolean> {
    const cls = (await this.addButton.getAttribute('class')) ?? '';
    return !cls.split(/\s+/).includes('disabled');
  }

  /**
   * 키 2개(access/secret)로 인증하는 CSP 만 다룬다. 항목이 다르면 여기서 멈춘다 —
   * 엉뚱한 칸에 값을 넣고 진행하지 않는다.
   */
  async fill(name: string, access: CspAccess): Promise<void> {
    await humanFill(
      this.page.locator('input[data-testid="csp-source-service-name"]').first(),
      name,
    );
    await this.fillCredential(access);
    await this.loadRegions();
    await this.region.pick(access.region);
  }

  async register(): Promise<void> {
    await humanClick(this.addButton);
  }

  async expectGroupShownAsCloud(
    name: string,
    access: CspAccess,
    regionName: string = access.region,
  ): Promise<void> {
    const row = this.page
      .getByTestId('source-group-list-table')
      .getByRole('row', { name: new RegExp(name) })
      .first();
    await expect(row).toContainText(
      `Cloud (${access.provider} / ${regionName})`,
      { timeout: 30_000 },
    );
  }

  async openCspConnectionModal(): Promise<void> {
    await humanClick(
      this.page.getByTestId('source-connection-add-edit').first(),
    );
    await expect(
      this.page.getByTestId('csp-connection-modal-body'),
    ).toBeVisible({ timeout: 15_000 });
  }

  /** 연결 추가 창에서 탐색할 자원 유형을 고른다(예: 'Object Storage'). */
  async chooseResourceType(label: string): Promise<void> {
    const dropdown = this.page.getByTestId('csp-connection-resource-type');
    await humanClick(dropdown);
    await humanClick(
      dropdown.locator('.p-context-menu-item', { hasText: label }).first(),
    );
  }

  /**
   * 계정의 자원을 읽어 와 *지정한 시험용 자원* 만 고른다(VM 은 인스턴스 ID, 버킷은 이름).
   * 첫 행을 고르면 계정에 있던 남의 작업 VM 이 등록된다 — 목록 순서는 우리가 정하지 않는다.
   * 시험용 VM 이 목록에 없으면 다른 VM 으로 대신하지 않고 실패한다.
   */
  async discoverAndPick(resourceId: string): Promise<string> {
    await humanClick(this.page.getByTestId('csp-connection-discover'));
    await expect(this.resourceList).toBeVisible({ timeout: 120_000 });
    const target = this.resourceList.getByTestId(
      `csp-connection-resource-${resourceId}`,
    );
    await expect(target).toHaveCount(1, { timeout: 30_000 });
    // 행이 아니라 체크박스를 누른다 — 체크박스가 클릭을 삼켜 선택이 안 되던 결함이 있었다(11-04).
    await humanClick(
      this.page.getByTestId(`csp-connection-pick-${resourceId}`),
    );
    await expect(target).toHaveAttribute('data-selected', 'true');
    return resourceId;
  }

  // ── 연결 이름 — 고른 자원마다 기본 이름이 채워지고 고칠 수 있다 ──────────

  private nameInput(resourceId: string): Locator {
    // PTextInput 은 testid 를 래퍼와 input 양쪽에 붙인다(DESIGN-MIRINAE §1.3).
    return this.page.locator(
      `input[data-testid="csp-connection-name-${resourceId}"]`,
    );
  }

  /** 고른 자원의 이름 칸 값. 이 값이 그대로 연결 이름으로 등록된다. */
  async connectionNameFor(resourceId: string): Promise<string> {
    const input = this.nameInput(resourceId);
    await expect(input).toHaveCount(1, { timeout: 10_000 });
    return input.inputValue();
  }

  async setConnectionName(resourceId: string, name: string): Promise<void> {
    await humanFill(this.nameInput(resourceId), name);
  }

  async nameError(): Promise<string> {
    const error = this.page.getByTestId('csp-connection-name-error');
    return (await error.count()) ? (await error.innerText()).trim() : '';
  }

  /** 미리내 버튼의 비활성은 클래스뿐이다(DESIGN-MIRINAE §1.6). */
  async isConnectionConfirmEnabled(): Promise<boolean> {
    const cls =
      (await this.page
        .locator('button', {
          has: this.page.getByTestId('csp-connection-confirm'),
        })
        .getAttribute('class')) ?? '';
    return !cls.split(/\s+/).includes('disabled');
  }

  /** 탐색 결과에 보이는 자원을 모두 고른다(목록을 시험이 정해 둔 경우에만 쓴다). */
  async discoverAndPickAll(resourceIds: string[]): Promise<void> {
    await humanClick(this.page.getByTestId('csp-connection-discover'));
    await expect(this.resourceList).toBeVisible({ timeout: 120_000 });
    for (const id of resourceIds) {
      await humanClick(this.page.getByTestId(`csp-connection-pick-${id}`));
      await expect(
        this.resourceList.getByTestId(`csp-connection-resource-${id}`),
      ).toHaveAttribute('data-selected', 'true');
    }
  }

  // ── 긴 텍스트 — 말줄임과 툴팁(EllipsisText) ───────────────────────────

  /**
   * 말줄임 판정은 결과로 한다: 글자가 칸보다 길고(scrollWidth > clientWidth) 스타일이
   * ellipsis 이며, 요소 폭이 최대 폭을 넘지 않는다. 반환값은 요소 폭(px).
   */
  async expectEllipsis(testid: string, maxPx: number): Promise<number> {
    const el = this.page.getByTestId(testid);
    await expect(el).toBeVisible({ timeout: 30_000 });
    const m = await el.evaluate(e => ({
      scroll: e.scrollWidth,
      client: e.clientWidth,
      overflow: getComputedStyle(e).textOverflow,
      width: e.getBoundingClientRect().width,
    }));
    expect(m.overflow).toBe('ellipsis');
    expect(m.scroll).toBeGreaterThan(m.client);
    expect(m.width).toBeLessThanOrEqual(maxPx + 1);
    return m.width;
  }

  /** 실제 마우스로 올려 지금 보이는 툴팁의 글자를 본다(DESIGN-MIRINAE §1.12). */
  async expectTooltipOnHover(testid: string, text: string): Promise<void> {
    await this.page.mouse.move(0, 0);
    await this.page.getByTestId(testid).hover();
    await expect(
      this.page.locator(
        '.p-tooltip.ellipsis-text-tooltip[aria-hidden="false"]',
      ),
    ).toContainText(text, { timeout: 10_000 });
    await this.page.mouse.move(0, 0);
  }

  /** 이미 연결로 등록된 자원은 Registered 로 보이고 체크박스가 잠겨 있다. */
  async expectRegistered(resourceId: string): Promise<void> {
    await humanClick(this.page.getByTestId('csp-connection-discover'));
    const row = this.resourceList.getByTestId(
      `csp-connection-resource-${resourceId}`,
    );
    await expect(row).toHaveAttribute('data-registered', 'true', {
      timeout: 120_000,
    });
    await expect(
      this.page.getByTestId(`csp-connection-pick-${resourceId}`),
    ).toBeDisabled();
  }

  async closeConnectionModal(): Promise<void> {
    // 미리내 모달은 Escape 로 닫히지 않는다 — Cancel 을 누른다.
    await humanClick(
      this.page.locator('button', {
        has: this.page.getByTestId('csp-connection-cancel'),
      }),
    );
    await expect(this.page.getByTestId('csp-connection-modal-body')).toBeHidden(
      { timeout: 15_000 },
    );
  }

  /** 연결을 고른 뒤 Add / Edit — 클라우드 연결은 수정 창이 열린다. 설명을 바꿔 저장한다. */
  async editConnectionDescription(
    connectionName: RegExp,
    description: string,
  ): Promise<void> {
    await humanClick(
      this.page
        .getByTestId('source-connection-list-table')
        .getByRole('row', { name: connectionName })
        .first(),
    );
    await humanClick(
      this.page.getByTestId('source-connection-add-edit').first(),
    );
    await expect(this.page.getByTestId('csp-connection-edit-body')).toBeVisible(
      { timeout: 15_000 },
    );
    await humanFill(
      this.page
        .locator('textarea[data-testid="csp-connection-edit-description"]')
        .first(),
      description,
    );
    await humanClick(
      this.page.locator('button', {
        has: this.page.getByTestId('csp-connection-edit-save'),
      }),
    );
    await expect(this.page.getByTestId('csp-connection-edit-body')).toBeHidden({
      timeout: 30_000,
    });
    await expect(
      this.page.getByTestId('source-connection-list-table'),
    ).toContainText(description, { timeout: 30_000 });
  }

  /** 목록에 없는 자원을 이름(ID)으로 직접 넣어 목록에 올리고 고른다. */
  async enterResourceByHand(resourceId: string): Promise<void> {
    await humanFill(
      this.page
        .locator('input[data-testid="csp-connection-manual-id"]')
        .first(),
      resourceId,
    );
    await humanClick(this.page.getByTestId('csp-connection-manual-add'));
    await expect(
      this.resourceList.getByTestId(`csp-connection-resource-${resourceId}`),
    ).toHaveAttribute('data-selected', 'true', { timeout: 10_000 });
  }

  /** 추가를 눌러도 등록이 거부되면 창이 닫히지 않고 오류가 뜬다. */
  async addPickedResourcesExpectingRefusal(): Promise<string> {
    await humanClick(
      this.page.locator('button', {
        has: this.page.getByTestId('csp-connection-confirm'),
      }),
    );
    // 미리내 PToastAlert: 오류 알림은 .alert-contents.alert, 본문은 .contents 다.
    const toast = this.page
      .locator('.p-toast-alert .alert-contents.alert')
      .first();
    await expect(toast).toBeVisible({ timeout: 60_000 });
    await expect(
      this.page.getByTestId('csp-connection-modal-body'),
    ).toBeVisible();
    return (await toast.innerText()).trim();
  }

  /** CSP VM 연결의 수정 창에 SSH 입력 칸이 있는지 본다(cm-honeybee 가 수정을 받는다). */
  async expectVmEditOffersSsh(connectionName: RegExp): Promise<void> {
    await humanClick(
      this.page
        .getByTestId('source-connection-list-table')
        .getByRole('row', { name: connectionName })
        .first(),
    );
    await humanClick(
      this.page.getByTestId('source-connection-add-edit').first(),
    );
    await expect(this.page.getByTestId('csp-connection-edit-ssh')).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      this.page.locator('input[data-testid="csp-connection-edit-ip"]'),
    ).toHaveCount(1);
    await humanClick(this.page.getByRole('button', { name: /Cancel/i }).last());
    await expect(this.page.getByTestId('csp-connection-edit-body')).toBeHidden({
      timeout: 15_000,
    });
  }

  /** Turn on SSH in the add dialog and fill the user and the key (the key is pasted). */
  async enableSshForPicked(user: string, privateKey: string): Promise<void> {
    await humanClick(this.page.getByTestId('csp-connection-with-ssh'));
    await humanFill(
      this.page.locator('input[data-testid="csp-connection-ssh-user"]'),
      user,
    );
    await this.page
      .locator('textarea[data-testid="csp-connection-ssh-private-key"]')
      .fill(privateKey);
  }

  /**
   * Open the edit dialog of a VM connection that has SSH and save it untouched. Returns the
   * request body that went out, so the caller can check what the dialog sent.
   *
   * The user and the key are stored encrypted and come down that way. The dialog must open them
   * empty and leave them out of the request unless typed - otherwise the ciphertext goes back as
   * the user name and the SSH login breaks.
   */
  async saveVmEditUntouched(
    connectionName: RegExp,
  ): Promise<Record<string, unknown>> {
    await humanClick(this.page.getByRole('tab', { name: /Connections/i }));
    await humanClick(
      this.page
        .getByTestId('source-connection-list-table')
        .getByRole('row', { name: connectionName })
        .first(),
    );
    await humanClick(
      this.page.getByTestId('source-connection-add-edit').first(),
    );
    await expect(this.page.getByTestId('csp-connection-edit-ssh')).toBeVisible({
      timeout: 15_000,
    });
    const user = this.page.locator(
      'input[data-testid="csp-connection-edit-ssh-user"]',
    );
    await expect(user).toHaveValue('');
    await expect(user).toHaveAttribute('placeholder', /Leave blank/);
    await expect(
      this.page.locator(
        'textarea[data-testid="csp-connection-edit-ssh-private-key"]',
      ),
    ).toHaveValue('');
    const sent = this.page.waitForRequest(
      r => /update-connection-info/i.test(r.url()),
      { timeout: 30_000 },
    );
    await humanClick(this.page.getByTestId('csp-connection-edit-save'));
    const body = JSON.parse((await sent).postData() ?? '{}');
    await expect(this.page.getByTestId('csp-connection-edit-body')).toBeHidden({
      timeout: 30_000,
    });
    return (body?.request ?? {}) as Record<string, unknown>;
  }

  async addPickedResources(): Promise<void> {
    await humanClick(
      this.page.locator('button', {
        has: this.page.getByTestId('csp-connection-confirm'),
      }),
    );
    await expect(this.page.getByTestId('csp-connection-modal-body')).toBeHidden(
      { timeout: 60_000 },
    );
  }

  /**
   * 잠긴 수집 버튼에 마우스를 올려 사유 툴팁이 뜨는지 본다.
   * 미리내 버튼의 disabled 는 클래스뿐이라 isEnabled() 로 판정하지 않는다(DESIGN-MIRINAE §1.6) —
   * 래퍼가 내보내는 사유와, 실제 마우스로 띄운 툴팁 문구로 확인한다.
   */
  async expectCollectReasonOnHover(
    triggerTestId: string,
    buttonTestId: string,
    reason: RegExp,
  ): Promise<void> {
    await expect(this.page.getByTestId(triggerTestId)).toHaveAttribute(
      'data-disabled-reason',
      reason,
      { timeout: 60_000 },
    );
    const button = this.page.getByTestId(buttonTestId);
    await button.scrollIntoViewIfNeeded();
    await this.page.mouse.move(0, 0);
    await button.hover();
    await expect(
      // 먼저 띄운 툴팁은 숨겨진 채 DOM 에 남는다 — 지금 보이는 것만 본다.
      this.page.locator(
        '.p-tooltip.disabled-reason-tooltip[aria-hidden="false"]',
      ),
    ).toContainText(reason, { timeout: 10_000 });
    await this.page.mouse.move(0, 0);
  }

  /** 그룹 상세(Detail 탭)로 돌아간다. 연결을 추가한 뒤에는 Connections 탭에 있다. */
  async openGroupDetailTab(): Promise<void> {
    await humanClick(this.page.getByRole('tab', { name: /Detail/i }).first());
    await expect(
      this.page.getByTestId('source-group-collect-infra'),
    ).toBeVisible({ timeout: 30_000 });
  }

  /**
   * 버튼이 열려 있다 — 잠금 사유가 비어 있다. 미리내 버튼은 비활성을 class 로만 나타내
   * toBeEnabled() 가 늘 참이므로(DESIGN-MIRINAE §1.6) 사유 속성으로 판정한다. 사유는 그룹을
   * 다 읽기 전까지 "Reading…" 이라, 빈 값이 될 때까지 기다린다.
   */
  async expectCollectOpen(triggerTestId: string): Promise<void> {
    await expect(this.page.getByTestId(triggerTestId)).toHaveAttribute(
      'data-disabled-reason',
      '',
      { timeout: 60_000 },
    );
  }

  /**
   * 그룹 Collect Infra 로 수집하고, Convert 로 받은 정제 모델에 그 VM 이 노드로 들어 있는지
   * 본다. SSH 가 없는 VM 은 cm-honeybee 가 클라우드 쪽 정보로 노드를 채운다. 결과는 화면의
   * 트리가 아니라 정제 응답으로 판정한다(트리는 펼침 상태에 따라 글자가 안 보인다).
   */
  async collectGroupInfraAndExpectNode(machineId: string): Promise<void> {
    await this.expectCollectOpen('source-group-collect-infra-trigger');
    // 같은 이름의 refined 요청을 다른 화면 요소도 보낸다 — 이번 수집의 그룹 ID 로 좁힌다.
    const imported = this.page.waitForRequest(
      r => /import-infra-source-group/i.test(r.url()),
      { timeout: 30_000 },
    );
    await humanClick(this.page.getByTestId('source-group-collect-infra'));
    const sgId: string =
      JSON.parse((await imported).postData() ?? '{}')?.pathParams?.sgId ?? '';
    expect(sgId).not.toBe('');
    const convert = this.page.getByTestId('source-refine-convert');
    await expect(convert).toBeVisible({ timeout: 180_000 });
    const refined = this.page.waitForResponse(
      r =>
        /get-infra-info-source-group-refined/i.test(r.url()) &&
        (r.request().postData() ?? '').includes(sgId),
      { timeout: 120_000 },
    );
    await humanClick(convert);
    const body = await (await refined).json();
    const nodes: { machineId?: string }[] =
      body?.responseData?.onpremiseInfraModel?.nodes ?? [];
    expect(nodes.map(n => n.machineId)).toContain(machineId);
    // 다음 단계가 탭을 누를 수 있도록 결과 창을 닫는다.
    await humanClick(this.page.getByTestId('source-refine-cancel'));
    await expect(convert).toHaveCount(0, { timeout: 15_000 });
  }

  /** 잠긴 Collect SW 를 강제로 눌러도 import-software 요청이 나가지 않아야 한다. */
  async expectGroupSoftwareCollectSendsNothing(): Promise<void> {
    const calls: string[] = [];
    const listener = (r: { url(): string; postData(): string | null }) => {
      if (/import-software/i.test(`${r.url()} ${r.postData() ?? ''}`))
        calls.push(r.url());
    };
    this.page.on('request', listener);
    await this.page
      .getByTestId('source-group-collect-sw')
      .click({ force: true });
    await this.page.waitForTimeout(2_000);
    this.page.off('request', listener);
    expect(calls).toEqual([]);
  }

  /** 연결을 골라 Infra Collect 탭을 연다. */
  async openConnectionInfraCollect(connectionName: RegExp): Promise<void> {
    await humanClick(this.page.getByRole('tab', { name: /Connections/i }));
    await humanClick(
      this.page
        .getByTestId('source-connection-list-table')
        .getByRole('row', { name: connectionName })
        .first(),
    );
    await humanClick(
      this.page
        .getByTestId('source-connection-detail')
        .getByText('Infra Collect', { exact: true }),
    );
    await expect(this.page.getByTestId('collect-infra')).toBeVisible({
      timeout: 30_000,
    });
  }
}
