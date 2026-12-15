import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../support/fixtures';
import { CspSourcePage } from '../pages/cspSource.page';
import { SourceServicesPage } from '../pages/sourceServices.page';
import { cspAccess, testVm } from '../support/cspAccess';
import { uniqueName } from '../support/naming';

const { Given, When, Then } = createBdd(test);

// 이번 실행에서 만든 그룹 이름. 시나리오 안에서만 쓰고 마지막에 지운다.
let groupName = '';

Given('소스 서비스 등록 창에서 클라우드 유형을 고른다', async ({ page }) => {
  await new SourceServicesPage(page).gotoCloud();
  await new CspSourcePage(page).openCspRegistration();
});

Then('CSP 목록에 {string} 이 있다', async ({ page }, provider: string) => {
  await new CspSourcePage(page).expectProviderOffered(provider);
});

When('계정의 CSP 를 고르면', async ({ page }) => {
  await new CspSourcePage(page).selectProvider(cspAccess().provider);
});

Then('그 CSP 의 인증 항목이 입력 칸으로 나타난다', async ({ page }) => {
  expect(await new CspSourcePage(page).credentialFieldCount()).toBeGreaterThan(
    0,
  );
});

Then('인증 값을 넣기 전에는 등록 버튼이 잠겨 있다', async ({ page }) => {
  expect(await new CspSourcePage(page).isAddEnabled()).toBe(false);
});

When('이름·인증·리전을 모두 채우면', async ({ page }) => {
  groupName = uniqueName('e2e-csp');
  await new CspSourcePage(page).fill(groupName, cspAccess());
});

// 실제로 일어난 오입력(ap-northeast2)을 계정 리전에서 만든다 — 마지막 하이픈을 뺀다.
function withoutLastHyphen(region: string): string {
  const i = region.lastIndexOf('-');
  return i < 0 ? `${region}x` : region.slice(0, i) + region.slice(i + 1);
}

Then(
  '리전 이름의 하이픈을 하나 빼고 치면 고를 리전이 없다',
  async ({ page }) => {
    const typo = withoutLastHyphen(cspAccess().region);
    expect(await new CspSourcePage(page).region.matchesFor(typo)).toEqual([]);
  },
);

Then('계정 리전을 치면 그 리전이 남고 고를 수 있다', async ({ page }) => {
  const { region } = cspAccess();
  const control = new CspSourcePage(page).region;
  expect(await control.matchesFor(region)).toContain(region);
  await control.pick(region);
  expect(await control.value()).toBe(region);
});

Then('등록 버튼이 열린다', async ({ page }) => {
  expect(await new CspSourcePage(page).isAddEnabled()).toBe(true);
});

When('등록하면', async ({ page }) => {
  await new CspSourcePage(page).register();
});

Then('목록에 클라우드 유형으로 보인다', async ({ page }) => {
  await new CspSourcePage(page).expectGroupShownAsCloud(groupName, cspAccess());
});

// cm-honeybee 0.7.2 부터 존이 필요한 CSP(ibm·tencent·gcp·kt)만 region_keys 에 Zone 을 준다.
// 시험 계정(AWS)으로 양쪽을 다 보려고 그 응답의 region_keys 만 바꿔 끼운다. 리전·존 목록은
// 실제 계정에서 읽은 그대로다.
// Each scenario gets a new page, so the route is set once per page and the keys it answers with
// can change within a scenario (register as one kind, edit as the other).
let zoneKeys: string[] = [];
const routed = new WeakSet<object>();
async function answerRegionKeys(page: any, keys: string[]) {
  if (!routed.has(page)) {
    routed.add(page);
    await page.route('**/api/cm-honeybee/get-csp', async (route: any) => {
      const res = await route.fetch();
      const body = await res.json();
      const info = body?.responseData ?? body;
      if (info) info.region_keys = zoneKeys;
      await route.fulfill({ response: res, json: body });
    });
  }
  zoneKeys = keys;
}

