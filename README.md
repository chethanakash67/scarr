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

The platform sets `PORT` itself. `CLIENT_IP_HEADER` matters because sign-in and posting limits are counted per visitor. Without it, everyone behind the platform's proxy shares one limit. Name only a header that the platform always overwrites, because visitors can fake any other. Railway documents `X-Real-IP`. Check your platform's documentation for others.

Add the public address to the authorized JavaScript origins of the Google client. The online database starts empty: local accounts and posts are not copied, and administrators sign up there first.

## Checks

- From the root, `npm test` runs the scoring and input tests using Node's TypeScript stripping. No database or downloaded packages are required.
- In `server`, `npm run build` type-checks and compiles. With the API running against the same disposable longhand_test database, `npm run test:api` covers profiles, privacy, ranking, login, cookies, authorization, rejected input, score recomputation, pagination, likes, public responses and soft deletion. It cleans up only the test users and their rows.
- In `client`, `npm run typecheck` generates Next route types and checks TypeScript. `npm run build` creates the production build.
- With both apps running on the default ports against a disposable longhand_test database, run `npm install`, `npx playwright install chromium`, then `npm run test:browser` in the root. Run on a disposable development database. The browser tests create temporary accounts and posts and remove the test accounts at the end. The suite checks widths from 320 through 1440 px, saves screenshots in `test-results`, and exercises keyboard, paste, refresh, login and a simulated speech result. Check real microphone permissions and speech recognition on an HTTPS phone and desktop separately.
- On a physical phone use an HTTPS development hostname reachable by the device. Set `CLIENT_ORIGIN` to that exact URL. For a local HTTP check, open the computer's LAN address on a trusted network, for example http://192.168.1.5:3000. In development the site accepts its own addresses without changing `CLIENT_ORIGIN`. Google sign-in still needs localhost or HTTPS. Restart after joining a different network. Plain HTTP on a LAN IP may disable the mic and clipboard. Do not expose development servers publicly.

## How it works

The home feed loads eight posts at a time. Guests start on Latest. Members start on For you and can change this in Settings. Following shows only accounts the viewer follows. Latest is chronological and Most liked sorts by post likes. These rankings can change during pagination. The browser removes duplicates. Select a username to see posts and the rounded average of visible scores. Select a post for its permalink. Post and comment times are stored and returned by the API but not shown for now. Each post shows one score out of 5, such as **written by hand: 3.95 / 5**. How it was worked out stays on the server. Sign-in resumes the pending like or opens the writer.

| API | Access |
| --- | --- |
| POST /auth/signup, /auth/login, /auth/logout and GET /auth/me | Session management |
| GET /posts?cursor=…&sort=home, for-you, following, latest or top | Public, with viewer-specific like state |
| GET /posts/:id and GET /users/:username?cursor=… | Public |
| GET /posts?q=…&tag=technical | Public, combines with any sort. q also matches tag names. The website uses only the tag for now. A post matches if any of its tags does |
| GET /people?q=…&cursor=… | Public, members whose name or username matches |
| GET /me/replies?q=…&cursor=… | Signed in, replies to your comments |
| POST /posts | Signed in, sends body, keystroke_log and optional used_voice, voice_log and tags: one topic, alone or with one of its details. An optional submission_id (UUID) makes a retry return the first post instead of a second one. Returns the id and score |
| POST and DELETE /posts/:id/like | Signed in, idempotent |
| PATCH /posts/:id | Author only, for 30 minutes after publishing. Sends body, tags, the keystroke_log of this edit and the revision it started from. An older revision returns 409 with the saved version |
| GET /public-pages | Public, addresses of posts and writers for the sitemap |
| DELETE /posts/:id | Author or admin, sets deleted_at |
| GET /admin/summary | Admin only, totals for members, posts and comments |
| GET /admin/users?q=...&cursor=... | Admin only, searchable members with email, join date, post count and status |
| POST and DELETE /admin/users/:id/suspension | Admin only, blocks or restores sign-in |
| GET /admin/reports and POST /admin/reports/:id/close | Admin only, open reports and marking them handled. Closing also closes the other reports about the same thing up to the as_of time of the list |
| DELETE /admin/users/:id | Admin only, permanently deletes the account and its related content |

Passwords use bcrypt at cost 12 with an 8-character minimum and a 72-byte ceiling. Sessions use signed seven-day JWTs in HTTP-only SameSite=Lax cookies. Logout clears the browser cookie. A password reset revokes existing sessions. Otherwise a copied token can remain valid until expiry. Zod validates requests, Helmet sets API headers, and CORS plus an origin check restrict browser writes. The default limits are 30 authentication attempts and 12 post attempts per IP per 15 minutes.

