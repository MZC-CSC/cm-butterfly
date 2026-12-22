import { Page, expect, Locator } from '@playwright/test';
import { TablePagination } from '../support/pagination';
import { humanClick, humanFill } from '../support/humanize';
import { openScreen } from '../support/navigate';
import { spotlight } from '../support/spotlight';

/**
 * SourceServicesPage — 소스 서비스(소스 컴퓨팅, cm-honeybee) 화면의 "어디서/어떻게".
 *
 * ★ 시나리오(.feature)의 "소스서버를 등록한다"·"인프라를 수집한다"는 *의도*만 담고,
 *   실제 화면 위치(URL)와 요소(셀렉터)·조작 순서는 여기 한 곳에 모읍니다.
 *   → 화면이 바뀌면 이 파일만 고치면 되고, 한국어 시나리오는 그대로 유지됩니다.
 *
 * 대응 화면·operationId (cm-honeybee 경유):
 *  - 소스그룹 목록/조회/삭제 : list-source-group / get-source-group / delete-source-group
 *  - 소스그룹 등록(연결정보 포함) : register-source-group  (연결정보는 create-connection-info 형태로 함께 전송)
 *  - 연결·에이전트 상태 확인   : agent-and-connection-check
 *  - 인프라 수집             : import-infra   → 정제 결과 get-infra-info-refined
 *  - 소프트웨어 수집          : import-software
 *
 * 셀렉터는 data-testid 우선(getByTestId) + 아직 미부여 구간은 실제 .vue의
 * placeholder/label/버튼 텍스트로 fallback. data-testid 부여(BAR-880) 후 fallback 제거.
 */
export class SourceServicesPage {
  /** ★ 화면 위치(URL) — 라우트 /main + source-computing/source-services */
  static readonly path = '/main/source-computing/source-services';

  constructor(private readonly page: Page) {}

  // ───────────────────────── 소스그룹(Source Service) 목록 ─────────────────────────

  /** 화면 헤더 "Source Services" */
  private get pageHeader(): Locator {
    return this.page.getByTestId('source-services-header');
  }

  /** 목록 상단 "Add" 버튼 → 소스 서비스(그룹) 등록 모달 열기 */
  private get addGroupButton(): Locator {
    return this.page.getByTestId('source-group-add');
  }

  /** 목록 상단 삭제 아이콘(선택 행 삭제) */
  private get deleteGroupIcon(): Locator {
    return this.page.getByTestId('source-group-delete');
  }

  /**
   * 이름으로 소스그룹 행 찾기(선택·상세 진입용).
   * 검색창 필터를 켜면 검색어 칩에도 동일 텍스트가 생기므로 getByText fallback은 쓰지 않고
   * 반드시 테이블 행(role=row)만 매칭한다(칩을 잘못 클릭하면 상세가 열리지 않음).
   */
  private groupRow(name: string): Locator {
    // ★ 목록 표 안으로 한정한다.
    //
    //   `getByRole('row')` 는 화면 어디에 있든 행이면 잡는다. 등록 모달을 닫은 직후에는 같은
    //   이름을 담은 행이 표 밖에도 하나 남아 있어 매칭이 2개가 되고, `.first()` 가 그 쪽을
    //   집었다 — 표 아래 빈 영역(y≈759)의 27px짜리 요소였다. 클릭은 성공하지만 *아무 일도
    //   일어나지 않고*, 그 다음 단계가 열리지 않는 상세의 탭을 기다리다 엉뚱한 데서 시간 초과가
    //   났다. 실패 화면에는 선택되지 않은 목록만 남아 원인이 보이지 않는다. (2026-07-31)
    return this.groupTable
      .getByTestId(`source-group-row-${name}`)
      .or(this.groupTable.getByRole('row', { name: new RegExp(name) }));
  }

  /** 소스그룹 목록 테이블 */
  private get groupTable(): Locator {
    return this.page.getByTestId('source-group-list-table');
  }

  /** 소스그룹 목록의 페이지네이션 */
  private get groupPagination(): TablePagination {
    return new TablePagination(this.page, this.groupTable);
  }

  /**
   * 목록에서 소스그룹 행을 실제로 노출시킨다.
   *
   * 이 테이블의 상단 검색창은 mirinae query 태그 방식이라 필터가 붙어 있지 않다(입력해도 목록이 안 줄어든다).
   * 목록은 15행씩 끊기므로, 방금 만든 그룹이 1페이지에 없을 수 있다 — 실제로 그렇게 실패했다.
   * 그래서 검색에 기대지 않고 *페이지를 넘겨 가며* 찾고, 몇 페이지에서 찾았는지도 남긴다.
   */
  private async revealGroup(name: string): Promise<number> {
    // 이미 화면에 보이면 다시 받아올 것이 없다.
    // 새로고침은 화면을 한 번 비웠다 다시 그리므로 녹화본이 그 자리에서 깜빡인다 — 같은 그룹을 두 번
    // 확인하는 흐름(등록 직후 한 번, 시나리오의 "목록에 보인다"에서 또 한 번)에서 두 번 다 깜빡였다.
    const alreadyListed = await this.groupRow(name)
      .first()
      .isVisible()
      .catch(() => false);

    if (!alreadyListed) {
      // 등록 직후 목록이 자동 갱신되지 않아, 방금 만든 그룹이 화면에 없는 채로 남아 있는 경우가 있다
      // (honeybee에는 들어갔는데 목록에는 안 보이는 상태). 그 상태로 페이지를 넘겨봐야 없는 건 없다.
      // 새로고침하면 1페이지부터 다시 세므로 페이지 번호 계산도 안정된다.
      await this.page.reload({ waitUntil: 'domcontentloaded' });
    }
    await expect(this.groupTable).toBeVisible({ timeout: 20_000 });
    return this.groupPagination.expectRowSomewhere(this.groupRow(name), name);
  }

  // ───────────────────────── 소스그룹 등록 모달 (register-source-group) ─────────────────────────

