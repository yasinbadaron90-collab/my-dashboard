# YB Dashboard — Architecture Map

Read this first. Then open only the file(s) the task needs. Rules and money conventions live in the `yb-dashboard-rules` skill.

**Rule (Yasin, 6 Dec 2026): everything Claude does gets written into this file, in the same commit as the change. No exceptions, never later.** New or changed feature, behaviour, file, storage key, test, service, release step or rule: write it here (and in the matching section) before saying the work is done. A new chat reads only this file and the skills, so anything not written here is lost. Check the file before reporting "done". The same rule applies to `ARCHITECTURE.md` in the YB Maps repo.

## Shape
- Vanilla JS PWA, no build step. GitHub Pages from `main` root.
- 27 plain `<script>` files share globals; load order is set in `index.html` (core.js first, firebase-sync.js last).
- `localStorage` is the source of truth via `lsGet` / `lsSet` (core.js). firebase-sync.js patches `lsSet` to mirror each key to Firestore `users/{uid}/data/{key}`.
- `sw.js` precaches every JS file in `SHELL_ASSETS`. New JS file → add to `index.html` AND `SHELL_ASSETS`. Any precached file changed → bump `CACHE_VERSION`.

## Data flow
User action → module `saveX()` → `lsSet(key)` → Firestore mirror (background) → module `renderX()` re-draws its tab.
Money moves between pockets; banks are a doorway only (never hold a balance).
For new features: money must enter, leave or move through a pocket (Money In / Spend / Move / Use funds). Never store or add to a bank balance directly; `yb_recon_balances_v1` changes only via `_adjustBaselineForBank`.

## Files
| File | Owns |
|---|---|
| core.js | lsGet/lsSet, keys, Google login entry (`loginSuccess`/`enterApp`), launch menu, drawer, theme, tab switching, More page (`renderMorePage`, `MORE_TILES`) |
| firebase-sync.js | Google sign-in, Firestore mirror, device lock, `FB_SYNC_KEYS` / `FB_EXCLUDED_KEYS` |
| calc.js | The one place for money maths: `fundTotal` (pocket balance), pay cycle (`planCycleFor`, `planInCycle`), `planRoutedInCycle`. Never re-add inline deposit sums elsewhere. |
| savings.js | Pockets/funds, deposits, use funds, `postToCF` / `removeFromCF` |
| moneyin.js | Money In (income into pockets) |
| spend.js | Spend (deduct from one pocket, posts to Cash Flow) |
| move.js | Move between two pockets |
| cashflow.js | `localDateStr`, Cash Flow tab, month report, reconcile, CF PDF |
| settings.js | Reconcile balances (`yb_recon_balances_v1`), backup/restore (`buildBackupPayload`), passenger mgmt UI |
| money.js | Money Owed: external borrows, `calcPersonTotals`, PDF |
| borrow.js | Borrow logging, lending guardrail, archive |
| carpool.js | Carpool grid, tariffs, passenger cards, statements/PDF, savings + CF charts. Credits for prepaid days that later changed: `yb_cp_credits_v1` via `cpCreditsLoad/Save/Add/Consume`. v152g layout: Who owes me list (`renderCarpoolMoneySummary`, due vs booked ahead from `computeCarpoolMoney`), one + menu (`cpTogglePlus`), folding weeks (`cpToggleWeek`), Today card (`renderCpToday`, logs usual trips unpaid; skip is per session) |
| passengers.js | `PASSENGERS` / `PASSENGER_DATA` globals, passenger CRUD |
| instalments.js | Instalment plans, payments, snowball, PDF |
| cars.js | Car service tracker, licence tracker, drivers |
| advisories.js | Workshop advisories on cars (`car.advisories[]`) |
| odin-scanner.js | Invoice photo/PDF scanner (Claude vision) |
| bankfeed.js | Bank statement scanner → Spend entries |
| odin.js | Odin command centre tab, launch alerts |
| odin_chat.js | Odin chat (Claude API) |
| forecast.js | Reports → Forecast pane (read-only, own key `yb_forecast_v1`); opened from its tile |
| audit.js | Self-audit data-integrity checker (read-only) |
| home.js | Home screen, folders, Plan. Pay-cycle helpers (25th→24th, salary-date aware): `planCycleFor`, `planInCycle`, `planCycleLabel` |
| routine.js | Recurring tasks + priorities |
| school.js | School events/tasks |
| prayer.js | Prayer tracker, times, heatmap |
| chart.umd.min.js | Chart.js 4.4.1, kept in the app (v154h, was loaded from cdnjs) so charts work offline. Unchanged copy of the npm `chart.js@4.4.1` `dist/chart.umd.js`. |
| jspdf.umd.min.js | jsPDF 2.5.1, kept in the app (v154h, was loaded from cdnjs) so PDF exports work offline. Unchanged copy of the npm `jspdf@2.5.1` `dist/jspdf.umd.min.js`. Still loaded on demand by each PDF builder (`s.src='jspdf.umd.min.js'`). |
| pdf-light.js | Makes dark-themed PDF exports print on a white page (v154a). Wraps jsPDF as its script loads: when a document paints a full dark page it turns white and later text/fill/line colours are converted. Builders are unchanged. |
| push.js | Push notifications: enable, test, renew the phone's push address (v152y). Tests: tests/push.mjs |
| info.js | ⓘ explainer popups |
| sw.js | Service worker, `CACHE_VERSION`, `SHELL_ASSETS` |
| fonts/ | Self-hosted woff2 (Syne, DM Mono, DM Sans, latin). Declared by `@font-face` in `app.css`, precached in `SHELL_ASSETS`. No Google Fonts link. |

