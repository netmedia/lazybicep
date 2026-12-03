#Requires -Version 5.1
<#
.SYNOPSIS
LazyBicep's tests of prepared answers, -Validate and a start without questions (kit 0.3.0).

.DESCRIPTION
Builds the Contoso Shop demo (examples/spec.example.json) in a temp folder from this repository's kit and runs
infra/azure-setup.ps1 there with a fake Azure CLI and GitHub CLI first on the PATH (tests/fakes: every call is
logged, nothing reaches Azure or GitHub). -Validate uses the real Bicep CLI (az bicep install). The prices of the
cost estimate come from prices.azure.com when it is reachable (public, read-only).

Exits 0 when every test passes, else 1 with the failures listed.

.PARAMETER Shell
The PowerShell the kit runs in: powershell (Windows PowerShell 5.1, the default) or pwsh (PowerShell 7).

.PARAMETER Keep
Keeps the temp folder (its path is shown) to look at the files and the fake's log.

.EXAMPLE
.\tests\Invoke-Tests.ps1
.\tests\Invoke-Tests.ps1 -Shell pwsh
#>
[CmdletBinding()]
param(
    [ValidateSet('powershell', 'pwsh')]
    [string]$Shell = 'powershell',
    [switch]$Keep
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$fakes = Join-Path $PSScriptRoot 'fakes'
$work = Join-Path ([IO.Path]::GetTempPath()) ('lazybicep-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$log = Join-Path $work 'fake-calls.log'
$utf8 = New-Object Text.UTF8Encoding $false
$failures = New-Object Collections.ArrayList
$passed = 0
Write-Host "LazyBicep tests ($Shell), work folder $work" -ForegroundColor Cyan

# The fakes first on the PATH (inherited by every run), their log in the work folder.
$env:PATH = "$fakes;$env:PATH"
$env:LAZYBICEP_FAKE_LOG = $log

function Test-That([string]$Name, [scriptblock]$Check) {
    try {
        $r = & $Check
        if ($r -is [string] -and $r) { [void]$script:failures.Add("$Name`: $r"); Write-Host "  FAIL $Name - $r" -ForegroundColor Red }
        else { $script:passed++; Write-Host "  ok   $Name" -ForegroundColor Green }
    } catch { [void]$script:failures.Add("$Name`: $($_.Exception.Message)"); Write-Host "  FAIL $Name - $($_.Exception.Message)" -ForegroundColor Red }
}
# One run of the kit in $Dir: stdin redirected (the text given, then its end), stdout and stderr captured.
function Invoke-Kit([string]$Dir, [string[]]$Arguments, [string]$Stdin = '', [string]$Script = 'infra\azure-setup.ps1') {
    if (Test-Path $log) { Remove-Item $log }
    $psi = New-Object Diagnostics.ProcessStartInfo
    $psi.FileName = $Shell
    $quoted = @($Arguments | ForEach-Object { if ($_ -match '[\s"]') { '"' + ($_ -replace '"', '\"') + '"' } else { $_ } })
    $psi.Arguments = "-NoProfile -File $Script $($quoted -join ' ')"
    $psi.WorkingDirectory = $Dir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [Text.Encoding]::UTF8
    $p = [Diagnostics.Process]::Start($psi)
    $errTask = $p.StandardError.ReadToEndAsync()
    if ($Stdin) { $p.StandardInput.Write($Stdin) }
    $p.StandardInput.Close()
    $out = $p.StandardOutput.ReadToEnd()
    $p.WaitForExit()
    $calls = @()
    if (Test-Path $log) { $calls = @(Get-Content $log -Encoding UTF8) }
    return [pscustomobject]@{ Code = $p.ExitCode; Out = $out; Err = $errTask.Result; Calls = $calls }
}
# The calls of a run that would change something in Azure or GitHub (read-only calls allowed: a name check is a
# POST, the what-if changes nothing).
function Get-Writes($Calls) {
    return @($Calls | Where-Object {
            $c = [string]$_
            if ($c -match '^gh ') { return ($c -match ' -X (POST|PUT|PATCH|DELETE)|\b(variable|secret) set\b|workflow run') }
            if ($c -match '--method (put|post|patch|delete)' -and $c -notmatch 'checkNameAvailability') { return $true }
            if ($c -match '^az deployment group what-if') { return $false }
            $words = @(($c -split ' ') | Select-Object -Skip 1 | Where-Object { $_ } | ForEach-Object { $_ })
            $verbs = @()
            foreach ($w in $words) { if ($w.StartsWith('-')) { break }; $verbs += $w }
            return [bool](@($verbs | Where-Object { @('create', 'set', 'update', 'delete', 'put', 'post', 'patch', 'register', 'recover', 'assign', 'add', 'purge', 'restart') -contains $_ }).Count)
        })
}
function Read-JsonFile([string]$Path) { return (Get-Content $Path -Raw -Encoding UTF8 | ConvertFrom-Json) }
function Write-JsonFile([string]$Path, $Value) { [IO.File]::WriteAllText($Path, (ConvertTo-Json -InputObject $Value -Depth 10), $utf8) }
# The JSON a -Json run printed: its whole standard output, nothing else (a caller parses it as it is).
function Get-OutJson([string]$Out) {
    if (-not $Out.Trim().StartsWith('{')) { throw "not only JSON on standard output: $Out" }
    return ($Out | ConvertFrom-Json)
}

# A project with the kit and a GitHub remote (the default repository), its map made from a spec.
function New-Project([string]$Name, [string]$Spec) {
    $dir = Join-Path $work $Name
    New-Item -ItemType Directory -Force -Path (Join-Path $dir 'infra') | Out-Null
    Copy-Item -Path (Join-Path $repo 'infra\*') -Destination (Join-Path $dir 'infra') -Recurse -Force
    foreach ($f in @('infra.map.json', 'main.bicep')) { Remove-Item (Join-Path $dir "infra\$f") -ErrorAction SilentlyContinue }
    Remove-Item (Join-Path $dir 'infra\environments') -Recurse -ErrorAction SilentlyContinue
    & git -C $dir init -q 2>$null
    & git -C $dir remote add origin https://github.com/contoso/shop.git 2>$null
    $r = Invoke-Kit $dir @('-Init', '-SpecFile', $Spec)
    if (-not (Test-Path (Join-Path $dir 'infra\infra.map.json'))) { throw "no map in $dir (exit $($r.Code)): $($r.Out) $($r.Err)" }
    return $dir
}

# --- the demo and its complete answers --------------------------------------------------------------------

Write-Host 'Building the demo (Contoso Shop)...' -ForegroundColor Cyan
$shop = New-Project 'shop' (Join-Path $repo 'examples\spec.example.json')
$map = Read-JsonFile (Join-Path $shop 'infra\infra.map.json')
# What only a person knows (the rest are defaults): the subscription of the fake, a SQL admin, the budget.
$given = [ordered]@{
    subscriptionId = '11111111-2222-3333-4444-555555555555'
    tenantId       = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    prefix         = 'contoso-shop'
    location       = 'westeurope'
    repo           = 'contoso/shop'
    branch         = 'test'
    budget         = '100'
    budgetEmails   = 'dev@contoso.com'
}
foreach ($d in @($map.resources | Where-Object { $_.admin })) { $given[[string]$d.admin.answer] = 'User|dev@contoso.com|99999999-8888-7777-6666-555555555555' }
foreach ($d in @($map.resources | Where-Object { $_.signIn })) { $given["$($d.key)SignInGroup"] = '-' }
$givenFile = Join-Path $work 'given.json'
Write-JsonFile $givenFile $given
$testFile = Join-Path $shop 'infra\environments\test.json'
$sizeDef = @($map.resources | Where-Object { $_.size }) | Select-Object -First 1
$nameDef = @($map.resources | Where-Object { $_.ask -eq 'own' }) | Select-Object -First 1

Write-Host 'Prepared answers' -ForegroundColor Cyan
Test-That '-Answers -From: complete answers written, exit 0, no Azure call' {
    $r = Invoke-Kit $shop @('-Answers', '-Environment', 'test', '-From', $givenFile)
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out)" }
    if (-not (Test-Path $testFile)) { return 'no infra/environments/test.json' }
    $a = Read-JsonFile $testFile
    if ($a.'$schema' -ne '../answers.schema.json') { return 'no $schema' }
    if (-not $a.names.($nameDef.key)) { return "no default name for $($nameDef.key)" }
    if ($r.Calls.Count) { return "Azure/GitHub called: $($r.Calls -join ' | ')" }
}
Test-That '-Answers without -From: defaults written, exit 3 with what only a person knows' {
    $r = Invoke-Kit $shop @('-Answers', '-Environment', 'stag', '-Json')
    if ($r.Code -ne 3) { return "exit $($r.Code), expected 3: $($r.Out)" }
    $j = Get-OutJson $r.Out
    $missing = @($j.environments.stag.missing) -join "`n"
    foreach ($want in @('subscriptionId', 'budget')) { if ($missing -notmatch "(?m)^$want") { return "missing doesn't list $want`: $missing" } }
    foreach ($d in @($map.resources | Where-Object { $_.admin })) { if ($missing -notmatch [regex]::Escape([string]$d.admin.answer)) { return "missing doesn't list $($d.admin.answer)" } }
    if ($missing -match '(?m)^(names\.|repo)') { return "a default was not filled in: $missing" }
    Remove-Item (Join-Path $shop 'infra\environments\stag.json')
}
Test-That 'a spec with environments: -Init writes complete answers' {
    $spec = Read-JsonFile (Join-Path $repo 'examples\spec.example.json')
    $spec | Add-Member -NotePropertyName environments -NotePropertyValue ([ordered]@{ test = $given })
    $specFile = Join-Path $work 'spec-with-envs.json'
    Write-JsonFile $specFile $spec
    $dir = New-Project 'shop-spec' $specFile
    $f = Join-Path $dir 'infra\environments\test.json'
    if (-not (Test-Path $f)) { return 'no infra/environments/test.json' }
    $r = Invoke-Kit $dir @('-Validate', '-Environment', 'test', '-Json')
    if ($r.Code -ne 0) { return "-Validate exit $($r.Code): $($r.Out)" }
}

Write-Host '-Validate' -ForegroundColor Cyan
Test-That 'complete answers: exit 0, no Azure or GitHub call' {
    $r = Invoke-Kit $shop @('-Validate', '-Environment', 'test')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out)" }
    if ($r.Calls.Count) { return "Azure/GitHub called: $($r.Calls -join ' | ')" }
}
$complete = [IO.File]::ReadAllText($testFile)
foreach ($case in @(
        @{ Name = 'budget removed'; Remove = { param($a) $a.PSObject.Properties.Remove('budget') }; Want = '^budget' },
        @{ Name = "names.$($nameDef.key) removed"; Remove = { param($a) $a.names.PSObject.Properties.Remove([string]$nameDef.key) }; Want = "^names\.$($nameDef.key)" },
        @{ Name = "$($sizeDef.size.answer) removed"; Remove = { param($a) $a.PSObject.Properties.Remove([string]$sizeDef.size.answer) }; Want = "^$([regex]::Escape([string]$sizeDef.size.answer))" },
        @{ Name = 'subscriptionId not a GUID'; Remove = { param($a) $a.subscriptionId = 'contoso' }; Want = '^subscriptionId' },
        @{ Name = 'a secret answer (sqlAdminPassword)'; Remove = { param($a) $a | Add-Member -NotePropertyName sqlAdminPassword -NotePropertyValue 'P@ss' }; Want = '^sqlAdminPassword' }
    )) {
    Test-That "$($case.Name): exit 3 and listed" {
        $a = $complete | ConvertFrom-Json
        & $case.Remove $a
        Write-JsonFile $testFile $a
        try {
            $r = Invoke-Kit $shop @('-Validate', '-Environment', 'test', '-Json')
            if ($r.Code -ne 3) { return "exit $($r.Code), expected 3" }
            $missing = @((Get-OutJson $r.Out).environments.test.missing)
            if (-not @($missing | Where-Object { $_ -match $case.Want }).Count) { return "not listed: $($missing -join '; ')" }
        } finally { [IO.File]::WriteAllText($testFile, $complete, $utf8) }
    }
}
Test-That 'main.bicep not what the map makes: exit 3' {
    $bicep = Join-Path $shop 'infra\main.bicep'
    $keep = [IO.File]::ReadAllText($bicep)
    [IO.File]::WriteAllText($bicep, $keep + "`n// edited by hand`n", $utf8)
    try {
        $r = Invoke-Kit $shop @('-Validate', '-Json')
        if ($r.Code -ne 3) { return "exit $($r.Code), expected 3" }
        if (-not @((Get-OutJson $r.Out).map | Where-Object { $_ -match 'generate' }).Count) { return 'not listed' }
    } finally { [IO.File]::WriteAllText($bicep, $keep, $utf8) }
}

