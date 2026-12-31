# Lyrefly: songs and publishing, what is not built

**Status:** partly shipped. The song list, "Start a comic" with its snapshot, pen names, series,
accounts and bundle import are built; [`src/lyrefly/README.md`](../../src/lyrefly/README.md) and
[ADR 0032](../adr/0032-other-apps-read-encore-originals.md) cover them. This page keeps only the ideas left.
What it says about other companies' APIs is general knowledge from October 2026: check before you build.

## 1. Tell a comic that its song changed

A comic keeps a snapshot of the song it adapts (`ComicProject.sources`). Show how that compares to
the song now. None of these states may fall back to something that looks like data.

| State             | How Lyrefly knows                                | What to show                                       |
| ----------------- | ------------------------------------------------ | -------------------------------------------------- |
| In step           | Same `updatedAt` as the snapshot                 | Song title, "Open in Encore"                       |
| Edited since      | The song's `updatedAt` is newer                  | "Song changed since you started", with the changes |
| Not backed up yet | Not in the manifest, and no delete record        | The snapshot only                                  |
| Deleted           | Encore's delete record (`deletedOriginalIds`)    | "Deleted in Encore"; the snapshot stays            |
| Cannot check      | Signed out, offline, Drive error, or no manifest | The snapshot only, with no claim either way        |

A song missing from the manifest is never "deleted": Encore once wiped a library by assuming that.
"Use new lyrics" replaces the snapshot after showing the changes, never the notes or the script.

## 2. Start a comic from inside Encore

An original's page gets "Make a comic". It opens Lyrefly with the song in the URL hash, so it needs no
Drive read and the lyrics never reach a server log. Lyrefly strips the hash before it creates anything
and derives the comic's id from the song, so a reload cannot make a second one. Refuse a song too long
for the link rather than cut it. The link builder belongs in `src/shared/`, so neither app imports the other.

Covers (`EncoreSong`) could work the same way, but store a link to the lyrics, never a copy: they are
someone else's, and the comic may be published.

## 3. Post kits, then maybe posting

Build in this order, and stop when posting no longer feels like a chore:

1. **Post kits.** For each platform: images cropped to its shape, caption, alt text, links, a copy button
   and an "Open composer" button. Paste the posted link back and it lands in the publish log. No sign-in,
   no server.
2. **Direct posting to Bluesky.** Its API is open, so it is the cheapest real test. It needs the session
   BFF to hold tokens.
3. **Scheduling, or Instagram, Threads and Facebook,** only if step 2 earns its keep. First compare the
   price of a scheduling service. X charges for its API, and WEBTOON and Tapas have none: post by hand.
