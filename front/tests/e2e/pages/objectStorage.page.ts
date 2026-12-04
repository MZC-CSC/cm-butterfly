import { Locator, Page, expect } from '@playwright/test';
import { humanClick, humanFill } from '../support/humanize';
import { SourceServicesPage } from './sourceServices.page';
import { RegionSelectControl } from './regionSelect.page';
import { ModelsPage } from './models.page';

/**
 * 오브젝트 스토리지(버킷) 마이그레이션.
 *
 *   Source Services ▸ (클라우드 소스) Detail ▸ Scan Buckets → 버킷을 커넥션으로 등록
 *   → Models ▸ Source Models ▸ Create Object Storage Source Model (버킷 선택 → 수집 → 저장)
 *   → View & Save as Planning Model (계획 모델) → View Recommended List → 목표 모델 저장
 *   → Models ▸ Target Models ▸ Migrate Buckets → Workload Operations ▸ Object Storages 에서 조회·삭제
 *
 * 모델은 cm-damselfly 에 인프라 모델과 같은 규칙(소스 → 계획 → 목표, 계보)으로 저장된다.
 *
 * 표는 미리내 표가 아니라 일반 표이고, 선택은 행의 `data-selected` 로 드러난다.
 * 판정은 화면이 드러내는 결과로 한다 — 이행 상태는 `data-status`, 계보는 행의
 * `data-source-model-id`. 미리내 버튼 비활성은 클래스뿐이라(DESIGN-MIRINAE §1.6)
 * 버튼 상태로 판정하지 않는다.
 */
export class ObjectStoragePage {
  constructor(private readonly page: Page) {}

  private input(testid: string): Locator {
    return this.page.locator(`input[data-testid="${testid}"]`).first();
  }

  private confirmButton(testid: string): Locator {
    return this.page.locator('button', { has: this.page.getByTestId(testid) });
  }

  // ── Workload Operations ▸ Object Storages ────────────────────────────────

  async open(): Promise<void> {
    await humanClick(
      this.page.getByText('Object Storages', { exact: true }).first(),
    );
    await expect(this.page.getByTestId('object-storages-header')).toBeVisible({
      timeout: 30_000,
    });
  }

  async expectMigratedList(): Promise<void> {
    await expect(this.page.getByTestId('os-migrated-table')).toBeVisible({
      timeout: 30_000,
    });
  }

  /** 이행된 버킷 화면에는 cm-beetle 직접 시험 단계가 섞여 있지 않다. */
  async expectNoDirectFlow(): Promise<void> {
    await expect(this.page.getByTestId('os-step-source')).toHaveCount(0);
    await expect(this.page.getByTestId('os-source-scan')).toHaveCount(0);
    await expect(
      this.page.getByTestId('object-storages-page'),
    ).not.toContainText('cm-beetle direct');
  }

  // ── System ▸ Develop (임시 시험 도구) ────────────────────────────────────

  async openDevelop(): Promise<void> {
    await humanClick(this.page.getByText('Develop', { exact: true }).first());
    await expect(this.page.getByTestId('develop-header')).toBeVisible({
      timeout: 30_000,
    });
  }

  /** Develop 의 오브젝트 스토리지 직접 시험 탭 — 소스 스캔·추천·생성 세 단계. */
  async expectDirectFlowTabs(): Promise<void> {
    const page = this.page.getByTestId('develop-page');
    await expect(page.getByRole('tab')).toHaveText([
      /Source Buckets/,
      /Target Recommendation/,
      /Migration/,
    ]);
    await expect(this.page.getByTestId('os-source-scan')).toBeVisible();
  }

  /** 이행된 버킷 ID 목록. 화면을 다시 열어 새로 읽는다(목록 새로고침은 표의 도구 막대에 있다). */
  async migratedBucketIds(): Promise<string[]> {
    await this.open();
    await expect(this.page.getByTestId('os-migrated-table')).toBeVisible();
    const ids = await this.page
      .getByTestId('os-migrated-table')
      .locator('[data-testid^="os-migrated-"][data-status]')
      .evaluateAll(els =>
        els.map(e =>
          (e.getAttribute('data-testid') ?? '').replace('os-migrated-', ''),
        ),
      );
    return ids;
  }

  /** 목록에서 그 버킷 행을 고른다(행 표식을 눌러 선택). */
  private async selectMigrated(osId: string): Promise<void> {
    await humanClick(this.page.getByTestId(`os-migrated-${osId}`));
  }

