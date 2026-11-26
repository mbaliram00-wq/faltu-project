#!/usr/bin/env node
/**
 * Read-only GitHub Actions evidence classifier for Faltu issue #54.
 * A zero-step failed job is NOT a failing application test.
 * Run: GH_TOKEN="$(gh auth token)" node scripts/diagnose-actions-run.mjs <run-id>
 */
import { pathToFileURL } from 'node:url';

function hasRecordedSteps(job) {
  return Array.isArray(job.steps) && job.steps.length > 0;
}

export function classifyJobs(jobs) {
  if (!Array.isArray(jobs)) throw new TypeError('jobs must be an array');
  const failures = jobs.filter((job) => job.conclusion === 'failure');
  const executedFailures = failures.filter(hasRecordedSteps);
  const noStepFailures = failures.filter((job) => !hasRecordedSteps(job));
  const jobsWithSteps = jobs.filter(hasRecordedSteps).length;
  const unallocatedFailures = noStepFailures.filter((job) =>
    Array.isArray(job.steps) && job.steps.length === 0 &&
    (job.runner_id === 0 || job.runner_id === null) &&
    (job.runner_name === '' || job.runner_name === null),
  );
  let classification = 'NO_RECORDED_FAILURE';
  if (jobs.length === 0) classification = 'NO_JOB_DATA';
  else if (unallocatedFailures.length > 0 && executedFailures.length > 0) classification = 'MIXED_PRE_RUNNER_AND_EXECUTED_FAILURE';
  else if (unallocatedFailures.length > 0) classification = 'PRE_RUNNER_FAILURE';
  else if (executedFailures.length > 0) classification = 'EXECUTED_JOB_FAILURE';
  else if (noStepFailures.length > 0) classification = 'FAILED_BEFORE_STEPS_UNKNOWN_RUNNER';
  // A successful run containing only skipped or step-less jobs is not
  // evidence that a lint, typecheck, test or scan assertion ran.
  else if (jobsWithSteps === 0) {
    classification = 'NO_EXECUTED_STEPS';
  }

  return {
    classification,
    totalJobs: jobs.length,
    failedJobs: failures.length,
    unallocatedFailedJobs: unallocatedFailures.length,
    failedJobsWithSteps: executedFailures.length,
    jobsWithSteps,
    skippedJobs: jobs.filter((job) => job.conclusion === 'skipped').length,
    jobs: jobs.map((job) => ({
      name: job.name,
      conclusion: job.conclusion,
      runnerAllocated: Boolean(job.runner_id && job.runner_name),
      recordedSteps: Array.isArray(job.steps) ? job.steps.length : 0,
    })),
  };
}

async function requestJson(url, fetcher, token) {
  const res = await fetcher(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    // Never echo headers, response bodies, tokens or private runner annotations.
    throw new Error(`GitHub Actions read failed (HTTP ${res.status}). Check token permissions and run ID.`);
  }
  return res.json();
}

export async function diagnoseRun({ repo, runId, token, fetcher = fetch }) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('Invalid owner/repository');
  if (!/^\d{1,20}$/.test(String(runId))) throw new Error('Invalid numeric run ID');
  if (!token) throw new Error('Set GH_TOKEN or GITHUB_TOKEN with read access to Actions in this private repository');
  const base = `https://api.github.com/repos/${repo}/actions/runs/${runId}`;
  const run = await requestJson(base, fetcher, token);
  const jobs = [];
  let page = 1;
  let total = 0;
  do {
    const data = await requestJson(`${base}/jobs?per_page=100&page=${page}`, fetcher, token);
    if (!Array.isArray(data.jobs) || !Number.isSafeInteger(data.total_count) || data.total_count < 0) {
      throw new Error('Unexpected jobs response from GitHub');
    }
    total = data.total_count;
    jobs.push(...data.jobs);
    page += 1;
    if (page > 11 && jobs.length < total) throw new Error('More than 1,000 jobs; report incomplete, refusing to classify');
  } while (jobs.length < total);

  return {
    repository: repo,
    runId: String(runId),
    runConclusion: run.conclusion ?? null,
    headSha: run.head_sha ?? null,
    ...classifyJobs(jobs),
    note: 'A failed job with zero steps and no runner is a pre-execution symptom, not proof of broken code. Investigate Actions policy/billing/runner allocation in the GitHub UI. Do not merge without actual exact-head checks.',
  };
}

async function main() {
  const [runId, repo = 'mbaliram00-wq/faltu-project'] = process.argv.slice(2);
  const report = await diagnoseRun({
    repo,
    runId: runId ?? '',
    token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '',
  });
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  if (report.runConclusion !== 'success' || report.classification !== 'NO_RECORDED_FAILURE') process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'CI diagnostic failed');
    process.exitCode = 1;
  });
}
