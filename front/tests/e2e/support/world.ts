/**
 * Scenario-wide state shared across steps (identifying created infra/nodes, recommendation
 * results, etc.). A migration scenario spans several screens and stages, so the identifiers
 * of created resources are collected here for later stages (nginx install, load test,
 * cleanup) to reference.
 */
export const scenarioState: {
  /** Name of the source group currently in play (recorded by the register step → referenced by the collect/save steps) */
  sourceGroupName?: string;
  /** Name of the source model currently in play (recorded by the source-model/custom-model save steps → referenced by the recommend step).
   *  Kept here rather than as a module-local variable because different step files need to see the same value. */
  sourceModelName?: string;
  /** Name of the infra planning model the recommendation runs on (recorded by the planning/custom save
   *  steps and the planning-model select step). A source model cannot be recommended from. */
  planningModelName?: string;
  /** Name of the created target infra (MCI) */
  infraName?: string;
  /** ID of the created infra (within nsId) */
  infraId?: string;
  /** ID of the node targeted for load/commands */
  nodeId?: string;
  /** Node's public IP (host for external nginx access / load target) */
  nodePublicIp?: string;
  /** Node's SSH account — nodes created by tumblebug use cb-user (different from the source server's ubuntu) */
  nodeUserName?: string;
  /** List of the node's security group ids — the targets to open port 80 on */
  securityGroupIds?: string[];
  /** 값 참조 실경로 시나리오가 쓰는 타깃 모델 이름 */
  taskReferenceTargetModel?: string;
  /** 팔레트에서 끌어다 놓은 컴포넌트 이름 */
  taskReferenceDroppedComponent?: string;
  /** Name of the workflow the task-value-reference scenarios are working on */
  taskReferenceWorkflowName?: string;
  /** Id of the workflow those scenarios created through the API, so it can be removed after */
  taskReferenceSeededWorkflowId?: string;
  /** Last recommended spec (for verification) */
  lastRecommendedSpec?: string;
  /** Name of the software source model (SW collect → referenced by the SW recommend step) */
  softwareSourceModelName?: string;
  /** Name of the software migration workflow (run → referenced by the status-check step) */
  /** 워크플로우에서 직접 바꾼 인스턴스 스펙 (트랙1) */
  workflowSpec?: string;
  softwareWorkflowName?: string;
  /**
   * The *time the software migration workflow was run*.
   *
   * This is the only key for singling out grasshopper runs as ours. Neither the infra name
   * (`infra101`) nor the node id distinguishes it from records left by a prior run, because
   * cb-tumblebug reuses the same values.
   */
  swRunStartedAt?: number;
  /** cm-grasshopper execution ids (only those started by this run) */
  swExecutionIds?: string[];
  /** Per-software results reported by the API — compared against the results screen */
  swMigrationRows?: any[];
  /** Kinds of software checked so far, reported together by the install-result summary step. */
  swResultKinds?: string[];
  /** 구간8: the workflow put together by hand and the name seed of the infra it makes. */
  t2tWorkflowName?: string;
  t2tSeed?: string;
  /** Whether the nginx targeted by the load test came up *via software migration* */
  nginxFromMigration?: boolean;
  /** File name the browser was given for the last connection export (checked by the export step) */
  exportedFileName?: string;
  /** Contents of that exported file, so the step can check the columns actually written */
  exportedFileContent?: string;
  /** The notice that was opened, so the next step can check that *it* was marked read */
  notificationId?: string;
  /** Workflow saved from a target model, and that model's name (checked by the lookup step) */
  lookupWorkflowName?: string;
  lookupTargetModelName?: string;
} = {};

export function resetScenarioState(): void {
  for (const k of Object.keys(scenarioState)) {
    delete (scenarioState as Record<string, unknown>)[k];
  }
}
