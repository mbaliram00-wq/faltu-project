#!/usr/bin/env node
/**
 * Fail-closed preflight for Makefile targets that initialize or destroy local
 * demo state. Does not connect to databases or launch Docker.
 */
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'postgres', 'redis', 'typesense', 'host.docker.internal']);

function parseLocalUrl(raw, label, protocols) {
  if (!raw) throw new Error(`${label} must be supplied explicitly in the invoking environment`);
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} is not a valid URL`);
  }
  if (!protocols.includes(url.protocol)) throw new Error(`${label} has an unsupported protocol`);
  const host = url.hostname.toLowerCase();
  if (!LOCAL_HOSTS.has(host) && !host.startsWith('127.')) {
    throw new Error(`${label} points outside the local development host allowlist`);
  }
  return url;
}

export function assertLocalMaintenanceAllowed(target, env = process.env) {
  if (!['setup', 'db-reset'].includes(target)) throw new Error('Unknown maintenance target');
  if (env.NODE_ENV === 'production') throw new Error('Production environment is never allowed');
  if (env.ALLOW_REMOTE_DEMO_SEED === 'yes' || env.ALLOW_PRODUCTION_DB_INIT === 'yes') {
    throw new Error('Remote/production override flags are not allowed in Makefile maintenance');
  }
  if (env.DB_INIT_CONFIRM !== 'yes' || env.ALLOW_DEMO_SEED !== 'yes') {
    throw new Error('Set DB_INIT_CONFIRM=yes and ALLOW_DEMO_SEED=yes explicitly for this invocation');
  }
  if (target === 'db-reset' && env.CONFIRM_DB_RESET !== 'ERASE_LOCAL_VOLUMES') {
    throw new Error('db-reset also requires CONFIRM_DB_RESET=ERASE_LOCAL_VOLUMES');
  }

  const database = parseLocalUrl(env.DATABASE_URL, 'DATABASE_URL', ['postgres:', 'postgresql:']);
  const databaseName = decodeURIComponent(database.pathname.slice(1));
  if (!databaseName || /(^|[_-])(prod|production|live|primary)([_-]|$)/i.test(databaseName)) {
    throw new Error('DATABASE_URL must name a local non-production database');
  }
  if (env.REDIS_URL) parseLocalUrl(env.REDIS_URL, 'REDIS_URL', ['redis:', 'rediss:']);
  if (env.TYPESENSE_URL) parseLocalUrl(env.TYPESENSE_URL, 'TYPESENSE_URL', ['http:', 'https:']);

  if (env.DOCKER_CONTEXT && !['default', 'desktop-linux'].includes(env.DOCKER_CONTEXT)) {
    throw new Error('Non-default Docker context requires separate manual review');
  }
  if (env.DOCKER_HOST && !/^(unix:\/\/|npipe:\/\/)/.test(env.DOCKER_HOST)) {
    throw new Error('Remote Docker host is not allowed for destructive maintenance');
  }
}

const invokedDirectly = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (invokedDirectly) {
  try {
    assertLocalMaintenanceAllowed(process.argv[2]);
    console.log('[maintenance] local target and explicit operator opt-in verified');
  } catch (error) {
    console.error('[maintenance] REFUSED: ' + (error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  }
}
