#!/usr/bin/env sh
# Validate agent guidance: repo skills frontmatter, rules index, key cross-links.
# Usage: npm run check:agent-docs

set -e

ROOT="$(CDPATH= cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

failures=0

fail() {
  echo "check:agent-docs: $1" >&2
  failures=$((failures + 1))
}

echo "== check:agent-docs: skills =="

for skill_dir in .agents/skills/labs-*/; do
  [ -d "$skill_dir" ] || continue
  skill_name=$(basename "$skill_dir")
  skill_md="${skill_dir}SKILL.md"

  if [ ! -f "$skill_md" ]; then
    fail "missing SKILL.md in ${skill_name}"
    continue
  fi

  frontmatter=$(awk 'BEGIN{f=0} /^---$/{f++; next} f==1{print} f==2{exit}' "$skill_md")

  yaml_name=$(printf '%s\n' "$frontmatter" | sed -n 's/^name:[[:space:]]*//p' | head -1 | tr -d '\r')
  yaml_desc=$(printf '%s\n' "$frontmatter" | sed -n 's/^description:[[:space:]]*//p' | head -1 | tr -d '\r')

  if [ -z "$yaml_name" ]; then
    fail "${skill_name}: missing name in frontmatter"
  elif [ "$yaml_name" != "$skill_name" ]; then
    fail "${skill_name}: name '${yaml_name}' must match directory"
  fi

  if [ -z "$yaml_desc" ]; then
    fail "${skill_name}: missing description in frontmatter"
  fi

  case "$yaml_name" in
    *[!a-z0-9-]*|-*|*-) fail "${skill_name}: invalid name characters (use lowercase a-z, 0-9, hyphens)" ;;
  esac

  if [ -d "${skill_dir}references" ]; then
    for ref in "${skill_dir}"references/*.md; do
      [ -f "$ref" ] || continue
      target=$(sed -n 's/.*(\(\.\.\/[^)]*\)).*/\1/p' "$ref" | head -1)
      if [ -n "$target" ]; then
        ref_dir=$(dirname "$ref")
        if [ ! -f "${ref_dir}/${target}" ]; then
          fail "${ref}: reference target missing (${target})"
        fi
      fi
    done
  fi
done

skills_readme=".agents/skills/README.md"
if [ -f "$skills_readme" ]; then
  for skill_dir in .agents/skills/labs-*/; do
    skill_name=$(basename "$skill_dir")
    if ! grep -q "\`${skill_name}\`" "$skills_readme" 2>/dev/null; then
      fail "${skills_readme} missing row for ${skill_name}"
    fi
  done
else
  fail "missing ${skills_readme}"
fi

echo "== check:agent-docs: agent rules index =="

rules_readme=".agents/rules/README.md"
for rule_file in .agents/rules/*.md; do
  base=$(basename "$rule_file")
  [ "$base" = "README.md" ] && continue
  if ! git ls-files --error-unmatch "$rule_file" >/dev/null 2>&1; then
    continue
  fi
  if ! grep -q "${base}" "$rules_readme" 2>/dev/null; then
    fail "${rules_readme} missing entry for ${base}"
  fi
done

echo "== check:agent-docs: scenario names =="

names=$(grep -ohE 'labs-[a-z-]+|`[a-z-]+\.md' evals/scenarios.md) || fail "evals/scenarios.md names no rule or skill"
for name in $names; do name=${name#\`}; [ -e ".agents/rules/$name" ] || [ -d ".agents/skills/$name" ] || fail "evals/scenarios.md: no rule or skill ${name}"; done

echo "== check:agent-docs: skill description length =="

# Every session loads every skill description, so each one stays short: what it does, then when to use it.
# Node counts characters the same way in every shell and locale.
node - .agents/skills/*/SKILL.md <<'JS' || fail "skill descriptions must be one line of at most 200 characters"
const fs = require('node:fs');
const LIMIT = 200;
let bad = 0;
const report = (message) => {
  bad += 1;
  console.error(`check:agent-docs: ${message}`);
};
const files = process.argv.slice(2);
for (const file of files) {
  if (!fs.existsSync(file)) {
    report(`${file}: not found`);
    continue;
  }
  const frontmatter = fs.readFileSync(file, 'utf8').split(/^---\s*$/m)[1] ?? '';
  const [, value = ''] = frontmatter.match(/^description:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/m) ?? [];
  const text = value.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  if (!text || text.includes('\n') || /^[|>]/.test(text)) report(`${file}: description must be one line`);
  else if ([...text].length > LIMIT) report(`${file}: description is ${[...text].length} characters; the limit is ${LIMIT}`);
}
process.exit(bad > 0 ? 1 : 0);
JS

