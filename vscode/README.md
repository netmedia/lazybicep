# LazyBicep for VS Code

A front end to a project's LazyBicep kit (`infra/`), as `lazybicep` is: all the work stays in the project's
`infra/azure-setup.ps1` and `infra/generate.ps1`. The extension never starts anything in Azure by itself. Plan:
[docs/plans/vscode-extension.md](../docs/plans/vscode-extension.md).

## Install

Internal, not in the Marketplace. From a clone of LazyBicep: `git pull`, then `.\install-vscode.exe` at the root
(VS Code, Insiders, Cursor, Windsurf, VSCodium; `-Editor code` for one, `-Uninstall`; `./install-vscode.sh` on macOS
and Linux). It installs `vscode/lazybicep.vsix`. Every GitHub release carries the same as `lazybicep-<version>.vsix`.

## What it does (0.6.0)

- **0.6.0:** the LazySpec look. A **setup view** in place of the Project tree (the project, its environments with
  their actions, the map by layer, the deploy groups, Netmedia's banner); the **project page** in the editor with
  tabs (Resources, Connections, Environments, Deploy groups, Costs from `-Cost -Json`); the **catalog** as its own
  view; **runs as pages** (the questions as cards, the steps, what happens; a deploy's runs with their state on
  GitHub). The plan and DNS pages in the same look.
- **0.5.0:** **Deploy groups** in the Project view (a solution in several repositories: each group's repository and
  apps; new, edit, move an app, remove, deploy a group) and **Deploy the apps to an environment**.
- **0.4.2:** the environment menu's **Start, with the Static Web Apps' deployment tokens set again** (`-RefreshToken`,
  lazybicep's `t`), for a token reset in the portal.

### The kit from the extension (0.4.1)

- The extension carries the kit of its version (`kit/`: `initintoproject.ps1` and `infra/`, copied by
  `scripts/copy-kit.mjs` at build).
- **Add LazyBicep to this project:** in a folder without LazyBicep the view offers it (the icon shows in every
  folder). It asks, then runs `initintoproject.ps1 <folder>\infra`; the view starts and offers New project. The kit
  put in another way (`initintoproject` in a terminal, `git pull`) starts the view too.
- **Update the kit:** when the project's kit is older than the extension's (said once per version; the view's
  `...`), `initintoproject.ps1 <folder>\infra -Update`; when `main.bicep` changes with it, Generate is offered. A
  newer kit than the extension's: install the extension of that version.

### The editor (milestone B)

- **Activates** in a workspace with `infra/infra.map.json` or `infra/kit.json`; the status bar shows the kit's
  version and the open problems (a click validates).
- **The map and the answers with help:** `infra/infra.map.json` gets `infra.map.schema.json`,
  `infra/environments/*.json` get `answers.schema.json` (completion, hover help, shape checked).
- **Problems on their lines:** saving the map, an answers file, `naming.json` or the catalog runs
  `azure-setup.ps1 -Validate -All -Json -NoBuild` (debounced); each problem goes on its line in the Problems
  panel (`problems` of `infra/UI-PROTOCOL.md`; a kit before 0.4.0: on the file's first line; 0.3.0: always
  the full check; older: no validation, the status bar says so). When the kit stops (a broken answers file),
  the problems shown before stay, the status bar shows the kit's error and the output says why.
- **Generate and Prepare answers** save the open, changed files first: the kit reads them from disk.
- **The Project view:** the environments (complete or how many answers are open), the map's resources with their
  connections (a click opens the resource in the map), the catalog's kinds.
- **Commands** (LazyBicep: ...): Validate (the full check: also `main.bicep`, the workflows, Bicep build),
  Generate (`generate.ps1`), Prepare answers of an environment (`-Answers -Environment <env>`), Refresh.
- **A warning** when `main.bicep` or a `# GENERATED` workflow is edited: `generate.ps1` overwrites it; change
  the map.

### The plan and the start (milestone C)

- **Show plan** (an environment's button in the Project view, or the command): `azure-setup.ps1 -SummaryOnly
  -Environment <env> -Json` (Azure and GitHub read with your `az` and `gh` sign-in, nothing changed) in a page:
  the summary, the destructive part in red, the counts, the question. Open answers: what is missing.
- **Start this plan** (the page's button only): each confirmation typed exactly as the question asks
  (`start <env>`; production also its name), then `-Start -Environment <env> -Confirm <typed> -PlanHash <hash>`
  in a terminal: exactly the plan on the page runs, or nothing (exit 5 when it changed; the page reads the new
  one). One start at a time; closing the terminal doesn't stop it. Exit codes as messages (3 open answers, 4 not
  confirmed, 5 plan changed).
- Agents never start (AI-Assisted Development Rules 4.9): a start is a person's click and typing. The extension
  doesn't run in an untrusted workspace.

### The interactive runs (milestone D)

What lazybicep does, with the same `azure-setup.ps1 -Ui` (`infra/UI-PROTOCOL.md`):

- **An environment** (its right-click menu in the Project view, or the command): Dry run, Check (saved answers,
  no questions), Start (each change asked: `-Interactive`, so every question and every change is asked even when
  the saved answers are complete; the start with one typed confirmation is Show plan's), Remove all.
- **The map:** Add resource (the view's title, or a catalog kind's +), Remove resource (a resource's right-click
  menu), New project (when there is no map: the view offers it; ask, from a Bicep template, from a spec).
- **Deploy groups** (the Project view's section: each group's repository and apps; `infra/LAZYBICEP.md`, "Deploy
  groups"): New deploy group, Edit, Remove and Deploy this group on a group, Move on an app. **Deploy the apps to
  an environment** (an environment's right-click menu, or the view's title): `-Deploy`, the workflows started on
  GitHub with your `gh` sign-in and watched; the deploy is confirmed on the run, production typed.
- **The questions** come as VS Code inputs: a choice as a pick (the default chosen), yes/no as a pick (a
  destructive change: No first and chosen), several as a multi-pick, text in an input box. Typed confirmations
  (`delete prod`, a resource's name) are typed, never filled in. The back button goes to the previous question
  (before the first change); the earlier answer is offered again.
- **What happens** goes to the "LazyBicep runs" output; the current step is the progress; DNS records to add come
  in a page; the end is a message by its exit code. Stop (the status bar, the view's title, the notification's
  Cancel, or closing a question) asks first, then stops the setup and what it started; what was done stays.
- **One run at a time**: a plan's start, these runs, Generate and Prepare answers share one lock; a plan page
  opened during a run waits for it.
- Answers go to the setup as UTF-8 (`infra/UI-PROTOCOL.md`): any character can be typed.

Settings: `lazybicep.powershell` (empty: `powershell` on Windows, `pwsh` elsewhere), `lazybicep.validateOnSave`.

## Install

Internal, not in the Marketplace: every LazyBicep release on GitHub carries `lazybicep-<version>.vsix`.

```
gh release download v0.4.0 --repo netmedia/lazybicep --pattern *.vsix
code --install-extension lazybicep-0.4.0.vsix
```

## Build and test

```
cd vscode
npm install
npm run typecheck
npm test               # unit tests (vitest): -Validate -Json, problem places, the map, the plan and the start,
                       # the -Ui client against recorded runs (test/fixtures/ui-*.txt)
npm run test:vscode    # in a real VS Code (@vscode/test-electron, downloaded to .vscode-test/)
npm run build          # dist/extension.js and the schemas from ../infra
npm run package        # lazybicep.vsix (vsce; minified, with ../LICENSE and the kit): commit it
npm run check:vsix     # the committed lazybicep.vsix is what the sources make (CI runs it)
npm run screenshots    # the developer guide's docs/images/vscode-*.png (the demo in a real VS Code, offline)
```

CI (`.github/workflows/ci.yml`) runs all of it on every pull request; a tag `v<version>` (the version of
`infra/kit.json` and `package.json`) attaches the `.vsix` to its release (`.github/workflows/release.yml`).

`test:vscode` opens a temp project with this repository's kit, the demo's map and its test answers, with the fake
`az` and `gh` of `tests/fakes` first on the PATH: validate, generate, a plan read, a dry run (no write in the
fakes' log), an Add resource answered with its defaults. It never starts. To try it by hand: open `vscode/` in VS Code and press F5 with a
LazyBicep project as the workspace.
