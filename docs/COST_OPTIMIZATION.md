# Cost Optimization Strategy

**Last Updated:** 2026-07-24
**Status: Planned**

> Target / design document. Not a Stage 1 runtime contract. Live surface: [IMPLEMENTATION_STATUS.md](./IMPLEMENTATION_STATUS.md) · [API.md](./API.md).


> At q-commerce scale, infrastructure cost is existential. This document defines the cost optimization strategy across
> compute, storage, networking, and operations.

## Cost Allocation & Tagging

Every resource is tagged at provision time. Tags drive cost allocation, chargeback, and savings opportunity analysis.

### Standard Tag Schema

| Tag | Example | Cardinality | Owner |
|-----|---------|-------------|-------|
| `service` | `order-service` | 1 per resource | Engineering |
| `environment` | `prod`, `staging`, `dev` | 1 per resource | Platform |
| `city` | `mumbai`, `delhi` | 0-1 per resource | Operations |
| `team` | `dispatch`, `payments` | 1 per resource | Engineering |
| `cost-center` | `COST-0123` | 1 per resource | Finance |
| `component` | `compute`, `database`, `cache`, `queue` | 1 per resource | Platform |
| `tier` | `critical`, `standard`, `best-effort` | 1 per resource | Platform |
| `owner` | `alice@faltu.com` | 1 per resource | Engineering |
| `created-by` | `terraform` | 1 per resource | Platform |
| `ttl` | `2026-08-01` | 0-1 per resource | Engineering |

### Allocation Model

```
Total monthly cloud spend = Σ(cost_group) over all tags

Cost groups:
  Service-level:   sum by service tag → team chargeback
  Environment:     sum by environment → dev/staging optimization target
  City:            sum by city tag → per-city P&L
  Component:       sum by component → per-category (compute vs DB vs egress)
```

### Tag Enforcement

- Terraform validation blocks resources without required tags
- AWS Config / GCP Org Policy denies untagged resources in prod
- Monthly tag audit: resources missing tags auto-terminated after 7d notice

---

## Commitment Discounts Strategy

Reserved Instances and Savings Plans reduce on-demand rates by 30-60%. Commitments are sized based on stable baseline
usage, not peak.

### Coverage Timeline

| Stage | Commitment Type | Coverage | Term | Savings |
|-------|----------------|----------|------|---------|
| Month 1-3 | None (all on-demand) | 0% | — | 0% — measure baseline first |
| Month 4-6 | 1-year Compute Savings Plan | 40% of baseline compute | 1yr partial upfront | ~25% vs on-demand |
| Month 7-12 | Expand to 60% coverage + RDS RIs | 60% compute, 50% DB | 1yr + 3yr RDS RIs | ~35% vs on-demand |
| Stage 2 | 3-year Savings Plan for stable pods | 70% compute, 70% DB | 3yr all upfront | ~45% vs on-demand |

### Commitment Sizing Rules

| Resource | Baseline Metric | Commitment % | Rationale |
|----------|----------------|--------------|-----------|
| Critical path K8s nodes | Steady-state pod count | 80% | Always-on, predictable |
| Standard K8s nodes | 7-day avg CPU | 50% | Spot handles spikes |
| PostgreSQL (RDS/Aurora) | Primary instance | 100% | Always-on, rare failover |
| Read replicas | 7-day avg | 50% | Can scale down on demand |
| Redis clusters | r6g.xlarge eq min | 100% | Stateful, rarely changes |
| Redpanda brokers | Per-city cluster | 100% | Stateful, sticky |

When to buy: after 90 days of stable baseline data. When not to buy: ephemeral preview envs, CI runners, GPU instances.

---

## Cost Governance & Chargeback

### Ownership Model

| Layer | Owner | Accountability |
|-------|-------|----------------|
| **Compute (K8s nodes)** | Platform team | Cost per pod, right-sizing, spot utilization |
| **PostgreSQL** | Data team | Connection count, query cost, storage bloat |
| **Redis** | State Platform | Memory utilization, TTL compliance |
| **Redpanda** | Events Platform | Retention tuning, partition count |
| **ScyllaDB** | Location & Events | Tiered storage, TTL compliance |
| **Typesense / OpenSearch** | Search team | Index sizing, replica count |
| **Firestore** | Mobile Platform | Listener count, doc size (deprecated Stage 2) |
| **CDN + Egress** | Platform team | Cache hit ratio, image optimization |
| **ML GPU** | ML team | Spot usage, training frequency |

