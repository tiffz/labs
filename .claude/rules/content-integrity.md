---
paths:
  - 'src/scales/curriculum/**'
  - 'src/scales/progress/**'
  - 'src/sight/curriculum/**'
  - 'src/sight/generators/**'
  - 'src/sight/modules/**'
  - 'src/muscle/curriculum/**'
  - 'src/shared/music/scales.ts'
  - 'src/shared/music/**rhythm**'
  - 'src/**/curriculum/**'
  - 'src/**/generators/**'
---

<!-- AUTO-GENERATED from .agents/rules/content-integrity.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

> Read before you change lessons, exercises, quizzes, grading, scales or rhythms an app teaches or generates. Test every item, not a sample, then get an expert review

# Content must be right

Types and screenshots pass while a scale is misspelled or a quiz marks the wrong answer. [`CONTENT_ACCURACY.md`](../../docs/CONTENT_ACCURACY.md).

1. **Test everything it can make.** A generator of lessons, quizzes, palettes or rhythms needs a test that walks the whole set, not a sample: each item renders, has the right number of notes, spells for its key, and every accepted answer is right. Eight blank Scales exercises shipped without one. Models: `presetIntegrity.test.ts`, `anatomyLinkIntegrity.test.ts`.
2. **Grade what the lesson teaches.** A lesson on perceived match grades perceived, not physical, equality. A quiz whose names overlap grades by ID.
3. **Get an expert review** (music, colour or anatomy teacher) when curriculum or grading changes in substance. Check each claim against the code or the generator's output before you fix it: reviewers are sometimes sure and wrong.
