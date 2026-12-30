# Cat Clicker: from prototype to a finished story

Status: **the owner picked _Meets Expectations_ on 2026-12-27.** It plays from start to ending in about an hour, and is not published. Contains spoilers.

Sources: a systems designer who simulated the real game code, a producer who played the live site with a script on desktop and an emulated phone, and a narrative designer who read the content.

## Why it feels like a prototype

The cat is finished. The game around it is not.

1. **A refresh loses everything.** There is no saving. (Seen on the live site.)
2. **Nothing asks a question.** The log only echoes clicks, so there is no reason to wonder what comes next.
3. **Buying changes nothing in the room.** You buy a bowl and no bowl appears.
4. **It shows everything at once.** Four tabs, eight items and dozens of goals are visible within a minute.
5. **The numbers fight each other.** Each pet earns 1% of the love you hold, so spending love hurts you. By minute 10, items make under 2% of your love, so jobs and treats stop mattering. (Simulated.)
6. **Some of it does not work.** Three of the five Merit upgrades do nothing, two secret awards cannot be earned, four milestones cannot be reached, and the cat's hidden energy only falls. (Read in code.)
7. **It is unclear who has the job,** you or the cat. It should be you.
8. **It is silent,** and its purple tabs look like an app template beside a hand-drawn room.

## What to build on

- The cat: it follows you with its eyes, naps, squints when petted and leaps at the wand.
- The log's voice. "your cat awaits…" is already a first line. Awaits whom?
- The door, which has never opened.
- Interviews that cost love, and very funny job titles.

## The premise (the owner's)

- **You are a human who takes care of a cat.** You get the jobs and the reviews. The cat never works or talks.
- **Treats are money.** The joke: money only matters because it buys cat treats.
- **Love is why treats matter.** Work buys treats, and treats buy affection.
- **Funny first, then heartfelt.** The jokes and the ending must be about the same thing.

## The story: Meets Expectations

_You get a job so you can buy your cat treats. It gets out of hand._

You want proof that your cat loves you. **You treat the cat as your boss, and your boss does not care what you do.** You leave a review form on the floor, and the cat steps on _Meets expectations_, because that is where its foot goes. The game never says so.

So you set yourself a goal. Nobody asked you to. You reach it, earn merits, and ask again. The same paw lands on the same box.

Its first box says to list the expectations. It stays blank until the end.

**Changed on 2026-12-28:** work used to review you too. The owner found that "random and forced", and that it muddied the story. Reading the cat's behaviour out loud ("probably hungry.") was also tried and turned down.

The nine careers, in the order the game already has them, are nine worse ideas for impressing a cat.

1. **Box Factory:** you need treats. The cat ignores them and loves the box.
2. **Software Developer:** you build a better feeder. The cat sleeps on it.
3. **Librarian:** you read every book about cats. They disagree.
4. **Chef:** you make the treats yourself. The cat licks one, then leaves.
5. **Artist:** you paint its portrait. The cat sits with its back to it.
6. **Detective:** you follow the cat to learn what it wants. Out, then in.
7. **Scientist:** you run a study. The cat is in the control group, and on it.
8. **Astronaut:** the cat stares at a corner of the ceiling, so you go and check.
9. **Business Mogul:** you own every treat on Earth.

- **Turn:** you finally fill in that first box, from everything the cat ever came running for. _1. comes home. 2. has hands. 3. sits down._ You met them all on day one.
- **Ending:** you sit down, with nothing to click. The cat bumps its head on your cursor: +1 love, the first you did not work for. On Monday you go back to work, because somebody has to buy the treats.
- **Claim:** you cannot earn your way into being loved by someone who already loves you.
- **Risk:** players may guess the ending early, so the nine attempts must be funny on their own.

### Turned down

- **Home by Six, The Cat Came With the Apartment, The Cat Got a Job:** they did not say anything to the owner or feel captivating.
- **Nine Lives:** too abstract.
- **Exceeds Expectations** (the cat is promoted for doing nothing): the favourite of its round, but the cat has the job. Its reviews and head bump live on above.

## The shape: a first draft

Written for the first three stories. Rework the acts and the job count once a story is picked.

About **90 minutes** over one to three sittings.

| Act        | Minutes | New thing you do              |
| ---------- | ------- | ----------------------------- |
| 1. Meet    | 8       | Pet                           |
| 2. Provide | 15      | Give                          |
| 3. Work    | 27      | Leave for a short shift       |
| 4. Play    | 20      | Use the wand                  |
| 5. Stay    | 15      | Choose not to leave           |
| Ending     | 5       | Nothing. The counters go away |

- **Love is trust.** It only rises, and you never spend it.
- **Treats are money.** You buy each thing once, and it appears in the room.
- **No wait is longer than 90 seconds.** No daily rewards, no streaks, no neglected cat.
- **Finishing leaves you the room:** everything you brought home, a sleeping cat, and no goals.

| Keep                           | Change                              | Cut            |
| ------------------------------ | ----------------------------------- | -------------- |
| Petting, nose, ears and cheeks | Wand: arrives late, as an event     | Merit upgrades |
| Sleep                          | Jobs: 2 to 5, one at a time         | Training       |
| The log, always on screen      | Interviews: scripted jokes, no dice | Hidden energy  |
|                                | Items: one each, drawn in the room  | Milestone list |
|                                | Room: the same layout every time    | The four tabs  |

## The path to finished

1. **Test chapter, about 10 minutes.** The opening, first job, first shift, first item in the room, then a cliffhanger, with saving. Three to five people play while you watch. _Do they ask what happens next? If not, change the story, not the polish._
2. **Ugly but whole.** Start to ending, with placeholder art. _Does the ending move you?_
3. **Finished on the web.** Your key drawings, sound with a mute button, a warmer interface, a nose you can boop on a phone. _Do most new players finish without help?_
4. **itch.io, free with donations.** _Do strangers finish it and tell others?_
5. **Steam at about $3, only if step 4 earns it.** Selling needs a decision first: `docs/PRODUCT_VISION.md` says Labs is for one owner, and the repo's MIT license lets others reuse what it covers, which may include the art.

Claude can do the code, draft lines, pacing tests and builds. Only the owner can choose the story, put the lines in their own voice, draw the few key pieces, and watch people play.

Expect a game that friends finish and some strangers love, not an income.

## Rules that protect the finish

- No new furniture or cat tricks until the whole story plays from start to end.
- One room, one cat.
- Nothing repeats forever.

## Where the designers disagreed

- **Length:** 90 minutes or 2 to 3 hours. This plan takes 90, because short is easier to finish and to make good.
- **What to do first:** save and repair today's game, or test the story. This plan tests the story, because the new shape replaces most of what a repair would fix.