### Chargeback Report (Monthly)

Cost is tracked at the monolith level in Stage 1. Module-level allocation is for Stage 2+ extraction planning.

```
Cost by Domain (monolith):
  order-fulfillment    $5,000  (60%)
  dispatch             $1,100  (13%)
  catalog              $840    (10%)
  search               $560    (7%)
  platform overhead    $500    (6%)
  ml                   $300    (4%)
  ...

Cost by Team:
  dispatch             $2,900  (35%)
  payments             $1,800  (21%)
  catalog              $1,400  (17%)
  platform             $1,200  (14%)
  search               $560    (7%)
  ml                   $300    (4%)
  ...

Cost per Delivery by Domain (Stage 1 monolith):
  order-fulfillment    $0.17
  dispatch             $0.04
  catalog              $0.03
  search               $0.02
  platform overhead    $0.02
  Total per delivery   $0.28
```

Chargeback is run from the cost management tool (CloudHealth / AWS CUR / GCP BQ Export), split by tag dimensions,
published to internal dashboard on the 3rd business day of each month.

---

## Unit Economics Breakdown

| Component | Stage 1 /mo | Cost per order | Stage 2 /mo | Cost per order | Notes |
|-----------|-------------|---------------|-------------|---------------|-------|
| **Orders** (30K → 150K) | | | | | |
| K8s (order, payment, picker) | $1,500 | $0.050 | $4,800 | $0.032 | On-demand critical path |
| PostgreSQL transactions | $700 | $0.023 | $2,500 | $0.017 | Per-order writes, read replicas |
| Redis (inventory DECR) | $200 | $0.007 | $750 | $0.005 | Hot key, small RAM footprint |
| Redpanda order events | $300 | $0.010 | $900 | $0.006 | 7d retention |
| CDN/egress (images) | $200 | $0.007 | $800 | $0.005 | 2 image resolutions |
| **Order subtotal** | **$2,900** | **$0.097** | **$9,750** | **$0.065** | |
| | | | | | |
| **Dispatch** | | | | | |
| ScyllaDB location | $400 | $0.013 | $2,000 | $0.013 | Rider GPS, always hot |
| K8s (dispatch, delivery matching) | $600 | $0.020 | $1,600 | $0.011 | 50% spot |
| **Dispatch subtotal** | **$1,000** | **$0.033** | **$3,600** | **$0.024** | |
| | | | | | |
| **Catalog & Search** | | | | | |
| Typesense | $200 | $0.007 | $600 | $0.004 | Per-city |
| OpenSearch | $300 | $0.010 | $900 | $0.006 | Logs & support search |
| K8s (catalog, search) | $600 | $0.020 | $1,200 | $0.008 | Spot w/ PDB |
| ML GPU (Stage 2 only) | $0 | $0.000 | $2,500 | $0.017 | Qwen2 embeddings |
| **Catalog subtotal** | **$1,100** | **$0.037** | **$5,200** | **$0.035** | |
| | | | | | |
| **Platform overhead** | | | | | |
| Monitoring (Grafana, Prom, Jaeger) | $400 | $0.013 | $1,200 | $0.008 | Per-cluster |
| Temporal | $300 | $0.010 | $600 | $0.004 | Per-city |
| Dev/staging infrastructure | $2,300 | — | $2,300 | — | Not delivery-marginal |
| Firestore (Stage 1 only) | $1,200 | $0.040 | $0 | $0.000 | Replaced by WebSocket |
| **Overhead subtotal** | **$4,200** | **—** | **$4,100** | **—** | |
| | | | | | |
| **Total with orders** | **$8,400** | **$0.28** | **$27,200** | **$0.18** | |

Key insight: **Platform overhead is 50% of Stage 1 spend but shrinks to 15% at Stage 2.** The firestore migration alone
recovers $0.04/order.

---

## Egress & Networking Cost Breakdown