## Design tokens (app.css `:root`)
`--accent` (lime; darker green in light mode) for brand colour, `--r-sm/--r-md/--r-pill` for corner radii, `--font-text` (DM Sans) for long text; mono is for labels and numbers. Min text size 11px.

## Do not
- Write a second "how much does X owe" calculation. Owing = `calcPersonTotals`; carpool statement/PDF = the card's numbers.
- Compute your own pay cycle. Use `planCycleFor`.
- Use `toISOString()` for dates. Use `localDateStr`.
- Change a pocket balance without going through `fundTotal`'s records (deposits / spends / moves).
- Add a storage key without adding it to `FB_SYNC_KEYS` (or `FB_EXCLUDED_KEYS`) and the backup/restore in settings.js.

## Tests
- `tests/money-math.mjs` — fundTotal, calcPersonTotals, carpool credits, localDateStr, no-UTC-date scan.
- `tests/output-consistency.mjs` — carpool card vs PDF numbers.
- `tests/audit-repayment.mjs` — audit.js repayment-resolution check on fake loans (Tariq 35c false alarm, Lezaun-class gap still caught).
- `tests/plan-scenarios.mjs` — Plan tab: pay-cycle dates and the money added/kept numbers (36 checks).
- `tests/phone-smoke.py <backup.json>` — phone-size browser test: every tab loads with no page errors or NaN, and EVERY pocket card opens visibly and collapses again (would have caught the v152n blank-card bug). Run it before every commit.

Keep this file current: update the table when a file is added, removed or changes job.

