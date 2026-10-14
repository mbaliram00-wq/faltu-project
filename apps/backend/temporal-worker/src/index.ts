/**
 * Temporal worker entrypoint. Starts only when TEMPORAL_URL is set — unset
 * keeps the monolith's existing in-process cancel/refund path, so local dev
 * and CI without Temporal are unaffected.
 */
import { NativeConnection, Worker } from '@temporalio/worker';
import { createActivities, type ActivityDeps } from './activities.js';
import { refundSaga } from './refund-saga.js';
import { failedDeliverySaga } from './failed-delivery-saga.js';
import { multiStoreSaga } from './multi-store-saga.js';
import { TASK_QUEUE } from './shared.js';

async function main(): Promise<void> {
  const address = process.env['TEMPORAL_URL'];
  if (!address) {
     
    console.log('[temporal-worker] TEMPORAL_URL unset — worker not started');
    return;
  }

  const deps: ActivityDeps = await loadDeps();
  const activities = createActivities(deps);

  const connection = await NativeConnection.connect({ address });
  const worker = await Worker.create({
    connection,
    namespace: process.env['TEMPORAL_NAMESPACE'] ?? 'default',
    taskQueue: TASK_QUEUE,
    workflowsPath: require.resolve('./workflows.js'),
    activities,
  });

   
  console.log(`[temporal-worker] listening on ${TASK_QUEUE} at ${address}`);
  await worker.run();
}

/**
 * Deps arrive over the bus the monolith publishes. Until that seam exists the
 * worker starts with no deps and every activity throws a wiring error, which
 * Temporal retries — never silently skipping an effect.
 */
async function loadDeps(): Promise<ActivityDeps> {
  return {};
}

void main().catch((err) => {
   
  console.error('[temporal-worker] fatal', err);
  process.exit(1);
});