| Source | Direction | Volume (Stage 1) | Monthly Cost | Optimization |
|--------|-----------|-----------------|-------------|--------------|
| API Gateway → Internet | Outbound to mobile apps | 2 TB | $180 | Brotli compression, response caching |
| Service → Service (internal) | Cross-pod within cluster | 50 TB | $0 (same AZ) | No cost within AZ |
| Cross-AZ K8s traffic | Between AZs | 10 TB | $100 | Pod affinity for chatty services |
| Database replication | AZ-crossing | 5 TB | $50 | Keep replicas in same AZ if possible |
| Redpanda replication | Broker → broker | 3 TB | $30 | Rack-awareness to minimize cross-AZ |
| CDN origin fetch | CDN → origin | 1 TB | $90 | Increase cache TTL, pre-warm popular |
| S3 API calls | Services → S3 | 500 GB | $40 | Batch writes, use multipart |
| NAT Gateway | Private subnet → Internet | 2 TB | $150 | Minimize, use VPC endpoints for AWS |
| **Total** | | | **$640** | |

### Optimization Levers

| Lever | Savings | Effort | Notes |
|-------|---------|--------|-------|
| Pod affinity rules (co-locate chatty pods) | -$100/mo | Low | Node selector / pod anti-affinity |
| Increase CDN cache TTL | -$40/mo | Low | Images: 24h → 48h for non-menu |
| VPC endpoints for AWS/GCP services | -$100/mo | Medium | Replaces NAT Gateway for S3/ECR/SQS |
| AZ-local read replicas for analytics | -$30/mo | Medium | Prevents cross-AZ read queries |
| Compress serialized protobuf | -$20/mo | Low | Inter-service binary envelope compression |
| **Total potential savings** | **-$290/mo** | | **45% of networking cost** |

---

## Storage Lifecycle & Tiering

### Object Storage (S3 / GCS)

| Tier | Transition After | Storage Cost | Retrieval Time | Frequency |
|------|-----------------|-------------|----------------|-----------|
| Standard | 0 days | $0.023/GB | Instant | Active (0-30d) |
| Infrequent Access | 30 days | $0.0125/GB | Instant | Warm (30-90d) |
| Glacier Instant Retrieval | 90 days | $0.004/GB | Instantly | Cool (90-365d) |
| Glacier Deep Archive | 1 year | $0.00099/GB | 12h | Cold (1-7yr) |

### Data Classification by Retention

| Data Class | Examples | Hot Tier | Cool Tier | Cold Tier | Delete |
|-----------|----------|----------|-----------|-----------|--------|
| Operational | Orders, payments, dispatch | 90d (SSD) | 1yr (S3 IA) | 7yr (Glacier DA) | 7yr |
| Location | Rider GPS, driver tracks | 7d (ScyllaDB) | 30d (S3 IA) | 0 | 30d |
| Analytics | Clickstream, search logs | 30d (hot) | 90d (S3 IA) | 365d (Glacier IR) | 1yr |
| Logs | Service logs, audit trails | 7d (OpenSearch) | 30d (S3 IA) | 365d (Glacier DA) | 1yr |
| Images | Product photos | 90d (CDN hot) | — | — | As long as product exists |
| ML artifacts | Embeddings, trained models | 30d (hot) | 365d (S3 IA) | — | 1yr |

### Cost Comparison (for 1 TB of `order_events` over 7 years)

| Strategy | Total Cost | Notes |
|----------|-----------|-------|
| All on SSD (PostgreSQL hot) | $8,400 | 7yr × $100/mo |
| Tiered (hot→warm→cool→Glacier) | $1,200 | 85% savings |
| Tiered + partition pruning + zstd | $850 | 90% savings |

---

## Guiding Principles

1. **Critical path gets on-demand; everything else gets spot.** Order, payment, and picker services run on on-demand
   instances. Analytics, search, staging, and batch jobs run on spot/preemptible.
2. **Firestore is a cache, not a database.** Firestore is for real-time client sync only. All source-of-truth data lives
   in PostgreSQL.
3. **Right-size before scaling up.** Measure p99 latency and utilization before adding capacity. Most bottlenecks are
   query-level, not capacity-level.
4. **Non-prod sleeps.** Dev/staging clusters shut down on nights and weekends.
5. **Data has a TTL.** Archive or delete data that outlives its usefulness.

## Compute Cost Optimization

### K8s Instance Strategy

