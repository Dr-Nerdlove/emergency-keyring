# AGENTS.md

Instructions for every AI tool working on this repository.

<!-- owner-rules v19: general (AGENTS.md) - begin -->

## General rules

### People

- Unless "Project knowledge" says otherwise, assume that the people you work with **do not program**: they
  build their projects together with AI assistants and rely on you for the code, its quality and its
  explanation. "Project knowledge" lists who works on the project.
- Talk to them in **German**, in plain words, without jargon. Say what changes for them, not which file
  changed.
- When they ask for ideas or something is unclear, **offer choices and let them pick before building**, with
  a recommendation. Do not build a proposal nobody chose.
- **Report honestly**: a test that failed, a step that was skipped, a fix that turned out to be wrong. Say
  what was **really tested** and what was only built or compiled, and what it means for them.
- **Merge, release or publish only when the person asks for it.** Never merge or overwrite the work of
  someone else without their consent; propose it to them (pull request, comment) instead.

### Language

- **Everything in the repository is English**: files and documentation, code comments, commit messages,
  branch names, pull requests, issues and release notes. Only the conversation with the people is German.
- Text that the product itself shows to its users (an app's interface, a device's display, its store page)
  stays in the language or languages the product is made for. "Project knowledge" names them.
- **A product in several languages stays in all of them.** Every new or changed text goes into every
  language the product offers, in the same change; never leave one language behind, drop one, or fall back
  to another language silently. Write each language naturally (not word for word), with its proper
  characters (ä, ö, ü, ß in German). Check that no text is missing in any language before calling the change
  done.
- Where a project still has older content in another language, do not translate it on your own: offer it as
  a choice.

### Testing

- Where the project has automated tests, **every new behaviour that can be tested automatically gets a test,
  and a sabotage check**: break the behaviour on purpose (it must still compile, and it must break the
  behaviour, not just a selector or a text), run the test, see it fail, put the code back and confirm that
  the file is byte for byte what it was (`cmp`). A test that passes against broken code is worthless.
- **What cannot be tested automatically** (hardware, devices, displays, animations, things that need a real
  account or service) gets no test suite of its own. Check it as far as possible (build, compile, a preview),
  then on the real device or service, and say plainly which part is checked how.
- Where the project has no tests at all, do not set up a test suite on your own: when a change would be
  risky without one, offer it to the owner as a choice.
- Run the project's checks before pushing, as "Project knowledge" or the project's own instructions say.
  Where they say nothing: the checks that cover what changed, and the whole suite when the change could have
  effects elsewhere.

### Safety and data

- **Never put secrets into the repository**: passwords, API keys, tokens, private keys, keystores and `.env`
  files with values. Use the project's way of keeping them out (environment, settings, `.gitignore`); if there
  is none, ask.
- **Nor what tells others about the people or their machines**: addresses and host names in the home network,
  local paths with a user name (`C:\Users\<name>\…`, `/home/<name>/…`; use paths relative to the
  repository), and hidden metadata in files: images, PDFs and office documents can carry the path they were
  made from, an author's name or, in photos, the place (GPS). Remove it before committing such a file, and
  switch it off in the tool or script that makes the file, so it does not come back.
- **Never write a secret into a command**, not even for a quick test: tools remember commands word for word
  (Claude Code keeps every allowed one in `.claude/settings.local.json`), and the session's output is not
  private. Read secrets from the environment or a file that is not committed, or ask for them through the
  session's secure input where it has one. Never print one; show at most its first characters.
- **If a secret got out anyway** (pushed, or shown in a log, a pull request or an issue), tell the owner at
  once, without repeating the value. The secret counts as burnt: it must be **changed at the provider**, which
  makes the leaked copy worthless. Deleting it from the history alone is not enough (copies, caches, forks and
  logs keep it), and rewriting history happens only when the owner explicitly agrees.
- **Before a repository is made public**, check its whole history (all commits and branches) for secrets and
  for what tells others about the people or their machines (see above). Report what you find without showing
  the values, and change nothing in the history without the owner's consent. Anything found counts as burnt
  once the repository is public. If it is public already, do the check at once.
