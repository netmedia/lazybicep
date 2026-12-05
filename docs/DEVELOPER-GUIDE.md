# LazyBicep — Developer Guide

How to install LazyBicep, add it to a project, and use it there. Reference for every script: `-Help` on the script, `?` in the UI, and `infra/LAZYBICEP.md`.

## Overview

LazyBicep (v0.6.0) keeps a project's whole Azure infrastructure in **one map** (`infra/infra.map.json`) and sets it up, checks it, changes it and removes it environment by environment, from a terminal UI, VS Code or plain PowerShell. Use it on every Netmedia project that runs on Azure.

What you get:

- **One source of truth** — the map lists the apps, databases, queues, vaults and telemetry, and how they connect (managed-identity roles, settings, deploy roles).
- **`main.bicep` is generated** from the map and the catalog. Never edit it by hand.
- **Safe runs** — every run does a what-if first and asks before each change; with complete saved answers, one summary (the destructive part in red) and one typed confirmation instead. A second run with the same answers changes nothing.
- **Agent-ready** — an agent prepares an environment's answers and checks them offline (`-Answers`, `-Validate`); a person starts it.
- **No secrets** — every app signs in as its own managed identity, Entra-only SQL, keyless Service Bus and storage, Key Vault for what remains, GitHub → Azure trust over OIDC.
- **Generated GitHub Actions** — deploy workflows per app and build/CI workflows, all from the map.
- **One setup across several repositories** — a solution split into a backend and a client apps repository stays one map: the apps are grouped by the repository they deploy from (deploy groups), and each group's workflows go to its repository.
- **Deploy from here** — the apps' workflows started on GitHub and watched, every repository in order, from the UI, VS Code or one command.
- **Cost estimate** — every mode shows the estimated monthly cost from Azure list prices (EUR by default).

The pieces:

