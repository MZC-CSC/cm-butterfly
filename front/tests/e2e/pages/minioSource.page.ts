import { Locator, Page, expect } from '@playwright/test';
import { humanClick, humanFill } from '../support/humanize';
import type { MinioAccess } from '../support/minioAccess';
import { SourceServicesPage } from './sourceServices.page';

/**
 * Source Services ▸ MinIO source service: registering it (type MinIO, provider) and adding the
 * buckets it reads as connections. Collecting is the same Collect Object Storage the cloud
 * source services use (ObjectStoragePage.collectFromGroupDetail).
 */
export class MinioSourcePage {
  constructor(private readonly page: Page) {}

  private input(testId: string): Locator {
    // A mirinae text input carries the testid on its wrapper and on the input (DESIGN-MIRINAE §1.3).
    return this.page
      .locator(
        `input[data-testid="${testId}"], textarea[data-testid="${testId}"]`,
      )
      .first();
  }

  private get confirmButton(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('source-service-confirm'),
    });
  }

  private get saveButton(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('minio-connection-save'),
    });
  }

  async register(name: string, provider = 'onprem'): Promise<void> {
    await new SourceServicesPage(this.page).goto();
    await humanClick(this.page.getByTestId('source-group-add'));
    await humanClick(
      this.page.getByTestId('source-service-type-minio').first(),
    );
    await expect(this.page.getByTestId('data-source-group-form')).toBeVisible({
      timeout: 15_000,
    });
    await expect(this.page.getByTestId('data-source-note')).toContainText(
      'Add the buckets to read as connections',
    );
    await humanFill(this.input('data-source-service-name'), name);
    const dropdown = this.page.getByTestId('data-source-provider').first();
    await humanClick(dropdown);
    await humanClick(
      dropdown
        .locator('.p-context-menu-item', {
          hasText: new RegExp(`^\\s*${provider}\\s*$`),
        })
        .first(),
    );
    await expect(dropdown).toHaveAttribute('data-value', provider);
    await humanClick(this.confirmButton);
    await expect(this.page.getByTestId('data-source-group-form')).toBeHidden({
      timeout: 30_000,
    });
  }

  async selectGroup(name: string): Promise<void> {
    const sources = new SourceServicesPage(this.page);
    await sources.goto();
    await sources.selectGroup(name);
  }

  /** Connections ▸ Add / Edit 로 MinIO 연결 창을 연다(연결을 고르지 않은 상태 = 추가). */
  async openAddConnection(): Promise<void> {
    await humanClick(this.page.getByRole('tab', { name: /Connections/i }));
    await humanClick(
      this.page.getByTestId('source-connection-add-edit').first(),
    );
    await expect(
      this.page.getByTestId('minio-connection-body'),
    ).toHaveAttribute('data-mode', 'add', { timeout: 15_000 });
  }

  async fillConnection(
    name: string,
    access: Partial<MinioAccess>,
  ): Promise<void> {
    await humanFill(this.input('minio-connection-name'), name);
    if (access.endpoint !== undefined)
      await humanFill(this.input('minio-connection-endpoint'), access.endpoint);
    if (access.accessKey)
      await humanFill(
        this.input('minio-connection-access-key'),
        access.accessKey,
      );
    if (access.secretKey)
      await humanFill(
        this.input('minio-connection-secret-key'),
        access.secretKey,
      );
    if (access.bucket)
      await humanFill(this.input('minio-connection-bucket'), access.bucket);
  }

  /** 저장 버튼이 잠겨 있다. 미리내 버튼의 비활성은 class 뿐이다(DESIGN-MIRINAE §1.6). */
  async expectSaveLocked(reason: RegExp): Promise<void> {
    await expect(this.saveButton).toHaveClass(/disabled/);
    await expect(this.page.getByTestId('minio-connection-error')).toHaveText(
      reason,
    );
  }

  async expectSaveOpen(): Promise<void> {
    await expect(this.saveButton).not.toHaveClass(/disabled/);
    await expect(this.page.getByTestId('minio-connection-error')).toHaveCount(
      0,
    );
  }

  async save(): Promise<void> {
    await humanClick(this.saveButton);
    await expect(this.page.getByTestId('minio-connection-body')).toBeHidden({
      timeout: 60_000,
    });
  }

  async cancel(): Promise<void> {
    await this.page.keyboard.press('Escape');
    if (await this.page.getByTestId('minio-connection-body').isVisible()) {
      await humanClick(
        this.page
          .locator('.p-button-modal button', { hasText: /Cancel/i })
          .first(),
      );
    }
    await expect(this.page.getByTestId('minio-connection-body')).toBeHidden({
      timeout: 15_000,
    });
  }

  /** 연결 목록에 그 연결이 오브젝트 스토리지 유형으로 보인다. */
  async expectConnectionAsObjectStorage(name: string): Promise<void> {
    const row = this.page
      .getByTestId('source-connection-list-table')
      .getByRole('row', { name: new RegExp(name) })
      .first();
    await expect(row).toContainText('Object storage', { timeout: 30_000 });
  }

  async deleteGroup(name: string): Promise<void> {
    const sources = new SourceServicesPage(this.page);
    await sources.goto();
    await sources.selectGroup(name);
    await sources.deleteSelectedGroup();
  }
}