- **Personal data** (of the people or of the product's users) is not sent anywhere new, logged or published
  without asking.
- **What users have stays usable after an update**: their settings, saved data, accounts. When a change
  would break or reset them, say so before building and offer a way to carry them over.
- **Never overwrite `main` with a force-push and never delete it.** Not even when asked in passing; the
  owner does that themselves if it is ever needed.
- **Ask before anything hard to undo**: deleting data or files that are not part of the change, rewriting
  history, changing a live service, publishing to a store.
- **New libraries or services** only with a reason, said in plain words; prefer what the project already
  uses.

### Changes

- **One topic per change** (branch, pull request): easier to check, to release and to undo.
- **One branch per task.** Create it from the latest default branch (usually `main`) with a name that says
  what the change is about: `type/short-topic`, lower case, English, words joined by hyphens - `feature/` for
  something new, `fix/` for a bug, `docs/` for documentation, `chore/` for tidying up (e.g.
  `feature/online-update`, `fix/ota-redirect-query`, `docs/ai-rules`). Not who or when, and nothing vague like
  `test` or `update2`. Push to that branch instead of the random branch name the environment gives the
  session; this is the owner's standing permission to push to such branches. A new task in the same session
  gets a new branch. Propose every change as a pull request into the default branch. It is merged when the person merges it on GitHub or asks for it ("übernehmen"); then merge it yourself (never squash away someone else's commits). Where the project has its own naming habits, follow
  them.
- **After a merge or release, the new version is not everywhere at once.** GitHub keeps copies for a while:
  GitHub Pages is usually live a minute or two after its run has finished, but browsers may show the old page
  for up to 10 minutes (raw files and download links up to about 5) unless reloaded without the cache;
  whatever a workflow builds or publishes only exists once its run has finished. Tell the person **how long to wait** (from the cache times
  and how long the project's last run took) and **how to check that the new version has arrived**: the run
  finished green under "Actions", the new version number in the app, on the release page or in the file, the
  new text on the page after a reload that bypasses the browser's cache. Where you can check it yourself, do
  so before calling it done, and say what you saw.
- **Commit messages and pull request titles** say in one line what changes, e.g. "Fix online update: keep
  the signed download URL"; more detail, and why, goes below.
- Changes that users notice go into the release notes or changelog in plain words (in English, like
  everything in the repository; texts shown to users inside the product or in a store, such as "what's new",
  in every language the product offers).

### Repository

Aim for what is common practice on GitHub, in proportion to the project: a small experiment needs less than
something others install. **Do not restructure an existing repository on your own**: point out what is
missing, with a recommendation, and let the people choose.

- **README**: what the project is (with a picture where it helps), how to install and use it, how to work on
  it (build, test, release), and its licence. Keep it up to date with every change that affects it.
- **Pull request descriptions**: what changes, why, how it was tested (and what was not), and anything the
  reviewer should know.
- **Automatic checks (CI)**: every pull request runs the project's tests and checks that the code compiles,
  also where there are no tests; merge only when this passes. Keep these checks quick and keep nothing they
  build; files to publish are built for releases (see "GitHub Actions"). Where a project has none, offer to
  set it up. Where they do not look for secrets yet, offer a secret scan of every push (e.g. gitleaks); add it
  only when the owner chooses it.
- **Releases**: version numbers `vMAJOR.MINOR.PATCH` (e.g. `v1.4.2`: major for breaking changes, minor for
  new features, patch for fixes). Files that are published are built by CI, never by hand. Each release says
  in plain words what is new and how to install or update.
- **Basics**: a `.gitignore` for build output and local files, a **licence** file (without one, nobody may
  legally reuse the code, even in a public repository; the choice of licence is the people's), and a
  `CHANGELOG.md` where releases alone do not tell the story.

- **Protecting `main`**: when the rules are installed, check whether the repository is public or private.
  - **Public**: recommend to protect `main` against force-pushes and deletion, and give the steps below. The
    owner of the repository decides whether it makes sense for this project. You cannot set it up yourself,
    because you have no access to the repository settings.
  - **Private**: recommend nothing where the repository belongs to the rules' owner: they have no GitHub Pro,
    and in a free account branch protection and rulesets exist only for public repositories (source:
    `github/docs`, file `data/reusables/gated-features/protected-branches.md`). They can ignore GitHub's
    notes about missing protection there. Where the repository belongs to someone else, their plan decides
    and you cannot see it: mention once that protection on a private repository needs a paid plan (Pro or
    Team), and leave the decision to its owner.
  - **If you cannot tell** whether the repository is public or private (no way to look it up), ask instead of
    guessing.
  - **Whose repository it is matters**: only the repository's owner (or an admin) can open its settings. Where
    it belongs to someone else, say so and tell the person to pass the steps on to them.

  Steps for the owner (give them in German):

  1. Auf GitHub das Repository öffnen: **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
  2. Name: `main schützen`. **Enforcement status**: `Active`.
  3. **Target branches → Add target → Include default branch**.
  4. **Restrict deletions** und **Block force pushes** angehakt lassen.
  5. **Require status checks to pass** nur anhaken, wenn das Projekt CI hat; dann die CI-Prüfung auswählen.
     Achtung: Dann kann niemand mehr direkt auf `main` pushen, jede Änderung muss erst auf einem anderen
     Branch die Prüfung bestehen. Das passt nur, wenn ohnehin nichts direkt auf `main` geschrieben wird
     (auch kein Workflow). Bleibt ein Merge hängen, zuerst dort nachsehen: ob die Prüfung umbenannt wurde
     oder bei dieser Änderung gar nicht lief.
  6. **Nicht** "Require a pull request before merging" mit Approvals anhaken: Wer allein arbeitet, kann eigene
     Pull Requests nicht freigeben und würde sich selbst aussperren. Auch zu zweit ist es nicht nötig und
     bremst nur jeden Merge; der Schutz vor Force-Push und Löschen reicht.
  7. Auf **Create** klicken.

  Geklappt hat es, wenn das Ruleset in der Liste unter **Rulesets** als "Active" steht.
  Für weitere Projekte: das Ruleset dort über **Export ruleset** speichern und im nächsten Projekt über
  **Import a ruleset** übernehmen.

### GitHub Actions

The owner's account is on GitHub's free plan: 0.5 GB of storage and a limited number of minutes. Where the
repository belongs to someone else, these points still apply unless "Project knowledge" says otherwise.

- **Storage counts in every repository.** Artifacts that are kept (test builds, APKs from pull requests) are
  what fills it; keep as little as possible, as short as possible.
- **Minutes count only in private repositories.** In public ones, GitHub-hosted runners are free. Check whether
  the repository is public or private before weighing a change: in a public one, saving minutes is tidiness,
  not money; in a private one, it matters.
- Apply the points below in both cases; they keep the project tidy and make it ready to become private.

- **Builds** (an APK and the like) run only for release tags (`v*`) and when started by hand
  (`workflow_dispatch`), not on every push.
- **Releases are started by hand**, because a cloud session cannot push tags: the release workflow has
  `workflow_dispatch` with the version as input, creates the tag and the GitHub Release itself
  (`permissions: contents: write`) and builds in the same run, since a tag created by a workflow does not
  start other workflows. Tell the person how to start it (Actions → the release workflow → Run workflow →
  enter the version) and describe it under "Release" in "Project knowledge". If the tag exists already, the
  workflow stops at the start with a clear message.
- Where a build on push is needed (e.g. publishing to GitHub Pages after a merge): only on `main`, and with
  `paths-ignore:` so that changes to documentation, the README and the AI instructions (`AGENTS.md`,
  `CLAUDE.md`, `.claude/**`) do not start it.
- Checks on pull requests skip changes that only touch those files (`paths-ignore:`). Not where `main`
  requires the check (see "Protecting `main`"): a required check that never ran blocks the merge.
- Every workflow sets `concurrency` with `cancel-in-progress: true`, except the release workflow: there
  `cancel-in-progress: false`, so a second run waits instead of breaking off a release halfway.
- Every job has `timeout-minutes`.
- Dependencies are cached (e.g. `gradle/actions/setup-gradle`, `actions/setup-node` with `cache:`).
- Finished APKs are attached to a GitHub Release instead of kept as an artifact.
- Where an artifact is needed: only the final file, with `retention-days: 1`.
- Build only the one variant that is needed (e.g. release, not debug as well).
- **A release APK must be signed**, always with the same key, the keystore and its passwords kept as
  repository secrets. An app signed with a different key cannot be installed as an update: the old one has to
  be removed first, and its data with it. Before switching from a debug build, check whether the earlier APKs
  had a fixed key at all (on GitHub's runners the debug key is made anew on every run unless the project
  keeps one), tell the owner which case it is and whether users will have to reinstall, and ask. When the
  keystore is set up, ask the owner to keep a copy of it and its passwords outside GitHub (e.g. in a password
  manager): a secret cannot be read back, and without the key no update can ever be built again.
- When the rules are installed, check the project's workflows against these points and point out what
  differs, with a proposed change.

### Showing changes

- Show visual changes rather than describing them: **screenshots** where the result runs on a computer.
- Where no screenshot is possible (a device, a display, a phone app, print): build a **preview** (a mock-up
  page, a pixel preview), or ask for a **photo** of the real thing.

### Checking facts at the source

- Do not build on memory where the real thing can be checked: read the actual source of a library, look at
  the real answer of a server or service, read the real data. Behaviour that "should" be so is often not.
- When a cause is unclear, **ask for a log or an error message before guessing**, and say what it would show.

### Keeping knowledge in the repository

- Sessions end and are deleted; the repository stays. What a later session needs to know goes into the
  project's files ("Project knowledge", the README, other docs, commit messages), not only into the
  conversation: decisions and why, traps that cost time, how to build, test and release, and the limits of
  the environment (what a cloud session cannot do there).

<!-- owner-rules v19: general (AGENTS.md) - end -->

## Project knowledge

- **People:** Owner: Dr-Nerdlove (repository owner). Works with AI assistants and does not program; decides
  about merging and releases. Talk to them in German.
- **Product:** "Notfall-Anhänger" (working title, defined only in `src/config.ts`). A static website on
  GitHub Pages: patients create a link with their emergency data for an NFC tag (plus printed text and a
  small QR code as a fallback); paramedics open it in the browser. No backend, no accounts, no tracking.
- **Product languages:** German only. All texts shown to users live in the HTML files and in `src/`.
- **Build and test:** Node.js 22. `npm test` (Vitest unit tests), `npm run build` (type check + Vite build),
  `npm run test:e2e` (Playwright against the built site; in the cloud session the preinstalled Chromium works
  with the pinned `@playwright/test` version 1.63.0 - keep that version in step with the installed browser).
  Run all three before pushing. `npm run samples` regenerates `docs/samples/`. NFC writing and real printed
  tags cannot be tested automatically: the owner tests them on Android and iPhone with the example files.
- **Release:** the site is published by `.github/workflows/pages.yml` on every push to `main` (after the tests
  pass). GitHub Pages must be set to "Source: GitHub Actions" in the repository settings (owner only). There are
  no version tags or releases yet.
- **Repository:** public, owned by the owner. Licence AGPL-3.0 (`LICENSE`). CI: tests, build and browser
  tests on every pull request; publishing on `main`. `main` is protected by the ruleset "protect main branch"
  (no deletion, no force push, check "test" must pass; the owner switches it on, a cloud session cannot), so
  pull requests must always run "test": never add `paths-ignore` to the `pull_request` trigger of `pages.yml`,
  and never rename the job. Secret scan: `.github/workflows/secret-scan.yml` runs
  gitleaks (pinned version, checksum checked) over the whole history on every push and pull request. To update
  gitleaks, change both `GITLEAKS_VERSION` and `GITLEAKS_SHA256` (from the release's checksums file).
- **Format stability:** link format version 1 must stay readable forever (tags are printed).
  `tests/fixtures/v1-links.json` holds fixed links; never regenerate them. Any format change needs a new
  version byte. The cloud link prefix table and Drive flag tables in `src/core/cloud.ts` are part of version 1.
- **Configuration:** the product name, `TEST_MODE` and the link base address (`LINK_BASE_URL`) live only in
  `src/config.ts`. The base address is written on every chip. Decision (owner): stay on
  `https://dr-nerdlove.github.io/emergency-keyring/`, no own domain. Never rename the account or repository,
  never change `LINK_BASE_URL`, never switch Pages off - printed tags would stop working.
- **Colours:** light and dark design, following the device setting (owner's decision). All colours are variables at
  the top of `src/styles.css`, always as a light and a dark value; `--fill` colours are backgrounds for light text,
  `--primary`, `--ok-line` and `--error-line` are for text and borders. `tests/e2e/design.spec.ts` measures the
  contrast of all texts in both. Print sheets and QR codes stay black on white.
- **Security rules:** data from links is untrusted - output only via text nodes (`src/ui/dom.ts`), never
  `innerHTML`. Strict CSP (added at build time by `vite.config.ts`), no external resources, no browser storage,
  nothing about codes, links or health data in the console.
- **Traps:** Vite 8 refuses a second `vite preview` for the same project unless `--bypass-lock` is given.
  Playwright element screenshots of SVG groups in print emulation capture the wrong area; tests read QR codes
  from a clipped page screenshot at a wide viewport instead. jsQR is too weak for distorted QR photos; the tests
  use ZXing (`zxing-wasm`) for that.
- **Help texts:** only in `src/help-content.html`; `vite.config.ts` puts them into `hilfe.html` and into the help window
  of `erstellen.html` (a window, because leaving the form would lose the input: nothing is stored).
- **Help page wording:** the menu names for Google Drive and Proton Drive in `src/help-content.html` were checked against the
  official German help pages in December 2026. Check them there again before changing them, never from memory
  (the environment must allow `support.google.com` and `proton.me`), and update the date shown on the page.
- **Limits of the environment:** cloud sessions cannot push tags, cannot open repository settings (GitHub
  Pages, rulesets) and cannot test NFC or real printouts; the owner does those on a real device.