Writers can correct a post for 30 minutes after publishing, from **edit** on the post. The server checks the time and accepts only typed changes: the edit needs about as many typed characters as it adds to the old text. Dictation is not offered while editing. The new keys are added to the stored log and the post is scored again. An edit never touches the unpublished draft. If the post was changed in another tab or device since editing began, nothing is overwritten: the editor shows the saved version beside the writer's own text.

Each page sends the ID of the member it was opened for in the X-Scarr-Member header. After switching accounts in another tab, the API refuses its changes with 409, and the writer keeps the draft and asks for the right account.

After trimming outer whitespace, the body must have 80–5,000 Unicode code points. The writer holds up to 5,000 code points including spaces. Text is rendered as plain text. There are no embeds. Drafts and their timing data persist per user in localStorage on this browser until publish or clearing site data. Tabs share one draft and follow each other's edits. Each draft carries a revision clock (client/app/write/shared-draft.ts), so an older copy never replaces newer words. If two tabs change the text at the same time, both versions are kept and the writer chooses. Publishing clears only the revision that was published, and the same draft and text always use the same submission ID. Unsent comments and replies are kept in sessionStorage for that tab, per member, until they are sent or cancelled. They are readable on the device, including after logout. Avoid shared devices for sensitive drafts. Soft deletion removes a story from public queries and averages. It leaves its body, likes and event log in PostgreSQL.

### The score is a signal, never proof

The client records up to 20,000 pairs of elapsed milliseconds and type. The log never contains letters. The submitted body is stored separately. Types are c for a normal character, s for . ! ?, b for backward deletion, d for forward deletion, n for newline, p for blocked insertion, f for focus loss and g for return. The server stores the raw log, the subscores and the total, and ignores client scores. The API returns only the total. Logs and subscores never leave it. Typing patterns can still be sensitive.

`server/src/scoring.ts` contains the pure calculation. Event intervals are clipped to 30–5,000 ms. The first key has no preceding rhythm gap. Non-key events contribute elapsed time without becoming keys. An original key gap over five seconds is excluded from active time before its clipped duration could disguise it.

| Component | Maximum | Calculation |
| --- | ---: | --- |
| Removed text | 40 | (characters written − characters published) / characters written. Typing “hello iam chethan” and publishing “hello iam” removes 8 of 17. Zero earns nothing, rising linearly to 40 at 10% and staying there. |
| Rhythm | 20 | Population standard deviation divided by mean key gap. Zero through 0.3, linear to 20 at 0.6. |
| Sentence pauses | 15 | Median key gap after a sentence ending divided by overall median key gap. Zero at or below 1 or without data, linear to 15 at 2. |
| Speed | 10 | (c/5) divided by active minutes. Linear up to 15 WPM, full through 110, linear down to zero at 150. |
| Session | 15 | Deduct 5 per blocked insertion, 5 for over 300 characters without a gap above two seconds, and 3 per focus return after a loss with over 40 inserted characters in three seconds. Floor at zero. |

The sum is clamped to 0–100, kept to two decimals and divided by 20 to show it out of 5. After migrations, `server/src/score.ts` scores posts from an older rule again using their saved logs. Dictated words count as written, estimated from the average word length in the post. Zero rhythm points for CV 0.2–0.3 and the ramp below 15 WPM fill unspecified ranges. When there are no normal character events, all components are zero. Automated typing scripts can fake event logs and the score. A high number cannot establish authorship or factual accuracy.

### Mic and paste limits

Use **dictate** to append speech in the selected language and **stop** to review it. The Web Speech API is browser-dependent and may send audio to the browser vendor's service. Scarr does not upload, publish or store audio. If unsupported or permission is denied, typing still works. A post says **written by hand**, **spoken aloud** or **written & spoken** before its score. A draft counts as spoken once speech is added, until all of its text is deleted. Speech adds no artificial typing events. This score is not the percentage of words typed.

While you speak, the writer records pairs of silence in milliseconds and the number of words that followed, never the words or audio. `client/app/write/voice.ts` uses those silences to add commas, full stops and capitals, because the speech service returns plain words. A pause after a word like “the” or “because” is treated as thinking and does not end the sentence. In English you can also say “comma”, “full stop”, “question mark”, “new line” or “new paragraph”. If the browser stops listening after a silence, dictation starts again by itself until you choose **stop** or say nothing for a minute. The writer turns on the browser's spelling check. Words the service misheard still need correcting by hand.

