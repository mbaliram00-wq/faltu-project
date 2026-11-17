#!/usr/bin/env bash
set -euo pipefail

DOCS_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PASS=0
FAIL=0
WARN=0

green() { printf '\033[32m%s\033[0m\n' "$*"; }
red()   { printf '\033[31m%s\033[0m\n' "$*"; }
yellow() { printf '\033[33m%s\033[0m\n' "$*"; }

check() {
  local file="$1" label="$2" result="$3"
  if [ "$result" = "pass" ]; then
    green "  PASS  $label"
    ((++PASS))
  elif [ "$result" = "fail" ]; then
    red "  FAIL  $label"
    ((++FAIL))
  else
    yellow "  WARN  $label"
    ((++WARN))
  fi
}

MDFILES() {
  {
    # Root entry-point documentation is part of the same quality gate.
    printf '%s\\n' "$DOCS_DIR/../README.md"
    find "$DOCS_DIR" -name '*.md' \
      -not -path '*/scripts/*' \
      -not -path '*/archive/*' \
      -not -path '*/adr/TEMPLATE.md'
  } | sort
}

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Faltu Docs Quality Check"
echo "  $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# ── 1. Broken Internal Links ─────────────────────────────────
echo ""
echo "▸ Checking internal cross-reference links..."

while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  while IFS= read -r link; do
    target="${link#*](}"
    target="${target%)*}"
    case "$target" in
      http://*|https://*|mailto:*|*\)*) continue ;;
    esac
    target_file="${target%%\#*}"
    target_anchor="${target#*\#}"
    [ "$target_file" = "$target_anchor" ] && target_anchor="" || true
    # Skip empty anchors
    [ -z "$target_file" ] && continue
    # Resolve relative path
    if [[ "$target_file" != /* ]]; then
      resolved="$DOCS_DIR/$rel"
      resolved="$(dirname "$resolved")/$target_file"
    else
      resolved="$DOCS_DIR/$target_file"
    fi
    # Normalize path — allow directories too (e.g. links to agents/)
    resolved_dir="$(cd "$(dirname "$resolved")" 2>/dev/null && pwd)" || continue
    resolved="$resolved_dir/$(basename "$resolved")"
    if [ ! -e "$resolved" ]; then
      check "$rel" "Broken link: $target" "fail"
    fi
  done < <(grep -oP '\[.*?\]\([^)]+\)' "$file" 2>/dev/null || true)
done < <(MDFILES)

# ── 2. ADR date stamps ──────────────────────────────────────
echo ""
echo "▸ Checking date stamps on ADRs..."

# Accept either **Last Updated:** YYYY-MM-DD or **Date:** YYYY-MM-DD (ADR template).
# Stale threshold: older than 18 months before "today" is too noisy for historical ADRs —
# only warn when no date field exists at all. Historical ADRs are expected to keep original dates.
while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  date_field=$(
    grep -oP '(?<=Last Updated:?)\s*\*{0,2}\s*\K\d{4}-\d{2}-\d{2}' "$file" 2>/dev/null | head -1 || true
  )
  if [ -z "$date_field" ]; then
    date_field=$(
      grep -oP '\*\*Date:\*\*\s*\K\d{4}-\d{2}-\d{2}' "$file" 2>/dev/null | head -1 || true
    )
  fi
  if [ -z "$date_field" ]; then
    # Fallback: Date: without bold, or Status line containing Date:
    date_field=$(
      grep -oP 'Date:\**\s*\K\d{4}-\d{2}-\d{2}' "$file" 2>/dev/null | head -1 || true
    )
  fi
  if [ -n "$date_field" ]; then
    check "$rel" "Has date stamp ($date_field)" "pass"
  else
    check "$rel" "No Last Updated or Date stamp" "warn"
  fi
done < <(find "$DOCS_DIR/adr" -name '*.md' -not -name 'TEMPLATE.md' | sort)

# ── 3. Trailing Whitespace ──────────────────────────────────
echo ""
echo "▸ Checking trailing whitespace..."

ws_count=0
while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  if grep -q '[[:space:]]$' "$file"; then
    check "$rel" "Trailing whitespace" "warn"
    ws_count=$((ws_count + 1))
  fi
done < <(MDFILES)
if [ "$ws_count" -eq 0 ]; then
  check "trailing-whitespace" "No trailing whitespace in docs markdown" "pass"
fi

# ── 4. CRLF Line Endings ────────────────────────────────────
echo ""
echo "▸ Checking line endings..."

while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  if grep -q $'\r$' "$file"; then
    check "$rel" "CRLF line endings" "warn"
  fi
done < <(MDFILES)

# ── 5. Code Block Fence Consistency ─────────────────────────
echo ""
echo "▸ Checking code block fences..."

while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  opens=$(grep -c '^```' "$file" 2>/dev/null || true)
  if [ $((opens % 2)) -ne 0 ]; then
    check "$rel" "Unmatched code fence (odd count: $opens)" "fail"
  fi
done < <(MDFILES)

# ── 6. Required standards present ───────────────────────────
echo ""
echo "▸ Checking documentation standards files..."

for std in \
  "standards/documentation-excellence.md" \
  "standards/documentation-quality.md" \
  "standards/api-documentation.md" \
  "standards/README.md"
do
  if [ -f "$DOCS_DIR/$std" ]; then
    check "$std" "Standards file present" "pass"
  else
    check "$std" "Missing required standards file" "fail"
  fi
done

# ── 7. Status labels (docs excellence) ───────────────────────
echo ""
echo "▸ Checking Status labels on primary docs..."

# Require **Status: ...** within the first 40 lines of each markdown file under
# docs/ (top-level), docs/apps/, and docs/standards/. Skip archive/research/adr
# (historical bulk) and this scripts directory.
while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  case "$rel" in
    scripts/*|archive/*|research/*|adr/*|audit/*) continue ;;
  esac
  # Only enforce for top-level, apps/, standards/
  case "$rel" in
    */*/*) continue ;; # deeper than one subdir (e.g. already filtered)
  esac
  head_content=$(head -n 40 "$file")
  if printf '%s\n' "$head_content" | grep -qE '\*\*Status:'; then
    check "$rel" "Has Status label" "pass"
  else
    check "$rel" "Missing **Status:** label in first 40 lines" "fail"
  fi
done < <(
  {
    find "$DOCS_DIR" -maxdepth 1 -name '*.md' -print
    find "$DOCS_DIR/apps" -maxdepth 1 -name '*.md' -print 2>/dev/null || true
    find "$DOCS_DIR/standards" -maxdepth 1 -name '*.md' -print 2>/dev/null || true
  } | sort
)

# ── 8. API Contract Sync (Stage 1) ───────────────────────────
echo ""
echo "▸ Checking API contract sync (OpenAPI ↔ routes ↔ matrix)..."
if node "$DOCS_DIR/scripts/check-api-contract.mjs"; then
  check "api-contract" "OpenAPI/routes/matrix in sync" "pass"
else
  check "api-contract" "OpenAPI/routes/matrix out of sync" "fail"
fi

# ── 9. Live API truth docs exist ─────────────────────────────
echo ""
echo "▸ Checking live-truth documents..."
for f in API.md openapi.yml openapi.json API_CONTRACT_MATRIX.md IMPLEMENTATION_STATUS.md BACKEND_CANONICAL.md; do
  if [ -f "$DOCS_DIR/$f" ]; then
    check "$f" "Truth doc present" "pass"
  else
    check "$f" "Missing truth doc" "fail"
  fi
done

# ── 10. Stage 1 env surface (schema ↔ .env.example ↔ ENV.md) ─
echo ""
echo "▸ Checking Stage 1 env docs (getEnv schema ↔ .env.example ↔ ENV.md)..."
if node "$DOCS_DIR/scripts/check-env-docs.mjs"; then
  check "env-docs" "Stage 1 env schema documented" "pass"
else
  check "env-docs" "Stage 1 env schema out of sync with docs" "fail"
fi

# ── 11. Workspace integrity ──────────────────────────────────
echo ""
echo "▸ Checking monorepo workspace integrity..."
if node "$DOCS_DIR/scripts/check-workspace.mjs"; then
  check "workspace" "Workspace package conventions OK" "pass"
else
  check "workspace" "Workspace integrity failed" "fail"
fi

# ── 12. Test catalog freshness ───────────────────────────────
echo ""
echo "▸ Checking TEST_CATALOG.md matches workspace test files..."
if node "$DOCS_DIR/../scripts/sync-test-catalog.mjs" --check >/dev/null 2>&1; then
  check "TEST_CATALOG.md" "Test catalog fresh" "pass"
else
  # Preserve the detailed generated-vs-checked-in diff so CI identifies the
  # exact stale lines instead of hiding the catalog check's diagnostic output.
  node "$DOCS_DIR/../scripts/sync-test-catalog.mjs" --check || true
  check "TEST_CATALOG.md" "Stale — run: node scripts/sync-test-catalog.mjs" "fail"
fi

# ── 13. Order state machine ↔ CONTEXT.md sync ────────────────
echo ""
echo "▸ Checking order state machine vs CONTEXT.md allowed transitions..."
if node "$DOCS_DIR/scripts/check-order-contract.mjs" >/dev/null 2>&1; then
  check "order-contract" "State machine mirrors CONTEXT.md" "pass"
else
  check "order-contract" "State machine drifted from CONTEXT.md" "fail"
fi

# ── Summary ─────────────────────────────────────────────────
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Results:  PASS=$PASS  FAIL=$FAIL  WARN=$WARN"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

if [ "$FAIL" -gt 0 ]; then
  echo ""
  red " ✗ $FAIL failures found — fix before commit."
  exit 1
fi
echo ""
green " ✓ All critical checks passed."
exit 0
