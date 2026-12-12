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
function Invoke-Kit([string]$Dir, [string[]]$Arguments, [string]$Stdin = '', [string]$Script = 'infra\azure-setup.ps1', [switch]$Utf8Stdin) {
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
    if ($Stdin -and $Utf8Stdin) {
        # As a -Ui client writes: UTF-8 bytes, whatever this console's code page is.
        $bytes = [Text.Encoding]::UTF8.GetBytes($Stdin)
        $p.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
        $p.StandardInput.BaseStream.Flush()
    } elseif ($Stdin) { $p.StandardInput.Write($Stdin) }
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

# The workflows again after a test took an environment's answers away (its branch leaves the triggers).
function Update-Generated { Invoke-Kit $shop @('-Quiet') -Script 'infra\generate.ps1' | Out-Null }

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
    Update-Generated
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
        @{ Name = 'budgetEmails removed'; Remove = { param($a) $a.PSObject.Properties.Remove('budgetEmails') }; Want = '^budgetEmails' },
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

Write-Host 'Deploy workflows' -ForegroundColor Cyan
$prodFile = Join-Path $shop 'infra\environments\prod.json'
Test-That 'default branches: stag staging, prod production (-Answers)' {
    $r = Invoke-Kit $shop @('-Answers', '-Environment', 'stag', '-Json')
    $stagFile = Join-Path $shop 'infra\environments\stag.json'
    try {
        if ((Read-JsonFile $stagFile).branch -ne 'staging') { return "stag: $((Read-JsonFile $stagFile).branch)" }
    } finally { Remove-Item $stagFile -ErrorAction SilentlyContinue; Update-Generated }
    $prodGiven = [ordered]@{}; foreach ($k in $given.Keys) { if ($k -ne 'branch') { $prodGiven[$k] = $given[$k] } }
    $prodGivenFile = Join-Path $work 'given-prod.json'
    Write-JsonFile $prodGivenFile $prodGiven
    $r = Invoke-Kit $shop @('-Answers', '-Environment', 'prod', '-From', $prodGivenFile)
    if ($r.Code -ne 0) { return "prod: exit $($r.Code): $($r.Out)" }
    if ((Read-JsonFile $prodFile).branch -ne 'production') { return "prod: $((Read-JsonFile $prodFile).branch)" }
}
Test-That 'one workflow per app, triggered by every environment''s branch' {
    $deploys = @($map.resources | Where-Object { $_.deploy -and $_.deploy.workflow })
    if (-not $deploys.Count) { return 'the demo has no deploy workflow' }
    foreach ($d in $deploys) {
        $f = Join-Path $shop ".github\workflows\$($d.deploy.workflow)"
        if (-not (Test-Path $f)) { return "no .github/workflows/$($d.deploy.workflow)" }
        $line = @(Get-Content $f -Encoding UTF8 | Where-Object { $_ -match '^\s+branches:' }) | Select-Object -First 1
        if ($line -notmatch "'production'" -or $line -notmatch "'test'") { return "$($d.deploy.workflow): $line" }
    }
}
Test-That 'route.ps1: each branch to its environment, a manual run''s choice first' {
    foreach ($case in @(@('test', '', 'test'), @('production', '', 'production'), @('feature/x', '', ''), @('feature/x', 'test', 'test'))) {
        $routeArgs = @('-Branch', $case[0])
        if ($case[1]) { $routeArgs += @('-Chosen', $case[1]) }
        $r = Invoke-Kit $shop $routeArgs -Script 'infra\route.ps1'
        if ($r.Out.Trim() -ne "environment=$($case[2])") { return "branch $($case[0]), chosen '$($case[1])': $($r.Out.Trim())" }
    }
}
Test-That 'two environments on one branch: -Validate exit 3, generate.ps1 warns' {
    $keep = [IO.File]::ReadAllText($prodFile)
    $a = $keep | ConvertFrom-Json
    $a.branch = 'test'
    Write-JsonFile $prodFile $a
    try {
        $r = Invoke-Kit $shop @('-Validate', '-Environment', 'prod', '-Json')
        if ($r.Code -ne 3) { return "exit $($r.Code), expected 3" }
        if (-not @((Get-OutJson $r.Out).environments.prod.missing | Where-Object { $_ -match '^branch: test deploys to test' }).Count) { return "not listed: $($r.Out)" }
        $g = Invoke-Kit $shop @() -Script 'infra\generate.ps1'
        if ($g.Out -notmatch 'branch test deploys to prod and test|branch test deploys to test and prod') { return "no warning: $($g.Out)" }
    } finally { [IO.File]::WriteAllText($prodFile, $keep, $utf8) }
}

Write-Host 'Deploy groups (a workspace above the repositories)' -ForegroundColor Cyan
# The demo as a workspace: the kit above two repositories, the APIs deployed from one, the web app from the other.
$ws = Join-Path $work 'workspace'
New-Item -ItemType Directory -Force -Path $ws | Out-Null
Copy-Item -Path (Join-Path $shop 'infra') -Destination $ws -Recurse -Force
foreach ($r in @('backend', 'clientapps')) {
    $dir = Join-Path $ws $r
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    & git -C $dir init -q 2>$null
    & git -C $dir remote add origin "https://github.com/contoso/shop-$r.git" 2>$null
}
$wsMapFile = Join-Path $ws 'infra\infra.map.json'
$wsMap = Read-JsonFile $wsMapFile
$wsMap | Add-Member -NotePropertyName deployGroups -NotePropertyValue @(
    [pscustomobject][ordered]@{ key = 'backend'; name = 'Backend'; folder = 'backend'; repo = 'contoso/shop-backend'; apps = @('api', 'adminApi') },
    [pscustomobject][ordered]@{ key = 'clientapps'; name = 'Client apps'; folder = 'clientapps'; repo = 'contoso/shop-clientapps'; apps = @('web') })
Write-JsonFile $wsMapFile $wsMap
$wsProd = Join-Path $ws 'infra\environments\prod.json'
$a = Read-JsonFile $wsProd
$a | Add-Member -NotePropertyName deployGroups -NotePropertyValue ([pscustomobject]@{ clientapps = [pscustomobject]@{ branch = 'main' } }) -Force
Write-JsonFile $wsProd $a
Remove-Item (Join-Path $ws '.github') -Recurse -Force -ErrorAction SilentlyContinue
$wsGen = Invoke-Kit $ws @() -Script 'infra\generate.ps1'
Test-That 'deploy groups: each group''s workflows in its repository, none left in the workspace' {
    if ($wsGen.Code -ne 0) { return "exit $($wsGen.Code): $($wsGen.Out) $($wsGen.Err)" }
    foreach ($f in @('backend\.github\workflows\api.yml', 'backend\.github\workflows\adminApi.yml', 'backend\.github\workflows\deploy-backend.yml', 'clientapps\.github\workflows\web.yml', 'clientapps\.github\workflows\deploy-clientapps.yml')) {
        if (-not (Test-Path (Join-Path $ws $f))) { return "no $f" }
    }
    if (Test-Path (Join-Path $ws 'backend\.github\workflows\web.yml')) { return 'web.yml in backend' }
    if (Test-Path (Join-Path $ws '.github\workflows')) { return 'workflows in the workspace itself' }
    if ($wsGen.Out -notmatch 'commit the workflows in clientapps too') { return "no hint to commit there: $($wsGen.Out)" }
}
Test-That 'deploy groups: the routing written in (each repository''s own branches), callable, no infra/route.ps1' {
    $web = Get-Content (Join-Path $ws 'clientapps\.github\workflows\web.yml') -Raw -Encoding UTF8
    if ($web -match 'route\.ps1') { return 'web.yml calls infra/route.ps1' }
    if ($web -notmatch "'main'\) environment='production'") { return 'clientapps: main does not deploy to production' }
    if ($web -notmatch "'test'\) environment='test'") { return 'clientapps: test does not deploy to test' }
    if ($web -notmatch '(?m)^  workflow_call:') { return 'web.yml has no workflow_call' }
    $api = Get-Content (Join-Path $ws 'backend\.github\workflows\api.yml') -Raw -Encoding UTF8
    if ($api -notmatch "'production'\) environment='production'") { return 'backend: production does not deploy to production' }
    if ($api -notmatch "branches: \['production', 'test'\]") { return "backend's triggers: $([regex]::Match($api, 'branches: .*').Value)" }
}
Test-That 'deploy groups: deploy-<group>.yml calls each app''s workflow, the migrating app first' {
    $keep = [IO.File]::ReadAllText($wsMapFile)
    try {
        $m = Read-JsonFile $wsMapFile
        $adminApi = @($m.resources | Where-Object { $_.key -eq 'adminApi' })[0]
        $adminApi.deploy | Add-Member -NotePropertyName migrate -NotePropertyValue ([pscustomobject]@{ project = 'src/Core'; database = 'shopDb' })
        Write-JsonFile $wsMapFile $m
        $r = Invoke-Kit $ws @('-Quiet') -Script 'infra\generate.ps1'
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Err)" }
        $g = Get-Content (Join-Path $ws 'backend\.github\workflows\deploy-backend.yml') -Raw -Encoding UTF8
        if ($g -notmatch 'uses: \./\.github/workflows/adminApi\.yml') { return 'adminApi.yml not called' }
        if ($g -notmatch '(?s)  api:\s+name: [^\n]+\n    needs: \[adminApi\]') { return "api doesn't wait for the migrating adminApi: $g" }
        if ($g -notmatch 'id-token: write' -or $g -notmatch 'secrets: inherit') { return 'no id-token or secrets for the called deploys' }
    } finally {
        [IO.File]::WriteAllText($wsMapFile, $keep, $utf8)
        Invoke-Kit $ws @('-Quiet') -Script 'infra\generate.ps1' | Out-Null
    }
}
Test-That 'deploy groups: moving an app moves its workflow; -Check; an app in two groups is refused' {
    $keep = [IO.File]::ReadAllText($wsMapFile)
    try {
        $m = Read-JsonFile $wsMapFile
        $m.deployGroups[0].apps = @('api')
        $m.deployGroups[1].apps = @('web', 'adminApi')
        Write-JsonFile $wsMapFile $m
        $c = Invoke-Kit $ws @('-Check', '-Quiet') -Script 'infra\generate.ps1'
        if ($c.Code -ne 1) { return "-Check after the move: exit $($c.Code), expected 1" }
        Invoke-Kit $ws @('-Quiet') -Script 'infra\generate.ps1' | Out-Null
        if (Test-Path (Join-Path $ws 'backend\.github\workflows\adminApi.yml')) { return 'adminApi.yml still in backend' }
        if (-not (Test-Path (Join-Path $ws 'clientapps\.github\workflows\adminApi.yml'))) { return 'no adminApi.yml in clientapps' }
        $c = Invoke-Kit $ws @('-Check', '-Quiet') -Script 'infra\generate.ps1'
        if ($c.Code -ne 0) { return "-Check after generate: exit $($c.Code)" }
        $m.deployGroups[0].apps = @('api', 'web')
        Write-JsonFile $wsMapFile $m
        $c = Invoke-Kit $ws @('-Check', '-Quiet') -Script 'infra\generate.ps1'
        if ($c.Code -eq 0 -or ($c.Out + $c.Err) -notmatch 'web is in the deploy groups backend and clientapps') { return "an app in two groups: exit $($c.Code) $($c.Err)" }
    } finally {
        [IO.File]::WriteAllText($wsMapFile, $keep, $utf8)
        Invoke-Kit $ws @('-Quiet') -Script 'infra\generate.ps1' | Out-Null
    }
}
Test-That 'deploy groups: -Validate checks each folder is a checkout of its repo' {
    $r = Invoke-Kit $ws @('-Validate', '-Environment', 'prod', '-NoBuild', '-Json')
    if (@((Get-OutJson $r.Out).map | Where-Object { $_ -match 'deployGroups' }).Count) { return "problems: $($r.Out)" }
    & git -C (Join-Path $ws 'clientapps') remote set-url origin https://github.com/contoso/other.git 2>$null
    try {
        $r = Invoke-Kit $ws @('-Validate', '-Environment', 'prod', '-NoBuild', '-Json')
        if (-not @((Get-OutJson $r.Out).map | Where-Object { $_ -match 'deployGroups clientapps: repo contoso/shop-clientapps, but clientapps is a checkout of contoso/other' }).Count) { return "not reported: $($r.Out)" }
    } finally { & git -C (Join-Path $ws 'clientapps') remote set-url origin https://github.com/contoso/shop-clientapps.git 2>$null }
}
$wsTest = Join-Path $ws 'infra\environments\test.json'
$wsTestKeep = [IO.File]::ReadAllText($wsTest)
Test-That 'deploy groups: the answers need no repo (each group''s is in the map); a group''s answers are checked' {
    try {
        $a = Read-JsonFile $wsTest
        $a.PSObject.Properties.Remove('repo')
        Write-JsonFile $wsTest $a
        $r = Invoke-Kit $ws @('-Validate', '-Environment', 'test', '-NoBuild', '-Json')
        if ($r.Code -ne 0) { return "without repo: exit $($r.Code): $($r.Out)" }
        $a | Add-Member -NotePropertyName deployGroups -NotePropertyValue ([pscustomobject]@{ web = [pscustomobject]@{ branch = 'main' }; backend = [pscustomobject]@{ clientId = 'not-a-guid' } })
        Write-JsonFile $wsTest $a
        $r = Invoke-Kit $ws @('-Validate', '-Environment', 'test', '-NoBuild', '-Json')
        $missing = @((Get-OutJson $r.Out).environments.test.missing) -join "`n"
        if ($r.Code -ne 3 -or $missing -notmatch '(?m)^deployGroups\.web: web is no deploy group' -or $missing -notmatch '(?m)^deployGroups\.backend\.clientId') { return "exit $($r.Code): $missing" }
    } finally { [IO.File]::WriteAllText($wsTest, $wsTestKeep, $utf8) }
}
Test-That 'deploy groups: a dry run plans an app registration per group that signs in to Azure, GitHub per repository' {
    $r = Invoke-Kit $ws @('-SummaryOnly', '-Environment', 'test', '-Json')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    $text = @((Get-OutJson $r.Out).lines | ForEach-Object { $_.text }) -join "`n"
    $deployName = [string](Read-JsonFile $wsTest).names.deployApp
    $backendName = $deployName -replace '-deploy-', '-backend-deploy-'
    if ($text -notmatch [regex]::Escape("Create the app registration $backendName (GitHub Actions of contoso/shop-backend")) { return "no registration of backend ($backendName): $text" }
    if ($text -match 'clientapps-deploy') { return "a registration for the client apps (Static Web Apps only): $text" }
    if ($text -match [regex]::Escape("Create the app registration $deployName ")) { return "the registration without a group: $text" }
    if ($text -notmatch 'repo:contoso/shop-backend:environment:test') { return "backend's trust: $text" }
    if ($text -match 'repo:contoso/shop:') { return "trust for the answers' repo: $text" }
    if ((Read-JsonFile $wsTest).PSObject.Properties['deployGroups']) { return 'answers written by a dry run' }
}
Test-That '-Deploy without a signed-in GitHub CLI: exit 2, nothing started' {
    $r = Invoke-Kit $ws @('-Deploy', '-Environment', 'test', '-Confirm', 'deploy test', '-NoColor')
    if ($r.Code -ne 2 -or $r.Out -notmatch 'GitHub CLI is not installed or not signed in') { return "exit $($r.Code): $($r.Out)" }
    if (@($r.Calls | Where-Object { $_ -match '^gh workflow run' }).Count) { return 'a workflow started' }
}
$env:LAZYBICEP_FAKE_GH = 'signedin'
# The web app deploys after the API (deploy.after across groups: the client apps after the backend).
$wsMapKeep = [IO.File]::ReadAllText($wsMapFile)
$m = Read-JsonFile $wsMapFile
$webDef = @($m.resources | Where-Object { $_.key -eq 'web' })[0]
$webDef.deploy | Add-Member -NotePropertyName after -NotePropertyValue @('api') -Force
Write-JsonFile $wsMapFile $m
try {
    Test-That 'deploy groups: -Deploy -DryRun shows each group''s branch and its last commit, starts nothing' {
        $r = Invoke-Kit $ws @('-Deploy', '-DryRun', '-Environment', 'prod', '-NoColor')
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out)" }
        if ($r.Out -notmatch 'backend\s+contoso/shop-backend\s+production @ 4f2c1a0  Last change on production') { return "backend: $($r.Out)" }
        if ($r.Out -notmatch 'clientapps\s+contoso/shop-clientapps\s+main @ 4f2c1a0') { return "clientapps (its own branch main): $($r.Out)" }
        if (@($r.Calls | Where-Object { $_ -match '^gh workflow run' }).Count) { return 'a workflow started' }
    }
    Test-That 'deploy groups: -Deploy with another confirmation: exit 4, nothing started' {
        $r = Invoke-Kit $ws @('-Deploy', '-Environment', 'test', '-Confirm', 'deploy production', '-NoColor')
        if ($r.Code -ne 4) { return "exit $($r.Code): $($r.Out)" }
        if (@($r.Calls | Where-Object { $_ -match '^gh workflow run' }).Count) { return 'a workflow started' }
    }
    Test-That 'deploy groups: -Deploy starts each group''s workflow on its branch, the group used by the other first' {
        $r = Invoke-Kit $ws @('-Deploy', '-Environment', 'test', '-Confirm', 'deploy test', '-NoColor')
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $runs = @($r.Calls | Where-Object { $_ -match '^gh workflow run' })
        if ($runs.Count -ne 2) { return "runs: $($runs -join ' | ')" }
        if ($runs[0] -notmatch '^gh workflow run deploy-backend\.yml --repo contoso/shop-backend --ref test -f environment=test -f nonce=\w+') { return "first: $($runs[0])" }
        if ($runs[1] -notmatch '^gh workflow run deploy-clientapps\.yml --repo contoso/shop-clientapps --ref test') { return "second: $($runs[1])" }
        if ($r.Out -notmatch 'deploy-clientapps\.yml: web, after backend') { return "the order isn't shown: $($r.Out)" }
        if ($r.Out -notmatch 'deployed \(backend, clientapps\)') { return "no summary: $($r.Out)" }
    }
    Test-That 'deploy groups: -Ui -Deploy sends each run as deploy, started and deployed events' {
        $r = Invoke-Kit $ws @('-Ui', '-Deploy', '-Environment', 'test') "y`n" -Utf8Stdin
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $events = @($r.Out -split "`r?`n" | Where-Object { $_.StartsWith('@@ui ') } | ForEach-Object { $_.Substring(5) | ConvertFrom-Json })
        $deploy = @($events | Where-Object { $_.t -eq 'deploy' })
        if (($deploy | ForEach-Object { $_.label }) -join ',' -ne 'backend,clientapps') { return "deploy events: $($deploy | ConvertTo-Json -Compress)" }
        $back = $deploy[0]
        if ($back.repo -ne 'contoso/shop-backend' -or $back.ref -ne 'test' -or -not $back.sha -or $back.workflow -ne 'deploy-backend.yml' -or $back.blocked) { return "backend: $($back | ConvertTo-Json -Compress)" }
        if (@($deploy[1].after) -join ',' -ne 'backend') { return "clientapps waits for: $(@($deploy[1].after) -join ',')" }
        $started = @($events | Where-Object { $_.t -eq 'started' })
        if ($started.Count -ne 2 -or $started[0].url -notmatch '^https://github\.com/contoso/shop-backend/actions/runs/\d+$') { return "started: $($started | ConvertTo-Json -Compress)" }
        $done = @($events | Where-Object { $_.t -eq 'deployed' })
        if (($done | ForEach-Object { "$($_.label)=$($_.conclusion)" }) -join ',' -ne 'backend=success,clientapps=success') { return "deployed: $($done | ConvertTo-Json -Compress)" }
    }
    Test-That 'deploy groups: a failed group stops the groups after it (exit 1); -Group deploys one' {
        $env:LAZYBICEP_FAKE_FAIL = 'deploy-backend.yml'
        try {
            $r = Invoke-Kit $ws @('-Deploy', '-Environment', 'test', '-Confirm', 'deploy test', '-NoColor')
            if ($r.Code -ne 1) { return "exit $($r.Code): $($r.Out)" }
            if (@($r.Calls | Where-Object { $_ -match '^gh workflow run deploy-clientapps' }).Count) { return 'clientapps started after backend failed' }
            if ($r.Out -notmatch 'clientapps: not started \(backend didn''t deploy\)') { return "not said: $($r.Out)" }
        } finally { Remove-Item Env:\LAZYBICEP_FAKE_FAIL }
        $r = Invoke-Kit $ws @('-Deploy', '-Environment', 'test', '-Group', 'clientapps', '-Confirm', 'deploy test', '-NoColor')
        $runs = @($r.Calls | Where-Object { $_ -match '^gh workflow run' })
        if ($r.Code -ne 0 -or $runs.Count -ne 1 -or $runs[0] -notmatch 'deploy-clientapps\.yml') { return "-Group clientapps: exit $($r.Code), $($runs -join ' | ')" }
    }
    Test-That 'one repository: -Deploy -Key starts that app''s workflow on the environment''s branch' {
        $r = Invoke-Kit $shop @('-Deploy', '-Environment', 'test', '-Key', 'api', '-Confirm', 'deploy test', '-NoColor')
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $runs = @($r.Calls | Where-Object { $_ -match '^gh workflow run' })
        if ($runs.Count -ne 1 -or $runs[0] -notmatch '^gh workflow run api\.yml --repo contoso/shop --ref test -f environment=test$') { return "runs: $($runs -join ' | ')" }
    }
} finally {
    Remove-Item Env:\LAZYBICEP_FAKE_GH
    [IO.File]::WriteAllText($wsMapFile, $wsMapKeep, $utf8)
}
Write-Host 'Deploy groups in the map (-NewGroup, -EditGroup, -MoveApp, -RemoveGroup) and the k screen' -ForegroundColor Cyan
$wsMapKeep = [IO.File]::ReadAllText($wsMapFile)
$wsProdKeep = [IO.File]::ReadAllText($wsProd)
function Restore-Workspace {
    [IO.File]::WriteAllText($wsMapFile, $wsMapKeep, $utf8)
    [IO.File]::WriteAllText($wsProd, $wsProdKeep, $utf8)
    Invoke-Kit $ws @('-Quiet') -Script 'infra\generate.ps1' | Out-Null
}
Test-That 'lazybicep k: each group''s repository, workflow, apps and branch per environment, no Azure call' {
    $frames = Join-Path $work 'frames-groups.txt'
    $r = Invoke-Kit $work @('-Project', $ws, '-Environment', 'prod', '-Keys', 'k,snap,Down,snap', '-Frames', $frames) -Script (Join-Path $repo 'infra\lazybicep.ps1')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    $screen = [IO.File]::ReadAllText($frames)
    $snaps = $screen -split 'snap groups'
    if ($snaps.Count -lt 3) { return "not the groups screen: $screen" }
    foreach ($t in @('DEPLOY GROUPS', 'contoso/shop-backend', 'deploy-backend.yml', 'adminApi', 'deploy it to prod')) { if ($snaps[1] -notmatch [regex]::Escape($t)) { return "no '$t' for backend: $($snaps[1])" } }
    if ($snaps[2] -notmatch 'deploy-clientapps\.yml' -or $snaps[2] -notmatch "$([char]0x2192) main") { return "clientapps (its own branch main on prod): $($snaps[2])" }
    if ($snaps[1] -notmatch 'NEXT START|SET UP' -or $snaps[1] -notmatch 'NOT SET UP') { return "no chips of the environments: $($snaps[1])" }
    if ($r.Calls.Count) { return "Azure/GitHub called: $($r.Calls -join ' | ')" }
}
Test-That '-MoveApp: the app''s workflow moves to the other group''s repository' {
    try {
        $r = Invoke-Kit $ws @('-MoveApp', '-Key', 'adminApi', '-Group', 'clientapps', '-NoColor') "y`n"
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $m = Read-JsonFile $wsMapFile
        if (@($m.deployGroups[1].apps) -notcontains 'adminApi' -or @($m.deployGroups[0].apps) -contains 'adminApi') { return "groups: $($m.deployGroups | ConvertTo-Json -Compress)" }
        if (Test-Path (Join-Path $ws 'backend\.github\workflows\adminApi.yml')) { return 'adminApi.yml still in backend' }
        if (-not (Test-Path (Join-Path $ws 'clientapps\.github\workflows\adminApi.yml'))) { return 'no adminApi.yml in clientapps' }
        $calls = @($r.Calls | Where-Object { $_ -notmatch '^az bicep build ' })
        if ($calls.Count) { return "Azure/GitHub called: $($calls -join ' | ')" }
    } finally { Restore-Workspace }
}
Test-That '-RemoveGroup: its apps move, its workflows and answers go; not confirmed: nothing changes' {
    try {
        $r = Invoke-Kit $ws @('-RemoveGroup', '-Group', 'clientapps', '-MoveTo', 'backend', '-NoColor') "n`n"
        if ([IO.File]::ReadAllText($wsMapFile) -ne $wsMapKeep) { return "not confirmed, the map changed (exit $($r.Code))" }
        if (-not (Test-Path (Join-Path $ws 'clientapps\.github\workflows\web.yml'))) { return 'not confirmed, the workflows went' }
        $r = Invoke-Kit $ws @('-RemoveGroup', '-Group', 'clientapps', '-MoveTo', 'backend', '-NoColor') "y`n"
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $m = Read-JsonFile $wsMapFile
        if (@($m.deployGroups).Count -ne 1 -or @($m.deployGroups[0].apps) -notcontains 'web') { return "groups: $($m.deployGroups | ConvertTo-Json -Compress)" }
        if (Test-Path (Join-Path $ws 'clientapps\.github\workflows\web.yml')) { return 'web.yml still in clientapps' }
        if (Test-Path (Join-Path $ws 'clientapps\.github\workflows\deploy-clientapps.yml')) { return 'deploy-clientapps.yml still there' }
        if (-not (Test-Path (Join-Path $ws 'backend\.github\workflows\web.yml'))) { return 'no web.yml in backend' }
        $a = Read-JsonFile $wsProd
        if ($a.PSObject.Properties['deployGroups'] -and $a.deployGroups.PSObject.Properties['clientapps']) { return 'prod.json still has deployGroups.clientapps' }
        $calls = @($r.Calls | Where-Object { $_ -notmatch '^az bicep build ' })
        if ($calls.Count) { return "Azure/GitHub called: $($calls -join ' | ')" }
    } finally { Restore-Workspace }
}
Test-That '-NewGroup: a repository''s folder becomes a group (its origin the repo), its apps moved; -EditGroup renames it' {
    try {
        $m = Read-JsonFile $wsMapFile
        $m.deployGroups = @($m.deployGroups[0])
        $m.deployGroups[0].apps = @('api', 'adminApi', 'web')
        Write-JsonFile $wsMapFile $m
        Invoke-Kit $ws @('-Quiet') -Script 'infra\generate.ps1' | Out-Null
        $r = Invoke-Kit $ws @('-NewGroup', '-Group', 'clientapps', '-GroupName', 'Client apps', '-GroupFolder', 'clientapps', '-GroupApps', 'web', '-NoColor') "y`n"
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $m = Read-JsonFile $wsMapFile
        $new = @($m.deployGroups | Where-Object { $_.key -eq 'clientapps' })[0]
        if (-not $new -or $new.repo -ne 'contoso/shop-clientapps' -or $new.folder -ne 'clientapps' -or @($new.apps) -join ',' -ne 'web') { return "the group: $($new | ConvertTo-Json -Compress)" }
        if (@($m.deployGroups[0].apps) -contains 'web') { return 'web still in backend' }
        if (-not (Test-Path (Join-Path $ws 'clientapps\.github\workflows\deploy-clientapps.yml'))) { return 'no deploy-clientapps.yml' }
        $r = Invoke-Kit $ws @('-NewGroup', '-Group', 'other', '-GroupName', 'Other', '-GroupFolder', 'clientapps', '-GroupApps', 'web', '-NoColor') "y`n"
        if ($r.Code -eq 0) { return 'a second group for the same folder was made' }
        $r = Invoke-Kit $ws @('-EditGroup', '-Group', 'clientapps', '-GroupName', 'Storefront', '-NoColor') "y`n"
        if ($r.Code -ne 0) { return "-EditGroup: exit $($r.Code): $($r.Out) $($r.Err)" }
        if (@((Read-JsonFile $wsMapFile).deployGroups | Where-Object { $_.key -eq 'clientapps' })[0].name -ne 'Storefront') { return 'not renamed' }
        $calls = @($r.Calls | Where-Object { $_ -notmatch '^az bicep build ' })
        if ($calls.Count) { return "Azure/GitHub called: $($calls -join ' | ')" }
    } finally { Restore-Workspace }
}
Test-That 'lazybicep k x: the group''s removal runs on the Run screen with -Group, asking where its apps go' {
    $frames = Join-Path $work 'frames-groups-x.txt'
    try {
        $r = Invoke-Kit $work @('-Project', $ws, '-Keys', 'k,Down,x,wait:ask,snap', '-Frames', $frames) -Script (Join-Path $repo 'infra\lazybicep.ps1')
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $screen = [IO.File]::ReadAllText($frames)
        if ($screen -notmatch 'Remove deploy group') { return "not the run: $screen" }
        if ($screen -notmatch 'Client apps \(clientapps\): contoso/shop-clientapps' -or $screen -notmatch 'Its apps \(web\) move to') { return "the group or the question: $screen" }
        if ([IO.File]::ReadAllText($wsMapFile) -ne $wsMapKeep) { return 'the map changed before an answer' }
    } finally { Restore-Workspace }
}
Test-That 'initintoproject -Layout workspace: from a repository in a workspace, the kit goes into the workspace' {
    $w = Join-Path $work 'layout'
    foreach ($r in @('api', 'web')) { New-Item -ItemType Directory -Force -Path (Join-Path $w $r) | Out-Null; & git -C (Join-Path $w $r) init -q 2>$null }
    $r = Invoke-Kit $w @((Join-Path $w 'api\infra'), '-Layout', 'workspace') -Script (Join-Path $repo 'initintoproject.ps1')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out)" }
    if (-not (Test-Path (Join-Path $w 'infra\azure-setup.ps1'))) { return 'no kit in the workspace' }
    if (Test-Path (Join-Path $w 'api\infra')) { return 'a kit in the repository too' }
    if ($r.Out -notmatch 'layout: workspace, above the repositories api, web') { return "no layout line: $($r.Out)" }
    $r = Invoke-Kit $w @((Join-Path $w 'web\infra')) -Script (Join-Path $repo 'initintoproject.ps1')
    if ($r.Code -ne 0 -or -not (Test-Path (Join-Path $w 'web\infra\azure-setup.ps1'))) { return "without -Layout and no console: not into the repository (exit $($r.Code))" }
}

