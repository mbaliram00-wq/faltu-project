import test from 'node:test';
import assert from 'node:assert/strict';
import { validateDispatch, dispatch } from './dispatch.mjs';

const baseIssue = {
  number: 42,
  state: 'open',
  title: 'Fix partner order status refresh',
  body: 'Refresh order status reliably.',
  html_url: 'https://github.com/mbaliram00-wq/faltu-project/issues/42',
  labels: [{ name: 'openhands:ready' }]
};

const ownerLabelEvent = {
  action: 'labeled',
  label: { name: 'openhands:ready' },
  issue: baseIssue,
  sender: { login: 'mbaliram00-wq' },
  repository: { owner: { login: 'mbaliram00-wq' } }
};

test('accepts a repository-owner label event on an open issue', () => {
  const result = validateDispatch({
    eventName: 'issues',
    repository: 'mbaliram00-wq/faltu-project',
    actor: 'mbaliram00-wq',
    event: ownerLabelEvent
  });
  assert.equal(result.ok, true);
  assert.equal(result.payload.execution_policy.allow_merge, false);
  assert.equal(result.payload.execution_policy.production_access, false);
});

test('rejects a ready-label event initiated by a non-owner', () => {
  const result = validateDispatch({
    eventName: 'issues',
    repository: 'mbaliram00-wq/faltu-project',
    actor: 'triage-user',
    event: {
      ...ownerLabelEvent,
      sender: { login: 'triage-user' }
    }
  });
  assert.equal(result.ok, false);
  assert.match(result.reason, /repository owner/);
});

test('accepts an explicit mention from a collaborator only when issue is labelled', () => {
  const result = validateDispatch({
    eventName: 'issue_comment',
    repository: 'mbaliram00-wq/faltu-project',
    actor: 'maintainer',
    event: {
      action: 'created',
      issue: baseIssue,
      comment: { body: '@openhands please implement the acceptance criteria', author_association: 'COLLABORATOR' }
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.payload.trigger, 'comment');
});

test('rejects comments from non-collaborators', () => {
  const result = validateDispatch({
    eventName: 'issue_comment',
    repository: 'mbaliram00-wq/faltu-project',
    actor: 'outsider',
    event: {
      action: 'created',
      issue: baseIssue,
      comment: { body: '@openhands do this', author_association: 'FIRST_TIME_CONTRIBUTOR' }
    }
  });
  assert.equal(result.ok, false);
});

test('rejects unlabelled issues and pull request conversations', () => {
  const unlabelled = { ...baseIssue, labels: [] };
  const issueResult = validateDispatch({
    eventName: 'issues', repository: 'mbaliram00-wq/faltu-project', actor: 'mbaliram00-wq',
    event: { ...ownerLabelEvent, issue: unlabelled }
  });
  const prResult = validateDispatch({
    eventName: 'issue_comment', repository: 'mbaliram00-wq/faltu-project', actor: 'owner',
    event: { action: 'created', issue: { ...baseIssue, pull_request: { url: 'x' } },
      comment: { body: '@openhands', author_association: 'OWNER' } }
  });
  assert.equal(issueResult.ok, false);
  assert.equal(prResult.ok, false);
});

test('rejects closed issues and oversized untrusted content', () => {
  const closed = validateDispatch({
    eventName: 'issues', repository: 'mbaliram00-wq/faltu-project', actor: 'mbaliram00-wq',
    event: { ...ownerLabelEvent, issue: { ...baseIssue, state: 'closed' } }
  });
  const oversized = validateDispatch({
    eventName: 'issues', repository: 'mbaliram00-wq/faltu-project', actor: 'mbaliram00-wq',
    event: { ...ownerLabelEvent, issue: { ...baseIssue, body: 'x'.repeat(20_001) } }
  });
  assert.equal(closed.ok, false);
  assert.equal(oversized.ok, false);
});

test('requires HTTPS, rejects URL credentials, and requires a sufficiently long bearer token', async () => {
  await assert.rejects(
    dispatch({ payload: {}, webhookUrl: 'http://example.com/hook', webhookToken: 'x'.repeat(40) }),
    /HTTPS/
  );
  await assert.rejects(
    dispatch({ payload: {}, webhookUrl: 'https://user:pass@example.com/hook', webhookToken: 'x'.repeat(40) }),
    /credentials/
  );
  await assert.rejects(
    dispatch({ payload: {}, webhookUrl: 'https://example.com/hook', webhookToken: 'short' }),
    /32 characters/
  );
});

test('sends a bounded JSON payload with bearer authentication and refuses redirects', async () => {
  let captured;
  const result = await dispatch({
    payload: { schema_version: 1 },
    webhookUrl: 'https://example.com/hook',
    webhookToken: 't'.repeat(40),
    fetchImpl: async (url, options) => {
      captured = { url: String(url), options };
      return { ok: true, status: 202 };
    }
  });
  assert.equal(result.status, 202);
  assert.equal(captured.options.headers.authorization, `Bearer ${'t'.repeat(40)}`);
  assert.equal(captured.options.redirect, 'error');
  assert.equal(JSON.parse(captured.options.body).schema_version, 1);
});
