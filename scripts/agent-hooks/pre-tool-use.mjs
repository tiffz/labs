#!/usr/bin/env node
/**
 * Claude Code PreToolUse hook (wired in .claude/settings.json). Reads the tool call on stdin and
 * prints a decision, or nothing when the policy has no opinion. Silence does not approve the call:
 * the normal permission rules still apply.
 */
import { judgeToolCall } from './preToolUsePolicy.mjs';

let stdin = '';
for await (const chunk of process.stdin) stdin += chunk;

const verdict = judgeToolCall(JSON.parse(stdin));
if (verdict) {
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: verdict.decision,
        permissionDecisionReason: verdict.reason,
      },
    }),
  );
}
