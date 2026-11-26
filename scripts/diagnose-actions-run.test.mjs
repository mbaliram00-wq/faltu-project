import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyJobs, diagnoseRun } from './diagnose-actions-run.mjs';

const job = (name, conclusion, { runnerId = 0, runnerName = '', steps = [] } = {}) => ({
  name, conclusion, runner_id: runnerId, runner_name: runnerName, steps,
});

test('classifies GitHub no-runner/zero-step failures without calling them test failures', () => {
  const report = classifyJobs([
    job('gate', 'failure'),
    job('integration', 'skipped'),
    job('docker', 'skipped'),
  ]);
  assert.equal(report.classification, 'PRE_RUNNER_FAILURE');
  assert.equal(report.unallocatedFailedJobs, 1);
  assert.equal(report.failedJobsWithSteps, 0);
  assert.equal(report.skippedJobs, 2);
});

test('separates a failing executed job from a pre-runner failure', () => {
  const report = classifyJobs([
    job('gate', 'failure', { runnerId: 17, runnerName: 'runner', steps: [{ name: 'test', conclusion: 'failure' }] }),
    job('security', 'failure'),
  ]);
  assert.equal(report.classification, 'MIXED_PRE_RUNNER_AND_EXECUTED_FAILURE');
  assert.equal(report.failedJobsWithSteps, 1);
  assert.equal(report.unallocatedFailedJobs, 1);
});

test('does not report skipped jobs as test failures', () => {
  const report = classifyJobs([job('gate', 'success', { runnerId: 20, runnerName: 'runner', steps: [{ name: 'test', conclusion: 'success' }] }), job('conditional android', 'skipped')]);
  assert.equal(report.classification, 'NO_RECORDED_FAILURE');
  assert.equal(report.skippedJobs, 1);
});

test('successful-looking runs with only skipped or step-less jobs are not executable evidence', () => {
  const skipped = classifyJobs([job('gate', 'skipped'), job('integration', 'skipped')]);
  assert.equal(skipped.classification, 'NO_EXECUTED_STEPS');
  assert.equal(skipped.jobsWithSteps, 0);
  assert.equal(skipped.failedJobs, 0);

  const noSteps = classifyJobs([job('gate', 'success', { runnerId: 31, runnerName: 'runner' })]);
  assert.equal(noSteps.classification, 'NO_EXECUTED_STEPS');
  assert.equal(noSteps.jobsWithSteps, 0);

  const valid = classifyJobs([
    job('gate', 'success', { runnerId: 31, runnerName: 'runner', steps: [{ name: 'pnpm verify', conclusion: 'success' }] }),
    job('conditional android', 'skipped'),
  ]);
  assert.equal(valid.classification, 'NO_RECORDED_FAILURE');
  assert.equal(valid.jobsWithSteps, 1);
});

test('unknown step-less failure is not falsely attributed to unavailable runners', () => {
  const report = classifyJobs([job('gate', 'failure', { runnerId: 20, runnerName: 'runner' })]);
  assert.equal(report.classification, 'FAILED_BEFORE_STEPS_UNKNOWN_RUNNER');
});

test('private-repository diagnostics are read-only and do not echo the token', async () => {
  const seen = [];
  const fetcher = async (url, opts) => {
    seen.push({ url, headers: opts.headers });
    return {
      ok: true,
      json: async () => url.endsWith('/jobs?per_page=100&page=1')
        ? { total_count: 1, jobs: [job('gate', 'failure')] }
        : { head_sha: 'abc123', conclusion: 'failure' },
    };
  };
  const result = await diagnoseRun({ repo: 'mbaliram00-wq/faltu-project', runId: '44885095602', token: 'example-secret', fetcher });
  assert.equal(result.classification, 'PRE_RUNNER_FAILURE');
  assert.equal(result.headSha, 'abc123');
  assert.equal(seen.length, 2);
  assert.equal(seen[0].headers.Authorization, 'Bearer example-secret');
  assert.ok(!JSON.stringify(result).includes('example-secret'));
});

test('refuses missing token, invalid repo and nonnumeric run IDs before network', async () => {
  const fetcher = () => { throw new Error('must not call network'); };
  await assert.rejects(diagnoseRun({ repo: 'bad/../../path', runId: '123', token: 'token', fetcher }));
  await assert.rejects(diagnoseRun({ repo: 'a/b', runId: 'not-a-run', token: 'token', fetcher }));
  await assert.rejects(diagnoseRun({ repo: 'a/b', runId: '123', token: '', fetcher }));
});

test('does not classify incomplete or malformed GitHub Jobs responses as healthy', async () => {
  const fetcher = async (url) => ({
    ok: true,
    json: async () => url.includes('/jobs?') ? { jobs: [], total_count: 'not-a-number' } : { conclusion: 'success' },
  });
  await assert.rejects(diagnoseRun({ repo: 'a/b', runId: '123', token: 'x', fetcher }), /Unexpected jobs response/);
});

test('absent runner metadata is not affirmative evidence of pre-runner failure', () => {
  const report = classifyJobs([{ name: 'gate', conclusion: 'failure', steps: [] }]);
  assert.equal(report.classification, 'FAILED_BEFORE_STEPS_UNKNOWN_RUNNER');
  assert.equal(report.unallocatedFailedJobs, 0);
});

test('absent step metadata is not affirmative evidence of zero-step failure', () => {
  const report = classifyJobs([{ name: 'gate', conclusion: 'failure', runner_id: 0, runner_name: '' }]);
  assert.equal(report.classification, 'FAILED_BEFORE_STEPS_UNKNOWN_RUNNER');
  assert.equal(report.unallocatedFailedJobs, 0);
});

test('explicit zero runner and empty steps establish pre-runner failure', () => {
  const report = classifyJobs([{ name: 'gate', conclusion: 'failure', runner_id: 0, runner_name: '', steps: [] }]);
  assert.equal(report.classification, 'PRE_RUNNER_FAILURE');
  assert.equal(report.unallocatedFailedJobs, 1);
});
