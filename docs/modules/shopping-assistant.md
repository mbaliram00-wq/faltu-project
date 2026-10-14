# shopping-assistant Module

**Last Updated:** 2026-10-04  
**Status: Deprecated** — package removed 2026-09 (08c75df); plan route re-homed 2026-10 to monolith `apps/backend/monolith/src/ai-routes.ts` (`POST /assistant/plan`, api-client `assistantPlan` unchanged).  
**Package:** `@faltu/modules/shopping-assistant`
 · **Mount:** `/assistant`

## Overview

8-stage multi-agent plan graph (plan/retrieve/judge/enforce/guardrail/select/merge/refine), LLM seams with deterministic fallbacks, multi-turn prior-line merge; vegOnly guardrail.

## Files

`packages/modules/shopping-assistant/src/` — routes, service, store.
