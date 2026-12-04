# Plan: deploy groups, one setup across several repositories

Status: proposal of 04.12.2026; the open questions decided the same day (below). Steps 1 (workspace layout) and 2
(the map and generate) built on 04.12.2026 (PR #22); step 3 (the setup per group, PR #23) and step 4 (Deploy) the same day; 5 to do.

## The problem

A LazyBicep project today is **one repository**: the map, the answers, `main.bicep`, the deploy workflows, the
GitHub environments and the trust GitHub Actions gets in Azure (OIDC) all belong to the repository the kit is in.
That fits a single repository with several apps (a backend, functions and a front end side by side).

Many projects are split instead:

| Repository | What it deploys |
|---|---|
| `shop-backend` | the API (App Service), the functions (Function App), the database migrations |
| `shop-clientapps` | the front ends (Static Web Apps) |

They are **one setup**: one set of environments, one resource group per environment, the front end calls the API,
the API reads the same Key Vault. But each repository deploys only its own code, from its own branches. A
developer wants to deploy one part, or all of it together.

## Decided (04.12.2026)

1. The grouping is called a **deploy group**.
2. **Where the map lives is asked** when LazyBicep is added: in a single-repository project, inside the repository
   (as today); in a multi-repository solution, in the folder above the repositories, the Netmedia **workspace**.
3. **One deploy group per repository**: a repository is never split into several groups.
4. **Deploying several groups together is local only** (lazybicep, VS Code, the command line, with the
   developer's GitHub CLI sign-in). No cross-repository workflow and no GitHub App.

## The idea

The resources are defined as today. Then the **apps are grouped into deploy groups**: a group has a name and a
repository, and holds the apps whose code is deployed from there.

- **By default there is one group**, `main`, in the repository the kit is in, holding every app. That is exactly
  today's project: nothing changes for it.
- **A new group** gets a name and a repository, and apps moved into it. Everything else is **derived from its
  apps**, nothing asked twice: the GitHub environments it needs, the variables (`AZURE_<KEY>_NAME`), the Static
  Web Apps' tokens, the migration connection, the deploy roles in Azure, the branch rulesets, the workflows.
- **Generation is per group**, so per repository: each group's workflows go to its repository, with its apps
  only.
- **Deploying** works on groups: one app, one group, or all groups, in order.

The map, the answers, `main.bicep` and the kit stay in **one place, the project folder**: the repository in a
single-repository project, the workspace in a multi-repository one. Azure itself is made, checked and removed from
there. A group deploys **code** to its apps, never infrastructure.

## Where the kit lives

`initintoproject` (and VS Code's Add LazyBicep) asks it:

| Layout | The kit (`infra/`, `lazybicep.exe`) | The groups' repositories | When |
|---|---|---|---|
| **Single repository** | in the repository, as today | the same repository (one group, `main`) | the default when run inside a git repository |
| **Workspace** | in the workspace folder, above the repositories | the repositories in it (`shop-backend/`, `shop-clientapps/`) | offered when run in a folder that is not a git repository but holds some, or has a Netmedia `workspace.json` |

- **A workspace's repositories are found for you:** from `workspace.json` when there is one, else the git
  repositories one level down, each with its `origin` on GitHub. The first map's groups are suggested from them,
  one per repository that has apps.
- **The workspace should be versioned:** the map and the answers are the project's infrastructure. A Netmedia
  workspace in layout `workspace` is a git repository of its own; a workspace that isn't one gets a warning (the
  setup works, but nothing keeps the history of the map). Its own repository is no deploy group: it deploys
  nothing.
- **The code repositories get only `.github/workflows`** from LazyBicep, never the kit.
- A single-repository project can still give a group to another repository (the map in `shop-backend`, a group in
  `../shop-clientapps`); the workspace is the layout for that, so the UI suggests moving the kit up when a second
  repository is added.

## What is in a group, what isn't

| In a group | Not in a group |
|---|---|
| The apps with code: App Service, Function App, Static Web App, Container App | The resources they use: plans, SQL, Key Vault, storage, Service Bus, App Configuration, Insights, Front Door, identities |
| Their deploys: build, test, migrations, publish | Those stay with the setup (Start) in the project folder, shared by every group |

The migrations belong to the group of the app that owns them (`deploy.migrate`).

## The map

```json
"deployGroups": [
  { "key": "backend",    "name": "Backend",     "folder": "shop-backend",    "repo": "netmedia/shop-backend",
    "apps": ["api", "jobs"] },
  { "key": "clientapps", "name": "Client apps", "folder": "shop-clientapps", "repo": "netmedia/shop-clientapps",
    "apps": ["web"] }
]
```

- `apps`: the keys of the group's apps. Each app is in exactly one group. In a single repository an app in no
  group is in `main`; in a workspace adding an app asks for its group.
- `folder`: the repository's checkout, relative to the project folder (`.` in a single repository).
  `generate.ps1` writes the group's workflows into `<folder>/.github/workflows`.
- `repo`: owner/name on GitHub, read from the folder's `origin` (asked when there is none). Two groups can't
  share a repository or a folder.
- An app's `deploy.source`, `paths`, `dockerfile`, `context` are relative to **its group's** repository root,
  so the workflow runs there unchanged.
- **No `deployGroups`:** one implicit group `main` in the project's own repository with every app, and the `repo`
  answer of today. Every existing map and answers file keeps working unchanged.

Per environment, the answers keep the deploy branch per group (default: the environment's branch, so usually
nothing extra is asked; a group may differ, e.g. `main` for production in the client apps):

```json
"deployGroups": { "backend": { "branch": "production" }, "clientapps": { "branch": "main" } }
```

## The setup's GitHub steps, per group

GitHub's trust is per **repository and environment** (the OIDC subject is
`repo:<owner>/<name>:environment:<env>`), and one group is one repository, so each group gets its own. The steps
"2. GitHub -> Azure trust" and "3. GitHub environment" run once **per group**:

1. An app registration per group and environment (`<prefix>-<group>-github-<env>`), trusted by that repository's
   environment only.
2. The deploy roles of the group's apps only: the client apps can't deploy the API, and the other way round.
   A group of Static Web Apps only needs no app registration at all (they deploy with their tokens).
3. The migrating deploy's database user, for the registration of the group that migrates.
4. The GitHub environment in the group's repository: `AZURE_CLIENT_ID` (its registration), tenant, subscription,
   the `AZURE_<KEY>_NAME` of its apps, its Static Web Apps' tokens, its migration connection.
5. The ruleset on the group's deploy branch.

`-Check` reports per group: its environment, trust and variables, and whether the workflows on the deploy branch
are the ones `generate.ps1` makes (read with `gh api .../contents`, so a repository not checked out can be checked
too). A repository the GitHub CLI's account can't reach is reported; the other groups still run. Remove (an
environment) takes every group's GitHub environment and trust.

A map from today moving to groups: the old registration (`<prefix>-github-<env>`) stays with the `main` group
until it is renamed; the setup lists it when no group uses it any more, with the command to delete it.

## The workflows, per group

In each group's repository:

- **One workflow per app**, as today (`api.yml`, `web.yml`): a push to the app's `source` deploys that app only.
  They also get `workflow_call`, so the group workflow can call them.
- **One workflow per group**, `deploy-<group>.yml` (a manual run with the environment choice): deploys all of the
  group's apps by calling the app workflows **in order** (the migrating app first, then the others; `deploy.after`
  in the map when the order matters). It stays inside its own repository, so it needs no extra token: a group can
  be deployed from GitHub's web page too.