  async expectBucketEmpty(osId: string): Promise<void> {
    await this.selectMigrated(osId);
    await expect(this.page.getByTestId('os-migrated-objects')).toContainText(
      'Empty',
      { timeout: 30_000 },
    );
  }

  /**
   * 이행된 버킷을 지운다. 삭제 창에서 삭제 옵션을 고르게 되어 있고, 여기서는 "강제 삭제"(force)를 골라 그 옵션이
   * 실제 요청에 실리는지까지 본다. empty 는 버킷을 비우기만 하고 남기므로(cb-tumblebug 0.13.8) 삭제 시험에 쓰지 않는다(미리내 라디오는 선택 상태를 표준 속성으로 드러내지 않아
   * 요청 본문으로 판정한다 — DESIGN-MIRINAE §2.3).
   */
  async deleteBucket(osId: string): Promise<void> {
    await this.selectMigrated(osId);
    await humanClick(this.page.getByTestId('os-migrated-delete'));
    await humanClick(this.page.getByTestId('os-migrated-delete-option-force'));
    await expect(
      this.page.getByTestId('os-migrated-delete-option'),
    ).toHaveAttribute('data-value', 'force');
    await humanFill(this.input('os-migrated-delete-confirm-input'), osId);
    const request = this.page.waitForRequest(
      r => /DeleteObjectStorage/i.test(r.url()) && r.method() === 'POST',
      { timeout: 30_000 },
    );
    await humanClick(this.confirmButton('os-migrated-delete-confirm'));
    expect(
      (await request).postData() ?? '',
      '삭제 옵션이 요청에 실리지 않았다',
    ).toContain('"option":"force"');
    await expect(this.page.getByTestId(`os-migrated-${osId}`)).toHaveCount(0, {
      timeout: 120_000,
    });
  }

  // ── Source Services ▸ Detail ▸ Scan Buckets ──────────────────────────────

  /**
   * 그룹 상세의 Scan Buckets 로 연결 추가 창을 버킷 유형으로 열고, 지정한 버킷만 골라 등록한다.
   * 없으면 다른 버킷으로 대신하지 않는다. 버킷은 그룹에 저장된 크레덴셜로 읽는다.
   */
  async scanAndRegisterBucket(group: string, bucket: string): Promise<void> {
    const sources = new SourceServicesPage(this.page);
    await sources.gotoCloud();
    await sources.selectGroup(group);
    await humanClick(this.page.getByTestId('csp-bucket-scan-run'));
    await expect(
      this.page.getByTestId('csp-connection-modal-body'),
    ).toBeVisible({ timeout: 15_000 });
    const list = this.page.getByTestId('csp-connection-resource-list');
    await expect(list).toBeVisible({ timeout: 120_000 });
    const row = list.getByTestId(`csp-connection-resource-${bucket}`);
    await expect(row).toHaveCount(1, { timeout: 30_000 });
    await humanClick(this.page.getByTestId(`csp-connection-pick-${bucket}`));
    await expect(row).toHaveAttribute('data-selected', 'true');
    await humanClick(this.confirmButton('csp-connection-confirm'));
    await expect(this.page.getByTestId('csp-connection-modal-body')).toBeHidden(
      { timeout: 60_000 },
    );
  }

  async expectBucketConnection(bucket: string): Promise<void> {
    await humanClick(this.page.getByRole('tab', { name: /Connections/i }));
    await expect(
      this.page.getByTestId('source-connection-list-table'),
    ).toContainText(bucket, { timeout: 30_000 });
  }

  // ── Models ▸ Source Models / Target Models (오브젝트 스토리지 모델) ──────────
  //
  // 오브젝트 스토리지 모델은 cm-damselfly 에 인프라·SW 모델과 함께 저장되고 같은 목록에 나온다.
  // 목록 선택·계획 모델 저장·단계/부모 확인은 ModelsPage 를 그대로 쓴다.

  /**
   * 소스 서비스 상세의 Collect Object Storage 로 그 서비스의 버킷을 수집하고, 열린 수집 결과 창에서
   * Convert → Save 로 저장한다(인프라·SW 와 같은 흐름). 버킷 설정은 손으로 넣지 않는다.
   * 저장하면 수집 원본은 "{이름}-source" 소스 모델, 입력한 이름은 그 아래 계획 모델이 된다.
   * 소스 모델의 ID 를 돌려준다.
   */
  async createSourceModel(
    group: string,
    bucket: string,
    name: string,
  ): Promise<string> {
    const sources = new SourceServicesPage(this.page);
    await sources.gotoCloud();
    await sources.selectGroup(group);
    await this.collectFromGroupDetail();
    await this.expectBucketInCollectViewer(bucket);
    await sources.saveCollectedObjectStorageAsSourceModel(name);
    await new ModelsPage(this.page).gotoSourceModels();
    return this.selectedModelId(`${name}-source`);
  }

