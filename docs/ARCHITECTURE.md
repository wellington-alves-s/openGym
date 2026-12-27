# How openGym fits together

A map of the code for people about to change it. For running an instance, read
[SELF_HOSTING.md](SELF_HOSTING.md); for the phone apps, [MOBILE.md](MOBILE.md) and
[APP_STORES.md](APP_STORES.md).

## The big picture

One React app runs everywhere: in a browser against your server, inside the Android and iPhone
apps (Capacitor), and as the browser-only demo. The server is small on purpose: plain `node:http`,
JSON files on disk, passkeys for sign-in.

```mermaid
flowchart LR
  subgraph Devices
    B[Browser / PWA]
    A[Android app<br/>APK or Google Play]
    I[iPhone app]
    W[Apple Watch]
    WG[Widgets and<br/>Live Activity]
  end

  subgraph Server["Your server (docker compose)"]
    N["web: nginx<br/>app files, 180 px media"]
    API["api: node:http<br/>server.js"]
    D[("./data<br/>db.json, state-&lt;user&gt;.json,<br/>uploads/, audit.log")]
  end

  B -- HTTPS, cookie --> N
  A -- HTTPS, bearer token --> N
  I -- HTTPS, bearer token --> N
  N -- /api --> API
  API --> D
  W <-- WatchConnectivity --> I
  I -- App Group snapshot --> WG

  MCP["mcp/ (optional)<br/>stdio, reads data, logs via API"] -.reads.-> D
  AI["AI provider<br/>(optional Coach)"]
  API -.Coach jobs.-> AI
  I -.on-device Coach.-> AI
  A -.on-device Coach.-> AI
```

The phone apps also work with no server at all. Then the phone is the account and the state lives
in a file in the app's private storage (MOBILE.md explains the modes).

## The repository

| Path | What lives there |
|---|---|
| `frontend/src/` | The app. `App.jsx` routes to `views/` (one file per screen), `sheets.jsx` holds the bottom sheets, `components/` the shared UI, `store/` the two Zustand stores, `lib/` the logic |
| `frontend/src/lib/` | Pure helpers, each with a `*.test.js` beside it: progression, 1RM, recovery, sync merge, imports, media, the native bridges |
| `frontend/src/locales/` | One pack per language. The key is the English text, English itself has no pack |
| `frontend/src/{instr,exercise-names,exercise-desc}/`, `lib/exercises-data.js` | Generated from `catalogue/` by `scripts/catalogue/build.mjs`. Don't edit by hand |
| `frontend/android/`, `frontend/ios/` | The Capacitor shells and the native plugins (rest alarm, Health Connect, Apple Health, watch, widgets, animation packs) |
| `api/` | `server.js` (routes, sessions, storage), plus small modules split out so they can be tested alone: `media.js`, `sync-stamps.js`, `queue.js`, `nudge.js`, `rate-limit.js`, `durable.js`, `password.js`, `passkeys-store.js`, `device-link.js` |
| `api/coach/` | The optional AI Coach. `core/` has no server state and is shared with the phone apps |
| `web/` | The nginx image: builds the frontend, adds `catalogue/media`, proxies `/api` |
| `catalogue/` | The exercise database: one JSON per exercise, translations, the licensed 180 px media |
| `mcp/` | Optional MCP server for AI clients: reads the data folder, `log_workout` saves through the API |
| `scripts/` | Build and release helpers, see [scripts/README.md](../scripts/README.md) |
| `website/` | opengym.ch, plain HTML |
| `helm/`, `kubernetes/`, `contrib/nix/` | Other ways to deploy |

## Frontend

```mermaid
flowchart TB
  V["views/ and sheets.jsx<br/>(screens and bottom sheets)"] --> S["store/useStore.js<br/>persisted state S"]
  V --> U["store/useUI.js<br/>modals, toasts, timers"]
  V --> L["lib/ (pure logic)"]
  S --> L
  S -- "debounced push, pull, merge" --> API["lib/api.js<br/>the only fetch wrapper"]
  S -- "file mirror" --> M["lib/mobile.js<br/>Capacitor Filesystem"]
  L -. "native bridges" .-> P["Capacitor plugins<br/>android/ and ios/"]
```

