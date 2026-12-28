<!-- Solo dev: no human review. Merge bar = green CI + local presubmit. See docs/PR_WORKFLOW.md -->

## Summary

<!-- What changed and why (1–3 bullets). -->

## Integration surface (when `src/shared/**` or cross-app UX changes)

<!-- Required when this PR touches shared bundles consumed by 2+ apps. -->

| Shared bundle              | Profile / API          | Host apps wired      | Manual QA                       |
| -------------------------- | ---------------------- | -------------------- | ------------------------------- |
| <!-- e.g. inline drums --> | <!-- practice-rail --> | <!-- Stanza rail --> | <!-- Play + pattern persist --> |

## Bug-fix handoff (when applicable)

Fill these when fixing playback, notation, portal, or async-load UI bugs:

| Field                     | Your answer                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| **User-visible symptom**  | <!-- e.g. drum highlight stuck on beat 1 -->                                                                 |
| **Root cause class**      | <!-- one of: stale state · portal styling · render order · async race · empty-state logic · fake stopAll --> |
| **Regression test added** | <!-- file path(s), e.g. drumPlaybackNotePointer.test.ts -->                                                  |

## Test plan

- [ ] `npm run presubmit`
- [ ] CI green on PR (`test` job)
- [ ] Manual / E2E (if UI or playback): <!-- route or spec name -->

## Process improvements (required on agent PRs)

<!-- "None" is a good answer. A new rule, invariant or guard needs its cause shown first:
     .agents/rules/guardrails-must-be-falsifiable.md § Is the cause true? -->

| Item       | Root cause class                           | Rival cause, and what ruled it out | Artifact added/updated  |
| ---------- | ------------------------------------------ | ---------------------------------- | ----------------------- |
| <!-- … --> | <!-- ux-redundancy · wrong-io-tier · … --> | <!-- the control you ran -->       | <!-- path or "None" --> |
