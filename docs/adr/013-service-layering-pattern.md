# ADR-013: Service Layering Pattern

**Status:** Accepted **Date:** 2026-07-09 **Last Updated:** 2026-07-18 **Cross-reference:**
[`DECISIONS.md`](../DECISIONS.md#adr-013-service-layering-pattern), [`BACKEND_CANONICAL.md`](../BACKEND_CANONICAL.md)

## Context

Domain services had inconsistent file structures — some mixed HTTP route handling with business logic, others inlined
database access in controller functions. This made code hard to reason about, review, and test. Each service needed a
consistent internal architecture that separated concerns without over-engineering.

## Decision

TypeScript domain services follow a consistent **5-file layering pattern** in `src/`: Go and Rust services follow their
language-native idioms per [`ARCHITECTURE.md`](../ARCHITECTURE.md).

| File            | Responsibility                                       | Testability                           | Dependency Direction            |
| --------------- | ---------------------------------------------------- | ------------------------------------- | ------------------------------- |
| `validators.ts` | Input validation, request schema, type guards        | Unit-testable in isolation            | No deps on other layers         |
| `repository.ts` | Database access, Prisma queries, data mapping        | Mockable via interface                | Depends on Prisma schema only   |
| `service.ts`    | Business logic, orchestration, domain rules          | Pure logic, testable with mocked repo | Depends on repository interface |
| `routes.ts`     | HTTP route definitions, middleware wiring            | Integration tests only                | Depends on service + validators |
| `server.ts`     | Server startup, dependency injection, error handlers | Smoke tests only                      | Wires all layers together       |

**Exception:** The API Gateway is a single-file `server.ts` proxy only — the 5-file pattern does not apply.

### Layering Rules

1. **One-way dependency:** `server.ts` → `routes.ts` → `service.ts` → `repository.ts`. No reverse imports.
   `validators.ts` is standalone, imported by `routes.ts` only.
2. **No HTTP awareness in service.ts:** Service functions receive plain objects, not `Request`/`Response`. Return plain
   objects or throw typed errors.
3. **Repository returns domain types:** Raw Prisma records are mapped to domain types at the repository boundary. No
   Prisma types leak into `service.ts`.
4. **Routes only wire things up:** Route handlers call service methods, format responses, pass errors to error
   middleware. No business logic in route handlers.

### Migration Example (Before → After)

**Before** — mixed concerns in a single file:

```typescript
// order-handler.ts
import { Request, Response } from 'express';
import { prisma } from '@faltu/db';

export async function createOrder(req: Request, res: Response) {
  const { userId, storeId, items } = req.body;
  if (!userId || !storeId || !items?.length) {
    return res.status(400).json({ error: 'Missing fields' });
  }
  const total = items.reduce((sum: number, i: any) => sum + i.price * i.qty, 0);
  const order = await prisma.order.create({
    data: { userId, storeId, totalAmount: total, status: 'CREATED' },
  });
  res.status(201).json(order);
}
```

**After** — 5-file separation:

```typescript
// validators.ts
import { z } from 'zod';
export const createOrderSchema = z.object({
  userId: z.string().uuid(),
  storeId: z.string().uuid(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        unitPrice: z.number().int().positive(), // paisa
      }),
    )
    .min(1),
});

// repository.ts
export class OrderRepository {
  constructor(private prisma: PrismaClient) {}
  async create(data: CreateOrderInput): Promise<Order> {
    return this.prisma.order.create({ data });
  }
}

// service.ts
export class OrderService {
  constructor(private repo: OrderRepository) {}
  async create(input: CreateOrderInput): Promise<Order> {
    const total = input.items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
    const order = await this.repo.create({ ...input, totalAmount: total });
    return order;
  }
}

// routes.ts
router.post('/', validate(createOrderSchema), async (req, res, next) => {
  try {
    const order = await orderService.create(req.body);
    res.status(201).json(order);
  } catch (err) {
    next(err);
  }
});

// server.ts — wires dependencies
const repo = new OrderRepository(prisma);
const orderService = new OrderService(repo);
const app = express();
app.use('/orders', orderRoutes(orderService));
```

### Testing Strategy per Layer

| Layer           | Test Type                    | What to Test                                                | Mock Boundary                            |
| --------------- | ---------------------------- | ----------------------------------------------------------- | ---------------------------------------- |
| `validators.ts` | Unit (Vitest)                | Schema validation, edge cases, type guards                  | None — pure functions                    |
| `repository.ts` | Integration (Testcontainers) | Query correctness, transaction behavior, error mapping      | Real PostgreSQL via Testcontainers       |
| `service.ts`    | Unit (Vitest)                | Business logic, orchestration, error handling, domain rules | Repository interface (typed mock)        |
| `routes.ts`     | Integration (Supertest)      | HTTP status codes, response shapes, middleware chains       | Service layer (via dependency injection) |
| `server.ts`     | Smoke (health check)         | Server starts, health endpoint responds                     | Real dependencies (CI only)              |

### Rollback Plan

If the pattern creates excessive boilerplate for a specific service:

1. **Measure:** Track lines-of-code ratio across layers. If a service has >70% of code in a single layer, it may not
   benefit from the split.
2. **Exception request:** File a PR that adds the service to an exclusion list in the project's lint rules. Requires
   justification in a comment referencing this ADR.
3. **Re-evaluation trigger:** If 3+ services are granted exceptions, revisit the pattern — the threshold may be wrong.

### Exception Criteria

The 5-file pattern is **not required** for:

| Condition                                              | Example                    | Alternative                                       |
| ------------------------------------------------------ | -------------------------- | ------------------------------------------------- |
| Service has ≤3 routes with no business logic           | Health check, config proxy | Single `server.ts`                                |
| Service is pure passthrough (cache proxy, BFF)         | API Gateway                | Single `server.ts`                                |
| Prototype/experimental service with < 2 weeks lifespan | Hackathon project          | Single file, must carry `@experimental` JSDoc tag |

### Enforcement

- Lint rule `no-service-layering-violation` checks import direction in `apps/backend/*/src/`. Reverse imports
  (`service.ts` → `routes.ts`) fail CI.
- Code review checklist item: "Are business logic and HTTP handling separated? Does this service need all 5 files?"
- Scaffold command `pnpm eco scaffold service <name>` generates the 5-file skeleton.

## Consequences

- **Gain:** Consistent code organization across all services (8 monolith modules in Stage 1, see ADR-043). Business logic separated from HTTP. Persistence
  isolated behind repository boundary. Easier code review. Each layer independently testable.
- **Lose:** More boilerplate for simple services (5 files instead of 1-2). Some services with minimal logic may have
  sparsely filled files. Migration cost for existing services.
- **Migration:** All 9 initial services restructured in a single round. New services scaffolded with the pattern from
  creation.
- **Do not re-litigate:** Whether 5 files is "too many" — the pattern is accepted. Exception criteria above define the
  narrow escape hatch.