| Workload | Instance Type | Strategy | Rationale | | --- | ----------|--------------|----------|-----------| | Order
service | On-demand | Always-on | Critical path. Cannot tolerate interruption. | | Payment service | On-demand |
Always-on | Financial data. Zero tolerance for interruption. | | Picker service | On-demand | Always-on |
Customer-facing SLA. | | Catalog service | Spot w/ PDB | Preemptible allowed | Stateless, can restart within seconds. |
| Search service | Spot w/ PDB | Preemptible allowed | Read-only, replica-based HA. | | Analytics | Spot | Preemptible
OK | Batch-only. Can restart from checkpoint. | | Dev/staging | Spot | Shutdown nights/weekends | K8s cron +
cluster-autoscaler. | | CI/CD runners | Spot | Ephemeral | Auto-provisioned per build. |

### Autoscaling Policy

| Metric | Target | Scale-up | Scale-down | | --- | --------|--------|----------|------------| | CPU utilization | 70% |
+1 pod per minute | -1 pod per 5 min | | Memory utilization | 80% | +1 pod per minute | -1 pod per 5 min | | Request
queue depth | > 100 | +2 pods per 30s | -1 pod per 5 min |

### Cluster Autoscaler

- Minimum nodes: 3 (for critical-path services).
- Maximum nodes: 50 (per city cluster).
- Node pools separated by priority (critical vs best-effort).

## Database Cost Optimization

### PostgreSQL

| Strategy | Implementation | Savings | | --- | ----------|---------------|---------| | Read replicas | 1-2 replicas for
analytics/search queries | 40% on primary CPU load | | Connection pooling | PgBouncer (transaction mode) | 60% reduction
in connections | | Table partitioning | `pg_partman` for `order_events` (monthly partitions) | 50% on query time, 30% on
storage | | Data archiving | Archive partitions > 90 days to S3/cold storage | 60% on hot storage | | Compression |
`pg_compress` or `zstd` for large JSONB columns | 40% on storage | | Vacuum tuning | Aggressive autovacuum on high-write
tables (`order_events`) | Prevents bloat |

### Tiered Partition Strategy for `order_events`

```
Current month → Hot partition (full indexes, on SSD)
Previous 2 months → Warm partition (partial indexes, on SSD)
Months 3-6 → Cool partition (no indexes, on standard storage)
Months 7-12 → Cold partition (archived, on S3 via pg_archive)
Years 2-7 → Glacier (available within 12h for audit/legal)
```

### Redis

| Strategy | Implementation | Savings | | --- | ----------|---------------|---------| | Memory tiering | Tier-1: small
instances for hot inventory DECR. Tier-2: larger for colder state (dispatch queues, rate limit counters). | 50% on cache
| | Eviction policy | `allkeys-lfu` with pool sized to 120% of expected working set | Prevents cache miss storms | | Key
TTL | All keys have TTL. No unbounded growth. | 30% on memory | | Redis on Flash | For colder keys, use Redis on Flash
(30% RAM + 70% SSD) | 60% on cost vs all-RAM |

### Firestore

| Strategy | Implementation | Savings | | --- | ----------|---------------|---------| | WebSocket migration | Replace
Firestore listeners with WebSocket push (Stage 2) | 80% on Firestore read costs | | Document size | Keep Firestore docs
small (< 10KB). No embedded arrays. | 20% on bandwidth | | Listeners | Only active order docs get listeners. Historical
orders use REST reads. | 50% on listener costs |

## Networking Cost Optimization

| Strategy | Implementation | Savings | | --- | ----------|---------------|---------| | CDN caching | Product images,
static assets via CDN. Cache TTL: 24h (images), 7d (static). | 60% on egress | | Image optimization | WebP/AVIF
compression. Serve at 2 resolutions (thumbnail: 200px, full: 800px). | 50% on image bandwidth | | Gzip/Brotli | Enable
on API Gateway for all JSON responses. | 70% on API response size | | Connection reuse | HTTP keep-alive + connection
pooling in all services. | 30% on connection overhead |

## Redpanda Cost Optimization

| Strategy | Implementation | Savings | | --- | ----------|---------------|---------| | Instance type | Start with
c6g.large (ARM/Graviton) | 20% vs x86 | | Tiered storage | Older segments auto-archived to S3. Hot data only on SSD. |
70% on storage | | Partition count | 1 partition per 5 MB/s throughput. Avoid over-partitioning. | 30% on memory
overhead | | Retention | Order events: 7 days hot, 30 days in S3. Rider location: 24h hot, 7d in S3. | 80% on retention
cost |

## Dev/Staging Cost Optimization