Given(
  'cm-honeybee 가 이 CSP 는 존이 있어야 한다고 알려 준다',
  async ({ page }) => {
    await answerRegionKeys(page, ['Region', 'Zone']);
  },
);
When(
  'cm-honeybee 가 이 CSP 는 존이 있어야 한다고 알려 주고',
  async ({ page }) => {
    await answerRegionKeys(page, ['Region', 'Zone']);
  },
);
Given(
  'cm-honeybee 가 이 CSP 는 존을 쓰지 않는다고 알려 준다',
  async ({ page }) => {
    await answerRegionKeys(page, ['Region']);
  },
);

let pickedZone = '';
let registeredRegionName = '';

Then('존 칸은 비어 있고 등록 버튼이 잠겨 있다', async ({ page }) => {
  const csp = new CspSourcePage(page);
  expect(await csp.zoneValue()).toBe('');
  expect(await csp.isAddEnabled()).toBe(false);
});

Then('존 칸이 없고 등록 버튼이 열린다', async ({ page }) => {
  const csp = new CspSourcePage(page);
  await expect(page.getByTestId('csp-source-zone')).toHaveCount(0);
  expect(await csp.isAddEnabled()).toBe(true);
});

When('리전의 첫 번째 존을 고르면', async ({ page }) => {
  pickedZone = await new CspSourcePage(page).pickFirstZone();
  expect(pickedZone).not.toBe('');
});

Then('존 칸에 그 존이 들어 있다', async ({ page }) => {
  expect(await new CspSourcePage(page).zoneValue()).toBe(pickedZone);
});

When('다른 리전을 고르면', async ({ page }) => {
  const { region } = cspAccess();
  const control = new CspSourcePage(page).region;
  const other = (await control.allOptions()).find(r => r !== region);
  if (!other) throw new Error('계정 리전 말고 고를 리전이 없다');
  await control.pick(other);
});

Then('존 칸이 비워진다', async ({ page }) => {
  expect(await new CspSourcePage(page).zoneValue()).toBe('');
});

When('존을 고른 채 등록하면', async ({ page }) => {
  const sent = page.waitForRequest(
    req =>
      req.method() === 'POST' && req.url().includes('register-source-group'),
  );
  await new CspSourcePage(page).register();
  const body = (await sent).postDataJSON();
  registeredRegionName = body?.request?.region_name ?? '';
});

Then(
  '등록 요청의 리전이 리전과 존을 붙인 값이고 목록에도 그렇게 보인다',
  async ({ page }) => {
    const access = cspAccess();
    const expected = `${access.region}/${pickedZone}`;
    expect(registeredRegionName).toBe(expected);
    await new CspSourcePage(page).expectGroupShownAsCloud(
      groupName,
      access,
      expected,
    );
  },
);

let editBody: Record<string, any> = {};

When(
  '그 서비스의 편집 창에서 리전을 다시 불러와 첫 번째 존을 고르고 저장하면',
  async ({ page }) => {
    const csp = new CspSourcePage(page);
    await csp.openEdit(groupName);
    await csp.loadEditRegions();
    pickedZone = await csp.pickFirstEditZone();
    editBody = await csp.confirmEdit();
  },
);

Then(
  '수정 요청의 리전이 리전과 존을 붙인 값이고 목록에도 그렇게 보인다',
  async ({ page }) => {
    const access = cspAccess();
    const expected = `${access.region}/${pickedZone}`;
    expect(editBody.region_name).toBe(expected);
    expect(editBody.credential).toBeUndefined();
    await new CspSourcePage(page).expectGroupShownAsCloud(
      groupName,
      access,
      expected,
    );
  },
);

When('편집 창에서 크리덴셜 교체를 켜면', async ({ page }) => {
  const csp = new CspSourcePage(page);
  await csp.openEdit(groupName);
  await csp.setReplaceCredential();
});

Then('키를 넣기 전에는 저장 버튼이 잠겨 있다', async ({ page }) => {
  expect(await new CspSourcePage(page).isEditConfirmEnabled()).toBe(false);
});

