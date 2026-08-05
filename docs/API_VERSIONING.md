# API Versioning & Deprecation Policy

**Last Updated:** 2026-08-05
**Status: Partial — multi-version live**

> Multi-version policy. The modular monolith **enforces** header negotiation
> (`Accept-Version`, `WerOne-Version`, `WerOne-Latest-Version`, RFC 9745 `Deprecation`, RFC 8594 `Sunset`;
> 410 `version_sunset`, 400 `unknown_version`) via `apps/backend/monolith/src/versioning.ts`. Two versions
> served: `2026-07-01` (oldest active, **deprecated** — Deprecation/Sunset headers live) and `2026-08-01`
> (current). Omitted header → oldest active (2026-07-01). First per-version handler fork live:
> `ordersListFork` in `apps/backend/monolith/src/versioned-handlers.ts` — `GET /orders` with
> `Accept-Version: 2026-08-01` returns `{ orders, meta }` instead of the legacy bare array. Public paths
> remain unversioned. Live contract: [API.md](./API.md).

Defines how WerOne **will** version APIs once header negotiation ships: what constitutes a breaking change, how
deprecation is communicated, and how clients coordinate upgrades.

---

## Versioning Scheme

### Choice: Header-Based Versioning

| Option                        | Verdict         | Rationale                                                                                                                    |
| ----------------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| URL path (`/v1/orders`)       | ❌ Rejected     | URL paths are permanent. A `/v2/` means a new service deployment with separate routing — heavy operational cost per version. |
| **Header (`Accept-Version`)** | **✅ Selected** | Single service deployment serves multiple versions. Lighter ops. Used by Stripe, GitHub, and DoorDash.                       |
| Query param (`?version=1`)    | ❌ Rejected     | Promotes caching issues and URL pollution. Easy for clients to forget.                                                       |

### How It Works

```
Request:
  GET /v1/orders/ord_123
  Accept-Version: 2026-07-01

Response:
  200 OK
  Content-Type: application/json
  WerOne-Version: 2026-07-01
  Deprecation: Sat, 01 Jan 2027 00:00:00 GMT
  Sunset: Sat, 01 Jul 2027 00:00:00 GMT
  WerOne-Deprecation-At: 2027-01-01
  WerOne-Latest-Version: 2026-10-01
```

- Version is a **date** (`YYYY-MM-DD`) — not a semantic version number
- The date is the **release date** of that API version
- If `Accept-Version` is omitted, the **oldest active version** is served (backward compatibility for very old clients)
- The response includes `WerOne-Version` so the client knows which version it hit
- `Deprecation` (RFC 9745) and `Sunset` (RFC 8594) headers are standard HTTP headers — CDNs, proxies, and SDKs can react without custom parsing
- `WerOne-Deprecation-At` warns clients when their version enters deprecated phase (legacy dual-ship — prefer `Deprecation` header)
- `WerOne-Latest-Version` tells clients what to upgrade to

### Version Lifecycle

```
Published ──► Active ──► Deprecated ──► Sunset
   │            │             │              │
   │            │             │              ▼
  New API      Default       Still works     Returns 410
  version      for new       but warns       GONE
  released     clients       in header
```

| Phase          | Duration                             | Behavior                                                                                               |
| -------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| **Active**     | 6 months from release                | Full support. No deprecation header.                                                                   |
| **Deprecated** | 6 months after deprecation notice    | Serves normally. Returns `Deprecation` (RFC 9745) and `Sunset` (RFC 8594) headers. Clients must migrate. |
| **Sunset**     | After 12-month total support window  | Returns `410 Gone` with migration guide link.                                                          |

**Total minimum support: 12 months per version.** Aligned with industry standard (Twilio, Shopify, Slack, Atlassian).
Enterprise contracts may require 24-36 months — negotiate per contract.

---

## Backward Compatibility Guarantee

### What We Guarantee (Non-Breaking)

The following changes are **always backward compatible** and can be made within the same API version:

- ✅ Adding a new optional field to a response
- ✅ Adding a new endpoint
- ✅ Adding a new enum value (clients must handle unknown values gracefully)
- ✅ Changing the order of fields in a JSON response (parsing should not depend on order)
- ✅ Increasing response field length limits
- ✅ Changing error message text
- ✅ Adding new HTTP methods to existing endpoints

### What Requires a New Version (Breaking)

The following changes **require a new API version** with a new date:

- ❌ Removing or renaming a field from a response
- ❌ Making an optional field required
- ❌ Changing the type of an existing field (string → number, etc.)
- ❌ Removing or renaming an endpoint
- ❌ Changing HTTP method for existing endpoint semantics
- ❌ Changing error codes or error contract structure
- ❌ Adding a new required header or parameter
- ❌ Changing pagination format
- ❌ Changing authentication/authorization requirements

