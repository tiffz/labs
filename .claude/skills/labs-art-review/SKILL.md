---
name: labs-art-review
description: Review randomly generated art (Cat Clicker boxes, bowls and any new furniture kit) before the owner sees it — machine-check every possible result, photograph the extremes, then send three blind art directors over numbered sheets, turn what they find into rules, and repeat with new directors until a round finds nothing serious. Use when adding or changing a furniture kit, option, colour, size range or odds under src/cats/overhaul/furniture/kit, or before showing generated art to the owner. For one hand-drawn piece, follow "How to change the art" in src/cats/overhaul/DESIGN.md instead.
---

<!-- AUTO-GENERATED from .agents/skills/labs-art-review/SKILL.md — do not edit directly. Edit the source and run `npm run generate:agent-guidance`. -->

# Art review for generated art

A generator makes things nobody has looked at. So the rules must hold for **every** result, and
people look only for what rules cannot say: is it charming, does it make sense, does it belong.

## 1. The machine checks everything

```bash
npx vitest run src/cats/overhaul/furniture/kit
```

It draws every set of options across the range of sizes and measures each against `RULES` in
`kit/rules.ts`. **If it fails, fix the drawing, the size range or add a clash. Never move a number to
make it pass:** the numbers are the owner's taste, written down.

A new kit joins `KITS` in the test, the lab and `scripts/art-sheets.mjs`.

## 2. Look yourself

Open `/cats/overhaul/?artlab`. Look at **Extremes**, **Closest to breaking** and **In the room**, for each kit.
Fix what is plainly wrong before you spend directors on it.

## 3. Send three directors

```bash
node scripts/art-sheets.mjs <folder> box <seed>
```

Use a new seed each round. Give **one** director a folder made with `--plant`, and do not mention it.
If they miss two or more of the planted faults, the round does not count: fix the brief first.

Spawn three `general-purpose` agents at once with the brief below. Change only the lens:

- **Shape.** Perspective, proportion, crooked or crowded parts, things that could not exist.
- **Colour.** What is hard to read, what clashes, what sinks into the floor, wall or its neighbours,
  on the phone sheet and in the rooms above all.
- **Charm.** Which would you want, which would you sell at once, which look like the same one again?
  Do the rare ones feel worth finding?

### The brief (copy it whole)

> You are an art director for a small, cozy, flat, minimal cat game. Your lens is **{lens}**.
> Read `src/cats/overhaul/DESIGN.md` from "Art direction" to the end: those are the owner's rules and the ideas
> they turned down. Then open every PNG in `{folder}` with Read. `index.txt` there names each numbered
> thing. Rooms use random spots, so ignore where things stand, but not how they look together.
>
> Open no other file. Change nothing. Do not suggest a new style, more detail, shadows or outlines.
>
> Go through each sheet row by row. Report:
>
> 1. **Faults**, worst first: sheet and number, what you see in one sentence, how bad (never ship /
>    weak / nitpick), and whether it is one thing or a kind of thing.
> 2. **Rules to add**: for each fault that is a kind, one rule a program could measure.
> 3. **Best five and worst five**, with a reason each.
> 4. **Would the owner say no to any of these at a glance?** Which?
>
> Be blunt. Say which sheets had nothing wrong. Do not pad, and do not report what you cannot point to.

## 4. Turn faults into rules

Open the sheet and check each claim. Then:

- **A kind of fault** becomes a rule in `kit/rules.ts` with a case in "every rule can fail", or a clash
  in the kit. Then fix the drawing.
- **One ugly combination** becomes a clash, with its reason.
- **Boring or samey** means wider odds or fewer options, not more detail.
- **Taste two directors disagree on** goes to the owner as a picture.

## 5. Again, with new directors

Stop when a round has no "never ship" that you confirmed. After three rounds without that, the kit is
wrong: drop the option they keep finding.

## 6. Show the owner

One random sheet, unpicked, and one room. Say what the rounds changed and what is still a matter of
taste. If the owner then spots a fault, it becomes a rule too.