| Piece | Where | What it does |
| --- | --- | --- |
| `initintoproject.exe` / `.ps1` | LazyBicep repo | Copies the kit into a project, or updates it |
| `lazybicep.exe` / `lazybicep.ps1` | Project root and `infra\` | Terminal UI over everything below |
| `azure-setup.ps1` | `infra\` | The engine: dry run, check, start, remove, add/remove resource, new project, deploy groups, deploy |
| `generate.ps1` | `infra\` | Builds `main.bicep` and `.github/workflows` from the map |
| `analyze.ps1` | `infra\` | Reads the solution and suggests resources |
| `import.ps1` | `infra\` | Reads existing Azure resource groups and suggests a map (read-only) |
| `route.ps1` | `infra\` | Tells a workflow which environment a branch deploys to |
| VS Code extension | `vscode\lazybicep.vsix` in the LazyBicep repo (`install-vscode.exe`), and on every GitHub release | Adds LazyBicep to a project and updates its kit; the setup view, the project page (resources, environments, deploy groups, costs), the catalog; the map with help, problems on their lines, the plan and its start, the UI's runs as pages |
| `install-vscode.exe` / `.ps1` / `.sh` | LazyBicep repo | Installs the VS Code extension in VS Code, Cursor, Windsurf, VSCodium |

Every script explains itself: run it with `-Help` (or `-h`). In the UI, `?` shows the keys of the current screen. Full reference: `infra/LAZYBICEP.md` in any project.

![LazyBicep lifecycle: setup, map, environments, change loops](images/diagram-lifecycle.png)

Everything before Start only writes files in `infra\`. Later changes go back through dry run and Start; Check shows drift without changing anything.

## Install from scratch (once per PC)

You need Windows PowerShell 5.1 or PowerShell 7, the Azure CLI, the GitHub CLI and a clone of the LazyBicep repo. No PowerShell modules.

1. Install the CLIs:

   ```powershell
   winget install Microsoft.AzureCLI GitHub.cli
   ```
2. Sign in to GitHub with an account that is **admin of the project repository** (the setup creates GitHub environments, variables and secrets):

   ```powershell
   gh auth login
   ```
3. Sign in to Azure (add `--tenant <tenant>` if the subscription is in another tenant). The Azure CLI's default subscription is the one LazyBicep uses:

   ```powershell
   az login
   az account set --subscription <name-or-id>
   ```
4. Clone the kit somewhere stable, e.g. next to your projects:

   ```powershell
   git clone https://github.com/netmedia/lazybicep D:\Development\Netmedia\LazyBicep
   ```
5. Use Windows Terminal (or the Windows 10+ console) so the UI's colours and box characters render.

Notes:

- The `.exe` files are thin launchers for the `.ps1` of the same name, so there is no execution-policy prompt and double-click works. They are not code-signed; SmartScreen may ask once on a new PC.
- In PowerShell, start them as `.\lazybicep.exe` (PowerShell never runs a program from the current folder by name alone). In cmd, `lazybicep` is enough.
- Rebuild the launchers with `.\build-exe.ps1` only when `launcher\launcher.cs` or the version changes.

## Add LazyBicep to a project

Run `initintoproject` from the LazyBicep repo, pointing at the project's `infra` folder. It copies the kit; nothing in Azure changes.

```powershell
cd D:\Development\Netmedia\LazyBicep
.\initintoproject.exe D:\Development\Netmedia\MyProject\infra -DryRun   # preview what is copied
.\initintoproject.exe D:\Development\Netmedia\MyProject\infra
```

- The folder is created if missing. If the target is not named `infra`, `infrastructure`, `iac`, `azure`, `bicep` or `deploy`, it asks: create `<Target>\infra` (Yes, default) or put the kit directly into `<Target>` (No).
- `lazybicep.exe` is also placed in the project root, so the UI starts from either place.
- **A solution in several repositories** (a backend repository and a client apps repository): the kit goes into the Netmedia workspace, the folder above them. `initintoproject` asks when you point it at a repository inside a workspace (in the repository, or in the workspace); `-Layout workspace` says it in advance. Then the repositories become deploy groups ([scenario 15](#15-a-solution-in-several-repositories-deploy-groups)).

```powershell
.\initintoproject.exe D:\Development\Netmedia\Shop\shop-backend\infra -Layout workspace   # the kit into D:\Development\Netmedia\Shop\infra
```

**Or from VS Code**, without a clone of LazyBicep: with the extension installed, open the project's folder. The LazyBicep Setup view offers **Add LazyBicep to this project**, which runs the extension's own copy of `initintoproject` (see [The VS Code extension](#the-vs-code-extension)).

What ends up in the project:

| Path | Owner | Commit? |
| --- | --- | --- |
| `infra/infra.map.json` | Project (created by New project) | Yes |
| `infra/naming.json` | Project (naming patterns, prefix, abbreviations) | Yes |
| `infra/environments/<env>.json` | Project (answers per environment) | Yes — workflows read them |
| `infra/main.bicep` | Generated from the map | Yes, never edit |
| `.github/workflows/*.yml` with `# GENERATED` | Generated from the map | Yes, never edit |
| `infra/new-kinds.md` | Written by an import | Optional |
| `infra/README.md` | Project notes | Yes |
| `azure-setup.ps1`, `lazybicep.*`, `generate.ps1`, `analyze.ps1`, `import.ps1`, `route.ps1`, `catalog/`, `modules/`, `LAZYBICEP.md`, `kit.json` | Kit (replaced on update) | Yes, don't edit in the project |

Put project-specific notes in `infra/README.md`, not `LAZYBICEP.md` — a kit update replaces the latter.

### Update the kit in a project

```powershell
.\initintoproject.ps1 D:\Development\Netmedia\MyProject\infra -Update
cd D:\Development\Netmedia\MyProject
.\infra\generate.ps1                                   # does main.bicep change?
.\infra\azure-setup.ps1 -DryRun -Environment test     # what that means in Azure
```

The update replaces only the files `kit.json` lists; the map, `naming.json`, `environments/`, `README.md` and any project-only catalog kinds stay. Old LazyAzure projects lose `lazyazure.*` and `LAZYAZURE.md`, replaced by `lazybicep.*`.

## The terminal UI

Start it from the project root with `.\lazybicep.exe` (or `.\infra\lazybicep.ps1 -Environment test` to preselect an environment), or from anywhere with `lazybicep.exe -Project <folder>`: it opens that project's `infra\` and runs the project's own kit from its root. The UI does no work itself: it runs `azure-setup.ps1 -Ui`, so the UI and the scripts always behave the same.

On Home, each environment with saved answers shows **✓** when they are complete or **N open** when not (checked offline with `-Validate -NoBuild`). The right pane's head says the same as a chip (**✓ COMPLETE**, **N OPEN**, **NOT SET UP**), and **ANSWERS** shows how many are answered as a bar. For a complete one the Start action reads **start <env>**: one summary, then you type `start <env>`, and nothing else is asked.

| Screen | What you see | Keys |
| --- | --- | --- |
| **New** (no map yet) | Prompt to start a project | `n` new project, `?` help, `q` quit |
| **Home** | Environments, actions, the selected environment's resources and what each connects to | ↑↓ environment, `Tab` environments ↔ actions, `Enter` run action, `d` dry run, `c` check, `s` start, `r` remove all, `p` prepare answers, `g` generate, `a` add resource, `x` remove resource, `e` deploy, `m` map, `k` deploy groups, `t` refresh token on/off, `?` help, `q` quit |
| **Map** | Every resource in detail: naming, kind, Azure type, Bicep params, cost, app settings, secrets, connections; then domains, GitHub, live checks, steps | ↑↓ resource, `PgUp`/`PgDn` scroll, `a` add, `x` remove selected, `Esc` back |
| **Deploy groups** (`k`) | Each group's repository, folder, `deploy-<group>.yml` and apps; per environment its branch and whether its app registration is set up | ↑↓ group, `n` new, `e` edit, `m` move an app, `x` remove, `d` deploy the group to the environment selected on Home, `a` deploy every group, `g` generate, `Esc` back |
| **Run** | Step progress, resource states, log, and the current question at the bottom | `Enter` answer (empty = default shown), ←→ choose, `Space` toggle (multi-select), `y`/`n`, `<` previous question, `PgUp`/`PgDn`/`Home`/`End` scroll log, `Esc` stop (asked first); when done `Enter`/`Esc` back |

The `t` toggle is the same as `-RefreshToken`: it re-sets the Static Web App deployment token in GitHub, e.g. after you reset it in the portal.

- **`p` Prepare answers** writes the selected environment's answers (`infra\environments\<env>.json`) from the defaults, without a run. Names follow the naming rules; sizes and choices come from the map. The Run screen then lists what only you know, such as the subscription, the SQL admin and the budget. Answer those in the file, then press `p` again: when nothing is open, the environment shows ✓ and its Start needs only the typed `start <env>`. No Azure call.
- **`g` Generate** makes `main.bicep` and the deploy workflows from the map again, after you changed `infra\infra.map.json` by hand. Commit what changed. No Azure call.
- **`e` Deploy** starts the apps' deploy workflows on GitHub for the selected environment and watches them ([scenario 16](#16-deploy-the-apps-from-here)). It shows each branch's last commit first, then asks.
- **`k` Deploy groups** shows how the apps are split over the repositories, and changes it ([scenario 15](#15-a-solution-in-several-repositories-deploy-groups)).

### Screens

The screenshots come from a demo project (the example spec, "Contoso Shop") and a dry run of its `test` environment against a test subscription, so names, prices and open items are only examples. `docs/tools/screenshots.ps1` makes them again (the UI driven with keys; read-only in Azure).

**New project** — what you see in an `infra` folder that has no map yet. Press `n`.

![LazyBicep New project screen](images/tui-new-project.png)

**New project: analyzing the solution** — after the suggested app's usual questions, its configuration: the settings it gets under its own names, the secrets for Key Vault, the values asked per environment. `Space` toggles one, `Enter` takes the picked ones.

![LazyBicep New project offering an app's secrets for Key Vault](images/tui-new-analyze.png)

**Home** — environments and actions on the left; the selected environment's resources, their names and what each connects to on the right.

![LazyBicep Home screen](images/tui-home.png)

**Map** (`m`) — one resource in detail: naming, kind, Azure type, app settings, its generated deploy workflow and its connections.

![LazyBicep Map screen with Shop API selected](images/tui-map.png)

**Run: a question** — steps on the left, the log on the right, the question at the bottom. Here it's a choice, so you pick with ←→; text questions show the default, and `Enter` keeps it.

![LazyBicep dry run asking the App Service plan size](images/tui-run-question.png)

**Run: estimated monthly cost and the budget** — every dry run, check and start shows the cost before touching Azure; right after it comes the monthly budget question (its default from the estimate).

![LazyBicep dry run showing the estimated monthly cost and asking the monthly budget](images/tui-run-cost.png)

**Run: finished dry run** — `!` marks the steps that still have open items; the log lists them along with the next steps.

![LazyBicep finished dry run with open items](images/tui-run-done.png)

**Deploy groups** (`k`) — the demo as a workspace above two repositories: the APIs deploy from `contoso/shop-backend`, the web app from `contoso/shop-clientapps`. On the right the selected group: its repository, folder and workflows, its apps, and each environment's branch and app registration (**✓ SET UP**, **NEXT START**: made at the environment's next start, **NOT SET UP**).

![LazyBicep Deploy groups screen with the Backend group selected](images/tui-deploy-groups.png)

## The VS Code extension

The same work from VS Code, in LazySpec's look:
- the project at a glance in the **Setup** view, and in full on the **project page**: resources, connections, environments, deploy groups and costs;
- the **catalog** of what you can add;
- the map and the answers with help, and their problems on their lines;
- an environment's plan and its start;
- every run the terminal UI has, as a page.

It is made for a kit of 0.6.0 or later for the costs and the deploy runs' cards; the rest works with 0.4.0 or later.

Like `lazybicep`, the extension only runs the project's own `infra\azure-setup.ps1` and `infra\generate.ps1`. It runs them as `powershell -NoProfile -ExecutionPolicy Bypass -File`, with your `az` and `gh` sign-in. It stores nothing and never starts anything by itself.

It carries its own copy of the kit, the kit of its version, so it also puts LazyBicep into a project and updates a project's kit. No clone of LazyBicep is needed for that.

It is made for a kit of 0.4.0 or later. With an older kit, problems land on a file's first line (0.3.0: only the full check; before 0.3.0: no validation). **Update the kit** brings the project's kit to the extension's (below).

### Install

The extension is internal, not in the Marketplace. The LazyBicep repository has it, `vscode\lazybicep.vsix`, and `install-vscode.exe` installs it in every editor built on VS Code it finds: VS Code, VS Code Insiders, Cursor, Windsurf and VSCodium.

```powershell
cd D:\Development\Netmedia\LazyBicep
git pull
.\install-vscode.exe              # every editor found
.\install-vscode.exe -Editor code # only VS Code (code, code-insiders, cursor, windsurf, codium)
.\install-vscode.exe -Uninstall   # removes it
```

Then reload the editor's window (**Developer: Reload Window**). To update, run `git pull` and `.\install-vscode.exe` again. On macOS and Linux, use `./install-vscode.sh`.

Without a clone:
- Every release on GitHub carries the extension as `lazybicep-<version>.vsix`: `gh release download v0.6.0 --repo netmedia/lazybicep --pattern *.vsix`, then `code --install-extension lazybicep-0.6.0.vsix`.
- In VS Code itself: Extensions → `...` → **Install from VSIX...**.

Then open the project's folder, the one with `infra\`, and trust it when VS Code asks. The extension doesn't run in an untrusted workspace, because it runs the project's scripts.

### A project without LazyBicep

The LazyBicep icon shows in every folder you open. In a folder without LazyBicep (no `infra\azure-setup.ps1`), its **Setup** view offers **Add LazyBicep to this project**. The same command is in the Command Palette.

![The LazyBicep view in a folder without LazyBicep: Add LazyBicep to this project](images/vscode-add-kit.png)

It asks first, then runs the extension's `initintoproject.ps1 <folder>\infra`:
- the kit goes into `infra\`, with the starting `naming.json`;
- `lazybicep.exe` goes into the folder, so the terminal UI works there too.

An `infra\` that has files already, such as the project's own Bicep, keeps them; the question lists them. Nothing in Azure changes. The view then offers **New project**, which starts the map: from an analysis of the solution, from Azure, from a Bicep template, from a spec, or one resource at a time from the catalog.

![After Add LazyBicep: the view offers New project, and a message says the kit is in](images/vscode-kit-added.png)

The view starts the same way when the kit arrives another way: `initintoproject` in a terminal, or a `git pull`. If a folder doesn't need LazyBicep, hide the icon (right-click it → **Hide**).

### Updating a project's kit

When the project's kit is older than the extension's, the extension says so once per version, and the status bar's tooltip names the extension's version. **Update the kit** is in the view's `...` menu and in the Command Palette. It asks first, then runs the extension's `initintoproject.ps1 <folder>\infra -Update`:
- the kit's files are replaced;
- the project's own files stay: the map, `naming.json`, `environments\`, `README.md` and its own catalog kinds.

When `main.bicep` changes with the new kit, a message offers **Generate**; then a dry run shows what that means in Azure. A project with a newer kit than the extension's gets no update. It asks for the extension of that version instead: `git pull` of LazyBicep, then `install-vscode.exe`.

### The window at a glance

The screenshots come from the Contoso Shop demo, with fake Azure and GitHub CLIs. Names, numbers and open items are only examples. `cd vscode`, then `npm run screenshots`, makes them again. That opens a real VS Code, offline, and never starts anything.

![VS Code with the Setup view on the left and the project page at its resources, the Shop API opened](images/vscode-overview.png)

- **Where it starts:** in a folder that has `infra\infra.map.json` or `infra\kit.json`. Elsewhere it offers to add LazyBicep (above).
- **The LazyBicep icon** in the activity bar opens two views: **Setup** and, collapsed under it, **Catalog**.
- **The project page** opens in the editor: **Open the project** in the Setup view, a layer of the map, or **LazyBicep: Open the project** in the Command Palette.
- **Runs** open as pages in the editor too: their questions, their steps, what happens.
- **The status bar** shows `LazyBicep <kit version>` and the open problems: ⊗ 3 means three errors, ✓ means none. Click it to validate.
- **The colours** are Netmedia's, as in LazySpec: red buttons, links and selection, green bars, amber for what is open. A high-contrast theme keeps its own.

### The Setup view

The project at a glance, from top to bottom:

| Part | What it shows | What you can do |
| --- | --- | --- |
| **The project** | Its name, how many environments are complete or open, the map's file and the kit's version | **Open the project**; **Validate** (✓), **Generate** (⚙) and **Refresh** (↻) as icons |
| **The counts** | How many environments are set up, as a bar; the resources, the apps and the repositories | — |
| **Environments** | Every environment of `naming.json`: **complete** (✓), **N answers open** (⚠) or **not set up** (○) | Click one to choose it (the project page follows). Hover for its actions: **Set up** (+) when it has no answers; **Prepare answers** (✎) and **Show plan** (👁) when answers are open; **Show plan**, **Start** (▷) and **Deploy** (🚀) when it is complete |
| **The map** | The resources by layer (Apps, Hosting, Data and messaging, Identity and secrets, Monitoring) with their count | Click a layer: the project page at it. **Add resource** |
| **Deploy groups** | Each group with its repository and apps; one repository when every app deploys from this one | **Deploy** (🚀) a group to the chosen environment; **New deploy group** (+) |
| **The banner** | LazyBicep's version, by Netmedia; netmedia.agency and **help and keys** (`infra\LAZYBICEP.md`) | — |

The view's title has **Open the project**, **Refresh** and, only while a run goes, **Stop** (a red square). Its `...` menu has **Add resource**, **New project**, **New deploy group**, **Deploy the apps to an environment**, **Update the kit** and **Help**. Without the kit the view offers **Add LazyBicep to this project**; without a map, **New project**.

The views follow the files: the map, the answers and the catalog when they change, the environments' state after each validation (on save), and everything on **Refresh** and after a run.

### The project page

The whole project in the editor, in tabs. Each tab has its own toolbar.

| Tab | What it shows | Its toolbar |
| --- | --- | --- |
| **Resources** | Every resource by layer, with its name in the environment chosen on the right (`names in`). Click one to open it: runtime and health check, identity, size, what it uses and what uses it, its deploy workflow. **Source** opens the map at it | Add resource, Generate, Validate, Remove resource; the environment for the names; the map (`<>`) |
| **Connections** | Every connection of the map: from, what, to, its kind and roles. A key opens the map at it | Add resource; the map |
| **Environments** | Each environment as a card: its state, the answers as a bar (how many of the file's are answered), the subscription and region, the resource group, the budget and the repository; the open answers with **Prepare answers** and **Show problems**; **Deploy**, **Plan**, **Dry run**, **Start** and **Answers** (opens its file). One not set up has **Set up** | Check all (Validate), Refresh |
| **Deploy groups** | Each group: its repository and folder, its `deploy-<group>.yml`, the group it deploys after, its apps, and per environment its branch and its app registration (**✓ SET UP**, **NEXT START**, **NOT SET UP**). One repository: every app, and **New deploy group** | New deploy group, Move an app, Deploy all; the environment it deploys to |
| **Costs** | Each environment's estimate against its budget (within, near or over), and every resource's size and price side by side | Prices again; where the prices come from |

![The Environments tab: test with 3 answers open, the others not set up](images/vscode-environments.png)

![The Deploy groups tab: one repository, every app deploys from it](images/vscode-groups.png)

The costs come from `azure-setup.ps1 -Cost -Json`: the setup's own estimate, from each environment's saved answers (sizes, region), with prices from prices.azure.com, or the kit's list prices when it isn't reachable. Nothing in Azure is read. A dry run shows the same estimate before a start.

![The Costs tab: test's estimate and the budget question, the resources with their sizes](images/vscode-costs.png)

### The catalog

The **Catalog** view lists every kind you can add: the kit's and the project's own, by layer. Type to filter, or show only the kinds the map has (**In the map**). A kind the map has shows how many; **+** adds one. Kinds that are never added alone are grey, with where they come from (an identity with each app, a Flex Consumption plan with a function app, the app registration with the setup). Click a kind for its card: what it is, what it needs, what Add resource asks, which resources of the map are of it, **Add to the map** and **Bicep** (its template).

![The catalog under the Setup view, the SQL database's card open](images/vscode-catalog.png)

The catalog starts collapsed under the Setup view. To keep it on the right, drag its title to the secondary side bar once; VS Code remembers where it is.

### The map and the answers in the editor

`infra\infra.map.json` and `infra\environments\*.json` get the kit's JSON schemas, so VS Code completes keys and values, explains them on hover, and checks their shape as you type. The map names its own schema (`"$schema": "./infra.map.schema.json"`, written by the kit). The project's own catalog kinds therefore count too.

![Completion of a resource's kind in the map: the catalog's kinds](images/vscode-completion.png)

**Problems on their lines.** Saving the map, an answers file, `naming.json` or a catalog file runs `azure-setup.ps1 -Validate -All -Json -NoBuild`. This check is offline, and a second save soon after waits for it. Each problem goes on its line, and into the Problems panel with its environment (`LazyBicep(test)`). **Validate** runs the full check, which also covers `main.bicep`, the workflows and the Bicep build.

![The open answers of test underlined on their lines and listed in the Problems panel](images/vscode-problems.png)

An answer that is still empty can show twice: as the schema's warning (`String does not match the pattern ...`) and as the kit's error, which says what to put in. Read the kit's error.

If the kit stops on a file it can't read, for example an answers file with broken JSON, the problems shown before stay. The status bar then shows the kit's error, and the *LazyBicep* output (View → Output) says why.

**Generated files.** `main.bicep` and every workflow that starts with `# GENERATED` come from the map. The first edit you make in one brings a warning, and **Open the map** goes to where the change belongs. Generate overwrites the file.

![The warning on editing the generated main.bicep](images/vscode-generated-warning.png)

### The commands

Every command is in the Command Palette (`Ctrl+Shift+P`, type `LazyBicep`). The views' and the project page's buttons run the same commands. A command that needs an environment asks for one when you start it from the palette.

![The LazyBicep commands in the Command Palette](images/vscode-commands.png)

| Command | Where | Runs | Changes |
| --- | --- | --- | --- |
| Open the project | Setup: the button, a layer, the title | the project page | nothing |
| Validate | Setup ✓, project page, status bar | `-Validate -All -Json` (full check, with Bicep build) | nothing |
| Generate main.bicep and the workflows | Setup ⚙, Resources | `generate.ps1` | `main.bicep`, `.github\workflows` |
| Prepare answers of an environment | environment ✎ or +, Environments | `-Answers -Environment <env>`: writes the answers from the defaults and lists what is still open (no questions, no Azure call) | `infra\environments\<env>.json` |
| Open the answers of an environment | Environments: **Answers** | opens `infra\environments\<env>.json` | nothing |
| Show the plan of an environment | environment 👁, Environments: **Plan** | `-SummaryOnly -Environment <env> -Json` | nothing (reads Azure and GitHub) |
| Dry run | Environments | `-Ui -DryRun -Environment <env>` | nothing (asks, shows, saves nothing) |
| Check (saved answers, no questions) | Command Palette | `-Ui -Check -Environment <env>` | nothing |
| Start (each change asked) | environment ▷, Environments | `-Ui -Start -Interactive -Environment <env>` | Azure and GitHub, each change confirmed |
| Start, with the Static Web Apps' deployment tokens set again | Command Palette | the same Start with `-RefreshToken` (lazybicep's `t`) | as Start, and the tokens in GitHub set again |
| Remove all of an environment | Command Palette | `-Ui -Remove -Environment <env>` | deletes the environment, after typed confirmations |
| Add resource | Setup, Resources, Catalog **+** and **Add to the map** | `-Ui -AddResource [-Kind <kind>]` | the map, then generates |
| Remove resource from the map | Resources | `-Ui -RemoveResource -Key <key>` | the map, then generates |
| New project | Setup `...`, the Setup view without a map | `-Ui -Init`: ask, from the solution, from Azure, from a Bicep template or a spec | creates the map |
| Deploy the apps to an environment | environment 🚀, Environments, Deploy groups, Setup `...` | `-Ui -Deploy -Environment <env>` | nothing in Azure itself: starts the deploy workflows on GitHub (your `gh` sign-in), after the confirmation |
| Deploy this group to an environment | a group's 🚀 (Setup), **Deploy to <env>** (Deploy groups) | `-Ui -Deploy -Environment <env> -Group <key>` | as Deploy, that group only |
| New deploy group | Setup +, Deploy groups, Setup `...` | `-Ui -NewGroup`: the repository's folder, key, name and apps asked | the map, then generates |
| Edit deploy group | Deploy groups ✎ | `-Ui -EditGroup -Group <key>`: name, folder, repository | the map, then generates |
| Move an app to another deploy group | Deploy groups: **Move an app** | `-Ui -MoveApp [-Key <app> -Group <key>]` | the map, then generates (the workflow moves) |
| Remove deploy group | Deploy groups 🗑 | `-Ui -RemoveGroup -Group <key>`: where its apps go asked | the map, then generates; its answers per environment |
| Refresh | Setup ↻, Environments | reads the files again (the prices too, next time) | nothing |
| Add LazyBicep to this project | the Setup view in a folder without LazyBicep | the extension's `initintoproject.ps1 <folder>\infra` | the kit into `infra\`, `lazybicep.exe` into the folder |
| Update the kit (infra/) to the extension's | Setup `...`; offered when the project's kit is older | the extension's `initintoproject.ps1 <folder>\infra -Update` | the kit's files in `infra\` (the project's stay) |
| Help | Setup `...`, the banner's **help and keys** | opens `infra\LAZYBICEP.md` | nothing |
| Stop the run | Setup ■, the run page's **Cancel** or **Stop**, status bar | stops the run that goes (asks first) | — |

Every run saves the open, changed files first, because the kit reads them from disk.

### An environment: the plan and the start

**Show plan** (👁 on an environment, **Plan** on its card) reads the plan with `-SummaryOnly` and shows it in a page. The page has:
- the GitHub environment and the plan's hash;
- the counts: created, changed, deleted or replaced, and irreversible;
- what will happen, step by step, with the destructive part in red;
- the cost, and the question.

It reads Azure and GitHub and changes nothing. When answers are still open, the page lists what is missing instead, and the Problems panel has them on their lines.

![The plan of test: the counts and what will happen](images/vscode-plan.png)

At the end of the page:
- **Read the plan again** reads it once more.
- **Start this plan...** asks you to type each confirmation exactly as the question says: `start <env>`, and for production also its name.

The extension then runs `-Start -Environment <env> -Confirm <typed> -PlanHash <hash>` in a terminal, so exactly the plan you read runs, or nothing does. Closing the terminal doesn't stop a start. The start ends in a message:

| Exit | Message | What to do |
| --- | --- | --- |
| 0 | `<env>` is started: nothing open | — |
| 1 | started, with open items | the end of the terminal lists them (next steps by hand) |
| 3 | the answers are incomplete or unusable: nothing changed | the Problems panel |
| 4 | not confirmed: nothing changed | type the confirmation exactly as asked |
| 5 | the plan changed since it was shown: nothing changed | the page reads the new plan; read it, then start again |

### The runs of the terminal UI

The runs (dry run, start, add resource, deploy...) are the same `azure-setup.ps1 -Ui` runs as in lazybicep (`infra\UI-PROTOCOL.md`), so both behave the same. Each opens as a page in the editor:
- on the left, the **steps** (the setup's parts, the current one turning) and the **answers** given;
- in the middle, the **question** asked now, as a card;
- on the right, **what happens**: the log's last lines. **Show the output** opens all of it (the *LazyBicep runs* output).

![An Add resource question on the run page: which apps use the new storage account](images/vscode-question.png)

**The questions:**
- a choice lists its options, the default chosen; ↑↓ moves, `Enter` or **Next** takes it, a double click too;
- yes/no is a choice; for a destructive change, **No** comes first and is chosen, and the card is marked red;
- several choices have boxes, the defaults ticked (`Space` ticks);
- text goes in a box, the default shown under it (empty keeps it).

Typed confirmations (`delete prod`, a resource's name) are always typed, never filled in. **Back** goes to the previous question, until the first change; the earlier answer is offered again.

**Start, with the Static Web Apps' deployment tokens set again** is the same Start with `-RefreshToken`, lazybicep's `t`. Use it after you reset a Static Web App's deployment token in the portal, when its deploy workflow fails with a token error. A map without a Static Web App gets a message instead.

**A deploy** shows each workflow run it starts as a card: its repository, the branch and its last commit, the apps, and its state: waiting, **AFTER <group>** (it waits for that group), **RUNNING** with its time and a link to the Actions run, **✓ DEPLOYED**, **FAILED**, **SKIPPED** (a run it waits for failed) or **NO BRANCH**.

**While it runs**, the status bar shows **Stop: <run>**, and DNS records you must add come in a page of their own.

**Stop** asks first, then stops the setup and what it started (`az`, `gh`). It is the run page's **Cancel** (or **Stop**, or `Esc`), the Setup view's title and the status bar; closing the page while a question is open asks the same. What was done already stays: a dry run shows the state, and a start run again finishes it.

**The end** shows on the page: done, done with N open (listed), the answers incomplete (exit 3), cancelled, or an error. A closed page gets a message instead.

![A finished dry run of test: its steps, the open items and what happened](images/vscode-dry-run.png)

**Start (each change asked)** passes `-Interactive`, so every question and every change is asked, even when the saved answers are complete. That is the console's Start. The start with one typed confirmation is the plan page's.

**One run at a time.** A start, a run, Generate and Prepare answers share one lock. A second one is refused with "... is running; wait for it to end". A plan page opened during a run waits for it to end, then reads its plan.

**New project.** In a folder with `infra\` but no map, the Setup view offers **New project**, the same as `n` in lazybicep. It sets the map up from an analysis of the solution, from Azure, from a Bicep template or from a spec, or one resource at a time from the catalog. Nothing in Azure changes until a start.

### Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `lazybicep.powershell` | empty | The PowerShell that runs the kit: `powershell` (Windows PowerShell 5.1) or `pwsh`. Empty: `powershell` on Windows, `pwsh` elsewhere |
| `lazybicep.validateOnSave` | on | Validate (offline, `-NoBuild`) when the map, an answers file, `naming.json` or the catalog is saved |

### Safety

- **No secrets:** the extension stores nothing. It uses your `az` and `gh` sign-in, as the scripts do.
- **Untrusted workspaces:** the extension doesn't run in one, because it would run that folder's scripts.
- **Starting:** nothing starts without a person. The plan's start is a click plus the typed confirmation, and **Start (each change asked)** asks before every change.
- **Agents:** they keep using the scripts. They prepare and check answers (`-Answers`, `-Validate`), but they never start (AI-Assisted Development Rules 4.9).

## Identities and roles

Every app (App Service, Function App, Container App) signs in to Azure as **its own user-assigned managed identity**. There is no password or key anywhere: Entra ID issues its tokens.

| Rule | What it means for you |
| --- | --- |
| One per app per environment | Adding an app adds its identity (`<key>Identity` in the map, `contoso-shop-apiapp-ident-prod` in Azure); test and production of one app are two identities |
| Made and removed with the app | Removing the app removes its role assignments, then the app, then the identity |
| Never shared | No other resource is offered it; `generate.ps1` stops on an identity that isn't its owner's |
| Roles before the first start | Roles, Key Vault access and SQL database users go to the identity, which exists before the app, so the app starts with them in place |

The app's code finds the identity through `AZURE_CLIENT_ID` (`DefaultAzureCredential`); Key Vault references, the Functions host's storage and triggers, and SQL connection strings (`User Id=<client id>`) name it too; the map writes all of these. `-Check` reports an identity in the resource group that no app owns, and any role on an app's identity that would let someone attach it elsewhere.

Maps made with 0.1.0 keep a system-assigned identity for their apps until an app is removed and added again; an imported app (connect) is switched to its own identity by the Start. Why the kit works this way: `docs/architecture/identities.md` in the LazyBicep repo.

## Workflows

Each scenario below gives the UI path and the equivalent script command. Nothing touches Azure until a **Start**; building the map, dry runs and checks are always safe.

### 1. Start the map of a new project

After `initintoproject`, open the UI (`.\lazybicep.exe`) and press `n`, or run `.\infra\azure-setup.ps1 -Init`. It first asks how to find the resources. Every route then asks the project name, the name prefix (`client-project`, e.g. `contoso-shop`), the region and the deployment name, and finish by writing `infra.map.json` and `naming.json` and generating `main.bicep`.

**1a. Analyze the solution** — best for a codebase that is not yet in Azure.

```powershell
.\infra\azure-setup.ps1 -Init -Analyze       # skip the 'how' question
.\infra\analyze.ps1                         # just show what it would suggest
.\infra\analyze.ps1 -Out spec.json          # write it as an editable spec
```

It reads files only (runs nothing) and suggests: .NET Web → App Service (runtime, health check path from `MapHealthChecks`), or a Container App when a `Dockerfile` is in its folder (also for a Node or Python server; port from `EXPOSE`, one Container Apps environment and registry for all of them); .NET isolated Functions → Function App (Flex Consumption); Blazor WASM or React/Angular/Vue/Vite etc. → Static Web App; Node/Python servers → App Service; SQL connection strings / EF Core → SQL database per connection-string name; Service Bus queues found in code; storage and storage queues; Key Vault; Application Insights. Project references count. Each suggestion shows what it was found from (`Add Shop (ShopDb) (sqlDatabase)? [Y/n]`), then the usual questions with the findings as defaults. Workers, Redis, Cosmos DB, topics, PostgreSQL etc. are reported but not added.

It also sorts every setting each App Service and Function App reads (settings files, `Configuration["..."]`, environment variables, triggers' `Connection` names) and offers them after the app's questions:

| Found | Becomes |
| --- | --- |
| A trigger's `Connection = "Sb"`, a connection string with a key | An identity-based setting under the app's own name: `Sb__fullyQualifiedNamespace = {bus.host}` (more values: `{tenantId}`, `{loginEndpoint}`; a container app's own `{gateway.host}` and `{gateway.signInClientId}`, the latter empty until its sign-in step - `infra/LAZYBICEP.md`, `appSettings`) |
| A password, key, token, client secret | A Key Vault secret you put in; the setting is a Key Vault reference |
| An empty, placeholder or `localhost` value | A value asked per environment (the map's `values`, a `main.bicep` parameter) |
| Clients without `DefaultAzureCredential` | A warning with the code change |

Only setting names are read out of the files, never their values.

**1b. Import from Azure** — for a project whose resources already exist.

```powershell
.\infra\azure-setup.ps1 -Init -Import -ResourceGroup contoso-shop-resgr-prod
.\infra\import.ps1 -ResourceGroup contoso-shop-resgr-prod -List   # preview only
```

Read-only. Pick the subscription, one or more resource groups, the resources and which environment they are. It reads runtimes, health checks, plans, SWA build folders, SQL databases, Service Bus and storage queues, Front Door origins, container apps (environment, registry, ingress, size, probes, sign-in, Key Vault secret names), and each app's settings (matched by host name; values never shown or stored), identity and role assignments. A user-assigned identity of exactly one app becomes that app's; a shared one is reported. Then choose:

- **connect** — the map takes over the existing resources with their real names. The first dry run asks every question once with those names as defaults; a Start then adds only what is missing (the apps' own identities, roles, settings, security hardening, OIDC trust, GitHub environment, deploy workflows). An app on a system-assigned identity is switched to its own; the next steps list the old identity's role assignments and SQL users to remove by hand.
- **new** — the same resources are created fresh by the naming rules, keyless with managed identities. Move data and delete the old ones by hand.

Kinds the catalog lacks are listed in `infra/new-kinds.md` (see scenario 14).

**1c. By hand** — pick resources one by one from the catalog. For each it asks what it needs (a database: which SQL server, or a new one), which apps use it, and for an app what it uses.

**1d. From a spec file** — repeatable and reviewable; good for templates.

```powershell
.\infra\azure-setup.ps1 -Init -SpecFile spec.json
```

Start from `examples/spec.example.json` in the LazyBicep repo or from `analyze.ps1 -Out`. Per resource: `kind`, `key`, `title`, `answers`, `requires` (`{kind: key}` or `"new"`), `users`, `uses`, `roles`. Anything left out takes the default. `project.tags` (`{ "client": "...", "owner": "..." }`, asked as "Extra tags for every resource" without a spec) go on every resource next to the kit's own `project`, `environment` and `managed-by`, which they can't replace. `project.regions` (`["westeurope", "northeurope", "swedencentral"]`, asked as "Regions the resources may be in" without a spec; left out = any) puts `@allowed` on `main.bicep`'s `location`, so a deployment elsewhere fails, and the setup offers only those regions.

```json
{
  "project": { "name": "Contoso Shop", "prefix": "contoso-shop", "region": "westeurope", "deploymentName": "shop-{env}" },
  "resources": [
    { "kind": "appServicePlan", "key": "plan" },
    { "kind": "appService", "key": "api", "title": "Shop API", "answers": { "runtime": "DOTNETCORE|10.0" }, "requires": { "appServicePlan": "plan" } },
    { "kind": "sqlDatabase", "key": "shopDb", "requires": { "sqlServer": "new" }, "users": ["api"] }
  ]
}
```

**1e. Import a Bicep template** — for a project that has its own `main.bicep` already.

```powershell
.\infra\azure-setup.ps1 -Init -ImportBicep infra\main.bicep                  # the map and every environment's answers
.\infra\azure-setup.ps1 -Init -ImportBicep infra\main.bicep -Out spec.json   # only the spec, to read first
```

Offline: it compiles the template with the Bicep CLI (modules too), reads its parameter files (`main.test.bicepparam`, `prod.parameters.json`, `parameters.stag.json`...; the environment comes from the file name) and works out every resource of every environment. The same rules as 1b then make the map: kinds, sizes, the apps' settings (what they use, by host name), identities and role assignments. Each environment gets its answers file with its own names and sizes.

- **What only Azure knows** (a name built with `uniqueString`, a region taken from the resource group) gets the kit's default and is listed in the answers' `bicepOpen`; the environment stays open (`-Validate`, Home) until you put the real value into `environments\<env>.json` and take the entry out.
- **Types the catalog lacks** (Redis, Cosmos DB...) are listed and get a prompt in `infra\new-kinds.md` (scenario 14).
- **Your template stays.** A template at `infra\main.bicep` is copied with its modules and parameter files to `infra\original\` first, because the kit generates its own `main.bicep` there. Delete `infra\original\` once the first start shows no surprises.

Commit `infra\` once the map exists.

### 2. Create an environment in Azure

Environments: `prod`, `test`, `stag`, `dev`, `accp` (from `naming.json`).

1. **Dry run** — asks every question (names, sizes, SQL admin, deploy branch, domains…), shows what exists and what would be created, plus the monthly cost. Saves nothing.

   ```powershell
   .\infra\azure-setup.ps1 -DryRun -Environment test     # UI: select test, d
   ```
2. **Start** — same questions, then creates what is missing, asking before each change.

   ```powershell
   .\infra\azure-setup.ps1 -Start -Environment test      # UI: s
   ```
3. **Commit** `infra\` (map, `naming.json`, `main.bicep`, `environments\test.json`) and `.github\workflows`. The workflows read these files.

A Start runs these steps in order: save answers to `environments/<env>.json` → Azure resources (what-if, deploy only on a real change) → Sign-in app registrations (only for container apps with sign-in; scenario 10) → apps' SQL database users (by the client id of each app's identity, with `db_datareader`, `db_datawriter` and `EXECUTE` on `dbo`; your IP is let through the firewall for the step, asked first) → monthly budget → GitHub → Azure OIDC trust → GitHub environment (variables, deployment tokens, deploy only from its branch; the branch offered a ruleset) → First image (only for container apps still on the placeholder; scenario 10) → custom domains (DNS checked, free certificates) → live checks → a list of manual next steps.

**Monthly budget.** After the cost estimate the run asks a monthly budget for the environment (default: the estimate ×1.5, in tens; `-` for none) and who gets its mails. The Budget step sets `monthly-<environment>` on the environment's resource group: mails at 80 % and 100 % of the month's spending and when the forecast passes it. It only alerts, nothing is stopped. A subscription that doesn't offer budgets shows the step as open; the rest of the run goes on.

**Production.** Production deploys from a branch only (no manual-runs-only), and each deploy branch is offered a ruleset: changes through a reviewed pull request, no force-push or deletion (the repository's admins may bypass it). Production databases keep 35 days of point-in-time restore and long-term backups (weekly 4 weeks, monthly 12 months, yearly 5 years). The apps run as their environment: `ASPNETCORE_ENVIRONMENT` / `AZURE_FUNCTIONS_ENVIRONMENT` are `Production`, `Test`, `Staging`…, so `appsettings.Production.json` loads (an environment named `development` would turn on developer-only behaviour in Azure).

![The eight steps of a Start](images/diagram-start-steps.png)

The diagram shows the steps every project has; the two container-app steps run only when the map has container apps.

In a Run, `<` goes back to the previous question until the first change is made. Re-running with the same answers changes nothing.

**Prepared by an agent, started by you.** An agent (netmedia:agent-sys) can prepare an environment completely as files; you read one summary and confirm once. The agent never runs Start.

1. **The agent writes the answers.** It runs `-Answers`, which fills in the defaults (names by the naming rules, sizes, branch) and lists what only a person knows: the subscription, the SQL admin, the budget. Secrets stay names in the map; their values go into Key Vault after the Start.

   ```powershell
   .\infra\azure-setup.ps1 -Answers -Environment test [-From answers.json]
   ```
2. **The agent checks them offline.** `-Validate` needs no Azure or GitHub. It checks that the answers are complete, that `main.bicep` and the workflows are current, and that Bicep builds and lints. Exit 0 means a Start will ask nothing; exit 3 comes with the list of what is open.

   ```powershell
   .\infra\azure-setup.ps1 -Validate -Environment test
   ```
3. **You start it.** The same Start, now without questions. It looks first, then shows one summary:
   - what will be created, changed and deleted, step by step;
   - the cost and the budget;
   - in red, what is destructive, each item marked reversible or irreversible.

   Type `start test` to run every step (production also asks you to type `production`). Anything else stops, and nothing changes.

   ```powershell
   .\infra\azure-setup.ps1 -Start -Environment test      # UI: s
   ```

Variants:

- `-SummaryOnly` shows the summary and its plan hash without changing anything (`-Json` for a tool).
- `-Start -Confirm "start test" -PlanHash <hash>` runs only the plan you read: the same summary (same hash), and before the deployment the same what-if. If Azure changed in between, it stops with exit 5 and shows the new summary. Steps that depend on what the start creates (an app's sign-in, its first image, database users) are listed with "once ... exists".
- `-Interactive` asks every question as before.

With incomplete answers, a Start in a console or the UI asks the questions as before. A script or an agent instead gets exit 3 before any Azure call. The answers file, the summary and the exit codes are in `infra/LAZYBICEP.md`, "Prepared answers".

### 3. Add another environment based on an existing one

Start a dry run or Start for the new environment (e.g. `test`); the first question offers to copy another environment's answers (e.g. `prod`). It translates them:

- Names: `-prod` → `-test` (or `-test` is appended).
- Domains: `dev.app.example.com` → `test.app.example.com`; `app.example.com` → `app-test.example.com`.
- Deploy branch: `production`/`prod` → `test`, `release/prod` → `release/test`; anything else becomes manual runs. A Start offers to create a missing branch from the source's.
- Shared resources stay shared. Every question is still asked; nothing is saved before the normal save.

When the answers are saved, every deploy workflow's triggers are regenerated to include the new branch. Commit them.

### 4. Check an environment for drift

```powershell
.\infra\azure-setup.ps1 -Check -Environment prod      # UI: c
```

Uses the saved answers, asks nothing, changes nothing. Reports what is in place and what is missing compared with the map. Run it after manual portal changes, before a release, or when something "stopped working". To fix what it finds, run a Start.

### 5. Remove an environment

```powershell
.\infra\azure-setup.ps1 -Remove -Environment test     # UI: r
```

Shows everything the setup created for that environment and deletes it only after you type the resource group's name. Shared resources are not removed.

### 6. Add a resource to the map

```powershell
.\infra\azure-setup.ps1 -AddResource                    # pick from the catalog
.\infra\azure-setup.ps1 -AddResource -Kind sqlDatabase   # UI: a on Home or Map
```

It asks what the resource needs (e.g. which SQL server, or a new one) and which apps use it. Each app gets its roles and settings on its own identity (see "Identities and roles" below): a database user plus a password-less connection string `ConnectionStrings__<Key>`, Service Bus Data Sender/Receiver, Key Vault Secrets User, storage data roles, and so on. Adding an app also adds its identity, asks its source folder and writes its deploy workflow. Then it updates the map and regenerates `main.bicep`.

To put it into Azure: dry run, then Start, per environment (scenario 2). Commit the map, `main.bicep` and workflows.

Available kinds:

| Kind | Use it for |
| --- | --- |
| `appService` | API or web app on App Service Linux (.NET, Node, Python, Java, PHP; default .NET 10) |
| `staticWebApp` | Front end on Static Web Apps (Free or Standard) |
| `functionApp` | Azure Functions, Flex Consumption or on a plan (default .NET 10 isolated) |
| `containerApp` | A containerised app from its Dockerfile on Azure Container Apps, optional Entra ID sign-in in front (scenario 10) |
| `containerAppsEnvironment` | Where container apps run (Consumption profile), logs to Log Analytics |
| `containerRegistry` | The container apps' images (Basic by default), no admin user or anonymous pull |
| `appServicePlan` | Linux plan, new or shared |
| `sqlServer`, `sqlDatabase` | Azure SQL, Entra sign-in only |
| `serviceBus` | Namespace with queues, keyless |
| `storage`, `storageQueue` | StorageV2 without keys; a single queue with a per-queue role |
| `keyVault` | RBAC vault |
| `appInsights`, `logAnalytics` | Telemetry |
| `frontDoor` | Front Door Standard/Premium in front of an app (custom domain and locking the app to Front Door are manual for now) |
| `appConfiguration` | App Configuration store (Developer by default), Entra sign-in only; you get Data Owner to write the keys |
| `blobContainer` | A private blob container (same name in every environment), roles scoped to the container |
| `eventGridSubscription` | A resource's events to a function: system topic + subscription; made by the start after the function's first deploy |

**Several of one kind** (two APIs, two databases) is fine: add it again with a different key; it gets its own sub-application name, e.g. `<prefix>-api2-apiapp-<env>`.

### 7. Import existing Azure resources into an existing map

```powershell
.\infra\azure-setup.ps1 -AddResource -Import -ResourceGroup <rg>   # UI: a, then azure
```

Same picking as scenario 1b. Resources already in the map for that environment are not offered again, and imported apps get connected to them. With **connect**, the real names are added to `environments/<env>.json`; other answers stay.

### 8. Remove a resource

```powershell
.\infra\azure-setup.ps1 -RemoveResource -Key shopDb     # UI: Map, select it, x
```

Takes it out of the map along with everything that refers to it (settings, roles, its workflow and its identity if it's an app) and regenerates `main.bicep`. It then offers to delete it from Azure: **no** by default; otherwise per environment you type its exact name (and `delete prod` for production). Only resources the setup made are deleted, never shared ones; an app's role assignments go first, then the app, then its identity (a container app's sign-in app registration is asked); a Container Apps environment or registry stays while a container app uses it; a Key Vault purge is asked separately.

### 9. Deploy code with the generated workflows

Each app's `deploy` block in the map says which folder, from which branch, is published where. `generate.ps1` turns it into `.github/workflows/<workflow>` (App Service .NET, Static Web App, Function App, Container App templates; a container app's workflow is in scenario 10).

- **One branch per environment.** By default `prod` deploys from `production`, `stag` from `staging`, `test` from `test`, `dev` from `develop` and `accp` from `acceptance`; an environment's answers (`branch`) or `naming.json`'s `branches` can say otherwise. Every app has one workflow for all environments, and two environments can't share a branch (`-Validate` reports it).
- **Push to an environment's deploy branch** → the workflow runs, `route.ps1` maps the branch to the environment, it signs in with OIDC (`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` from the GitHub environment) and deploys to `AZURE_<KEY>_NAME`.
- **Manual run** — pick the environment in the workflow's input.
- Triggers: changes under the app's `source` folder plus any extra `paths`. With `everyBranch`, tests run on every branch but deploys still only from environment branches.
- Hooks: `test` (run before publish), `beforeBuild` and `afterDeploy` steps (e.g. version stamping, smoke test).
- Generated files start with `# GENERATED`. Don't edit them; change the map and run `.\infra\generate.ps1`. A hand-written workflow with the same name is never overwritten.
- **Database migrations**: the app that owns the EF Core migrations has `deploy.migrate` (`{ "project": "Core", "database": "<sqlDatabase key>" }`). Its workflow builds a migrations bundle (with `dotnet-ef` pinned to the project's EF Core version) before the Azure login and runs it before the app is deployed; a failed migration stops the deploy. The setup gives GitHub's app registration a database user with `db_ddladmin` and sets `AZURE_<DATABASE>_CONNECTION`. A push that changes only the migrations' project deploys too. Make breaking schema changes in two steps (expand, then contract).
- After an App Service deploy the workflow waits for its health check (2xx; 401/403/302/307 pass with a warning, for apps behind Easy Auth or locked to Front Door).
- One deploy per app and environment at a time (`concurrency`); in a manual run production comes last and isn't preselected.

![How a push becomes a deploy](images/diagram-deploy.png)

### 10. A container app

A containerised app (any language, built from its Dockerfile) on Azure Container Apps. It runs in a **Container Apps environment** (like an App Service plan for many apps) and pulls its image from a **container registry**; both belong to the project, the app owns only itself and its identity. Example spec: `examples/spec.containerapp.json` in the LazyBicep repo.

**Add it** (UI: `a` → Container App):

```powershell
.\infra\azure-setup.ps1 -AddResource -Kind containerApp
```

It asks the source folder, Dockerfile and build context, port, vCPU and memory (2 GiB per vCPU), replicas (0 = scales to zero), revision mode, ingress (external or internal), health path (its probes), sticky sessions and sign-in (`none` or `entra`); then which environment and registry it uses: pick existing ones or answer **new** (a new environment also asks its Log Analytics workspace). Which apps' resources it uses (Key Vault, Service Bus, storage, SQL) is asked as for any app. Sign-in details (excluded paths, `401` instead of the redirect, identifier URI, app roles) go into the app's `signIn` in the map by hand; see `infra/LAZYBICEP.md`, "Container Apps".

**Dry run, then Start** (scenario 2). For a container app a Start does more than for an App Service:

| Step | What happens | Why |
| --- | --- | --- |
| Azure resources | The app is created with the public placeholder image (`mcr.microsoft.com/k8se/quickstart:latest`, port 80) | The infrastructure never deploys code; a later Start passes back the image Azure runs, so it never undoes a deploy |
| Sign-in app registrations | With `signIn`: the app registration named after the app (redirect, ID tokens, no client secret, Assignment required); you are asked the Entra group whose members may sign in in this environment. Then `main.bicep` runs again so the sign-in is in front of the app | The app's own code never answers before its sign-in exists |
| GitHub environment | Variables `AZURE_<KEY>_NAME`, `AZURE_<KEY>_GROUP`, `AZURE_<REGISTRY>_NAME`; deploy roles AcrPush on the registry and Container Apps Contributor on the app | The workflow can push an image and change the app's image, nothing more |
| First image | Runs the app's workflow with `push-only`, waits for it, then deploys the pushed image with `main.bicep` (its port, probes, settings and Key Vault secrets come with it) | Asked first; waits for the sign-in and for the app's Key Vault secrets |

The app's workflow must already be on the branch it runs from (commit and push `.github/workflows` after adding the app). Missing Key Vault secrets: the next steps show `az keyvault secret set ... --file <a file only you can read> --encoding utf-8` (never `--value`, which ends up in the shell history), then start again.

**Deploy by push.** From then on a push to the environment's branch (changes under the app's `source`) runs its workflow: the image is built on the GitHub runner, pushed to the registry tagged with the commit SHA, the app's image is updated (nothing else), and the run waits until the new revision is ready and its health path answers (up to 5 minutes). The workflow refuses an app that still runs the placeholder or, with sign-in, has no sign-in in front of it.

**Check** shows each container app's image (placeholder or its own), its sign-in compared with the map, and its Key Vault secrets (by name). Never turn the sign-in off to debug: take the app offline with `az containerapp ingress disable` instead.

Not yet: custom domains and private networking for container apps, an environment or registry from another resource group, `deploy.migrate` in a container app's workflow.

### 11. Add a CI / build workflow

Workflows that deploy no Azure resource (build, test, pack, publish a package) go into the map's `builds` array and are generated the same way.

```json
"builds": [{
  "workflow": "ci.yml", "name": "CI", "branches": ["main", "{environments}"], "paths": ["src/**"],
  "jobs": [{ "id": "test", "name": "Test", "runsOn": "ubuntu-latest", "steps": [
    { "uses": "checkout" },
    { "uses": "setup-dotnet", "with": { "dotnet-version": "10.0.x" } },
    { "name": "Test", "run": "dotnet test" } ] }]
}]
```

Then `.\infra\generate.ps1` and commit. `"{environments}"` expands to every environment's deploy branch; no `branches` means manual runs only. To move an existing hand-written workflow under LazyBicep: describe it in `builds`, delete the file, generate, compare.

### 12. Upgrade GitHub Actions versions everywhere

All generated workflows reference actions by short name from `infra/catalog/workflows/actions.json` (e.g. `"checkout": "actions/checkout@<commit sha> # v7.0.1"`), pinned by full commit SHA with the release as a YAML comment. Change it there - the new release's commit from `gh api repos/<owner>/<repo>/git/ref/tags/<tag>` (annotated tags once more through `git/tags/<sha>`) - kit-wide via a LazyBicep PR, then `-Update`, run `.\infra\generate.ps1`, commit. Every workflow follows.

### 13. Change naming conventions

Names follow `{prefix}-{sub}-{type}-{env}` (lowercase, empty parts dropped, storage accounts and container registries without hyphens; Application Insights adds `-insights`). An app's identity is `{prefix}-{sub}-{apptype}-ident-{env}` (`identityPattern`), e.g. `contoso-shop-apiapp-ident-prod`. Patterns, type and environment abbreviations, the default prefix and length limits live in the project's `infra/naming.json`. Edit it before the first Start of an environment; renaming existing resources means new resources in Azure.

A kit update never changes the project's `naming.json`: a project from 0.1.0 copies the types `contapp`, `contenv`, `contreg` and `ident` (with their `maxLength`), `contapp` in `targets` and `contreg` in `noHyphens` from the LazyBicep repo's `infra/naming.json` before adding a container app.

### 14. A resource type the catalog doesn't have

An import writes a ready-made prompt for each unsupported type (classic CDN, Redis, Cosmos DB, Service Bus topics…) into `infra/new-kinds.md`. To add the kind for everyone:

1. Open Claude Code in the **LazyBicep repo** and paste the prompt from `new-kinds.md`.
2. A kind = `catalog/<kind>.bicep` (fragment), `catalog/<kind>.json` (blueprint), and only for new behaviour a handler in `azure-setup.ps1` or `generate.ps1`.
3. Test with `.\infra\generate.ps1` and a dry run, then open a PR to LazyBicep.
4. In the project: `initintoproject.ps1 <project>\infra -Update`, then `-AddResource -Kind <kind>`.

### 15. A solution in several repositories (deploy groups)

A solution split into repositories (`shop-backend`: the APIs, the functions, the migrations; `shop-clientapps`: the front ends) is still one setup: one map, one set of environments, one `main.bicep` in the workspace above them. Its apps are grouped by the repository their code is in, one group per repository.

- **UI:** `k` → `n` for each repository: pick its folder (the workspace's repositories not in a group yet), a key and a name, then tick its apps. The first group of a project without groups also makes one for the apps it doesn't take, in the project folder's own repository.
- **Script:** `.\infra\azure-setup.ps1 -NewGroup [-Group <key>] [-GroupName <name>] [-GroupFolder <folder>] [-GroupApps a,b]`; `-EditGroup -Group <key>`, `-MoveApp -Key <app> -Group <key>`, `-RemoveGroup -Group <key> [-MoveTo <key>]`.
- **VS Code:** the project page's **Deploy groups** tab.

What changes:

- **Each group's workflows go to its repository** (`<folder>\.github\workflows`), with `deploy-<group>.yml`, which deploys all of the group's apps in order. Commit them there; `generate.ps1` names the repositories.
- **A Start sets up the GitHub side per group:** its own app registration (`<prefix>-<sub>-<group>-deploy-<env>`) with the deploy roles of its own apps, its GitHub environment, variables, tokens and ruleset, in its repository. A group of Static Web Apps only needs no registration.
- **Each group can deploy an environment from its own branch:** asked in the Start, saved under `deployGroups.<key>.branch` in the answers when it differs from the environment's.
- **Moving an app** moves its workflow to the other repository; run a Start so the new group's registration gets its roles.
- **Removing a group** moves its apps to another, deletes its generated workflows and takes it out of the answers. Its GitHub environments and app registrations stay: the run gives the command to delete each.

![The demo as a workspace: the Backend group with its apps, workflows and branches](images/tui-deploy-groups.png)

### 16. Deploy the apps from here

The deploy workflows run by themselves on a push to an environment's branch ([scenario 9](#9-deploy-code-with-the-generated-workflows)). To deploy without a push, or every repository together, start them from here. It uses your GitHub CLI sign-in (`gh auth login`); GitHub itself never deploys across repositories.

- **UI:** Home → `e` (the selected environment), or `k` → `d` (one group) / `a` (all).
- **Script:** `.\infra\azure-setup.ps1 -Deploy -Environment test [-Group <key> | -Key <app>] [-DryRun]`.
- **VS Code:** **Deploy** (an environment's 🚀, or its card on the project page), **Deploy to <env>** on a group (the Deploy groups tab, or a group's 🚀 in the Setup view). The run page shows each workflow run with its state.

It shows each repository's branch and last commit first, then asks: `Deploy to test?`, production by typing `deploy production`. The groups run in order: a group whose apps use another group's apps (the front end calls the API) goes after it, the others at the same time. Without deploy groups each app's own workflow runs, the apps that migrate a database first. A failed run stops the runs after it; what already deployed stays. Exit 0 when everything deployed, 1 when something didn't (the log names it with the command for its run), 4 when not confirmed.

### 17. Other options

- `-Currency USD` (or GBP…) — cost estimate currency; EUR by default.
- `-RefreshToken` (UI: `t`; VS Code: **Start, with the Static Web Apps' deployment tokens set again** in the Command Palette) — re-set the Static Web App deployment token in GitHub.
- Automation/tests of the UI: `lazybicep.ps1 -Keys "d,wait:ask,Enter,snap" -Frames out.txt`.

## Troubleshooting and FAQ

| Symptom / question | What to do |
| --- | --- |
| `lazybicep.exe` "not recognized" in PowerShell | Use `.\lazybicep.exe` — PowerShell won't run programs from the current folder by name |
| SmartScreen warns about the .exe | Expected on a new PC (unsigned launcher); allow once, or run the `.ps1` |
| UI shows garbled boxes/colours | Use Windows Terminal |
| Wrong subscription or tenant | `az login --tenant <tenant>`, then `az account set --subscription <id>` |
| GitHub step fails (environment, variables, secrets) | `gh auth login` with an account that is admin of the repo |
| Static Web App deploy fails with a token error | Run Start with `-RefreshToken` (UI: `t`; VS Code: the Command Palette), e.g. after resetting the token in the portal |
| SQL "Database access" step can't connect | Allow it to add your IP to the firewall when asked; your account must be the SQL Entra admin you chose |
| Runtime warning about end of support | Pick a newer runtime when asked; old ones Azure no longer offers (e.g. net8.0) are replaced by the closest newer one |
| A container app still shows the placeholder page | It has no image of its own yet: commit and push its workflow, then run a Start (step First image), or run the workflow with `push-only` and Start again |
| Container app workflow fails: "still runs the placeholder" or "no Entra ID sign-in yet" | Its first image and its sign-in come from a Start (steps First image and Sign-in app registrations); afterwards the workflow deploys by itself |
| A container app's new revision doesn't start | Usually a Key Vault secret it references is missing: `-Check` lists them; put them in with `az keyvault secret set ... --file`, then restart the revision (the next steps give the command) |
| Nobody can sign in to a container app | Its app registration requires an assignment: the Entra group asked in the Start must be assigned and the user a member of it (`-` means nobody yet) |
| `-Check` reports an identity no app owns, or a role on an app's identity | An identity outside the map keeps its roles: delete it (command shown) once nothing uses it. A role on an app's identity lets its holder attach it to other resources: delete that role assignment (command shown) |
| Someone changed things in the portal | `-Check` to see drift, `-Start` to restore what the map says |
| I edited `main.bicep` / a `# GENERATED` workflow | Changes will be overwritten; put them in the map and run `.\infra\generate.ps1` |
| Where do project notes go? | `infra/README.md`. `LAZYBICEP.md` is replaced on kit update |
| Is a second Start safe? | Yes — idempotent; same answers change nothing |
| A Start stops with exit 3 | The saved answers are incomplete (`-Validate -Environment <env>` lists them) or Azure or GitHub refused one (a name taken, a branch missing, a subscription you can't see): the Start names it |
| A Start stops with exit 5 ("the plan changed") | Azure changed since the summary was read: read the new summary, then confirm it (new `-PlanHash`) |
| Deploy stops: "GitHub CLI is not installed or not signed in" | `gh auth login` with an account that can run the repositories' workflows |
| A deploy group's workflow fails at the Azure login | The group has no app registration in that environment yet: run a Start of the environment (after a new group or a moved app) |
| `-Validate`: "deployGroups <key>: repo ..., but <folder> is a checkout of ..." | The group's folder is a clone of another repository: fix the group's `repo` (`k` → `e`) or clone the right one there |
| The VS Code extension shows nothing | Open the folder that has `infra\` and trust it; check the *LazyBicep* output |
| A run stops: "the project's kit ... speaks -Ui protocol ..." | The kit is newer than the extension: install the `.vsix` of the kit's version |
| The LazyBicep icon is in every folder | It offers to add LazyBicep there; right-click the icon → **Hide** for a folder that doesn't need it |
| VS Code says the project's kit is older than the extension's | **Update the kit** (the Setup view's `...`), then Generate if it says `main.bicep` changes |
| Need more detail on a script | `-Help` on any script, `?` in the UI, `infra/LAZYBICEP.md` |

## Cheat sheet

| Task | Command (from project root) | UI |
| --- | --- | --- |
| Add kit to project | `<LazyBicep>\initintoproject.exe <project>\infra` | VS Code: Add LazyBicep to this project |
| Update kit | `<LazyBicep>\initintoproject.ps1 <project>\infra -Update` | — |
| New project map | `.\infra\azure-setup.ps1 -Init [-Analyze \| -Import -ResourceGroup <rg> \| -SpecFile spec.json]` | `n` |
| New map from a Bicep template | `.\infra\azure-setup.ps1 -Init -ImportBicep infra\main.bicep [-Out spec.json]` | — |
| Open another project | `lazybicep.exe -Project <folder>` | — |
| Preview analysis | `.\infra\analyze.ps1 [-Out spec.json]` | — |
| Preview import | `.\infra\import.ps1 -ResourceGroup <rg> -List` | — |
| Dry run | `.\infra\azure-setup.ps1 -DryRun -Environment <env>` | `d` |
| Create / update env | `.\infra\azure-setup.ps1 -Start -Environment <env>` | `s` |
| Prepare answers (no run) | `.\infra\azure-setup.ps1 -Answers -Environment <env> [-From <file>]` | `p` |
| Check answers offline | `.\infra\azure-setup.ps1 -Validate [-Environment <env> \| -All] [-NoBuild]` | Home: ✓ / N open |
| Only the summary | `.\infra\azure-setup.ps1 -SummaryOnly -Environment <env> [-Json]` | — |
| Start a read plan | `.\infra\azure-setup.ps1 -Start -Environment <env> -Confirm "start <env>" -PlanHash <hash>` | — |
| Check drift | `.\infra\azure-setup.ps1 -Check -Environment <env>` | `c` |
| Remove env | `.\infra\azure-setup.ps1 -Remove -Environment <env>` | `r` |
| Add resource | `.\infra\azure-setup.ps1 -AddResource [-Kind <kind>]` | `a` |
| Import into map | `.\infra\azure-setup.ps1 -AddResource -Import [-ResourceGroup <rg>]` | `a` → azure |
| Remove resource | `.\infra\azure-setup.ps1 -RemoveResource -Key <key>` | Map → `x` |
| Add a container app | `.\infra\azure-setup.ps1 -AddResource -Kind containerApp`, then push its workflow and Start | `a` |
| Take a container app offline | `az containerapp ingress disable -g <rg> -n <app>` (never turn its sign-in off) | — |
| Deploy the apps | `.\infra\azure-setup.ps1 -Deploy -Environment <env> [-Group <key> \| -Key <app>]` | `e`; `k` → `d` / `a` |
| New deploy group | `.\infra\azure-setup.ps1 -NewGroup` | `k` → `n` |
| Edit / remove a deploy group | `.\infra\azure-setup.ps1 -EditGroup -Group <key>` / `-RemoveGroup -Group <key>` | `k` → `e` / `x` |
| Move an app to another group | `.\infra\azure-setup.ps1 -MoveApp -Key <app> -Group <key>` | `k` → `m` |
| Kit into a workspace | `<LazyBicep>\initintoproject.exe <workspace>\<repo>\infra -Layout workspace` | — |
| Regenerate bicep + workflows | `.\infra\generate.ps1` | automatic after `a` / `x`; `g` after a hand edit |
| Help | `<script> -Help` | `?` |
| VS Code extension | `<LazyBicep>\install-vscode.exe` (after `git pull`), or the release's `lazybicep-<version>.vsix` | — |

Golden rules: change the map, never `main.bicep` or `# GENERATED` workflows; always dry run before Start; commit `infra\` and `.github\workflows` after every change.

---

LazyBicep is developed by **Netmedia** · https://netmedia.agency · netmedia@netmedia.hr
