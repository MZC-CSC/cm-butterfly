/**
 * The S3-compatible storage the MinIO source tests read from.
 *
 * It must be reachable from cm-honeybee (an address on the server's network, not one only this
 * machine resolves) and hold a bucket made for testing. Missing values stop the run instead of
 * letting it pass without a real bucket (08-주의사항 §A).
 */
export interface MinioAccess {
  endpoint: string;
  accessKey: string;
  secretKey: string;
  bucket: string;
}

export function minioAccess(): MinioAccess {
  const access = {
    endpoint: process.env.TEST_MINIO_ENDPOINT ?? '',
    accessKey: process.env.TEST_MINIO_ACCESS_KEY ?? '',
    secretKey: process.env.TEST_MINIO_SECRET_KEY ?? '',
    bucket: process.env.TEST_MINIO_BUCKET ?? '',
  };
  const missing = Object.entries(access)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  if (missing.length) {
    throw new Error(
      `TEST_MINIO_* 가 비어 있다(${missing.join(', ')}) — 시험용 S3 호환 저장소와 버킷을 지정한다`,
    );
  }
  return access;
}
