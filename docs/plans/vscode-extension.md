# Plan: a VS Code extension for LazyBicep (later, after 0.3.1)

Status: milestones A (kit prerequisites, PR #13), B (the editor, PR #14), C (plan and start, PR #15), D (the interactive runs, PR #16) and E (delivery: the `.vsix`, CI, the release workflow, the guide) done; what is left to try against Azure: [docs/TODO.md](../TODO.md). Decided 03.12.2026: the full feature set in one release, an internal `.vsix`, the
code in `vscode/` of this repository (versioned with the kit), built in a separate git worktree, after PR 2
(0.3.1: `-Init -ImportBicep`, `-Project`, workflows per environment).

## The idea

The extension is a front end, as `lazybicep` is: all the work stays in the project's `infra/azure-setup.ps1`. It
uses the interfaces the kit already has:

- `-Ui`: JSON events on standard output (`@@ui {...}`: `ask`, `head`, `ok`, `missing`, `line`, `cost`, `steps`,
  `dns`, `plan`, `summary`...), the answers on standard input. `lazybicep.ps1` is the reference client.
- The offline, JSON-producing modes of 0.3.0: `-Validate -Json`, `-Answers -Json`, `-SummaryOnly -Json`, and
  `-Start -Confirm "start <env>" -PlanHash <hash>`.

The kit's PowerShell is never rewritten in TypeScript.

## Release and workspace

- Kit and extension 0.4.0, after 0.3.1. Several PRs to `develop` (one per milestone), released together.
- A git worktree `D:\Development\Netmedia\LazyBicep-vscode` on `feature/vscode-extension`, from `develop` after
  PR 2 is merged.

## Milestone A: kit prerequisites (PowerShell)

- `infra/infra.map.schema.json` (a kit file in `kit.json`), written from the catalog's blueprints: kinds,
  connections, sizes, domains, values, deploy.
- `-Validate -Json`: each problem also as `{ file, path, message }` (fields added; the 0.3.0 format stays).
- A `hello` event with the protocol version first in every `-Ui` run, so the extension can refuse a kit that is
  too old or too new.
- `infra/UI-PROTOCOL.md`: every event and every answer kind (`text`, `select`, `multi`, `confirm`, `menu`, `<` to
  go back), today implicit in `lazybicep.ps1`.
- Tests in `tests/Invoke-Tests.ps1`.

## Milestone B: the editor (offline)

- Activates when the workspace has `infra/infra.map.json` (or `infra/kit.json`); the kit version in the status bar.
- The JSON schemas: `infra.map.schema.json` for the map, `answers.schema.json` for `infra/environments/*.json`
  (completion and hover help).
- Diagnostics: `-Validate -Json` on save (debounced), each problem on its line in the Problems panel.
- Tree view "LazyBicep": the environments (complete or with open answers), the resources with their connections,
  the catalog's kinds.
- Commands: Generate (`generate.ps1`), Validate, Prepare answers (`-Answers`).
- A warning on editing `main.bicep` or a `# GENERATED` workflow.

## Milestone C: the plan and the start

- From the review of B (done): the map gets `"$schema": "./infra.map.schema.json"` (written by the kit), so the
  editor checks it with the project's own schema (its own kinds, its kit's version) rather than the extension's
  copy.

- "Show plan" per environment: `-SummaryOnly -Json` in a webview (header, counts, steps, cost, the destructive
  part in red).
- "Start this plan": an input box for `start <env>` (production: also its name), then `-Start -Confirm ...
  -PlanHash <hash>` in a terminal, so exactly the plan read runs.
- Exit codes as messages: 3 the open answers (with links to them), 4 not confirmed, 5 the plan changed (the new
  summary).

## Milestone D: interactive runs (the TUI's features)

- A `-Ui` protocol client for Dry run, Check, Start, Remove, Add / Remove a resource, New project (also
  `-ImportBicep` from 0.3.1).
- `ask` as QuickPick / InputBox (defaults, `<` back); `steps` as progress; `cost` as a table; `dns` as a panel of
  the records to add; the log in an Output channel.
- Remove keeps its typed confirmations exactly as the console has them.

## Milestone E: delivery

- CI builds the `.vsix` with `vsce` and attaches it to the `netmedia/lazybicep` GitHub release; installed with
  `code --install-extension lazybicep-<version>.vsix`. No Marketplace for now.
- The developer guide gets an extension section; CHANGELOG; the Word guide rebuilt; the Knowledge Base step.

## Safety

- No secrets stored; the extension uses the person's `az` and `gh` sign-in.
- A Start only from a click plus the typed confirmation. Agents keep using the CLI and never start (AI-Assisted
  Development Rules 4.9).
- Scripts run as `lazybicep` runs them (`powershell -NoProfile -ExecutionPolicy Bypass -File`).

## Tests

- The protocol client: unit tests (vitest) against recorded `@@ui` event streams, taken from runs with the fake
  `az` and `gh` (`tests/fakes/`).
- The extension: `@vscode/test-electron` for activation, the tree, the diagnostics and the plan view with a fake
  `-SummaryOnly`.
- Never against real Azure.
