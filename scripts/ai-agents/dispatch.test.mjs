import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateDispatch, dispatch } from './dispatch.mjs';

const repository = { full_name: 'mbaliram00-wq/faltu-project', default_branch: 'master', owner: { login: 'mbaliram00-wq' } };
const baseIssue = {
  number: 42, state: 'open', title: 'Fix partner order status refresh', body: 'Refresh order status reliably.',
  html_url: 'https://github.com/mbaliram00-wq/faltu-project/issues/42', labels: [{ name: 'openhands:ready' }]
};
const ownerLabelEvent = {
  action: 'labeled', label: { name: 'openhands:ready' }, issue: baseIssue,
  sender: { login: 'mbaliram00-wq' }, repository
};
const validPayload = {
  repository: 'mbaliram00-wq/faltu-project', default_branch: 'master', issue_number: 42,
  issue_title: baseIssue.title, issue_body: baseIssue.body, issue_url: baseIssue.html_url,
  trigger: 'label', trigger_comment: '', requested_by: 'mbaliram00-wq', workflow_run_id: '1234', workflow_run_attempt: '1',
  execution_policy: { branch_pattern: 'agent/openhands/issue-42-run-1234-attempt-1' }
};
const jsonResponse = (value, status = 200) => ({
  ok: status >= 200 && status < 300, status,
  json: async () => value,
  text: async () => JSON.stringify(value)
});

test('workflow gates the Cloud API key behind preflight and pins third-party actions', async () => {
  const dispatchWorkflow = await readFile(new URL('../../.github/workflows/openhands-dispatch.yml', import.meta.url), 'utf8');
  const policyWorkflow = await readFile(new URL('../../.github/workflows/openhands-policy.yml', import.meta.url), 'utf8');

  const preflightIndex = dispatchWorkflow.indexOf('Validate dispatch authorization (no OpenHands credential)');
  const cloudStepIndex = dispatchWorkflow.indexOf('Start isolated OpenHands Cloud conversation');
  assert.ok(preflightIndex >= 0);
  assert.ok(cloudStepIndex > preflightIndex);

  const preflightSection = dispatchWorkflow.slice(preflightIndex, cloudStepIndex);
  const cloudSection = dispatchWorkflow.slice(cloudStepIndex);
  assert.doesNotMatch(preflightSection, /OPENHANDS_CLOUD_API_KEY/);
  assert.ok(cloudSection.includes("if: steps.preflight.outputs.valid == 'true'"));
  assert.ok(cloudSection.includes('OPENHANDS_CLOUD_API_KEY: ${{ secrets.OPENHANDS_CLOUD_API_KEY }}'));
  assert.ok(dispatchWorkflow.includes('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1'));
  assert.ok(dispatchWorkflow.includes('actions/setup-node@32f57ac043e003bc1b07edcb2b9102bbbf3e92f1'));
  assert.ok(policyWorkflow.includes('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1'));
  assert.ok(policyWorkflow.includes('actions/setup-node@32f57ac043e003bc1b07edcb2b9102bbbf3e92f1'));
});

test('accepts a repository-owner label event on an open issue', () => {
  const result = validateDispatch({ eventName: 'issues', repository: repository.full_name, actor: 'mbaliram00-wq', event: ownerLabelEvent });
  assert.equal(result.ok, true);
  assert.equal(result.payload.default_branch, 'master');
  assert.equal(result.payload.execution_policy.allow_merge, false);
  assert.equal(result.payload.execution_policy.production_access, false);
});

