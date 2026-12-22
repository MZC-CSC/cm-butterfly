import { createBdd } from 'playwright-bdd';
import { expect } from '@playwright/test';
import { test } from '../support/fixtures';
import { ObjectStoragePage } from '../pages/objectStorage.page';
import { CspSourcePage } from '../pages/cspSource.page';
import { SourceServicesPage } from '../pages/sourceServices.page';
import { ModelsPage } from '../pages/models.page';
import { cspAccess, testBucket } from '../support/cspAccess';
import { uniqueName } from '../support/naming';
import { resolveParam } from '../support/scenarioParams';
import { remember } from '../support/handoff';

const { Given, When, Then } = createBdd(test);

// 이번 실행에서 만든 것. 시나리오 끝에서 지운다.
const run = {
  group: '',
  sourceModel: '',
  sourceModelId: '',
  // 수집해 저장할 때 소스 모델과 함께 만들어지는 계획 모델의 이름(입력한 이름 그대로).
  collectedPlanningModel: '',
  planningModel: '',
  planningModelId: '',
  targetModel: '',
  bucketsBefore: [] as string[],
  created: [] as string[],
  // True when the cloud source service was handed to us (TEST_OS_SOURCE_GROUP): never deleted.
  borrowed: false,
};

Given('오브젝트 스토리지 화면을 연다', async ({ page }) => {
  await new ObjectStoragePage(page).open();
});

Then('이행된 버킷 목록이 보인다', async ({ page }) => {
  await new ObjectStoragePage(page).expectMigratedList();
});

Then('이행된 버킷 목록만 보이고 직접 시험 단계는 없다', async ({ page }) => {
  const os = new ObjectStoragePage(page);
  await os.expectMigratedList();
  await os.expectNoDirectFlow();
});

When('System 의 Develop 화면을 열면', async ({ page }) => {
  await new ObjectStoragePage(page).openDevelop();
});

Then(
  '오브젝트 스토리지 직접 시험 단계 3개가 탭으로 보인다',
  async ({ page }) => {
    await new ObjectStoragePage(page).expectDirectFlowTabs();
  },
);

Then(
  '목표 모델의 버킷 만들기에서 버킷 이름 규칙에 맞지 않는 접두어는 요청 없이 막힌다',
  async ({ page }) => {
    await new ObjectStoragePage(page).expectInvalidNameSeedBlocked(
      run.targetModel,
      'Mig_01',
    );
  },
);

Given('시험용 계정으로 클라우드 소스 서비스를 등록한다', async ({ page }) => {
  // 이 스텝이 시나리오의 시작이다. 앞 시나리오가 남긴 이름이 정리 단계로 넘어가지 않게 비운다.
  Object.assign(run, {
    group: '',
    sourceModel: '',
    sourceModelId: '',
    planningModel: '',
    planningModelId: '',
    targetModel: '',
    bucketsBefore: [],
    created: [],
    borrowed: false,
  });
  // Where the cloud's credential is not ours (the consortium's environment), the service it registered
  // for us is used and never deleted (2026-12-14).
  const given = process.env.TEST_OS_SOURCE_GROUP;
  if (given) {
    run.group = given;
    run.borrowed = true;
    const sources = new SourceServicesPage(page);
    await sources.gotoCloud();
    await sources.selectGroup(given);
    return;
  }
  const access = cspAccess();
  run.group = uniqueName('e2e-os-csp');
  const sources = new SourceServicesPage(page);
  const csp = new CspSourcePage(page);
  await sources.gotoCloud();
  await csp.openCspRegistration();
  await csp.selectProvider(access.provider);
  await csp.fill(run.group, access);
  await csp.register();
  await csp.expectGroupShownAsCloud(run.group, access);
});

When(
  '소스 서비스 상세에서 버킷을 스캔해 시험용 버킷을 등록하면',
  async ({ page }) => {
    await new ObjectStoragePage(page).scanAndRegisterBucket(
      run.group,
      testBucket(),
    );
  },
);

Then('그 버킷이 커넥션 목록에 보인다', async ({ page }) => {
  await new ObjectStoragePage(page).expectBucketConnection(testBucket());
});