Write-Host 'lazybicep -Project' -ForegroundColor Cyan
Test-That 'from another folder: the project''s own kit opens, start test offered, no Azure call' {
    $frames = Join-Path $work 'frames.txt'
    $r = Invoke-Kit $work @('-Project', $shop, '-Environment', 'test', '-Keys', 'snap', '-Frames', $frames) -Script (Join-Path $repo 'infra\lazybicep.ps1')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    $screen = [IO.File]::ReadAllText($frames)
    if ($screen -notmatch [regex]::Escape([string]$map.project.name)) { return "not the project's screen: $screen" }
    if ($screen -notmatch 's  start test') { return "start test not offered: $screen" }
    if ($screen -notmatch 'answers complete') { return "the answers' state isn't shown: $screen" }
    if ($screen -notmatch "$([char]0x2713) COMPLETE" -or $screen -notmatch 'ANSWERS .+ 100%') { return "no chip or bar of the answers: $screen" }
    if ($r.Calls.Count) { return "Azure/GitHub called: $($r.Calls -join ' | ')" }
}
Test-That 'lazybicep p: the answers of an environment without them prepared on the Run screen, no Azure call' {
    $frames = Join-Path $work 'frames-answers.txt'
    $devFile = Join-Path $shop 'infra\environments\dev.json'
    if (Test-Path $devFile) { return 'dev has answers already' }
    try {
        $r = Invoke-Kit $work @('-Project', $shop, '-Environment', 'dev', '-Keys', 'p,wait:done,snap', '-Frames', $frames) -Script (Join-Path $repo 'infra\lazybicep.ps1')
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        if (-not (Test-Path $devFile)) { return 'no infra/environments/dev.json' }
        $screen = [IO.File]::ReadAllText($frames)
        if ($screen -notmatch 'answers of dev are') { return "no end message: $screen" }
        if ($r.Calls.Count) { return "Azure/GitHub called: $($r.Calls -join ' | ')" }
    } finally { Remove-Item $devFile -ErrorAction SilentlyContinue }
}
Test-That 'lazybicep g: main.bicep and the workflows generated on the Run screen, no Azure call' {
    $frames = Join-Path $work 'frames-generate.txt'
    $bicep = Join-Path $shop 'infra\main.bicep'
    $before = (Get-FileHash $bicep).Hash
    Remove-Item $bicep
    $r = Invoke-Kit $work @('-Project', $shop, '-Keys', 'g,wait:done,snap', '-Frames', $frames) -Script (Join-Path $repo 'infra\lazybicep.ps1')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    if (-not (Test-Path $bicep)) { return 'no main.bicep' }
    if ((Get-FileHash $bicep).Hash -ne $before) { return 'main.bicep differs from the one generated before' }
    if ([IO.File]::ReadAllText($frames) -notmatch 'are generated') { return "no end message: $([IO.File]::ReadAllText($frames))" }
    if ($r.Calls.Count) { return "Azure/GitHub called: $($r.Calls -join ' | ')" }
}
Test-That 'a folder without LazyBicep: exit 2 with how to add it' {
    $empty = Join-Path $work 'no-kit'
    New-Item -ItemType Directory -Force -Path $empty | Out-Null
    $r = Invoke-Kit $work @('-Project', $empty) -Script (Join-Path $repo 'infra\lazybicep.ps1')
    if ($r.Code -ne 2) { return "exit $($r.Code), expected 2" }
    if (($r.Out + $r.Err) -notmatch 'initintoproject') { return "no hint: $($r.Out)" }
}

