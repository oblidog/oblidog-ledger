## v0.28.1 (2027-01-02)

### Fix

- **deps**: patch js-yaml and ws denial-of-service vulnerabilities (#803)

## v0.28.0 (2027-01-01)

### Feat

- **integrations**: surface category data and schema proposals (#791)

### Fix

- **forms**: unmount discarded confirmation before subsequent touch (#800)
- **forms**: show category and obligation guidance in context (#792)

## v0.27.0 (2026-12-27)

### Feat

- **integrations**: review and activate category schema proposals (#787)
- **integrations**: allow registration of initial category data schemas (#786)
- **obligations**: use a readiness switch when creating obligations (#782)

### Fix

- **onboarding**: show setup in empty list results (#781)

## v0.26.7 (2026-12-24)

### Fix

- **security**: patch es-toolkit and domutils Dependabot alerts (#772)

## v0.26.6 (2026-12-24)

### Fix

- **demo**: show read-only integration settings (#769)
- **obligations**: keep selected billing months next to the picker (#768)
- **obligations**: align the edit dialog with creation (#767)
- **onboarding**: guide the first bill through regular forms (#766)
- **demo**: open a saved payment without a preview mode (#765)
- **categories**: render categories as a list on mobile (#761)
- **categories**: move payment shortcuts out of category rows (#760)
- **email**: simplify daily and monthly report copy (#758)
- **i18n**: clarify native date and month fields (#759)
- **analytics**: distinguish estimated bills from recorded costs (#754)
- **forms**: confirm before discarding unsaved changes (#753)

## v0.26.5 (2026-12-22)

### Fix

- **deps**: patch vulnerable semver transitive dependencies (#752)

## v0.26.4 (2026-12-21)

### Fix

- **deploy**: support standalone PostgreSQL 19 upgrades (#749)
- **forms**: explain invalid values and obligation conflicts (#742)
- **obligations**: reset the creation form after saving (#740)
- **deps**: bump pydantic-settings (#718)

### Refactor

- **obligations**: reorganize the manual creation form (#739)
- **categories**: share the create and edit dialog layout (#733)
- **ui**: share responsive form dialog layout (#730)

## v0.26.3 (2026-12-15)

### Fix

- **security**: bump cross-spawn to 7.1.1 (#722)

## v0.26.2 (2026-12-04)

### Fix

- **security**: patch vulnerable Bun transitive dependencies (#712)

## v0.26.1 (2026-11-29)

### Fix

- slim down the backend container image (#701)

## v0.26.0 (2026-11-28)

### Feat

- **onboarding**: simplify the empty dashboard and persist guide visibility (#688)
- separate planned payment workflows and reflect them in weekly reports (#687)

### Fix

- **categories**: improve the desktop edit dialog layout (#690)
- **obligations**: keep desktop actions within their column (#689)

## v0.25.0 (2026-11-22)

### Feat

- track scheduled and automatic payment execution (#683)

### Fix

- **api**: bound production request bodies before parsing (#681)

## v0.24.3 (2026-11-19)

### Fix

- **deps**: update email preview tooling to patched Next.js (#677)
- **deps**: bump the web-stack group with 12 updates (#674)

## v0.24.2 (2026-11-15)

### Fix

- **deps**: bump opentelemetry-api from 1.45.1 to 1.45.2 (#669)

## v0.24.1 (2026-11-14)

### Fix

- **deps**: bump dnspython from 2.9.0 to 2.9.2 (#666)

## v0.24.0 (2026-11-14)

### Feat

- **demo**: seed four previous billing months and planned payments (#658)
- **obligations**: filter by multiple billing periods (#641) (#649)

### Fix

- **deps**: bump the web-stack group with 17 updates (#657)
- **validation**: restrict new billing periods to 1970-2199 (#651)

## v0.23.0 (2026-11-09)

### Feat

- **onboarding**: guide setup from the dashboard (#644)
- **onboarding**: guide users to the first scheduled payment (#643)
- **dashboard**: pair due calendar with payment forecast (#633) (#638)
- add dashboard Due Calendar (#632) (#634)
- **onboarding**: guide users to their first recurring payment (#629)

### Fix

- **categories**: keep the actions menu open during refresh (#646)
- **obligations**: restore table filters and quick payment (#640)
- **i18n**: localize system labels and billing periods (#631)
- **onboarding**: isolate drafts and reconcile resumed setup (#630)
- **auth**: clear session queries after leaving protected views

## v0.22.1 (2026-11-03)

### Fix

- **security**: patch minimatch, glob and follow-redirects (#621)

## v0.22.0 (2026-11-03)

### BREAKING CHANGE

- Remove the legacy workbook importer, including the ledger GET/POST /api/v1/ledgers/{ledger_id}/legacy-import endpoints and the legacy_import System Run task. Remove DROPBOX_API_KEY, LEGACY_IMPORT_MODE, LEGACY_IMPORT_LEDGER_ID, LEGACY_IMPORT_CONFIG_PATH, and importer YAML bind mounts from deployment configuration. Dropbox credentials are no longer required. The database migration drops only legacy_import_job and its job execution history. Previously imported obligations, categories, payment history, persisted legacy source values, and historical System Runs remain available. Downgrade recreates an empty job table and cannot restore discarded job history. See docs/self-hosting.md#upgrading-from-the-legacy-workbook-importer for upgrade instructions.

### Feat

- **dashboard**: surface cross-period needs-attention overview (#614)

### Fix

- **reports**: clarify weekly payment amounts and progress (#617)

### Refactor

- **legacy**: remove legacy import (#616)
- **integrations**: emphasize failures and simplify status list (#615)
- **obligations**: lead bill details with payment context (#612)

## v0.21.4 (2026-11-01)

### Fix

- **version**: identify Vercel builds in the footer (#603)
- **obligations**: restore active category and status badges (#596)

### Refactor

- **demo**: simplify login messaging and entry action (#602)
- **ui**: unify ledger page headings and tools (#597)
- **obligations**: simplify filters and emphasize unpaid items (#595)
- **analytics**: compare costs across recorded periods (#594)

## v0.21.3 (2026-10-30)

### Fix

- **deps**: remove vulnerable deepmerge and update fast-uri (#583)

## v0.21.2 (2026-10-29)

### Fix

- **deps**: bump filelock from 3.25.2 to 4.2.1 (#580)

## v0.21.1 (2026-10-22)

### Fix

- **deps**: resolve reported Bun and Python security alerts (#558)

## v0.21.0 (2026-10-22)

### Feat

- **i18n**: add German UI and email localization (#540)

## v0.20.3 (2026-10-21)

### Fix

- **deps**: update vulnerable Python dependencies (#543)

## v0.20.2 (2026-10-17)

### Refactor

- **demo**: expose read-only feature previews and compact demo indicator (#537)
- **frontend**: split category and obligation workspaces (#534)

## v0.20.1 (2026-10-16)

### Fix

- **deps**: bump virtualenv from 21.2.0 to 21.7.13 (#525)

## v0.20.0 (2026-10-16)

### Feat

- **reports**: redesign weekly overview with React Email (#519)
- **i18n**: localize scheduled reports and transactional emails (#518)
- **i18n**: stable API error codes and localized client errors (#517)
- **i18n**: translate the application interface into Polish (#516)
- **i18n**: add EN/PL foundation and user language preferences (#515)

### Refactor

- **email**: migrate transactional emails to React Email (#520)

## v0.19.0 (2026-10-15)

### Feat

- **reports**: redesign the daily digest with React Email (#507)
- **email**: add React Email design system and safe Jinja export (#506)

### Fix

- **notifications**: handle uncertain scheduled report delivery outcomes (#499)

### Refactor

- **categories**: consolidate category data record queries (#498)
- persist and display integration run history with retention (#495)

## v0.18.1 (2026-10-09)

### Fix

- **config**: require explicitly configured SECRET_KEY (#475) (#488)
- **frontend**: align toast theme and opaque desktop header (#474) (#487)

## v0.18.0 (2026-10-08)

### Feat

- **notifications**: add independent user report toggles (#482)
- **ledgers**: configure holiday calendars and default currency (#468)

### Fix

- **frontend**: scope obligation spinner to the active tile (#467)
- **categories**: share holiday-aware schedule preview with obligation generation (#466)

### Refactor

- **frontend**: streamline mobile obligation actions (#465)
- **categories**: show and apply counterparties to current obligations (#464)

## v0.17.1 (2026-10-06)

### Fix

- **obligations**: allow draft confirmation and confirm payment actions (#457)
- **deps**: bump emails (#454)

## v0.17.0 (2026-09-27)

### Feat

- **demo**: cap shared data and add read-only fallback (#273) (#446)
- **demo**: protect manual reset and configure daily Vercel Cron (#278) (#440)
- **demo**: prepare FastAPI Preview for Neon (#431)

### Fix

- **demo**: use direct Neon URL for hosted reset (#445)
- **auth**: allow Swagger token login with browser session (#443)
- **backend**: show Oblidog version and favicon in API docs (#439)
- **frontend**: hide Analytics from mobile bottom navigation (#438)

### Refactor

- **frontend**: improve obligation details dialog with tabs (#447)

## v0.16.1 (2026-09-22)

### Fix

- **demo**: hide TanStack devtools in screenshots (#428)

## v0.16.0 (2026-09-22)

### Feat

- **demo**: enrich canonical seed dataset (#411)
- **ops**: add standalone Docker Compose deployment (#409)

### Fix

- **auth**: strengthen password reset token fingerprints (#424)
- **demo**: keep overdue obligations representative (#420)
- clean up repository type and format checks
- **demo**: show all obligations and use EUR (#416)
- **ops**: harden standalone deployment installer (#410)
- hide floating-point noise in category data deltas (#408)
- **ops**: add database-aware readiness checks (#407)
- **auth**: make password reset tokens single-use (#406)
- **auth**: move browser authentication to HttpOnly cookies (#405)
- **auth**: invalidate sessions after password changes (#404)

### Refactor

- **demo**: add local counterparty logos (#415)
- **analytics**: focus page on component history (#412)
- **analytics**: add selectable component history matching (#403)

## v0.15.0 (2026-09-19)

### Feat

- **notifications**: report unhealthy integrations (#397)
- **notifications**: summarize meaningful daily activity (#394)

## v0.14.0 (2026-09-18)

### Feat

- **api**: return component upsert mutation result (#385)
- **frontend**: add obligation action history (#369)
- **frontend**: show active filters as removable badges (#366)

### Fix

- ignore decimal scale in action log diffs (#389)
- **frontend**: move integration data access to integrations (#388)
- **frontend**: move integration data to a dedicated page (#365)
- **categories**: make CSV export compatible with Excel (#364)

## v0.13.0 (2026-09-13)

### Feat

- **analytics**: compare obligation components across periods (#357)
- **components**: present obligation components in a table (#356)
- **category-data**: export history to CSV (#355)
- **frontend**: display application version (#354)
- **categories**: show category data differences (#353)
- **frontend**: add user invitation management and activation (#352)
- **auth**: replace direct user creation with invitation flow (#351)
- **obligations**: add append-only action log (#349)
- **frontend**: simplify integration details layout (#348)

## v0.12.4 (2026-09-12)

### Fix

- **integrations**: type integration context response (#343)
- **frontend**: render category date-times in local timezone (#342)

### Refactor

- **api**: address integration obligations by period (#344)

## v0.12.3 (2026-09-11)

### Fix

- **integrations**: derive record sources from context (#338)

## v0.12.2 (2026-09-11)

### Refactor

- simplify integration model (#333)

## v0.12.1 (2026-09-11)

### Fix

- **analytics**: show payment progress by amount (#329)
- **analytics**: use theme color for period totals (#328)
- **frontend**: humanize category date-time values (#327)

## v0.12.0 (2026-09-10)

### Feat

- **frontend**: add Counterparty catalog management (#304)

### Fix

- **deps**: move shared options to Playwright update group (#322)

## v0.11.0 (2026-09-09)

### Feat

- **frontend**: expose obligation counterparty assignments
- **frontend**: expose category counterparty assignments
- **frontend**: add obligation counterparty assignments
- **frontend**: add category counterparty assignments
- **frontend**: add counterparty autocomplete
- **frontend**: add counterparty logo
- **frontend**: add counterparty API helpers
- **counterparties**: include counterparty in obligation responses
- **counterparties**: expose counterparty on obligations
- **counterparties**: export assignment schema
- **counterparties**: add category and obligation assignments
- **counterparties**: add assignment schema
- **counterparties**: inherit category counterparty on obligation creation
- **counterparties**: register counterparty routes
- **counterparties**: export counterparty schemas
- **counterparties**: implement counterparty API
- **counterparties**: implement counterparty service
- **counterparties**: expose category counterparty
- **counterparties**: define counterparty schemas
- **counterparties**: add counterparty migration
- **counterparties**: link obligations to counterparty
- **counterparties**: link categories to default counterparty
- **counterparties**: export counterparty model
- **counterparties**: add global counterparty model

### Fix

- **frontend**: avoid duplicate obligation labels in counterparty panel
- **frontend**: avoid duplicate category labels in counterparty panel
- **frontend**: correct counterparty test API URL
- **frontend**: normalize obligation counterparty callback
- **frontend**: normalize counterparty mutation callback
- align counterparty model with case-insensitive uniqueness
- enforce case-insensitive counterparty names
- handle partial counterparty updates and name conflicts
- preserve omitted counterparty fields on patch
- make counterparty patch partial

### Refactor

- **frontend**: make Counterparty selection contextual (#296)
- **counterparties**: assign category counterparty explicitly

## v0.10.0 (2026-09-09)

### Feat

- add Counterparty UX (#292)

## v0.9.0 (2026-09-09)

### Feat

- **integrations**: add monitoring and owner configuration UI (#283)
- add integration registry and health reporting (#282)

## v0.8.0 (2026-09-07)

### Feat

- **demo**: add demo credentials and UI (#265)
- **demo**: add backend security restrictions (#263)
- **demo**: add reusable relative-date demo seed (#261)
- **notifications**: add weekly monthly overview report (#254)
- **categories**: render schema-driven data history table (#244)
- **categories**: filter data records by schema version (#241)
- **categories**: expose category data schema version history (#238)

### Refactor

- **categories**: move custom data history to dedicated page (#243)

## v0.7.9 (2026-09-07)

### Fix

- **obligations**: confirm issue date when marking ready (#264)

## v0.7.8 (2026-09-06)

### Fix

- code scanning alert no. 1: Workflow does not contain permissions (#253)

## v0.7.7 (2026-09-06)

### Refactor

- **analytics**: add category cost donut (#235)

## v0.7.6 (2026-09-06)

### Fix

- **analytics**: make charts readable on mobile (#231)
- **deps**: clean up dependency lockfiles (#228)

## v0.7.5 (2026-09-05)

### Fix

- **analytics**: contain payment schedule chart on mobile (#225)

## v0.7.4 (2026-09-05)

### Fix

- potential fix for code scanning alert no. 24: use of a broken or weak cryptographic hashing algorithm on sensitive data (#221)

## v0.7.3 (2026-09-05)

### Fix

- potential fix for code scanning alert no. 23: Insecure randomness (#220)

## v0.7.2 (2026-09-05)

### Refactor

- **branding**: update backend and OpenAPI identity (#214)

## v0.7.1 (2026-09-03)

### Fix

- 189-mark-error-lifecycle-semantics (#192)
- **notifications**: use business calendar for daily reports (#191)

### Refactor

- **obligations**: estimate missing amounts from history (#194)

## v0.7.0 (2026-09-02)

### Feat

- **categories**: add minimal JSON editing for data schemas (#179)

## v0.6.2 (2026-09-02)

### Fix

- **categories**: move data schema builder to a dedicated page (#173)

## v0.6.1 (2026-09-01)

### Fix

- **system-run**: show step execution details (#168)
- **ci**: pin uv version in playwright workflow

## v0.6.0 (2026-08-31)

### Feat

- **reports**: send daily obligation digest (#160)
- **notifications**: track scheduled report deliveries (#158)
- **system-run**: add manual execution history UI (#154)
- **system-run**: add production scheduler runner (#153)
- **system-run**: add orchestration core (#150)

### Fix

- **system-run**: deploy production scheduler (#156)
- **analytics**: contain category history chart on mobile (#152)

## v0.5.0 (2026-08-29)

### Feat

- **analytics**: add ledger dashboard (#135)
- **analytics**: add period totals endpoint (#134)

### Fix

- validate integration OpenAPI client generation (#143)

## v0.4.0 (2026-08-28)

### Feat

- **analytics**: add remaining period cashflow (#129)
- **analytics**: add category amount history (#128)
- add responsive authenticated navigation (#124)
- manage obligation components (#123)
- add obligation components (#121)

### Fix

- **tests**: use secure randomness for passwords

## v0.3.0 (2026-08-25)

### Feat

- **categories**: add category management table (#108)
- show category data record history
- expose category data schema metadata (#103)
- use category codes in integrations (#101)
- add category custom fields builder (#98)
- add schema-validated category data (#94)

### Refactor

- store category data records (#105)

## v0.2.1 (2026-08-23)

### Fix

- **ci**: upload canonical OpenAPI asset name

## v0.2.0 (2026-08-23)

### Feat

- **categories**: improve obligation schedule UX (#77)
- **categories**: simplify obligation recurrence configuration (#75)

## v0.1.0 (2026-08-22)

### Feat

- add obligation integration endpoints (#55)
- add ledger-scoped integration API keys (#50)
- **release**: automate version bumps on main (#52)

### Fix

- **ci**: allow explicit release image dispatch
- **ci**: finalize releases after release PR merge
- **ci**: prepare releases through pull requests
- **ci**: stabilize release version detection

## v0.0.1a4 (2026-08-21)

### Fix

- **ci**: publish container images under the repository owner

## v0.0.1a3 (2026-08-21)

### Feat

- **system-run**: add obligation ensure controls
- **system-run**: add legacy import controls
- **legacy-import**: add asynchronous workbook migration

### Fix

- **backend**: resolve email typing errors
- migrate TanStack Table to v9

## v0.0.1a2 (2026-08-19)

### Feat

- **obligations**: complete ledger obligation workflow

## v0.0.1a1 (2026-08-16)

### Feat

- **deploy**: add production runtime configuration
- **deploy**: add production runtime configuration
- **deploy**: add production runtime configuration

## v0.0.1a0 (2026-08-16)

### Feat

- **ledger**: enforce immutable category codes
- **categories**: require codes and currencies
- **categories**: add recurrence configuration
- **ledgers**: add ledger settings management
- **frontend**: manage ledger member access
- **backend**: manage ledger member access
- **frontend**: share ledgers by email
- **backend**: share ledgers by email
- **frontend**: add ledger settings workspace
- **frontend**: add archived data visibility toggle
- **categories**: enforce four-letter category codes
- **categories**: add category editing
- **frontend**: add category group editing
- **categories**: add category group editing
- **domain**: move obligation configuration to categories
- **frontend**: add ledgers and categories UI
- add ledger and category management APIs
- **backend**: add obligations ledger domain foundation
- initial commit
- initial commit

### Fix

- improve logo asset accessibility
- **categories**: prevent editing immutable codes
- **categories**: remove deletion confirmation hint

### Refactor

- **frontend**: simplify ledger workspace header
- **backend**: migrate auth and users to sqlalchemy and pydantic
- clean up github workflows
- clean up template auth and demo domain
- clean up template auth and demo domain