Test-That 'no environment has answers: exit 3 (without -Environment = -All)' {
    $aside = "$testFile.aside"
    Move-Item $testFile $aside
    try {
        $r = Invoke-Kit $shop @('-Validate', '-Json')
        if ($r.Code -ne 3) { return "exit $($r.Code), expected 3: $($r.Out)" }
    } finally { Move-Item $aside $testFile }
}

Write-Host 'A start without questions' -ForegroundColor Cyan
Test-That '-SummaryOnly without -Environment: refused (exit 2), nothing asked, no Azure call' {
    $r = Invoke-Kit $shop @('-SummaryOnly', '-Json')
    if ($r.Code -ne 2) { return "exit $($r.Code), expected 2: $($r.Out)" }
    if ($r.Calls.Count) { return "called: $($r.Calls -join ' | ')" }
}
Test-That '-Start with incomplete answers: exit 3 before any Azure call' {
    $a = $complete | ConvertFrom-Json
    $a.PSObject.Properties.Remove('budget')
    Write-JsonFile $testFile $a
    try {
        $r = Invoke-Kit $shop @('-Start', '-Environment', 'test')
        if ($r.Code -ne 3) { return "exit $($r.Code), expected 3: $($r.Out)" }
        if ($r.Calls.Count) { return "called before stopping: $($r.Calls -join ' | ')" }
        if ($r.Out -notmatch 'budget') { return "the missing answer isn't shown: $($r.Out)" }
    } finally { [IO.File]::WriteAllText($testFile, $complete, $utf8) }
}
Test-That '-Start for an environment without answers (input redirected): exit 3, no Azure call' {
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'dev')
    if ($r.Code -ne 3) { return "exit $($r.Code), expected 3: $($r.Out)" }
    if ($r.Calls.Count) { return "called: $($r.Calls -join ' | ')" }
}
Test-That '-DryRun with saved answers: no question, the summary, no write' {
    $r = Invoke-Kit $shop @('-DryRun', '-Environment', 'test', '-NoColor')
    if (@(0, 1) -notcontains $r.Code) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    if ($r.Out -notmatch 'Plan for test') { return "no summary: $($r.Out)" }
    if ($r.Out.Contains([string][char]27)) { return 'colour codes with -NoColor' }
    $w = @(Get-Writes $r.Calls)
    if ($w.Count) { return "writes: $($w -join ' | ')" }
    if (-not $r.Calls.Count) { return 'no Azure call at all (the fake az was not used?)' }
}
$plan = $null
Test-That '-SummaryOnly -Json: the summary with its hash and question; the same hash twice; no write' {
    $r1 = Invoke-Kit $shop @('-SummaryOnly', '-Environment', 'test', '-Json')
    if ($r1.Code -ne 0) { return "exit $($r1.Code): $($r1.Out) $($r1.Err)" }
    $j1 = Get-OutJson $r1.Out
    if ($j1.planHash -notmatch '^[0-9a-f]{12}$') { return "no plan hash: $($r1.Out)" }
    if ($j1.question -notmatch 'Type `start test` to confirm') { return "question: $($j1.question)" }
    if (-not @($j1.lines | Where-Object { $_.text -match '^Destructive' }).Count) { return 'no destructive part' }
    $w = @(Get-Writes $r1.Calls)
    if ($w.Count) { return "writes: $($w -join ' | ')" }
    $r2 = Invoke-Kit $shop @('-SummaryOnly', '-Environment', 'test', '-Json')
    $j2 = Get-OutJson $r2.Out
    if ($j2.planHash -ne $j1.planHash) { return "hash $($j1.planHash), then $($j2.planHash)" }
    $script:plan = $j1
}
Test-That '-Start with a wrong typed confirmation: exit 4, no write' {
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'test', '-NoColor') "start dev`n"
    if ($r.Code -ne 4) { return "exit $($r.Code), expected 4: $($r.Out)" }
    if ($r.Out -notmatch 'Plan for test') { return 'no summary before the question' }
    $w = @(Get-Writes $r.Calls)
    if ($w.Count) { return "writes: $($w -join ' | ')" }
}
Test-That '-Start -Confirm with a wrong sentence: exit 4, no write' {
    if (-not $script:plan) { return 'no plan from the test before' }
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'test', '-Confirm', 'start dev', '-PlanHash', $script:plan.planHash)
    if ($r.Code -ne 4) { return "exit $($r.Code), expected 4: $($r.Out)" }
    $w = @(Get-Writes $r.Calls)
    if ($w.Count) { return "writes: $($w -join ' | ')" }
}
Test-That '-Start -Confirm with one value too many ("start test,production" through -File): exit 4, no write' {
    if (-not $script:plan) { return 'no plan from the test before' }
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'test', '-Confirm', 'start test,production', '-PlanHash', $script:plan.planHash)
    if ($r.Code -ne 4) { return "exit $($r.Code), expected 4: $($r.Out)" }
    $w = @(Get-Writes $r.Calls)
    if ($w.Count) { return "writes: $($w -join ' | ')" }
}
Test-That '-Start -Confirm with another plan hash: exit 5, no write' {
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'test', '-Confirm', 'start test', '-PlanHash', '000000000000')
    if ($r.Code -ne 5) { return "exit $($r.Code), expected 5: $($r.Out)" }
    $w = @(Get-Writes $r.Calls)
    if ($w.Count) { return "writes: $($w -join ' | ')" }
}
Test-That '-Start confirmed by typing: every step runs, nothing else asked (fake Azure)' {
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'test', '-NoColor') "start test`n"
    if (@(0, 1) -notcontains $r.Code) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    if ($r.Out -notmatch 'Starting test \(plan [0-9a-f]{12}\)') { return "the run didn't start: $($r.Out)" }
    if (-not @($r.Calls | Where-Object { $_ -match '^az group create' }).Count) { return "the resource group wasn't created: $($r.Calls -join ' | ')" }
    if ($r.Out -match 'The input ended') { return 'a question was asked after the confirmation' }
}
Test-That '-Start -Confirm with the shown plan: runs without a question (fake Azure)' {
    if (-not $script:plan) { return 'no plan from the test before' }
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'test', '-Confirm', 'start test', '-PlanHash', $script:plan.planHash, '-NoColor')
    if (@(0, 1) -notcontains $r.Code) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    if ($r.Out -notmatch 'Starting test') { return "the run didn't start: $($r.Out)" }
}
Test-That '-Confirm without -PlanHash: refused (exit 2), no Azure call' {
    $r = Invoke-Kit $shop @('-Start', '-Environment', 'test', '-Confirm', 'start test')
    if ($r.Code -ne 2) { return "exit $($r.Code), expected 2" }
    if ($r.Calls.Count) { return "called: $($r.Calls -join ' | ')" }
}

# -------------------------------------------------------------------------------------------------------------
Write-Host ''
if (-not $Keep) { Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue } else { Write-Host "kept: $work" }
if ($failures.Count) {
    Write-Host "$($failures.Count) failed, $passed passed:" -ForegroundColor Red
    foreach ($f in $failures) { Write-Host "  $f" -ForegroundColor Red }
    exit 1
}
Write-Host "All $passed passed." -ForegroundColor Green
exit 0
