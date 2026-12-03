# language: ko
@models @migration
기능: 소스 모델
  수집된 온프렘 인프라 정보를 소스 모델(cm-damselfly)로 저장·조회한다.
  operationId: GetModels · CreateInfraModel/UpdateInfraModel (cm-damselfly 통합 API)
  소스 모델은 조회 전용이다. 고쳐(또는 그대로) 저장하면 계획(planning) 모델이 되고, 원본 소스 모델이 그 부모가 된다.
  추천은 계획 모델에서 받는다.

  # 시드(@seed)가 실제 소스 서버를 수집해 소스 모델을 만들어 둔다. 이 기능 테스트는 그 위에서 돈다.
  # 수집 결과를 "e2e-nano-source" 로 저장하면 원본 소스 모델은 "e2e-nano-source…-source" 로,
  # 입력한 이름은 계획 모델로 남는다. 그래서 원본은 "… 수집의 원본 소스 모델" 로 가리킨다.
  # 저장 테스트는 시드가 만든 모델과 이름이 겹치지 않도록 자기 이름(e2e-unit-source)을 쓴다.

  @unit
  시나리오: 소스 모델 목록 조회
    먼저 "cmiguser"로 로그인한다
    만약 소스 모델 화면을 열면
    그러면 소스 모델 목록이 보인다

  @unit
  시나리오: 수집된 정보를 커스텀 소스 모델로 저장
    먼저 "cmiguser"로 로그인한다
    그리고 소스 모델 화면을 연다
    만약 수집된 정보를 "e2e-unit-source" 소스 모델로 저장하면
    그러면 소스 모델 목록에 "e2e-unit-source" 이 보인다

  @unit
  시나리오: 소스 모델을 고쳐 저장하면 그 소스에서 파생된 계획 모델이 된다
    먼저 "cmiguser"로 로그인한다
    그리고 "e2e-nano-source" 수집의 원본 소스 모델 단계는 "Source" 이다
    만약 "e2e-nano-source" 수집의 원본 소스 모델을 "e2e-unit-planning" 커스텀 모델로 저장하면
    그러면 소스 모델 목록에 "e2e-unit-planning" 이 보인다
    그리고 "e2e-unit-planning" 모델은 "e2e-nano-source" 수집의 원본 소스 모델에서 파생된 계획 모델이다

  # 소스 모델은 수집 결과 그대로 두는 조회 전용이다. 추천과 이름·설명 수정은 계획 모델에서 한다.
  @unit
  시나리오: 소스 모델은 조회만 할 수 있고 추천은 계획 모델에서 받는다
    먼저 "cmiguser"로 로그인한다
    그러면 "e2e-nano-source" 수집의 원본 소스 모델은 조회만 할 수 있다
    그리고 "e2e-nano-plan" 계획 모델에서는 추천을 받을 수 있다

  # 모델 상세 옆 탭에 모델이 담은 서버를 짧게 보여 준다(자세한 것은 JSON).
  @unit
  시나리오: 인프라 계획 모델의 Servers 탭에 수집한 서버가 보인다
    먼저 "cmiguser"로 로그인한다
    그리고 "e2e-nano-plan" 계획 모델을 선택한다
    만약 모델의 "Servers" 탭을 열면
    그러면 서버 목록에 호스트명과 OS 가 채워져 있다
