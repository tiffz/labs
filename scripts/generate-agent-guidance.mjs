import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

// Fans out .agents/rules and .agents/skills (the source of truth, in
// Antigravity's native format) into .cursor/ and .claude/. Edit .agents/,
// never the generated copies. Two things go the other way, into .agents/:
// the reviewer subagents (.claude/agents) and the MCP servers (.mcp.json).

const scriptFilePath = decodeURIComponent(new URL(import.meta.url).pathname);
const repoRoot = path.resolve(path.dirname(scriptFilePath), '..');
const checkMode = process.argv.includes('--check');

const AGENTS_RULES_DIR = path.join(repoRoot, '.agents/rules');
const AGENTS_SKILLS_DIR = path.join(repoRoot, '.agents/skills');
const CURSOR_RULES_DIR = path.join(repoRoot, '.cursor/rules');
const CURSOR_SKILLS_DIR = path.join(repoRoot, '.cursor/skills');
const CLAUDE_RULES_DIR = path.join(repoRoot, '.claude/rules');
const CLAUDE_SKILLS_DIR = path.join(repoRoot, '.claude/skills');
const CLAUDE_AGENTS_DIR = path.join(repoRoot, '.claude/agents');
const ANTIGRAVITY_AGENTS_DIR = path.join(repoRoot, '.agents/agents');
const MCP_SOURCE = path.join(repoRoot, '.mcp.json');
const ANTIGRAVITY_MCP = path.join(repoRoot, '.agents/mcp_config.json');

const GENERATED_NOTE =
  '<!-- AUTO-GENERATED from .agents/{source} — do not edit directly. ' +
  'Edit the source and run `npm run generate:agent-guidance`. -->';

function fileExists(absPath) {
  try {
    fs.accessSync(absPath);
    return true;
  } catch {
    return false;
  }
}