- **State.** `useStore.js` holds everything a profile owns (`S`): routines, workouts, weigh-ins,
  settings. It is saved to `localStorage`, mirrored to a file on the phones (WebView storage can be
  evicted), and pushed to the server when signed in. `useUI.js` is everything that should not
  survive a reload.
- **Activities.** `/stats`, `/history` and `/body` are three tabs (`components/ActivityTabs.jsx`)
  of one tab bar entry. `views/Stats.jsx` opens with `components/ActivityOverview.jsx`: totals for
  the last 7, 14, 28 or 90 days against the same length before, the most trained regions and the
  exercise types, all from the pure `lib/activity.js`. Below them, a short list of the exercises
  trained last opens the exercise sheet. `views/History.jsx` shows one month at a time:
  `components/MonthCalendar.jsx` (shared with the calendar sheet) over that month's workouts and
  day notes.
- **Exercise sheet.** `components/ExerciseSheet.jsx` shows one exercise in three tabs: Statistics
  (`components/ExerciseStats.jsx`), Instructions and History. The charts and records come from the
  pure `lib/exercise-progress.js`, which takes most charts and the records from the same session
  list as the History tab (`lib/exercise-history.js`), so the numbers agree everywhere.
- **Muscle map.** `components/MuscleExplorer.jsx` is the one labelled map, with search and Cardio,
  behind the Exercises tab, Explore muscles and the exercise picker.
- **Body.** `views/Body.jsx` (`/body`) gathers progress photos, weight, measurements and a BMI card
  (`S.heightCm`). One Register sheet per date writes weight, measurements and a note through the
  pure `lib/body-checkin.js`, and files its photos with `fileProgressPhotos`
  (`views/ProgressPhotos.jsx`). Body notes live in `S.bodyNotes`, a map stamped per day, not in `dayNotes`,
  where a note would excuse a missed training day. Its Advanced tab (`views/BodyAdvanced.jsx`) only
  reads: skinfold and bone readings (fixed mm and cm) plus `S.sex` and `S.birthDate` go through the
  pure `lib/body-assessment.js`, which joins body fat (Jackson and Pollock, 18 to 61 years),
  body composition and the ideal weight range.
- **Logic in `lib/`.** Anything that decides what you lift next, or reads a logged session back, is
  a pure function with a test beside it. Views stay thin.
- **Platform switches.** `lib/mobile.js` (`MOBILE`), `lib/channel.js` (APK or store build) and the
  `VITE_DEMO` flag for the demo. Native code is only reached through Capacitor plugins.

## Sync

Each profile is one JSON document with a server revision. A device sends the revision it last
saw; if someone else wrote in between, the server answers 409 with the current document, and the
device merges and tries again.

```mermaid
sequenceDiagram
  participant P as Phone
  participant S as Server
  participant L as Laptop
  P->>S: PUT /api/data (baseRev 7)
  S-->>P: 200, rev 8
  L->>S: PUT /api/data (baseRev 7)
  S-->>L: 409 + document at rev 8
  L->>L: merge field by field (lib/sync-merge.js)
  L->>S: PUT /api/data (baseRev 8)
  S-->>L: 200, rev 9
```

Every change carries its own timestamp, down to one setting or one field of a routine, so the merge
keeps the newest edit of each and a deletion stays deleted. The server applies the same rules for
writers that don't stamp (older apps, API scripts) in `api/sync-stamps.js`.

## Code that exists twice on purpose

The API image only contains `api/`, so a few rules are hand-copied from the frontend instead of
imported. When you change one side, change the other in the same pull request:

| Frontend | Server | Held together by |
|---|---|---|
| `lib/sync-merge.js` | `api/sync-stamps.js` | `lib/sync-stamps-parity.test.js` runs both on the same cases |
| `lib/glyphs.js` | `api/coach/core/glyphs.js` | `lib/coach-parity.test.js` |
| `lib/nudge.js` | `api/nudge.js` | mirrored cases in `lib/nudge.test.js` and `api/test/nudge.test.js` |
| `lib/queue.js` | `api/queue.js` | mirrored cases in `lib/queue.test.js` and `api/test/queue.test.js` |
| `lib/billing.js` (`isOverdue`) | `api/billing.js` | each side has its own test |
| `lib/cashbook.js` (built-in category ids) | `api/cashbook.js` | nothing compares the two lists |