| Strategy | Implementation | Savings | | --- | ----------|---------------|---------| | Schedule | Cluster down 8pm-8am
weekdays, all weekend | 65% on non-prod compute | | Instance size | Use smallest instance types. Dev: t3.medium.
Staging: t3.large. | 50% vs production sizing | | Shared services | Single shared Redis/PostgreSQL for dev, dedicated
for staging | 40% on non-prod infra | | Ephemeral previews | Preview environments per PR, auto-destroy on merge | 70% on
CI infra |

## Cost Monitoring & Alerts

| Alert | Threshold | Action | | --- | -------|-----------|--------| | Daily cost spike | > 20% above 7-day average |
Notify Ops, investigate via cost breakdown | | Firestore read growth | > 10M reads/day | Review listener usage,
accelerate WebSocket migration | | Redis memory | > 80% of maxmemory | Review key TTLs, add capacity if needed | | Spot
interruption rate | > 5% of spot instances in 1h | Move affected workload to on-demand | | Unused resources | Any
EBS/load balancer > 7 days without traffic | Auto-terminate, notify admin |

## Full-Stack Cost Model

Estimated monthly infrastructure cost at Stage 1 (10K concurrent users, single city) and Stage 2 (50K concurrent, 3 cities):

| Component | Stage 1 (monthly) | Stage 2 (monthly) | Scaling Factor | Notes |
|---|---|---|---|---|
| **Compute (K8s nodes)** | $2,500 | $8,000 | 3.2x | 3-node pool (critical) + 2-node (standard) -> 15-node total |
| **PostgreSQL** | $1,200 | $4,500 | 3.75x | 1 primary + 1 replica -> 1 primary + 3 read replicas + PgBouncer |
| **Redis** | $400 | $1,500 | 3.75x | 1 cluster (3 nodes) -> 3 clusters (per city) |
| **Redpanda** | $800 | $2,400 | 3x | 3-broker cluster -> 3 brokers x 3 cities (shared per city) |
| **ScyllaDB** | $600 | $3,000 | 5x | 3-node -> 3 nodes x 3 cities |
| **Typesense** | $200 | $600 | 3x | 2-node -> 2 nodes x 3 cities |
| **OpenSearch** | $300 | $900 | 3x | 2-node -> 2 nodes x 3 cities |
| **Temporal** | $300 | $600 | 2x | 3-node -> 3-node (not city-specific) |
| **Firestore** | $1,200 | $0 | -- | Stage 1 only -- WebSocket push replaces in Stage 2 |
| **CDN + Egress** | $500 | $2,000 | 4x | Images, static assets |
| **Monitoring (Grafana, Prometheus, Jaeger)** | $400 | $1,200 | 3x | Per-cluster |
| **ML Inference (Qwen2 GPU)** | $0 | $2,500 | -- | Stage 2 -- 1x GPU node for search embeddings |
| **Total infrastructure** | **$8,400** | **$27,200** | 3.2x | |
| **Cost per delivery** | **$0.28** | **$0.18** | -- | Assumes 30K orders/month (Stage 1), 150K (Stage 2) |

### Key Levers

| Lever | Impact | When to Pull |
|---|---|---|
| Spot instances for non-critical workloads | -30% on compute | Stage 1 (catalog, analytics can use spot immediately) |
| WebSocket migration (replace Firestore) | -$1,200/mo | Stage 2 -- frees $1,200/mo budget |
| 1yr Compute Savings Plan (40% coverage) | -$1,000/mo | Month 4 -- after baseline measured |
| 3yr RDS RIs | -$600/mo | Month 7 -- after 6mo of stable DB usage |
| Pod affinity to minimize cross-AZ traffic | -$100/mo | Stage 1 -- low-effort config change |
| VPC endpoints replace NAT Gateway | -$100/mo | Stage 1 -- one-time networking change |
| Preemptible GPU for ML | -40% on GPU cost | Stage 2 -- ML training can tolerate preemption |
| ScyllaDB tiered storage to S3 | -50% on ScyllaDB storage | Stage 2 -- archive GPS data > 7 days |
| Dev/staging auto-shutdown | -$1,500/mo | Stage 1 -- 65% reduction on non-prod compute |
| Storage lifecycle tiering (SSD→S3→Glacier) | -90% on storage retention cost | Stage 1 -- configure at launch, realize savings over time |
