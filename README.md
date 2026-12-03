# LazyBicep

**A Netmedia product.** Made and maintained by [Netmedia](https://netmedia.agency)
(netmedia@netmedia.hr) for the projects Netmedia builds and runs on Azure.

A project's Azure infrastructure as **one map**, and a terminal UI that sets it up, checks it, changes it
and removes it, environment by environment.

- **The map** (`infra/infra.map.json`) says what the project has: its apps, databases, queues, vaults,
  telemetry, and how they connect (roles of managed identities, settings, telemetry, deploy roles).
- **The catalog** (`infra/catalog/`) knows how each kind is made: an API on App Service, a Static Web App,
  a function app (Flex Consumption or on a plan), a container app on Azure Container Apps (with its Container
  Apps environment and container registry), SQL server and database, Service Bus, a storage queue, storage,
  a blob container, Key Vault, App Configuration, Application Insights, Front Door, an Event Grid
  subscription. Several of a kind is fine (two APIs, two databases).
- **Every app has its own identity**: a user-assigned managed identity made and removed with the app, never
  shared, with its roles in place before the app starts.
- **`main.bicep` is generated** from the map, never written by hand.
- **The setup** (`azure-setup.ps1`) asks the names of an environment, compares Azure with the template
  (what-if) and creates only what is missing, each change asked first: resources, the apps' database
  users, the GitHub -> Azure trust (OIDC, no secrets), the GitHub environment, custom domains with free
  certificates, live checks; and the estimated monthly cost. Dry run, check, start, remove.
- **lazybicep** (`lazybicep.ps1`) is all of that in one screen, plus adding and removing resources and
  starting a new project.

Windows PowerShell 5.1 or PowerShell 7, the Azure CLI, the GitHub CLI. No modules.

## How to use it

Every script explains itself: run it with `-Help` (or `-h`) for its guide, modes, options and examples.

| Script | What it is for |
|---|---|
| `initintoproject.exe` / `.ps1` | (this repository) Puts the kit into a project's `infra` folder, or updates it there |
| `install-vscode.exe` / `.ps1` / `.sh` | (this repository) Installs the VS Code extension (`vscode\lazybicep.vsix`) in VS Code, Cursor, Windsurf, VSCodium; after a `git pull`, run it again. In VS Code, a folder without LazyBicep gets **Add LazyBicep to this project** |
| `lazybicep.exe`, `infra\lazybicep.exe` / `.ps1` | (in the project: its root and `infra`) The terminal UI: environments, the map, runs, adding and removing resources; `?` shows the keys |
| `infra\azure-setup.ps1` | (in the project) The same without the UI: `-DryRun`, `-Check`, `-Start`, `-Remove` (`-RemoveAll`), `-AddResource`, `-RemoveResource`, `-Init` |
| `infra\generate.ps1` | (in the project) Makes `main.bicep` from the map (the setup runs it) |
| `infra\analyze.ps1` | (in the project) Looks through the solution and suggests the map's resources (a new project runs it when asked to analyze); `-Out spec.json` writes them as a spec |
| `infra\import.ps1` | (in the project) Reads resource groups in Azure and suggests the map from their resources, with their real names (a new project runs it when asked to import); missing kinds get a prompt in `infra\new-kinds.md` |
| `infra\import-bicep.ps1` | (in the project) Reads the project's own Bicep template and its parameter files, offline, and suggests the map with every environment's answers (`azure-setup.ps1 -Init -ImportBicep`); the template is never changed |

**The .exe files** start the `.ps1` of the same name next to them (or in `infra\` below them), with the same
arguments, in the same console (no execution policy to think about; double-click works too). The `.ps1`
stays the program: changing it needs no new build. A project has `lazybicep.exe` in its root as well as
in `infra\`, so it starts from either. Their file properties say Netmedia, LazyBicep and the version;
`.\build-exe.ps1` rebuilds them (only after `launcher\launcher.cs` or the version changes). They aren't
code-signed, so Windows SmartScreen may ask once on a new PC.

**From the command line:** in PowerShell type `.\lazybicep.exe` (or `.\lazybicep`): PowerShell never
runs a program from the current folder by its name alone, for safety. In cmd, `lazybicep` is enough.

### 1. A new project

```
.\initintoproject.exe D:\Development\Netmedia\MyProject\infra
cd D:\Development\Netmedia\MyProject
.\lazybicep.exe                                         # New project: n
```

It asks first whether to **analyze the solution**, **import from Azure**, or add the resources **by hand**.
The import reads resource groups that exist already: pick them and their resources, then **connect** (the
map takes them over with their real names, and a start adds what is missing: managed identities, roles,
GitHub deployments) or **new** (the same resources made new by the map's definitions). The analysis: the .NET projects, `package.json` and Python projects
become the apps (a container app when a Dockerfile is beside one), and connection strings, packages and code tell what they use (SQL databases, Service Bus
and its queues, storage and queues, Key Vault, Application Insights). Each suggestion is offered with what
it was found from; the usual questions follow with its answers as the defaults. It also sorts every
setting each app reads: identity-based settings under the app's own names, secrets for Key Vault (you put
the values in), values asked per environment, and the code changes managed identities need. Or **by hand**: the
project's name, the prefix of its names (`client-project`, e.g. `contoso-shop`), the region, then the resources
one by one from the catalog. Or answer all of it with a spec file:
`.\infra\azure-setup.ps1 -Init -SpecFile spec.json` (`examples/spec.example.json`; `.\infra\analyze.ps1
-Out spec.json` writes one from the solution).

### 2. An environment in Azure

```
.\infra\azure-setup.ps1 -DryRun -Environment test     # what would be created; nothing changes
.\infra\azure-setup.ps1 -Start  -Environment test     # creates it, each change asked first
.\infra\azure-setup.ps1 -Check  -Environment test     # later: is it still as the map says?
```

Commit `infra\` afterwards (the map, `naming.json`, `main.bicep`, `environments\`): the workflows read it.

### 3. Adding a resource later

```
.\infra\azure-setup.ps1 -AddResource -Kind sqlDatabase      # or a in lazybicep
```

It asks what it needs (which SQL server, or a new one), which apps use it (each gets its database user and
a connection string without a password), writes the map and generates `main.bicep`; a dry run and a start
put it into Azure. Removing: `-RemoveResource -Key <key>` (or `x` on it in lazybicep's map).

### 4. Updating a project's kit

```
.\initintoproject.ps1 <project>\infra -Update
```

Replaces the kit's files (`infra/kit.json` lists them), keeps the project's (`infra.map.json`,
`naming.json`, `environments/`, `README.md`).

Everything else (the map's fields, the catalog, naming, workflows): [`infra/LAZYBICEP.md`](infra/LAZYBICEP.md).
Why it is built this way: [`docs/architecture/`](docs/architecture/README.md).

## In this repository

| Path | What |
|---|---|
| `initintoproject.exe`, `initintoproject.ps1` | Puts the kit into a project, or updates it (the .exe starts the .ps1) |
| `install-vscode.exe`, `install-vscode.ps1`, `install-vscode.sh` | Installs the VS Code extension (`vscode/lazybicep.vsix`) in every editor built on VS Code it finds |
| `vscode/` | The VS Code extension; `vscode/lazybicep.vsix` is its package (`npm run package`; CI checks it is current) |
| `build-exe.ps1`, `launcher/launcher.cs` | Builds the three .exe launchers |
| `infra/` | The kit: an empty instance (no map yet) |
| `infra/LAZYBICEP.md` | Everything about it: the map, the catalog, the runs, naming, workflows |
| `examples/spec.example.json` | A new project from a spec: two APIs, a web app, SQL, Service Bus, Key Vault, telemetry |
| `examples/spec.containerapp.json` | A container app with sign-in (new environment and registry) next to a Flex Consumption function app, Key Vault |
| `docs/architecture/` | Why the kit builds infrastructure the way it does (managed identities, Container Apps): the first chapters of Netmedia's Infrastructure Architecture Guide |
| `docs/DEVELOPER-GUIDE.md` | Installing LazyBicep, adding it to a project and every workflow, with diagrams and screenshots |
| `docs/LazyBicep-Developer-Guide.docx` | The same guide in Word, made with the `netmedia-document` plugin as every Netmedia document (cover, contents, document history): `docs/build-documents.ps1` builds what `docs/documents.json` lists |
| `docs/tools/` | `screenshots.ps1` (the guide's UI screenshots, from the Contoso Shop demo) |
| `CHANGELOG.md` | What changed, newest first |
| `docs/TODO.md` | What is built but not yet run against Azure, and what was left out on purpose |
| `LICENSE` | MIT |

The kit is generic: nothing in it belongs to one project. A project's own files (its map, `naming.json`,
`environments/`, its README) are made in the project, by `initintoproject` and the New project questions.

---

LazyBicep is developed by **Netmedia**  ·  https://netmedia.agency  ·  netmedia@netmedia.hr
