# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.
For people, the same map with diagrams is [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What this is

openGym is a self-hosted gym and body-weight tracker. Two containers (`api` + `web`) plus a
`./data` folder the user owns: no third-party account, no telemetry. Passkey (WebAuthn) login,
installable as a PWA, and Capacitor apps for Android and iPhone (with an Apple Watch app and
widgets) that work on their own or synced to a server. License: AGPL-3.0-or-later; the exercise
media are licensed separately (NOTICE.md).

## Project layout

```
frontend/   React 19 + Vite app (src/views, src/components, src/store, src/lib, src/sheets.jsx).
            android/ + ios/ are the Capacitor shells (docs/MOBILE.md); ios/ also holds the watch
            app (Watch, WatchCore, WatchWidgets), the widgets and the animation-pack downloader.
api/        Backend: server.js (plain node:http) plus small testable modules beside it.
            coach/ is the optional AI coach; coach/core/ is shared with the phone apps.
            openapi.yaml documents every route.
web/        Multi-stage Dockerfile (builds frontend, adds catalogue/media, serves with nginx) and
            nginx.conf.template (serves the app, proxies /api).
catalogue/  The exercise database: exercises/<id>.json, i18n/, licensed 180 px media/.
mcp/        Optional stdio MCP server: reads DATA_DIR, and its one write tool (log_workout)
            saves through the api. Not in the Docker build.
scripts/    Build, CI and release helpers (scripts/README.md).
website/    opengym.ch, plain HTML/CSS/JS, deployed separately.
helm/, kubernetes/, contrib/nix/   Other ways to deploy.
docs/       Guides indexed in docs/README.md; docs/dev/ holds feature design notes.
```

## Commands

```bash
# Local stack (api + web, prebuilt or built from source)
cp .env.example .env
docker compose up -d --build

# Frontend dev server (hot reload), proxies /api to :3000
cd frontend && npm install && npm run dev

# Tests (Node 22, the version CI and the Dockerfiles use)
cd frontend && npm test                          # vitest run, the whole suite
cd frontend && npx vitest run src/lib/progression.test.js   # one file
cd frontend && npx vitest run -t "some test name"           # one test by name
cd api && npm test                               # node --test
cd mcp && npm test

# Checks CI runs besides the suites (run `npm ci` in the repo root once, for js-yaml)
cd frontend && node scripts/check-locales.mjs && node scripts/check-source-strings.mjs --strict
node scripts/catalogue/build.mjs --check
node scripts/build-coach-assets.mjs --check
node scripts/build-api-docs.mjs --check
node scripts/catalogue/validate.mjs && node scripts/catalogue/check-media.mjs
cd frontend && npm run test:fatigue-probe        # recovery model monotonicity probe
node scripts/ci/test-audit.mjs frontend/src frontend/scripts api/test mcp/test   # test-file hygiene

# Builds
cd frontend && npm run build
cd frontend && npm run build:mobile   # VITE_MOBILE build + 180 px media from catalogue/media + cap sync
```

`build:mobile` sets `VITE_MOBILE=1` inline, so on Windows run it from Git Bash, not PowerShell/cmd.
CI also compiles the Android shell (`./gradlew testSideloadDebugUnitTest assembleSideloadDebug` in
`frontend/android`).

There is no linter/formatter config and no TypeScript; match the existing style by hand.

GitHub (`github.com/DuarteSantos8/openGym`) is the home of the project; `.github/workflows/mirror.yml`
pushes `main` and `v*` tags to the GitLab mirror (fast-forward only, never push or merge there).
Pull requests are gated by `.github/workflows/test.yml`; `ios.yml` compiles the iPhone app on a Mac
runner. Release packages (APK, Play bundle, App Store IPA) are built and signed on the release
machine, never in CI (see "Exercise media" below and docs/APP_STORES.md).

## Architecture

### Frontend (`frontend/src`)

- **`store/useStore.js`**: a single Zustand store holding the client-side app state (`S`),
  persisted to `localStorage` (`gym_state_v1`) and debounce-pushed to the server when signed in
  (`pushState`, see `lib/api.js`). On the phones it is also mirrored to a file via `lib/mobile.js`
  (`nativeSave`), since WebView storage can be evicted. `store/useUI.js` holds ephemeral UI state
  (modals, active sheet, rest timer) separately from persisted data.
- **`lib/`**: pure, framework-free helpers, each paired with a same-directory `*.test.js`. The
  domain logic lives here, most importantly:
  - `progression.js`: the progression-rule engine (linear, Greyskull LP, double and triple
    progression, time-based). Rules implement a shared policy interface.
  - `onerm.js`: estimated 1RM from logged sets (several formulas).
  - `finish-workout.js`: reduces a completed session back into state (weights advance, PRs).
  - `recovery.js` / `recovery-view.js`: the fatigue and muscle-recovery model.
  - `workout-model.js`, `supersetFlow.js`: the in-session workout state machine.
  - `sync-merge.js`: the field-by-field merge behind the 409 retry (see "Sync" below).
  - `exercises.js` / `exercises-data.js`: the exercise library (5,632 catalogue exercises plus
    user-defined ones). `exercises-data.js`, `instr/`, `exercise-names/` and `exercise-desc/` are
    generated from `catalogue/` by `scripts/catalogue/build.mjs`; never edit them by hand.
  - `api.js`: the only place that talks to the backend (`fetch` wrapper, session flows).
  - Native bridges: `mobile.js` (the `MOBILE` flag, file persistence, notifications),
    `channel.js` (APK or store build), `watch-sync.js`, `widgets.js`, `health-sync.js`,
    `anim-quality.js` / `anim-packs.js` (animation sizes in the store apps).
  - CONTRIBUTING.md is explicit: **anything that decides what you lift next, or reads a logged
    session back, is a pure helper here with a unit test beside it.**
- **Activities (`/stats`, `/history`, `/body`)**: three peer screens under one tab bar entry,
  linked by `components/ActivityTabs.jsx` (a switch replaces the history entry, so none has a back
  arrow and `lib/back.js` treats each as a root). `views/Stats.jsx` is Activities: period totals,
  trained regions and exercise types (`components/ActivityOverview.jsx`; 7, 14, 28 or 90 days, 28
  to start, the picked one lasting the session), then the tiles, the muscle and effort cards and a
  short list of the five exercises trained last (`recentExercises`), with a search over every
  exercise trained; a tap opens the exercise sheet on its statistics. The overview's numbers are
  the pure `lib/activity.js`: a period is the calendar days ending today, counted by `workoutDay`,
  compared with the same length right before.
  `views/History.jsx` shows one month, the calendar and then that month's workouts and day notes
  (the picked month lasts the session). The calendar is `components/MonthCalendar.jsx`, the same one
  the calendar sheet (`calendarSheet`) opens. Body is described below. `S.heatmapMetric` is unused
  and stays in the state.
- **Guided Focus and set times**: the Focus layout docks a panel (`components/FocusDock.jsx`) with
  the timer line and the button that logs the set, in place of the floating timer bar
  (`useUI.focusDock`); its phases are pure (`lib/focus-phase.js`). The countdown before a set
  (`S.prepSec`, off by default) is the rest timer with kind `'prep'`: no notification or alarm, and
  its time is not counted as rest. `useUI.restOver` is a new object each time a countdown ends by
  itself or is skipped (never on `stopRest`): `store/focus-timing.js` banks the countdown's time in
  `S.active.timing` and leaves `timing.over`, from which `views/Workout.jsx` decides what follows. A
  hold starts by itself when the rest ends with `S.autoHold` on, or after its own prep from Start,
  and only on the set on screen. Set rows may carry `tPrep`, `tWork` (reps only, dropped over 300 s)
  and `tRest` in whole seconds (`lib/set-timing.js`), written when the set is ticked, cleared on
  untick and never copied to another set or workout. `S.active.timing` holds what is banked until
  that tick, when the set under way began (`workAt`) and which hold a countdown is for (`hold`);
  only a live session in Focus fills it, never a past workout or the editor.
- **Exercise sheet (`components/ExerciseSheet.jsx`)**: one sheet per exercise with the tabs
  Statistics (`components/ExerciseStats.jsx`), Instructions and History. `sheets.jsx` only opens it:
  `exerciseDetailSheet(ex, tab)` and `exerciseHistorySheet(exId, tab)`, `tab` being `'stats'`,
  `'howto'` or `'history'`. The numbers are pure: `lib/exercise-history.js` is the one session list
  and `lib/exercise-progress.js` takes most charts and the all-time records from it, and reads the
  current figure and the recent exercises by the same rules, always with the profile's 1RM formula.
  It opens over a workout and never leaves it. The exercise settings of an own routine open it with
  `{ overConfig: true }`, which hides what would drop the unsaved settings underneath (logging a
  past workout, and editing or deleting an own exercise) and keeps "Add to my plan" with a new
  routine from navigating to it.
- **Muscle map (`components/MuscleExplorer.jsx`)**: the one labelled map
  (`components/BodyMapLabeled.jsx`) with search, Cardio and filters, used by the Exercises tab,
  Explore muscles and the exercise picker (`onPick`).
- **Body measurements (`lib/measurements.js`, `views/Measurements.jsx`)**: one check-in per day.
  Built-in circumferences and legacy custom fields store cm and follow the profile's cm/in
  display. Custom definitions may specify `unit: 'cm' | 'in' | '%' | 'kg' | 'lb' | 'none'`; that
  display choice stays fixed when the profile switches kg/lb. Custom values store canonical cm, kg
  (to 0.001 kg so a tenth of a pound round-trips), percent (0 to 100) or a plain number. Each
  custom reading also carries its unit, preserving its meaning in backups without definitions.
  Once values exist, the unit selector permits cm/in or kg/lb conversions within the recorded
  type; a different type needs a new field. The body CSV names a custom column with its unit,
  "Muscle ratio (%)", and the importer reads those columns back (only from our own header).
  Measurements live in the Body screen (`views/Body.jsx`, `/body`; `/measurements` redirects to its
  tab), beside progress photos, weight and a BMI card from `S.heightCm` (cm, 50 to 260). One
  Register sheet per date (`components/BodyCheckinSheet.jsx`) writes weight, measurements and a
  note through the pure `lib/body-checkin.js`, and files its photos with `fileProgressPhotos`
  (`views/ProgressPhotos.jsx`). The note goes in `S.bodyNotes`, a map stamped
  per day, never in `dayNotes` (a day note excuses the missed-day nudge).
  Nine skinfolds (`skChest`, `skMidaxillary`, `skTriceps`, `skSubscapular`, `skAbdominal`,
  `skSuprailiac`, `skThigh`, `skBiceps`, `skCalf`, 1 to 80 mm) and four bone diameters
  (`bnHumerus`, `bnWrist`, `bnFemur`, `bnAnkle`, 2 to 20 cm) are built-in measurements, off by
  default, with a fixed unit that ignores the profile's cm/in and kg/lb; the Register sheet
  refuses an out-of-range value (reason `range`) and the body CSV has `sk_*_mm` and `bn_*_cm`
  columns. `S.sex` (`'m'`, `'f'`, `null`) and `S.birthDate` (`'YYYY-MM-DD'` or `null`) are
  profile settings, edited in the Diagnosis card of the Body screen, and are not `S.body` (the
  silhouette of the muscle map). The Advanced tab (`views/BodyAdvanced.jsx`, `?tab=advanced`)
  only reads: `lib/body-assessment.js` (`assessmentOf`, `assessmentSeries`, `latestAssessment`)
  joins `lib/body-fat.js` (Jackson and Pollock with 7 or 3 skinfolds, then Siri; valid from 18
  to 61 years, and the sex is needed), `lib/body-composition.js` (fat and lean; the advanced
  split adds Rocha bone and Wurch residual and needs wrist and femur) and `lib/ideal-weight.js`
  (the weight range for a BMI of 18.5 to 24.9). They take kg and cm; the screen converts.
- **`views/`**: one file per screen, routed by `react-router-dom` from `App.jsx`.
- **`sheets.jsx`**: the bottom sheets (exercise picker, exercise config, workout detail, plan
  import...). It is large; a new sheet can go into `components/` as its own file.
- **`components/`**: shared UI (charts, modals, timers, media).
- **`locales/`**: one i18n pack per language, keyed by the English string (`lib/i18n.js`,
  `i18n-core.js`). A new `t()` string goes into every pack; pt-BR inherits from pt and has a
  fingerprint test (`scripts/pt-br-inheritance-fingerprint.mjs`).

### API (`api/server.js`)

Plain `node:http`, no framework. Requests are dispatched through a `routes` object keyed by
`'METHOD /path'` (e.g. `routes['GET /api/health']`); add an endpoint by adding a key and its entry
in `openapi.yaml` (`openapi-routes.test.js` compares them). State is JSON under `DATA_DIR`:
`db.json` (users, credentials, push subscriptions, invites) and `state-<uid>.json` per user,
written temp-then-rename (`durable.js`). Custom-exercise photos and videos live in
`DATA_DIR/uploads` (`media.js`). Auth is WebAuthn passkeys (`@simplewebauthn/server`), an optional
password, and a signed session cookie (HMAC with `DATA_DIR/secret`); paired phones get the same
session as a bearer token. Optional pieces are gated by env vars: `ADMIN_UIDS`, `INVITE_ONLY`,
`ALLOW_GUEST`, `PASSWORD_LOGIN`, `TRAINER_MODE`, `AUDIT_*`. Web Push (`web-push`, VAPID keys in `data/vapid.json`)
drives rest-timer and reminder notifications.

Trainer mode (`TRAINER_MODE`, off by default; personal trainers and their students) lives in small
modules beside `server.js`: `trainer-routes.js` (a factory spread into `routes` only when the mode is
on; `/api/join/*`, `/api/trainer/*`, `/api/student/*`, `/api/admin/trainer*`), `trainer-access.js` (roles and
`canAccessStudent`, the one permission check), `trainer-store.js` (student records under
`DATA_DIR/trainers/<trainerId>/`, plus that trainer's models in `profile.json`), `student-invite.js` (single-use invite codes, stored hashed) and `rx.js`
(the prescription document: a draft plus numbered published versions, each a PROGRAM: a start date and
phases, a month each, with `programOf` and `checkProgram`; it reads stage-2a documents too, as one open phase; pure
functions). Models are reusable plans (a bundle each, up to 100 per trainer) behind `/api/trainer/models`. Access
that is denied answers 404, like an unknown student. The published plan reaches the student as routines
`rx-<id>` marked `rx: { v, p }` (`p` the phase) and read-only. The phase of today is worked out on the student's device:
`lib/program.js` (`phaseAt`, pure, `today` is a parameter) picks it from the program kept in a local cache
(`lib/prescription-cache.js`), `lib/prescription.js` applies it, and `lib/prescription-sync.js` decides when to
download or re-check (so the month turns offline too). The trainer's editors share `lib/draft-session.js` (one
draft session per program or model, saved by itself, a phase at a time).

Following a student is read only. `student-projection.js` builds what leaves the server field by field from
allowlists, under the consent of that very call: **a new field one of these screens reads must be added there**, or
the trainer never gets it (`lib/student-projection-parity.test.js` compares the numbers of the projection with the
original). Notes and heart rate never leave; sex, birth date, height, the muscle map figure (`body`) and the media of
workouts and own exercises also need consent to text version 2 or later (`sharesOf`). The routes are `GET .../students/{id}/data`, `.../media/{hash}` (only
a file the projection names) and `/api/trainer/engagement` (days, plan calendars, the week's messages), all `no-store`.
On the client the data lives in memory only (`lib/student-session.js`, one student at a time), never in `useStore`,
`localStorage` or the media store. `views/trainer/StudentPages.jsx` hands it to Stats, History, Body, ProgressPhotos and
their sheets as a `view` prop (`lib/student-view.js`). With a `view` a screen writes nothing and shows nothing of the
trainer's: read the state with `useViewS(view)`, pass `view` on to every sheet opened, and leave a new write control
out (not disabled). Body and the weigh-ins sheet it opens read `useBodyS(view)` instead, which joins in the physical
assessments (below). The message to the trainer is `w.toTrainer = { text, at }` (`lib/trainer-message.js`), apart from
the session note, and goes only for workouts from the day of the link on (`linkedDayOf` allows 12 hours for time zones, so the day
before may be included). Engagement levels are worked out on the
client (`lib/engagement.js`, `lib/roster.js`) for `TrainerHome` and the list. The trainer's private notes
(`trainers/<trainerId>/notes/`, with their own `_rev`) are returned by no student or admin route, stay readable after an unlink (the student's page is then the money
and the notes) and are refused once the account is deleted (`gone` in the list answer; the page then shows the money only), and `inactive` on the
student's record is the trainer's filing and also stops billing (due dates go by unbilled). The admin routes leave training and body data out for every account
with the student role, `TRAINER_MODE` on or not. New modules the image needs go in the
`Dockerfile` COPY list (`dockerfile-copy.test.js` checks it).

Billing (a trainer charges students by Pix; no money passes through the app) is `api/billing.js` (pure rules),
`billing-store.js`, `billing-engine.js` and `billing-routes.js`, per trainer in `billing-settings.json` and
`billing/<studentId>.json`. Money is integer centavos, and only a missing file reads as empty. A student's file
changes only through `billing.update`, synchronous from read to write: it issues the due invoices (also on an hourly
check), applies the block and sends the push notices. While a block is in force `block.frozen` holds the plan version
the student's rx routes serve. `?pay=CODE` (`views/Pay.jsx`, `/api/pay/{code}`) is the public payment page; the Pix
code is built on the client (`lib/pix.js`). A payment code never reaches a log or the audit, billing answers are
`no-store`, and nothing financial goes into `useStore` or `localStorage`.

Files between a trainer and a student (PDFs and photos) are `api/files.js` (the store) and `file-routes.js`, one folder
per student under `DATA_DIR/files/<studentId>/`. Never under the trainer, whose own folder goes when the account is
deleted: the student must not lose a file. One function, `accessOf`, decides who is asking: the student sees and
deletes every file of theirs, a trainer with an active link only the files stamped with their `trainerId`, deleting only
what they sent. A link can end during an upload, so `files.receive` asks `still()` once the bytes are in, with no
`await` between that and the index write. A file name never reaches the log, the audit, a push notice or a URL. Both
sides use `components/FilesView.jsx` (`/files`, `/students/:sid/files`), and the list is kept in memory only.

The trainer's own cash book ("My cash", `/finance?tab=cash`) is `api/cashbook.js` and `cashbook-routes.js`, per
trainer in `cashbook.json` (own categories and entries; only a missing file reads as empty). Paid invoices are never
copied into it: `lib/cashbook.js` (`monthBook`) joins them on the client, and leaves income and balance out when a
student's billing cannot be read. Nothing entered there is audited, and the app keeps it in memory only.

The diet plan is `api/diet.js` (shape and limits, pure) and `diet-routes.js`, per trainer in `diet/<studentId>.json`
(a draft and numbered versions), `diet-models.json` and `foods.json` (own foods and household measures); only a
missing file reads as empty. A plan item is a copy (name, values, measure), never a reference, so editing a food
changes no plan and the server holds no food table: the app has TACO (`lib/taco-data.js`, its own chunk, imported
when a food search opens; the web service worker precaches it like every chunk) and the plan maths (`lib/diet.js`, `lib/foods.js`). A billing block freezes its
version in `block.frozenDiet`, beside `block.frozen`. The student keeps only the published version, in a cache per
account outside the synced state (`lib/diet-cache.js`, `lib/diet-sync.js`, `components/DietSync.jsx`, screen `/diet`).
The trainer's editor is `components/DietEditor.jsx` (`/students/:sid/diet`, which reads no training data, and
`/diet-models/:mid`), saved by `lib/diet-draft.js`; its models sit under a toggle on the Models page.

The student's food diary (what they ate) stays out of the synced document: `api/diary.js` (shape, limits, merge and
what a trainer gets, pure), `diary-store.js` and `diary-routes.js`, one folder per student under
`DATA_DIR/diary/<studentId>/` (`<YYYY-MM>.json` per month, `foods.json` for their own foods; only a missing file
reads as empty), never under the trainer. The routes exist only with `TRAINER_MODE` on and serve any account with the
student role, linked or not; deleting the account removes the folder either way. The unit of writing is one meal of a
day, one day's menu, one day's water, one food, one food's measures or one adjusted goal: the newest `at` of each wins
(an equal one applies), so there is no revision and no 409, and a removed meal, food or goal leaves a `gone` mark. A
device stamps past the `at` it knows, and the server caps `at` at 5 minutes ahead and answers with the one it kept.
The trainer prescribes a goal per menu (`menu.goal`: kcal, `p`, `c`, `f`, `water`; one left out is the sum of the
menu's main items when any of them states it, except water, which then has no goal), the student may adjust it (the
current adjustments are in `foods.json`, keyed by menu; one lapses when the prescribed numbers change) and logs water
as one total per day; `lib/goals.js` and the reports of `lib/diet-report.js` are pure too. A past day with a record
keeps its own copy of the menu and of the adjustment, so publishing a new plan leaves it as it was. On the
device the months that can be edited offline (last,
this, and tomorrow's), the foods and the send queue are in their own IndexedDB (`lib/diary-db.js`, memory only
without it), never in `localStorage` or `useStore`, so the diary cannot stop a workout from being saved; the phones
also keep the queue in a file. `lib/diary.js` (the day, adherence, CSV) and `lib/diary-queue.js` are pure,
`lib/diary-session.js` caches and sends; a change leaves the queue once the server took it or already had a newer
one, a refused one stays marked and is not sent again until edited (except `bad-change`, the answer of a server older
than that kind of change, which goes again on every send), signing out drops the cache and keeps the queue for that account, and deleting the
account drops both. The trainer
reads a month (`/students/:sid/diary`, kept in memory only, audited as `student.diary` with none of its content) only
while the student's `diet` share is on and the accepted consent text is 3 or later (`sharesOf`; each share has its own
minimum version), else the answer is `{ shared: false }`. Water and the student's adjustments need text 4 (`tracking`,
in that answer and in the `shares` of `/data`); without it a day with water and no meal does not leave.
`projectDiary` builds it field by field from the day of the
link on (the same `linkedDayOf`): **a new field that screen reads must be added there**. The student's notes and their food and measure lists
never leave.

