# LazyBicep: the `-Ui` protocol (version 1)

How a front end drives the setup. `lazybicep.ps1` (the terminal UI) is the reference client; the VS Code extension
is another. A client never does the work itself: it runs the project's own `infra/azure-setup.ps1` and shows what
it sends.

## Running it

```
powershell -NoProfile -ExecutionPolicy Bypass -File infra\azure-setup.ps1 -Ui <mode> [-Environment <env>] [...]
```

From the project's root, with standard input and output redirected. Modes are the setup's own: `-DryRun`,
`-Check`, `-Start`, `-Remove`, `-AddResource [-Kind <kind>]`, `-RemoveResource -Key <key>`, `-Init [-Analyze |
-Import | -ImportBicep <path> | -SpecFile <spec>]`.

- **Out:** every line that starts with `@@ui ` is an event: `@@ui ` and one JSON object on one line. Any other
  line is plain output (from `az`, `gh`, `bicep`): show it as log text.
- **In:** one line per `ask` event, nothing else. Never write before an `ask` arrives.
- **Encoding:** both ways UTF-8 without a BOM (the setup reads its standard input as UTF-8 under `-Ui`, not in the
  console's code page): an answer may have any character (`Čakovec`). A BOM before the first answer is ignored
  (Windows PowerShell writes one into a child's input when its own console input is UTF-8).
- **The end:** the process exits; the last event is `summary` (or `error`). The exit code is the setup's (below).

The offline modes don't use `-Ui`: they print one JSON document on standard output (`-Json`). See "JSON modes".

## The first event: `hello`

```json
{ "t": "hello", "protocol": 1, "kit": "0.4.0" }
```

`protocol` changes only when an event or an answer changes in a way an older client would misread. New events
and new fields don't change it: **ignore events and fields you don't know**. A client refuses a `protocol` it
doesn't know (and a run without `hello` is a kit before 0.4.0).

## Events

| `t` | Fields | What it is |
|---|---|---|
| `hello` | `protocol`, `kit` | First, always (above) |
| `head` | `text` | A step starts (`Names`, `1. Azure resources`...) |
| `line` | `text`, `color` | A line of text; `color` is a console colour (`Cyan`, `Yellow`, `Red`, `Green`, `DarkGray`...) or empty |
| `ok` | `text` | Something is done or already right |
| `missing` | `text` | Something is open (it ends up in the summary's `open`) |
| `note` | `text` | Context; a text starting with `X ` is a refusal of the last answer (the question comes again) |
| `auto` | `question`, `value` | A question answered by itself (a saved or prepared answer): show it, don't ask |
| `ask` | below | A question: answer it with one line |
| `back` | | The run goes back to an earlier question (after `<`): the questions before it are answered again by themselves, quietly |
| `env` | `env`, `ghEnv`, `saved` | The environment of the run: its abbreviation, its GitHub environment, whether its answers are saved |
| `saved` | `env` | Its answers were written to `infra/environments/<env>.json` |
| `res` | `key`, `name`, `state`, `group` | What is known about a resource of the map; `state`: `new`, `exists`, `ours`, `shared`, `problem`, `created`, `gone` |
| `cost` | `currency`, `source`, `rows` (`what`, `amount`, `key`, `size`, `value`), `total`, `totalText` | The monthly cost estimate; a row's `key` is its resource (empty for the map's `costExtras`), `value` the amount as a number (`null` for a text such as `< 0.10`) |
| `dns` | `title`, `records` (`zone`, `type`, `name`, `relative`, `how`, `value`, `done`) | DNS records to add at the domain's DNS host |
| `plan` | `env`, `planHash`, `counts` (`created`, `changed`, `deleted`, `irreversible`), `question` | A start with prepared answers: the summary was sent as `line` events, this is its end and the one confirmation that follows |
| `steps` | `items` (`title`, `where`, `what`) | Next steps a person does by hand |
| `deploy` | `label`, `repo`, `ref`, `sha`, `message`, `workflow`, `apps`, `after`, `blocked` | `-Deploy`: one workflow run it will start (a group, or an app), before the confirmation: the branch and its last commit, the apps, the runs it waits for; `blocked`: the branch isn't there (nothing starts) |
| `started` | `label`, `id`, `url` | `-Deploy`: that run started on GitHub |
| `deployed` | `label`, `conclusion` | `-Deploy`: its end: `success`, `failure`, `cancelled`..., or `skipped` (a run it waits for failed), `not started` |
| `error` | `text` | The run stopped with an error |
| `summary` | `env`, `ghEnv`, `open`, `code`, and sometimes `cancelled`, `added`, `removed`, `key`, `deleted` | The end: what is still open, the exit code |

## Questions (`ask`) and answers

```json
{ "t": "ask", "kind": "select", "question": "Default region", "prompt": "Default region (westeurope, northeurope) [westeurope]:",
  "default": "westeurope", "options": ["westeurope", "northeurope"], "canBack": true }
```

| Field | Meaning |
|---|---|
| `kind` | `text`, `select`, `multi`, `confirm`, `menu` |
| `question` | The question, to show |
| `prompt` | The console's prompt (with the default in brackets): the setup matches answers by it, never show it instead of `question` |
| `default` | What an empty answer means |
| `options` | `select`, `multi`: what can be picked; `labels` (optional) the same with a tag to show |
| `danger` | `confirm`: a destructive change (default no): show it in red |
| `canBack` | `<` is allowed (before the first change only) |
| `previous` | Asked again after `<`: the earlier answer (offer it, don't send it by itself) |

The answer is one line:

| `kind` | Answer |
|---|---|
| `text` | The text; an empty line takes `default` |
| `select` | One of `options` (case-insensitive); empty takes `default`; anything else is refused (`note` `X ...`, then the same `ask` again) |
| `multi` | Options separated by commas, `-` for none; empty takes `default` |
| `confirm` | `y` or `n`; empty takes `default` (`y` or `n`) |
| `menu` | The number or letter of a menu entry |
| any | `<` goes back to the previous question (only with `canBack`); the run sends `back` |

Typed confirmations are `text` questions whose answer must be exactly what they ask (`start test`, a resource's
name before it is deleted, `delete prod`): send what the person typed, never a filled-in value.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Done, nothing open |
| 1 | Done, with open items (the summary's `open`) |
| 2 | Error |
| 3 | Answers incomplete or unusable (prepared answers; nothing was changed) |
| 4 | Not confirmed (nothing was changed) |
| 5 | The plan changed since it was read (nothing was changed) |

## JSON modes (offline)

| Command | Output |
|---|---|
| `-Validate [-Environment <env> \| -All] [-NoBuild] -Json` | `{ ok, code, map: [...], environments: { <env>: { complete, missing, warnings } }, problems: [...] }` |
| `-Answers -Environment <env> [-From <file>] -Json` | the same shape, for that environment |
| `-Cost [-Environment <env>] -Json` | `{ ok, code, environments: { <env>: { ghEnv, currency, source, live, rows: [{ what, amount, key, size, value }], total, totalAmount, budget, budgetEmails } } }`: each environment's estimate from its saved answers (as the `cost` event); `live`: the prices came from prices.azure.com; `amount` and `totalAmount` are texts in the kit's culture |
| `-SummaryOnly -Environment <env> -Json` | the summary: `{ environment, githubEnvironment, planHash, counts, lines: [{ text, danger }], question, confirm: [...], start }`; `confirm` is what the person types (`start <env>`, production also its name), `start` the command that starts exactly this plan |

`problems` lists every problem once, with where it is, so an editor can show it on its line:

```json
{ "severity": "error", "env": "test", "file": "infra/environments/test.json", "path": "names.api",
  "message": "...", "text": "names.api: ..." }
```

- `severity`: `error` (open: exit 3) or `warning`.
- `file`: relative to the project's root: `infra/environments/<env>.json`, `infra/infra.map.json`, `infra/main.bicep`.
- `path`: in an answers file, the answer (`subscriptionId`, `names.api`, `budget`, `bicepOpen`); in the map,
  a resource as `resources[key=<key>]`; empty when the problem has no place (the file as a whole).
- `text`: the problem as `missing` and `map` list it.

Then `-Start -Environment <env> -Confirm "start <env>" -PlanHash <hash>` starts exactly the plan that was read
(exit 5 when it changed). Agents never start (AI-Assisted Development Rules 4.9): a start is a person's click and
typed confirmation.
