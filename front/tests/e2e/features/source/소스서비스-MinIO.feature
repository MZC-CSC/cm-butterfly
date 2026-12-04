# language: ko
@source @minio
기능: MinIO 소스 서비스
  MinIO 등 S3 호환 저장소를 소스 서비스로 등록하고, 읽을 버킷을 연결로 추가한다.
  버킷은 클라우드 소스 서비스의 버킷과 같은 Collect Object Storage 로 수집한다(cm-honeybee 0.7.1 import/bucket).
  수집 버튼은 cm-honeybee 가 주는 그룹 capabilities 로만 열린다.
  연결 하나만 수집하는 버킷 API 는 아직 없어 연결 정보는 그룹에서 수집한 결과를 보여 준다(cloud-migrator#45 [7]).
  수집 시나리오는 cm-honeybee 가 닿는 시험용 저장소가 필요하다 — TEST_MINIO_*

  배경:
    먼저 "cmiguser"로 로그인한다

  @unit
  시나리오: MinIO 연결은 필수 값과 버킷 이름 규칙을 지켜야 저장된다
    먼저 MinIO 소스 서비스를 onprem 으로 등록한다
    만약 MinIO 연결 창에서 엔드포인트를 비우고 나머지를 채우면
    그러면 저장이 잠기고 엔드포인트가 필요하다는 안내가 보인다
    만약 버킷 이름에 슬래시를 넣으면
    그러면 저장이 잠기고 접두어에 넣으라는 안내가 보인다
    만약 버킷 이름을 고치면
    그러면 저장이 열린다
    그리고 저장하지 않고 창을 닫는다
    그리고 이번에 만든 MinIO 소스 서비스를 지운다

  @unit
  시나리오: MinIO 버킷을 연결로 추가하고 소스 서비스에서 수집한다
    먼저 MinIO 소스 서비스를 onprem 으로 등록한다
    만약 그 소스 서비스에 시험용 버킷을 MinIO 연결로 추가하면
    그러면 그 연결이 오브젝트 스토리지 유형으로 목록에 보인다
    그리고 서버 연결이 없어 Collect Infra 와 Collect SW 는 잠기고 Collect Object Storage 는 열려 있다
    만약 소스 서비스 상세에서 Collect Object Storage 를 누르면
    그러면 수집 결과 창이 열리고 그 MinIO 버킷이 들어 있다
    만약 그 창을 닫고 그 MinIO 버킷 연결의 정보를 열면
    그러면 수집한 버킷 설정이 그 자리에 보인다
    그리고 연결 정보에는 버킷 수집 버튼이 없다
    그리고 이번에 만든 MinIO 소스 서비스를 지운다