When('계정 키를 모두 넣고 저장하면', async ({ page }) => {
  const csp = new CspSourcePage(page);
  await csp.fillEditCredential(cspAccess());
  expect(await csp.isEditConfirmEnabled()).toBe(true);
  editBody = await csp.confirmEdit();
});

Then('수정 요청에 크리덴셜 전체가 실린다', async () => {
  const keys = (editBody.credential ?? []).map((kv: any) => kv.key);
  expect(keys.length).toBe(2);
  expect(editBody.region_name).toBeTruthy();
});

let pickedVm = '';

When(
  '그 서비스의 연결 추가에서 계정의 VM 을 탐색해 시험용 VM 을 고른다',
  async ({ page }) => {
    await new SourceServicesPage(page).selectGroup(groupName);
    const csp = new CspSourcePage(page);
    await page.getByRole('tab', { name: /Connections/i }).click();
    await csp.openCspConnectionModal();
    pickedVm = await csp.discoverAndPick(testVm());
  },
);

Then(
  '연결 추가 창을 다시 열면 시험용 VM 이 등록됨으로 잠겨 있다',
  async ({ page }) => {
    const csp = new CspSourcePage(page);
    await csp.openCspConnectionModal();
    await csp.expectRegistered(testVm());
    await csp.closeConnectionModal();
  },
);

Then(
  '그 연결을 고르고 Add·Edit 로 설명을 바꾸면 목록에 반영된다',
  async ({ page }) => {
    await new CspSourcePage(page).editConnectionDescription(
      new RegExp(`vm-${testVm()}`),
      `edited by e2e ${groupName}`,
    );
  },
);

// The VM need not be reachable: the dialog under test is about what it keeps and what it sends.
When(
  '그 서비스의 연결 추가에서 시험용 VM 을 SSH 정보와 함께 고른다',
  async ({ page }) => {
    await new SourceServicesPage(page).selectGroup(groupName);
    const csp = new CspSourcePage(page);
    await page.getByRole('tab', { name: /Connections/i }).click();
    await csp.openCspConnectionModal();
    pickedVm = await csp.discoverAndPick(testVm());
    const key = process.env.TEST_SOURCE_PRIVATE_KEY ?? '';
    expect(key, 'TEST_SOURCE_PRIVATE_KEY 가 없다').toContain('PRIVATE KEY');
    await csp.enableSshForPicked('ubuntu', key);
  },
);

Then(
  '그 연결을 수정 창에서 그대로 저장하면 사용자·개인키는 비어 열리고 요청에서 빠진다',
  async ({ page }) => {
    const sent = await new CspSourcePage(page).saveVmEditUntouched(
      new RegExp(`vm-${testVm()}`),
    );
    expect(sent).not.toHaveProperty('user');
    expect(sent).not.toHaveProperty('private_key');
  },
);

When('추가하면', async ({ page }) => {
  await new CspSourcePage(page).addPickedResources();
});

// 커넥션 이름은 `vm-<자원ID>-<그룹ID 앞 8자리>` 다. 그룹 ID 는 화면이 정하므로 자원 ID 로 본다.
Then('고른 VM 이 커넥션 목록에 보인다', async ({ page }) => {
  await expect(page.getByTestId('source-connection-list-table')).toContainText(
    `vm-${pickedVm}`,
    { timeout: 30_000 },
  );
});

// 문구는 화면이 내보내는 사유 그대로가 아니라 핵심만 본다 — 문장을 다듬어도 깨지지 않게.
const NO_SSH = /SSH access/;

// SSH 없는 VM 은 에이전트로 읽을 수 없어 Collect SW 만 잠긴다. 인프라는 cm-honeybee 가 클라우드
// 쪽 정보로 수집하므로 Collect Infra 는 열려 있다(그룹 capabilities 의 isCollectInfra).
Then(
  '그룹의 Collect SW 에 마우스를 올리면 SSH 가 없다는 사유가 보인다',
  async ({ page }) => {
    const csp = new CspSourcePage(page);
    await csp.openGroupDetailTab();
    await csp.expectCollectReasonOnHover(
      'source-group-collect-sw-trigger',
      'source-group-collect-sw',
      NO_SSH,
    );
  },
);