When(
  '소스 서비스에서 그 버킷을 수집해 오브젝트 스토리지 소스 모델을 만들면',
  async ({ page }) => {
    // 입력한 이름은 계획 모델이 되고, 수집 원본은 "{이름}-source" 소스 모델로 저장된다.
    const name = uniqueName('e2e-os-src');
    run.sourceModel = `${name}-source`;
    run.collectedPlanningModel = name;
    run.sourceModelId = await new ObjectStoragePage(page).createSourceModel(
      run.group,
      testBucket(),
      name,
    );
    expect(run.sourceModelId).not.toBe('');
  },
);

Then('그 소스 모델에 그 버킷이 수집한 설정으로 들어 있다', async ({ page }) => {
  await new ObjectStoragePage(page).expectCollectedBucketInModel(
    run.sourceModel,
    testBucket(),
  );
});

Then('그 소스 모델에서는 추천을 받을 수 없다', async ({ page }) => {
  const models = new ModelsPage(page);
  await models.gotoSourceModels();
  await models.expectSourceModelReadOnly(run.sourceModel);
});

/**
 * "만약 수집할 때 함께 만들어진 계획 모델을 쓰면"
 * → 수집 결과를 저장하면 계획 모델이 소스 모델과 함께 만들어지므로(2026-11-17), 새로 저장하지 않고 그것을 쓴다.
 */
When('수집할 때 함께 만들어진 계획 모델을 쓰면', async ({ page }) => {
  expect(run.collectedPlanningModel, '수집해 저장한 모델이 없다').not.toBe('');
  run.planningModel = run.collectedPlanningModel;
  const models = new ModelsPage(page);
  await models.gotoSourceModels();
  run.planningModelId = await new ObjectStoragePage(page).selectedModelId(
    run.planningModel,
  );
  expect(run.planningModelId).not.toBe('');
});

When('그 소스 모델을 계획 모델로 저장하면', async ({ page }) => {
  run.planningModel = uniqueName('e2e-os-plan');
  const models = new ModelsPage(page);
  await models.gotoSourceModels();
  await models.selectModel(run.sourceModel);
  await models.saveAsSourceModel(run.planningModel);
  run.planningModelId = await new ObjectStoragePage(page).selectedModelId(
    run.planningModel,
  );
  expect(run.planningModelId).not.toBe('');
});

Then('계획 모델이 그 소스 모델에서 나온 것으로 보인다', async ({ page }) => {
  const models = new ModelsPage(page);
  await models.expectSourceDetailStage(run.planningModel, 'Planning');
  await models.expectDerivedFrom(run.planningModel, run.sourceModelId);
});

When(
  '계획 모델에서 같은 CSP·리전으로 추천받아 목표 모델로 저장하면',
  async ({ page }) => {
    const access = cspAccess();
    run.targetModel = uniqueName('e2e-os-tgt');
    await new ObjectStoragePage(page).recommendAndSaveTargetModel(
      run.planningModel,
      access.provider,
      access.region,
      run.targetModel,
    );
  },
);

// The integration scenario moves the bucket to a cloud of the run's choosing, not the source's.
When(
  '계획 모델에서 {string} {string} 로 추천받아 목표 모델로 저장하면',
  async ({ page }, cspParam: string, regionParam: string) => {
    run.targetModel = uniqueName('e2e-os-tgt');
    await new ObjectStoragePage(page).recommendAndSaveTargetModel(
      run.planningModel,
      resolveParam(cspParam),
      resolveParam(regionParam),
      run.targetModel,
    );
  },
);

When('그 버킷 연결의 정보에서 수집하면', async ({ page }) => {
  await new ObjectStoragePage(page).collectFromConnection(testBucket());
});

Then('수집한 버킷 설정이 그 자리에 보인다', async ({ page }) => {
  await new ObjectStoragePage(page).expectCollectedSettingsShown();
});

When('그 자리에서 소스 모델로 저장하면', async ({ page }) => {
  // 입력한 이름은 계획 모델이 되고, 수집 원본은 "{이름}-source" 소스 모델로 저장된다.
  const name = uniqueName('e2e-os-conn');
  run.sourceModel = `${name}-source`;
  run.collectedPlanningModel = name;
  await new ObjectStoragePage(page).saveSourceModelFromConnection(
    testBucket(),
    name,
  );
});

Then('목표 모델이 그 계획 모델을 계보로 가리킨다', async ({ page }) => {
  const parent = await new ObjectStoragePage(page).targetModelPlanningId(
    run.targetModel,
  );
  expect(parent).toBe(run.planningModelId);
});