  /** 목록에서 그 모델을 골라 상세가 가리키는 모델 ID 를 읽는다. */
  async selectedModelId(name: string): Promise<string> {
    const models = new ModelsPage(this.page);
    await models.selectModel(name);
    const detail = this.page.getByTestId('source-model-detail');
    await expect(detail).toContainText(name, { timeout: 15_000 });
    return (await detail.getAttribute('data-model-id')) ?? '';
  }

  /**
   * 소스·계획 모델 상세 아래 버킷 표에 그 버킷이 *수집한 값*으로 들어 있다.
   * 수집하지 않은 값은 '-' 로 남으므로, 버저닝이 on/off 이고 크기가 채워졌는지로 판정한다.
   */
  async expectCollectedBucketInModel(
    name: string,
    bucket: string,
  ): Promise<void> {
    const models = new ModelsPage(this.page);
    await models.gotoSourceModels();
    await models.selectModel(name);
    // The bucket list sits in the Buckets tab beside Details.
    await humanClick(this.page.getByRole('tab', { name: /^\s*Buckets\s*$/ }));
    const row = this.page
      .getByTestId('os-model-buckets')
      .getByTestId(`os-model-bucket-${bucket}`);
    await expect(row).toBeVisible({ timeout: 15_000 });
    // The marker in the bucket's name cell carries the collected values it is judged by.
    expect(
      await row.getAttribute('data-versioning'),
      '버저닝이 수집되지 않았다',
    ).toMatch(/^(on|off)$/);
    expect(
      await row.getAttribute('data-size'),
      '크기가 수집되지 않았다',
    ).not.toBe('-');
    // Back to Details: the steps that follow (recommend link, lineage) read that tab.
    await humanClick(this.page.getByRole('tab', { name: /^\s*Details\s*$/ }));
  }

  /**
   * 연결 목록에서 그 버킷 연결을 연다(CSP 버킷 연결은 이름이 곧 버킷이고, MinIO 연결은 이름을 따로 준다). Information 은 소스 서비스에서 마지막으로 수집한 결과를 읽어
   * 보여 준다(연결 단위 버킷 수집은 없다). 수집돼 있으면 상태가 success 가 된다.
   */
  async openBucketConnection(
    bucket: string,
    connectionName = bucket,
  ): Promise<void> {
    await this.expectBucketConnection(connectionName);
    await humanClick(
      this.page
        .getByTestId('source-connection-list-table')
        .getByRole('row', { name: new RegExp(connectionName) })
        .first(),
    );
    await expect(this.page.getByTestId('bucket-collect-name')).toHaveText(
      bucket,
      { timeout: 15_000 },
    );
    await expect(
      this.page.getByTestId('bucket-collect-status'),
    ).toHaveAttribute('data-status', 'success', { timeout: 60_000 });
  }

  async expectNoConnectionCollect(): Promise<void> {
    await expect(this.page.getByTestId('bucket-collect')).toBeVisible();
    await expect(this.page.getByTestId('bucket-collect-run')).toHaveCount(0);
  }

  /** 수집 결과 창을 Cancel 로 닫는다. */
  async closeCollectViewer(): Promise<void> {
    await humanClick(this.page.getByTestId('source-refine-cancel'));
    await expect(this.page.getByTestId('source-refine-cancel')).toBeHidden({
      timeout: 15_000,
    });
  }

  async expectCollectedSettingsShown(): Promise<void> {
    await expect(this.page.getByTestId('bucket-collect-versioning')).toHaveText(
      /^\s*(on|off)\s*$/,
    );
    await expect(this.page.getByTestId('bucket-collect-size')).not.toHaveText(
      /^\s*-\s*$/,
    );
  }

  /** 연결 정보의 Save as Source Model 로 수집 결과 창을 열고 Convert → Save 로 저장한다. 다시 수집하지 않는다. */
  async saveSourceModelFromConnection(
    bucket: string,
    name: string,
  ): Promise<void> {
    await humanClick(this.page.getByTestId('bucket-collect-save-model'));
    await this.expectBucketInCollectViewer(bucket);
    await new SourceServicesPage(
      this.page,
    ).saveCollectedObjectStorageAsSourceModel(name);
  }

