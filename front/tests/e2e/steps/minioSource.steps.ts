import { createBdd } from 'playwright-bdd';
import { test } from '../support/fixtures';
import { MinioSourcePage } from '../pages/minioSource.page';
import { ObjectStoragePage } from '../pages/objectStorage.page';
import { CspSourcePage } from '../pages/cspSource.page';
import { minioAccess } from '../support/minioAccess';
import { uniqueName } from '../support/naming';

const { Given, When, Then } = createBdd(test);

// 이번 실행에서 만든 것. 시나리오 끝에서 지운다.
const run = { group: '', connection: '' };

Given('MinIO 소스 서비스를 onprem 으로 등록한다', async ({ page }) => {
  Object.assign(run, { group: '', connection: '' });
  run.group = uniqueName('e2e-minio');
  const minio = new MinioSourcePage(page);
  await minio.register(run.group, 'onprem');
  await minio.selectGroup(run.group);
});

When(
  '그 소스 서비스에 시험용 버킷을 MinIO 연결로 추가하면',
  async ({ page }) => {
    const access = minioAccess();
    run.connection = uniqueName('e2e-minio-conn');
    const minio = new MinioSourcePage(page);
    await minio.openAddConnection();
    await minio.fillConnection(run.connection, access);
    await minio.expectSaveOpen();
    await minio.save();
  },
);

Then('그 연결이 오브젝트 스토리지 유형으로 목록에 보인다', async ({ page }) => {
  await new MinioSourcePage(page).expectConnectionAsObjectStorage(
    run.connection,
  );
});

// 서버가 없는 그룹이라 cm-honeybee capabilities 가 인프라·SW 수집을 열지 않는다.
Then(
  '서버 연결이 없어 Collect Infra 와 Collect SW 는 잠기고 Collect Object Storage 는 열려 있다',
  async ({ page }) => {
    const csp = new CspSourcePage(page);
    await csp.openGroupDetailTab();
    await csp.expectCollectReasonOnHover(
      'source-group-collect-infra-trigger',
      'source-group-collect-infra',
      /MinIO source service\. It has no servers to collect/,
    );
    await csp.expectCollectReasonOnHover(
      'source-group-collect-sw-trigger',
      'source-group-collect-sw',
      /MinIO source service\. It has no servers to collect/,
    );
    await csp.expectCollectOpen('source-group-collect-os-trigger');
  },
);

Then('수집 결과 창이 열리고 그 MinIO 버킷이 들어 있다', async ({ page }) => {
  await new ObjectStoragePage(page).expectBucketInCollectViewer(
    minioAccess().bucket,
  );
});

When('그 창을 닫고 그 MinIO 버킷 연결의 정보를 열면', async ({ page }) => {
  const os = new ObjectStoragePage(page);
  await os.closeCollectViewer();
  await os.openBucketConnection(minioAccess().bucket, run.connection);
});

When(
  'MinIO 연결 창에서 엔드포인트를 비우고 나머지를 채우면',
  async ({ page }) => {
    const minio = new MinioSourcePage(page);
    await minio.openAddConnection();
    await minio.fillConnection(uniqueName('e2e-minio-conn'), {
      endpoint: '',
      accessKey: 'e2e-placeholder-key',
      secretKey: 'e2e-placeholder-secret',
      bucket: 'e2e-placeholder-bucket',
    });
  },
);

Then(
  '저장이 잠기고 엔드포인트가 필요하다는 안내가 보인다',
  async ({ page }) => {
    await new MinioSourcePage(page).expectSaveLocked(/Enter the endpoint/);
  },
);

When('버킷 이름에 슬래시를 넣으면', async ({ page }) => {
  const minio = new MinioSourcePage(page);
  await minio.fillConnection(uniqueName('e2e-minio-conn'), {
    endpoint: 'minio.invalid:9000',
    bucket: 'bucket/path',
  });
});

Then('저장이 잠기고 접두어에 넣으라는 안내가 보인다', async ({ page }) => {
  await new MinioSourcePage(page).expectSaveLocked(/Put the path in Prefix/);
});

When('버킷 이름을 고치면', async ({ page }) => {
  await new MinioSourcePage(page).fillConnection(uniqueName('e2e-minio-conn'), {
    bucket: 'e2e-placeholder-bucket',
  });
});

Then('저장이 열린다', async ({ page }) => {
  await new MinioSourcePage(page).expectSaveOpen();
});

Then('저장하지 않고 창을 닫는다', async ({ page }) => {
  await new MinioSourcePage(page).cancel();
});

Then('이번에 만든 MinIO 소스 서비스를 지운다', async ({ page }) => {
  if (run.group) await new MinioSourcePage(page).deleteGroup(run.group);
});