### Gray Area (Discuss with Team)

| Change                                        | Default              | Rationale                                    |
| --------------------------------------------- | -------------------- | -------------------------------------------- |
| Adding a new required field to request        | Requires new version | Old clients won't send it → 400 error        |
| Changing status code (200 → 201 for creation) | Minor — can change   | Clients checking status code range will work |
| Deprecating an enum value                     | Requires new version | Clients may depend on that specific value    |
| Changing rate limit thresholds                | Can change           | Not part of API contract                     |
| Adding `X-Request-Id` to response headers     | Can add              | Not part of API contract                     |

---

## Deprecation Process

### Timeline

| Day          | Event                                                                           | Owner     |
| ------------ | ------------------------------------------------------------------------------- | --------- |
| **Day 0**    | New API version published (date bump)                                           | API owner |
| **Day 0**    | Old version gets `Deprecation` (RFC 9745) and `Sunset` (RFC 8594) headers set   | Auto      |
| **Day 0**    | Deprecation notice posted in Slack #api-changes                                 | API owner |
| **Day 7**    | All known internal consumers contacted with migration guide                     | API owner |
| **Month 6**  | Old version transitions from Active → Deprecated                                 | Auto      |
| **Month 6**  | Weekly deprecation warnings begin in #api-changes                               | Bot       |
| **Month 10** | Direct email to known consumers still using deprecated version                  | API owner |
| **Month 12** | Old version returns `410 Gone`                                                   | Auto      |
| **Month 12** | Client mapping audit — verify no client still using old version                 | API owner |

### Deprecation Notice Template

```
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🔔 API Deprecation Notice
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Service: Order Service
Endpoint: GET /v1/orders
Old version: 2026-04-01 (deprecating)
New version: 2026-07-01 (current)

What changed:
- `order.total` renamed to `order.totalAmount` (to match other services)
- `order.items[].price` now returns integer paise instead of float rupees
- `order.status` now returns uppercase enum values

Last day old version will be served: 2027-01-01

Migration guide: https://docs.faltu.app/api-migration/order-2026-07
Contact: #api-changes or @order-service-team
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

---

## Client Mapping

### App Version → API Version Matrix

| Mobile App             | Current Version | API Version Used | End of Support |
| ---------------------- | --------------- | ---------------- | -------------- |
| buyer-app              | 1.2.3           | 2026-07-01       | 2027-04-01     |
| delivery-app           | 1.0.5           | 2026-07-01       | 2027-04-01     |
| picker-packer-app      | 1.0.0           | 2026-07-01       | 2027-04-01     |
| kitchen-app            | 1.0.0           | 2026-07-01       | 2027-04-01     |
| support-agent-app      | 1.0.1           | 2026-07-01       | 2027-04-01     |
| manager-app            | 1.0.0           | 2026-07-01       | 2027-04-01     |
| admin-app              | 1.1.0           | 2026-07-01       | 2027-04-01     |
| partner-app | 1.0.2           | 2026-07-01       | 2027-04-01     |
| dark-store-app         | —               | —                | Archived        |

### Client Compatibility Rules

1. **Old app, old API** — App version X.Y works with API version that was active when X.Y was released
2. **Old app, new API** — New API version must be backward-compatible within the 12-month support window
3. **New app, old API** — App can request any active version via `Accept-Version` header
4. **Forced upgrade** — If an app version is using an API version that is sunset, the app receives `410 Gone` and must
   be updated

### Client SDK (`@faltu/api`) Version Handling

```typescript
// @faltu/api automatically negotiates API version
import { api } from '@faltu/api';

api.defaults.headers['Accept-Version'] = '2026-07-01';

