# Changelog

What changed in LazyBicep, newest first. The kit's version is in `infra/kit.json`; a project takes a new kit
with `.\initintoproject.ps1 <project>\infra -Update`. What is built but not yet run against Azure:
[docs/TODO.md](docs/TODO.md).

## 0.6.1 (2026-12-12)

- **Fixed:** `-Validate` (and `-Answers`, `-SummaryOnly`) stopped with "You cannot call a method on a null-valued
  expression" in Windows PowerShell when an environment's answers had a `budget` but no `budgetEmails`; the missing
  answer is now listed as open (exit 3). Found preparing PiiGateway's `dev` answers.

## 0.6.0 (2026-12-05; the LazySpec look)

The plan: [docs/plans/vscode-look.md](docs/plans/vscode-look.md). The developer guide's VS Code chapter is
rewritten for it, with new screenshots.

- **Netmedia's colours, as in LazySpec:** red buttons, links, selection and section marks, green bars, amber for
  what is open, in the shade for a light or a dark theme (a high-contrast theme keeps its own).

- **VS Code, the setup view** in place of the Project tree: the project with its state, the environments (each
  with its actions), the map by layer, the deploy groups, Netmedia's banner. Without the kit or a map it offers
  Add LazyBicep or New project.
- **VS Code, the project page** in the editor, with tabs: Resources (by layer, with the names of an environment),
  Connections, Environments (the answers as a bar, the open ones, Deploy, Plan, Dry run, Start), Deploy groups (each
  group's repository, the group it waits for, its environments) and Costs (each environment's estimate against its
  budget, the resources side by side).
- **VS Code, the catalog** as its own view, collapsed under the setup view: every kind by layer, a filter, All / In
  the map, a kind's card with what it needs and asks, Add to the map. It can be dragged to the secondary side bar.
- **VS Code, runs as pages:** a run's questions as cards on a page of their own (Next, Back, Cancel), its steps
  and answers, what happens; a deploy shows each workflow run with its branch, commit, state and Actions link.
  The plan and DNS pages have the same look.
- **The kit:** `-Cost [-Environment <env>] [-Json]`, each environment's estimate from its saved answers (no Azure
  call); `-Deploy -Ui` sends each run as `deploy`, `started` and `deployed` events (`infra/UI-PROTOCOL.md`).
- **The terminal UI:** the environment's state as a chip (COMPLETE, n OPEN, NOT SET UP), the answers as a bar;
  the Deploy groups screen's environments as SET UP, NEXT START, NOT SET UP.
- **Fixed:** `infra/catalog/staticWebApp.json` had a raw line break in a string, which strict JSON readers refuse.

## 0.5.0 (2026-12-04; deploy groups, one setup across several repositories)

The plan: [docs/plans/multi-repo.md](docs/plans/multi-repo.md). All five steps are in:

- **The workspace layout:** `initintoproject` puts the kit into the Netmedia workspace above the solution's
  repositories (`-Layout workspace`; its repositories from `workspace.json`, else the git repositories one level
  down) and asks for a repository inside a workspace: in it, or in the workspace. VS Code's Add LazyBicep asks the
  same (In this repository / In the workspace).
- **Deploy groups** (`deployGroups` in the map, `infra/LAZYBICEP.md`): the apps grouped by the repository their code
  is in. Each group's workflows go to its repository, with the routing written in (no `infra/route.ps1` there) and
  `workflow_call`; `deploy-<group>.yml` deploys the group's apps in order (the migrating ones first,
  `deploy.after`). A group may deploy an environment from its own branch (`deployGroups.<key>.branch` in the
  answers). `-Validate` checks each group's folder is a checkout of its `repo`; removing an app takes it out of its
  group.
- **The setup per group:** steps 2 and 3 run once per deploy group, in its repository: its own app registration
  (`<prefix>-<sub>-<group>-deploy-<env>`, client id in `deployGroups.<key>.clientId`) with the deploy roles of its
  own apps only (none for a group of Static Web Apps), its GitHub environment, branch policy, ruleset, variables,
  tokens and migration connection, and a check that its workflows on the deploy branch are the generated ones.
  The answers need no `repo`; each group's branch is asked. Remove deletes every group's environment and app
  registration. The terminal UI shows each group's repository and branch.