- **The routing is in the workflow:** the table branch -> environment of the group is written in at generation
  time, next to the triggers. A repository without the kit has no `infra/route.ps1` and no `environments/` to
  read; one shape for every project, single repository too.

`generate.ps1` reports what changed in which repository ("commit in shop-clientapps too"). Saving an environment's
answers, adding, moving or removing an app regenerates the groups it touches.

## Deploy: one app, one group, or all

Local only (decided): lazybicep, VS Code and the command line start the workflows with the developer's own GitHub
CLI sign-in.

```
Deploy to test
  [x] Backend        netmedia/shop-backend      develop @ 4f2c1a0     api (migrates), jobs
  [x] Client apps    netmedia/shop-clientapps   develop @ 9b7e002     web   after Backend
```

- It starts each chosen group's `deploy-<group>.yml` (or one app's workflow) on the environment's deploy branch of
  its repository with `gh workflow run --repo`, and watches the runs, as First image does now.
- **The order between groups** comes from the map: a group whose apps use another group's apps (the front end's
  settings name the API) goes after it. Groups with no order between them run in parallel. A failed group stops
  the ones after it; the groups already deployed stay.
- It shows what each group would deploy (the branch's last commit) before it starts. Production asks the
  confirmation Start asks (`deploy production`).
- Without the UI: `.\infra\azure-setup.ps1 -Deploy -Environment test` (all groups), `-Group clientapps`,
  `-Key api`.

## lazybicep and VS Code: a Deploy groups section

**lazybicep**, a new screen (`k`; `?` lists it):

```
DEPLOY GROUPS                                     test             production
  Backend      shop-backend      netmedia/shop-backend      ✓ trust ✓ env    ✓ trust ✓ env     api, jobs
  Client apps  shop-clientapps   netmedia/shop-clientapps   – no trust ✗ env – not started     web
  ─────────────
  n new group   e rename, folder   m move an app   r remove   D deploy   g generate
```

- **New group:** a name and the repository's folder (the workspace's repositories offered; its GitHub `repo` read
  from it and checked with `gh`), then which apps move into it. Then it shows what it derived: the variables,
  secrets, roles and workflows the group gets, and that a start sets them up.
