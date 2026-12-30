# Guardrails must be falsifiable: the case histories

The rule and its checklist are in
[`guardrails-must-be-falsifiable.md`](../.agents/rules/guardrails-must-be-falsifiable.md). These are the
failures behind it. In one session, four separate guardrails certified claims that were false
while real bugs shipped underneath them:

| Guardrail                             | What it asserted                                        | Reality                                                                                                                                          |
| ------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `audioPatternRegistry.test.ts`        | Stanza uses look-ahead scheduling and `LabsAudioMixBus` | Uses neither — zero `LabsAudioMixBus` imports in the app                                                                                         |
| `toolingConfigGuardrails.test.ts`     | Playwright excludes agent worktrees                     | Could not distinguish that from "excludes **every** spec", which is what it did                                                                  |
| `bpmAccuracyTest.ts`                  | Detected BPM is optimal                                 | Scored with the same onset detector that produced the estimate, over a ±5 BPM window — structurally blind to octave errors, the dominant failure |
| `stanzaPracticeRailConstants.test.ts` | The default drum pattern is valid notation              | `toMatch(/[DTKS-]/)` passes if **any one** character is a drum token — `'xxxD'` passed, as did an all-rests pattern and a broken preset lookup   |

## The three shapes that cannot fail

1. **Constant vs constant.** Reading a literal out of a config file and comparing it to the same
   literal in the test. It passes forever, including while the code diverges from the config.
   _Instead:_ assert the **behaviour** the constant is supposed to produce — match real paths, call
   the real function, check the real DOM.

2. **Circular scoring.** Judging an output with the same machinery that produced it. Any
   self-consistent implementation scores perfectly, including a wrong one.
   _Instead:_ score against **independent ground truth**, even a small hand-labelled set.

3. **Fixtures that share the code's assumption.** The most dangerous, because coverage looks high.
   Every beat-detection fixture was generated at exactly 44100 Hz — the one sample rate at which an
   8%-wrong-on-every-song bug cancels out. The suite was green while the feature never worked.
   The soak test that was supposed to catch AudioContext leaks seeded a song with no metronome,
   no drums and no stems, so it never executed the leaking code.
   _Instead:_ **parametrise over the dimension the bug lives in** (both sample rates, both flag
   states), and seed soak/perf fixtures with the features actually enabled.

## A fourth shape: coverage that cannot see the code

A guardrail can be falsifiable, assert the right invariant, and still be worthless because **the set
of things it looks at is not the set of things it governs**. This is harder to spot than a vacuous
assertion, because the test genuinely fails when you break what it covers — it just never covers the
thing that breaks. Three in one week:

| Guard                          | Governed                 | Actually looked at                                         |
| ------------------------------ | ------------------------ | ---------------------------------------------------------- |
| `check:ui-copy`                | all user-facing copy     | `.tsx` only — the rhythm copy lives in `.ts`               |
| `backgroundPlaybackGuardrails` | every rAF audio driver   | 2 hardcoded files, not the shared one (now a lint rule)    |
| `verify:quick`                 | "is this safe to commit" | `typecheck` (app), not `typecheck:full` (tests, e2e)       |
| `check:ui-copy` (again)        | the em dash ban          | `U+2014` only — `&mdash;` renders one and sailed past      |
| maqam staff-clip e2e           | every maqam × pattern    | one hardcoded URL, the one that happened to pass           |
| maqam ajnas cross-check        | how the two cells relate | each cell against the scale, never the cells to each other |

Each was green while the bug it existed to prevent shipped, and each read as reassurance. The
maqam staff guard is the sharpest case: 29 of 72 combinations clipped their stems, the app's own
default screen among them, and the one URL in the test was not one of the 29.

**A ban is only as wide as its spellings.** If a rule forbids a character, forbid the HTML entity,
the escape, and the decomposed form too — otherwise the rule is one encoding away from unenforced.

## A fifth shape: the proxy the failing case also satisfies

An assertion can be falsifiable, well-scoped, and still wrong because it checks a **stand-in** for
the property, and the broken case satisfies the stand-in.

Maqam's arpeggio claimed "tonic, third, fifth, octave" on a maqam that has no octave. The guard
asserted the top note's `octaveOffset === 1` — but Saba's _seventh_ is also written in the next
octave, so it passed while the claim stayed false. The real property is "the top note is the tonic
an octave up", and asserting that failed immediately, on exactly the one preset.

Before landing a guard, ask: **what else makes this assertion true?** If the answer includes the
bug, the assertion is a proxy, not a test.

### When a guard asserts a magnitude, ask whether the property is a direction

The commonest way to build this shape by accident. The property is _"A stands out more than B"_ —
an ordering — and the guard asserts _"A and B are far apart"_ — a magnitude. Both halves of the
ordering satisfy the magnitude, so the guard is blind to exactly the failure it was written for,
and the inverted design does not merely slip past it: it satisfies the guard **maximally**, then
blocks the fix.

Maqam's keyboard tinted every key OUTSIDE the maqam and left the ones inside it white. The guard
asserted the two faces were more than 20 RGB units apart; measured, they were 70. So the defect
passed with room to spare, and the correct design — one face for every key, membership carried by
a numeral — reads as 0 apart and would have failed. The guard had to be rewritten before the bug
could be fixed, which is the tell: **a guard you must delete to fix a bug was testing the bug.**