- **Deploy** (`-Deploy -Environment <env>`, `-Group <key>` or `-Key <app>`, `-DryRun`): starts the workflows on
  GitHub with your GitHub CLI sign-in, on each repository's deploy branch: every group's `deploy-<group>.yml` in
  order (a group whose apps use another's, or name them in `deploy.after`, after it; groups without an order at
  the same time), without groups each app's workflow (the migrating ones first). It shows each branch's last commit
  first, asks (production: typed), watches each run and stops the runs after a failed one. `deploy-<group>.yml`
  takes a `nonce` so a deploy finds its own run.
- **Changing the groups:** `-NewGroup`, `-EditGroup`, `-MoveApp`, `-RemoveGroup` write the map and generate the
  workflows, each change confirmed (a removed group's workflows and answers go; its registrations and GitHub
  environments are named with the command to delete them). The first group of a project without groups makes a
  group of the project's own repository for the rest. lazybicep `k`: the Deploy groups screen (each group's
  repository, apps, branch and registration per environment; new, edit, move, remove, deploy one or all, generate);
  Home `e`: Deploy. VS Code: Deploy groups in the Project view with the same commands, and Deploy on an
  environment.
- A map without `deployGroups` makes the same workflows as before, byte for byte, and the same single app
  registration and GitHub environment.
- **Fixed:** in a terminal whose input is UTF-8, a run's first answer in the terminal UI was refused (Windows
  PowerShell puts a byte order mark before it: "No such subscription."). The setup ignores it now.
- **The developer guide:** a solution in several repositories (scenario 15) and deploying from here (16), the
  Deploy groups screen, the VS Code commands, troubleshooting and the cheat sheet.

## 0.4.2 (2026-12-04; the terminal UI and VS Code do the same work)

The terminal UI and the VS Code extension do the same work now.

- **lazybicep `p` Prepare answers:** `-Answers` for the selected environment on the Run screen: the answers from the
  defaults, what is still open listed; answer it in the file, then `p` again. No Azure call.
- **lazybicep `g` Generate:** `generate.ps1` on the Run screen, after a hand edit of the map. The Home footer names
  the action keys together (`d c s r p g a x`), so it fits in 120 columns.