## Navigation (v152a)
**Carpool run buttons (v154i, 8 Dec 2026).** Top of the Carpool page (`.cp-runs` in `index.html`, right under the title): three plain links (third added v154q), Morning run `ybmaps://trip?kind=morning&stops=Astron,Lezaun,Jose,Shireen&to=Work` (David is picked up at the Astron Energy on Garth Avenue, so the first stop is the saved place "Astron"; the saved place "David" is his house and is the last drop before home in the evening run (v154k)) and Evening run `...kind=evening&stops=Shireen,Jose,Lezaun,David&to=Home` (from work: drops Shireen, Jose, Lezaun, David, then home; needs a saved place called "Home"). They open YB Maps (APK v2.14 or newer), which fills the stops from its own saved places by name and previews the route; any name not saved there is listed and nothing starts. Names only: no addresses, no storage key, no Firestore, nothing synced, no JS. Order is fixed in the links (change it there). Not tried on the phone: whether the Dashboard Android shell passes the `ybmaps://` link to Android (Capacitor normally does for non-web links). Shireen's daughter's house (saved as Zonte): v154q (10 Dec 2026) adds a third button, "Evening" with the line "Shireen at Zonte" = `...kind=evening&stops=Jose,Lezaun,Zonte,David&to=Home` (order given by Yasin 10 Dec 2026, v154r: Jose, Lezaun, Shireen dropped at Zonte, David, then Home; edit it in `index.html`). The plain Evening run still drops Shireen first at her own saved place. **v154s (10 Dec 2026):** fourth button, "Morning / Shireen at Zonte" = `...kind=morning&stops=Astron,Zonte,Lezaun,Jose&to=Work` (David at Astron, then Shireen at her daughter's, Lezaun, Jose, then Work; best of the 24 orders by OSRM free-flow time, 29 min, 21 km, no live traffic; edit it in `index.html`). The four buttons now sit in a 2x2 grid (`.cp-runs` wraps, each `flex:1 1 calc(50% - 4px)`): Morning run, Evening run, then the two Zonte buttons. Needs a saved place called Zonte (and Astron) in YB Maps.

**Bottom tab bar (v154e, 6 Dec 2026).** The nav is fixed at the bottom (CSS block "v154e — BOTTOM TAB BAR" at the end of `app.css`, `--bnav-h` 60px): Home, Pockets (`savings`), Carpool, More. The hamburger button is hidden. More opens `page-more`, drawn by `renderMorePage()` in core.js: tiles from `MORE_TILES` (Plan, Cash flow, Cars, Instalments, Routine, School, Prayer, Odin chat) and then a "Settings and tools" list built from the drawer's own items (every `.hbg-item` and the theme toggle that is not a screen link and not hidden); each row calls `.click()` on the real drawer element, so the drawer is now only the source for those rows and new drawer items (like the Android update ones) show up by themselves. In `switchTab`, `carpool` is its own top (lights `navCarpool`) and `plan` lights More. The FABs get a bottom margin of the bar height, and the toasts that sat at `bottom:20-24px` sit above the bar. The Plan, Odin, Cash Flow, Cars, Instalments, School and Routine nav buttons stay in the DOM hidden, because `switchTab` and `enterApp` look them up by id.

Screens are grouped in `TAB_GROUPS` (money.js): Home = Today/Odin/Audit, Pockets = Pockets/Owed to me/Instalments, More = Cash Flow/Reports. `switchTab` fills `#groupBar` with the group's sub-tabs. Add a screen to a group there, not to the drawer.

## Quick Add (v152c)
`quick.html` is a tiny standalone page (also an app-icon shortcut). It only appends notes to `yb_inbox_v1` (device-local, not synced, not in backups). `inbox.js` lists them on Home; LOG IT opens the real Spend / Move / Money In form prefilled, and the note is removed only after that form saves a record. Never make Quick Add write to pockets directly. v152n: Quick Add also remembers the last type and recent labels (device-only keys `yb_quick_type_v1`, `yb_quick_recent_v1`, written straight to localStorage by quick.html), has a Today/Yesterday toggle, and Enter moves amount -> note -> save.

v152n declutter: pocket cards in `savings.js` start collapsed to a one-line summary (state in `collapse_fund_<id>`, '0' = open); Cash Flow's Savings Allocations list and Account Balances panel start folded (`cfFold()` in settings.js, state in device-only `yb_cf_fold_v1`). v152m: `yb_last_backup_v1` (device-only) drives the Home backup reminder.

## Plan tab (v152i)
`renderPlan` (home.js) shows this cycle only: pinned total to add, rows sorted by biggest to add, one bar each, done / no-goal rows folded, tap a row for balance and goal. Wife card and 'where new money goes' are collapsed behind a tap. Note: `index.html` forces `div[onclick]` to inline-flex, so clickable row divs need `display:block` inline.

## Starting a new chat (Yasin's standing instructions, 6 Dec 2026)
- Load the skills the job needs yourself, first, without being asked: `yb-dashboard-rules` (any change or review here), `yb-backup-patcher` (any backup JSON job), `dev-skills-setup` (before any code review, test or patch), `design-skills-setup` (UI), `yb-social-voice` (any post or caption), `remocn-setup` / `remotion-setup` / `yb-episode-voice` (video and episode voiceovers). The project's `claude/handoff-notes.md` has the longer history.
- Do every step yourself: attach the repo with push access, clone, commit, push, verify (section below). Only stop for what only Yasin can do (typing a password, bank detail or key). Never hand him steps.
- Write everything you do into this file in the same commit.
- Android wrapper: v2.7, versionCode 18 (see the Android paragraph below).

## Publishing from a Claude session (6 Dec 2026)

A new chat has no GitHub access and a fresh workspace. When Yasin asks to publish or "push", do all of it yourself (he does not want homework):

1. **Attach the repo with push access.** Call `add_repo` (owner `yasinbadaron90-collab`, repo `my-dashboard`, `access: push`). If it is refused, show Yasin the exact error and stop; do not work around it, and retry only once he tells you to. (On 6 Dec the first call was denied; the retry worked after Yasin told Claude to do it itself.)
2. **Clone once.** In the folder you clone from run `find . -maxdepth 1 -name '*:*'` (it must print nothing), then one `git clone --depth 1 https://github.com/yasinbadaron90-collab/my-dashboard /home/claude/my-dashboard` with a 10 minute timeout, then `register_repo_root`.
3. **Pre-commit gate (all of it, before the commit):** `node --check` on every js file; every script in the Tests section below (the `.mjs` ones, with `TZ=Africa/Johannesburg node tests/money-math.mjs`, as in the v152 handoff notes, because the dates are South African); `python3 tests/phone-smoke.py <backup.json>`, which needs a real `YBDashboard_Backup_*.json` that Yasin attaches (a fresh chat has none: ask for it, or say the phone test was NOT RUN); `CACHE_VERSION` bumped in `sw.js`; this file updated; the separate-sub-agent full audit passed (Working rule below). Docs-only commits skip the `CACHE_VERSION` bump and the phone test, but still get the sub-agent check. The `yb-dashboard-rules` skill has the same list.
4. **Commit straight to `main`, then `git push origin HEAD:main`.** GitHub Pages deploys from `main`. YB Maps shares the github.io origin: never unregister a service worker outside this app's scope or delete caches not starting `my-dashboard-` (see v152y).
5. **Post-push verify (separate from the audit):** fetch the live `sw.js` and check the new `CACHE_VERSION`, and fetch the live copy of one file you changed (a changed `app.css` or `.js` is not proven by `sw.js` alone). Pages can lag a few minutes: retry before calling it a failure. Say what was not checked. Never say "published" before this.
6. **Phone (web app):** tell Yasin to close the app fully and reopen it (the service worker picks up the new `CACHE_VERSION`), and give 1 to 3 specific things to try.

**Self-Audit credit offsets (v154g, 7 Dec 2026).** `_auCheckPaidWithoutBacking` (audit.js) counts a loan as backed when `yb_cp_credits_v1` has uses `{pmtId:'offset:<loanId>'}` adding up to the whole loan amount (a loan settled against a carpool credit, borrow `settledBy:'credit_offset'`), the same way it counts carpool Mark Paid `paidBorrowIds`. `_AU_KEY_MAP` maps `yb_cp_credits_v1` to `cpCredits`; a time-travel backup whose `cpCredits` is missing or not a list is read as empty.

**Account Balances removed (v154f, 7 Dec 2026).** At the bottom of Cash Flow, the Account Balances part of the reconcile panel (FNB / Tyme / Cash boxes `reconFNB` etc., Total Available Cash, Rebuild bank balances button) is gone from `index.html`; Yasin never types balances and the Available Cash tile at the top shows the same three amounts. `yb_recon_balances_v1`, `_adjustBaselineForBank`, `renderBankBalanceCard` and the backup are unchanged: settings.js already reads the saved amounts when the boxes are missing (every lookup is null-guarded). `openRebuildBalances` / `confirmRebuildBalances` stay in settings.js but nothing calls them now. Savings Balances stays, always shown (no fold).

**PC app (v154l, 9 Dec 2026).** The PC version is the web app installed from Chrome or Edge (address-bar install icon, or menu > Apps > Install): its own window, Start menu and taskbar icon, works offline through `sw.js`, updates itself when `CACHE_VERSION` changes. See the Windows .exe paragraph below for the Electron wrapper. New in `app.css` (last block, `@media (min-width:1100px)`): the bottom tab bar becomes a 220px left sidebar, pages get a column up to 1040px, the reminder banner (`#reminderBanner`, fixed by `cars.js` with inline `left:0`) is moved right of the sidebar with `!important`, and the Reports chart card (`#cfSummaryCard` / `#cfSummaryChart`) is held inside its width (without it the page scrolled sideways between 1100 and 1290px). CSS only: phones and tablets under 1100px were compared pixel for pixel before and after (Home, Pockets, Carpool, More, Plan at 390px; Home, More at 900px: identical; the reviewer repeated it for Home, Pockets, Carpool and More). `manifest.json` got `"id": "/my-dashboard/"` (same as `start_url`, so the installed phone app keeps its identity). `android-ota/` was NOT updated: the CSS does nothing below 1100px, so the Android app needs no OTA for it. Tested at 1366x768, 1100x700 and 1920x1080 (all 15 tabs, reviewer too) on the 7 Dec 20:43 backup; known and left: JS toasts still centre on the whole window and ignore the sidebar; not looked at on a real PC, and the install itself was not done (the browser's install button cannot be pressed by Claude).

**PC fixes (v154n, 9 Dec 2026).** `app.css` (inside the `min-width:1100px` block only): dark/light scrollbars instead of the white default. `carpool.js`: `renderSavingsChart` sizes the canvas to the card's inner width at 1100px and up and does not draw while the card is hidden (before, the Reports > Savings chart was drawn at screen width and overflowed its card); `rptShowTile('rptFolderSavings')` now calls `_deferRenderSavingsChart()` at ALL widths, so the phone/tablet chart is redrawn when the pane opens (at 900px this fixes a clipped last bar; at 390px a tiny redraw/animation pixel difference was seen). Known and left: at 900-1099px the Savings canvas pokes about 17px past the card padding; `#rptBorrowOwing` on Reports > Owed to me is 29px wider than a 390px phone (older than this change). Reviewer-checked at 1906, 1366, 1150, 1099, 900 and 390 on the 7 Dec backup; the scrollbar styling itself was not checked in a screenshot.

**PC fix (v154o, 9 Dec 2026).** `app.css`, `min-width:1100px` block only: on Pockets (`#page-savings`) the Balances panel (`#bankPanelBody` / `#bankStrip`, a child of `.topbar`) was ~460px tall and the bottom-aligned title sat under it, leaving a big blank gap above "My funds". Now the topbar wraps, the panel goes full width under the title and `#bankStrip` lays its rows in 4 columns (uses `:has(#bankStrip)`). v154p adds a bordered table look (each `#bankStrip` cell gets a right and bottom line). Below 1100px nothing changed. Checked headless at 1906, 1456 and 1100 on the 7 Dec backup funds (v154o and v154p), and by eye on the real Windows app for the old state; the new look on the real app is not yet seen.

**Windows .exe (v154m, 9 Dec 2026).** `desktop/` holds the Electron wrapper source (`main.js`, `preload.js`, `offline.html`, icons, `package.json`, `set-exe-resources.js`); not served by the site, not in `sw.js`. It opens the live site in its own window (no data or money logic in it; data stays in the app profile and Firebase). Google blocks `signInWithPopup` inside embedded windows, so when `window.ybDesktop` exists (set only by `desktop/preload.js`), `fbSignInWithGoogle()` in `firebase-sync.js` calls `window.ybDesktop.signIn()` instead: the exe opens `desktop-login.html?port=&state=` in the normal browser, that page signs in with the popup and POSTs `idToken`/`accessToken` + `state` to a one-shot server on `127.0.0.1:<port>/cb` inside the exe (state checked, 20 KB body cap, 5 min timeout, closes after use), and the app finishes with `signInWithCredential`. Phone and browser never have `window.ybDesktop`, so their sign-in is unchanged. `android-ota/` not touched. Build (Linux, no wine): `cd desktop && npm i && npm run dist` gives `dist/YB-Dashboard-1.0.0.exe` (portable, ~100 MB, unsigned: Windows SmartScreen shows More info > Run anyway). The wrapper loads the live site, so site updates reach the exe without a rebuild. Tested under Electron on Linux (window loads live site, `ybDesktop` exposed, external links go to the browser, sign-in handoff with good/bad/oversize POSTs); NOT tested: real Google sign-in through the browser handoff, running the .exe on Windows, Web Push inside Electron (likely unsupported).

**Android in-app update (v2.7, versionCode 18, 6 Dec 2026).** The More menu has **Check for update** and **Back to built-in version** (added by `shim/native-bridge.js` section 5, cloned from the Save Backup item; from OTA seq 2 they sit in the Settings section right after "Settings & PINs") and the extra "Save Backup to Downloads" item is gone (Save Backup keeps the share sheet with Download, WhatsApp, Drive). Check reads `https://raw.githubusercontent.com/yasinbadaron90-collab/my-dashboard/main/android-ota/ota.json` (`OtaPlugin.java`, ported from the YB Maps `NavPlugin` ota code); Apply downloads every file listed, checks each SHA-256, copies the built-in files next to them and points Capacitor at that folder (same https://localhost origin, so localStorage stays). `MainActivity` drops an update that did not report "started fine": the shim only confirms after `buildBackupPayload`, `goToTab`, `closeDrawer` and the menu items exist (checked every 2 s for 40 s). `ota.json` is not the PWA `manifest.json`. **To ship a web change to the phone:** set `<ver> <seq>` in the wrapper's `shim/ota-version.txt` (ver = `CACHE_VERSION` of sw.js, seq = previous + 1), `sh scripts/build-www.sh <repo>`, `python3 scripts/publish-ota.py <repo> 18` (writes `android-ota/` in this repo, on main; do not edit by hand), commit and push main, then fetch `ota.json` and compare an `app` file sha. Yasin taps Check. A native change (Java, manifest) still needs a new APK with a higher versionCode. **OTA seq 13 (v154q, 10 Dec 2026):** published with the third carpool run button (Shireen at Zonte); it also carries v154l to v154p (PC-only CSS and `desktop-login.html`, guarded by `window.ybDesktop` / width >= 1100, no phone change). Seq 12 was v154k. **OTA seq 14 (v154r):** the Zonte button order (Jose, Lezaun, Zonte, David). **OTA seq 15 (v154s, 10 Dec 2026):** the fourth carpool button (Morning, Shireen at Zonte) and the 2x2 button grid. **OTA seq 3 (v154c3):** Save Backup first writes the .json into the phone's Downloads folder (YBSave, alert "Saved ... to Downloads") and then opens the share sheet, because the share sheet has no Downloads/Files entry for .json files (`saveOrShare` in the shim, used by both click handlers); PDFs and CSVs go to the share sheet only. **OTA seq 5 (v154d1):** a red dot (`.yb-upd-dot`) shows on the menu button, the More tab and the "Check for update" item while `ota.json` has a higher `seq` than the installed build (checked 6 s after start and when the app returns to the front, at most every 10 min; offline = no dot). Publishing a new `seq` is what turns the dot on. **OTA seq 6 (v154e):** the bottom bar; the dot now shows on the More tab and on the "Check for update" row of the More page (CSS `body:has(#ybOtaItem.yb-upd-dot) .more-row[data-ota]`), the menu button being hidden. The `android-ota/` folder is also served publicly by Pages (harmless: the same files). Built-in version of this APK: v154c seq 1; the wrapper source (zip) is the only copy and now includes `OtaPlugin.java`, the new shim and the two scripts. Tested only as code, in a browser with a stubbed plugin; not yet on the phone.

**Android wrapper (`YB-Dashboard-Android-source-vX.zip`: `ybd-android/` plus `debug.keystore` beside it).** Publishing to Pages does NOT update the Android app. No web-update code was found in `ybd-android` (MainActivity, `shim/native-bridge.js`, `capacitor.config.json`, `build-www.sh`; a search for OTA/update code outside `www/` found nothing) and the shim switches service workers off, so a change reaches that app only through a new APK. Steps (the build commands follow the YB Maps wrapper and have not been run for this one yet, so confirm):
1. `sh scripts/build-www.sh /home/claude/my-dashboard` (copies the repo into `www/` and deletes `sw.js` from the copy; if it stops at the `cp` line, a file type it expects is missing from the repo).
2. `npx cap sync android`.
3. Raise `versionCode` by 1 in `android/app/build.gradle` (17 on 6 Dec 2026; the phone refuses an equal or lower code) and bump `versionName` (2.6).
4. `cd android && ./gradlew assembleDebug`.
5. Sign with the `debug.keystore` from the zip (same key as every earlier APK; a different key means Yasin must uninstall first, which wipes local app data; how Gradle is pointed at it has not been checked).
6. Send the APK to Yasin as a file. The zip is the only copy of this source (no repo, workspaces are wiped): re-send it after every change. Keys and passwords are never committed or pasted.

## Working rule: every change gets a second check
ALWAYS, BEFORE EVERY COMMIT (set by Yasin 2026-11-22; v152p/q/r were committed without it, which was a miss): every change to this repo is checked by a separate sub-agent that did not build it, before it is committed and pushed and called done, not only when a mistake is found. Never commit first and review after. The review is a FULL AUDIT from A to B (set by Yasin 2026-11-22), not a spot check: the reviewer audits the whole change end to end, from the first line changed to the live result: every file touched, the money numbers on the real backup, the tests, the phone-size browser test, this file, and the live site after the push. Claude fixes what it finds, then has the reviewer re-audit. Full rule set: `yb-dashboard-rules` skill.

v152o: `planRoutedInCycle` (calc.js) no longer drops everything added before a pocket's last spend. Each spend/move-out now uses up the most recent counted top-ups (moves in, repayments, profit share) first; Money-In splits and carpool fares are unchanged. Fixes Ee90 showing R0 saved when it held R208. Regression tests in tests/money-math.mjs.

- v152p: planRoutedInCycle also counts carpool fares paid straight into ANY plan card (not only source:'carpool') and hand top-ups made with the pocket Add button (savingsDepositId); Money In split amounts coerced to numbers. New tests/plan-scenarios.mjs (30 checks: cycle boundaries, early/late salary, top-up/spend matching).

- v152q: planRoutedInCycle: spends use the pocket's older money (deposits dated before the cycle start) first; only the excess cancels this cycle's top-ups. Kept is capped at the pocket balance (not for Masud monthly 'mm48mhq'). Masud savings case is a test.

- v152r: pocket cards: removed inline opacity:0 from collapsed cards (it overrode .expanded, so opened cards were blank).

- v152s: Fuel statement PDF now shows Budget and Budget left/over for a pay cycle (25th to 24th), same number as the Fuel card (budget minus petrol + Uber). Logic in core.js `_fuelStatementBudget` (tested in tests/money-math.mjs). Which ranges get the row was widened in v152t (below): finished cycle or current cycle so far; other custom ranges get none.

- v152t: Fuel statement budget row also covers the current pay cycle so far (range starts on a 25th and ends on or before that cycle's 24th; label 'BUDGET LEFT SO FAR'). It was missing for 25 Oct to 22 Nov. Other custom ranges still get none.
- v152v: Home "Needs attention" cash-flow figure fixed. `_heldCashFlowAdj` (borrow.js) now caps a held pocket's inflow by balance PLUS this month's spends out of it, so money held for Tariq that was later spent no longer counts as income (Nov 2026 showed a fake R12 986,18 surplus; real net is -R1 013,81 before salary lands).
- v152u: Fuel statement budget row also shows when the range ends on the 25th (e.g. 25 Oct to 25 Nov). Spend dated after the cycle's 24th is left out of the budget sum (`_fuelCycleEnd` in core.js); the TOTAL SPENT figure still counts it. Ranges ending after the 25th still get none.
- v152y: push moved from core.js to push.js. One device owns the push address: a claim `{id, claimedAt}` in device-only `yb_push_owner_v1`, also saved as `deviceId`/`claimedAt` inside `yb_push_subscription`. Each Enable stamps a new `claimedAt` (device clock); checks keep it. Set by Enable, or claimed when the browser's address matches a cloud record with no id. A device gives up only when the cloud has another id with a NEWER `claimedAt`. After the first successful cloud pull, and when the app becomes visible, the owner compares the SERVER copy with its live address: it re-subscribes if gone, saves if the cloud differs, and replaces it if the Worker recorded 404/410 for it (`yb_prayer_push_state_v1.lastError`). Nothing can be repaired while the app stays closed. Test renews once on 404/410. `fbPushAll` skips the push key. Worker (not in repo) must write `lastError`/`lastOk`.
- v152y: SHARED WEB ADDRESS. YB Maps lives on the same github.io origin. Only unregister the service worker whose scope is this app's, and only delete caches starting `my-dashboard-`. Removing the registration kills the push address.
- v152z: deleting a held pocket that has history archives it (confirm first); clearing "Held for" asks first. Both guard `_heldCashFlowAdj`/`_heldSpendAdj`, which read the flag live from the pocket (`_okToClearHeld`, savings.js).
