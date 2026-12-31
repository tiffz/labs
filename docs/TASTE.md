# What Tiff likes

Decisions, taken from what Tiff has corrected and praised in Labs. Read it before you draw or build a new screen. An app's own `DESIGN.md` wins where they differ, and what Tiff says today wins over both.

Follow this page when you draw. Never use it to hold back a finished screen, or to choose between two good ones. Tiff picks the look.

## The first screen

- **The main thing gets the room.** On a laptop its key parts fit without scrolling. Thin header, no hero, no welcome text.
- **Things line up.** Edges, centres and heights in a row agree within 1px, and gaps are equal. Measure it: the eye misses it.
- **A control sits beside what it acts on.** "Add" goes right under the last item of its list, not in a toolbar.
- **Nothing is cut off or covered, and nothing scrolls sideways,** with the longest real title and every menu open.
- **Nothing moves** when a state changes, a result shows or a value loads. Hold the space for it.
- **The phone gets its own arrangement,** not the laptop page squeezed.
- **Dense by rows and columns,** never by smaller text or tighter gaps.
- **Text keeps clear of every border,** and things in a group sit closer than the groups do.
- **Sort things into named groups,** most used first.
- **A library opens on its real empty state,** with the one button that fills it. A generator opens on one simple, strong result.
- **Pin only what is used while working,** such as playback. Titles and settings scroll away.

## The look

- **Build from the app's own parts.** Every control matches its neighbours in height, corners, border, font and colour.
- **One thing has one name, one icon, one look and the same actions** wherever it appears.
- **Take boxes away first.** No card in a card. One border per element. Space or a hairline between groups.
- **Secondary actions are icons without a box, not text buttons,** at the end of the row and as tall as the rest of it. Past three, put them in a ⋯ menu with their names.
- **What can be clicked looks like it,** and what is selected stands out at a glance.
- **Text and icons stand out from what is behind them,** in every theme and over pictures.
- **Material icons and official logos,** never drawn by hand. Judge an app's logo at 16px.
- **A new app has a look of its own from the first picture,** in rich colours taken from its subject: soft and light for a cosy one, loud for a playful one. Linen suits the drawing studio. Riso print suits the playful ones. A bland default page is a no.
- **An app Tiff already likes gets the one fix they name,** not a restyle.
- **One accent,** for the main action and what is selected. Red means something went wrong.
- **No coloured stripe on one edge of a card, and no gradient as filler.**
- **"Polish" means align, space and remove.** Added shadows, glows and motion come back as too much.

## Words

- **Plain words.** No IDs, internal names or counters.
- **Cut it.** No text that says what the screen already shows. Each fact once.
- **No sales pitch, slogan, em dash or claim about AI.**
- **Marks explain themselves on hover:** every icon button, dot, badge and special term. Print no captions.

## Controls

- **Every control works on first use, with real data.** Press each one before you hand it over.
- **The state is true.** Loading, empty, failed and done never look alike.
- **Edit in place.** No dialog, mode or form for a small change.
- **Whatever people make, they can rename, change, delete and undo,** from the first version. An input takes a pick, a drop, a paste and a link.
- **One control per job.** Delete a button that repeats another. Hide an option that does nothing here.
- **Work and settings survive** a reload, another tab and another device. Save without a button and sync without a message. Ask only when the same thing changed in two places.
- **Each press answers at once.** A long job shows progress from its first second.
- **The usual keys work:** Space plays, arrows move, Esc leaves, Cmd+click opens a tab.
- **Ask for nothing the app can find out.** Require only the one thing that makes the item exist.
- **When an automatic guess keeps missing,** ship a simple one that people can correct, or none.

## What to build

- **A new idea starts as one small, complete loop.** What a short request names is part of that loop. Everything else waits until the loop is good. Once Tiff has listed what they want, build the whole list in one go.
- **A pasted spec says what the thing does.** Its look, sample data, daily sessions and extra modes are guesses.
- **A new app goes live at once, but unlisted.** Only Tiff makes it public.
- **After two misses, stop tuning.** Show versions that differ in structure, then delete the losers.

## Games

- **You act, get the joke and have a goal within 30 seconds.**
- **Story and jokes live in the rules, prices and things.** Told as text between buttons, it stops being a game.
- **One short, dry line.** Never explain the joke. Never say the player did something they did not do.
- **One screenshot names the genre.**
- **Mock situations, never people,** and keep an edge.

## Music

- **Notation reads like print.** Beams or flags, never both. Drum staves are grey with black stems. Beat dots are centred and evenly spaced.
- **One new difficulty per level.** Offer an easier step after several misses, not after one.
- **Stop means silence.** Each source has its own volume, and the click is heard over the song.
- **Loop ends, repeats, the highlight and the sound agree.**
- **People can set it by hand first.** Detection is an extra, with a way to check it by ear.
- **Sounds and players come from `src/shared/audio`,** never a new synthetic stand-in. Only a draft may use plain tones, and it says so.

## Speed

- **Tabs, return visits and page turns feel instant.** Never load the same picture twice.
- **Measure, fix and measure again** before you say it is faster.