  /** 소스 서비스 상세(Detail 탭)의 Collect Object Storage 를 누르면 버킷을 수집한 뒤 수집 결과 창이 열린다. */
  async collectFromGroupDetail(): Promise<void> {
    await humanClick(this.page.getByRole('tab', { name: /Detail/i }).first());
    const button = this.page.getByTestId('source-group-collect-os');
    await expect(button).toBeVisible({ timeout: 30_000 });
    // 버킷 연결이 있으면 사유가 비어 있다(미리내 버튼 비활성은 클래스뿐이라 사유로 본다).
    await expect(
      this.page.getByTestId('source-group-collect-os-trigger'),
    ).toHaveAttribute('data-disabled-reason', '', { timeout: 30_000 });
    await humanClick(button);
    await new SourceServicesPage(this.page).expectCollectViewerOpen();
  }

  /** 수집 결과 창 왼쪽(Meta)에 그 버킷이 수집돼 있다. */
  async expectBucketInCollectViewer(bucket: string): Promise<void> {
    await new SourceServicesPage(this.page).expectCollectViewerOpen();
    await expect(this.page.getByTestId('source-meta-json')).toContainText(
      bucket,
      { timeout: 30_000 },
    );
  }

  /** 수집 결과 창에서 Convert → Save 로 저장한다. 창이 닫히면 끝난다. */
  async saveFromCollectViewer(name: string): Promise<void> {
    await new SourceServicesPage(
      this.page,
    ).saveCollectedObjectStorageAsSourceModel(name);
  }

  /** 계획 모델 상세의 View Recommended List 로 추천 창을 열고, 같은 CSP·리전으로 추천받아 목표 모델로 저장한다. */
  async recommendAndSaveTargetModel(
    planningModel: string,
    provider: string,
    region: string,
    targetModel: string,
  ): Promise<void> {
    const models = new ModelsPage(this.page);
    await models.gotoSourceModels();
    await models.selectModel(planningModel);
    await humanClick(this.page.getByTestId('source-detail-view-recommend'));
    await expect(this.page.getByTestId('os-recommend-body')).toBeVisible({
      timeout: 15_000,
    });
    const dropdown = this.page.getByTestId('os-recommend-provider');
    await humanClick(dropdown);
    await humanClick(
      dropdown
        .locator('.p-context-menu-item', {
          hasText: new RegExp(`^\\s*${provider}\\s*$`),
        })
        .first(),
    );
    await new RegionSelectControl(this.page, 'os-recommend-region').pick(
      region,
    );
    // Before Recommend the Save button is locked; the window says what to do next.
    await expect(this.page.getByTestId('os-recommend-next-step')).toBeVisible();
    // The note names only what is turned off; it no longer says so for a provider that keeps all.
    await expect(this.page.getByTestId('os-recommend-support')).toContainText(
      provider,
    );
    await this.expectRecommendRowAligned();
    await humanClick(this.page.getByTestId('os-recommend-run'));
    await expect(this.page.getByTestId('os-recommend-table')).toBeVisible({
      timeout: 120_000,
    });
    // As on the infra and software recommendations: "Save as a Target Model" asks for the name
    // (and description) in its own form, and saving closes the recommendation.
    await humanClick(this.page.getByTestId('os-recommend-save'));
    await humanFill(
      this.page.locator(
        'input[data-testid="model-name-input"], textarea[data-testid="model-name-input"]',
      ),
      targetModel,
    );
    await humanClick(this.page.getByTestId('model-name-save'));
    await expect(this.page.getByTestId('os-recommend-body')).toHaveCount(0, {
      timeout: 30_000,
    });
  }

  /**
   * 추천 창의 Recommend 버튼이 공급자·리전 칸과 같은 높이에 있다.
   * 칸의 아래 여백(도움말 자리) 때문에 버튼만 16px 내려가 있던 것을 다시 잡는다.
   */
  async expectRecommendRowAligned(): Promise<void> {
    const region = await this.page
      .getByTestId('os-recommend-provider')
      .first()
      .boundingBox();
    const button = await this.page
      .getByTestId('os-recommend-run')
      .first()
      .boundingBox();
    expect(region && button, '추천 창의 칸 위치를 읽지 못했다').toBeTruthy();
    expect(
      Math.abs((region?.y ?? 0) - (button?.y ?? 0)),
      'Recommend 버튼이 공급자·리전 칸과 같은 높이에 있지 않다',
    ).toBeLessThanOrEqual(2);
  }