Then(
  '잠긴 Collect SW 를 눌러도 수집 요청이 나가지 않는다',
  async ({ page }) => {
    await new CspSourcePage(page).expectGroupSoftwareCollectSendsNothing();
  },
);

Then(
  '그룹의 Collect Infra 로 수집하면 클라우드 정보로 그 VM 이 노드로 들어온다',
  async ({ page }) => {
    await new CspSourcePage(page).collectGroupInfraAndExpectNode(testVm());
  },
);

Then('그 연결의 Collect Infra 도 열려 있다', async ({ page }) => {
  const csp = new CspSourcePage(page);
  await csp.openConnectionInfraCollect(new RegExp(`vm-${testVm()}`));
  await csp.expectCollectOpen('collect-infra-trigger');
});

Then('만든 CSP 소스 서비스를 지운다', async ({ page }) => {
  const sources = new SourceServicesPage(page);
  await sources.selectGroup(groupName);
  await sources.deleteSelectedGroup();
});

// 리전은 입력한 인증으로 그 계정에서 읽어 온다 — 인증이 없으면 읽을 수 없다.
// aws 는 버킷도 기본 인증으로 읽으므로 cm-honeybee 가 선택 키를 주지 않는다 — 칸이 없어야 한다.
Then('aws 에는 버킷용 선택 키 칸이 없다', async ({ page }) => {
  await new CspSourcePage(page).expectNoOptionalFields();
});

Then('인증 값을 넣기 전에는 리전을 불러올 수 없다', async ({ page }) => {
  expect(await new CspSourcePage(page).isLoadRegionsEnabled()).toBe(false);
});

When('인증 값을 넣고 계정의 리전을 불러오면', async ({ page }) => {
  const csp = new CspSourcePage(page);
  await csp.fillCredential(cspAccess());
  expect(await csp.isLoadRegionsEnabled()).toBe(true);
  await csp.loadRegions();
});

When('{string} CSP 를 고르면', async ({ page }, provider: string) => {
  await new CspSourcePage(page).selectProvider(provider);
});

Then(
  '버킷용 선택 키 {int}개가 필수 항목과 따로 보인다',
  async ({ page }, n: number) => {
    expect(await new CspSourcePage(page).optionalFieldCount()).toBe(n);
  },
);

When('선택 키를 하나만 넣으면', async ({ page }) => {
  await new CspSourcePage(page).fillOptional(0, 'e2e-only-one-key');
});

Then(
  '둘 다 넣거나 비우라는 안내가 보이고 등록 버튼이 잠겨 있다',
  async ({ page }) => {
    const csp = new CspSourcePage(page);
    await csp.expectOptionalPairError();
    expect(await csp.isAddEnabled()).toBe(false);
  },
);

let manualBucket = '';

When(
  '그 서비스의 연결 추가에서 계정에 없는 버킷 이름을 직접 넣어 추가하면',
  async ({ page }) => {
    await new SourceServicesPage(page).selectGroup(groupName);
    const csp = new CspSourcePage(page);
    await page.getByRole('tab', { name: /Connections/i }).click();
    await csp.openCspConnectionModal();
    await csp.chooseResourceType('Object Storage');
    manualBucket = uniqueName('e2e-no-such-bucket');
    await csp.enterResourceByHand(manualBucket);
    refusal = await csp.addPickedResourcesExpectingRefusal();
  },
);

let refusal = '';

Then('계정에 없는 자원이라 등록되지 않았다는 오류가 보인다', async () => {
  expect(refusal).toContain(manualBucket);
});

Then('그 버킷은 커넥션 목록에 없다', async ({ page }) => {
  const csp = new CspSourcePage(page);
  await csp.closeConnectionModal();
  await expect(
    page.getByTestId('source-connection-list-table'),
  ).not.toContainText(manualBucket);
});

Then('VM 연결의 수정 창에는 SSH 입력 칸이 있다', async ({ page }) => {
  await new CspSourcePage(page).expectVmEditOffersSsh(
    new RegExp(`vm-${testVm()}`),
  );
});
