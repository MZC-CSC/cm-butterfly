import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../support/fixtures';
import { SourceServicesPage } from '../pages/sourceServices.page';
import { uniqueName } from '../support/naming';

const { Given, When, Then } = createBdd(test);

/**
 * Importing connections from a file: the wrong-file paths and the hand-entered connections.
 *
 * No group is created. The registration request is cut off before it reaches the server and only
 * its body is read - what would have been sent is the thing to check.
 */

/** A value for each column, so a header alone is enough to write a file. Dummy address: nothing connects. */
const SAMPLE_VALUE: Record<string, string> = {
  name: 'e2e-import-conn',
  description: '',
  ip_address: '10.0.0.1',
  ssh_port: '22',
  port: '2222',
  SSH_PORT: '2222',
  user: 'ubuntu',
  password: 'e2e-dummy-pass',
  private_key: '',
};

function fileFor(header: string): string {
  const columns = header.split(',');
  const row = columns.map(c => SAMPLE_VALUE[c] ?? 'x').join(',');
  return `${header}\n${row}\n`;
}

Given('연결 정보를 넣을 새 소스그룹 창을 연다', async ({ page }) => {
  await new SourceServicesPage(page).startGroupWithConnections(
    `${uniqueName('e2e-import-group')}-${Date.now().toString(36)}`,
  );
});

When(
  '머리글이 {string} 인 연결 파일을 가져오면',
  async ({ page }, header: string) => {
    await new SourceServicesPage(page).importConnectionFile(
      'connections.csv',
      fileFor(header),
    );
  },
);

Then('파일 문제로 {string} 이 보인다', async ({ page }, text: string) => {
  await expect(new SourceServicesPage(page).importFileErrors).toContainText(
    text,
    { timeout: 15_000 },
  );
});

When(
  '개인 키를 {string} 으로 이어 한 줄에 쓴 연결 파일을 가져오면',
  async ({ page }, escape: string) => {
    // The two characters backslash and n, as a key pasted onto one line carries them.
    const key = [
      '-----BEGIN E2E DUMMY KEY-----',
      'dummy-key-body-line',
      '-----END E2E DUMMY KEY-----',
    ].join(escape);
    const csv =
      'name,ip_address,ssh_port,user,private_key\n' +
      `e2e-key-conn,10.0.0.1,22,ubuntu,${key}\n`;
    await new SourceServicesPage(page).importConnectionFile('key.csv', csv);
  },
);

Then('가져온 연결이 {int}건 보인다', async ({ page }, count: number) => {
  await expect(new SourceServicesPage(page).importCount).toContainText(
    `${count} connection`,
    { timeout: 15_000 },
  );
});

Then('등록 요청의 개인 키는 실제 줄바꿈으로 나뉘어 있다', async ({ page }) => {
  const body = await new SourceServicesPage(page).captureRegisterRequest();
  const connections =
    body?.request?.connection_info ?? body?.connection_info ?? [];
  expect(connections.length, '등록 요청에 연결이 없다').toBe(1);
  const key: string = connections[0].private_key ?? '';
  expect(key, '개인 키가 줄바꿈으로 나뉘지 않았다').toContain(
    '-----BEGIN E2E DUMMY KEY-----\ndummy-key-body-line\n',
  );
  expect(key, '개인 키에 역슬래시와 n 이 그대로 남았다').not.toContain('\\n');
  // Only the template columns are sent.
  expect(Object.keys(connections[0]).sort()).toEqual(
    [
      'description',
      'ip_address',
      'name',
      'password',
      'private_key',
      'ssh_port',
      'user',
    ].sort(),
  );
});

Given('손으로 {string} 연결을 넣어 둔다', async ({ page }, name: string) => {
  const src = new SourceServicesPage(page);
  await src.addConnectionByHand({
    name,
    ip: '10.0.0.2',
    sshPort: 22,
    user: 'ubuntu',
    password: 'e2e-dummy-pass',
  });
  await expect.poll(() => src.connectionNamesShown()).toContain(name);
});

Then('손으로 넣은 연결을 바꿀지 묻는다', async ({ page }) => {
  await expect(new SourceServicesPage(page).importReplaceConfirm).toBeVisible({
    timeout: 10_000,
  });
});

When('손으로 넣은 연결을 그대로 두기로 하면', async ({ page }) => {
  await new SourceServicesPage(page).answerImportReplace(false);
});

When('손으로 넣은 연결을 파일로 바꾸기로 하면', async ({ page }) => {
  const src = new SourceServicesPage(page);
  await expect(src.importReplaceConfirm).toBeVisible({ timeout: 10_000 });
  await src.answerImportReplace(true);
});

Then('연결 이름 칸에 {string} 이 남아 있다', async ({ page }, name: string) => {
  expect(await new SourceServicesPage(page).connectionNamesShown()).toContain(
    name,
  );
});
