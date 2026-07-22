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
  find "$DOCS_DIR" -name '*.md' \
    -not -path '*/scripts/*' \
    -not -path '*/archive/*' \
    -not -path '*/adr/TEMPLATE.md' \
    | sort
}

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  WerOne Docs Quality Check"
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

# ── 2. Stale "Last Updated" Dates (ADRs only) ────────────────
echo ""
echo "▸ Checking Last Updated dates in ADRs..."

while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  last_updated=$(grep -oP '(?<=Last Updated:?)\s*\*{0,2}\s*\K\d{4}-\d{2}-\d{2}' "$file" | head -1 || true)
  if [ -n "$last_updated" ]; then
    if [[ "$last_updated" < "2026-06" ]]; then
      check "$rel" "Stale date: $last_updated" "warn"
    fi
  else
    check "$rel" "No Last Updated date" "warn"
  fi
done < <(find "$DOCS_DIR/adr" -name '*.md' -not -name 'TEMPLATE.md' | sort)

# ── 3. Trailing Whitespace ──────────────────────────────────
echo ""
echo "▸ Checking trailing whitespace..."

while IFS= read -r file; do
  rel="${file#$DOCS_DIR/}"
  if grep -q '[[:space:]]$' "$file"; then
    check "$rel" "Trailing whitespace" "warn"
  fi
done < <(MDFILES)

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
