# Plan: LazySpec's look for LazyBicep (0.6.0)

Status: proposal of 05.12.2026. The look was chosen from mockups the same day (direction B, with the catalog
pane, the costs and the deploy pages); the mockups are in `images/vscode-look/`. Nothing built yet.

## The goal

LazyBicep looks like LazySpec: the same colours, the same kind of views and the same Netmedia banner. It does not
copy LazySpec's features. Two surfaces change:

- **VS Code:** a setup view on the left, the project as a page in the editor, the catalog as a pane on the right,
  and runs as pages instead of VS Code's prompts at the top.
- **The terminal UI (`lazybicep`):** chips and progress bars in its current palette.

The kit's own behaviour does not change: every run is still `azure-setup.ps1 -Ui`, asking the same questions, and a
change is made only when the person says yes.

## Decided (05.12.2026)

1. **Direction B:** one setup view in the side bar (not native trees with a Details view at the foot).
2. **The project is a page in the editor**, with tabs, among them **Costs**.
3. **The catalog is its own pane**, on the right (the secondary side bar); the project page has no Catalog tab.
4. **Runs are pages** in the editor: one question at a time, with its steps and what it changes.
5. **Colours as LazySpec uses them** (changed 05.12.2026, at the release): Netmedia's red, green and amber in the
   shade for a light or a dark theme. Buttons, links, the selection and the section marks red; bars green; amber
   for open answers. High contrast keeps the theme's own colours (`lazybicep.*` as contributed colours, LazySpec's
   values). The mockups show the earlier blue.
6. **The terminal UI gets chips and bars** in the same release.
7. **No "last run"** on an environment: the kit keeps no record of runs, and 0.6.0 doesn't add one.

## VS Code

![The setup view, the project page and the catalog](images/vscode-look/setup-project-catalog.png)

### The setup view (left)

A webview view, `lazybicep.setup`, replacing today's Project tree:

- **The project:** its title, the state of its environments as dots (complete, open), the map's path, **Open the
  project** (red), Validate, Generate and Refresh as icons, a bar *n of 5 environments set up*, and three stat
  cards (resources, apps, repositories).
- **Environments:** one row each with its state icon and the actions that fit: Prepare answers (open answers);
  Plan, Start and Deploy (complete); + Set up (not set up). The selected one is the environment the project page
  names its resources for.
- **The map:** the layers with their counts (opening the project page at that layer) and **Add resource**.
- **Deploy groups:** the repositories and their apps, and + New deploy group.
- **The banner** at the foot: *LazyBicep 0.6.0 by Netmedia · netmedia.agency · ? help and keys*, as in LazySpec.

The welcome states (no kit, an older kit, no folder) stay as they are (`viewsWelcome`), shown before the view.

### The project page (editor)

A webview panel, one per project, with tabs:

| Tab | What it shows |
|---|---|
| Resources | the map's resources by layer, as cards: key, title and kind, the name in the selected environment, Source (the line in `infra.map.json`). A card opens in place: runtime, identity, what it uses (with the role), how it deploys. |
| Connections | the map's connections: from, to, the role or setting it gives. |
| Environments | a card per environment: its answers bar, Azure subscription, resource group and budget; Deploy, Plan, Dry run, Start, Answers. An open environment lists the answers only the person knows ("Only you know these") with Prepare answers. Not set up: one line with Set up. |
| Deploy groups | a card per group (below). |
| Costs | the monthly estimate of each environment side by side (below). |

The toolbar: Add resource, Generate, Validate, Remove, and on the right the environment whose names are shown.

![The Environments tab](images/vscode-look/environments.png)

#### Deploy groups

![The Deploy groups tab](images/vscode-look/deploy-groups.png)

A card per group: its repository, folder (its workflows there), the workflow that deploys all its apps, the group it
deploys after when all are deployed together, and its apps with their workflows and source folders. On the right
its environments as chips: ✓ SET UP (with its app registration), NEXT START (made by the environment's next
start), NOT SET UP. On each card **Deploy to test** (the environment selected in the setup view), edit and remove;
in the toolbar New deploy group, Move an app and Deploy all. A project of one repository shows its one group
(`main`) the same way, with New deploy group. In the setup view, each group has its Deploy button.

#### Costs

![The Costs tab](images/vscode-look/costs.png)

- **On top, a card per set-up environment:** its estimate a month, and its budget as a bar (the share of the budget
  the estimate takes; mails at 80 % and 100 %, as the setup sets). An environment without a budget answer says so.
- **The table:** each priced resource with its size and amount in each environment, and the total; resources that
  share a price (the apps on a plan, the monitoring) on one line, as the setup's estimate shows them.
- **Under it** the notes of the estimate (logs beyond the free amount, without VAT and discounts) and where the
  prices come from: prices.azure.com for the environment's region, or the kit's fallback list prices when it isn't
  reachable. **Prices again** fetches them anew.

### The catalog (right)

A webview view, `lazybicep.catalog`, the second view of the LazyBicep container. VS Code doesn't let an extension
place a view in the secondary side bar: it starts under the setup view, and the person drags it to the right once
(VS Code keeps it there). The guide says so.