The last four have no test that compares the code itself, so a change on one side only is not
caught automatically.

The Coach goes the other way: `frontend/src/lib/coach-local.js` imports `api/coach/core/` directly,
so the phone apps run the same prompts and validation as the server. That is why the web image
copies `api/coach/core/` into its build stage.

## Server

`api/server.js` is a single `node:http` server. Routes are keys of one object
(`routes['GET /api/health']`), matched on method and path. Storage is two kinds of JSON file under
`DATA_DIR`: `db.json` for users, passkeys, invites and push subscriptions,
and one `state-<uid>.json` per profile. Every write goes to a temp file first and is renamed over
the old one (`durable.js`), so a crash never leaves half a file.

Sign-in is a passkey (`@simplewebauthn/server`), optionally a password, plus a signed session
cookie. Phones get the same signed session as a bearer token, made by pairing with a one-time code
(`device-link.js`). With `TRAINER_MODE=1` it also serves personal trainers and their students: trainer approval by the owner and single-use student invites (`trainer-routes.js`, `student-invite.js`). A trainer's plan for a student is one document with a draft and numbered versions (`rx.js`), each a program: a start date and phases, a month each. A trainer also keeps reusable models in `trainers/<id>/profile.json` (`trainer-store.js`). The student's app keeps the last downloaded program (`lib/prescription-cache.js`), picks the phase of today (`lib/program.js`) and applies it as read-only routines (`lib/prescription.js`, `lib/prescription-sync.js`), so the month turns without a network. The trainer edits a program or a model through one draft session (`lib/draft-session.js`). Every route is listed in `api/openapi.yaml`, and `openapi-routes.test.js` fails
when the two disagree.

A trainer can also follow a student, read only. `api/student-projection.js` builds the copy that
leaves the server field by field from allowlists, under the student's consent at the moment of the
call; every answer is `no-store`. The app keeps that copy in memory, one student at a time
(`lib/student-session.js`), and hands it to the ordinary Activities, History, Body and photo screens
as a `view` prop (`lib/student-view.js`), with which they show the student and write nothing. The
trainer's Home and list work out how regularly each student trains in the app
(`lib/engagement.js`, `lib/roster.js`) from days, plan calendars and recent messages. The trainer's
private notes on a student (`trainers/<id>/notes/`) go to no student or admin route; they outlive the
link, but not the student's account.

A trainer can also charge students. No money passes through the app: the server keeps plans and
invoices, the page shows a static Pix code built on the device (`lib/pix.js`), the payer says they
paid and the trainer confirms it. `api/billing.js` holds the pure rules (invoice states, billing
cycles, the block) and `billing-routes.js` the routes. Each trainer has `billing-settings.json` (Pix
key, time zone, days, plans) and one `billing/<studentId>.json` per student (subscription, block,
invoices); amounts are integer centavos, and only a missing file reads as empty
(`billing-store.js`). The engine (`billing-engine.js`) is the one way a student's file changes: each
route and an hourly check go through `update`, which is synchronous from read to write and issues
the invoices that are due, applies the block and sends the push notices. The block is optional per
student: once an invoice is overdue long enough, the plan version published at that moment is
frozen in the file and the student's plan routes serve it until the invoice is paid, cancelled or
reported as paid, so nothing they already have is taken away. `?pay=CODE` opens the payment page with or without a session
(`GET /api/pay/{code}` and `POST /api/pay/{code}/reported`); the code is kept out of the API's own
log lines and blanked in nginx's access log. The app keeps no financial data on the device. `data/` therefore holds financial
records and belongs in the backup.

A trainer and a student can also send each other PDFs and photos. `api/files.js` stores them, one
folder per student under `DATA_DIR/files/<studentId>/` with an `index.json`, and `file-routes.js`
holds the routes. The folder is the student's and never sits under the trainer, because deleting a
trainer's account removes the trainer's folder and the student must keep every file. One function,
`accessOf`, decides who is asking: the student sees and deletes everything, a trainer with an active
link sees what was exchanged with them and deletes what they sent. Uploads are streamed to disk, and
once the bytes are in `receive` asks `still()` whether the permission holds, with no `await` between
that and the index write. A file name never reaches the log, the audit, a notification or a URL. Both
sides use one screen (`components/FilesView.jsx`), which keeps the list in memory only. `data/`
therefore also holds exams and diet plans, unencrypted.

