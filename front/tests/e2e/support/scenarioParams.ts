/**
 * Values the v0.7.0 integration scenario reads from the environment.
 *
 * The same scenario runs in two places - our own environment and the consortium's - and the
 * clouds it migrates to differ between them. Writing the clouds into the scenario would mean
 * keeping one copy per environment, so the scenario names a slot instead (`${CSP_A}`) and each
 * run fills it. A slot may carry a default after `:-`, as in a shell: `${CSP_A:-aws}`.
 */
export function resolveParam(value: string): string {
  const m = value.match(/^\$\{(\w+)(?::-([^}]*))?\}$/);
  if (!m) return value;
  const [, name, fallback] = m;
  const resolved = process.env[name] ?? fallback;
  if (resolved === undefined || resolved === '') {
    throw new Error(
      `${name} 가 없다 — 시나리오가 이 값을 환경에서 읽는다(기본값도 없다)`,
    );
  }
  return resolved;
}

/**
 * Specs the CM-Beetle test runs migrated to successfully, per cloud
 * (cm-beetle v0.6.6 cmd/test-cli/infra/testresult).
 *
 * The recommendation offers many candidates and some of them have never been tried by anyone.
 * Picking one that the framework's own tests went through keeps a failure in the scenario
 * about our flow rather than about an untried instance type. A run can replace the list for one
 * cloud with TEST_PREFER_SPECS_<CSP> (comma separated, e.g. TEST_PREFER_SPECS_GCP) - per cloud,
 * because one run migrates to two clouds.
 */
const BEETLE_TESTED_SPECS: Record<string, string[]> = {
  aws: ['t3.large', 't2.large', 't3.medium'],
  azure: ['standard_d2s_v5', 'standard_d2_v5'],
  gcp: ['e2-standard-2', 'e2-highcpu-2'],
  ncp: ['s2-g3', 'ci2-g3'],
  alibaba: ['ecs.e-c1m1.large', 'ecs.e-c1m4.large'],
  ibm: ['bx2-2x8'],
  nhn: ['c2.c2m2', 'm2.c2m4'],
};

export function preferredSpecs(csp: string): string[] {
  const override = process.env[`TEST_PREFER_SPECS_${csp.toUpperCase()}`];
  if (override) {
    return override
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }
  return BEETLE_TESTED_SPECS[csp.toLowerCase()] ?? [];
}