Questionnaires (anamnesis) are `api/forms.js` (limits, model and answer checks, state changes; pure, the status is read
from the dates), `forms-store.js` and `form-routes.js`. Templates are per trainer in `form-models.json` (with `_rev`);
each request, a copy of the name and questions stamped with `trainerId`, is one file under `DATA_DIR/forms/<studentId>/`,
never under the trainer, and only a missing file reads as empty. The trainer reaches only their own requests of an
actively linked student, never a cancelled one, and answers only once sent. The student reads, exports and deletes with
or without a link; saving, sending and withdrawing need the trainer who asked, still linked and approved, and sending
needs `consent: true` (apart from the share switches). Answers are health data: no questionnaire name, question or
answer goes to the log, the audit (events carry no `msg`) or a push notice. Deleting the account removes the folder, `TRAINER_MODE` on or
not. On the device all of it is kept in memory only, never in `useStore` or `localStorage`, except a CSV the student
exports (`components/forms-export.js`): a phone keeps it in `Cache/shared-files/` until the next `saveFile`, a sign-out,
an account switch or the account's deletion from that phone. The trainer's Home gets the questionnaires sent in the last
7 days from `/api/trainer/engagement`.

Physical assessments (what a trainer measures on a student) are `api/assessments.js` (limits, ranges, content checks and
state changes; pure, draft or concluded is read from `concludedAt`), `assessments-store.js` and `assessment-routes.js`.
One file per record, `DATA_DIR/assessments/<studentId>/<id>.json`, stamped with `trainerId`, never under the trainer,
and only a missing file reads as empty. Values are kept in kg, cm, mm and three decimals; one record per date (a new one
for a used date answers the existing one), 100 per student for one trainer, and a stale `_rev` gets 409. They need the
student's `assessments` share and consent text 5 (`sharesOf`; a consent PUT without the key, from an older app, keeps the
stored answer); tests and posture need text 6 as well (below). The trainer reaches only their own records of an
actively linked student who consented; anything else is 404, except the list of a linked student without consent,
which answers `{ shared: false }`, and a trainer awaiting approval, who gets 403 as on every trainer route. The
student reads the concluded ones and deletes them with or without a link, and never sees a draft. Ending a link
removes that trainer's drafts (`unlinkStudent`); deleting the account removes the folder, `TRAINER_MODE` on or not.
Values, tests (their names and exercises too), posture and notes are health data: none goes to the log, the audit
(events carry no `msg`; a draft's own saves are not audited) or the push notice sent on concluding.

Beside `values` a record has four parts of its own: `tests` (fixed ones, plus lists of up to 10 `oneRm` and 10 `custom`),
`posture` (a region left out was not looked at, one with empty `devs` had no deviation), `nextDate` and `fatGoal`. **A
part left out of a request keeps what is stored; one sent empty erases it** (`{}` for `tests` and `posture`, which refuse
`null`; `null` for `nextDate` and `fatGoal`), so an older app loses nothing. A kept `nextDate` is cleared when the date of
the assessment moves past it.
Concluding needs a value, a test or a posture region in the record as it will be stored (`hasContent`). `tests` and
`posture` need the same share with consent text 6 (`physical` in `sharesOf`): without it either one in a request, even
empty, is refused (`consent-tests`) and no answer to the trainer carries them, the 409 included, while what is stored
stays and the student still reads it. `nextDate` and `fatGoal` do not need it. A record sent to the trainer always has
`nextDate` and `fatGoal`, and `tests` and `posture` only with text 6, so the keys tell the app what it may show and
send: no `nextDate` is an older server and nothing new shows; `nextDate` without `tests` shows a notice in their place;
a key the record did not come with is never sent. A `oneRm` row keeps the exercise's id and name (the student does not
have a trainer's own exercise) and `formula` with `est`, the estimate by the formula of who recorded it, both or
neither; `bell: true` says the load is that of one dumbbell or kettlebell. These never reach progression, records or
training statistics.

On the app, `lib/assessments.js` has the fields, units, results and CSV, and `lib/assessment-print.js` the PDF.
`lib/assessment-tests.js` (pure) has the sit and reach table (`WELLS_TABLE`, for the zero of the box at 26 cm, 3 less
at 23, ages 20 to 69) and its source, the only test that is classified, always on reading and never stored; the 1RM
estimate and which exercises it takes; the rows of the reading view, PDF and CSV (`partSections`, `partRows`); and the
chart series of the Body screen (`testSeries`, shown by `components/SheetValuesCard.jsx`). The trainer's list is in
the Assessments card of the student's page and the record is `views/trainer/StudentAssessment.jsx`
(`/students/:sid/assessments/:aid`): a draft saves itself (`lib/assessment-draft.js`), a correction of a concluded one
goes only on Save, and all of it stays in memory. The student opens them from `/forms` (`views/Assessment.jsx`,
`/assessments/:aid`) and from Body, out of a copy per account in `localStorage` (`lib/assessment-cache.js`, refreshed
by `lib/assessment-sync.js`), cleared on sign-out, account switch and account deletion but not on leaving the trainer;
never in `useStore`, IndexedDB or a backup. Body joins the concluded ones in on read only (`lib/assessment-merge.js`,
`lib/use-body-state.js`): nothing merged is written, saved or synced, and whatever writes takes the store's own state.
On a shared date the trainer's value shows over the student's (of two records on one date the last concluded counts,
whole). Origin is per field (`sheetIdOf`): a chart point or a weigh-in is marked, and the weigh-in loses its delete,
only where the record has that value. A row of the measurement history is marked when the record has any measurement
that day; it then shows only the record's values, with no edit or delete, and what the student logged stays in the
charts and in Check-in. A date whose record has a skinfold is worked out from the record alone (`assessmentOf`). On the trainer's view of a
student, Body joins them only while measurements are shared too: `lib/student-session.js` loads them into the view
(`assessments`, and `assessmentsFailed` when they could not be read).

The trainer's agenda (in-person appointments, one-off or weekly) is `api/agenda.js` (pure rules), `agenda-store.js`
and `agenda-routes.js`, one `agenda.json` per trainer under `DATA_DIR/trainers/<trainerId>/`; only a missing file
reads as empty, and there is no `await` between reading and writing it. Date and time are the trainer's wall clock,
and "today" is worked out in the zone their device sends with each PUT, which is stored and used where none is sent:
DELETE, the student's GET, the reminder and what follows a change of the link. The series are expanded **only on the
server**: the app renders the occurrences it is given (the form works out just the first date, `firstDate`). `ex` holds what differs on single days; ids come from the app,
so a repeated request adds nothing (an edit of a one-off says `edit`, and one deleted elsewhere is then a 404), and there is no `_rev` or 409. "This and following" and ending a series start
today or later and keep what was held (`kept` on a held day its series no longer has, `gone` on that day in the series
that took over); a single past day can still be marked or changed, a past one-off edited or deleted. A time is booked
or moved only for an invited or active student who is not inactive; overlaps are flagged, never refused. Marking
inactive pauses from tomorrow to the day before reactivation, and those days stay hidden for good: a one-off booked on
one, or a day moved to one, is refused (`paused`), while a series may span them. An ended link
`cut`s what is after today (the past stays with the trainer); removing a record that never went live drops its
entries, and deleting the student's account removes theirs from every agenda, `TRAINER_MODE` on or not. The student gets `date, time, minutes, kind, cancelled` and the trainer's
name, today to 60 days ahead. A change to the appointments of a linked student who is not inactive, from today on and
also past those 60 days, sends one push (attendance marks send none), as does a trainer unlinking or pausing one with
something after today; the day-before reminder goes once, between 18:00 and 21:00, is recorded before it is sent and
expires at the trainer's midnight (the `ttl` of `sendPush`). Nothing of it is audited, and no name or title reaches a
log. The trainer's list also carries `due`, the next assessment asked for and not yet booked (only with the
`assessments` share).