echo "== check:agent-docs: process backlog root-cause labels =="

backlog_doc="docs/PROCESS_BACKLOG.md"
cpi_doc="docs/CONTINUOUS_PROCESS_IMPROVEMENT.md"
if [ -f "$backlog_doc" ] && [ -f "$cpi_doc" ]; then
  # Backlog rows: | P1 | `label` | proposal | status | — labels must exist in the
  # canonical root-cause class list (lines beginning "- `label`").
  labels_tmp=$(mktemp)
  grep -E '^\| P[0-9]' "$backlog_doc" | awk -F'|' '{print $3}' | sed -n 's/.*`\([^`]*\)`.*/\1/p' | sort -u > "$labels_tmp"
  while IFS= read -r label; do
    [ -n "$label" ] || continue
    if ! grep -qF -- "- \`${label}\`" "$cpi_doc"; then
      fail "${backlog_doc} uses root-cause label '${label}' missing from ${cpi_doc} canonical list"
    fi
  done < "$labels_tmp"
  rm -f "$labels_tmp"
else
  fail "missing ${backlog_doc} or ${cpi_doc}"
fi

echo "== check:agent-docs: mandatory feature-test matrix =="

strategy_doc="docs/TEST_STRATEGY.md"
if [ -f "$strategy_doc" ]; then
  if ! grep -q '^## Mandatory feature-test matrix' "$strategy_doc"; then
    fail "${strategy_doc} missing '## Mandatory feature-test matrix' section"
  fi
  if ! grep -q 'Mandatory feature-test matrix' AGENTS.md; then
    fail "AGENTS.md must link TEST_STRATEGY.md § Mandatory feature-test matrix"
  fi
else
  fail "missing ${strategy_doc}"
fi

echo "== check:agent-docs: skills-ref validate =="

# Fetch the tool once and run it directly. `npx` spent 2.4 s a skill finding it again, so all 30 ran
# at once to hide that, which swamped a busy Mac. Direct, a skill takes 0.1 s.
skills_ref=$(npm exec --yes --package=skills-ref@0.1.5 -- sh -c 'command -v skills-ref' 2>/dev/null || true)
if [ -x "$skills_ref" ]; then
  for skill_dir in .agents/skills/labs-*/; do
    "$skills_ref" validate "$skill_dir" || fail "skills-ref validate failed for $(basename "$skill_dir")"
  done
else
  fail "could not fetch skills-ref with npm"
fi

echo "== check:agent-docs: claude reviewer subagents =="

for agent_md in .claude/agents/*.md; do
  [ -f "$agent_md" ] || continue
  agent_file=$(basename "$agent_md" .md)

  frontmatter=$(awk 'BEGIN{f=0} /^---$/{f++; next} f==1{print} f==2{exit}' "$agent_md")
  yaml_name=$(printf '%s\n' "$frontmatter" | sed -n 's/^name:[[:space:]]*//p' | head -1 | tr -d '\r')
  yaml_desc=$(printf '%s\n' "$frontmatter" | sed -n 's/^description:[[:space:]]*//p' | head -1 | tr -d '\r')
  yaml_tools=$(printf '%s\n' "$frontmatter" | sed -n 's/^tools:[[:space:]]*//p' | head -1 | tr -d '\r')

  if [ -z "$yaml_name" ]; then
    fail "${agent_md}: missing name in frontmatter"
  elif [ "$yaml_name" != "$agent_file" ]; then
    fail "${agent_md}: name '${yaml_name}' must match filename '${agent_file}'"
  fi

  if [ -z "$yaml_desc" ]; then
    fail "${agent_md}: missing description in frontmatter"
  elif printf '%s' "$yaml_desc" | grep -qE '^[^"'\'']*: '; then
    fail "${agent_md}: unquoted ': ' in description breaks YAML frontmatter parsers"
  fi

  if [ -z "$yaml_tools" ]; then
    fail "${agent_md}: missing tools list in frontmatter"
  elif printf '%s' "$yaml_tools" | grep -qE '(^|,[[:space:]]*)(Edit|Write|NotebookEdit|MultiEdit)([[:space:]]*,|$)'; then
    fail "${agent_md}: reviewer subagent must be read-only (tools must exclude Edit/Write)"
  fi
done

if [ "$failures" -gt 0 ]; then
  echo "check:agent-docs failed with ${failures} error(s)" >&2
  exit 1
fi

echo "check:agent-docs: ok"
