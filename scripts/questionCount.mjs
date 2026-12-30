#!/usr/bin/env node
/**
 * How often agents stopped to ask Tiff something `AGENTS.md` lets them decide.
 *
 *   npm run report:questions                 # last 7 days, counts only
 *   npm run report:questions -- --days 30
 *   npm run report:questions -- --list       # with the questions
 *
 * Reads the Claude chat logs on this Mac, so it cannot run in CI, and its output is private. It
 * counts a message whose last line is a question, when Tiff spoke next or the chat stopped there. A
 * "waiting on you" list with no question mark is missed. It sorts by words, so a fair question (a new
 * look, a removed feature) or one about another repo can land in a counted row. Zero is not the goal:
 * watch the trend.
 *
 * Exit 2 = found no logs, which is not the same as no questions. Tests: src/shared/questionCount.test.ts.
 */
import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const KINDS = [
  ['screenshot', /screenshot|reference picture|baseline/i],
  [
    'merge',
    /\b(merg(e|ing)|pull request|PR|auto-?merge|auto-?fix|commit|push|ship|publish|go live)\b/i,
  ],
  ['fix', /\b(should I|shall I|want me to|do you want me to)\b.*\bfix\b/i],
];

/** The question a message ends on, or null. */
export function closingQuestion(text) {
  const last = text
    .trim()
    .split('\n')
    .at(-1)
    .replace(/[*_\s]+$/, '');
  return last.endsWith('?') ? last : null;
}

export function kindOf(question) {
  return KINDS.find(([, pattern]) => pattern.test(question))?.[0] ?? 'other';
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

/** Tiff's own words: not a tool result, a notification, a summary or another session. */
export function isFromTiff(entry) {
  if (
    entry.type !== 'user' ||
    entry.isMeta ||
    entry.isSidechain ||
    entry.isCompactSummary
  )
    return false;
  const text = textOf(entry.message?.content)
    .replace(/<system-reminder.*?<\/system-reminder[^>]*>/gs, '')
    .trim();
  if (/^<command-(name|message)>/.test(text)) return true;
  return (
    text !== '' &&
    !/^(<|\[Request interrupted|\[SYSTEM NOTIFICATION|This session is being continued|Another Claude session)/.test(
      text
    )
  );
}

/** `[{ at, question, kind }]` for one chat, oldest first. */
export function questionsIn(entries) {
  const found = [];
  let last = null;
  const settle = () => {
    const question = last && closingQuestion(last.text);
    if (question) found.push({ at: last.at, question, kind: kindOf(question) });
    last = null;
  };
  for (const entry of entries) {
    if (isFromTiff(entry)) settle();
    else if (entry.type === 'assistant' && !entry.isSidechain) {
      const text = textOf(entry.message?.content);
      if (text.trim()) last = { at: entry.timestamp, text };
    }
  }
  settle();
  return found;
}

export function formatReport({ questions, chats, days, list }) {
  const count = (kind) => questions.filter((q) => q.kind === kind).length;
  const avoidable = questions.length - count('other');
  const lines = [
    `Agents asked Tiff ${avoidable} questions about routine steps in ${days} days: ` +
      `${count('merge')} about merging, ${count('screenshot')} about screenshots, ${count('fix')} about fixing a bug.`,
    `${count('other')} other questions, not judged. ${chats} chats read.`,
  ];
  if (list) {
    lines.push(
      '',
      ...questions
        .filter((q) => q.kind !== 'other')
        .map((q) => `${q.at.slice(0, 10)} ${q.kind}: ${q.question}`)
    );
  }
  return lines.join('\n');
}

async function readChat(file, seen) {
  const entries = [];
  for await (const line of createInterface({
    input: createReadStream(file),
    crlfDelay: Infinity,
  })) {
    // Most of a log is tool output. Skip it unparsed.
    if (
      !line.includes('"type":"text"') &&
      !/"role":"user","content":"/.test(line)
    )
      continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // the line a live chat is still writing
    }
    // A resumed chat copies the old one's lines into a new file.
    if (seen.has(entry.uuid)) continue;
    seen.add(entry.uuid);
    entries.push(entry);
  }
  return entries;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--days');
  const days = at === -1 ? 7 : Number(process.argv[at + 1]);
  if (!(days > 0)) {
    console.error('questions: --days needs a positive number');
    process.exit(2);
  }
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const root = join(homedir(), '.claude', 'projects');
  const files = (existsSync(root) ? readdirSync(root) : [])
    .filter((dir) => /-labs(-|$)/.test(dir))
    .flatMap((dir) =>
      readdirSync(join(root, dir))
        .filter((name) => name.endsWith('.jsonl'))
        .map((name) => join(root, dir, name))
    )
    .map((file) => ({ file, changed: statSync(file).mtime }))
    .filter(({ changed }) => changed >= since)
    .sort((a, b) => a.changed - b.changed);
  if (files.length === 0) {
    console.error(
      `questions: found no Labs chats from the last ${days} days in ${root}`
    );
    process.exit(2);
  }
  const seen = new Set();
  const questions = [];
  for (const { file } of files)
    questions.push(...questionsIn(await readChat(file, seen)));
  const recent = questions
    .filter((q) => new Date(q.at) >= since)
    .sort((a, b) => a.at.localeCompare(b.at));
  console.log(
    formatReport({
      questions: recent,
      chats: files.length,
      days,
      list: process.argv.includes('--list'),
    })
  );
}
