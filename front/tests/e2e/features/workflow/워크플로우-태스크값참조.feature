# language: ko
@workflow @task-reference
기능: 앞선 태스크의 결과를 다음 태스크로 넘기기
  워크플로우 에디터에서 한 태스크의 요청 본문을 앞서 실행되는 태스크의 결과로 채운다.

  cm-cicada 는 request_body 값의 *형태*로 동작을 정한다.
    - "<태스크>"              → 그 태스크의 응답 전체가 본문
    - "<태스크>.<경로>"        → 응답에서 뽑은 한 항목이 본문
    - ${<태스크>.<경로>} 포함  → 그 자리만 채워 본문을 조합
    - 그 외 유효 JSON         → 그대로 본문
  cm-cicada v0.5.3 부터 태스크 컴포넌트가 `spec.response_schema` 를 실어 주므로,
  앞선 태스크가 무엇을 돌려주는지 화면이 알 수 있고 사용자가 값을 고를 수 있다.

  ★ 엔진은 참조 대상이 *워크플로우 안에 있기만* 하면 저장을 통과시킨다.
    뒤에 실행되는 태스크를 가리켜도 저장되고 실행할 때 죽으므로, 그 판단은 화면이 한다.

  검증에 쓰는 워크플로우는 전부 API 로 직접 만든다.
    - 값이 비어 있는 태스크 체인 — 칸을 하나씩 채우는 동작과 조상 판정을 여기서 본다.
    - 이미 참조가 들어 있는 체인 — 저장돼 있던 참조가 열었을 때 복원되는지를 본다.
    - 앞서 실행되지 않는 태스크를 가리키는 체인 — 에디터로는 만들 수 없다.

  ★ cm-cicada 가 실어 보내는 템플릿에 기대지 않는다.
    한때 migrate_infra_workflow 의 install_docker 가 참조를 쓰고 있어 그것으로 확인했는데,
    0.6.1 에서 그 태스크가 통째로 빠지면서 시나리오 셋이 한꺼번에 주저앉았다. 템플릿은
    cm-cicada 소유라 라인업이 오르면 구성이 바뀐다 — 우리가 만드는 것 위에 세운다.

  배경:
    먼저 "cmiguser"로 로그인한다
    그리고 워크플로우 목록 화면을 연다

  # --- 고를 수 있는 것과 없는 것 -------------------------------------------

  @unit
  시나리오: 맨 앞 태스크는 가져올 곳이 없다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    만약 "first_step" 태스크를 편집하면
    그러면 가져올 앞선 태스크가 없다는 안내가 보인다
    그리고 "앞선 태스크에서 가져오기" 를 고를 수 없다

  @unit
  시나리오: 앞선 태스크가 있으면 값을 가져올 수 있다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    만약 "second_step" 태스크를 편집하면
    그러면 "앞선 태스크에서 가져오기" 를 고를 수 있다

  # --- 캔버스에서 고르기 -----------------------------------------------------

  @unit
  시나리오: 값 참조 버튼을 누르면 고를 수 있는 태스크만 밝아진다
    먼저 "first_step, second_step, third_step, fourth_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "third_step" 태스크를 편집한다
    만약 캔버스에서 고르기를 시작하면
    그러면 캔버스에서 고를 수 있는 태스크는 다음과 같다
      | first_step  |
      | second_step |
    그리고 편집 중인 "third_step" 는 고를 수 없다
    그리고 뒤에 실행되는 "fourth_step" 은 고를 수 없다

  @unit
  시나리오: 캔버스의 앞선 태스크를 고르면 그 태스크의 값이 열린다
    먼저 "first_step, second_step, third_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "third_step" 태스크를 편집한다
    만약 캔버스에서 "first_step" 태스크를 고르면
    그러면 값 고르기 창이 열린다
    그리고 값 고르기 창에 "first_step" 의 결과가 있다

  # --- 값 고르기 -------------------------------------------------------------

  @unit
  시나리오: 앞선 태스크 전부가 한 창에 펼쳐진다
    먼저 "first_step, second_step, third_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "third_step" 태스크를 편집한다
    만약 "ns_id" 칸의 값 고르기 창을 열면
    그러면 값 고르기 창에 앞선 태스크가 모두 있다
      | first_step  |
      | second_step |

  @unit
  시나리오: 이름으로 찾으면 그 값만 남는다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그리고 "ns_id" 칸의 값 고르기 창을 연다
    만약 값 고르기 창에서 "put" 로 찾으면
    그러면 남은 값에는 모두 "put" 가 들어 있다

  @unit
  시나리오: 값을 고르면 저장될 참조가 미리 보인다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그리고 "ns_id" 칸의 값 고르기 창을 연다
    만약 "first_step" 의 "$.output" 값을 고르면
    그러면 저장될 값이 "${first_step.$.output}" 로 보인다
    그리고 형식 대조 결과가 표시된다

  @unit
  시나리오: 결과 정보를 주지 않는 태스크는 이유를 알린다
    먼저 결과 정보를 주지 않는 태스크가 앞에 있는 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    만약 "ns_id" 칸의 값 고르기 창을 열면
    그러면 "first_step" 자리에 결과 정보가 없다는 안내가 보인다
    그리고 경로를 직접 적을 수 있다
    그리고 직접 적는 칸 아래에 지원하는 형식이 적혀 있다

  # --- 직접 적기 --------------------------------------------------------------
  # 직접 적는 칸은 한 칸이다. cm-cicada 가 읽는 한 줄 형식(task / task.$.path)을 그대로 적는다.
  # 예전에는 태스크 이름과 경로를 두 칸으로 나눠 받아, 결과 전체를 넘길 때도 경로를 적어야 하는 듯 보였다.

  @unit
  시나리오: 칸에는 감싼 참조를 그대로 적어도 된다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그리고 "ns_id" 칸의 값 고르기 창을 연다
    만약 참조를 "${first_step.$.result}" 로 직접 적으면
    그러면 저장될 값이 "${first_step.$.result}" 로 보인다

  @unit
  시나리오: 본문 전체는 태스크 이름만 적으면 그 결과 전체가 된다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그리고 본문 전체를 앞선 태스크에서 받도록 고르면
    만약 참조를 "first_step" 로 직접 적으면
    그러면 저장될 값이 "first_step" 로 보인다

  @unit
  시나리오: 본문 전체를 앞선 결과의 한 값으로 직접 적는다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그리고 본문 전체를 앞선 태스크에서 받도록 고르면
    만약 참조를 "first_step.$.output" 로 직접 적으면
    그러면 저장될 값이 "first_step.$.output" 로 보인다

  # --- 속성 패널 --------------------------------------------------------------

  @unit
  시나리오: 속성 패널을 닫은 뒤 같은 태스크를 다시 누르면 패널이 열린다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    만약 속성 패널을 X 로 닫으면
    그리고 캔버스에서 "second_step" 태스크를 다시 누르면
    그러면 속성 패널이 다시 열린다

  @unit
  시나리오: 태스크 패널 상단에서 속성 자동 열기를 끄고 다시 켠다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그러면 속성 패널 맨 위에 자동 열기 설정이 켜진 채로 보인다
    만약 자동 열기 설정의 도움말을 열면
    그러면 자동 열기 설정이 무엇을 정하는지 설명이 보인다
    만약 자동 열기 설정의 도움말을 다시 누르면
    그러면 자동 열기 설정의 설명이 닫힌다
    만약 속성 패널 맨 위에서 자동 열기를 끄고 패널을 X 로 닫으면
    그리고 캔버스에서 "first_step" 태스크를 다시 누르면
    그러면 속성 패널이 열리지 않는다
    만약 패널 토글로 속성 패널을 직접 열어 자동 열기를 다시 켜고 닫으면
    그리고 캔버스에서 "second_step" 태스크를 다시 누르면
    그러면 속성 패널이 다시 열린다

  # --- 사용 안내 --------------------------------------------------------------

  @unit
  시나리오: Body Parameters 의 도움말로 본문을 채우는 방법을 본다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    만약 Body Parameters 의 도움말을 열면
    그러면 본문을 채우는 방법이 짧게 보인다
    만약 Body Parameters 의 도움말을 다시 누르면
    그러면 도움말이 닫힌다

  @unit
  시나리오: 값 참조 버튼에 마우스를 올리면 설명이 바로 뜬다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    만약 "ns_id" 칸의 값 참조 버튼에 마우스를 올리면
    그러면 "ns_id" 칸의 값 참조 설명이 바로 보인다

  # --- 참조가 걸린 칸 ---------------------------------------------------------

  @unit
  시나리오: 참조가 걸린 칸은 글자가 아니라 참조 값으로 보인다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    만약 "ns_id" 칸을 "first_step" 의 "$.output" 로 채우면
    그러면 "ns_id" 칸이 참조 값으로 표시된다
    그리고 "ns_id" 칸은 직접 타이핑할 수 없다

  @unit
  시나리오: 참조를 끊으면 칸이 비워진다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그리고 "ns_id" 칸을 "first_step" 의 "$.output" 로 채운다
    만약 "ns_id" 칸의 참조를 끊으면
    그러면 "ns_id" 칸이 입력할 수 있는 상태로 돌아온다
    그리고 "ns_id" 칸이 비어 있다

  @unit
  시나리오: 칸마다 다른 태스크를 가리킬 수 있다
    먼저 "first_step, second_step, third_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "third_step" 태스크를 편집한다
    만약 "ns_id" 칸을 "first_step" 의 "$.output" 로 채우면
    그리고 "infra_id" 칸을 "second_step" 의 "$.output" 로 채우면
    그러면 "ns_id" 칸은 "first_step" 을 가리킨다
    그리고 "infra_id" 칸은 "second_step" 을 가리킨다

  @unit
  시나리오: 저장했다 다시 열어도 참조 값 그대로다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    그리고 "ns_id" 칸을 "first_step" 의 "$.output" 로 채운다
    만약 워크플로우를 저장하고 다시 열어 "second_step" 태스크를 편집하면
    그러면 "ns_id" 칸이 참조 값으로 표시된다
    그리고 "ns_id" 칸에 참조 문법이 글자로 노출되지 않는다

  @unit
  시나리오: 이미 참조가 들어 있는 워크플로우를 열면 그대로 복원된다
    참조가 걸린 칸과 직접 적은 칸이 한 본문에 섞여 있는 경우다. 저장된 참조는 그냥 글자라
    다시 알아보지 못하면 사용자 눈앞에 편집 가능한 상태로 놓인다.
    먼저 참조가 이미 들어 있는 워크플로우를 에디터에서 연다
    만약 "second_step" 태스크를 편집하면
    그러면 "infra_id" 칸이 참조 값으로 표시된다
    그리고 "infra_id" 칸에 참조 문법이 글자로 노출되지 않는다
    그리고 "infra_id" 칸은 "first_step" 을 가리킨다
    그리고 "node_id" 칸은 "first_step" 을 가리킨다
    그리고 "ns_id" 칸은 직접 적은 값 그대로다

  # --- 본문 전체를 넘기기 -----------------------------------------------------

  @unit
  시나리오: 본문 전체를 앞선 태스크 결과로 넘기면 넘어가는 값이 보인다
    먼저 "first_step, second_step" 태스크가 차례로 이어진 워크플로우를 에디터에서 연다
    그리고 "second_step" 태스크를 편집한다
    만약 본문 전체를 "first_step" 결과로 넘기면
    그러면 칸 목록 대신 넘어가는 값 목록이 보인다
    그리고 넘어가는 값에 형식이 함께 표시된다

  # --- 잘못된 참조 -------------------------------------------------------------

  @unit
  시나리오: 잘못된 참조가 든 워크플로우를 열면 알려 준다
    먼저 앞서 실행되지 않는 태스크를 가리키는 워크플로우를 만들어 둔다
    만약 그 워크플로우를 에디터에서 열면
    그러면 잘못된 참조 안내 창이 뜬다
    그리고 문제가 된 태스크와 칸이 안내 창에 나온다
    그리고 그 칸이 문제 있는 칸으로 표시된다

  # --- 저장했다 다시 열기 ---------------------------------------------------

  # ★ 참조는 대상 칸의 타입에 따라 저장되는 모양이 다르다.
  #   엔진의 치환은 글자 치환이라 따옴표가 본문 틀에서 와야 한다 — 문자열 칸은 따옴표 안에,
  #   숫자·불리언 칸은 따옴표 없이 들어간다. 따옴표가 없으면 저장물은 JSON 이 아니고, 그것을
  #   "본문 전체가 참조" 로 오판하면 다음에 열었을 때 칸이 통째로 사라진다.
  #   화면에서는 저장까지 아무 일도 일어나지 않아, 다시 열어야만 드러난다.

  @unit
  시나리오: 참조는 칸의 타입에 맞는 모양으로 저장되고, 다시 열어도 칸이 그대로다
    문자열 칸은 따옴표 안에, 숫자 칸은 따옴표 없이 저장돼야 한다. 숫자 칸을 따옴표에
    가두면 실행할 때 5 대신 "5" 가 나가고, 따옴표를 벗기면 저장물이 JSON 이 아니게 되어
    다시 열 때 칸이 사라진다 — 두 가지를 한 번에 본다.
    먼저 "make_infra, migrate_step" 태스크가 차례로 이어지고 처음이 "tumblebug_infra_dynamic" 마지막이 "beetle_task_infra_migration" 인 워크플로우를 에디터에서 연다
    그리고 "migrate_step" 태스크를 편집한다
    그리고 "description" 칸을 "make_infra" 의 "$.description" 로 채운다
    그리고 "targetSpecList[0].acceleratorCount" 칸을 "make_infra" 의 "$.statusCount.countCreating" 로 채운다
    만약 워크플로우를 저장하고 다시 열면
    그러면 저장된 본문에서 "description" 는 따옴표 안의 참조다
    그리고 저장된 본문에서 "targetSpecList[0].acceleratorCount" 는 따옴표 없는 참조다
    그리고 "migrate_step" 태스크의 칸이 그대로 있다
    그리고 "description" 칸이 참조 값으로 표시된다
    그리고 "targetSpecList[0].acceleratorCount" 칸이 참조 값으로 표시된다

  # --- 배열·객체 통째로 가져오기 ---------------------------------------------

  # ★ 개별 칸과 다른 점은 두 가지다.
  #   ① 그 자리에는 입력 상자가 없다 — 참조 버튼이 "+ Add entity" 옆에 붙는다.
  #   ② 저장될 때 따옴표가 붙지 않는다. 붙으면 배열이 아니라 배열처럼 생긴 *문자열*이
  #     전달되고, 받는 쪽은 그걸 배열로 읽지 못한다.

  # 추천이 돌려준 인프라 모델을 마이그레이션에 넘기는 실제 조합으로 본다 —
  # 추천(damselfly) 응답에 배열과 객체가 다 들어 있다.

  @unit
  시나리오: 배열 전체를 앞선 태스크의 결과로 받는다
    먼저 "recommend_step, migrate_step" 태스크가 차례로 이어지고 처음이 "damselfly_task_get_cloud_infra_model" 마지막이 "beetle_task_infra_migration" 인 워크플로우를 에디터에서 연다
    그리고 "migrate_step" 태스크를 편집한다
    만약 "targetInfra.nodeGroups" 칸을 "recommend_step" 의 "$.cloudInfraModel.targetInfra.nodeGroups" 로 채우면
    그러면 "targetInfra.nodeGroups" 칸이 참조 값으로 표시된다
    그리고 "targetInfra.nodeGroups" 의 항목 목록이 보이지 않는다

  @unit
  시나리오: 객체 전체를 앞선 태스크의 결과로 받는다
    먼저 "recommend_step, migrate_step" 태스크가 차례로 이어지고 처음이 "damselfly_task_get_cloud_infra_model" 마지막이 "beetle_task_infra_migration" 인 워크플로우를 에디터에서 연다
    그리고 "migrate_step" 태스크를 편집한다
    만약 "targetInfra" 칸을 "recommend_step" 의 "$.cloudInfraModel.targetInfra" 로 채우면
    그러면 "targetInfra" 칸이 참조 값으로 표시된다
    그리고 "targetInfra" 의 하위 칸이 보이지 않는다

  @unit
  시나리오: 맞지 않는 타입은 고를 수 없다
    문자열을 배열 칸에 넣으면 실행할 때 죽는다. 저장까지 통과시키면 그 사이에 알 길이
    없으므로, 고르는 자리에서 막는다.
    먼저 "recommend_step, migrate_step" 태스크가 차례로 이어지고 처음이 "damselfly_task_get_cloud_infra_model" 마지막이 "beetle_task_infra_migration" 인 워크플로우를 에디터에서 연다
    그리고 "migrate_step" 태스크를 편집한다
    만약 "targetInfra.nodeGroups" 칸의 값 고르기 창을 열고 "recommend_step" 의 "$.cloudInfraModel.targetInfra.name" 를 고르면
    그러면 맞지 않는 타입이라는 안내가 보인다
    그리고 그 값을 적용할 수 없다

  @unit
  시나리오: 배열·객체 참조는 따옴표 없이 저장된다
    먼저 "recommend_step, migrate_step" 태스크가 차례로 이어지고 처음이 "damselfly_task_get_cloud_infra_model" 마지막이 "beetle_task_infra_migration" 인 워크플로우를 에디터에서 연다
    그리고 "migrate_step" 태스크를 편집한다
    그리고 "targetInfra.nodeGroups" 칸을 "recommend_step" 의 "$.cloudInfraModel.targetInfra.nodeGroups" 로 채운다
    그리고 "targetCloud" 칸을 "recommend_step" 의 "$.cloudInfraModel.targetCloud" 로 채운다
    만약 워크플로우를 저장하고 다시 열면
    그러면 저장된 본문에서 "nodeGroups" 는 따옴표 없는 참조다
    그리고 저장된 본문에서 "targetCloud" 는 따옴표 없는 참조다
    그리고 "migrate_step" 태스크의 칸이 그대로 있다

  # 본문 필드 정의가 없는 HTTP 컴포넌트도 cm-cicada 는 request_body 만으로 앞 태스크 결과를 본문으로 보낸다
  # (cm-cicada docs/task-response-passing.md). 설정 창이 본문 영역을 통째로 숨겨 "본문이 없다"고 잘못 안내했다(2026-12-10).
  # 이 결함은 cm-cicada 예제 그 자체에서 나므로 예외로 예제 템플릿을 쓴다.
  @unit
  시나리오: 본문 필드 정의가 없는 예제 컴포넌트도 앞 태스크 결과를 본문으로 고를 수 있다
    만약 "_v2_example_xcom_workflow" 템플릿으로 워크플로우 도구를 열고 "echo_via_xcom" 태스크를 고른다
    그러면 본문 출처에서 앞 태스크 결과를 고를 수 있고 저장된 참조 "fetch_sample_data" 이 보인다
    그리고 필드 대신 본문을 JSON 으로 직접 적는 선택지가 있다

  # 본문 필드 정의가 없는 컴포넌트는 본문을 JSON 으로 직접 적는다. cm-cicada 는 리터럴 JSON 본문을 그대로 보내고,
  # 그 안의 ${<태스크>.<경로>} 는 앞 태스크 결과로 치환한다(docs/task-response-passing.md). 실행까지 해서 치환을 확인한다(2026-12-10).
  @unit
  시나리오: 본문 필드 정의가 없는 예제 컴포넌트는 본문을 JSON 으로 직접 적고 참조도 넣을 수 있다
    만약 예제 템플릿의 echo_via_xcom 본문을 JSON 으로 직접 적어 저장한다
    그러면 다시 열면 적은 JSON 본문이 그대로 보인다
    만약 JSON 본문을 적은 워크플로우를 실행한다
    그러면 두 번째 태스크가 참조를 앞 태스크의 값으로 바꿔 보냈다
    그리고 JSON 본문을 적은 워크플로우를 지운다