The repair is to assert the ordering and let equality pass:

```js
// Not: |a - b| > threshold
expect(outOfSet.chroma).toBeLessThanOrEqual(inSet.chroma);
expect(outOfSet.distanceFromGround).toBeLessThanOrEqual(
  inSet.distanceFromGround
);
```

Then a separate assertion covers whichever channel is _supposed_ to carry the distinction — here,
that an in-set key has a numeral and an out-of-set key does not. Two honest assertions beat one
that averages a direction and a magnitude into neither.

Applies well beyond colour: "the newest item is near the top", "the primary button is the loudest",
"the error is more prominent than the hint". Any time you reach for `Math.abs(a - b)` on a pair
where one side is meant to win, you are about to write this bug.

**Derive the set; do not enumerate it.** Walk the tree and select by a property of the code — "calls
`requestAnimationFrame`", "calls a Drive upload helper", "is a displayed string" — so a new file is
enrolled by existing rather than by someone remembering. Then:

- **Assert the set is non-empty.** A glob that matches nothing passes every assertion in the suite.
- **Fail loudly when an anchor moves.** If the guard locates code by a symbol name, a rename must
  break the test, not silently empty it.
- **Exempt by name, with a written reason.** An allowlist of exceptions keeps the default at "must
  comply"; an allowlist of _inclusions_ inverts it.

When a guard must stay a list, say in a comment what would have to be true to derive it instead.

## A sixth shape: the right property, measured against the wrong thing

The previous shapes are all about asserting the wrong **property**. This one
asserts the right property and compares it to the wrong **referent** — so the
test is meaningful, falsifiable, well-scoped, and still cannot see the bug.

Three shipped in a single session, in one app:

| Guard                                               | Measured                                     | Should have measured                        |
| --------------------------------------------------- | -------------------------------------------- | ------------------------------------------- |
| "the lever bank is twelve levers, none overlapping" | the bank against **itself** — internal seams | the bank against **the keyboard it labels** |
| "every key name stays readable"                     | each colour against **its own background**   | the colours against **each other**          |
| "the keycap text is short enough to fit"            | `badge`, a field **nothing renders**         | `label`, the string that reaches the key    |

Each was green the whole time, and each had a visible bug underneath it:

- The bank was internally perfect — white levers at 0.5..6.5 sevenths, black at
  1, 2, 4, 5, 6, exactly what the keyboard lays out — and **two thirds the size
  of the octave it sat above**. Every lever drifted further from its key than
  the last. Nothing that measures a thing against itself can see its scale.
- Contrast guards answer "can you read it". They never answer "do two things
  that mean different things look different", so a cell tone sat at **dE 0.0
  from the tonic** — the same colour, four jobs — and every contrast assertion
  passed.
- The keycap guard watched a field retired from the UI long before. Meanwhile
  `label` printed `B −503` — a note, a cents figure and an octave run
  together — on the app's central control.

### The question that catches it

> **If this assertion passes, can a person still see the bug?**

If yes, the referent is wrong. Then ask what the thing under test has to AGREE
WITH, and measure that instead:

- A control that **labels** another control is only correct relative to it.
  Measure the pair, never the one.
- Two things that must **read as different** are only correct relative to each
  other. Measuring each against its own background is a different question.
- A value that reaches the **screen** is the one to assert. A sibling field
  that no longer renders will hold any value you like, forever.

### Prefer the user-visible end of the chain

The cheapest way to pick the wrong referent is to assert something close to the
code instead of close to the person. `badge` was easy to reach from the module
under test; `label` required knowing which field the keyboard actually renders.
The guard took the near one and was useless for four months.

When a value passes through several hands before a person sees it, **assert at
the last hand**. The keycap guard now asserts the printed name does not end in
a digit — not because that is elegant, but because the keyboard appends the
octave, and that is the specific way the string broke.

Root cause class: `guardrail-wrong-referent`.

## When you cannot make it fail

Say so, and prefer the weaker-but-honest assertion over the stronger-but-vacuous one. A source scan
that admits it is a source scan beats a "behavioural" test that silently checks nothing — and note
in a comment what a real behavioural check would need.

Root cause classes: `guardrail-cannot-fail`, `fixture-shares-the-bug`, `guardrail-coverage-gap`,
`guardrail-proxy-assertion`, `guardrail-wrong-referent`.

## Defends a mistake: the share links that needed no server

In June 2026 shared Encore links went through our sign-in server, because direct Drive reads failed with
"misleading 404s due to CORS".

- **The evidence disagreed.** A page can only read a 404 if CORS let it through, and the code already told
  the two apart. No control was run. A link to a snapshot file that had been replaced also gives a 404,
  and a fix for that had landed hours before. Which one it was is still unknown.
- **The rule was visible.** ADR 0014 and the server's README both said "never Drive". The change reworded
  the README, and no test held the line.
- **The guards made it stick.** Within two hours a retrospective added an invariant, a root cause class,
  unit tests and a browser smoke, each failing for anyone who read Drive directly. They were falsifiable.
  What they asserted was wrong.

One request from the live site for a file known to exist would have settled it, and did on 2026-12-27.