On the app, `lib/agenda.js` has the week maths and words and `lib/agenda-api.js` the calls. The trainer has the Today
card of Home (`components/TodayAgenda.jsx`), the week at `/agenda` (`views/trainer/TrainerAgenda.jsx`) and a button on
the student's page, all kept in memory only. The student has a Home card (`components/NextAppointment.jsx`) and
`/agenda` (`views/StudentAgenda.jsx`), out of a copy per account in `localStorage` (`lib/agenda-cache.js`, refreshed by
`lib/agenda-sync.js` and `components/AgendaSync.jsx`), cleared on sign-out, account switch, account deletion, leaving
the trainer and the server's own 404 (one with its `error` field); never in `useStore`, IndexedDB or a backup.

### Sync

Each profile is one document with a server revision. A device PUTs with the revision it last saw;
if another device wrote in between, the server answers 409 with the current document and the
client merges (`lib/sync-merge.js`) and retries. Every change carries its own stamp, per setting
and per field, so the newest edit of each wins and deletions stay deleted.

### Code that exists twice on purpose

The API image cannot import the frontend, so some rules are hand-copied. Change both sides
together: `lib/sync-merge.js` and `api/sync-stamps.js` (parity test; both list the stamped maps
such as `bodyNotes`), `lib/glyphs.js` and
`api/coach/core/glyphs.js` (parity test), `lib/nudge.js` and `api/nudge.js`, `lib/queue.js` and
`api/queue.js` (mirrored test cases only, nothing compares the code), `isOverdue` in `lib/billing.js` and
`api/billing.js` (nothing compares them either), the built-in category ids of `lib/cashbook.js` and
`api/cashbook.js` (nor these), the agenda's title and length limits (`AGENDA_LIMITS` in `api/agenda.js`, written out in
`components/AgendaSheet.jsx` and the `bad-minutes` text of `lib/agenda.js`) and its kinds (`checkEntry` in
`api/agenda.js`, `KINDS` in `lib/agenda.js`, `okItem` in `lib/agenda-cache.js`, which drops an unknown one) and the
first date of a series (`firstDay` there, `firstDate` in `lib/agenda.js`; nothing compares any of them), `CONSENT_TEXT` in
`components/ShareChoices.jsx` and `api/student-projection.js` (and what `views/MyTrainer.jsx` says still waits for
each version follows `sharesOf`), `GOAL_LIMITS` in `api/diet.js` and `lib/diet.js` (a test compares them),
the measurement keys of `lib/measurements.js` in `api/student-projection.js`, `FORM_LIMITS`, the question types and the
model checks of `api/forms.js` in `lib/forms.js` (`forms.test.js` compares them), the limits,
ranges, circumference keys, 1RM formula ids, posture list with its conflicts and key order of `api/assessments.js` and
its content checks (`contentOf`, `validContent` in `lib/assessments.js`; `assessments.test.js` compares them, but
nothing compares the circumference keys with `lib/measurements.js`), the food
diary's merge rule (`applyToMonth` and `applyToFoods` in `api/diary.js`, `mergeMonth` and `mergeFoods` in
`lib/diary-queue.js`; nothing compares them), and the food
diary's caps from `DIARY_LIMITS` in `api/diary.js`: 200 own foods in `components/useDiaryBank.jsx` (a test compares
them), and with nothing comparing them 20 meals a day in `components/DiaryDay.jsx`, the dates of
`components/DiaryMealSheet.jsx` (the server takes a day more at each end) and the send lots of `lib/diary-queue.js`
(100 changes, under the 1 MB body). The other way round,
`lib/coach-local.js` imports `api/coach/core/` directly so the phones run the same coach pipeline.

