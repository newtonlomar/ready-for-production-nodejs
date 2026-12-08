#!/usr/bin/env bash
# Build PDFs for the PT-BR guides: guides/*/humans/*.md -> same-name .pdf
# Usage: bash scripts/build-guides.sh [file.md]
set -euo pipefail

die() {
  echo "error: $*" >&2
  exit 1
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd -P)"

# Refuse to run outside this repo.
[[ -f "$REPO_ROOT/package.json" ]] || die "package.json not found in $REPO_ROOT"
grep -q '"name": "ready-for-production-nodejs"' "$REPO_ROOT/package.json" ||
  die "not inside the ready-for-production-nodejs repository"

command -v pandoc >/dev/null 2>&1 || die "pandoc not found (install pandoc)"

CHROME="${CHROME_BIN:-}"
if [[ -z "$CHROME" ]]; then
  for candidate in \
    "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" \
    "/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe" \
    "$(command -v google-chrome 2>/dev/null || true)" \
    "$(command -v chromium 2>/dev/null || true)" \
    "$(command -v chromium-browser 2>/dev/null || true)"; do
    if [[ -n "$candidate" && -x "$candidate" ]]; then
      CHROME="$candidate"
      break
    fi
  done
fi
[[ -n "$CHROME" && -x "$CHROME" ]] || die "Chrome not found (set CHROME_BIN)"

THEME_DIR="$REPO_ROOT/guides/_theme"
[[ -f "$THEME_DIR/template.html" && -f "$THEME_DIR/guide.css" ]] ||
  die "theme files missing in guides/_theme"

# Convert a path for Chrome when it is a Windows binary (WSL).
to_chrome_path() {
  if [[ "$CHROME" == *.exe ]]; then
    wslpath -w "$1"
  else
    printf '%s' "$1"
  fi
}

# file:// URL for Chrome (UNC for WSL paths, drive form otherwise).
to_file_url() {
  local p
  p="$(to_chrome_path "$1")"
  if [[ "$CHROME" == *.exe ]]; then
    p="${p//\\//}"
    if [[ "$p" == //* ]]; then
      printf 'file:%s' "$p"
    else
      printf 'file:///%s' "$p"
    fi
  else
    printf 'file://%s' "$p"
  fi
}

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

# Collect inputs (never outside the repo, never symlinks).
files=()
if [[ $# -gt 1 ]]; then
  die "usage: build-guides.sh [file.md]"
elif [[ $# -eq 1 ]]; then
  files+=("$1")
else
  shopt -s nullglob
  files=("$REPO_ROOT"/guides/*/humans/*.md)
  shopt -u nullglob
fi
[[ ${#files[@]} -gt 0 ]] || die "no guides/*/humans/*.md files found"

build_one() {
  local input="$1"
  [[ -f "$input" ]] || die "file not found: $input"
  [[ ! -L "$input" ]] || die "refusing to follow symlink: $input"
  local abs
  abs="$(cd "$(dirname "$input")" && pwd -P)/$(basename "$input")"
  case "$abs" in
    "$REPO_ROOT"/*) ;;
    *) die "file is outside the repository: $abs" ;;
  esac
  [[ "$abs" == *.md ]] || die "not a markdown file: $abs"

  local base out html profile
  base="$(basename "$abs" .md)"
  out="${abs%.md}.pdf"
  [[ ! -L "$out" ]] || die "refusing to write through symlink: $out"
  html="$TMP_DIR/$base.html"
  profile="$TMP_DIR/chrome-profile"

  pandoc "$abs" \
    --from markdown+fenced_divs+yaml_metadata_block \
    --to html5 \
    --standalone \
    --embed-resources \
    --template "$THEME_DIR/template.html" \
    --css "$THEME_DIR/guide.css" \
    --toc --toc-depth=2 \
    --metadata toc-title=Sumário \
    --metadata lang=pt-BR \
    --resource-path "$(dirname "$abs")" \
    --output "$html"

  # Chrome writes the PDF into the temp dir first, then we move it next to the md.
  local tmp_pdf="$TMP_DIR/$base.pdf"
  "$CHROME" \
    --headless=new \
    --disable-gpu \
    --no-pdf-header-footer \
    --user-data-dir="$(to_chrome_path "$profile")" \
    --print-to-pdf="$(to_chrome_path "$tmp_pdf")" \
    "$(to_file_url "$html")" \
    >"$TMP_DIR/chrome.log" 2>&1 || true

  [[ -s "$tmp_pdf" ]] || die "Chrome did not produce a PDF for $abs: $(tail -n 5 "$TMP_DIR/chrome.log")"
  cp -- "$tmp_pdf" "$out"
  local size
  size="$(du -h "$out" | cut -f1)"
  echo "${out#"$REPO_ROOT"/} ($size)"
}

for f in "${files[@]}"; do
  build_one "$f"
done
