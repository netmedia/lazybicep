# The sign-in group from the map (LazyBicep 0.7.0)

**Not built - superseded (owner, 2026-12-12).** PiiGateway's chat gets a login of its own (PiiGateway plan
`2026-12-12-add-chat-login.md`), so no Entra group is needed. Kept as the record of the option; only AC9 (the
`budgetEmails` crash) shipped, as 0.6.1.

Ticket-process, no key. Requested by the owner 2026-12-12 while starting PiiGateway `dev`: "any Azure setup needs to
go through LazyBicep" - the Entra group whose members may sign in to a container app must not be made by hand.
Work on `develop`; the hand-over block creates `feature/signin-group`.

## Goal

A container app with sign-in can have its Entra group made and kept by the start: the map says the group is the
kit's, the environment's answers list its members, the plan shows the group and the member changes, and a confirmed
start creates the group, sets its members and assigns it to the app. `-Check` reports drift, `-Remove` deletes it.

## Acceptance criteria

1. Map: `signIn.group` on a `containerApp` - `"answer"` (default; today's behaviour: an existing group named in the
   answers) or `"kit"` (the kit's own group). The catalog card and `infra.map.schema.json` describe it.
2. Name of a kit group: `{prefix}-{sub}-{apptype}-signin-{env}` (`netmedia-piigateway-contapp-signin-dev`), from a
   new `signInGroupPattern` in `naming.json` (default as above); rule AZ 1.5 - `signin` added to the Azure
   conventions' abbreviations (proposal to the conventions owner, recorded in the plan's Outcome).
3. Answers: `<key>SignInMembers` - user principal names, comma-separated (`-` for none); `-Answers` writes `-`,
   `-Validate` checks the form (no `#EXT#` guest, no duplicates, at most 50). `<key>SignInGroup` is written by the
   start for a kit group (`<name>|<object id>`), never asked.
4. `-SummaryOnly` / the plan lists: "creates Entra group <name> (security, you its owner)", "adds <n> members",
   "removes <n> members", "assigns <name> to the app"; the counts and the plan hash include them. Removing a member is
   a change, not a destructive line; deleting the group (only `-Remove`) is.
5. Start (confirmed plan only): creates the group (security, not mail-enabled, the operator its owner), resolves each
   member by UPN (`az ad user show`; unknown or guest = an open item, never skipped silently), adds and removes
   members to match the answers, saves `<name>|<object id>`, then the existing assignment code assigns it.
   Adoption: a group with the name that exists and that the operator alone owns is adopted by id; another owner or a
   name clash = an open item (same rule as the app registration).
6. Without Entra ID P1/P2 (the group assignment refused by Graph): the start assigns each member user directly to
   the app instead, says so in the plan and in the result; `-Check` compares those assignments.
7. `-Check`: the group exists, its members equal the answers (added / removed by hand reported), it is assigned.
8. `-Remove`: deletes a kit group with the app registration (a destructive line in the remove plan); an `answer`
   group is never deleted.
9. Fixed: `-Validate` with a budget and no `budgetEmails` crashed (`$m.Split` on null); it lists the answer instead.
10. Tests (`tests/Invoke-Tests.ps1`, fakes `az.cmd`): AC1-AC9 offline - map and answers validation, the plan lines,
    the start's az calls in order against the fake, adoption, P1 fallback, check drift, remove, the budget fix.
11. Docs: `infra/LAZYBICEP.md` (sign-in section, answers table), `docs/DEVELOPER-GUIDE.md` and its Word edition,
    CHANGELOG 0.7.0, `kit.json` 0.7.0, `vscode/lazybicep.vsix` repackaged (`npm run check:vsix`), `docs/TODO.md`
    item "kit sign-in group against a real tenant".

## Risk tier

**careful** - authentication and authorization (who may sign in), Entra writes. Not full: no data deletion beyond
`-Remove` of the kit's own group, which the user runs. Reviewers: `reviewer-sys`, `reviewer-security`.

## Assumptions

- Members are user principal names in the committed answers (work addresses of Netmedia staff; no guests).
  Reverse: object ids instead.
- The operator becomes the group's owner (like the app registrations); co-owners are not managed.
- Nested groups as members are out of scope.
- PiiGateway follows: kit update, `infra.map.json` gateway `signIn.group: "kit"`, `dev.json` members, then the start.

## Items

| Id | Agent | Owned files | Wave |
|---|---|---|---|
| I1 | agent-sys | `infra/azure-setup.ps1`, `infra/catalog/containerApp.json`, `infra/naming.json` default, `infra/infra.map.schema.json`, `infra/answers.schema.json`, `infra/generate.ps1` (only if the map key needs it) | 1 |
| I2 | agent-test | `tests/Invoke-Tests.ps1`, `tests/fakes/*` | 1 (after I1's contract: answers keys and plan lines) |
| I3 | pm | `infra/LAZYBICEP.md`, `CHANGELOG.md`, `infra/kit.json`, `docs/DEVELOPER-GUIDE.md`, `docs/documents.json`, `docs/TODO.md`, `vscode/lazybicep.vsix` | 2 |

## Tests

Offline only (`tests/Invoke-Tests.ps1` with the fake `az`); nothing against a tenant. The real run is PiiGateway's
`dev` start (its test guide, section 2).

## Open questions

Answered at approval (see the session).