  /** 목표 모델 상세가 가리키는 계획 모델 ID (계보). */
  async targetModelPlanningId(targetModel: string): Promise<string> {
    const models = new ModelsPage(this.page);
    await models.gotoTargetModels();
    await models.selectModel(targetModel);
    const parent = this.page.getByTestId('target-detail-parent');
    await expect(parent).toBeVisible({ timeout: 15_000 });
    return (await parent.innerText()).trim();
  }

  private async openMigrate(targetModel: string): Promise<void> {
    const models = new ModelsPage(this.page);
    await models.gotoTargetModels();
    await models.selectModel(targetModel);
    await humanClick(this.page.getByTestId('target-migrate-buckets'));
    await expect(this.page.getByTestId('os-migrate-body')).toBeVisible({
      timeout: 15_000,
    });
  }

  /** 목표 모델에서 Migrate Buckets 로 버킷을 만들고 Success/Error 가 정해질 때까지 지켜본다. */
  async migrateFromTargetModel(
    targetModel: string,
    nameSeed: string,
  ): Promise<string> {
    await this.openMigrate(targetModel);
    await humanFill(this.input('os-migrate-name-seed'), nameSeed);
    await humanClick(this.confirmButton('os-migrate-start'));
    const status = this.page.getByTestId('os-migrate-status');
    await expect(status).toHaveAttribute('data-status', /Success|Error/, {
      timeout: 600_000,
    });
    const result = (await status.getAttribute('data-status')) ?? '';
    if (result === 'Success') {
      await humanClick(this.page.getByTestId('os-migrate-go-workloads'));
      await expect(this.page.getByTestId('object-storages-header')).toBeVisible(
        { timeout: 30_000 },
      );
    }
    return result;
  }

  /**
   * 버킷 이름 규칙에 맞지 않는 접두어는 cm-beetle 로 보내기 전에 막는다. 미리내 버튼
   * 비활성은 클래스뿐이라(§1.6) 눌러 보고 요청이 나가지 않는 것으로 판정한다.
   */
  async expectInvalidNameSeedBlocked(
    targetModel: string,
    nameSeed: string,
  ): Promise<void> {
    await this.openMigrate(targetModel);
    // A valid prefix shows at once in the names the buckets will get ("mig" -> "mig-<name>").
    const toCreate = this.page
      .locator('[data-testid^="os-migrate-bucket-name-"]')
      .first();
    const recommendedName = ((await toCreate.textContent()) ?? '').trim();
    await humanFill(this.input('os-migrate-name-seed'), 'mig');
    await expect(toCreate).toHaveText(`mig-${recommendedName}`);
    await humanFill(this.input('os-migrate-name-seed'), nameSeed);
    await expect(
      this.page.getByTestId('os-migrate-name-seed-error'),
    ).toContainText('lowercase letters');
    const calls: string[] = [];
    const listener = (r: { url(): string; method(): string }) => {
      if (r.method() === 'POST' && /MigrateObjectStorage/i.test(r.url()))
        calls.push(r.url());
    };
    this.page.on('request', listener);
    await this.confirmButton('os-migrate-start').click({ force: true });
    await this.page.waitForTimeout(2_000);
    this.page.off('request', listener);
    expect(calls).toEqual([]);
    await expect(
      this.page.getByTestId('os-migrate-status'),
    ).not.toHaveAttribute('data-status', /Handling|Error|Success/);
    await humanClick(this.confirmButton('os-migrate-cancel'));
    await expect(this.page.getByTestId('os-migrate-body')).toHaveCount(0, {
      timeout: 15_000,
    });
  }

  /**
   * 모델 목록에서 그 모델을 골라 삭제한다. 다른 모델이 계보로 가리키는 모델은 cm-damselfly 가
   * 거절하므로 목표 → 계획 → 소스 순서로 지운다.
   */
  async deleteModel(kind: 'source' | 'target', name: string): Promise<void> {
    const models = new ModelsPage(this.page);
    if (kind === 'source') await models.gotoSourceModels();
    else await models.gotoTargetModels();
    await models.selectModel(name);
    await humanClick(this.page.getByTestId('model-list-delete'));
    await humanClick(this.confirmButton('model-list-delete-confirm'));
    // Match the row by a cell equal to the name: a planning model's name is the prefix of its
    // source model's ("{name}-source"), so a row-text match would keep finding the source row.
    await expect(
      this.page
        .getByTestId('model-list-table')
        .getByRole('row')
        .filter({ has: this.page.getByRole('cell', { name, exact: true }) }),
    ).toHaveCount(0, { timeout: 30_000 });
  }
}
