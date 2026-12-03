# LazyBicep for VS Code

A front end to a project's LazyBicep kit (`infra/`), as `lazybicep` is: all the work stays in the project's
`infra/azure-setup.ps1` and `infra/generate.ps1`. The extension never starts anything in Azure by itself. Plan:
[docs/plans/vscode-extension.md](../docs/plans/vscode-extension.md).

## What it does (0.4.0, milestone B: the editor)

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

Settings: `lazybicep.powershell` (empty: `powershell` on Windows, `pwsh` elsewhere), `lazybicep.validateOnSave`.

## Build and test

```
cd vscode
npm install
npm run typecheck
npm test               # unit tests (vitest): -Validate -Json and problem places, the map model
npm run test:vscode    # in a real VS Code (@vscode/test-electron, downloaded to .vscode-test/)
npm run build          # dist/extension.js and the schemas from ../infra
```

`test:vscode` opens a temp project with this repository's kit, the demo's map and its test answers, and runs
`-Validate -NoBuild` there: offline, never Azure. To try it by hand: open `vscode/` in VS Code and press F5 with a
LazyBicep project as the workspace.
