import { createBdd } from 'playwright-bdd';
import { expect, type Page } from '@playwright/test';
import { test } from '../support/fixtures';
import { ModelsPage } from '../pages/models.page';
import { humanClick } from '../support/humanize';
import { uniqueName } from '../support/naming';

const { When, Then } = createBdd(test);

/**
 * The tab beside Details that shows what a model holds (Servers, Buckets or Software).
 * Judged by what the table shows, not by which tab looks selected.
 */
async function openContentTab(page: Page, tab: string) {
  await humanClick(
    page.getByRole('tab', { name: new RegExp(`^\\s*${tab}\\s*$`) }),
  );
  await expect(
    page.getByTestId(`model-contents-${tab.toLowerCase()}`),
  ).toBeVisible({
    timeout: 15_000,
  });
}

/** The cells of the first server row, in column order. */
async function firstServerRow(page: Page): Promise<string[]> {
  // The row marker sits in the name cell; the row is the one that holds it.
  const row = page
    .locator('tbody tr', {
      has: page.locator(
        '[data-testid^="model-server-"]:not([data-testid^="model-server-ports"])',
      ),
    })
    .first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  return (await row.locator('td').allInnerTexts()).map(t => t.trim());
}

When('모델의 {string} 탭을 열면', async ({ page }, tab: string) => {
  await openContentTab(page, tab);
});

When(
  '{string} 타깃 모델의 {string} 탭을 열면',
  async ({ page }, name: string, tab: string) => {
    const models = new ModelsPage(page);
    await models.gotoTargetModels();
    await models.selectModel(uniqueName(name));
    await openContentTab(page, tab);
  },
);

// Hostname | Machine ID | OS | vCPU / Memory | Spec | Listening ports
Then('서버 목록에 호스트명과 OS 가 채워져 있다', async ({ page }) => {
  const [hostname, machineId, os, cpuMemory] = await firstServerRow(page);
  expect(hostname, '호스트명이 비어 있다').not.toBe('-');
  expect(machineId, 'Machine ID 가 비어 있다').not.toBe('-');
  expect(os, 'OS 가 비어 있다').not.toBe('-');
  expect(cpuMemory, 'vCPU / Memory 가 비어 있다').toMatch(/vCPU \/ .* GiB/);
});

// Node group | Source machine | OS | vCPU / Memory | Spec | Open ports
Then('서버 목록의 스펙과 열린 포트가 채워져 있다', async ({ page }) => {
  const [, sourceMachine, os, , spec, ports] = await firstServerRow(page);
  expect(sourceMachine, '어느 소스 서버에서 왔는지가 비어 있다').not.toBe('-');
  expect(os, 'OS 가 비어 있다').not.toBe('-');
  expect(spec, '스펙이 비어 있다').not.toBe('-');
  expect(ports, '열린 포트가 비어 있다').not.toBe('-');
});
