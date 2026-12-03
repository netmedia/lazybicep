# Plan: PR 2 - Bicep import, -Project, workflows per environment (LazyBicep 0.3.1)

Items 4-6 of the agent-readiness work; items 1-3 shipped as 0.3.0 (PR #11). One PR to `develop` from
`feature/lazybicep-0.3.1`; merging it is the 0.3.1 release. `-Start`'s interface (parameters, exit codes 0-5, the
summary) does not change.

## Item 4: `-Init -ImportBicep <main.bicep | folder> [-Out spec.json]`

A project that already has Bicep gets a map from it, offline: only the Bicep CLI, no Azure or GitHub call.

**New kit file `infra/import-bicep.ps1`** (in `kit.json`); `azure-setup.ps1 -Init -ImportBicep` runs it as
`-Init -Import` runs `import.ps1`, then offers each suggestion. `-Out`: writes the spec only, no map.

1. **The template:** a file, or a folder's `main.bicep` (else the `.bicep` files no other one uses as a module).
2. **ARM JSON:** `bicep build <file> --stdout`. Modules arrive as nested `Microsoft.Resources/deployments` with
   their template inline: walked with their own parameters. Both shapes: `resources` as an array, and as an
   object (`languageVersion` 2.0, symbolic names; `existing` resources are read, not suggested).
3. **Environments from the parameter files:** `*.bicepparam` (`bicep build-params --stdout`), `*.parameters.json`,
   `parameters.<env>.json`. The environment comes from the file name, matched against `naming.json`
   (`prod`/`production`, `test`, `stag`/`staging`, `dev`/`development`, `accp`/`acceptance`); a file that matches
   none is reported.
4. **Expressions, per environment:** a small evaluator for what names and settings use: `parameters`,
   `variables`, `format`, `concat`, `toLower`/`toUpper`, `replace`, `take`, `substring`, `if`, `equals`,
   `resourceGroup().location/name` (from the parameters), `resourceId`. `uniqueString`, `guid`, `subscription()`,
   `newGuid` can't be known offline: that answer stays empty and is listed (`-Validate` shows it open).
5. **Kinds (as built):** no shared rules file. `import-bicep.ps1` turns each environment's evaluated template
   into a **snapshot**, the answers `az` would give for the resources (`resource list`, `webapp show`,
   `webapp config appsettings list`, `role assignment list`...). `import.ps1 -Snapshot <file>` reads every Azure
   answer from it, with no `az` call, so a template is mapped by exactly the rules of an import from Azure.
   `reference()` gets made-up host names, endpoints and identity ids per type, so settings and role assignments
   still match. The other environments' names: the same template resource (its place in the template) there.
6. **Connections:**
   - role assignments: `principalId` = `reference(<identity or app>).principalId`, the scope's resource, the role
     by its definition id (`catalog/roles.json`);
   - app settings that name another resource (`reference(...)`, host names, `environment()` suffixes);
   - Key Vault references (`@Microsoft.KeyVault(...)`) -> the vault's secrets by name (`by: hand`);
   - `listKeys(...)` and connection strings with keys -> "uses X (with a key): the kit connects it by its
     identity" in the report. Values are never kept; setting names only, as `import.ps1` does.
7. **What isn't mapped:** a type without a kind -> a prompt in `infra/new-kinds.md` (the shared `Add-Prompt`);
   the report lists every resource: mapped (kind and key), taken into its parent (a queue, a database), or not
   mapped and why.
8. **Output:** a spec with its `environments` section (0.3.0): `-Init` writes the map and each environment's
   answers (`Write-PreparedAnswers`), then `-Validate`'s list of what is still open (subscription, SQL admin,
   budget, the names that couldn't be evaluated).
9. **The original template is never deleted or changed:** when it is `infra/main.bicep` (where the kit generates
   its own), it is first copied with its modules and parameter files to `infra/original/` (decision 1 below).

After the import, a `-SummaryOnly` against an environment that runs the old template shows what the kit would
change there (identities, roles, settings, security): the guide says so.

## Item 5: `lazybicep -Project <folder>`