// On 410 Gone response, SDK logs warning and retries with latest version
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 410) {
      console.warn(`API version sunset: ${error.config.headers['Accept-Version']}`);
      // Log to Sentry with app version + API version
      Sentry.captureMessage('API version sunset', {
        extra: {
          appVersion: Constants.expoConfig?.version,
          apiVersion: error.config.headers['Accept-Version'],
          endpoint: error.config.url,
        },
      });
      // Retry with latest version
      return api.request({
        ...error.config,
        headers: {
          ...error.config.headers,
          'Accept-Version': error.response.headers['faltu-latest-version'],
        },
      });
    }
    return Promise.reject(error);
  },
);
```

---

## Per-Service Version Registry

| Service            | Current Version | Active Since | Deprecation At | All Active Versions        |
| ------------------ | --------------- | ------------ | -------------- | -------------------------- |
| Order              | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-04-01`, `2026-07-01` |
| Payment            | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Catalog            | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-04-01`, `2026-07-01` |
| Dispatch           | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Logistics          | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Inventory          | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Picker             | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Payout             | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Notification       | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Delivery Matching  | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Location Ingestion | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Fraud Detection    | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| State Machine      | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Search             | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Serviceability     | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| User               | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Cart               | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Recommendations    | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Dynamic Pricing    | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Ratings & Reviews  | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Analytics          | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| Support            | `2026-07-01`    | 2026-07-01   | 2027-04-01     | `2026-07-01`               |
| B2B Supply Chain   | `2026-07-01`    | Stage 2      | TBD            | `2026-07-01`               |
| Quick Commerce     | `2026-07-01`    | Stage 2      | TBD            | `2026-07-01`               |
| Content Moderation | `2026-07-01`    | Stage 2      | TBD            | `2026-07-01`               |

---

## Implementation

### API Gateway Version Routing

```typescript
// API Gateway middleware pseudocode
app.use('/v1/:service/*', async (req, res, next) => {
  const requestedVersion = req.headers['accept-version'] || getOldestActiveVersion(req.params.service);
  const serviceRegistry = getServiceRegistry();

  if (!serviceRegistry.isVersionActive(req.params.service, requestedVersion)) {
    return res.status(410).json({
      error: 'version_sunset',
      message: `API version ${requestedVersion} for service ${req.params.service} is no longer supported.`,
      latestVersion: serviceRegistry.getLatestVersion(req.params.service),
      migrationGuide: `https://docs.faltu.app/api-migration/${req.params.service}-${serviceRegistry.getLatestVersion(req.params.service)}`,
    });
  }

  // Attach version to request context for downstream service handlers
  req.apiVersion = requestedVersion;

  // Add version headers to response
  res.set('WerOne-Version', requestedVersion);
  res.set('WerOne-Latest-Version', serviceRegistry.getLatestVersion(req.params.service));

  // Standard deprecation headers (RFC 9745, RFC 8594)
  if (serviceRegistry.isVersionDeprecated(req.params.service, requestedVersion)) {
    const sunsetDate = serviceRegistry.getSunsetDate(req.params.service, requestedVersion);
    res.set('Deprecation', sunsetDate.toUTCString());
    res.set('Sunset', sunsetDate.toUTCString());
    res.set('WerOne-Deprecation-At', serviceRegistry.getDeprecationDate(req.params.service, requestedVersion));
  }

  next();
});
```

### Service Handler Versioning

```typescript
// routes.ts — each version gets its own handler
const orderHandlers = {
  '2026-04-01': {
    getOrder: (req, res) => {
      // Legacy response format
      res.json({
        id: order.id,
        total: order.totalAmount / 100, // float rupees
        items: order.items.map((i) => ({ ...i, price: i.price / 100 })),
        status: order.status.toLowerCase(),
      });
    },
  },
  '2026-07-01': {
    getOrder: (req, res) => {
      // Current response format
      res.json({
        id: order.id,
        totalAmount: order.totalAmount, // integer paise
        items: order.items,
        status: order.status, // uppercase enum
      });
    },
  },
};

router.get('/orders/:id', (req, res) => {
  const handler = orderHandlers[req.apiVersion] || orderHandlers[getLatestVersion()];
  handler.getOrder(req, res);
});
```

---

## API Changelog (Per Service)

Each service maintains a changelog in its source tree at `services/<service>/CHANGELOG.md`:

```markdown
# Order Service API Changelog

## 2026-10-01 (Upcoming)

- Breaking: Remove `order.subtotal` — use `order.itemTotal`
- Breaking: Change `PUT /v1/orders/{id}/status` to require `reason` field
- New: `GET /v1/orders/batch` — batch order lookup

## 2026-07-01 (Current)

- Breaking: Rename `order.total` → `order.totalAmount`
- Breaking: Return price as integer paise (not float rupees)
- Breaking: Return status as uppercase enum
- New: `order.deliveryFee` field
- New: `order.taxAmount` field
- Deprecated: `2026-04-01` version

## 2026-04-01 (Active — to be deprecated)

- Initial API
```

---

## Governance

| Rule                                                         | Enforcement                             |
| ------------------------------------------------------------ | --------------------------------------- |
| Every breaking change requires a new API version             | Code review + API Gateway config update |
| New versions must be backward-compatible for 12 months       | Automated via version registry          |
| Deprecation notice must be posted 6 months before sunset     | Slack bot reminder                      |
| `Deprecation` (RFC 9745) and `Sunset` (RFC 8594) headers must be set on all deprecated versions | Automated via gateway middleware |
| Client SDK must handle `410 Gone` gracefully                 | PR review — check for 410 handling      |
| No breaking changes during freeze periods (Diwali, New Year) | Feature flag gating                     |
| Version registry is source of truth                          | Auto-generated from service configs     |
