#!/usr/bin/env node
/**
 * PreToolUse hook for Claude Code (.claude/settings.json) and Antigravity (.agents/hooks.json).
 * Reads the tool call on stdin and prints a decision matching the caller's contract. When the
 * policy has no opinion, Claude Code expects empty stdout and Antigravity expects `{}`.
 *
 * Fail-closed note: user/workspace hooks in Antigravity fail open if they exit non-zero or print
 * invalid JSON, so any unexpected internal error emits an explicit `deny` decision and exits `0`.
 *
 * In Claude's cloud an `ask` becomes a `deny`: a scheduled run has nobody to answer, and one helper
 * stood at the prompt for an hour. A refusal comes back with its reason, so the agent can go on.
 */
import { judgeAntigravityToolCall, judgeToolCall } from './preToolUsePolicy.mjs';

let stdin = '';
for await (const chunk of process.stdin) stdin += chunk;

let payload;
try {
  payload = JSON.parse(stdin);
} catch {
  console.log(
    JSON.stringify({
      decision: 'deny',
      reason: 'pre-tool-use fail-closed: unreadable hook payload on stdin',
    }),
  );
  process.exit(0);
}

const nobodyAnswers = process.env.CLAUDE_CODE_REMOTE === 'true';
const isAntigravity = Boolean(payload && typeof payload === 'object' && 'toolCall' in payload);

try {
  if (isAntigravity) {
    const verdict = judgeAntigravityToolCall(payload);
    console.log(
      JSON.stringify(verdict ? { decision: verdict.decision, reason: verdict.reason } : {}),
    );
  } else {
    const verdict = judgeToolCall(payload);
    if (verdict) {
      const refuse = nobodyAnswers && verdict.decision === 'ask';
      console.log(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: refuse ? 'deny' : verdict.decision,
            permissionDecisionReason: refuse
              ? `${verdict.reason} Nobody can answer here: do it another way that keeps the check, or leave it for the owner.`
              : verdict.reason,
          },
        }),
      );
    }
  }
} catch {
  const reason = 'pre-tool-use fail-closed: internal policy evaluation error';
  if (isAntigravity) {
    console.log(JSON.stringify({ decision: 'deny', reason }));
  } else {
    console.log(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: reason,
        },
      }),
    );
  }
}