- **Move an app:** to another group; its workflow moves to that repository at the next generate (the old one is
  deleted in the old repository: commit both).
- **Remove a group:** its apps move to another group (asked).
- **Deploy (`D`):** the Deploy screen above, from Home too, the selected group preselected.
- Home shows each app's group next to it; the map (`m`) groups the apps by group.

**VS Code**, a **Deploy groups** view next to the environments:

- Group -> its repository and its apps; drag an app onto another group to move it.
- The group's menu: Deploy to `<env>`..., Rename, Change folder, Open the repository on GitHub, Generate its
  workflows, Remove. The environment's menu: Deploy all groups.
- Its state per environment (trust, environment, variables, workflows current) as icons, from `-Check`.
- Opened on a workspace folder, or a multi-root workspace with it, the extension works where `infra/infra.map.json`
  is; the generated-file warning covers the workflows in every group's repository.
- The map editor's completion knows `deployGroups` and the apps' keys.

## What it does not do

- **No `main.bicep` per group.** The infrastructure's parts depend on each other (the front end's settings name
  the API, the API's roles name the vault): it stays one deployment, from the project folder.
- **No infrastructure deploy from GitHub Actions:** Start stays a person's step, every change shown first.
- **No deploy across repositories from GitHub** (decided): all groups together only from a developer's machine.

## Steps

1. **Workspace layout** (0.5.0): `initintoproject` asks single repository or workspace, the kit in the
   workspace folder, its repositories found (`workspace.json`, else git folders one level down); VS Code's Add
   LazyBicep the same.
2. **The map and generate:** `deployGroups`, the per-app workflows with `workflow_call`, `deploy-<group>.yml`, the
   inline routing, the files written per repository; `-Validate` (each app in one group, a folder that is a
   checkout of that `repo`, one group per repository, the branches); the schema and the editor's completion.
3. **The setup per group:** the answers, the app registrations, deploy roles, environments, variables, tokens,
   rulesets; `-Check` per group; Remove; the move from today's single registration.
4. **Deploy:** `-Deploy`, the order, the watch.
5. **The Deploy groups section:** the lazybicep screen and the VS Code view (new, move, rename, remove, deploy).

As built: without `deployGroups` the workflows stay exactly as before (`infra/route.ps1`, no `workflow_call`, no
group workflow); a single repository that wants `deploy-main.yml` declares one group with folder `.`.

As built (step 3): a group's app registration is the deploy one's name with the group's key before its type,
`<prefix>-<sub>-<group>-deploy-<env>` (the naming rules' pattern, not a new one); its client id is saved as
`deployGroups.<key>.clientId`. The registration of before stays where it is: the setup names it, with the command
to delete it, while its client id is still in the answers. A repository the GitHub CLI's account can't reach is
reported, and the other groups go on.

A single-repository project gets step 4 too: "deploy everything to test" from the UI.

As built (step 5): the setup's `-NewGroup`, `-EditGroup`, `-MoveApp` and `-RemoveGroup` do the changes (the map,
then generate; what isn't given is asked), and both front ends run them: lazybicep's Deploy groups screen (`k`)
and VS Code's Deploy groups in the Project view. Removing a group leaves its GitHub environments and app
registrations, named with the commands to delete them.