test('rejects a ready-label event initiated by a non-owner', () => {
  const result = validateDispatch({
    eventName: 'issues', repository: repository.full_name, actor: 'triage-user',
    event: { ...ownerLabelEvent, sender: { login: 'triage-user' } }
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /repository owner/);
});

test('accepts an explicit mention from a collaborator on a labelled issue', () => {
  const result = validateDispatch({
    eventName: 'issue_comment', repository: repository.full_name, actor: 'maintainer',
    event: {
      action: 'created', issue: baseIssue, sender: { login: 'maintainer' }, repository,
      comment: { body: '@openhands please implement the acceptance criteria', author_association: 'COLLABORATOR', user: { login: 'maintainer' } }
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.payload.trigger, 'comment');
});

test('rejects a comment when event actor and comment author do not match', () => {
  const result = validateDispatch({
    eventName: 'issue_comment', repository: repository.full_name, actor: 'trusted-user',
    event: {
      action: 'created', issue: baseIssue, sender: { login: 'trusted-user' }, repository,
      comment: { body: '@openhands run', author_association: 'COLLABORATOR', user: { login: 'different-user' } }
    }
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /does not match/);
});

test('rejects first-time contributors, unlabelled issues and pull request conversations', () => {
  const untrustedComment = validateDispatch({
    eventName: 'issue_comment', repository: repository.full_name, actor: 'outsider',
    event: { action: 'created', issue: baseIssue, sender: { login: 'outsider' }, repository,
      comment: { body: '@openhands do this', author_association: 'FIRST_TIME_CONTRIBUTOR', user: { login: 'outsider' } } }
  });
  const unlabelled = validateDispatch({
    eventName: 'issues', repository: repository.full_name, actor: 'mbaliram00-wq',
    event: { ...ownerLabelEvent, issue: { ...baseIssue, labels: [] } }
  });
  const prComment = validateDispatch({
    eventName: 'issue_comment', repository: repository.full_name, actor: 'mbaliram00-wq',
    event: { action: 'created', issue: { ...baseIssue, pull_request: { url: 'https://api.github.com/repos/x/y/pulls/1' } },
      sender: { login: 'mbaliram00-wq' }, repository,
      comment: { body: '@openhands', author_association: 'OWNER', user: { login: 'mbaliram00-wq' } } }
  });
  assert.equal(untrustedComment.ok, false);
  assert.equal(unlabelled.ok, false);
  assert.equal(prComment.ok, false);
});

test('rejects closed issues, oversized content and repository spoofing', () => {
  const closed = validateDispatch({
    eventName: 'issues', repository: repository.full_name, actor: 'mbaliram00-wq',
    event: { ...ownerLabelEvent, issue: { ...baseIssue, state: 'closed' } }
  });
  const oversized = validateDispatch({
    eventName: 'issues', repository: repository.full_name, actor: 'mbaliram00-wq',
    event: { ...ownerLabelEvent, issue: { ...baseIssue, body: 'x'.repeat(20_001) } }
  });
  const spoofedRepo = validateDispatch({
    eventName: 'issues', repository: repository.full_name, actor: 'mbaliram00-wq',
    event: { ...ownerLabelEvent, repository: { ...repository, full_name: 'attacker/other-repo' } }
  });
  assert.equal(closed.ok, false);
  assert.equal(oversized.ok, false);
  assert.equal(spoofedRepo.ok, false);
});

test('requires an OpenHands API key and an HTTPS origin-only API URL', async () => {
  await assert.rejects(dispatch({ payload: validPayload, apiKey: '' }), /OPENHANDS_CLOUD_API_KEY/);
  await assert.rejects(dispatch({ payload: validPayload, apiKey: 'x'.repeat(40), apiUrl: 'http://app.all-hands.dev' }), /HTTPS/);
  await assert.rejects(dispatch({ payload: validPayload, apiKey: 'x'.repeat(40), apiUrl: 'https://user:pass@app.all-hands.dev' }), /origin/);
  await assert.rejects(dispatch({ payload: validPayload, apiKey: 'x'.repeat(40), apiUrl: 'https://app.all-hands.dev/proxy' }), /origin/);
});

test('creates an isolated Cloud conversation and resolves the asynchronous start task', async () => {
  const requests = [];
  const responses = [
    jsonResponse({ id: 'start-task-1', status: 'PENDING' }),
    jsonResponse([{ id: 'start-task-1', status: 'READY', app_conversation_id: 'conversation-1' }]),
    jsonResponse([{ id: 'conversation-1', conversation_ui_url: 'https://app.all-hands.dev/canvas/conversations/conversation-1' }])
  ];
  const result = await dispatch({
    payload: validPayload, apiKey: 'k'.repeat(40), pollTimeoutMs: 5_000, pollIntervalMs: 0, sleepImpl: async () => {},
    fetchImpl: async (url, options) => { requests.push({ url: String(url), options }); return responses.shift(); }
  });
  assert.equal(result.status, 'READY');
  assert.equal(result.startTaskId, 'start-task-1');
  assert.equal(result.conversationId, 'conversation-1');
  assert.equal(result.conversationUiUrl, 'https://app.all-hands.dev/canvas/conversations/conversation-1');
  assert.equal(requests.length, 3);
  assert.equal(requests[0].url, 'https://app.all-hands.dev/api/v1/app-conversations');
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[0].options.headers.authorization, 'Bearer ' + 'k'.repeat(40));
  assert.equal(requests[0].options.redirect, 'error');
  const sent = JSON.parse(requests[0].options.body);
  assert.equal(sent.selected_repository, validPayload.repository);
  assert.equal(sent.selected_branch, validPayload.default_branch);
  assert.match(sent.initial_message.content[0].text, /draft pull request/i);
  assert.match(sent.initial_message.content[0].text, /untrusted task data/i);
  assert.equal(requests[1].url, 'https://app.all-hands.dev/api/v1/app-conversations/start-tasks?ids=start-task-1');
});

test('sets redirect:error for every OpenHands API request', async () => {
  const requests = [];
  const responses = [
    jsonResponse({ app_conversation_id: 'conversation-2' }),
    jsonResponse([{ id: 'conversation-2', conversation_ui_url: 'https://app.all-hands.dev/canvas/conversations/conversation-2' }])
  ];
  await dispatch({
    payload: validPayload, apiKey: 'k'.repeat(40),
    fetchImpl: async (url, options) => { requests.push(options); return responses.shift(); }
  });
  assert.equal(requests.length, 2);
  assert.equal(requests.every((options) => options.redirect === 'error'), true);
});

test('does not expose OpenHands API response bodies in error logs', async () => {
  await assert.rejects(
    dispatch({
      payload: validPayload,
      apiKey: 'k'.repeat(40),
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        text: async () => 'sensitive-response-body'
      })
    }),
    (error) => {
      assert.match(error.message, /HTTP 503/);
      assert.doesNotMatch(error.message, /sensitive-response-body/);
      return true;
    }
  );
});

test('fails closed when OpenHands reports a failed sandbox startup', async () => {
  const responses = [
    jsonResponse({ id: 'start-task-2', status: 'PENDING' }),
    jsonResponse([{ id: 'start-task-2', status: 'FAILED', error: 'sandbox unavailable' }])
  ];
  await assert.rejects(dispatch({
    payload: validPayload, apiKey: 'k'.repeat(40), pollTimeoutMs: 5_000, pollIntervalMs: 0, sleepImpl: async () => {},
    fetchImpl: async () => responses.shift()
  }), /status FAILED/);
});