A trainer also has a cash book of their own, "My cash" beside the students in Finance.
`api/cashbook.js` and `cashbook-routes.js` keep the trainer's categories and entries in
`trainers/<id>/cashbook.json`. Paid invoices are not copied there: the app joins them to the entries
when it shows a month (`lib/cashbook.js`), and shows no income or balance when a student's billing
cannot be read. Nothing entered in it is audited, the admin dashboard has no view of it, and the app
keeps it in memory only.

A trainer can also write a student a diet plan. It is kept like the training plan but apart from it,
in `trainers/<id>/diet/<studentId>.json` (a draft and numbered versions), with the trainer's diet
models in `diet-models.json` and their own foods and household measures in `foods.json`, and only a
missing file reads as empty. `api/diet.js` checks shape and limits and `diet-routes.js` holds the
routes. Every item of a plan is a copy of the food (name, values, measure), so editing or deleting a
food changes no plan, and the server has no food table: the TACO table ships with the app
(`lib/taco-data.js`, its own chunk, imported when a food search opens; the web service worker
precaches it like every chunk), where the totals are worked
out too (`lib/diet.js`, `lib/foods.js`). A billing block freezes the diet version along with the
training one, in `block.frozenDiet`. The student's app keeps the published version only, in a local
cache per account that is not part of the synced document (`lib/diet-cache.js`,
`lib/diet-sync.js`), so it opens and prints without a network. Deleting a student's account removes
their diet plan from every trainer's folder.

## Exercise media

The animations are licensed from Gym visual and not covered by the AGPL (NOTICE.md). The licence
decides where each size may go, and the build follows it:

```mermaid
flowchart LR
  C["catalogue/media<br/>180 px stills + clips"] --> WEB["web image, demo, self-hosted"]
  C --> CI["CI builds (iOS simulator, tests)"]
  Q["private quality folders<br/>240 to 1080 px<br/>(release machine only)"] --> APK["APK: built in"]
  Q --> AAB["Google Play: built in + Play asset packs"]
  Q --> IPA["App Store: built in + Apple-hosted packs"]
```

Nothing larger than 180 px is ever committed, served by a server, or uploaded to CI. The store
packages are put together and signed on the release machine (`scripts/android/build-release.sh`,
`scripts/ios/finish-ipa.sh`).

## Native extras (iPhone)

- **Apple Watch** (`ios/App/Watch`, logic in the `WatchCore` Swift package with its own tests):
  the phone sends a snapshot of the running workout (`lib/watch-sync.js` →
  `WatchBridgePlugin.swift`), the watch runs the session on its own, and sends back small events
  ("set done") that the phone applies through the workout screen's own actions.
- **Widgets and the Live Activity** (`ios/App/OpenGymWidgets`): the page writes a small snapshot to
  the App Group (`lib/widgets.js` → `WidgetBridgePlugin.swift`), the widgets read it.
- **Animation packs** (`ios/App/AnimationPacksDownloader`, `AnimationPacksPlugin.swift`): the
  sharper animation sizes as Apple-hosted Background Assets.

## CI and releases

```mermaid
flowchart LR
  PR[Pull request] --> T["GitHub Actions<br/>test.yml, catalogue.yml, ios.yml"]
  T --> MAIN[main]
  MAIN --> MIR["mirror.yml"] --> GL["GitLab mirror CI<br/>tests, image checks, scans, SBOMs"]
  MAIN --> PG["pages.yml<br/>demo"]
  REL[Published release] --> DP["docker-publish.yml<br/>GHCR images"]
  RM["Release machine"] --> ART["APK, AAB, IPA<br/>signed locally"]
```

GitHub is the home of the project. GitLab is a fast-forward-only mirror. Release steps are in
[APP_STORES.md](APP_STORES.md) and the [changelog](../CHANGELOG.md) format is described at its top.