Write-Host 'Import from Bicep' -ForegroundColor Cyan
# A project with the kit and its own template (tests/fixtures/bicep) in infra/, no map yet.
$fixture = Join-Path $PSScriptRoot 'fixtures\bicep'
function Get-TreeHashes([string]$Dir) { return (@(Get-ChildItem $Dir -Recurse -File | Sort-Object FullName | ForEach-Object { "$($_.FullName.Substring($Dir.Length))=$((Get-FileHash $_.FullName -Algorithm SHA256).Hash)" }) -join ';') }
$fixtureHashes = Get-TreeHashes $fixture
function New-BicepProject([string]$Name) {
    $dir = Join-Path $work $Name
    New-Item -ItemType Directory -Force -Path (Join-Path $dir 'infra') | Out-Null
    Copy-Item -Path (Join-Path $repo 'infra\*') -Destination (Join-Path $dir 'infra') -Recurse -Force
    foreach ($f in @('infra.map.json', 'main.bicep')) { Remove-Item (Join-Path $dir "infra\$f") -ErrorAction SilentlyContinue }
    Remove-Item (Join-Path $dir 'infra\environments') -Recurse -ErrorAction SilentlyContinue
    Copy-Item -Path (Join-Path $fixture '*') -Destination (Join-Path $dir 'infra') -Recurse -Force
    & git -C $dir init -q 2>$null
    & git -C $dir remote add origin https://github.com/contoso/shop.git 2>$null
    return $dir
}
Test-That '-Init -ImportBicep -Out: only the spec (every environment''s names), nothing else written' {
    $dir = New-BicepProject 'bicep-out'
    $r = Invoke-Kit $dir @('-Init', '-ImportBicep', 'infra\main.bicep', '-Out', 'spec.json')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    if ($r.Calls.Count) { return "az/gh called: $($r.Calls -join ' | ')" }
    if ((Test-Path (Join-Path $dir 'infra\infra.map.json')) -or (Test-Path (Join-Path $dir 'infra\original')) -or (Test-Path (Join-Path $dir 'infra\new-kinds.md'))) { return 'more than the spec was written into infra/' }
    if (-not (Test-Path (Join-Path $dir 'spec.new-kinds.md'))) { return 'no prompts next to the spec' }
    $spec = Read-JsonFile (Join-Path $dir 'spec.json')
    if ($spec.environments.test.names.api -ne 'contoso-shop-api-apiapp-test' -or $spec.environments.prod.names.api -ne 'contoso-shop-api-apiapp-prod') { return "names: $($spec.environments | ConvertTo-Json -Depth 5 -Compress)" }
    if (-not @($spec.missing | Where-Object { $_.type -eq 'Microsoft.Cache/redis' }).Count) { return 'Redis not reported as missing' }
}
$bicepProject = New-BicepProject 'bicep'
$bicepRun = Invoke-Kit $bicepProject @('-Init', '-ImportBicep', 'infra\main.bicep')
Test-That '-Init -ImportBicep: the map with the kinds and connections, offline' {
    if ($bicepRun.Code -ne 1) { return "exit $($bicepRun.Code), expected 1 (answers open): $($bicepRun.Out) $($bicepRun.Err)" }
    if ((Get-Writes $bicepRun.Calls).Count -or @($bicepRun.Calls | Where-Object { $_ -match '^gh ' }).Count) { return "writes or gh: $($bicepRun.Calls -join ' | ')" }
    $m = Read-JsonFile (Join-Path $bicepProject 'infra\infra.map.json')
    $kinds = @($m.resources | ForEach-Object { $_.kind })
    foreach ($k in @('appService', 'appServicePlan', 'sqlServer', 'sqlDatabase', 'keyVault', 'storage', 'storageQueue')) { if ($kinds -notcontains $k) { return "no $k in $($kinds -join ', ')" } }
    $c = @($m.connections | ForEach-Object { "$($_.from)>$($_.to):$($_.kind)" })
    foreach ($want in @('api>db:sql', 'api>vault:role', 'api>storage:role', 'api>plan:host')) { if ($c -notcontains $want) { return "no $want in $($c -join ', ')" } }
}
Test-That '-Init -ImportBicep: each environment''s names and sizes from its parameter file' {
    $prod = Read-JsonFile (Join-Path $bicepProject 'infra\environments\prod.json')
    $test = Read-JsonFile (Join-Path $bicepProject 'infra\environments\test.json')
    if ($prod.names.api -ne 'contoso-shop-api-apiapp-prod' -or $test.names.api -ne 'contoso-shop-api-apiapp-test') { return "api: $($prod.names.api) / $($test.names.api)" }
    if ($prod.names.db -ne 'contoso-shop-sqldb-prod' -or $test.names.vault -ne 'contoso-shop-kv-test') { return 'db/vault names' }
    if ($prod.planSku -ne 'P1v3' -or $test.planSku -ne 'B1' -or $prod.dbSku -ne 'S0') { return "sizes: $($prod.planSku) $($test.planSku) $($prod.dbSku)" }
    if ($prod.location -ne 'westeurope') { return "location $($prod.location)" }
}
Test-That '-Init -ImportBicep: what only Azure knows stays open (bicepOpen, -Validate), an unknown type gets a prompt' {
    $prod = Read-JsonFile (Join-Path $bicepProject 'infra\environments\prod.json')
    $test = Read-JsonFile (Join-Path $bicepProject 'infra\environments\test.json')
    if (-not @($prod.bicepOpen | Where-Object { $_ -like 'names.storage*' }).Count -or -not @($test.bicepOpen | Where-Object { $_ -like 'location*' }).Count) { return "bicepOpen: $($prod.bicepOpen) / $($test.bicepOpen)" }
    $v = Invoke-Kit $bicepProject @('-Validate', '-Environment', 'prod', '-NoBuild', '-Json')
    if ($v.Code -ne 3) { return "-Validate exit $($v.Code), expected 3" }
    if (-not @((Get-OutJson $v.Out).environments.prod.missing | Where-Object { $_ -match '^bicepOpen: names\.storage' }).Count) { return "-Validate doesn't list it: $($v.Out)" }
    $prompts = Join-Path $bicepProject 'infra\new-kinds.md'
    if (-not (Test-Path $prompts) -or [IO.File]::ReadAllText($prompts) -notmatch 'Microsoft\.Cache/redis') { return 'no prompt for Microsoft.Cache/redis' }
}
Test-That '-Init -ImportBicep: the template kept in infra/original/ byte for byte, the fixture unchanged' {
    $orig = Join-Path $bicepProject 'infra\original'
    if ((Get-TreeHashes $orig) -ne $fixtureHashes) { return "infra/original/ differs: $(Get-TreeHashes $orig)" }
    if ((Get-TreeHashes $fixture) -ne $fixtureHashes) { return 'the fixture changed' }
}
Test-That 'import-bicep: a looped module, two uniqueString names, a folder with a space' {
    $dir = Join-Path $work 'with space'
    New-Item -ItemType Directory -Force -Path (Join-Path $dir 'mods') | Out-Null
    $main = @(
        "param env string = 'prod'",
        "param unused string = 'x'",
        "resource logs 'Microsoft.Storage/storageAccounts@2023-05-01' = {",
        "  name: 'st`${uniqueString(resourceGroup().id, 'logs')}'",
        "  location: 'westeurope'",
        "  kind: 'StorageV2'",
        "  sku: { name: 'Standard_GRS' }",
        "}",
        "resource data 'Microsoft.Storage/storageAccounts@2023-05-01' = {",
        "  name: 'st`${uniqueString(resourceGroup().id)}'",
        "  location: 'westeurope'",
        "  kind: 'StorageV2'",
        "  sku: { name: 'Standard_LRS' }",
        "}",
        "module apps 'mods/app.bicep' = [for n in ['shop', 'admin']: {",
        "  name: 'app-`${n}'",
        "  params: { name: 'acme-`${n}-app-`${env}' }",
        "}]")
    $app = @(
        "param name string",
        "resource app 'Microsoft.Web/sites@2023-12-01' = {",
        "  name: name",
        "  location: 'westeurope'",
        "  kind: 'app,linux'",
        "  properties: {}",
        "}")
    [IO.File]::WriteAllText((Join-Path $dir 'main.bicep'), ($main -join "`n"), $utf8)
    [IO.File]::WriteAllText((Join-Path $dir 'mods\app.bicep'), ($app -join "`n"), $utf8)
    $out = Join-Path $work 'space-spec.json'
    $r = Invoke-Kit $shop @('-Path', (Join-Path $dir 'main.bicep'), '-Out', $out) -Script 'infra\import-bicep.ps1'
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    $spec = Read-JsonFile $out
    $sites = @($spec.resources | Where-Object { $_.kind -eq 'appService' })
    if ($sites.Count -ne 2) { return "looped module: $($sites.Count) apps" }
    $stores = @($spec.resources | Where-Object { $_.kind -eq 'storage' })
    if ($stores.Count -ne 2) { return "uniqueString names: $($stores.Count) storage accounts" }
    $sizes = @($spec.environments.prod.sizes.PSObject.Properties | ForEach-Object { [string]$_.Value } | Sort-Object)
    if (($sizes -join ',') -notmatch 'Standard_GRS' -or ($sizes -join ',') -notmatch 'Standard_LRS') { return "sizes: $($sizes -join ',')" }
}
Test-That '-Init -SpecFile over a template of your own (infra/main.bicep): refused, the template unchanged' {
    $dir = New-BicepProject 'bicep-spec'
    $spec = Join-Path $work 'bicep-spec.json'
    $o = Invoke-Kit $dir @('-Init', '-ImportBicep', 'infra\main.bicep', '-Out', $spec)
    if ($o.Code -ne 0) { return "-Out exit $($o.Code)" }
    $before = (Get-FileHash (Join-Path $dir 'infra\main.bicep')).Hash
    $r = Invoke-Kit $dir @('-Init', '-SpecFile', $spec)
    if ((Get-FileHash (Join-Path $dir 'infra\main.bicep')).Hash -ne $before) { return 'infra/main.bicep was overwritten' }
    if (($r.Out + $r.Err) -notmatch "wasn't made by generate\.ps1") { return "no reason: $($r.Out) $($r.Err)" }
}
Test-That '-Init -ImportBicep with infra/original/ there: stops, nothing written' {
    $dir = New-BicepProject 'bicep-again'
    New-Item -ItemType Directory -Force -Path (Join-Path $dir 'infra\original') | Out-Null
    $r = Invoke-Kit $dir @('-Init', '-ImportBicep', 'infra\main.bicep')
    if ($r.Code -eq 0 -or $r.Code -eq 1) { return "exit $($r.Code)" }
    if (Test-Path (Join-Path $dir 'infra\infra.map.json')) { return 'a map was written' }
    if (@(Get-ChildItem (Join-Path $dir 'infra\original')).Count) { return 'infra/original/ was written to' }
    if (Test-Path (Join-Path $dir 'infra\new-kinds.md')) { return 'infra/new-kinds.md was written' }
    if (($r.Out + $r.Err) -notmatch 'infra/original/ is there already') { return "no reason: $($r.Out) $($r.Err)" }
}