`server/src/voice.ts` scores the spoken part out of 100: pauses to think 40, filler and repeated words 20, speaking rhythm 25 and speaking pace 15. A post that is both typed and spoken blends both scores by their share of the text. Voice posts from before migration 011 have no pauses saved, so only their typed part counts.

Posts and comments must be typed. Posts can also be dictated. The writer prevents Ctrl/Cmd+V, Shift+Insert, paste events including context-menu paste, dropped text and detectable beforeinput replacements. Choosing a correction of up to three words from the browser's spelling menu is allowed. It also checks the resulting input when beforeinput was not cancelable. A single insertion of more than 50 characters is refused whatever the browser calls it, because clipboard suggestions, extensions and writing assistants can look like typing. While a phone keyboard is composing, only the text it adds counts, so it can punctuate a spoken phrase. Comments, replies, the headline and About follow the same rule, checked only in the browser. The API refuses a post without voice when its log has fewer typed characters than the text. Nothing can stop someone retyping text from another screen. Mobile keyboards, IMEs, voice typing, accessibility tools and autofill may look like normal typing or a paste. A legitimate correction may be blocked. Direct API clients can fabricate both the timing log and voice flag. Never use this heuristic alone to penalize a writer.

### Opening animation

The first page of a visit plays a two-second animation from `client/app/intro.tsx`. It is skipped later in the same tab, after a click, and for anyone whose device asks for reduced motion.

### Implementation references

[Next.js App Router](https://nextjs.org/docs/app/getting-started/layouts-and-pages) · [Next.js cookies](https://nextjs.org/docs/app/api-reference/functions/cookies) · [MDN beforeinput](https://developer.mozilla.org/en-US/docs/Web/API/Element/beforeinput_event) · [MDN speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [PostgreSQL indexing](https://www.postgresql.org/docs/current/indexes-ordering.html) · [node-postgres queries](https://node-postgres.com/features/queries)

## Profiles, social connections and comments

**Edit profile** updates your public name, photo, cover image or colour, headline, About, pronouns, location and website. Work, education, up to six writing topics, five languages and four additional links are optional. All of these details are public when provided. Names may repeat and contain spaces. Usernames are unique, stored lowercase and contain 3–24 ASCII letters, digits or underscores. A username is chosen once and cannot be changed, so profile links keep working. Follows, posts and appreciations are tied to the account ID. Migration 005 prompts accounts matching the old reader_ plus 12 hexadecimal digits pattern to confirm their own names. Other existing accounts can set a name in the editor.

### Experience tags and search

Tags are optional. A writer can choose one topic, such as Technical, Financial or Relationships, and then one detail that goes with it, such as Interview or Strategy. Posts from before this keep the tags they have. Hover over a chosen tag to remove it before publishing. On touch screens the cross is always visible. A tag on a post opens similar posts. The search box in the feed finds members by name or username. Searching post text is still available in the API. The list lives in `server/src/tags.ts` and `client/app/tags.ts`. Change both. Removing a tag that posts already use hides it on those posts. Posts from before migration 009 have no tag.

### Notifications

The bell in the header counts new likes, comments, replies and followers since you last opened it. Likes are grouped by post. Settings has a switch for each kind, and replies share the one for comments. Nothing is emailed, and appreciations stay anonymous. Notifications are read from the likes, comments and follows themselves, so undoing one removes it, and blocked members never appear. Activity from before migration 010 counts as seen. The count refreshes on each page, when the tab returns and once a minute.

Endpoints: GET /me/notifications?cursor=…, GET /me/notifications/unread and POST /me/notifications/seen.

### Safety and your data

**Block** and **Report** are on each profile. Posts and comments can be reported too. Blocking works both ways while signed in: neither member sees the other's posts, comments or profile, and follows between them end. Public posts stay readable to signed-out visitors. Administrators cannot block or be blocked. Reports appear in the admin panel until they are handled or the content is removed.

**Settings** also lists blocked accounts, downloads a member's data as JSON and deletes their own account after they type their username and password, if they have one. Deletion is immediate and permanent. The download leaves out password hashes, Google identifiers, typing logs and reports made by others.

Endpoints: POST and DELETE /accounts/:id/block, GET /me/blocks, POST /reports, GET /me/export and DELETE /me.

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

Shared post links show how the story begins. /robots.txt and /sitemap.xml are made for each request from `CLIENT_ORIGIN` and list public posts and their writers, without dates.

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