- Every kind of `infra/catalog`, by layer, with a filter and **All / In the map**.
- On each kind: how many of it the map has, and **+** (Add resource with `-Kind <kind>`).
- Kinds that are never added alone are grey, with where they come from (Flex Consumption plan: with a function
  app; App identity: with each app; App registration: with the setup).
- The selected kind opens a card: its `about`, what it needs, what it asks (from the blueprint: `users.question`,
  `questions`), which resources of the map are of this kind, **Add to the map** and **Bicep** (its template).

### Runs as pages

![A run as a page](images/vscode-look/run-page.png)

Every interactive run (Add resource, Remove resource, Set up, Prepare answers, Dry run, Start, Deploy, the deploy
group changes) opens a page instead of VS Code's prompts. The run is the same `azure-setup.ps1 -Ui -<Mode>`; the
page is a new `Ask` for the existing `UiSession` (`src/protocol.ts`), so the protocol does not change:

- **Left, the steps:** the run's `steps` and `head` events, with the answers given so far.
- **Middle, the question:** one `ask` at a time as a card: `select` and `menu` as choices, `multi` as check boxes,
  `confirm` as two buttons (red for `danger`), `text` as a field with its default. Next, Back (`canBack`) and Cancel.
  The number of the question, never a total: the next question depends on the answer.
- **Right, what happens:** the run's notes of the current step (`note`, `ok`, `missing`, `cost`); at the end its
  `summary`.
- **Show the output:** the output channel, as today.
- Stop asks first, as today; one run at a time (`RunLock`).

#### A deployment

![Deploy as a page](images/vscode-look/deploy-page.png)

Deploy (an app, a group, or all) is the same page with a card per workflow run instead of the question: its
group and repository, the branch and the commit it deploys (`@ sha`, the message), the workflow and its apps, and
a chip: WAITING / AFTER BACKEND, RUNNING with the time it has run (counted by the page), DEPLOYED or FAILED with
the link to its Actions run. Before it starts, the cards show what will be deployed and the question to confirm
(production: type `deploy production`). A failed group stops the ones after it; those already deployed stay.

The plan page (`planView.ts`) and the DNS page (`runner.ts`) get the same look.

### What the extension needs from the kit

- **The names per environment:** read from each environment's answers file (`names`, which the setup saves at a
  dry run or a start), so the extension doesn't copy the naming rules. An environment not run yet shows no names
  ("named by the next dry run"). No kit change.
- **The costs:** a new `-Cost -Json` (offline, read-only): each environment's estimate rows, sizes, total and
  budget, made by the setup's own `Write-CostEstimate` from the saved answers, with prices.azure.com when it is
  reachable and the fallback list prices otherwise. One estimate for the page, the dry run and the start.
- **A deployment's progress:** the setup sends what it already notes (each run's repository, branch, commit,
  workflow and apps; started with its run id; its conclusion) as protocol events (`deploy`, `started`, `deployed`),
  added to `infra/UI-PROTOCOL.md`, so the page doesn't read the notes' text.
- **The catalog:** read from `infra/catalog/*.json` by the extension, as the tree reads the map today.

## The terminal UI

![Home](images/vscode-look/tui-home.png)

![Deploy groups](images/vscode-look/tui-groups.png)

The palette stays (it is LazySpec's); added are LazySpec's `chipOk`, `chipFaint` and `chipShared` styles:

- **Chips:** the selected environment's name as a chip in the right pane's title; its state as a chip (✓ COMPLETE,
  n OPEN, NOT SET UP); on the Deploy groups screen the environments' state (✓ SET UP, NEXT START, NOT SET UP).
- **Bars:** *Answers* as a bar with its percentage and *n of m* on Home.
- The banner at the foot of the left pane, as now.

The `-Frames` tests check the chips' text; `-Html` keeps the colours for the screenshots.

## Also in this release

- `infra/catalog/staticWebApp.json` has a raw line break inside a string (its build command, `"run": "npm ci`
  on line 28): PowerShell reads it, strict JSON readers (Node's `JSON.parse`, which the catalog pane uses) don't.
  Written as `\n`, with a test that every catalog file parses strictly.

## Steps

1. **The look:** `src/ui.ts` (LazySpec's base CSS on VS Code's theme variables, the line icons, the banner), the
   contributed colours, the plan and DNS pages in it. The catalog file fix.
2. **The setup view** replacing the Project tree; its commands as today's (the tree's context menus become its
   buttons). Tests: the view's HTML from a fixture map (unit), the commands still run (integration).
3. **The project page** with its tabs (Resources, Connections, Environments, Deploy groups, Costs);
   `-Cost -Json` (kit, with its test).
4. **The catalog pane.**
5. **Runs as pages:** the `Ask` of the page; every mode through it; Deploy with its run cards and the new
   protocol events. Tests: each ask kind answered from the page,
   Back, Cancel, Stop (unit with the fake kit; integration with `tests/fakes`).
6. **The terminal UI's chips and bars.**
7. **Release 0.6.0:** the screenshots (`docs/tools/screenshots.ps1`, VS Code and TUI), the developer guide (the VS
   Code chapter rewritten, *Moving the catalog to the right*), the Word edition, CHANGELOG, `kit.json` and the
   extension's version, the vsix; the guide to the Knowledge Base.

Steps 1 to 6 are one pull request to `develop`; the release (7) is a second.