- **VS Code: Start, with the Static Web Apps' deployment tokens set again** in the environment menu
  (`-RefreshToken`, lazybicep's `t`); a map without a Static Web App gets a message.
- The guide: Prepare answers writes the defaults and asks nothing (it said it asks the questions).

## 0.4.1 (2026-12-04; VS Code adds LazyBicep to a project)

- **VS Code: Add LazyBicep to this project.** The extension carries the kit of its version (`initintoproject.ps1`
  and `infra/`). In a folder without LazyBicep its view offers to add it (the LazyBicep icon shows in every
  folder): `initintoproject.ps1 <folder>\infra`, then New project. No clone of LazyBicep needed.
- **VS Code: Update the kit.** When a project's kit is older than the extension's: `initintoproject -Update` from the
  extension (offered once per version; the view's `...`); Generate is offered when `main.bicep` changes with it.
- **The extension in the repository:** `vscode/lazybicep.vsix` (`npm run package`), installed by
  **`install-vscode.exe`** / `.ps1` / `.sh` in VS Code, Insiders, Cursor, Windsurf, VSCodium (as LazySpec does). CI
  fails when it isn't what the sources make (`npm run check:vsix`); a release attaches it as
  `lazybicep-<version>.vsix`.
- `initintoproject.ps1` writes UTF-8 when its output is redirected (the extension reads it).
- `build-exe.ps1` builds `install-vscode.exe` too.

- **The developer guide's VS Code section in detail**, with screenshots (`docs/images/vscode-*.png`): the window, the
  Project view, the editor's help and problems, every command with what it runs, the plan page and its exit codes,
  the runs' questions, Stop and the end, the settings.
- **`npm run screenshots`** in `vscode/`: the screenshots from the Contoso Shop demo in a real VS Code, offline (the
  fake `az` and `gh`), captured through Electron's debugging port; it never starts.
- **Fix:** the warning on editing a generated file (`main.bicep`, a `# GENERATED` workflow) now comes with the first
  edit, not the second (VS Code reports a clean document's first edit before it is dirty).

## 0.4.0 (2026-12-03; with the VS Code extension)

What an editor needs from the kit (plan: [docs/plans/vscode-extension.md](docs/plans/vscode-extension.md),
milestone A).

- **`infra/infra.map.schema.json`**: the map's JSON schema (a kit file): the project, the resources with their
  catalog kinds, connections, sizes, settings, deploys. A test keeps its kinds equal to the catalog's.
- **`infra/UI-PROTOCOL.md`**: the `-Ui` protocol written down: every event, every kind of question and its
  answer, `<` back, exit codes, the JSON modes.
- **`hello`**, the first event of every `-Ui` run: `{ "t": "hello", "protocol": 1, "kit": "<version>" }`. A client
  refuses a protocol it doesn't know; lazybicep ignores it.
- **`-Validate -Json` `problems`**: each problem once more with its `file`, `path` (`names.api`,
  `resources[key=api]`) and `severity` (`error`, `warning`). The fields before it are unchanged.
- **The map names its schema**: `"$schema": "./infra.map.schema.json"` first in `infra.map.json`, written with the
  map (`-Init`, `-AddResource`, `-RemoveResource`), so an editor checks it with the project's own kinds.
- **`-Ui` answers in UTF-8**: the setup reads its standard input as UTF-8 under `-Ui` (it was the console's code
  page: `Čakovec` arrived garbled), and lazybicep writes its answers so. A test sends a title with carons.

The extension, `vscode/` (milestone B, the editor; [vscode/README.md](vscode/README.md)):

- The map and the answers get the kit's schemas (completion, hover help).
- `-Validate -Json -NoBuild` on save: each problem on its line in the Problems panel.
- The Project view: environments with their open answers, resources with their connections, the catalog.
- Commands Validate, Generate, Prepare answers; the kit version in the status bar; a warning on editing a
  generated file.
- Tests: unit (vitest) and in a real VS Code (`@vscode/test-electron`), offline.

Milestone C, the plan and the start:

- **Show plan** of an environment (the view's environments, or the command): `-SummaryOnly -Json` in a page: the
  summary as the console shows it, the destructive part in red, the counts, the question. Open answers: what is
  missing, with a link to them.
- **Start this plan**: the page's button, then each confirmation typed exactly (`start <env>`; production also
  its name), then `-Start -Confirm <typed> -PlanHash <the plan shown>` in a terminal, so exactly that plan runs.
  Exit codes as messages: 3 open answers (the Problems panel), 4 not confirmed, 5 the plan changed (the page
  reads the new one).
- Not in an untrusted workspace (the kit's scripts run).

Milestone D, the interactive runs (what lazybicep does, over the `-Ui` protocol):

- **Dry run, Check, Start (each change asked: `-Interactive`, every question and change asked even with complete
  answers; the one-confirmation start is Show plan's), Remove all** of an environment; **Add resource** (also from a
  catalog kind), **Remove resource** (from a resource), **New project** (ask, from a Bicep template, from a spec;
  the view offers it when there is no map).
- The questions as VS Code inputs: `select` and `confirm` as picks (a destructive change: No first), `multi` as a
  multi-pick, `text` as an input box (typed confirmations too); the back button sends `<`, the earlier answer is
  offered again. The log in the "LazyBicep runs" output, the steps as the progress, DNS records in a page, the
  end as a message by its exit code (no summary from the setup: an error). Stop (the status bar or the view's
  title while a run goes) asks first and stops the setup with what it started (`az`, `gh`).
- One run at a time: a plan's start, the interactive runs, Generate and Prepare answers share one lock; a plan
  page opened during a run waits for it, then reads its plan.
- Tests: the protocol client against recorded `-Ui` runs (a dry run, questions, a step back); in VS Code a dry
  run and an Add resource answered with its defaults.

Milestone E, delivery:

- **The `.vsix`**: `npm run package` in `vscode/` (`vsce`; the bundle, the schemas, README and LICENSE only).
  Internal, no Marketplace: `code --install-extension lazybicep-<version>.vsix`.
- **CI** (`.github/workflows/ci.yml`, every pull request and `develop`): the kit's tests in Windows PowerShell 5.1
  and PowerShell 7, the extension's types, unit tests, the extension in VS Code, and the `.vsix` as an artifact.
  Offline (the fake `az` and `gh`).
- **Release** (`.github/workflows/release.yml`): a tag `v<version>` (equal to `infra/kit.json` and
  `vscode/package.json`, on `develop` or `main`, else it fails) builds the `.vsix` with CI's extension tests and
  attaches it to the GitHub release of that tag. The build has a read-only token; only the job that attaches it
  may write.
- **The developer guide** has a section on the extension (install, the editor, the plan and its start, the
  runs); the Word guide rebuilt.

## 0.3.1

The agent's other two inputs: a project's own Bicep template, and a project folder to open.

- **`-Init -ImportBicep <main.bicep | folder> [-Out spec.json]`**: a new project's map from its own Bicep
  template, offline (the Bicep CLI only). The new kit file `infra/import-bicep.ps1` compiles the template with
  its modules and reads its parameter files (`*.bicepparam`, `*.parameters.json`, `parameters.<env>.json`; the
  environment from the file name). It evaluates the template per environment, then maps it by the same rules
  as the import from Azure. The result is the kinds, sizes, connections (settings by host name, Key Vault
  references, role assignments), every environment's answers, and a prompt in `infra/new-kinds.md` for each
  type the catalog lacks. What only Azure knows (`uniqueString`, a resource group's region) is listed as open.
  The template is never changed: one at `infra/main.bicep` is copied first, with its modules and parameter
  files, to `infra/original/`. `-Out` writes only the spec.
- **`infra/import.ps1 -Snapshot <file>`**: every Azure read answered from a file (what `import-bicep.ps1`
  makes); no `az` call. A database's key is made from its name like the other resources' (`db`, not
  `contosoShopSqldbProd`).
- **`lazybicep -Project <folder>`** (also `lazybicep.exe`): opens that project's `infra/` from anywhere and
  runs the project's own kit from its root. A folder without the kit stops with exit 2. Home shows each
  environment's saved answers as complete (`✓`) or `N open`, and a complete one's Start reads `start <env>`.
- **`-Validate -NoBuild`**: the map and the answers only, without `generate.ps1 -Check` and the Bicep CLI.
- **One branch per environment.** The default branches are now `production` (prod), `staging` (stag), `test`,
  `develop` (dev) and `acceptance` (accp); `naming.json` can set its own under `branches`. Each app has one
  deploy workflow, triggered by every environment's branch. `-Validate` lists two environments on one branch,
  and `generate.ps1` warns about it.
  Answers already saved keep their branch; new answers (`-Answers`, a start's question, a copied environment)
  get the new defaults, so `dev` deploys on every push to `develop` once its answers are saved: say so to the
  team before regenerating the workflows.
- **`-Init -SpecFile` never overwrites a `main.bicep` of your own**: `generate.ps1` refuses a `main.bicep` it
  didn't make, unless `infra/original/` keeps the same file (`-Init -ImportBicep`).

## 0.3.0

An agent (netmedia:agent-sys) prepares an environment completely as files; a person starts it with one
confirmation after one summary. Agents never run `-Start` (AI-Assisted Development Rules 4.9).

- **Prepared answers.** Every answer a start reads is in `infra/environments/<env>.json`; its shape is the new
  kit file `infra/answers.schema.json`. That covers the subscription, tenant (optional), region, prefix, names
  and groups, sizes and choices, SQL admin, domains, values, sign-in groups, GitHub repository and branch, and
  the budget and its mails. Secrets stay names in the map, never values. `-Answers -Environment <env>
  [-From <answers or spec>]` writes them without a run: it fills in the defaults and lists what is still open,
  with no Azure or GitHub call. A spec's `environments` section is written by `-Init -SpecFile` too.
- **`-Validate [-Environment <env> | -All] [-Json]`**, offline. It checks that the map, `naming.json` and the
  answers are complete and consistent, and that `main.bicep` and the workflows are current
  (`generate.ps1 -Check`). It also runs `bicep build` and `bicep lint` with the Bicep CLI. Exit 3 comes with the
  list of what is open.
- **A start without questions.** `-Start` / `-DryRun` with complete answers asks nothing. It looks first
  (read-only), then shows one summary:
  - the what-if and every step's actions;
  - the cost and the budget;
  - in red, what is destructive (deletes, replaces, downgrades, dropped or overwritten settings), each marked
    reversible or irreversible.

  Then it asks once, with no default: type `start <env>` (production: also `production`). Before the
  deployment, the what-if is compared with the summary's.
- **The start's options.** `-SummaryOnly [-Json]` gives the summary and its plan hash. `-Confirm "start <env>"
  -PlanHash <hash>` confirms in advance. `-Interactive` asks the questions as before, and `-NoColor` turns
  colour off.
- **Incomplete answers.** A person at a console or in lazybicep gets the questions as before. A caller that
  can't answer stops before any Azure call, with exit 3.
- **Exit codes**, stable from now on: 0 done, 1 open items, 2 error (was 1), 3 answers incomplete or unusable,
  4 not confirmed, 5 plan changed.
- **Tests**: `tests/Invoke-Tests.ps1` (Windows PowerShell and `-Shell pwsh`) builds the Contoso Shop demo in a
  temporary folder and runs the kit against a fake `az` and `gh` (`tests/fakes/`), which log every call and
  never reach Azure or GitHub.

## 0.2.1

- **The developer guide in Word is made by the `netmedia-document` plugin**, as every Netmedia document: the
  Netmedia cover, contents, styles and document history. `docs/documents.json` lists the document (source, title,
  version from `infra/kit.json`, history); `docs/build-documents.ps1` builds it (`-Pdf` for a PDF too). pandoc and
  `docs/tools/build-docx.ps1` are no longer needed.

- **A container app's own address**: `{<key>.host}` of a `containerApp` is made from its name and its
  environment's default domain (`<name>.<domain>`; internal ingress `<name>.internal.<domain>`), not from its
  `ingress.fqdn`, so the app may use it in its own settings without a cycle (`Mcp__PublicBaseUrl =
  https://{gateway.host}`). The output `<key>HostName` is unchanged; the setup reads the same value from Azure.
- **`{<key>.signInClientId}`**: a container app's sign-in client id (`<key>SignInClientId`), only for an app with
  `signIn`. Empty until the step Sign-in app registrations; the app runs the placeholder until then, so its own
  image never sees it empty (the setup's settings check expects it empty too). A container app's setting that
  uses it is set with its own image only (`<key>SignInSettings`, like the Key Vault secret settings), so the
  placeholder revision never gets an empty value.
- **`{envName}` of `development` is `Dev`** (AZ 12.5): the apps' `ASPNETCORE_ENVIRONMENT` /
  `AZURE_FUNCTIONS_ENVIRONMENT` in `dev` was `Development`, which made `IsDevelopment()` true in Azure. Every other
  environment keeps its full name capitalized (`Production`, `Test`...); the GitHub environment keeps the full
  name `development` (AZ 12.2). A `dev` app now loads `appsettings.Dev.json`.
- **`{tenantId}`** (`tenant().tenantId`) and **`{loginEndpoint}`** (`environment().authentication.loginEndpoint`,
  `https://login.microsoftonline.com/`); the setup fills them from the chosen subscription's tenant and
  `az cloud show`.
- **Project tags**: `project.tags` of the map (name -> value, AZ 2 `client`, `owner`...) on every resource after
  the kit's `project`, `environment` and `managed-by`, which they can't replace (refused, also by `-Init`).
  Asked in a new project ("Extra tags for every resource", `name=value, ...`; a spec file's `project.tags`); put
  on a resource group the setup creates; `-Check` reports an existing group without one (the what-if covers the
  template's resources). A name has 1-128 characters without `# : < > \ / ? & % " !` or control characters, a
  value up to 256 without `" % !`, control characters or a final `\` (the same check in `-Init` and
  `generate.ps1`); at most 47 (50 on a resource with the kit's 3). Names `true`, `false`, `null` are quoted in
  Bicep. Maps without `project.tags` make the same tags line as 0.2.0.
- `examples/spec.containerapp.json` uses all of them.
- **Health checks of the deploy workflows end after 5 minutes**: the container app's and the App Service's
  health step looped 30 times (`az` + `curl --max-time 20` + `sleep 10`), up to about 15 minutes. Now a deadline
  at start + 300 s (curl's `--max-time` and the sleep capped by the time left, `az containerapp show` under
  `timeout`) and `timeout-minutes: 6` on the step. Green still means the health path answered.
- **First image waits for the secrets put in by hand**: besides the Key Vault secrets the app's settings
  reference, the step (before the build and again before the deploy) checks every `by: hand` secret the map gives
  the app (a vault's `secrets[]` with `app` = the app, or without `app` in a vault whose `handSecrets` restart it),
  by name only; a missing one stops it before any deployment, and the next steps say how to put it in.
- **Sign-in accepts the client id only (security, CWE-863)**: with `signIn.identifierUri: true` the container
  app's `allowedAudiences` also held `api://<client id>`, so an app-only token issued for that URI (a daemon's
  client credentials, another API sharing the registration) passed on the signed-in routes as if a user had signed
  in. `identifierUri` now changes only the app registration (the setup's step); the sign-in is for users, and an API
  for applications lives on an excluded path and validates its own tokens. A map with `identifierUri` gets a
  shorter `allowedAudiences` in `main.bicep` (the what-if shows the change).
- **Allowed regions**: `project.regions` of the map (a list, e.g. EU only, AZ 2) puts `@allowed([...])` on
  `main.bicep`'s `location` (and limits `staticLocation` to those of them), so a deployment elsewhere fails; the
  setup offers only those regions for a new resource group (a choice) and stops on an existing group in another
  region. Asked by `-Init` ("Regions the resources may be in", `-` = any; a spec file's `project.regions`), then the
  default region is one of them. `regions.default` must be in the list. Maps without it: unchanged.
- **Actions pinned by commit SHA** (supply chain): every action in `catalog/workflows/actions.json` is
  `<owner>/<repo>@<40-character sha> # <release>`; the release stays readable as a YAML comment on the `uses:`
  line (Dependabot updates both). The SHAs are the current releases of the same major tags (checked
  2026-11-20); the `$comment` says how to upgrade. Generated workflows change only in their `uses:` lines.

## 0.2.0 (on `develop`, the default branch; not tagged yet)

Everything since 0.1.0. Why the identity model and the Container Apps kinds are built this way:
[docs/architecture/](docs/architecture/README.md).

### Every app has its own identity

- **App-owned user-assigned identities**: every App Service, Function App and Container App signs in to Azure as
  its own user-assigned managed identity (new kind `appIdentity`, naming type `ident`, named
  `{prefix}-{sub}-{apptype}-ident-{env}` by `naming.json`'s `identityPattern`), made with the app (`creates`),
  removed with it, never shared, one per app per environment. Its roles, Key Vault reads and SQL database user
  exist before the app starts. No system-assigned identity any more.
- Settings: `AZURE_CLIENT_ID` for every app; `keyVaultReferenceIdentity` (App Service, Function App);
  `AzureWebJobsStorage__credential` / `__clientId` and Flex deployment storage as `UserAssignedIdentity`
  (Function App); `<Name>__credential` / `__clientId` next to a function app's identity-based connections; SQL
  connection strings with `User Id=<client id>`. Brace values `{<key>Identity.clientId}`, `.principalId`, `.id`.
- `-Check` reports an `ident` identity no app of the map owns, and roles on an app identity's own scope that let
  someone attach it elsewhere (Managed Identity Operator, Managed Identity Contributor, Contributor, Owner, User
  Access Administrator). Reported only.
- Removal: an app's role assignments first, then the app, then its identity (`-RemoveResource` and `-Remove`).
- **Maps from 0.1.0**: none is in use, so nothing breaks; an app entry without `identity` keeps its
  system-assigned identity until it is removed and added again. An imported app (connect) on a system-assigned
  identity is switched to its own by the start; the next steps list the old identity's role assignments and SQL
  users to remove by hand.

### Container Apps

- **`containerApp`** (naming type `contapp`, a deployment target): a containerised app from its Dockerfile on
  Azure Container Apps, HTTPS only, external or internal ingress, port, vCPU / memory, replicas, revision mode,
  sticky sessions, startup / liveness / readiness probes on its health path (within the platform's limits), Key
  Vault secrets by reference (`keyVaultUrl` + its identity, `secretRef`; never a value in `main.bicep`).
- **`containerAppsEnvironment`** (`contenv`): workload profiles with the Consumption profile, logs to a Log
  Analytics workspace of the map through a diagnostic setting. **`containerRegistry`** (`contreg`): Basic by
  default, admin user and anonymous pull off, the name checked globally; the apps pull with AcrPull on their
  identity. A new project gets the app, its environment and registry from one pick.
- **The image belongs to the app's workflow**: a new app starts with the placeholder
  `mcr.microsoft.com/k8se/quickstart:latest`; every later start passes back the image Azure runs, so `main.bicep`
  never changes it.
- **Sign-in** (`signIn`): the platform's sign-in with Entra ID (ID token, no client secret, token store off;
  redirect or 401; excluded paths, `/x` with each `/x/*`, the health path always; optional identifier URI and app
  roles). The new step **Sign-in app registrations** makes or updates the app registration per environment, each
  change asked (redirect, ID tokens, Assignment required with the group asked per environment), and runs
  `main.bicep` again with its client id in the same start.
- The new step **First image**: runs the app's workflow with `push-only`, waits for it and deploys the pushed
  image with `main.bicep`, once the sign-in and the Key Vault secrets are there.
- **Deploy workflow** `catalog/workflows/containerApp.yml`: image built on the runner, pushed tagged with the
  commit SHA, only the image updated, then the health wait (2xx, up to 5 minutes); OIDC with AcrPush on the
  registry and Container Apps Contributor on the app; variables `AZURE_<KEY>_NAME`, `AZURE_<KEY>_GROUP`,
  `AZURE_<REGISTRY>_NAME`; `deploy.env` as BuildKit secrets. Refuses an app on the placeholder or without its
  sign-in.
- Cost estimate (registry by tier, apps at the Consumption price of their minimum replicas), `-Check` (image,
  sign-in, Key Vault secrets), removal order (app, then identity; environment and registry only when no app uses
  them). Roles AcrPull, AcrPush, Container Apps Contributor; Key Vault, Service Bus, storage and SQL take
  container apps as users.
- Not yet: custom domains and private networking (VNet) for container apps, an environment or registry shared
  from another resource group, `deploy.migrate` in a container app's workflow.

### Import and analysis

- The import reads Container Apps, their environments and registries (image only as information, sign-in
  settings, Key Vault secret names; never values) and user-assigned identities: the identity of exactly one
  imported app becomes that app's, a shared or unused one is reported.
- The analysis suggests a container app for a .NET web project, Node or Python server with a `Dockerfile` (or
  `Containerfile`) in its folder: port from `EXPOSE`, build context from what it copies, one environment and one
  registry for all.

### Other changes

- Hand-secret next steps write `az keyvault secret set ... --file <a file only you can read> --encoding utf-8`:
  the value never goes into the process list or the shell history.
- Service Bus API `2024-01-01` (the `minimumTlsVersion` lint warning on `2021-11-01`).
- `logAnalytics` also serves a Container Apps environment.
- **Entra app registrations are adopted by id, never by display name alone** (the sign-in registrations and the
  GitHub deploy registration): the saved client id first, then the live sign-in's client id; a registration found
  only by its name is taken only when you are its sole owner (else the run stops and says so). New registrations
  and service principals get you as their owner; `-Check` reports owner, redirect, ID-token and
  Assignment-required drift. An environment whose deploy registration has no owner: set `<deployKey>ClientId` in
  `infra/environments/<env>.json` or add yourself as its owner.
- Values from the environment's answers, Azure and Graph are checked before they reach `az` / `gh` (group ids as
  GUIDs, Key Vault secret names, redirect and identifier URIs), and arguments to `az.cmd` with `"`, `%` or line
  breaks are refused.
- `docs/tools/build-docx.ps1` takes Netmedia's document template from the `netmedia-document` plugin's theme.

### New project: from the solution or from Azure

- **Analyze the solution** (`infra/analyze.ps1`, `-Init -Analyze`): .NET, Node and Python projects become
  App Services, Function Apps and Static Web Apps; connection strings, packages and code suggest SQL
  databases (keyed by the connection string's name), Service Bus and its queues, storage and queues, Key Vault
  and Application Insights. Each suggestion is offered with what it was found from.
- **The apps' configuration**: every setting each app reads is sorted into identity-based settings under the
  app's own names (a trigger's `Connection`), Key Vault secrets you put in (read through Key Vault
  references), values asked per environment (the map's new `values`) and code changes for managed
  identities. Only names leave the files, never values.
- **Import from Azure** (`infra/import.ps1`, `-Init -Import`, and `a` then azure in an existing map): pick
  resource groups and resources; **connect** (their real names become the environment's answers, a start
  adds what is missing) or **new** (made fresh by the map's definitions). Kinds the catalog lacks get a prompt
  each in `infra/new-kinds.md`.
- A spec's apps can carry `config`; `namingType` (`dfunc` for Durable Functions).
- A runtime Azure no longer offers (net8.0 since 2026-11-10) is suggested as the closest newer one.

### Catalog

- **`frontDoor`**: Azure Front Door Standard/Premium in front of an app of the map (one endpoint, HTTPS only,
  health probes, optional caching). A blueprint's `requires` can name several kinds.
- **`appConfiguration`** (Developer by default, no access keys, you as Data Owner), **`blobContainer`** (private,
  one name in every environment, roles on the container) and **`eventGridSubscription`** (a resource's events
  to a function; made once the function is deployed, so the start after the app's first deploy). Roles:
  Storage Blob Data Reader, App Configuration Data Reader / Owner; naming types `appconf`, `blob`, `evgs`;
  the import and the analysis know App Configuration.
- **SQL**: the apps' database users get `EXECUTE` on `dbo` (`dbGrants`); production databases keep 35 days of
  point-in-time restore and long-term backups (weekly 4 weeks, monthly 12 months, yearly 5 years).
- Two Flex Consumption apps can share one storage account.

### Environments

- **Monthly budget** per environment: asked after the cost estimate; the step Budget sets
  `monthly-<environment>` on the environment's resource group with mails at 80 % and 100 % and at the
  forecast (set apart from `main.bicep`; deleted with the environment).
- **Production gate**: production deploys from a branch only; each deploy branch is offered a ruleset (reviewed
  pull requests, no force-push or deletion; admins may bypass it), by default for production.
- `ASPNETCORE_ENVIRONMENT` / `AZURE_FUNCTIONS_ENVIRONMENT` are the environment's name, capitalized
  (`{envName}`: `Production`, `Test`...), so `appsettings.<Environment>.json` loads.

### Deploy workflows

- **Database migrations** (`deploy.migrate`): an EF Core bundle built before the Azure login and run before the
  app is deployed; the GitHub app registration's database user (`db_ddladmin`); `dotnet-ef` pinned to the
  project's EF Core version; the migrations' project in the triggers.
- `concurrency` per app and environment; the branch and the manual choice through `env` (no script injection);
  `deploy.env` for build-step secrets; a map step may have `env`.
- An App Service's health check after the deploy (2xx; 401/403/302/307 pass with a warning).
- Production last in manual runs, and not preselected.
- Generated workflows take their actions from `catalog/workflows/actions.json` (Node 24 actions); the map's
  `builds` (CI workflows without an Azure resource).

### Kit

- **The developer guide in Word** (`docs/LazyBicep-Developer-Guide.docx`, Netmedia's document template) and
  its tools: `docs/tools/screenshots.ps1` makes the guide's UI screenshots from the Contoso Shop demo (the
  account and subscriptions replaced by demo values), `docs/tools/build-docx.ps1` the Word file (pandoc and
  Word). lazybicep's test mode: `-Html` (every snap as an HTML page in the terminal's colours), `stop:done`.
- The tool's files are `lazybicep.ps1` / `.exe` and `LAZYBICEP.md`; `initintoproject.ps1 -Update` removes a
  project's files under the tool's earlier name.
- `initintoproject.ps1`: a target that isn't an infra folder asks whether to create `<target>\infra`.
- Fixes: confirmations that lost their last value (`"$x?"` is a variable named `x?` in PowerShell); removing a
  database or an app cleans up what refers to it (migrations, values, secrets, a Front Door's origin).

## 0.1.0 (2026-10-22)

LazyBicep 0.1.0 by Netmedia: a project's Azure infrastructure from one map, with a terminal UI.