  private get serviceNameInput(): Locator {
    return this.page
      .locator('input[data-testid="source-service-name"]')
      .first();
  }
  private get serviceDescriptionInput(): Locator {
    return this.page
      .locator(
        'input[data-testid="source-service-description"], textarea[data-testid="source-service-description"]',
      )
      .or(
        this.page
          .locator('.source-service-button-modal .layout')
          .first()
          .locator('textarea'),
      );
  }
  /** "With Source Connection" 토글 — 연결정보 등록 흐름을 켠다 */
  private get withConnectionToggle(): Locator {
    return this.page.getByTestId('source-service-with-connection');
  }
  /** 연결정보 입력 화면으로 진입 "Go add Source Connection" */
  private get goAddConnectionButton(): Locator {
    return this.page.getByTestId('source-service-go-add-connection');
  }
  /** 소스그룹 등록 모달 확정(footer의 "Add").
   *  mirinae PButtonModal의 #confirm-button 슬롯은 `<span data-testid=...>`로 라벨만 담고
   *  실제 클릭 대상은 이를 감싸는 <button>이다. testid를 앵커로 그 버튼을 지정한다(활성화 대기 포함). */
  private get groupConfirmButton(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('source-service-confirm'),
    });
  }

  // ───────────────────────── 연결정보 폼 (create-connection-info 형태) ─────────────────────────

  private get connNameInput(): Locator {
    return this.page
      .locator('input[data-testid="source-connection-name"]')
      .first();
  }
  private get connIpInput(): Locator {
    return this.page
      .locator('input[data-testid="source-connection-ip"]')
      .first();
  }
  private get connPortInput(): Locator {
    return this.page
      .locator('input[data-testid="source-connection-ssh-port"]')
      .first();
  }
  private get connUserInput(): Locator {
    return this.page
      .locator('input[data-testid="source-connection-user"]')
      .first();
  }
  private get connPasswordInput(): Locator {
    return this.page
      .locator('input[data-testid="source-connection-password"]')
      .first();
  }
  private get connPrivateKeyInput(): Locator {
    return this.page
      .locator('textarea[data-testid="source-connection-private-key"]')
      .first();
  }
  /** 연결정보 폼 적용 "Apply" → 소스그룹 등록 모달로 복귀 */
  private get connApplyButton(): Locator {
    return this.page.getByTestId('source-connection-apply');
  }

  // ───────────────────────── 상세 / 연결 목록 / 수집 탭 ─────────────────────────

  /** mirinae PTab 탭 선택 — 탭은 testid 전파가 어려워 ARIA role(tab)+접근명으로 안정 선택한다.
   *  프레임워크 렌더 탭의 표준 셀렉터 컨벤션(단일 매칭, 텍스트/nth 취약성 회피). */
  private tab(name: RegExp): Locator {
    return this.page.getByRole('tab', { name });
  }

  private get connectionsTab(): Locator {
    return this.tab(/Connections/i);
  }
  /** 연결 목록의 "Add / Edit" 버튼(연결정보 추가·수정 모달) */
  private get addEditConnectionButton(): Locator {
    return this.page.getByTestId('source-connection-add-edit');
  }
  private connectionRow(name: string): Locator {
    // 위 groupRow 와 같은 이유 — 행은 표 안에서만 찾는다.
    const table = this.page
      .getByTestId('source-connection-list-table')
      .or(this.page.locator('table'));
    return table.getByRole('row', { name: new RegExp(name) }).first();
  }
  /** 연결 목록의 "Export" 버튼 — 선택한 연결이 없으면 비활성 */
  private get exportConnectionButton(): Locator {
    return this.page.getByTestId('source-connection-export');
  }
  /** 익스포트 확인 모달의 안내 문구.
   *  ★ 모달 래퍼의 testid는 가시 요소로 잡히지 않으므로(mirinae PButtonModal)
   *    모달이 열렸는지는 이 *내용물*로 판정한다. */
  private get exportNotice(): Locator {
    return this.page.getByTestId('source-connection-export-notice');
  }
  private get exportConfirmButton(): Locator {
    return this.page.getByTestId('source-connection-export-confirm');
  }
  private get exportCancelButton(): Locator {
    return this.page.getByTestId('source-connection-export-cancel');
  }
  private get infoTab(): Locator {
    return this.tab(/Information/i);
  }
  private get infraCollectTab(): Locator {
    return this.tab(/Infra Collect/i);
  }
  private get softwareCollectTab(): Locator {
    return this.tab(/Software Collect/i);
  }
  // 그룹(서비스) 상세 하단 — Refresh(연결 상태 확인) 후 Collect Infra/SW 활성화 (SourceServiceDetail)
  /** 상세 하단 "Refresh" — 연결 상태 점검(정상이면 Collect 버튼 활성화) */
  private get groupRefreshButton(): Locator {
    return this.page.getByTestId('source-group-refresh');
  }
  /** 상세 하단 "Collect Infra" (그룹단위 import-infra — honeybee가 실제 SSH 수집) */
  private get collectInfraButton(): Locator {
    return this.page.getByTestId('source-group-collect-infra');
  }
  /** 상세 하단 "Collect SW" (그룹단위 import-software) */
  private get collectSwButton(): Locator {
    return this.page.getByTestId('source-group-collect-sw');
  }
  /** 수집 성공 시 노출되는 "View Infra(Meta) ->" 링크 */
  private get viewInfraLink(): Locator {
    return this.page.getByTestId('source-group-view-infra-meta');
  }
  private get viewSwLink(): Locator {
    return this.page.getByTestId('source-group-view-sw-meta');
  }

  // ── 수집 결과 팝업(refine) → damselfly 소스모델 저장 ─────────────────
  /** 팝업 중앙 "Convert" 버튼(좌측 수집정보 → 우측 정제정보) */
  private get refineConvertButton(): Locator {
    return this.page.getByTestId('source-refine-convert');
  }
  /** 팝업 "Save" 버튼(Convert 후 활성화) */
  private get refineSaveButton(): Locator {
    return this.page.getByTestId('source-refine-save');
  }
  /** 저장 모달(SimpleEditForm) 모델명 입력 */
  private get refineModelNameInput(): Locator {
    return this.page.locator(
      'input[data-testid="model-name-input"], textarea[data-testid="model-name-input"]',
    );
  }
  /** 저장 모달 확정(model-name-save span을 감싸는 버튼) */
  private get refineModelNameConfirm(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('model-name-save'),
    });
  }

  /** 삭제 확인 모달의 확정 버튼 */
  private get deleteConfirmButton(): Locator {
    return this.page
      .getByTestId('delete-confirm')
      .or(
        this.page
          .getByRole('button', { name: /^(Confirm|OK|Delete|확인|삭제)$/ })
          .last(),
      );
  }

  // ───────────────────────── 액션 ─────────────────────────

  /**
   * 소스 서비스 화면으로 가서 목록을 클라우드 유형으로 좁힌다.
   * 클라우드 계정(CSP) 소스는 온프레미스와 같은 목록에 있고, 유형 필터로 나눈다(Cloud Sources 메뉴는 없앴다).
   */
  async gotoCloud(): Promise<void> {
    await this.goto();
    await this.filterByType('csp', 'Cloud');
  }

  /** 목록의 유형 필터. 고른 값은 루트의 data-value 로 드러난다(미리내 선택 상태는 표준 속성이 아니다). */
  async filterByType(
    value: '' | 'onprem' | 'csp',
    label: string,
  ): Promise<void> {
    const filter = this.page.getByTestId('source-group-type-filter').first();
    // 화면을 연 직후에는 목록이 그려지면서 툴박스가 한 번 다시 그려진다. 그 사이에 연 메뉴는
    // 항목이 DOM 에서 떨어져 나가 클릭이 끝나지 않는다(2026-11-30 최종 흐름 시나리오).
    // 그래서 메뉴를 다시 열어 고르고, 고른 결과(data-value)로 판정한다.
    await expect(async () => {
      await humanClick(filter);
      await humanClick(
        filter
          .locator('.p-context-menu-item', {
            hasText: new RegExp(`^\\s*${label}\\s*$`),
          })
          .first(),
        { timeout: 5_000 },
      );
      await expect(filter).toHaveAttribute('data-value', value, {
        timeout: 2_000,
      });
    }).toPass({ timeout: 30_000 });
  }

  async goto(): Promise<void> {
    await openScreen(
      this.page,
      'sourceservices',
      SourceServicesPage.path,
      'source-group-list-table',
    );
    await expect(this.addGroupButton).toBeVisible({ timeout: 15_000 });
  }

  /** 소스그룹만 생성(연결정보 없이) — register-source-group */
  async createSourceGroup(name: string, description = ''): Promise<void> {
    await humanClick(this.addGroupButton);
    await humanFill(this.serviceNameInput, name);
    if (description) await humanFill(this.serviceDescriptionInput, description);
    await humanClick(this.groupConfirmButton);
  }

  /** 연결정보 폼 채우기(현재 열린 폼 기준) */
  /**
   * Fill the connection form, in the order the fields are read.
   *
   * A field that already holds the wanted value is left alone. The SSH port opens as 22 and that is
   * what the scenario wants, so clicking into it, clearing it and typing 22 back is work nobody
   * would do - and on screen it reads as the form being fiddled with rather than filled in.
   */
  async fillConnection(conn: Connection): Promise<void> {
    await humanFill(this.connNameInput, conn.name);
    await humanFill(this.connIpInput, conn.ip);
    await this.fillIfDifferent(
      this.connPortInput,
      String(conn.sshPort ?? '22'),
    );
    await humanFill(this.connUserInput, conn.user);
    if (conn.password) await humanFill(this.connPasswordInput, conn.password);
    if (conn.privateKey)
      await humanFill(this.connPrivateKeyInput, conn.privateKey);
  }

  /** Type into a field only when what it already holds is not what we want. */
  private async fillIfDifferent(field: Locator, value: string): Promise<void> {
    const current = await field.inputValue().catch(() => '');
    if (current.trim() === value) return;
    await humanFill(field, value);
  }

  /**
   * 소스그룹 + 연결정보를 한 번에 등록(마이그레이션 기본 경로).
   * 흐름: Add → 그룹명 입력 → With Source Connection 토글 → Go add Source Connection
   *      → 연결정보 폼 입력 → Apply → 그룹 모달 Add 확정.
   */
  async createSourceGroupWithConnection(
    name: string,
    conn: Connection,
  ): Promise<void> {
    await humanClick(this.addGroupButton);
    await humanFill(this.serviceNameInput, name);
    await humanClick(this.withConnectionToggle);
    await humanClick(this.goAddConnectionButton);
    await this.fillConnection(conn);
    await humanClick(this.connApplyButton);
    await humanClick(this.groupConfirmButton);
    await this.expectGroupListed(name);
  }

  /** 소스그룹을 만들되 연결정보 여러 건을 CSV 대량 임포트로 한 번에 넣는다.
   *  익스포트가 *여러 건 선택*을 제대로 담는지 확인하려면 한 그룹에 연결이 둘 이상 있어야 한다. */
  async createSourceGroupWithBulkImport(
    name: string,
    connNames: string[],
  ): Promise<void> {
    const header =
      'name,description,ip_address,ssh_port,user,password,private_key';
    // A password is needed so honeybee accepts the connection (user + one auth
    // method). The export blanks it back out regardless, which is what we check.
    const rows = connNames.map(n => `${n},,10.0.0.1,22,ubuntu,e2e-dummy-pass,`);
    const csv = '\uFEFF' + [header, ...rows].join('\n') + '\n';

    await humanClick(this.addGroupButton);
    await humanFill(this.serviceNameInput, name);
    await humanClick(this.withConnectionToggle);

    await this.page.getByTestId('source-import-input').setInputFiles({
      name: 'bulk.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf-8'),
    });

    // 서버 파싱 후 미리보기에 건수가 뜬 뒤 등록한다.
    await expect(this.page.getByTestId('source-import-count')).toContainText(
      String(connNames.length),
      { timeout: 15_000 },
    );
    await humanClick(this.groupConfirmButton);
    await this.expectGroupListed(name);
  }

  /**
   * 소스그룹을 만들되 *실제 접속되는* 연결정보 여러 건을 CSV 임포트로 넣는다.
   *
   * 위 `createSourceGroupWithBulkImport` 는 익스포트가 여러 건을 담는지 보려고 만든 것이라 IP가 더미다.
   * 통합 시나리오는 이 그룹으로 수집까지 가야 하므로 진짜 주소·키가 들어가야 한다 — 더미로 넣으면
   * 등록은 되고 수집에서 무너져, 원인이 파일 임포트인지 수집인지 구분되지 않는다.
   *
   * 개인키는 여러 줄이다. 줄바꿈은 *그대로 둔 채* 칸 전체를 따옴표로 감싼다 — CSV 규격이 따옴표 안의
   * 줄바꿈을 허용하고, 파싱을 맡은 서버도 그렇게 읽는다.
   *
   * 줄바꿈을 `\n` 두 글자로 바꿔 넣던 때가 있었는데, 그때는 아무도 되돌리지 않아 키에 역슬래시와 n이
   * 그대로 남았고, 등록은 조용히 성공한 뒤 연결만 failed 로 남았다. 2026-12-02 부터 화면이 등록 전에
   * 줄바꿈으로 되돌린다(`소스연결-파일가져오기.feature`). 여기서는 여전히 실제 줄바꿈을 쓴다 — 표준 형태다.
   */
  async createSourceGroupImportingConnections(
    name: string,
    conns: Connection[],
  ): Promise<void> {
    const cell = (v: string | undefined): string => {
      const s = v ?? '';
      return /["\n,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header =
      'name,description,ip_address,ssh_port,user,password,private_key';
    const rows = conns.map(c =>
      [
        cell(c.name),
        '',
        cell(c.ip),
        cell(String(c.sshPort ?? '22')),
        cell(c.user),
        cell(c.privateKey ? '' : c.password),
        cell(c.privateKey),
      ].join(','),
    );
    const csv = '﻿' + [header, ...rows].join('\n') + '\n';

    await humanClick(this.addGroupButton);
    await humanFill(this.serviceNameInput, name);
    await humanClick(this.withConnectionToggle);

    // Attach the file by *pressing the button a person presses*, not by writing to the hidden input.
    //
    // Both put the same file in, but only this one is visible: the pointer travels to "Import
    // Source Connection", presses it, and the chosen file appears. Writing straight to the input
    // skips the press, so a recording shows a filename arriving on its own with nothing before it.
    //
    // Waiting for the chooser is what keeps the operating system's own window from opening -
    // the browser asks for a file, this catches the request first and answers it.
    const chooser = this.page.waitForEvent('filechooser');
    await humanClick(this.page.getByTestId('source-import-file'));

    // Stay on the button for a beat before the file turns up.
    //
    // ★ The chooser is the operating system's window and never appears in the recording. Answer it
    //   the instant it opens and the filename lands in the same frame as the press, which reads as
    //   the button having produced it. Holding the pointer there for a moment leaves a gap the
    //   viewer fills in themselves - that is where the file was picked, off screen.
    await this.page.waitForTimeout(1_500);

    await (
      await chooser
    ).setFiles({
      name: 'sources.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf-8'),
    });

    // The chosen file is named on screen before anything is read. This is the step that used to be
    // missing: rows appeared in the preview with nothing to say where they came from, and there was
    // no way to tell a file had been attached at all.
    const filename = this.page.getByTestId('source-import-filename');
    await expect(filename).toContainText('sources.csv', { timeout: 10_000 });

    // Point at the name itself.
    //
    // ★ The line reads `Selected file: <strong>sources.csv</strong>`, so the element holds two runs
    //   of text and the highlight measures the widest one - which was the label, not the file. The
    //   ring went round "Selected file:" and said nothing about which file arrived.
    const nameOnly = filename.locator('strong').first();
    await spotlight(
      this.page,
      (await nameOnly.isVisible().catch(() => false)) ? nameOnly : filename,
    );

    // The preview reports how many rows the server parsed - that count is what tells us the file
    // was read as a file rather than accepted and dropped.
    await expect(this.page.getByTestId('source-import-count')).toContainText(
      String(conns.length),
      { timeout: 15_000 },
    );
    await humanClick(this.groupConfirmButton);
    await this.expectGroupListed(name);
  }

  /** 이름으로 소스그룹 선택(상세 진입) */
  async selectGroup(name: string): Promise<void> {
    await this.revealGroup(name);

    // ★ Leave it alone only when the detail is *actually open*.
    //
    //   Clicking a selected row toggles it off and takes the detail with it, so a selected row is
    //   worth skipping - but the row's own marking is not proof the detail is open. It can carry the
    //   selected class with nothing open beneath it, and skipping then means the tab never appears.
    //   Clicks have no deadline here, so the run does not fail: it simply stands there. It stood for
    //   forty-three minutes. What decides now is whether the detail is on screen.
    //   (2026-08-01; the class alone was the rule until then, DESIGN-MIRINAE §1.5)
    const row = this.groupRow(name).first();
    const detailOpen = await this.connectionsTab
      .isVisible({ timeout: 1_000 })
      .catch(() => false);
    const cls = (await row.getAttribute('class').catch(() => '')) ?? '';
    if (process.env.E2E_DEBUG_SELECT) {
      const n = await this.groupRow(name)
        .count()
        .catch(() => -1);
      const box = await row.boundingBox().catch(() => null);
      console.log(
        `[선택] "${name}" 매칭 ${n}개 | class=${cls} | box=${JSON.stringify(box)}`,
      );
    }
    if (detailOpen && /selected/.test(cls)) {
      if (process.env.E2E_DEBUG_SELECT)
        console.log('[선택] 이미 선택됐고 상세도 열려 있다 — 건너뜀');
      return;
    }

    await humanClick(row);

    if (process.env.E2E_DEBUG_SELECT) {
      const after = (await row.getAttribute('class').catch(() => '')) ?? '';
      console.log(`[선택] 클릭 후 class=${after}`);
    }
  }

  /** 연결 탭 열기 + 특정 연결정보 선택 */
  async openConnection(connName: string): Promise<void> {
    await humanClick(this.connectionsTab);
    await humanClick(this.connectionRow(connName).first());
  }

  /**
   * Open the group and show every connection the file brought in.
   *
   * ★ One file can carry many servers, and the group row only says a group exists. Stopping at
   *   "the group is in the list" leaves the interesting part unshown - that several connections
   *   arrived at once, which is the whole reason to import a file rather than type them in.
   *
   * @returns the connection names read off the tab
   */
  async showImportedConnections(
    group: string,
    expected: string[],
  ): Promise<string[]> {
    await this.selectGroup(group);

    // 탭이 뜨는 것을 먼저 확인한다 — 클릭에는 시한이 없어, 없는 것을 누르려 하면 멈춘 채로 남는다.
    await expect(
      this.connectionsTab,
      '연결 탭이 나오지 않는다 — 그룹 상세가 열리지 않았다',
    ).toBeVisible({ timeout: 20_000 });
    await humanClick(this.connectionsTab);

    for (const name of expected) {
      const row = this.connectionRow(name).first();
      await expect(
        row,
        `연결 목록에 "${name}" 이 없다 — 파일이 일부만 읽힌 것이다`,
      ).toBeVisible({ timeout: 20_000 });
    }

    // Rest on the list long enough to take it in. The rows are what the file produced, and they go
    // by in a moment if the next step starts straight away.
    await this.page.waitForTimeout(1_200);

    return expected;
  }

  // ───────────────────────── 연결정보 익스포트 ─────────────────────────

  /** 연결 목록에서 체크박스로 연결을 고른다.
   *  ★ mirinae 선택 체크박스는 실제 <input>이 아니라 커스텀 요소라
   *    isChecked()가 항상 false를 돌려준다. 선택이 됐는지는 뒤따르는 동작
   *    (Export 버튼 활성화)으로 판정한다. */
  async checkConnection(connName: string): Promise<void> {
    await this.openConnectionsTab();
    await humanClick(
      this.connectionRow(connName)
        .first()
        .locator('td.select-checkbox .p-checkbox, input[type="checkbox"]')
        .first(),
    );
  }

  // ── 연결정보 추가·수정 화면 (Connection 탭 > "Add / Edit") ─────────────

  /** 입력 행 하나 = SourceConnectionForm 하나. 같은 testid가 행마다 반복되므로
   *  필드는 항상 행으로 좁힌 뒤에 잡는다. */
  private get connectionFormRows(): Locator {
    return this.page.getByTestId('source-connection-row');
  }
  /** "+ Add Source Connection" — 입력 행을 하나 더 붙인다 */
  private get addConnectionRowButton(): Locator {
    return this.page.getByTestId('create-form-add-row');
  }
  /** 추가·수정 화면 우측 하단 "Save" */
  private get connectionSaveButton(): Locator {
    return this.page.getByTestId('source-connection-save');
  }

  /** 연결 목록의 "Add / Edit" 로 연결정보 추가·수정 화면을 연다(빈 입력 행 1개로 열린다). */
  async openAddEditConnections(): Promise<void> {
    await this.openConnectionsTab();
    await humanClick(this.addEditConnectionButton);
    await expect(this.connectionFormRows.first()).toBeVisible({
      timeout: 15_000,
    });
  }

  /** index(0-base) 번째 입력 행을 채운다.
   *  mirinae PTextInput 은 wrapper 에도 같은 testid 를 달아 두므로 태그까지 지정한다(§1.3). */
  private async fillConnectionRow(
    index: number,
    conn: Connection,
  ): Promise<void> {
    const row = this.connectionFormRows.nth(index);
    await humanFill(
      row.locator('input[data-testid="source-connection-name"]'),
      conn.name,
    );
    await humanFill(
      row.locator('input[data-testid="source-connection-ip"]'),
      conn.ip,
    );
    await this.fillIfDifferent(
      row.locator('input[data-testid="source-connection-ssh-port"]'),
      String(conn.sshPort ?? '22'),
    );
    await humanFill(
      row.locator('input[data-testid="source-connection-user"]'),
      conn.user,
    );
    if (conn.password)
      await humanFill(
        row.locator('input[data-testid="source-connection-password"]'),
        conn.password,
      );
    if (conn.privateKey)
      await humanFill(
        row.locator('textarea[data-testid="source-connection-private-key"]'),
        conn.privateKey,
      );
  }

  /** 연결정보를 이어서 여러 건 입력한다. 화면이 열릴 때 빈 행이 하나 있으므로 첫 건은 그 행을 쓴다.
   *  각 건을 채운 직후의 Save 활성 여부를 순서대로 돌려준다 — 몇 건째부터 막히는지가 확인 대상이다. */
  async addConnectionsInOneGo(conns: Connection[]): Promise<boolean[]> {
    const saveStates: boolean[] = [];
    for (const [index, conn] of conns.entries()) {
      if (index > 0) await humanClick(this.addConnectionRowButton);
      await expect(this.connectionFormRows).toHaveCount(index + 1);
      await this.fillConnectionRow(index, conn);
      saveStates.push(await this.saveEnabledWithin(5_000));
    }
    return saveStates;
  }

  /** index(0-base) 번째 입력 행을 × 로 지운다 */
  async deleteConnectionRow(index: number): Promise<void> {
    const before = await this.connectionFormRows.count();
    await humanClick(
      this.connectionFormRows
        .nth(index)
        .getByTestId('source-connection-remove-row'),
    );
    await expect(this.connectionFormRows).toHaveCount(before - 1);
  }

  /** Save 가 주어진 시간 안에 열리는지. 열리지 않으면 false — 화면 반영을 기다리다 생기는
   *  거짓 실패를 막되, 끝까지 닫혀 있으면 그대로 결함으로 잡는다. */
  private async saveEnabledWithin(timeout: number): Promise<boolean> {
    try {
      await expect
        .poll(() => this.isConnectionSaveEnabled(), { timeout })
        .toBe(true);
      return true;
    } catch {
      return false;
    }
  }

  async isConnectionSaveEnabled(): Promise<boolean> {
    return !(await this.isMirinaeButtonDisabled(this.connectionSaveButton));
  }

  async expectConnectionSaveEnabled(): Promise<void> {
    await expect
      .poll(() => this.isConnectionSaveEnabled(), { timeout: 10_000 })
      .toBe(true);
  }

  async expectConnectionSaveDisabled(): Promise<void> {
    await expect
      .poll(() => this.isConnectionSaveEnabled(), { timeout: 10_000 })
      .toBe(false);
  }

  /** Save — 화면이 닫히고 연결 목록으로 돌아오는 데까지.
   *  연결 하나를 등록할 때마다 연계 시스템이 그 주소로 SSH 접속을 시도하고,
   *  닿지 않는 주소면 시간 초과까지 약 10초를 기다린다(등록은 그래도 성공한다).
   *  화면은 건을 순차로 보내므로 대기 시간을 행 수에 맞춰 잡는다. */
  async saveConnections(): Promise<void> {
    const rowCount = await this.connectionFormRows.count();
    await humanClick(this.connectionSaveButton);
    await expect(this.connectionFormRows.first()).toBeHidden({
      timeout: 20_000 * rowCount + 20_000,
    });
  }

  // ── 그룹 편집 · 커넥션 삭제 · 커넥션 상세 (2026-08-06 식별자 부여) ─────

  /** 그룹 상세의 "Edit" — 편집 화면을 연다 */
  private get groupEditButton(): Locator {
    return this.page.getByRole('button', { name: 'Edit', exact: true });
  }
  /** 편집 모달 확정 */
  private get groupEditConfirmButton(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('source-service-edit-confirm'),
    });
  }
  /** 커넥션 표의 삭제 아이콘 (선택한 행을 지운다) */
  private get connectionDeleteButton(): Locator {
    return this.page.getByTestId('source-connection-delete');
  }
  private get connectionDeleteConfirmButton(): Locator {
    return this.page.locator('button', {
      has: this.page.getByTestId('source-connection-delete-confirm'),
    });
  }
  /** 커넥션 상세 — Information 패널 */
  private get connectionDetailInformation(): Locator {
    return this.page.getByTestId('source-connection-detail-information');
  }

  /** 그룹 이름을 바꾼다 */
  async renameGroup(from: string, to: string): Promise<void> {
    await this.selectGroup(from);
    await humanClick(this.groupEditButton.first());
    await expect(this.serviceNameInput).toBeVisible({ timeout: 15_000 });
    await humanFill(this.serviceNameInput, to);
    await humanClick(this.groupEditConfirmButton);
    await this.expectGroupListed(to);
  }

  /** 커넥션 한 건을 골라 지운다 */
  async deleteConnection(connName: string): Promise<void> {
    await this.checkConnection(connName);
    await humanClick(this.connectionDeleteButton);
    await humanClick(this.connectionDeleteConfirmButton);
    await expect(this.connectionRow(connName)).toBeHidden({ timeout: 30_000 });
  }

  /** 커넥션 상세를 열고 Information 패널이 값을 보여주는지 본다 */
  async expectConnectionDetail(connName: string, ip: string): Promise<void> {
    await this.openConnectionsTab();
    await humanClick(this.connectionRow(connName).first());
    await expect(this.connectionDetailInformation).toBeVisible({
      timeout: 15_000,
    });
    await expect(this.connectionDetailInformation).toContainText(connName);
    await expect(this.connectionDetailInformation).toContainText(ip);
  }

  /** 커넥션 목록에 그 이름이 보이는지 */
  async expectConnectionListed(connName: string): Promise<void> {
    await this.openConnectionsTab();
    await expect(this.connectionRow(connName)).toBeVisible({ timeout: 20_000 });
  }

  /** 커넥션 목록에서 사라졌는지 */
  async expectConnectionAbsent(connName: string): Promise<void> {
    await this.openConnectionsTab();
    await expect(this.connectionRow(connName)).toBeHidden({ timeout: 20_000 });
  }

  /** 열린 추가·수정 화면의 index 행 한 필드만 바꾼다 (수정 시나리오용) */
  async setConnectionRowField(
    index: number,
    field: 'name' | 'ip' | 'ssh-port' | 'user' | 'password',
    value: string,
  ): Promise<void> {
    await humanFill(
      this.connectionFormRows
        .nth(index)
        .locator(`input[data-testid="source-connection-${field}"]`),
      value,
    );
  }

  /** 열려 있는 입력 행 수 */
  async connectionRowCount(): Promise<number> {
    return this.connectionFormRows.count();
  }

  /** 목록 행에 그 값이 보이는지 (수정 결과 확인용) */
  async expectConnectionRowContains(
    connName: string,
    value: string,
  ): Promise<void> {
    await this.openConnectionsTab();
    await expect(this.connectionRow(connName)).toContainText(value, {
      timeout: 20_000,
    });
  }

  /** ★ mirinae PButton은 비활성을 class로만 표현한다(표준 disabled 속성이 붙지 않는다).
   *  toBeDisabled()·isEnabled()는 항상 "활성"으로 답하므로 클래스로 판정한다. */
  private async isMirinaeButtonDisabled(locator: Locator): Promise<boolean> {
    return locator.evaluate(el => {
      const button = (el.closest('button') ?? el) as HTMLElement;
      return button.className.split(/\s+/).includes('disabled');
    });
  }

  /** 그룹을 고른 직후에는 Detail 탭이 열려 있어 연결 목록이 아직 없다.
   *  버튼 상태를 보려면 Connections 탭을 먼저 열어야 한다.
   *  이미 열려 있으면(=Export 버튼이 보이면) 다시 클릭하지 않는다 — 행 선택 뒤
   *  탭을 재클릭하면 레이아웃이 바뀌어 클릭이 막힐 수 있다. */
  private async openConnectionsTab(): Promise<void> {
    if (await this.exportConnectionButton.isVisible().catch(() => false))
      return;
    await humanClick(this.connectionsTab);
    await expect(this.exportConnectionButton).toBeVisible({ timeout: 15_000 });
  }

  async expectExportDisabled(): Promise<void> {
    await this.openConnectionsTab();
    expect(
      await this.isMirinaeButtonDisabled(this.exportConnectionButton),
    ).toBe(true);
  }

  async expectExportEnabled(): Promise<void> {
    await this.openConnectionsTab();
    expect(
      await this.isMirinaeButtonDisabled(this.exportConnectionButton),
    ).toBe(false);
  }

  /** Export 클릭 → 확인 모달이 열린다(안내 문구로 판정). */
  async openExportConfirm(): Promise<void> {
    await humanClick(this.exportConnectionButton);
    await expect(this.exportNotice).toBeVisible({ timeout: 10_000 });
  }

  /** 확인 모달에서 파일 형식을 고른다(기본은 CSV). */
  async selectExportFormat(format: 'csv' | 'xlsx'): Promise<void> {
    await humanClick(
      this.page.getByTestId(`source-connection-export-format-${format}`),
    );
  }

  /** 암호화 컬럼이 빠진다는 안내가 실제로 보이는지. */
  async expectExportNoticeVisible(): Promise<void> {
    await expect(this.exportNotice).toBeVisible({ timeout: 10_000 });
  }

  /** 확인을 눌러 실제 다운로드까지 받고, 파일명과 내용을 함께 돌려준다.
   *  내용까지 읽는 이유는 암호화 컬럼이 정말 비어 있는지가 이 기능의 핵심 약속이라서다. */
  async confirmExportAndDownload(): Promise<{
    fileName: string;
    content: string;
  }> {
    const downloadEvent = this.page.waitForEvent('download', {
      timeout: 30_000,
    });
    await humanClick(this.exportConfirmButton);
    const download = await downloadEvent;

    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));

    return {
      fileName: download.suggestedFilename(),
      // utf-8 BOM은 벗겨서 헤더 비교가 첫 컬럼에서 어긋나지 않게 한다.
      content: Buffer.concat(chunks)
        .toString('utf-8')
        .replace(/^\uFEFF/, ''),
    };
  }

  /** 취소를 누르면 아무 일도 일어나지 않는다(안내 문구가 사라진다). */
  async cancelExport(): Promise<void> {
    await humanClick(this.exportCancelButton);
    await expect(this.exportNotice).toBeHidden({ timeout: 10_000 });
  }

  /** Agent Status / Connection Status 값 (source-group-status 의 data-status) */
  private get groupStatus(): Locator {
    return this.page.getByTestId('source-group-status');
  }

  /**
   * 연결 상태 점검(Refresh) — **상태가 success 가 된 뒤에야** 수집을 누른다.
   *
   * ★ 종전에는 Refresh 를 누르고 `collectInfraButton` 이 *enabled* 가 되기를 기다렸다. 그런데
   *   미리내 PButton 은 비활성을 **class 로만** 표현해 표준 `disabled` 속성이 붙지 않는다
   *   (DESIGN-MIRINAE §1.6). `toBeEnabled()` 는 언제나 참을 돌려주므로 그 기다림은 **아무것도
   *   기다리지 않았다** — 녹화를 보면 Refresh 를 누른 직후 상태가 Unknown 인 채로 Collect 를
   *   누르고 있다. 사람이라면 상태가 success 로 바뀌는 것을 보고 누른다.
   *
   *   기다릴 것은 버튼의 겉모습이 아니라 **화면이 말하는 상태**다. Refresh 는 서버에 다시 물어
   *   Agent Status 를 갱신하고, 그 값이 success 여야 수집이 실제로 결과를 가져온다.
   *
   * ★ 한 번 누르고 기다리기만 하면 안 된다 (2026-11-10). 화면은 Refresh 를 누를 때만 서버에
   *   다시 묻는다. 소스 서버를 막 켠 직후에는 연결은 되지만 에이전트가 아직 응답하지 않아
   *   PartialSuccess(또는 Failed)가 오고, 그 값은 다시 누르기 전까지 바뀌지 않는다. 사람도
   *   상태가 바뀔 때까지 다시 누른다 — 그래서 Success 가 될 때까지 다시 누른다.
   */
  async refreshGroupStatus(): Promise<void> {
    await expect(async () => {
      await humanClick(this.groupRefreshButton);
      await expect(this.groupStatus).toHaveAttribute('data-status', 'Success', {
        timeout: 15_000,
      });
    }).toPass({ timeout: 180_000, intervals: [10_000] });
  }

  /** 인프라 수집 실행 (그룹단위 import-infra) — 선택된 그룹 상세에서 Refresh 후 Collect Infra */
  async collectInfra(): Promise<void> {
    await this.refreshGroupStatus();
    await humanClick(this.collectInfraButton);
  }

  /** 소프트웨어 수집 실행 (그룹단위 import-software) — Refresh 후 Collect SW */
  async collectSoftware(): Promise<void> {
    await this.refreshGroupStatus();
    await humanClick(this.collectSwButton);
  }

  /**
   * 수집된 인프라를 damselfly 소스모델(OnPremiseModel, "Basic")로 저장.
   * ★ Collect Infra 버튼이 수집 후 Refine 팝업을 *자동으로* 연다(SourceServiceDetail getSourceGroupInfras).
   *   따라서 팝업이 열린 상태에서 Convert(좌 수집→우 정제) → Save(활성화) → 모델명 입력 → 확인.
   */
  async saveCollectedInfraAsSourceModel(name: string): Promise<void> {
    await humanClick(this.refineConvertButton);
    await humanClick(this.refineSaveButton); // Convert 후 활성화(자동 대기)
    await humanFill(this.refineModelNameInput, name);
    await humanClick(this.refineModelNameConfirm);
    // 저장은 모델 두 개(소스 원본 → 계획 모델)를 차례로 만들고, 둘 다 끝나야 창이 닫힌다.
    // 닫히기 전에 다음 화면으로 넘어가면 두 번째 요청이 끊긴다. (2026-11-19)
    await expect(this.refineConvertButton).toBeHidden({ timeout: 60_000 });
  }

  /** 수집된 소프트웨어를 damselfly 소스모델(SoftwareModel, "Basic")로 저장(인프라와 동일 팝업 흐름). */
  async saveCollectedSwAsSourceModel(name: string): Promise<void> {
    // Several servers' packages make a large tree, and the viewer is still drawing it when the
    // button appears - the click waits for the layout to settle (measured: past 15s for five).
    await this.expectCollectViewerOpen();
    await humanClick(this.refineConvertButton, { timeout: 180_000 });
    await humanClick(this.refineSaveButton, { timeout: 180_000 });
    await humanFill(this.refineModelNameInput, name);
    await humanClick(this.refineModelNameConfirm);
    // 저장은 모델 두 개(소스 원본 → 계획 모델)를 차례로 만들고, 둘 다 끝나야 창이 닫힌다.
    // 닫히기 전에 다음 화면으로 넘어가면 두 번째 요청이 끊긴다. (2026-11-19)
    await expect(this.refineConvertButton).toBeHidden({ timeout: 60_000 });
  }

  /** 수집 결과 창이 열렸다(Collect 가 수집을 마치면 자동으로 연다). */
  async expectCollectViewerOpen(): Promise<void> {
    // Collection runs server by server. On a cloud source each one goes through the agent over SSH,
    // about two minutes per server on NHN (2026-12-16), so five servers need ten minutes or more.
    await expect(this.refineConvertButton).toBeVisible({
      timeout: 20 * 60_000,
    });
  }

  /** 수집된 버킷을 소스 모델 + 계획 모델로 저장(인프라·SW 와 같은 수집 결과 창 흐름). */
  async saveCollectedObjectStorageAsSourceModel(name: string): Promise<void> {
    await humanClick(this.refineConvertButton);
    await humanClick(this.refineSaveButton);
    await humanFill(this.refineModelNameInput, name);
    await humanClick(this.refineModelNameConfirm);
    await expect(this.refineConvertButton).toBeHidden({ timeout: 60_000 });
  }

  /** 선택된 소스그룹 삭제 (delete-source-group) */
  async deleteSelectedGroup(): Promise<void> {
    await humanClick(this.deleteGroupIcon);
    await humanClick(this.deleteConfirmButton);
  }

  // ───────────────────────── 검증 ─────────────────────────

  async expectOnPage(): Promise<void> {
    await expect(this.page).toHaveURL(/source-services/);
    await expect(this.pageHeader).toBeVisible();
  }

  async expectGroupListed(name: string): Promise<void> {
    await this.revealGroup(name);
    await expect(this.groupRow(name).first()).toBeVisible({ timeout: 15_000 });
  }

  async expectGroupNotListed(name: string): Promise<void> {
    await expect(this.groupRow(name).first()).toHaveCount(0);
  }

  async expectConnectionListed(name: string): Promise<void> {
    await expect(this.connectionRow(name).first()).toBeVisible({
      timeout: 15_000,
    });
  }

  /** 인프라 수집 결과 조회 확인 — Collect Infra가 수집 후 Refine 팝업을 자동으로 열어
   *  Convert 버튼이 노출되면 수집 결과가 조회 가능한 상태다. 실 honeybee SSH 수집이라 최대 120s. */
  async expectInfraCollected(): Promise<void> {
    await expect(this.refineConvertButton).toBeVisible({ timeout: 120_000 });
  }

  async expectSoftwareCollected(): Promise<void> {
    await expect(this.refineConvertButton).toBeVisible({ timeout: 120_000 });
  }

  // ───────────────────────── 연결 정보 파일 가져오기 — 오류 경로 ─────────────────────────

  /** 새 그룹 창을 열고 이름을 넣은 뒤 연결 정보를 켠다. 파일 가져오기는 이 상태에서만 쓸 수 있다. */
  async startGroupWithConnections(name: string): Promise<void> {
    await humanClick(this.addGroupButton);
    await humanFill(this.serviceNameInput, name);
    await humanClick(this.withConnectionToggle);
  }

  /** Import Source Connection 을 눌러 파일을 고른다 — 사람이 파일 창에서 고르는 것과 같게. */
  async importConnectionFile(fileName: string, content: string): Promise<void> {
    const button = this.page.getByTestId('source-import-file');
    const [chooser] = await Promise.all([
      this.page.waitForEvent('filechooser', { timeout: 15_000 }),
      humanClick(button),
    ]);
    await chooser.setFiles({
      name: fileName,
      mimeType: 'text/csv',
      buffer: Buffer.from(content, 'utf-8'),
    });
  }

  get importFileErrors(): Locator {
    return this.page.getByTestId('source-import-file-errors');
  }

  get importCount(): Locator {
    return this.page.getByTestId('source-import-count');
  }

  get importReplaceConfirm(): Locator {
    return this.page.getByTestId('source-import-replace-confirm');
  }

  async answerImportReplace(replace: boolean): Promise<void> {
    await humanClick(
      this.page.getByTestId(
        replace ? 'source-import-replace-ok' : 'source-import-replace-cancel',
      ),
    );
    await expect(this.importReplaceConfirm).toBeHidden({ timeout: 10_000 });
  }

  /** 손으로 넣은 연결의 이름 목록 칸(입력이 막힌 칸). testid 는 감싼 요소와 input 양쪽에 붙는다. */
  async connectionNamesShown(): Promise<string> {
    return this.page
      .locator('input[data-testid="source-service-connection-names"]')
      .inputValue();
  }

  /** Go add Source Connection 으로 연결 하나를 넣고 그룹 창으로 돌아온다. */
  async addConnectionByHand(conn: Connection): Promise<void> {
    await humanClick(this.goAddConnectionButton);
    await this.fillConnection(conn);
    await humanClick(this.connApplyButton);
  }

  /**
   * 등록 버튼을 눌러 *보내려던 요청 본문*을 돌려준다. 요청은 서버에 닿기 전에 끊는다 —
   * 무엇이 실려 나가는지만 보면 되고, 그룹을 실제로 만들 필요가 없다.
   */
  async captureRegisterRequest(): Promise<any> {
    let body: any = null;
    await this.page.route('**/api/cm-honeybee/register-source-group', route => {
      body = route.request().postDataJSON();
      return route.abort();
    });
    await humanClick(this.groupConfirmButton);
    await expect.poll(() => body, { timeout: 15_000 }).not.toBeNull();
    await this.page.unroute('**/api/cm-honeybee/register-source-group');
    return body;
  }
}

/** 연결정보 데이터 형태(스텝에서 fixtures로 조립) */
export type Connection = {
  name: string;
  ip: string;
  sshPort?: string | number;
  user: string;
  password?: string;
  privateKey?: string;
  description?: string;
};
