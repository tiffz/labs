#!/usr/bin/env node
/**
 * PreToolUse hook for Claude Code (.claude/settings.json) and Antigravity (.agents/hooks.json).
 * Reads the tool call on stdin and prints a decision matching the caller's contract. When the
 * policy has no opinion, Claude Code expects empty stdout and Antigravity expects `{}`.
 */
import { judgeAntigravityToolCall, judgeToolCall } from './preToolUsePolicy.mjs';

let stdin = '';
for await (const chunk of process.stdin) stdin += chunk;

const payload = JSON.parse(stdin);
if (payload && typeof payload === 'object' && 'toolCall' in payload) {
  const verdict = judgeAntigravityToolCall(payload);
  console.log(
    JSON.stringify(verdict ? { decision: verdict.decision, reason: verdict.reason } : {}),
  );
} else {
  const verdict = judgeToolCall(payload);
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
}