- `lazybicep.ps1 -Project <folder>` (and `lazybicep.exe`, which passes every argument): the project is
  `<folder>` with `infra\infra.map.json` (or `<folder>` itself when it is the `infra` folder).
- The project's own kit runs: when `<folder>\infra\lazybicep.ps1` isn't this script, this one hands over to it
  with the same arguments (without `-Project`), so the TUI and its engine are always one version. A folder
  without the kit: the `initintoproject.ps1` command to add it, exit 2.
- **Home offers `start <environment>`** for every environment with saved answers: its state from
  `azure-setup.ps1 -Validate -Json` (offline), read when Home loads and after each run:
  - complete: `start <env>` (one summary, one typed confirmation, as in the console);
  - open: the number of open answers and the first ones; `start` still works and asks them (0.3.0 behaviour).
- `azure-setup.ps1` gets no `-Project`: scripts run from the project's root, and the netmedia skill already does.

## Item 6: workflows per app per environment

**What exists, confirmed in the code:** `generate.ps1` writes one deploy workflow per app (not per app per
environment). Its `push` trigger lists every environment's deploy branch (`branch` in
`infra/environments/*.json`); `infra/route.ps1` maps the pushed branch to its environment (a manual run chooses
one; before `prod.json` exists, `production` still deploys to production). So each environment deploys from its
own branch, and a new environment's answers add its branch to every workflow.

**To do:**
- **Tests** on the demo with `test` and `prod` answers: every app workflow's branches are `production, test`;
  `route.ps1 -Branch test` -> `test`, `production` -> `production`, any other -> nothing; a manual run's choice
  wins.
- **Two environments with one branch:** today `route.ps1` silently takes the first. `-Validate` lists it as a
  problem and `generate.ps1` warns.
- **Default branches per environment** (decision 2), used by `-Answers`, the start's question and the copy of an
  environment; a project may change them in `naming.json` (`"branches": { "<env>": "<branch>" }`, optional; the
  kit's table when it is missing, so older projects keep working).
- **Docs:** a table environment -> GitHub environment -> default branch -> what triggers its deploy.

## Docs, release

- `infra/LAZYBICEP.md`: "Importing from Bicep" (next to "Importing from Azure"), `lazybicep -Project`, "Deploy
  workflows": the branch table and route.
- `docs/DEVELOPER-GUIDE.md`: scenario 7 extended with a Bicep template; `-Project` in "The terminal UI"; the
  cheat sheet; v0.3.1.
- `CHANGELOG.md` 0.3.1; `infra/kit.json` 0.3.1 with `import-bicep.ps1`;
  `docs/documents.json` row; the Word guide rebuilt; the Knowledge Base step; `docs/TODO.md` (an import against a
  real project's Bicep to check).

## Tests (`tests/Invoke-Tests.ps1`, offline)

- Fixture `tests/fixtures/bicep/`: an App Service + plan, SQL server and database, Key Vault with a Key Vault
  reference, storage with a queue, a role assignment, a module, a `uniqueString` name, `test.bicepparam` and
  `prod.parameters.json`, one type without a kind (Redis).
- `-Init -ImportBicep`: the kinds, the connections, each environment's answers, the unknown name open, the prompt
  in `new-kinds.md`, the report; the fixture files unchanged (hashes); no `az` or `gh` call.
- `-ImportBicep -Out`: only the spec.
- `import.ps1 -Snapshot`: covered by the `-Init -ImportBicep` tests (no `az` call at all).
- `lazybicep -Project <demo> -Keys snap -Frames <file>`: the project opens, `start test` is offered.
- Workflows and route as above; `-Validate` with two environments on one branch -> exit 3.

## Decisions

Decided 03.12.2026:

1. **The original template where the kit generates its own (`infra/main.bicep`):** copied first, with its
   modules and parameter files, to `infra/original/` (same relative paths), then `infra/main.bicep` is generated.
   The copy is never touched; git keeps the history; the person deletes it once the first start shows no
   surprises. A template elsewhere stays where it is, untouched. `infra/original/` existing already: stop, nothing
   written.
2. **Default branches:** prod `production`, stag `staging`, test `test`, dev `develop`, accp `acceptance` (a
   project changes them in `naming.json` `branches`). Answers already saved keep their branch.