Write-Host 'For editors: the protocol, problems with their place, the map''s schema' -ForegroundColor Cyan
Test-That '-Ui: hello first, with the protocol version and the kit''s version' {
    $r = Invoke-Kit $shop @('-Ui', '-DryRun', '-Environment', 'test')
    $first = @($r.Out -split "`r?`n" | Where-Object { $_.StartsWith('@@ui ') }) | Select-Object -First 1
    if (-not $first) { return "no @@ui event: $($r.Out)" }
    $e = $first.Substring(5) | ConvertFrom-Json
    $kit = (Read-JsonFile (Join-Path $repo 'infra\kit.json')).version
    if ($e.t -ne 'hello' -or $e.protocol -ne 1 -or $e.kit -ne $kit) { return "first event: $first" }
    if ((Get-Writes $r.Calls).Count) { return "writes: $((Get-Writes $r.Calls) -join ' | ')" }
}
Test-That '-Validate -Json: each problem with its file, path and severity' {
    $r = Invoke-Kit $shop @('-Answers', '-Environment', 'stag', '-Json')
    try {
        $j = Get-OutJson $r.Out
        $p = @($j.problems | Where-Object { $_.path -eq 'subscriptionId' }) | Select-Object -First 1
        if (-not $p) { return "no problem at subscriptionId: $($r.Out)" }
        if ($p.file -ne 'infra/environments/stag.json' -or $p.severity -ne 'error' -or $p.env -ne 'stag' -or -not $p.message) { return "problem: $($p | ConvertTo-Json -Compress)" }
        if (@($j.problems | Where-Object { $_.severity -eq 'error' }).Count -ne @($j.environments.stag.missing).Count) { return 'problems and missing differ' }
    } finally {
        Remove-Item (Join-Path $shop 'infra\environments\stag.json') -ErrorAction SilentlyContinue
        Update-Generated
    }
}
Test-That '-Cost -Json: each environment''s estimate by resource with its size, the total and the budget; no Azure call' {
    $r = Invoke-Kit $shop @('-Cost', '-Json')
    if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
    $j = Get-OutJson $r.Out
    $t = $j.environments.test
    if (-not $t -or $t.ghEnv -ne 'test' -or -not $t.currency) { return "no test: $($r.Out)" }
    $plan = @($t.rows | Where-Object { $_.key -eq 'plan' }) | Select-Object -First 1
    if (-not $plan -or -not $plan.size -or $null -eq $plan.value) { return "no plan row with its size and value: $($r.Out)" }
    $sum = 0.0
    foreach ($row in @($t.rows)) { if ($null -ne $row.value) { $sum += [double]$row.value } }
    if ([Math]::Abs($sum - [double]$t.total) -gt 0.05) { return "the rows add up to $sum, the total is $($t.total)" }
    if (-not $t.PSObject.Properties['budget']) { return 'no budget' }
    if ($r.Calls.Count) { return "Azure/GitHub called: $($r.Calls -join ' | ')" }
}
$mapSchemaFile = Join-Path $repo 'infra\infra.map.schema.json'
Test-That 'infra.map.schema.json: its kinds are the catalog''s' {
    $schema = Read-JsonFile $mapSchemaFile
    $inSchema = @($schema.'$defs'.resource.properties.kind.enum | Sort-Object)
    $inCatalog = @(Get-ChildItem (Join-Path $repo 'infra\catalog') -Filter '*.json' | Where-Object { $_.Name -ne 'roles.json' } | ForEach-Object { (Read-JsonFile $_.FullName).kind } | Where-Object { $_ } | Sort-Object)
    if (($inSchema -join ',') -ne ($inCatalog -join ',')) { return "schema: $($inSchema -join ','); catalog: $($inCatalog -join ',')" }
}
Test-That '-Ui: an answer is read as UTF-8 (a title with C and z carons reaches the map as it was typed)' {
    $mapPath = Join-Path $shop 'infra\infra.map.json'
    $before = [IO.File]::ReadAllText($mapPath)
    try {
        $title = "$([char]0x010C)ajnik $([char]0x017E)uti" # with a C caron and a z caron
        $r = Invoke-Kit $shop @('-Ui', '-AddResource', '-Kind', 'storageQueue') ("$title`n" + ("`n" * 15)) -Utf8Stdin
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $added = @((Read-JsonFile $mapPath).resources | Where-Object { $_.kind -eq 'storageQueue' })
        if (-not $added.Count) { return 'no storage queue added' }
        if ([string]$added[0].title -cne $title) { return "title: $($added[0].title) (expected $title)" }
    } finally {
        [IO.File]::WriteAllText($mapPath, $before, $utf8)
        Update-Generated
    }
}
Test-That '-Ui: a byte order mark before the first answer is not part of it (lazybicep in a UTF-8 terminal)' {
    $mapPath = Join-Path $shop 'infra\infra.map.json'
    $before = [IO.File]::ReadAllText($mapPath)
    try {
        $r = Invoke-Kit $shop @('-Ui', '-AddResource', '-Kind', 'storageQueue') ("$([char]0xFEFF)Orders`n" + ("`n" * 15)) -Utf8Stdin
        if ($r.Code -ne 0) { return "exit $($r.Code): $($r.Out) $($r.Err)" }
        $added = @((Read-JsonFile $mapPath).resources | Where-Object { $_.kind -eq 'storageQueue' })
        if (-not $added.Count) { return 'no storage queue added' }
        if ([string]$added[0].title -cne 'Orders') { return "title: [$($added[0].title)] (expected Orders)" }
    } finally {
        [IO.File]::WriteAllText($mapPath, $before, $utf8)
        Update-Generated
    }
}
Test-That 'infra.map.json names its schema first (an editor uses the project''s own)' {
    $first = (Get-Content (Join-Path $shop 'infra\infra.map.json') -Raw -Encoding UTF8 | ConvertFrom-Json).PSObject.Properties | Select-Object -First 1
    if ($first.Name -ne '$schema' -or $first.Value -ne './infra.map.schema.json') { return "first: $($first.Name) = $($first.Value)" }
}
Test-That 'infra.map.schema.json: the demo''s map and an imported map are valid (PowerShell 7 Test-Json)' {
    $pwsh = Get-Command pwsh -ErrorAction SilentlyContinue
    if (-not $pwsh) { Write-Host '       (pwsh not installed: skipped)' -ForegroundColor DarkGray; return }
    foreach ($m in @((Join-Path $shop 'infra\infra.map.json'), (Join-Path $bicepProject 'infra\infra.map.json'))) {
        $check = "try { [void](Test-Json -Json (Get-Content -Raw '$m') -Schema (Get-Content -Raw '$mapSchemaFile') -ErrorAction Stop); 'valid' } catch { `$_.Exception.Message }"
        $out = (& $pwsh.Source -NoProfile -Command $check) -join ' '
        if ($out -ne 'valid') { return "$m`: $out" }
    }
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