/** Splits a markdown file into {frontmatter: Map, body: string}. */
function parseFrontmatter(content) {
  const lines = content.split('\n');
  if (lines[0].trim() !== '---') return { frontmatter: new Map(), body: content };

  const frontmatter = new Map();
  let i = 1;
  let currentListKey = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === '---') {
      i++;
      break;
    }
    const listItemMatch = line.match(/^\s*-\s*(.+)$/);
    if (listItemMatch && currentListKey) {
      frontmatter.get(currentListKey).push(listItemMatch[1].trim().replace(/^["']|["']$/g, ''));
      continue;
    }
    const keyMatch = line.match(/^([A-Za-z0-9_]+):\s*(.*)$/);
    if (!keyMatch) continue;
    const [, key, rest] = keyMatch;
    if (rest.trim() === '') {
      frontmatter.set(key, []);
      currentListKey = key;
    } else {
      frontmatter.set(key, rest.trim().replace(/^["']|["']$/g, ''));
      currentListKey = null;
    }
  }
  const body = lines.slice(i).join('\n').replace(/^\n+/, '');
  return { frontmatter, body };
}

function insertNoteAfterFrontmatter(content, sourceRel) {
  const lines = content.split('\n');
  if (lines[0].trim() !== '---') {
    return `${GENERATED_NOTE.replace('{source}', sourceRel)}\n\n${content}`;
  }
  const closeIdx = lines.slice(1).findIndex((line) => line.trim() === '---') + 1;
  const before = lines.slice(0, closeIdx + 1);
  const after = lines.slice(closeIdx + 1);
  return [...before, '', GENERATED_NOTE.replace('{source}', sourceRel), ...after].join('\n');
}

function ruleNameSet() {
  return new Set(
    fs
      .readdirSync(AGENTS_RULES_DIR)
      .filter((name) => name.endsWith('.md') && name !== 'README.md')
      .map((name) => name.replace(/\.md$/, ''))
  );
}

/** Rewrites links to known rule files from .md to .mdc, for the Cursor target only. */
function rewriteRuleLinksForCursor(body, knownRuleNames) {
  return body.replace(
    /((?:\.\.\/)*(?:rules\/)?)([A-Za-z0-9_-]+)\.md\b/g,
    (match, prefix, name) => (knownRuleNames.has(name) ? `${prefix}${name}.mdc` : match)
  );
}

// ---- Rules ----

/** Antigravity cuts a rule file off here without saying so (antigravity.google/docs/rules). */
const RULE_FILE_LIMIT_BYTES = 24_000;

/**
 * A rule's path scope, or `null` when it applies to every session.
 *
 * Throws on anything Antigravity would not load. It drops a rule whose `trigger` is missing or
 * misspelled without a word. `trigger: glob` is out because Antigravity matches absolute paths and
 * our globs start at the repo root (docs/AGENT_HARNESS.md). With `model_decision` it lists the path
 * and description, and the agent decides whether to open the rule. Claude Code and Cursor use `globs`.
 */
function ruleGlobs(baseName, frontmatter) {
  const trigger = frontmatter.get('trigger');
  if (trigger === 'always_on') return null;
  const raw = frontmatter.get('globs');
  const globs = typeof raw === 'string' ? raw.split(',').map((glob) => glob.trim()).filter(Boolean) : [];
  const description = frontmatter.get('description') ?? '';
  const unsafeYaml = /:(\s|$)|\s#/.test(description);
  if (trigger !== 'model_decision' || globs.length === 0 || !/^Read (before|when) /.test(description) || unsafeYaml) {
    throw new Error(
      `.agents/rules/${baseName}.md would not reach every tool. Add \`trigger: model_decision\`, ` +
        "`globs: 'a/**, b/**'` on one line, and a description that starts with \"Read before\" or \"Read when\", with no \": \" or \" #\" in it. " +
        'Or use `trigger: always_on` if every session needs it.'
    );
  }
  return globs;
}

/**
 * Most characters of guidance a session may load before it reads any code (AGENTS.md plus every
 * always-on rule, as `.claude/rules/` holds it, in JavaScript string length). It was 82,169 on
 * 2026-12-18 and 11,693 on 2026-12-30; the budget is that plus 5%. Raise it only with a reason in the
 * commit: the usual fix is to scope a rule or move its examples to docs/.
 */
const ALWAYS_ON_BUDGET_CHARS = 12_278;

function alwaysOnGuidance(claudeRuleFiles) {
  const parts = [['AGENTS.md', fs.readFileSync(path.join(repoRoot, 'AGENTS.md'), 'utf8').length]];
  for (const [name, content] of claudeRuleFiles) {
    if (!content.startsWith('---\npaths:')) parts.push([`.agents/rules/${name}`, content.length]);
  }
  return parts.sort((a, b) => b[1] - a[1]);
}

function generateRuleForCursor(baseName, frontmatter, body, knownRuleNames) {
  const description = frontmatter.get('description');
  const globs = ruleGlobs(baseName, frontmatter);

  const parts = ['---'];
  if (description) parts.push(`description: ${description}`);
  if (!globs) parts.push('alwaysApply: true');
  if (globs && globs.length > 0) {
    parts.push('globs:');
    for (const glob of globs) parts.push(`  - ${glob}`);
  }
  parts.push('---', '');
  parts.push(GENERATED_NOTE.replace('{source}', `rules/${baseName}.md`));
  parts.push('', rewriteRuleLinksForCursor(body, knownRuleNames).trimEnd(), '');
  return parts.join('\n');
}

function generateRuleForClaude(baseName, frontmatter, body) {
  const description = frontmatter.get('description');
  const globs = ruleGlobs(baseName, frontmatter);

  const parts = [];
  if (globs) {
    parts.push('---', 'paths:');
    // Single quotes match what prettier rewrites YAML frontmatter to. Emitting
    // double quotes here made `check:agent-guidance` unwinnable: the pre-commit
    // prettier pass reformatted the generated files, so a regenerate-and-commit
    // never matched a fresh generate. Globs never contain single quotes.
    for (const glob of globs) parts.push(`  - '${glob}'`);
    parts.push('---', '');
  }
  parts.push(GENERATED_NOTE.replace('{source}', `rules/${baseName}.md`));
  if (description) parts.push('', `> ${description}`);
  parts.push('', body.trimEnd(), '');
  return parts.join('\n');
}

function generateRules() {
  const knownRuleNames = ruleNameSet();
  const baseNames = [...knownRuleNames].sort();

  const cursorFiles = new Map();
  const claudeFiles = new Map();

  for (const baseName of baseNames) {
    const sourceAbs = path.join(AGENTS_RULES_DIR, `${baseName}.md`);
    const content = fs.readFileSync(sourceAbs, 'utf8');
    const { frontmatter, body } = parseFrontmatter(content);

    cursorFiles.set(`${baseName}.mdc`, generateRuleForCursor(baseName, frontmatter, body, knownRuleNames));
    claudeFiles.set(`${baseName}.md`, generateRuleForClaude(baseName, frontmatter, body));
  }

  return { cursorFiles, claudeFiles };
}

// ---- Skills ----

function walkSkillTree(sourceDir) {
  const files = new Map(); // relPath -> Buffer

  function walk(dirAbs, dirRel) {
    for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      const entryAbs = path.join(dirAbs, entry.name);
      const entryRel = dirRel ? `${dirRel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(entryAbs, entryRel);
        continue;
      }
      files.set(entryRel, fs.readFileSync(entryAbs));
    }
  }
  walk(sourceDir, '');
  return files;
}

function generateSkills() {
  const knownRuleNames = ruleNameSet();
  const skillNames = fs
    .readdirSync(AGENTS_SKILLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const cursorFiles = new Map();
  const claudeFiles = new Map();

  for (const skillName of skillNames) {
    const tree = walkSkillTree(path.join(AGENTS_SKILLS_DIR, skillName));
    for (const [relPath, buf] of tree) {
      const isMd = relPath.endsWith('.md');
      const isSkillMd = relPath === 'SKILL.md';
      const outKey = `${skillName}/${relPath}`;

      if (!isMd) {
        cursorFiles.set(outKey, buf);
        claudeFiles.set(outKey, buf);
        continue;
      }

      const raw = buf.toString('utf8');
      const noted = isSkillMd ? insertNoteAfterFrontmatter(raw, `skills/${skillName}/SKILL.md`) : raw;

      claudeFiles.set(outKey, noted);
      cursorFiles.set(outKey, rewriteRuleLinksForCursor(noted, knownRuleNames));
    }
  }

  return { cursorFiles, claudeFiles };
}

// ---- Antigravity: reviewer subagents and MCP servers ----

const ANTIGRAVITY_TOOLS = { Read: 'read_file', Grep: 'read_file', Glob: 'read_file', Bash: 'run_command' };

/** Quoted the way prettier would, so the pre-commit format pass leaves the generated file alone. */
const yamlString = (text) => (text.includes("'") ? JSON.stringify(text) : `'${text}'`);

/** `.claude/agents/*.md` in Antigravity's format. A misspelled tool name hangs its subagent, so an unknown one throws. */
function generateAntigravityAgents() {
  const files = new Map();
  for (const name of fs.readdirSync(CLAUDE_AGENTS_DIR).filter((file) => file.endsWith('.md')).sort()) {
    const { frontmatter, body } = parseFrontmatter(fs.readFileSync(path.join(CLAUDE_AGENTS_DIR, name), 'utf8'));
    const tools = frontmatter.get('tools').split(',').map((tool) => {
      const mapped = ANTIGRAVITY_TOOLS[tool.trim()];
      if (!mapped) throw new Error(`.claude/agents/${name}: no Antigravity name for the tool "${tool.trim()}".`);
      return mapped;
    });
    files.set(
      name,
      [
        '---',
        `name: ${frontmatter.get('name')}`,
        `description: ${yamlString(frontmatter.get('description'))}`,
        'tools:',
        ...[...new Set([...tools, 'send_message'])].map((tool) => `  - ${tool}`),
        'subagent: true',
        'mainAgent: false',
        '---',
        '',
        `<!-- AUTO-GENERATED from .claude/agents/${name} — do not edit directly. Edit the source and run \`npm run generate:agent-guidance\`. -->`,
        '',
        body.trimEnd(),
        '',
      ].join('\n')
    );
  }
  return files;
}

/** `.mcp.json` with the key Antigravity uses for a remote server. */
function generateAntigravityMcp() {
  const { mcpServers } = JSON.parse(fs.readFileSync(MCP_SOURCE, 'utf8'));
  const servers = Object.entries(mcpServers).map(([name, server]) => {
    const { url, ...rest } = server;
    delete rest.type;
    return [name, url ? { serverUrl: url, ...rest } : rest];
  });
  return `${JSON.stringify({ mcpServers: Object.fromEntries(servers) }, null, 2)}\n`;
}

function syncFile(absPath, desired, { check }) {
  if (fileExists(absPath) && fs.readFileSync(absPath, 'utf8') === desired) return [];
  if (!check) fs.writeFileSync(absPath, desired);
  return [path.relative(repoRoot, absPath)];
}

function oversizedRuleFiles() {
  return ['AGENTS.md', ...[...ruleNameSet()].map((name) => `.agents/rules/${name}.md`)].filter(
    (file) => fs.statSync(path.join(repoRoot, file)).size > RULE_FILE_LIMIT_BYTES
  );
}

// ---- Diff + write ----

function readExistingTree(rootDir) {
  const existing = new Map();
  if (!fileExists(rootDir)) return existing;

  function walk(dirAbs, dirRel) {
    for (const entry of fs.readdirSync(dirAbs, { withFileTypes: true })) {
      const entryAbs = path.join(dirAbs, entry.name);
      const entryRel = dirRel ? `${dirRel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(entryAbs, entryRel);
        continue;
      }
      existing.set(entryRel, fs.readFileSync(entryAbs));
    }
  }
  walk(rootDir, '');
  return existing;
}

function diffAndWrite(rootDir, desired, { check }) {
  const existing = readExistingTree(rootDir);
  const mismatches = [];

  for (const [relPath, content] of desired) {
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const existingBuf = existing.get(relPath);
    if (!existingBuf || !existingBuf.equals(buf)) {
      mismatches.push(relPath);
      if (!check) {
        const outAbs = path.join(rootDir, relPath);
        fs.mkdirSync(path.dirname(outAbs), { recursive: true });
        fs.writeFileSync(outAbs, buf);
      }
    }
    existing.delete(relPath);
  }

  // Anything left in `existing` is stale (source was removed/renamed).
  for (const staleRelPath of existing.keys()) {
    mismatches.push(`${staleRelPath} (stale)`);
    if (!check) fs.rmSync(path.join(rootDir, staleRelPath));
  }

  return mismatches;
}

function pointerReadme(kind, agentsPath, { claudeRuleScope = false } = {}) {
  const scope = claudeRuleScope ? `---\npaths:\n  - '${agentsPath}'\n---\n\n` : '';
  return (
    scope +
    `<!-- AUTO-GENERATED — do not edit directly. Edit ${agentsPath} and run \`npm run generate:agent-guidance\`. -->\n\n` +
    `# Generated ${kind}\n\n` +
    `This directory is generated from [\`${agentsPath}\`](../../${agentsPath}), the tool-agnostic source of truth. ` +
    `Do not hand-edit files here — edit the source and run \`npm run generate:agent-guidance\`.\n`
  );
}

const rules = generateRules();
const skills = generateSkills();

rules.cursorFiles.set('README.md', pointerReadme('Cursor rules', '.agents/rules/README.md'));
rules.claudeFiles.set(
  'README.md',
  pointerReadme('Claude Code rules', '.agents/rules/README.md', { claudeRuleScope: true }),
);
skills.cursorFiles.set('README.md', pointerReadme('Cursor skills', '.agents/skills/README.md'));
skills.claudeFiles.set('README.md', pointerReadme('Claude Code skills', '.agents/skills/README.md'));

const mismatches = [
  ...diffAndWrite(CURSOR_RULES_DIR, rules.cursorFiles, { check: checkMode }),
  ...diffAndWrite(CLAUDE_RULES_DIR, rules.claudeFiles, { check: checkMode }),
  ...diffAndWrite(CURSOR_SKILLS_DIR, skills.cursorFiles, { check: checkMode }),
  ...diffAndWrite(CLAUDE_SKILLS_DIR, skills.claudeFiles, { check: checkMode }),
  ...diffAndWrite(ANTIGRAVITY_AGENTS_DIR, generateAntigravityAgents(), { check: checkMode }),
  ...syncFile(ANTIGRAVITY_MCP, generateAntigravityMcp(), { check: checkMode }),
];

if (checkMode) {
  if (mismatches.length > 0) {
    console.error('Generated agent guidance is out of date:');
    for (const m of mismatches) console.error(`  - ${m}`);
    console.error('Run: npm run generate:agent-guidance');
    process.exit(1);
  }
  const oversized = oversizedRuleFiles();
  if (oversized.length > 0) {
    console.error(`Antigravity cuts a rule file off at ${RULE_FILE_LIMIT_BYTES} bytes. Too long: ${oversized.join(', ')}`);
    process.exit(1);
  }
  const alwaysOn = alwaysOnGuidance(rules.claudeFiles);
  const total = alwaysOn.reduce((sum, [, chars]) => sum + chars, 0);
  if (total > ALWAYS_ON_BUDGET_CHARS) {
    console.error(`Always-on agent guidance is ${total} characters; the budget is ${ALWAYS_ON_BUDGET_CHARS}. Largest first:`);
    for (const [name, chars] of alwaysOn) console.error(`  ${String(chars).padStart(6)}  ${name}`);
    console.error('Scope a rule with `trigger: model_decision` and `globs`, or move examples to docs/ and link them.');
    process.exit(1);
  }
  console.log(`.cursor/ and .claude/ are up to date with .agents/. Always-on guidance: ${total} of ${ALWAYS_ON_BUDGET_CHARS} characters.`);
  process.exit(0);
}

if (mismatches.length > 0) {
  console.log(`Generated .cursor/ and .claude/ from .agents/ (${mismatches.length} file(s) changed).`);
} else {
  console.log('.cursor/ and .claude/ already up to date with .agents/.');
}