### MCP server (`mcp/src`)

Stdio MCP bridge (`@modelcontextprotocol/sdk`) that reads one user's data straight from
`DATA_DIR`. `state.js` loads and derives the data, `tools.js` defines the read tools (zod schemas),
`labels.js` maps keys to readable labels, `index.js` wires it together. The one write tool,
`log_workout` (`write-tools.js`), never writes the file: it builds the workout with
`frontend/src/lib/log-workout.js` and saves it with `PUT /api/data` over a paired-session token
(`api-client.js`, `scripts/pair.mjs`), the way a device syncs. See `mcp/README.md`.

### Passkeys and self-hosting constraints

WebAuthn passkeys are bound to an exact hostname (`RP_ID`) and need HTTPS (localhost excepted).
Read `docs/SELF_HOSTING.md` before touching auth, session or notification code; it documents the
env-var contract (`RP_ID`, `ORIGIN`, `PORT`, `WEB_PORT`, `NGINX_PORT`, `BACKEND`, `SESSION_DAYS`,
`ADMIN_UIDS`, `INVITE_ONLY`, `ALLOW_GUEST`, `TRAINER_MODE`, `AUDIT_*`, `VAPID_SUBJECT`) that real deployments
depend on.

### Docker / deploy

`docker-compose.yml` has two services, `api` and `web`. The web image builds `frontend/`, copies
`catalogue/media` into it as `/exercise-media/`, and nginx proxies `/api` to the api (one origin,
which passkeys require). `web/nginx.conf.template` is rendered from env vars at start
(`NGINX_PORT`, `BACKEND`, `PORT`), so remapping works against prebuilt images.

### Exercise media (licence, read before touching media)

The stills and animations are licensed from Gym visual, not AGPL. Only 180 px files may be in the
repository, CI, the web image, the demo or a self-hosted server (`scripts/catalogue/check-media.mjs`
enforces it). Larger sizes exist only inside the APK and store packages, built on the release
machine, or as Apple-hosted / Play asset packs. Never commit, upload or serve anything larger, and
never feed the media to an AI tool.

## Guidelines from CONTRIBUTING.md worth knowing before changing code

- **Dependency-light is a hard constraint.** Frontend: React + Router + Zustand (plus Capacitor
  plugins). `api/`: three dependencies. New dependencies are a hard sell either side.
- Don't commit `data/`. Don't add or replace anything in `catalogue/media/`.
- Training-logic changes (progression, 1RM, session read-back) need a unit test in `src/lib`
  beside the code.
- User-facing text: plain and human, no em dashes. CHANGELOG.md is written at release time.