When('목표 모델에서 버킷을 만들면', async ({ page }) => {
  const os = new ObjectStoragePage(page);
  await os.open();
  run.bucketsBefore = await os.migratedBucketIds();
  // A bucket made here can be the source of the next hop (a chain of clouds). Each hop puts its
  // prefix in front of the name it was given, so a chain needs a short prefix per hop to stay
  // within the 63 characters a bucket name allows (E2E_OS_NAME_SEED).
  const status = await os.migrateFromTargetModel(
    run.targetModel,
    process.env.E2E_OS_NAME_SEED || uniqueName('cmig').replace(/-/g, ''),
  );
  expect(status).toBe('Success');
});

Then('새 버킷이 이행된 버킷 목록에 보이고 비어 있다', async ({ page }) => {
  const os = new ObjectStoragePage(page);
  const after = await os.migratedBucketIds();
  run.created = after.filter(id => !run.bucketsBefore.includes(id));
  expect(run.created.length).toBeGreaterThan(0);
  remember('os:created', JSON.stringify(run.created));
  for (const id of run.created) await os.expectBucketEmpty(id);
});

Then('만든 버킷을 지우면 목록에서 사라진다', async ({ page }) => {
  if (process.env.E2E_KEEP_RESOURCES === '1') return; // kept for the testers to look at
  const os = new ObjectStoragePage(page);
  for (const id of run.created) await os.deleteBucket(id);
});

Then('이번에 만든 모델과 소스 서비스를 지운다', async ({ page }) => {
  if (process.env.E2E_KEEP_RESOURCES === '1') return;
  const os = new ObjectStoragePage(page);
  // 계보로 참조되는 모델은 지워지지 않으므로 목표 → 계획 → 소스 순서로 지운다.
  if (run.targetModel) await os.deleteModel('target', run.targetModel);
  if (run.planningModel) await os.deleteModel('source', run.planningModel);
  if (
    run.collectedPlanningModel &&
    run.collectedPlanningModel !== run.planningModel
  )
    await os.deleteModel('source', run.collectedPlanningModel);
  if (run.sourceModel) await os.deleteModel('source', run.sourceModel);
  if (run.group && !run.borrowed) {
    const sources = new SourceServicesPage(page);
    await sources.gotoCloud();
    await sources.selectGroup(run.group);
    await sources.deleteSelectedGroup();
  }
});

When(
  '소스 서비스 상세에서 Collect Object Storage 를 누르면',
  async ({ page }) => {
    await new ObjectStoragePage(page).collectFromGroupDetail();
  },
);

Then('수집 결과 창이 열리고 그 버킷이 들어 있다', async ({ page }) => {
  await new ObjectStoragePage(page).expectBucketInCollectViewer(testBucket());
});

When('그 창에서 소스 모델로 저장하면', async ({ page }) => {
  const name = uniqueName('e2e-os-grp');
  run.sourceModel = `${name}-source`;
  run.collectedPlanningModel = name;
  await new ObjectStoragePage(page).saveFromCollectViewer(name);
});

// 버킷만 든 그룹에는 서버가 없으니 Collect SW 는 사유와 함께 잠긴다. Collect Infra 는 그룹
// capabilities(isCollectInfra)를 그대로 따른다. cm-honeybee 는 지금 이 그룹에 true 를 주는데,
// 수집하면 노드가 없어 결함으로 보고했다. 고쳐져 false 가 오면 이 단언이 실패하니 그때 잠김으로 바꾼다.
Then(
  '서버 연결이 없어 Collect SW 는 사유와 함께 잠기고 Collect Infra 는 열려 있다',
  async ({ page }) => {
    const csp = new CspSourcePage(page);
    await csp.openGroupDetailTab();
    await csp.expectCollectReasonOnHover(
      'source-group-collect-sw-trigger',
      'source-group-collect-sw',
      /No server \(VM\) connection/,
    );
    await csp.expectCollectOpen('source-group-collect-infra-trigger');
  },
);

// Develop is out of the menu; the System group still holds Service Status.
Then('System 메뉴에 Develop 이 없다', async ({ page }) => {
  await expect(
    page.getByText('Service Status', { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText('Develop', { exact: true })).toHaveCount(0);
});
