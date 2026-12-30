# Morning report: overnight audit and rebuild

Written 29 December 2026 (UTC).

## In short

- The app page was rebuilt from the beginning, with new colours, a better player and a faster start.
- The Worker was cleaned up. Songs are now kept on Cloudflare's edge, so many people can play the same mezmur without the Worker fetching it from Telegram each time.
- No song, lyric, photo, playlist or edit was deleted.
- No plugin or package was added to the app.
- **One thing for you to do:** move `BOT_TOKEN` and `WEBHOOK_SECRET` to the type *Secret* in Cloudflare (see "For you to do").

## What was measured

| | Before | After |
|---|---|---|
| First thing visible, slow phone (test) | 1.3 s | 0.4 s |
| Home page ready, slow phone (test) | 2.5 s | 1.9 s |
| Downloaded in the first 10 seconds or so | 959 KB | 277 KB |
| Server requests when the app opens | 5 | 2 |
| Tapping a song: work on the phone | 127 ms | 36 ms |
| Song starts, already played by someone (live) | 0.4 to 1.1 s | 0.1 to 0.3 s |
| 40 people start the same new song together (live) | not measured | 1 fetch, 39 from the cache, slowest 0.42 s |

"Slow phone" is a simulated 1.2 Mbit connection and a processor slowed 4 times. It was one run each, so read it as a guide. "Live" was measured on your real Worker.

Some songs play straight from a channel post. The very first play of one of these still takes about 3 seconds. After that it is quick.

## What changed for listeners

**Every day**
- **Today's mezmurs:** the home page shows the Ethiopian date. On the monthly day of a saint (12 Michael, 19 Gabriel, 21 Mary and others) it shows mezmurs with that name in the title. On other days it picks 8 songs that change daily.
- **Continue:** goes back to the same song, the same place and the same list.
- **Recently played**, and suggestions made on the phone, with one mezmur per singer.
- On phones that support it, a button puts the app on the home screen.

**One-hand use**
- Search is now in the bottom bar. The last tab, የእኔ, holds playlists and favourites.
- Telegram's back button closes the pop-up, then the player, then goes back one page to the same place in the list.
- Swipe the cover sideways for next or previous. Pull down to close.
- The ⋮ menu has: play next, add to playlist, more from this singer, share.

**Player**
- Next and previous stay in the list you started, even when you open another page.
- Shuffle plays every song once before it repeats.
- If the connection drops, it tries the same place again. A broken song is skipped.
- Lock-screen buttons were added (see "Limits").
- Favourites are saved in the listener's own Telegram cloud, so they return on a new phone.

**Search**
- Letters that sound the same count as the same (ሥላሴ and ስላሴ).
- Words can be in any order. Titles come first, then singers, then lyrics.

## Colours: why this one

> **Update, 30 December:** the owner preferred the earlier indigo and gold, so those colours are back. The text below describes the green version that was tried.

Three systems were tried on the real pages, by day and by night. Numbers are contrast; 4.5 is the minimum for text.

| System | Main text, day / night | Small text, day / night | Decision |
|---|---|---|---|
| Vellum and red ink | 14.5 / 15.8 | 6.3 / 8.2 | Beautiful, but red buttons look like warnings |
| Mural blue and saffron | 15.4 / 16.4 | 6.1 / 8.7 | Clear, but looks like many other apps |
| **Juniper and beeswax** | **15.3 / 16.1** | **6.3 / 8.5** | **Chosen** |

The green comes from the trees around our churches and the gold from a wax candle. It is calm, and singer photos stand out on it. Red is used only for the አዝ chorus mark, like red ink in the old books. Category colours now have the same strength, so none shouts. The admin page uses the same colours.

## Speed: why this caching

- **Songs** are the same for everyone, so Cloudflare keeps them for up to 30 days. It also cuts out the part a phone asks for.
- **Private things** (login, playlists, admin) are marked "never store". This is the default for every answer, so a new route cannot leak by mistake.
- **The shared list of new songs and edits** is kept for 30 seconds. An edit can take up to about a minute to show for everyone.
- **Lyrics** are the biggest file. They now load when needed: on search, on the lyrics page, or once a song is playing.
- **On the phone**, a small file (`sw.js`) keeps the page and the photos. The app can then open with bad internet where the phone allows it. It does not store songs or anything private.
- **Smaller audio files were not needed.** A typical song is about 3 MB at 96 kbps.

## Plugins

None were added. A build tool, a framework or an audio library would make this small page bigger without fixing a real slow point.

## Limits when many people come

| Free limit per day | What it means here |
|---|---|
| Worker: 100,000 requests | **You reach this one first.** About 20,000 to 30,000 plays a day (an estimate). Songs from the cache still count. |
| KV: 1,000 writes, and 1 per second on the same key | Now only used for new songs and admin edits. A very big import can still reach it. |
| D1: 100,000 rows written, 5 million read | Each play writes a few rows. If the limit is reached, music still plays, but counts and playlists stop until the next day. |

On 29 December the Worker had 1,809 requests, so there is a lot of room. When you pass about 60,000 a day, the $5 a month Cloudflare plan is the next step.

**Limits I cannot remove**
- Telegram on Android does not offer lock-screen buttons to apps like this. Android may also stop the sound if it closes Telegram in the background.
- 2 songs are bigger than 20 MB. Telegram does not let the bot stream them, so they open in Telegram.

## Safety

- The Telegram login check still runs on the server for every private action. Forged logins were tested and refused.
- `BOT_TOKEN` and `WEBHOOK_SECRET` are saved in Cloudflare as plain text. Anyone who can open your Cloudflare account can read them. They are not in this repository.

## For you to do

1. Cloudflare → Workers → `mezmur-stream` → Settings → Variables. For `BOT_TOKEN` and `WEBHOOK_SECRET`: Edit, change the type to **Secret**, keep the same value, then Deploy. Play one song afterwards to check.
2. Do the check below on a real iPhone and a real Android phone. I could only test in a browser on a computer.

## Quick check (5 minutes)

- [ ] Close the app fully and open it again. The page is green, with የዛሬ መዝሙራት near the top.
- [ ] Play a song. It starts, and the time moves.
- [ ] Press next. It stays in the same list.
- [ ] Lock the phone. The sound goes on. On iPhone the buttons show on the lock screen.
- [ ] Let one song end while the phone is locked. The next one starts.
- [ ] Open a category, then press Telegram's back button. You return to the home page.
- [ ] Change between day and night.
- [ ] Search ስላሴ.
- [ ] Add a song to a playlist. Close and open the app. It is still there.
- [ ] Open the admin tab. "Online now" is at least 1.
- [ ] Post one new mezmur in the channel. It shows in the app within about a minute.

## How to go back

- **The app page:** on GitHub, open the pull request of this rebuild and press **Revert**, then merge. Then follow the note at the top of `sw.js`, so phones drop their saved copy.
- **The Worker:** the version before this work is `worker.js` in commit `9610457`. Playlists changed after this work are in D1, and the old Worker would show the older copy from KV.
- **The song cache:** Cloudflare → Workers → `mezmur-stream` → Settings → turn the cache off.

## Files

| File | What it is |
|---|---|
| `index.html` | the app, rebuilt in 11 numbered parts |
| `admin.js` | admin page: "Online now" repaired, new colours |
| `worker.js` | the server part (published earlier tonight) |
| `sw.js` | new: opens the app with bad internet |
