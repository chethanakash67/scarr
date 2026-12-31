# Scarr

*Every scar has a story.*

A public, text-only feed for first-person stories. The Next.js App Router client and Express 5 API are separate TypeScript processes. PostgreSQL stores accounts, posts, private event logs and likes. Posts stay text-only. Profiles can have a portrait and a cover image.

The feed starts empty and shows only posts saved by members. No sample users or stories are added at startup.

## Start on Windows

1. Open the Desktop project folder containing **Start-Scarr.cmd**. The existing Longhand directory and database names are retained so upgrades keep accounts, sessions and drafts.
2. Use Node.js 22.14+ (Node 24 LTS recommended), npm and PostgreSQL 15+ with `initdb`, `pg_ctl`, `psql` and `createdb` on PATH. Check with `node -v` and `pg_ctl --version`. The first install needs access to the npm registry.
3. Double-click **Start-Scarr.cmd**, or run `node start.mjs` from that folder. Run as your normal Windows user. Leave the terminal open.
4. When Next reports ready, open [http://localhost:3000](http://localhost:3000). Use **sign up** with an email and password. Enter your name, choose Continue, then pick a unique username. Enter the six-digit code sent to your email to finish. Other details can be added later in Edit profile. Email delivery must be configured below before anyone can sign up. Google sign-in is optional.
5. Press Ctrl+C to shut down and wait for the database to stop. If the console was closed abruptly, use `node start.mjs --stop` to stop the project's local database.

The launcher installs client and server packages, reports the Next version and reads bundled docs, builds the API and runs scoring tests. It then builds the website, which can take a few minutes but only happens after its files change, so every page opens quickly afterwards. If that build fails, Scarr does not start and the reason is shown. When editing the website, run `node start.mjs --dev` instead to see changes without restarting. Each page is then slow the first time you open it. It creates a separate loopback-only development cluster in `.longhand/data` on port 55432, generates credentials and a JWT secret, migrates the database, starts the API on 4000 and starts Next on 3000. The launcher does not configure your system PostgreSQL service. Keep `.longhand` and the generated env files private. Preserve them between runs. After changing dependencies, run `node start.mjs --install`.

If you already configured a custom `server/.env`, follow the manual path. The launcher leaves custom databases alone.

## Manual setup for an existing PostgreSQL installation

Use a new UTF-8 database owned by an application role. For example, from an administrator terminal with PostgreSQL running, set a unique password when prompted.

```sh
createuser -U postgres --login --pwprompt longhand
createdb -U postgres -O longhand -E UTF8 longhand
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copy `server/.env.example` to `server/.env` and `client/.env.example` to `client/.env.local`. In PowerShell use `Copy-Item server/.env.example server/.env` and `Copy-Item client/.env.example client/.env.local` for new files. Set the API's `DATABASE_URL` to your PostgreSQL URL with the password URL-encoded. Set `JWT_SECRET` to the random hex output. Do not commit secrets.

| File | Variable | Development setting |
| --- | --- | --- |
| server/.env | DATABASE_URL | postgresql://longhand:YOUR_PASSWORD@localhost:5432/longhand |
| server/.env | JWT_SECRET | random secret of 32 bytes or more |
| server/.env | PORT | 4000 |
| server/.env | CLIENT_ORIGIN | http://localhost:3000 |
| server/.env | ADMIN_EMAILS | administrator addresses, separated by commas |
| server/.env | COOKIE_SECURE | false for HTTP development, true for HTTPS |
| client/.env.local | API_ORIGIN | http://127.0.0.1:4000 |

Start in the repository root in two terminals.

**Terminal 1 — Express**

```sh
cd server
npm install
npm run migrate
npm test
npm run dev
```

Migrations in `server/migrations` are ordered plain SQL files tracked in the migrations table. Migration 004 removes the old demo accounts using their reserved addresses and matching batch details. It removes associated activity with those accounts. Back up your database before migrating.

**Terminal 2 — Next.js**

```sh
cd client
npm install
npm run check:docs
npm run dev
```

The install hook and the explicit docs check print the installed Next.js version and read App Router guides in `node_modules/next/dist/docs/`. This project targets Next.js 16.2 or later in the 16.x line and awaits route params, query params and cookies. Server components fetch initial posts directly from Express. Browser calls use a same-origin `/api` rewrite to the separate API, so phones do not need to connect to a second port. Keep `API_ORIGIN` server-only. Restart Next after changing it.

To put Scarr online, see **Deploy** below. Use a shared rate-limit store if you ever run more than one instance, because the limits are kept in memory.

## Deploy

Scarr runs as one Node web service plus a PostgreSQL database (version 15 or later). The website listens on the platform's `PORT` and the API stays private inside the same service. It needs a platform that keeps a Node server running, so serverless hosting such as Vercel does not suit it.

| Step | Value |
| --- | --- |
| Root folder | the repository root |
| Build command | `npm run build` |
| Start command | `npm start` |
| Node version | 22.14 or later |

`npm start` updates the database, then starts the API and the website. Add these settings on the platform, never in the repository:

| Variable | Value |
| --- | --- |
| DATABASE_URL | the connection address from your database provider |
| JWT_SECRET | a new random secret, different from the local one: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| CLIENT_ORIGIN | the exact public address, for example https://scarr.example, with no path |
| ADMIN_EMAILS | administrator addresses, separated by commas |
| RESEND_API_KEY, OTP_FROM, GOOGLE_CLIENT_ID | as described under Google and email verification |
| CLIENT_IP_HEADER | the header in which the platform puts the visitor's address |

These are optional. See Search engines below:

| Variable | Value |
| --- | --- |
| GOOGLE_SITE_VERIFICATION | the code Google gives you, only if you verify the site with a tag instead of DNS |
| SCARR_TOPICS | subject pages you have read and approved, for example `career,travel` |
| SCARR_MEASURE | `on` to count visits by kind of page, without cookies or accounts |
| SCARR_POLICIES | `approved` once the policy pages are final |

The platform sets `PORT` itself. `CLIENT_IP_HEADER` matters because sign-in and posting limits are counted per visitor. Without it, everyone behind the platform's proxy shares one limit. Name only a header that the platform always overwrites, because visitors can fake any other. Railway documents `X-Real-IP`. Check your platform's documentation for others.

Add the public address to the authorized JavaScript origins of the Google client. The online database starts empty: local accounts and posts are not copied, and administrators sign up there first.

## Checks

- From the root, `npm test` runs the scoring and input tests using Node's TypeScript stripping. No database or downloaded packages are required.
- In `server`, `npm run build` type-checks and compiles. With the API running against the same disposable longhand_test database, `npm run test:api` covers profiles, privacy, ranking, login, cookies, authorization, rejected input, score recomputation, pagination, likes, public responses, soft deletion, sitemap files of up to 40,001 stories and adding the newest migrations to a database in use. `npm run test:identity` covers email addresses, reading totals and their deletion. It cleans up only the test users and their rows.
- In `client`, `npm run typecheck` generates Next route types and checks TypeScript. `npm run build` creates the production build.
- With the client built and the API running against the same database, `npm run test:site` in `server` starts the website as if it were public and reads it like a search engine: every listed page can be reached by links, canonical addresses, facts, private views, redirects, outages and every sitemap file number.
- With both apps running on the default ports against a disposable longhand_test database, run `npm install`, `npx playwright install chromium`, then `npm run test:browser` in the root. Run on a disposable development database. Its second file, `tests/counting.spec.mjs`, checks what is counted while `SCARR_MEASURE` is on. It starts its own website and API from the last builds of both. The browser tests create temporary accounts and posts and remove the test accounts at the end. The suite checks widths from 320 through 1440 px, saves screenshots in `test-results`, and exercises keyboard, paste, refresh, login and a simulated speech result. Check real microphone permissions and speech recognition on an HTTPS phone and desktop separately.
- On a physical phone use an HTTPS development hostname reachable by the device. Set `CLIENT_ORIGIN` to that exact URL. For a local HTTP check, open the computer's LAN address on a trusted network, for example http://192.168.1.5:3000. In development the site accepts its own addresses without changing `CLIENT_ORIGIN`. Google sign-in still needs localhost or HTTPS. Restart after joining a different network. Plain HTTP on a LAN IP may disable the mic and clipboard. Do not expose development servers publicly.

## How it works

The home feed loads eight posts at a time. Guests start on Latest. Members start on For you and can change this in Settings. Following shows only accounts the viewer follows. Latest is chronological and Most liked sorts by post likes. These rankings can change during pagination. The browser removes duplicates. Select a username to see posts and the rounded average of visible scores. Select a post for its permalink. Post and comment times are stored and returned by the API but not shown for now. Each post shows one score out of 5, such as **written by hand: 3.95 / 5**. How it was worked out stays on the server. Sign-in resumes the pending like or opens the writer.

| API | Access |
| --- | --- |
| POST /auth/signup, /auth/login, /auth/logout and GET /auth/me | Session management |
| GET /posts?cursor=…&sort=home, for-you, following, latest or top | Public, with viewer-specific like state |
| GET /posts/:id and GET /users/:username?cursor=… | Public |
| GET /posts?q=…&tag=technical&type=memory | Public, combines with any sort. q also matches tag names. A post matches if any of its tags does |
| GET /search?q=…&type=…&tag=…&cursor=… | Public, stories that contain every word in their text, tags or kind. Best match first, ten at a time, as short excerpts |
| GET /people?q=…&cursor=… | Public, members whose name or username matches |
| GET /me/replies?q=…&cursor=… | Signed in, replies to your comments |
| POST /posts | Signed in, sends body, keystroke_log and optional used_voice, voice_log and tags: one topic, alone or with one of its details. Optional experience_type, related_to (the story it answers), anonymous, allow_sharing and draft_end. An optional submission_id (UUID) makes a retry return the first post instead of a second one. An optional draft names the draft it comes from, so a retry with other tags returns 409 with the story already published. A story an administrator took down is never published again by a retry. Returns the id, the score and whether sharing is allowed |
| POST /posts/:id/comments | Signed in, body, optional reply_to and submission_id. Sending the same ID again returns the first comment |
| POST and DELETE /posts/:id/like | Signed in, idempotent |
| POST and DELETE /posts/:id/been | Signed in, idempotent. Returns the total and the viewer’s own state, never who reacted |
| GET /posts/:id/related?cursor=… | Public, stories published as an answer to this one |
| GET and PUT /me/draft, POST /me/draft/discard | Signed in, the member’s own unfinished story. A save that started from an older revision returns 409 with the newest copy. GET /me/draft?did=… also tells whether those drafts were published or discarded, however long ago |
| POST /me/draft/ticks | Signed in. Adds to the ticks of “Post anonymously” remembered for each of the member’s stories, up to 60 at a time. Counts only grow |
| PATCH /posts/:id | Author only, for 30 minutes after publishing. Sends body, the keystroke_log of this edit, the revision it started from and tags if they were changed. An older revision returns 409 with the saved version |
| POST and DELETE /posts/:id/sharing | Author only, lets Scarr share the story elsewhere, or stops that |
| GET /me/anonymous?q=…&cursor=… | Signed in, the member’s own anonymous stories with their totals |
| POST /auth/keep | Keeps an account that is waiting to be deleted. Needs the short-lived token that signing in to it returns |
| GET /public-pages | Public, which sitemap files there are and the addresses in the first, or with ?file= those in another one. ?kind= asks for only posts, people or files |
| DELETE /posts/:id | Author, or an admin with a reason. Sets deleted_at |
| GET /admin/summary | Admin only, totals for members, posts and comments |
| GET /admin/users?q=...&cursor=... | Admin only, searchable members with email, join date, post count and status |
| POST and DELETE /admin/users/:id/suspension | Admin only, blocks or restores sign-in. Needs a reason |
| POST and DELETE /admin/posts/:id/hidden, GET /admin/hidden | Admin only, hides a story from everyone, restores it and lists hidden ones. Needs a reason |
| GET /admin/reports?status=…&q=…&cursor=… | Admin only, reports that are pending, reviewing, resolved or dismissed |
| POST /admin/reports/:id/status | Admin only, moves a report on. Resolving or dismissing needs a reason. The other reports it covers are named in seen, each with the status it was shown with. If one has changed since, nothing is closed and it returns 409 |
| POST /admin/stories/:id/writer | Admin only, tells who wrote an anonymous story. Needs a reason and is recorded without the writer’s name |
| GET /admin/shareable?state=…&cursor=… | Admin only, stories whose writers allowed sharing, or stopped allowing it, with the credit to use |
| GET /admin/history?q=…&cursor=… | Admin only, every moderation action with its reason and what was true before |
| DELETE /admin/users/:id | Admin only, permanently deletes the account and its related content. Needs a reason |

Passwords use bcrypt at cost 12 with an 8-character minimum and a 72-byte ceiling. Sessions use signed seven-day JWTs in HTTP-only SameSite=Lax cookies. Logout clears the browser cookie. A password reset revokes existing sessions. Otherwise a copied token can remain valid until expiry. Zod validates requests, Helmet sets API headers, and CORS plus an origin check restrict browser writes. The default limits are 30 authentication attempts and 12 post attempts per IP per 15 minutes.

Writers can correct a post for 30 minutes after publishing, from **Edit** in the post’s ⋯ menu. The server checks the time and accepts only typed changes: the edit needs about as many typed characters as it adds to the old text. Dictation is not offered while editing. The new keys are added to the stored log and the post is scored again with the current rule. An edit never touches the unpublished draft. If the post was changed in another tab or device since editing began, nothing is overwritten: the editor shows the saved version beside the writer's own text.

Each page sends the ID of the member it was opened for in the X-Scarr-Member header. After switching accounts in another tab, the API refuses its changes and its private pages with 409, and the writer keeps the draft and asks for the right account.

After trimming outer whitespace, the body must have 80–5,000 Unicode code points. The writer holds up to 5,000 code points including spaces. Text is rendered as plain text. There are no embeds. Drafts and their timing data are kept per user in localStorage and in the member’s account until they are published or discarded. Tabs share one draft and follow each other's edits. Each draft carries a revision clock (client/app/write/shared-draft.ts), so an older copy never replaces newer words. If two tabs change the text at the same time, both versions are kept and the writer chooses. Publishing clears only the revision that was published, and the same draft and text always use the same submission ID. Unsent comments and replies are kept in sessionStorage for that tab, per member, until they are sent or cancelled. They are readable on the device, including after logout. Avoid shared devices for sensitive drafts. Soft deletion removes a story from public queries and averages. It leaves its body, likes and event log in PostgreSQL.

### The score is a signal, never proof

The client records up to 20,000 pairs of elapsed milliseconds and type. The log never contains letters. The submitted body is stored separately. Types are c for a normal character, s for . ! ?, b for backward deletion, d for forward deletion, n for newline, p for blocked insertion, f for focus loss and g for return. The server stores the raw log, the subscores and the total, and ignores client scores. The API returns only the total, and only to its author. Logs and subscores never leave it. Typing patterns can still be sensitive.

`server/src/scoring.ts` contains the calculation. Entries less than 8 ms apart, such as a swiped word, a suggestion or a composed letter, count as one action. Gaps are limited to 5 seconds. Fewer than 50 actions are too few to judge.

| Part | Counts for | Calculation |
| --- | ---: | --- |
| Rhythm | half | Standard deviation divided by mean gap. Zero through 0.2, full at 0.6. |
| Stopping to think | half | The better of two signs: longer pauses after sentences, or long pauses anywhere, about one per 150 characters. A story of a sentence or two is judged by rhythm alone when that is higher. |
| Rework | up to a tenth of what is missing | Separate places that were reworked, however much was deleted in each. It can only add, so fluent writers lose nothing and typing junk to delete it gains next to nothing. |
| Deductions | | 5 per refused paste up to 15, 5 per burst of over 40 actions within three seconds of coming back to the page up to 15, and up to 60 for a pace no hand can reach. |

Typing speed does not count, slow or fast. The result is 0–100 and shown out of 5, **only to the writer**: the API sends other people how a story was made and never the number. When there is too little to judge, the writer sees “not enough to score yet” and the API returns null. `score_version` records the rule used. Stories keep the score they were published with. Timing cannot show who wrote a text or whether AI was used.

### Mic and paste limits

Use **dictate** to append speech in the selected language and **stop** to review it. The Web Speech API is browser-dependent and may send audio to the browser vendor's service. Scarr does not upload, publish or store audio. If unsupported or permission is denied, typing still works. A post says **written by hand**, **spoken aloud** or **written & spoken** before its score. A draft counts as spoken once speech is added, until all of its text is deleted. Speech adds no artificial typing events. This score is not the percentage of words typed.

While you speak, the writer records pairs of silence in milliseconds and the number of words that followed, never the words or audio. `client/app/write/voice.ts` uses those silences to add commas, full stops and capitals, because the speech service returns plain words. A pause after a word like “the” or “because” is treated as thinking and does not end the sentence. In English you can also say “comma”, “full stop”, “question mark”, “new line” or “new paragraph”. If the browser stops listening after a silence, dictation starts again by itself until you choose **stop** or say nothing for a minute. The writer turns on the browser's spelling check. Words the service misheard still need correcting by hand.

`server/src/voice.ts` scores the spoken part from pauses to think (50%), speaking rhythm (35%) and a possible speaking pace (15%). Filler and repeated words can only add. Fewer than 12 recorded words are too few to judge. A post that is both typed and spoken is judged in two parts, counted by their share of the text. 

Posts and comments must be typed. Posts can also be dictated. The writer prevents Ctrl/Cmd+V, Shift+Insert, paste events including context-menu paste, dropped text and detectable beforeinput replacements. Choosing a correction of up to three words from the browser's spelling menu is allowed. It also checks the resulting input when beforeinput was not cancelable. A single insertion of more than 50 characters is refused whatever the browser calls it, because clipboard suggestions, extensions and writing assistants can look like typing. While a phone keyboard is composing, only the text it adds counts, so it can punctuate a spoken phrase. Comments, replies, the headline and About follow the same rule, checked only in the browser. The API refuses a post without voice when its log has fewer typed characters than the text. Nothing can stop someone retyping text from another screen. Mobile keyboards, IMEs, voice typing, accessibility tools and autofill may look like normal typing or a paste. A legitimate correction may be blocked. Direct API clients can fabricate both the timing log and voice flag. Never use this heuristic alone to penalize a writer.

### Opening animation

A visit that begins on the front page plays a two-second animation from `client/app/intro.tsx`. A link to a story or a writer opens at once. The animation is skipped later in the same tab, after a click, and for anyone whose device asks for reduced motion.

### Implementation references

[Next.js App Router](https://nextjs.org/docs/app/getting-started/layouts-and-pages) · [Next.js cookies](https://nextjs.org/docs/app/api-reference/functions/cookies) · [MDN beforeinput](https://developer.mozilla.org/en-US/docs/Web/API/Element/beforeinput_event) · [MDN speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [PostgreSQL indexing](https://www.postgresql.org/docs/current/indexes-ordering.html) · [node-postgres queries](https://node-postgres.com/features/queries)

## Profiles, social connections and comments

**Edit profile** saves only what was changed. If the same field was changed in another tab, it shows the newer value first. It updates your public name, photo, cover image or colour, headline, About, pronouns, location and website. Work, education, up to six writing topics, five languages and four additional links are optional. All of these details are public when provided. Names may repeat and contain spaces. Usernames are unique, stored lowercase and contain 3–24 ASCII letters, digits or underscores. A username is chosen once and cannot be changed, so profile links keep working. Follows, posts and appreciations are tied to the account ID. Migration 005 prompts accounts matching the old reader_ plus 12 hexadecimal digits pattern to confirm their own names. Other existing accounts can set a name in the editor.

### Experience tags and search

Tags are optional. A writer can choose one topic, such as Technical, Financial or Relationships, and then one detail that goes with it, such as Interview or Strategy. Posts from before this keep the tags they have. Hover over a chosen tag to remove it before publishing. On touch screens the cross is always visible. A tag on a post opens similar posts. The list lives in `server/src/tags.ts` and `client/app/tags.ts`. Change both. Removing a tag that posts already use hides it on those posts. Posts from before migration 009 have no tag.

**Kind of experience** is a separate, optional choice: Failure, Achievement, Experiment, Realisation, Unexpected or Memory. It can be changed while a post can be edited. Older posts have none.

The search box finds stories by their words, tags and kind, or people by name. Results follow the typing after a short pause. A trigram index (`posts_words`) keeps it fast. If the database does not offer `pg_trgm`, search still works and only gets slower. Searches are not stored.

### “I’ve been there” and connected stories

Readers can say they have been through the same thing. Everyone sees the total. Nobody, including the writer, is told who it was. Afterwards a small invitation offers to write about it. A story written that way links to the first one, which lists it under **Related experiences**. The link is saved only when the story is published, can be removed before that, and does not change later. If either story goes away, the other stays.

### Drafts

Drafts are saved in the browser and, about a second after the last change, to the member’s account. Only their owner can read them. When two versions are combined, permission to share stays only with the text it was given for, and a text that was going to be anonymous stays so, also while it is set aside. Every tick of the box is counted, and unticking it undoes only the ticks that page had heard of, only for the text on screen. So a tick made in another tab or on another device never disappears by itself, whatever order the changes arrive in and whatever the clocks say. The box can tick itself again when such a tick arrives later. Words added to a draft that was published anonymously elsewhere stay anonymous too, until the writer unticks the box. The browser and the account remember the ticks of a story apart from its texts, because one version may be published or discarded while another goes on elsewhere. The API refuses to publish a story with a name while it knows of a tick that the page has not taken back. Discarding a draft leaves versions alone that the page never held, and publishing one version names the ones left over, by a fingerprint of their text, so other tabs and devices keep them. A box ticked on an empty page stays ticked when another draft ends, unless the page that published or discarded that draft already knew of the tick. Then the next draft starts unticked. Discarding without a connection is kept in the browser and told to the account later. The account remembers which drafts have ended, without their words, so a device that was offline cannot bring one back. `shared-draft.ts` keeps several tabs in step and `remote-draft.ts` several devices. When two change the same draft at once, both versions are kept. Deleted text and the questions shown on the empty page are never sent.

### Anonymous stories

**Post anonymously**, above the publish button, hides the writer’s name. Everyone else sees “Anonymous”, and the writer’s own comments on that story say “Anonymous · Author”. Only the writer finds the story on their profile, under **Anonymous**. The choice is final in both directions: the API never changes it after publishing.

The API, not the page, leaves out the name. `byline()` and `veiled()` in `server/src/anonymous.ts` are used by every query that returns a story or a comment. Use them in new queries too. The author gets `is_mine`, nobody gets the account’s ID. Blocks do not hide anonymous stories, because a story that vanishes after blocking someone would tell who wrote it. The writer still gets no notifications from people they blocked.

Administrators see “Anonymous” as well. **See who wrote it** asks for a reason and is kept in the history. This is not absolute anonymity: the database knows the writer, and the words themselves can give someone away.

Migration 017 adds this. After an anonymous story exists, do not go back to an older release: it would show the name.

### Sharing permission

**Let Scarr share this story** is off unless the writer ticks it. It covers posting the story, or part of it, on Scarr’s own pages in other apps. Only the writer and administrators see the choice, and the writer can change it at any time. **admin → Shareable** lists these stories with the credit to use, which is always “Anonymous” for an anonymous one. If the wording changes in meaning, raise `shareTerms` in `server/src/sharing.ts`, and decide then whether writers who agreed to older wording must be asked again. Today every permission counts, whichever version it was given for. Correcting a story in its first 30 minutes keeps the permission.

### Notifications

The bell in the header counts new likes, comments, replies and followers since you last opened it. Likes are grouped by post. Settings has a switch for each kind, and replies share the one for comments. Nothing is emailed, and appreciations stay anonymous. Notifications are read from the likes, comments and follows themselves, so undoing one removes it. Blocked members never appear by name. An anonymous story connected to yours is still announced, without a name, because its silence would tell who wrote it. Activity from before migration 010 counts as seen. The count refreshes on each page, when the tab returns and once a minute.

Endpoints: GET /me/notifications?cursor=…, GET /me/notifications/unread and POST /me/notifications/seen.

### Safety and your data

**Report** and **Block** are in the ⋯ menu of a profile, and **Report** is in the menu of every story and on comments. Blocking works both ways while signed in: neither member sees what the other posts under their name, neither can reply, react or follow, and follows between them end. Anonymous stories stay visible. Whoever blocked can still open an empty profile to unblock. Totals, such as likes and followers, count everyone. Public posts stay readable to signed-out visitors. Administrators cannot block or be blocked.

Administrators work through reports under **admin**: pending, under review, resolved and dismissed. They can hide and restore stories, delete stories and comments, and suspend, restore or delete accounts. Each action asks for a reason and is kept in the history with who did it, when and what was true before. Reports never remove anything by themselves.

**Settings** also lists blocked accounts, downloads a member's data as JSON and deletes their own account after they type their username, confirm with their password or, for Google accounts, a code sent by email, and tick a box. They choose between 30 days and right now. With 30 days, the member is signed out and everything they wrote is hidden at once. Signing in before then offers **Keep my account**, which brings it all back. After that moment it can’t be kept any more. The API removes accounts whose time is up when it starts, once an hour and when someone tries to sign in to one. Deleting is permanent. The download leaves out password hashes, Google identifiers, typing logs, also those of drafts, and reports made by others.

Endpoints: POST and DELETE /accounts/:id/block, GET /me/blocks, POST /reports, GET /me/export, POST /me/delete/code and DELETE /me.

### Search engines

**One address.** `CLIENT_ORIGIN` decides every public link. A public site does not start with a missing, local, plain HTTP or longer address. Pages asked for at `www` or at the platform's own address on Render move to it with a permanent redirect. Requests to `/api`, health checks and anything but reading are left alone. Render's trial copies of a pull request tell search engines to stay away.

**What is listed.** The front page, stories, writers with at least one story under their name, the archive at /stories, /how-it-works and approved subject and policy pages. The API decides it in one place, `server/src/discovery.ts`, and pages, lists, facts for search engines and the sitemap all follow it. Searches, filters, sorted feeds, the editor and notifications say `noindex`. They are not blocked in robots.txt, because a search engine has to open a page to read that. Hidden, deleted and closed pages answer 404. If the API cannot be reached, pages answer with an error and the sitemap with 503, never with an empty list.

**Sitemap.** /sitemap.xml is an index. It points to one file for fixed pages and to files of at most 10,000 stories or writers. It has no change dates, because Scarr does not store when a story was last corrected. Every story and account gets a permanent number when it is made, and each file covers a fixed range of 10,000 numbers. Deleting something leaves a gap and never moves anything else. A file with nothing left in it answers 404 and is no longer listed. File numbers run from 1 to 50,000. The index may name 50,000 files in all, with the one for fixed pages, so there is room for 499,990,000 stories and accounts ever made. Past that, or if a file grew over 50 MB, the sitemap answers 503 and says so in the log instead of leaving pages out. A second index would then be needed, named beside the first in robots.txt.

**Anonymous stories** are public and listed. Their pages name nobody, carry no facts about an author and use the general share picture. A profile never hints that its owner has written anonymously.

**Subject pages** are written by hand in `client/app/topic-pages.ts`. One appears only after you add it to `SCARR_TOPICS` and while it has at least eight stories by three writers. Read its stories first and look at it again every month. Money and health have no page, because experiences there are easily read as advice.

**Repeated words and links.** The Review tab for administrators lists stories, introductions and links that several members share. Nothing is hidden automatically. "Looks fine" takes an item off the list until it changes.

**Counting visits** is off. `SCARR_MEASURE=on` stores daily totals for each kind of page: opened, read, where a visit began and whether it went on to a second story, and how fast pages were. It never sends an address, a story, a search or an account, and skips visitors whose browser asks not to be tracked. A page is counted once what it is supposed to show is there, so missing, failed, hidden and blocked pages are not. Neither are pages that search engines are not offered, such as searches and profiles without a story under their name, and a visit that begins on one is left out. Check the matching sentence on the privacy page before turning it on.

A visit belongs to one tab. It begins when a page is opened from outside Scarr and ends when the tab closes, after half an hour without opening a page or coming back to the tab, or after a day. Refreshing and going back continue it. The tab's own storage remembers where it began and which stories were opened, and that is never sent. The share in the Reading tab is **visits from a search engine that began on a story and opened a second, different one, divided by all visits from a search engine that began on a story**. Adverts are counted apart when their links carry the usual marks. Stories opened in another tab are not seen, so the real share can be a little higher. A share is only shown when at least five visits went on and five did not. Totals below five are hidden. What was counted before this existed is listed separately and has no share.

Totals are deleted once they are more than 400 days old, by the calendar day in UTC: on day 400 a total is still there, on day 401 it goes. The API does this when it starts and once for every new day, also while counting is off, and tries again within ten minutes if the database can't be reached. Several copies of the API take turns. Nothing can run while a hosting plan has put the site to sleep, so old totals then go as soon as it wakes. If they have to go on the day itself, let any scheduler open the front page once a day.

Endpoints: GET /stories, GET /topics, GET /public-pages, POST /measure, and for administrators GET /admin/review, POST /admin/review/:kind/:id and GET /admin/reading.

### Privacy, terms and guidelines

The pages at /privacy, /terms and /guidelines are **drafts for review**. `start.mjs` shows them on your own computer. A public site answers 404 and shows no links to them until `SCARR_POLICIES=approved` is set there. Before that, replace every “To decide” note in `client/app/policy-text.tsx` and have the text checked.

**Settings & privacy** shows the signed-in member's email and sign-in methods. Birth date is optional and private. Sharing a birthday reveals only the day and month. Members can select a home feed and sign out of all devices.

**Posts** shows up to three pinned posts first, then recent posts. Open your profile's Posts section to pin or unpin a story. Most liked ranks posts by likes. Search filters the selected section. Replies is visible only to the author unless they enable it in Settings. Individual comments remain public on the original posts. On your own profile the tab opens on **Replies to you**, which only you see, with **Your comments** beside it.

**Snapshot** on your own profile draws a picture with your name, username, profile link, appreciations, followers and posts. You can share or download it. A picture cannot hold a working link, so profile links also have a preview image at /u/:username/opengraph-image for sites such as LinkedIn. Its address comes from CLIENT_ORIGIN.

**Saved** lists your bookmarks in the order you saved them. **Insights** shows your published word count, post count, likes and comments received, plus daily publishing activity over 28 UTC days. Both sections are private. Deleted content is excluded.

**Appreciate** gives one reversible appreciation per account pair. Self-appreciation is blocked. Profiles expose received totals and the viewer's own button state. There is no outgoing list or total. For you orders posts by creation time plus a 12-hour head start for followed writers and your own posts. Each writer also receives a boost of 6 hours times the natural log of one plus their appreciation count, capped at 24 hours. The boost changes ordering only.

The design draws on [LinkedIn's introduction section](https://www.linkedin.com/help/linkedin/answer/a547248), [X's distinction between handles and names](https://help.x.com/en/managing-your-account/change-x-handle), [profile customisation](https://help.x.com/en/managing-your-account/how-to-customize-your-profile) and [separate recommendation and following feeds](https://help.x.com/en/using-x/x-timeline). Scarr uses its own ranking rules.

Member endpoints include PATCH /me/profile, GET or PATCH /me/settings, POST /auth/logout-all and POST or DELETE /accounts/:id/appreciation. Public photos are served at GET /avatars/:id/:version. The editor crops and re-encodes portraits as 320px square JPEGs and covers as 1440 × 288 JPEGs before upload. Public covers use GET /covers/:id/:version. Migration 006 adds the writer fields, pins and bookmarks. Uses POST or DELETE /posts/:id/pin and /posts/:id/bookmark, GET /accounts/:id/replies, GET /me/bookmarks and GET /me/insights.

The writer tools draw on [Medium's story pins](https://help.medium.com/hc/en-us/articles/115004747067-Your-profile-page), [LinkedIn's Featured and Activity sections](https://www.linkedin.com/help/linkedin/answer/a552452/featured-section-on-your-profile-faqs), [Reddit profile controls](https://support.reddithelp.com/hc/en-us/articles/360043471231-How-do-I-update-my-profile-settings) and [X bookmarks](https://help.x.com/en/using-x/bookmarks).

The desktop sidebar and mobile My profile control use the signed-in account summary. Click a username to open a public profile. Follower counts open paginated public lists. The active account can follow and unfollow other writers. Recent writers are selected from visible posts.

Comments are public plain text, 1–1,000 Unicode code points. Open comments to read them or sign in to write one. A sign-in started here returns to that post and focuses the comment box. A follow started as a guest finishes after sign-in. **Reply** answers a comment. Replies sit under the comment that started the conversation, and a deleted comment with replies leaves a placeholder. A writer can delete their own comments. An administrator can delete any comment. Deleting a post hides its thread. Comment text has no typing score.

A link ending in #comment-ID opens the conversation around that comment. Earlier and later replies load from there. GET /posts/:id/comments takes focus=ID, and the replies endpoint takes cursor for later or before for earlier ones.

PATCH /me/settings changes only the fields it receives. POST /reports returns 204 for a new report, or 200 with the reason already on file while the member's first one is open.

Shared post links show how the story begins. /robots.txt and the sitemaps are made for each request from `CLIENT_ORIGIN`.

Run migrations before starting the API. The Windows launcher runs them automatically.

Public reads include GET /writers, GET /users/:username/followers, GET /users/:username/following GET /posts/:id/comments and GET /posts/:id/comments/:comment/replies. Lists accept a cursor. Session-required writes use POST or DELETE /users/:username/follow, POST /posts/:id/comments with an optional reply_to, and DELETE /posts/:id/comments/:comment.

## Administrator access

Administrators are the addresses in the ADMIN_EMAILS setting, separated by commas. Restart Scarr after changing it. Without it there are no administrators. No accounts or passwords are created by deployment. Use the regular sign-up and sign-in controls with the primary address. There is no separate admin login page. An email code is required for each admin sign-in, by password or Google. Other members only need a code when they sign up. A session from before this change cannot grant access. Gmail aliases cannot register a separate account or sign in as an administrator.

Choose **admin** in the header, or **manage accounts** under My profile. The panel shows totals and lists every member with their email, join date and post count. Search by name, username or email.

- **Suspend** signs a member out and blocks sign-in until you choose **Restore**. Their posts stay up. Administrators cannot be suspended.
- **Delete** removes the account. The same control is on each profile.
- Open any post to delete it or any comment on it.

To delete an account, type the exact username to confirm permanent removal of the account, posts, comments, likes and follows. This also applies to your own account and the other administrator. Deletion allows a subsequent new registration. The **delete** control on a post hides it and its comments using the existing soft deletion policy.

## Passwords in Settings

Open **Profile → Settings & privacy**. Google-only members see **Create password**. Once the account has a password, however it was created, it shows **Change password**. To change an existing password, enter the current one first. Use Forgot password from the sign-in screen if you cannot remember it.

Both actions need matching new passwords and a six-digit code sent to the account email. The code expires in ten minutes and allows five incorrect attempts. Request a replacement after one minute. A successful save keeps Google connected, renews the current session and signs out other devices. Without email delivery, passwords stay unchanged.

Migration 007 adds the account and session version to these challenges. POST /me/password/code requires a session and a create or change mode. Change also requires current_password. POST /auth/verify accepts the password purpose, challenge_id, code, password and confirm_password. The server checks account ownership and the session version before saving.

## Google and email verification

Run the migrations before starting the updated API. The Desktop update runs them automatically. For manual setup add the following entries to the existing server/.env and restart Express. Keep the first line and database credentials intact.

| Variable | Value |
| --- | --- |
| GOOGLE_CLIENT_ID | Web application client ID from [Google Auth Platform](https://console.cloud.google.com/auth/clients) |
| RESEND_API_KEY | Server-side sending key from [Resend](https://resend.com/api-keys) |
| OTP_FROM | A plain sender address on a [verified sending domain](https://resend.com/domains), for example login@yourdomain.com |

For Google, set the app name to **Scarr** in Google Auth Platform under Branding. Configure branding and audience, including test users if applicable. Add http://localhost:3000 as an authorized JavaScript origin, plus the exact HTTPS origin for a deployed client. Use localhost in the browser. This uses the Google Identity Services popup with server verification of the ID token. No client secret or redirect endpoint is needed. If using a custom content security policy allow the Google Identity Services script, styles, frames and connections. Ensure popups are allowed.

For email, verify the sending domain with Resend. The default onboarding@resend.dev testing sender only delivers to your own Resend account address. Keep secrets out of client settings and source control. Without working email delivery, nobody can sign up and administrators cannot sign in. Existing members can still sign in. Set the same variables in the deployment environment.

- GET /auth/options returns public provider settings and a short-lived Google nonce. POST /auth/google checks the credential. For Google addresses outside Gmail or managed domains, linking an existing password profile also requires proof of mailbox ownership.
- POST /auth/signup accepts email, password, confirm_password and required username and display_name. It sends a code and creates nothing until POST /auth/verify succeeds. POST /auth/login accepts email and password, and returns a session without a code except for administrators. A failed sign-in returns 404 with code no_account when the address has no account, and 401 with code wrong_password otherwise, including for members who only use Google. Signing up with an address that has an account returns 409 with code account_exists. These answers let anyone check whether an address is registered, so they count towards the sign-in limit.
- A Google 202 response with needs_profile asks for a second POST /auth/google with the credential, username and display_name. That sends a code to the Google address, and the account is created once it is verified. Existing Google members sign in without a code. Linking Google to an existing password account on an address outside Gmail or a managed domain still asks for one code, once. A 202 response with challenge_id means email verification is pending. POST /auth/verify accepts challenge_id, purpose and a six-digit code. Include the matching passwords for signup and reset and both names for signup or a Google challenge with choose_name. Codes expire in ten minutes, allow five guesses and have a one-minute resend interval, with at most five codes an hour for each mailbox and purpose. Only the mailbox receives the code.
- POST /auth/forgot starts password recovery and also adds a first password for members who only use Google. It returns no_account for an unknown address. A successful reset revokes old sessions. Signed-in Google users can create their first password in Settings.
- Email keys ignore case and outer whitespace. Consumer Gmail and Googlemail addresses also ignore dots and plus tags. Other domains retain dots and tags. Migration 003 stops if old accounts conflict, so administrators can review ownership without automatically merging profiles. Back up your database before upgrades.
- On the first verified Google link to an account with an unverified password, that old password and its sessions are retired. The same user ID, posts and connections remain. Use Create password in Settings to add a verified password.

To test with DATABASE_URL pointing to a migrated disposable database named longhand_test, run `npm run build` then `node --test test/identity.test.mjs` in server. The test uses simulated email delivery and signed test Google tokens. It does not exercise external providers. Test both sign-in methods with your own mailbox after configuration.
