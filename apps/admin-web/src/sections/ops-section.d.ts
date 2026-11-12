/**
 * Ops dashboard section (REALTIME_OPS_DASHBOARD.md): /ops/metrics + /ops/alerts
 * + live fleet fixes off ops:fleet + service health pings. Extracted from
 * main.ts behind explicit deps — HTML output identical to the inline original.
 */
import type { OpsMetrics, SlaBreach, MoneyException } from '@faltu/api-client';
import { type FleetPoint } from '../fleet-map.js';
export type { OpsMetrics, SlaBreach, MoneyException } from '@faltu/api-client';
export interface OpsSectionDeps {
    /** Caller binds api.getOpsMetrics. */
    fetchMetrics(): Promise<OpsMetrics>;
    /** Caller binds api.getOpsAlerts. */
    fetchAlerts(): Promise<{
        slaBreaches: SlaBreach[];
        moneyExceptions?: MoneyException[];
    }>;
}
export declare function createOpsSection(deps: OpsSectionDeps): {
    /** Fetches metrics + alerts; failures degrade to null / [] exactly like the original try/catch. */
    load(): Promise<void>;
    /** Service health row pings. Gateway read may be cross-origin-blocked → unknown rather than red. */
    pollServiceHealth(urls: {
        apiBase: string;
        wsHttpBase: string;
    }): Promise<void>;
    /** Upsert a live fix from the ops:fleet socket; stamps updatedAt internally. */
    recordFix(fix: Omit<FleetPoint, 'updatedAt'> & {
        updatedAt?: number;
    }): void;
    /** Ops dashboard card — incident titles + metrics + SLA + fleet. */
    render(busyRiderIds: Set<string>): string;
};
//# sourceMappingURL=ops-section.d.ts.map