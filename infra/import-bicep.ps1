#Requires -Version 5.1
#  ╔══════════════════════════════════════════════════════════════════════════╗
#  ║   LazyBicep  -  import-bicep.ps1                                         ║
#  ║   Suggests a new project's map from an existing Bicep template           ║
#  ║                                                                          ║
#  ║   Author  : Netmedia                                                     ║
#  ║   Web     : https://netmedia.agency                                      ║
#  ║   Email   : netmedia@netmedia.hr                                         ║
#  ║   Product : LazyBicep  -  https://github.com/netmedia/lazybicep          ║
#  ╚══════════════════════════════════════════════════════════════════════════╝
<#
.SYNOPSIS
LazyBicep by Netmedia: reads a project's own Bicep template (offline: the Bicep CLI, no Azure, no GitHub) and
suggests the map of a new project from it: a spec (what -Init -SpecFile takes) with every environment's answers.

.AUTHOR
Netmedia  |  https://netmedia.agency  |  netmedia@netmedia.hr

.DESCRIPTION
The template is compiled (bicep build) and evaluated once per environment, with the parameters of that
environment's parameter file (*.bicepparam, *.parameters.json, parameters.<env>.json; the environment from the
file's name: prod/production, test, stag/staging, dev/development, accp/acceptance). Modules are followed.

What is read: every resource's type, name, SKU, kind and properties; the apps' settings and connection strings
(only to see what they use: matched by host names, values never kept), their identities and role assignments.
Then infra/import.ps1 maps them by the same rules as an import from Azure (-Snapshot): the kinds, the
connections, infra/new-kinds.md prompts for types the catalog has no kind for.

What a template can't say offline (uniqueString, guid, the subscription, a resource group's region) stays open:
that answer is left empty and listed (.\infra\azure-setup.ps1 -Validate lists it too). Secure parameters are
never read.

The template is never changed. -CopyOriginal (what -Init -ImportBicep passes): when the template is
infra/main.bicep, where the kit generates its own, it is copied first with its modules and parameter files to
infra/original/ (same relative paths); infra/original/ there already stops it.

.PARAMETER Path
The template: a .bicep file (or a compiled ARM .json), or a folder with main.bicep.

.PARAMETER Out
Writes the spec there (for .\infra\azure-setup.ps1 -Init -SpecFile).

.PARAMETER Environment
The environment of a template without parameter files (default prod).

.PARAMETER Prompts
Where the prompts for the missing kinds go. Default: infra/new-kinds.md.

.PARAMETER CopyOriginal
Copies a template at infra/main.bicep (with its modules and parameter files) to infra/original/ first.

.PARAMETER PassThru
Returns the spec instead of the report.

.PARAMETER Help
Shows the usage guide and exits.

.EXAMPLE
.\infra\import-bicep.ps1 -Path infra\main.bicep -Out spec.json

.EXAMPLE
.\infra\azure-setup.ps1 -Init -ImportBicep infra\main.bicep

.LINK
infra/LAZYBICEP.md
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$Path,
    [string]$Out,
    [string]$Environment,
    [string]$Prompts,
    [switch]$CopyOriginal,
    [switch]$PassThru,
    [Alias('h')]
    [switch]$Help
)
$ErrorActionPreference = 'Stop'
$infra = $PSScriptRoot
$utf8 = New-Object Text.UTF8Encoding $false

function Show-Usage {
    Write-Host ''
    Write-Host '  LazyBicep  -  import-bicep.ps1: a map from an existing Bicep template (offline)' -ForegroundColor Cyan
    Write-Host ''
    Write-Host '  .\infra\import-bicep.ps1 -Path <main.bicep | folder> [-Out spec.json] [-Environment <env>]' -ForegroundColor Green
    Write-Host '    Compiles the template, evaluates it per environment (its parameter files), and suggests' -ForegroundColor DarkGray
    Write-Host '    the map: kinds, connections, each environment''s names. No Azure or GitHub call.' -ForegroundColor DarkGray
    Write-Host '  .\infra\azure-setup.ps1 -Init -ImportBicep <main.bicep | folder> [-Out spec.json]' -ForegroundColor Green
    Write-Host '    The same, then the map and every environment''s answers (-Out: only the spec).' -ForegroundColor DarkGray
    Write-Host ''
}
if ($Help -or -not $Path) { Show-Usage; if ($Help) { exit 0 }; Write-Host '  ERROR: -Path is required.' -ForegroundColor Red; exit 1 }

$naming = Get-Content (Join-Path $infra 'naming.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$envNames = [ordered]@{}
foreach ($p in $naming.environments.PSObject.Properties) { $envNames[$p.Name] = [string]$p.Value }
$notes = New-Object Collections.ArrayList
function Add-Note([string]$Text) { if ($notes -notcontains $Text) { [void]$notes.Add($Text) } }

# --- the template and its parameter files -------------------------------------------------------------------

function Get-BicepExe {
    $c = @(Get-Command bicep -CommandType Application -ErrorAction SilentlyContinue) | Select-Object -First 1
    if ($c) { return [string]$c.Source }
    $p = Join-Path $HOME '.azure\bin\bicep.exe'
    if (Test-Path $p) { return $p }
    return ''
}
# The local modules a .bicep file uses (module x './y.bicep'), registry modules left out.
function Get-ModuleFiles([string]$File) {
    $dir = Split-Path $File -Parent
    $text = [IO.File]::ReadAllText($File)
    return @([regex]::Matches($text, "(?m)^\s*module\s+\S+\s+'([^']+)'") | ForEach-Object { $_.Groups[1].Value } |
            Where-Object { $_ -notmatch '^(br|ts)[:/]' } | ForEach-Object { [IO.Path]::GetFullPath((Join-Path $dir $_)) } | Where-Object { Test-Path $_ })
}
$full = [IO.Path]::GetFullPath($(if ([IO.Path]::IsPathRooted($Path)) { $Path } else { Join-Path (Get-Location).Path $Path }))
if (Test-Path $full -PathType Container) {
    $main = Join-Path $full 'main.bicep'
    if (-not (Test-Path $main)) {
        $all = @(Get-ChildItem $full -Filter '*.bicep' | ForEach-Object { $_.FullName })
        $used = @($all | ForEach-Object { Get-ModuleFiles $_ })
        $tops = @($all | Where-Object { $used -notcontains $_ })
        if ($tops.Count -ne 1) { throw "$Path has no main.bicep and $($tops.Count) templates no other one uses ($((@($tops | ForEach-Object { Split-Path $_ -Leaf })) -join ', ')): give the file." }
        $main = $tops[0]
    }
    $full = $main
}
if (-not (Test-Path $full -PathType Leaf)) { throw "No template $Path." }
$templateDir = Split-Path $full -Parent
$isArm = $full -match '\.json$'
$bicep = Get-BicepExe
if (-not $isArm -and -not $bicep) { throw 'The Bicep CLI is not installed: az bicep install (it goes to %USERPROFILE%\.azure\bin).' }
function Invoke-Bicep([string[]]$Arguments) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { $all = @(& $bicep @Arguments 2>&1) } finally { $ErrorActionPreference = $prev }
    # The JSON is on standard output; warnings and errors on standard error (their paths may have spaces).
    $errs = @($all | Where-Object { $_ -is [Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
    $outs = @($all | Where-Object { $_ -isnot [Management.Automation.ErrorRecord] } | ForEach-Object { [string]$_ })
    if ($LASTEXITCODE -ne 0) { throw "bicep $($Arguments[0]) $(Split-Path $Arguments[1] -Leaf): $((@($errs + $outs | Where-Object { $_ -match 'Error' }) | Select-Object -First 5) -join '; ')" }
    return (($outs -join "`n") | ConvertFrom-Json)
}
if ($isArm) { $template = Get-Content $full -Raw -Encoding UTF8 | ConvertFrom-Json }
else { $template = Invoke-Bicep @('build', $full, '--stdout') }

# The environment a file is for, from its name's parts (main.prod.bicepparam, parameters.test.json, dev.json).
function Get-FileEnvironment([string]$File) {
    $parts = @([IO.Path]::GetFileName($File).ToLower() -split '[._-]')
    foreach ($e in $envNames.Keys) { if ($parts -contains $e -or $parts -contains $envNames[$e].ToLower()) { return $e } }
    return ''
}
$paramFiles = [ordered]@{}   # env -> file
$given = [ordered]@{}        # env -> @{ name -> value }
$subDirs = @('parameters', 'params', 'environments')
# In infra/, environments/ is the kit's answers (never read as parameter files, never written over).
if ($templateDir.TrimEnd('\') -ieq ([IO.Path]::GetFullPath($infra)).TrimEnd('\')) { $subDirs = @('parameters', 'params') }
$dirs = @($templateDir) + @($subDirs | ForEach-Object { Join-Path $templateDir $_ } | Where-Object { Test-Path $_ })
foreach ($d in $dirs) {
    foreach ($f in @(Get-ChildItem $d -File | Where-Object { $_.Extension -in @('.bicepparam', '.json') })) {
        $values = $null
        if ($f.Extension -eq '.bicepparam') {
            $using = [regex]::Match([IO.File]::ReadAllText($f.FullName), "(?m)^\s*using\s+'([^']+)'")
            if (-not $using.Success -or [IO.Path]::GetFullPath((Join-Path $f.DirectoryName $using.Groups[1].Value)) -ne $full) { continue }
            if (-not $bicep) { continue }
            $built = Invoke-Bicep @('build-params', $f.FullName, '--stdout')
            if ($built.parametersJson) { $values = ([string]$built.parametersJson | ConvertFrom-Json).parameters } else { $values = $built.parameters }
        } else {
            $j = $null
            try { $j = Get-Content $f.FullName -Raw -Encoding UTF8 | ConvertFrom-Json } catch { continue }
            if (-not $j -or -not $j.PSObject.Properties['parameters'] -or [string]$j.'$schema' -notmatch 'deploymentParameters') { continue }
            $values = $j.parameters
        }
        $env = Get-FileEnvironment $f.Name
        if (-not $env) { Add-Note "$($f.Name): its name names no environment of infra/naming.json ($((@($envNames.Keys)) -join ', ')): not read"; continue }
        if ($paramFiles.Contains($env)) { Add-Note "$($f.Name): a second parameter file for $env (the first, $(Split-Path $paramFiles[$env] -Leaf), is read)"; continue }
        $paramFiles[$env] = $f.FullName
        $g = @{}
        foreach ($p in @($values.PSObject.Properties)) {
            if ($p.Value.PSObject.Properties['value']) { $g[$p.Name] = $p.Value.value }
            elseif ($p.Value.PSObject.Properties['reference']) { $g[$p.Name] = @{ __unknown = "parameter $($p.Name) (a Key Vault reference)" } }
        }
        $given[$env] = $g
    }
}
$keepOriginal = $CopyOriginal -and $full -ieq [IO.Path]::GetFullPath((Join-Path $infra 'main.bicep'))
if ($keepOriginal -and (Test-Path (Join-Path $infra 'original'))) { throw "infra/original/ is there already: the template infra/main.bicep is copied there before the kit generates its own; move infra/original/ away first (nothing was written)." }
# -Out: the prompts for missing kinds next to the spec (nothing in infra/).
if ($Out -and -not $Prompts) { $Prompts = [IO.Path]::ChangeExtension([IO.Path]::GetFullPath($(if ([IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path (Get-Location).Path $Out })), '.new-kinds.md') }
if (-not $given.Count) {
    $e = $Environment
    if (-not $e) { $e = 'prod' }
    $given[$e] = @{}
    Add-Note "no parameter files for $(Split-Path $full -Leaf): the template's defaults are the answers of $e"
}

# --- the expressions ----------------------------------------------------------------------------------------

$subId = '00000000-0000-0000-0000-000000000000'
function New-Unknown([string]$Why, [string]$Show = '') { if (-not $Show) { $Show = $Why }; return @{ __unknown = $Why; __show = $Show } }
function Test-Unknown($V) { return ($V -is [hashtable] -and $V.ContainsKey('__unknown')) }
function Get-Hash([string]$Text, [int]$Bytes) {
    $md5 = [Security.Cryptography.MD5]::Create()
    return (-join @($md5.ComputeHash([Text.Encoding]::UTF8.GetBytes($Text)) | Select-Object -First $Bytes | ForEach-Object { $_.ToString('x2') }))
}
function Get-SynthGuid([string]$Seed) { return ([guid]::new([byte[]][Security.Cryptography.MD5]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($Seed)))).ToString() }
$script:standins = @{}   # stand-in -> what only Azure knows
# Whether a text holds a stand-in (a part only Azure knows).
function Test-Standin([string]$Text) { foreach ($t in $script:standins.Keys) { if ($Text.Contains($t)) { return $true } }; return $false }
# A text with its stand-ins shown as what they stand for (st{uniqueString(...)}).
function Show-Standins([string]$Text) { foreach ($t in $script:standins.Keys) { $Text = $Text.Replace($t, "{$($script:standins[$t])}") }; return $Text }
# A value as text; what can't be known offline becomes a stand-in (and the value is marked partial).
function ConvertTo-Str($V) {
    if ($null -eq $V) { return '' }
    if (Test-Unknown $V) { $script:partial = $true; $t = 'u' + (Get-Hash $V.__unknown 4); $script:standins[$t] = [string]$V.__show; return $t }
    if ($V -is [string]) { return $V }
    if ($V -is [bool]) { if ($V) { return 'True' } return 'False' }
    if ($V -is [ValueType]) { return [string]$V }
    return (ConvertTo-Json -InputObject $V -Depth 20 -Compress)
}
function Get-Prop($V, [string]$Name) {
    if ($null -eq $V) { return $null }
    if (Test-Unknown $V) { return $V }
    if ($V -is [Collections.IDictionary]) { if ($V.Contains($Name)) { return , $V[$Name] }; foreach ($k in @($V.Keys)) { if ([string]$k -ieq $Name) { return , $V[$k] } }; return $null }
    $p = $V.PSObject.Properties[$Name]
    if ($p) { return , $p.Value }
    return $null
}
function Get-Index($V, $I) {
    if ($null -eq $V -or (Test-Unknown $V)) { return $V }
    if (Test-Unknown $I) { return $I }
    if ($V -is [array]) { $n = [int]$I; if ($n -ge 0 -and $n -lt $V.Count) { return , $V[$n] }; return $null }
    return (Get-Prop $V ([string]$I))
}
function Get-Tokens([string]$T) {
    $toks = New-Object Collections.ArrayList
    $i = 0
    $n = $T.Length
    while ($i -lt $n) {
        $c = $T[$i]
        if ([char]::IsWhiteSpace($c)) { $i++; continue }
        if ($c -eq "'") {
            $sb = New-Object Text.StringBuilder
            $i++
            while ($i -lt $n) {
                if ($T[$i] -eq "'") { if ($i + 1 -lt $n -and $T[$i + 1] -eq "'") { [void]$sb.Append("'"); $i += 2; continue }; break }
                [void]$sb.Append($T[$i]); $i++
            }
            $i++
            [void]$toks.Add(@{ k = 's'; v = $sb.ToString() }); continue
        }
        if ('(),.[]'.Contains([string]$c)) { [void]$toks.Add(@{ k = 'p'; v = [string]$c }); $i++; continue }
        if ($c -match '[0-9]' -or ($c -eq '-' -and $i + 1 -lt $n -and $T[$i + 1] -match '[0-9]')) {
            $j = $i + 1
            while ($j -lt $n -and $T[$j] -match '[0-9.]') { $j++ }
            $num = $T.Substring($i, $j - $i)
            if ($num.Contains('.')) { [void]$toks.Add(@{ k = 'n'; v = [double]$num }) } else { [void]$toks.Add(@{ k = 'n'; v = [long]$num }) }
            $i = $j; continue
        }
        if ($c -match '[A-Za-z_$]') {
            $j = $i + 1
            while ($j -lt $n -and $T[$j] -match '[A-Za-z0-9_$]') { $j++ }
            [void]$toks.Add(@{ k = 'i'; v = $T.Substring($i, $j - $i) }); $i = $j; continue
        }
        throw "an expression this import can't read: [$T]"
    }
    return , $toks
}
function Invoke-Expr($Ctx, [string]$Text) {
    $keepTk = $script:tk; $keepTp = $script:tp
    $script:tk = Get-Tokens $Text
    $script:tp = 0
    try { $v = Read-Expr $Ctx } finally { $script:tk = $keepTk; $script:tp = $keepTp }
    return , $v
}
function Read-Expr($Ctx) {
    $t = $script:tk[$script:tp]
    $script:tp++
    $v = $null
    if ($t.k -eq 's' -or $t.k -eq 'n') { $v = $t.v }
    elseif ($t.k -eq 'i') {
        $next = $null
        if ($script:tp -lt $script:tk.Count) { $next = $script:tk[$script:tp] }
        if ($next -and $next.k -eq 'p' -and $next.v -eq '(') {
            $script:tp++
            $a = New-Object Collections.ArrayList
            if (-not ($script:tk[$script:tp].k -eq 'p' -and $script:tk[$script:tp].v -eq ')')) {
                while ($true) {
                    [void]$a.Add((Read-Expr $Ctx))
                    $sep = $script:tk[$script:tp]
                    $script:tp++
                    if ($sep.v -eq ')') { break }
                }
            } else { $script:tp++ }
            $v = Invoke-Func $Ctx ([string]$t.v) @($a)
        } else {
            switch ([string]$t.v) { 'true' { $v = $true } 'false' { $v = $false } default { $v = $null } }
        }
    }
    while ($script:tp -lt $script:tk.Count) {
        $p = $script:tk[$script:tp]
        if ($p.k -eq 'p' -and $p.v -eq '.') { $script:tp++; $name = [string]$script:tk[$script:tp].v; $script:tp++; $v = Get-Prop $v $name }
        elseif ($p.k -eq 'p' -and $p.v -eq '[') { $script:tp++; $idx = Read-Expr $Ctx; $script:tp++; $v = Get-Index $v $idx }
        else { break }
    }
    return , $v
}
# A template value: an expression string ([...]), a literal, or an object / array of them.
function Get-Value($Ctx, $Node) {
    if ($null -eq $Node) { return $null }
    if ($Node -is [string]) {
        if ($Node.StartsWith('[[')) { return $Node.Substring(1) }
        if ($Node.StartsWith('[') -and $Node.EndsWith(']')) { return (Invoke-Expr $Ctx $Node.Substring(1, $Node.Length - 2)) }
        return $Node
    }
    if ($Node -is [array]) { $r = @(foreach ($x in $Node) { , (Get-Value $Ctx $x) }); return , $r }
    if ($Node -is [Management.Automation.PSCustomObject]) {
        $o = [ordered]@{}
        foreach ($p in $Node.PSObject.Properties) {
            if ($p.Name -eq 'copy' -and $p.Value -is [array]) {
                # A property loop: each entry makes an array property.
                foreach ($c in $p.Value) {
                    $count = Get-Value $Ctx $c.count
                    if (Test-Unknown $count) { $count = 1 }
                    $items = @(for ($i = 0; $i -lt [int]$count; $i++) { $c2 = New-CopyCtx $Ctx ([string]$c.name) $i; , (Get-Value $c2 $c.input) })
                    $o[[string]$c.name] = $items
                }
                continue
            }
            $name = $p.Name
            if ($name.StartsWith('[') -and $name.EndsWith(']')) { $name = ConvertTo-Str (Invoke-Expr $Ctx $name.Substring(1, $name.Length - 2)) }
            $o[$name] = Get-Value $Ctx $p.Value
        }
        return , $o
    }
    return $Node
}
function New-CopyCtx($Ctx, [string]$Name, [int]$Index) {
    $c = $Ctx.PSObject.Copy()
    $c.Copy = $Ctx.Copy.Clone()
    $c.Copy[$Name] = $Index
    $c.Copy[''] = $Index
    return $c
}
function Get-ResourceIdText([string]$Sub, [string]$Group, [string]$Type, [string[]]$Names) {
    $parts = @($Type.Split('/'))
    if ($Type -ieq 'Microsoft.Resources/resourceGroups') { return "/subscriptions/$Sub/resourceGroups/$($Names[0])" }
    $id = "/subscriptions/$Sub/resourceGroups/$Group/providers/$($parts[0])"
    for ($i = 1; $i -lt $parts.Count; $i++) { $nm = ''; if ($i - 1 -lt $Names.Count) { $nm = $Names[$i - 1] }; $id += "/$($parts[$i])/$nm" }
    return $id
}
function Get-RoleNames {
    $r = @{}
    $roles = Get-Content (Join-Path $infra 'catalog\roles.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($p in $roles.PSObject.Properties) { if ($p.Name -notlike '$*') { $r[([string]$p.Value).ToLower()] = $p.Name } }
    return $r
}
$roleNames = Get-RoleNames
$envSuffixes = [ordered]@{ storage = 'core.windows.net'; sqlServerHostname = '.database.windows.net'; keyvaultDns = '.vault.azure.net'; acrLoginServer = '.azurecr.io'; azureFrontDoorEndpointSuffix = 'azurefd.net' }
function Invoke-Func($Ctx, [string]$Name, $A) {
    $A = @($A)
    $n = $Name.ToLower()
    $str = { param($i) ConvertTo-Str $A[$i] }
    switch ($n) {
        'parameters' { return , (Get-Parameter $Ctx ([string]$A[0])) }
        'variables' { return , (Get-Variable2 $Ctx ([string]$A[0])) }
        'format' {
            $f = & $str 0
            $vals = @($A | Select-Object -Skip 1 | ForEach-Object { ConvertTo-Str $_ })
            return ([regex]::Replace($f, '\{(\d+)(:[^}]*)?\}', { param($m) $i = [int]$m.Groups[1].Value; if ($i -lt $vals.Count) { $vals[$i] } else { '' } }))
        }
        'concat' {
            if ($A.Count -and $A[0] -is [array]) { $r = @(); foreach ($x in $A) { if ($x -is [array]) { $r += $x } elseif (Test-Unknown $x) { } else { $r += , $x } }; return , $r }
            return (-join @($A | ForEach-Object { ConvertTo-Str $_ }))
        }
        'tolower' { return (& $str 0).ToLowerInvariant() }
        'toupper' { return (& $str 0).ToUpperInvariant() }
        'trim' { return (& $str 0).Trim() }
        'replace' { return (& $str 0).Replace((& $str 1), (& $str 2)) }
        'take' { if ($A[0] -is [array]) { return , @($A[0] | Select-Object -First ([int]$A[1])) }; $s = & $str 0; return $s.Substring(0, [Math]::Min($s.Length, [int]$A[1])) }
        'skip' { if ($A[0] -is [array]) { return , @($A[0] | Select-Object -Skip ([int]$A[1])) }; $s = & $str 0; return $s.Substring([Math]::Min($s.Length, [int]$A[1])) }
        'substring' { $s = & $str 0; $st = [int]$A[1]; if ($A.Count -gt 2) { return $s.Substring($st, [Math]::Min([int]$A[2], $s.Length - $st)) }; return $s.Substring($st) }
        'length' { if ($A[0] -is [array]) { return $A[0].Count }; if ($A[0] -is [Collections.IDictionary]) { return $A[0].Count }; return (& $str 0).Length }
        'first' { if ($A[0] -is [array]) { if ($A[0].Count) { return , $A[0][0] }; return $null }; $s = & $str 0; if ($s) { return $s.Substring(0, 1) }; return '' }
        'last' { if ($A[0] -is [array]) { if ($A[0].Count) { return , $A[0][-1] }; return $null }; $s = & $str 0; if ($s) { return $s.Substring($s.Length - 1) }; return '' }
        'split' { return , @((& $str 0).Split([string[]]@(& $str 1), [StringSplitOptions]::None)) }
        'join' { return (@($A[0] | ForEach-Object { ConvertTo-Str $_ }) -join (& $str 1)) }
        'string' { return (& $str 0) }
        'int' { if (Test-Unknown $A[0]) { return $A[0] }; return [long]$A[0] }
        'bool' { if (Test-Unknown $A[0]) { return $A[0] }; return [bool]::Parse([string]$A[0]) }
        'json' { if (Test-Unknown $A[0]) { return $A[0] }; return , ([string]$A[0] | ConvertFrom-Json) }
        'array' { if ($A[0] -is [array]) { return , $A[0] }; return , @($A[0]) }
        'createarray' { return , @($A) }
        'createobject' { $o = [ordered]@{}; for ($i = 0; $i + 1 -lt $A.Count; $i += 2) { $o[(ConvertTo-Str $A[$i])] = $A[$i + 1] }; return , $o }
        'union' {
            if ($A.Count -and $A[0] -is [array]) { $r = @(); foreach ($x in $A) { foreach ($y in @($x)) { if ($r -notcontains $y) { $r += , $y } } }; return , $r }
            $o = [ordered]@{}; foreach ($x in $A) { if ($x -is [Collections.IDictionary]) { foreach ($k in $x.Keys) { $o[$k] = $x[$k] } } elseif ($x -and -not (Test-Unknown $x)) { foreach ($p in $x.PSObject.Properties) { $o[$p.Name] = $p.Value } } }; return , $o
        }
        'coalesce' { foreach ($x in $A) { if ($null -ne $x) { return , $x } }; return $null }
        'empty' { if (Test-Unknown $A[0]) { return $A[0] }; return (-not $A[0] -or ($A[0] -is [array] -and -not $A[0].Count)) }
        'contains' {
            if ((Test-Unknown $A[0]) -or (Test-Unknown $A[1])) { return (New-Unknown 'contains') }
            if ($A[0] -is [array]) { return ($A[0] -contains $A[1]) }
            if ($A[0] -is [Collections.IDictionary]) { return $A[0].Contains([string]$A[1]) }
            return ((& $str 0).IndexOf((& $str 1), [StringComparison]::OrdinalIgnoreCase) -ge 0)
        }
        'startswith' { return (& $str 0).StartsWith((& $str 1), [StringComparison]::OrdinalIgnoreCase) }
        'endswith' { return (& $str 0).EndsWith((& $str 1), [StringComparison]::OrdinalIgnoreCase) }
        'indexof' { return (& $str 0).IndexOf((& $str 1), [StringComparison]::OrdinalIgnoreCase) }
        'padleft' { $c = ' '; if ($A.Count -gt 2) { $c = & $str 2 }; return (& $str 0).PadLeft([int]$A[1], $c[0]) }
        'equals' { if ((Test-Unknown $A[0]) -or (Test-Unknown $A[1])) { return (New-Unknown 'equals') }; return ((ConvertTo-Str $A[0]) -ceq (ConvertTo-Str $A[1])) }
        'not' { if (Test-Unknown $A[0]) { return $A[0] }; return (-not $A[0]) }
        'and' { if (@($A | Where-Object { Test-Unknown $_ }).Count) { return (New-Unknown 'and') }; return (-not @($A | Where-Object { -not $_ }).Count) }
        'or' { if (@($A | Where-Object { $_ -eq $true }).Count) { return $true }; if (@($A | Where-Object { Test-Unknown $_ }).Count) { return (New-Unknown 'or') }; return $false }
        'if' { if (Test-Unknown $A[0]) { return (New-Unknown 'if') }; if ($A[0]) { return , $A[1] }; return , $A[2] }
        { @('greater', 'less', 'greaterorequals', 'lessorequals') -contains $_ } {
            if ((Test-Unknown $A[0]) -or (Test-Unknown $A[1])) { return (New-Unknown $n) }
            switch ($n) { 'greater' { return ($A[0] -gt $A[1]) } 'less' { return ($A[0] -lt $A[1]) } 'greaterorequals' { return ($A[0] -ge $A[1]) } default { return ($A[0] -le $A[1]) } }
        }
        { @('add', 'sub', 'mul', 'div', 'mod', 'min', 'max') -contains $_ } {
            if (@($A | Where-Object { Test-Unknown $_ }).Count) { return (New-Unknown $n) }
            switch ($n) { 'add' { return ($A[0] + $A[1]) } 'sub' { return ($A[0] - $A[1]) } 'mul' { return ($A[0] * $A[1]) } 'div' { return [long][Math]::Floor($A[0] / $A[1]) } 'mod' { return ($A[0] % $A[1]) } 'min' { return (@($A | ForEach-Object { $_ }) | Measure-Object -Minimum).Minimum } default { return (@($A | ForEach-Object { $_ }) | Measure-Object -Maximum).Maximum } }
        }
        'range' { return , @(for ($i = 0; $i -lt [int]$A[1]; $i++) { [long]$A[0] + $i }) }
        'items' { if (Test-Unknown $A[0]) { return , @() }; $r = @(); foreach ($k in @(if ($A[0] -is [Collections.IDictionary]) { $A[0].Keys } else { $A[0].PSObject.Properties.Name })) { $r += , ([ordered]@{ key = $k; value = (Get-Prop $A[0] $k) }) }; return , $r }
        'objectkeys' { if ($A[0] -is [Collections.IDictionary]) { return , @($A[0].Keys) }; return , @($A[0].PSObject.Properties.Name) }
        'tryget' { $v = $A[0]; for ($i = 1; $i -lt $A.Count; $i++) { $v = Get-Index $v $A[$i] }; return , $v }
        'copyindex' {
            if ($A.Count -and $A[0] -is [string]) { $o = 0; if ($A.Count -gt 1) { $o = [int]$A[1] }; return ([int]$Ctx.Copy[$A[0]] + $o) }
            $o = 0; if ($A.Count) { $o = [int]$A[0] }; return ([int]$Ctx.Copy[''] + $o)
        }
        'resourcegroup' { $loc = $Ctx.RgLocation; if (-not $loc) { $loc = New-Unknown "the region of resource group $($Ctx.Rg)" }; return , ([ordered]@{ name = $Ctx.Rg; location = $loc; id = "/subscriptions/$($Ctx.Sub)/resourceGroups/$($Ctx.Rg)" }) }
        'subscription' { return , ([ordered]@{ subscriptionId = $Ctx.Sub; id = "/subscriptions/$($Ctx.Sub)"; tenantId = (New-Unknown 'the tenant'); displayName = (New-Unknown 'the subscription') }) }
        'tenant' { return , ([ordered]@{ tenantId = (New-Unknown 'the tenant') }) }
        'environment' { return , ([ordered]@{ name = 'AzureCloud'; suffixes = $envSuffixes; authentication = [ordered]@{ loginEndpoint = 'https://login.microsoftonline.com/' }; resourceManager = 'https://management.azure.com/' }) }
        'deployment' { return , ([ordered]@{ name = 'lazybicep-import'; location = (New-Unknown 'the deployment region') }) }
        'resourceid' {
            $s = @($A | ForEach-Object { ConvertTo-Str $_ })
            $ti = 0
            for ($i = 0; $i -lt $s.Count; $i++) { if ($s[$i] -match '^[A-Za-z0-9.]+/[A-Za-z0-9/]+$' -and $s[$i] -notmatch '^[0-9a-f-]{36}$') { $ti = $i; break } }
            $sub = $Ctx.Sub; $rg = $Ctx.Rg
            if ($ti -eq 1) { $rg = $s[0] } elseif ($ti -eq 2) { $sub = $s[0]; $rg = $s[1] }
            return (Get-ResourceIdText $sub $rg $s[$ti] @($s | Select-Object -Skip ($ti + 1)))
        }
        'subscriptionresourceid' {
            $s = @($A | ForEach-Object { ConvertTo-Str $_ })
            $ti = 0; if ($s[0] -match '^[0-9a-f-]{36}$') { $ti = 1 }
            $parts = @($s[$ti].Split('/')); $names = @($s | Select-Object -Skip ($ti + 1))
            $id = "/subscriptions/$($Ctx.Sub)/providers/$($parts[0])"
            for ($i = 1; $i -lt $parts.Count; $i++) { $id += "/$($parts[$i])/$($names[$i - 1])" }
            return $id
        }
        'tenantresourceid' { $s = @($A | ForEach-Object { ConvertTo-Str $_ }); $parts = @($s[0].Split('/')); $id = "/providers/$($parts[0])"; for ($i = 1; $i -lt $parts.Count; $i++) { $id += "/$($parts[$i])/$($s[$i])" }; return $id }
        'extensionresourceid' { $s = @($A | ForEach-Object { ConvertTo-Str $_ }); $parts = @($s[1].Split('/')); $id = "$($s[0])/providers/$($parts[0])"; for ($i = 1; $i -lt $parts.Count; $i++) { $id += "/$($parts[$i])/$($s[$i + 1])" }; return $id }
        'reference' { return , (Get-Reference $Ctx $A[0] ($A.Count -gt 2 -and [string]$A[2] -ieq 'full')) }
        'resourceinfo' { $r = Find-Rec $Ctx $A[0]; if ($r) { return , ([ordered]@{ id = $r.Id; name = $r.Name; type = $r.Type }) }; return (New-Unknown 'resourceInfo') }
        default {
            # Two calls with other arguments (uniqueString(rg.id) and uniqueString(rg.id, 'logs')) differ.
            $argText = (@($A | ForEach-Object { ConvertTo-Str $_ })) -join ','
            if ($n -like 'list*') { $script:usedKeys = $true }
            return (New-Unknown "$Name($argText)" "$Name(...)")
        }
    }
}

# --- the resources, per environment -------------------------------------------------------------------------

# Store: the environment's resources (Recs, in template order; ById), shared by its modules' contexts.
function New-Ctx($Template, $Given, [string]$Rg, [string]$RgLocation, [string]$Sub, [string]$Path, $Store) {
    return [pscustomobject]@{ Template = $Template; Given = $Given; ParamMemo = @{}; VarMemo = @{}; Rg = $Rg; RgLocation = $RgLocation; Sub = $Sub; Path = $Path; Copy = @{}; Symbols = @{}; Store = $Store }
}
function Get-Parameter($Ctx, [string]$Name) {
    if ($Ctx.ParamMemo.ContainsKey($Name)) { return , $Ctx.ParamMemo[$Name] }
    $def = $null
    if ($Ctx.Template.parameters) { $def = $Ctx.Template.parameters.PSObject.Properties[$Name] }
    $v = $null
    if ($def -and [string]$def.Value.type -match '^secure') { $v = New-Unknown "secure parameter $Name" }
    elseif ($Ctx.Given.ContainsKey($Name)) { $v = $Ctx.Given[$Name] }
    elseif ($def -and $def.Value.PSObject.Properties['defaultValue']) { $v = Get-Value $Ctx $def.Value.defaultValue }
    else { $v = New-Unknown "parameter $Name (no value)" }
    $Ctx.ParamMemo[$Name] = $v
    return , $v
}
function Get-Variable2($Ctx, [string]$Name) {
    if ($Ctx.VarMemo.ContainsKey($Name)) { return , $Ctx.VarMemo[$Name] }
    $vars = $Ctx.Template.variables
    $v = $null
    $loop = $null
    if ($vars -and $vars.PSObject.Properties['copy']) { $loop = @($vars.copy | Where-Object { $_.name -eq $Name }) | Select-Object -First 1 }
    if ($loop) {
        $count = Get-Value $Ctx $loop.count
        if (Test-Unknown $count) { $count = 0 }
        $v = @(for ($i = 0; $i -lt [int]$count; $i++) { $c2 = New-CopyCtx $Ctx $Name $i; , (Get-Value $c2 $loop.input) })
    } elseif ($vars -and $vars.PSObject.Properties[$Name]) { $v = Get-Value $Ctx $vars.$Name }
    else { $v = New-Unknown "variable $Name" }
    $Ctx.VarMemo[$Name] = $v
    return , $v
}
function Find-Rec($Ctx, $Target) {
    if (Test-Unknown $Target) { return $null }
    $t = [string]$Target
    if ($Ctx.Symbols.ContainsKey($t)) { return $Ctx.Symbols[$t] }
    if (-not $t.StartsWith('/')) { $t = "/subscriptions/$($Ctx.Sub)/resourceGroups/$($Ctx.Rg)/providers/$t" }
    $k = $t.ToLower()
    if ($Ctx.Store.ById.ContainsKey($k)) { return $Ctx.Store.ById[$k] }
    return $null
}
function Add-Rec($Ctx, $Def, [string]$Symbol, [string]$Origin, [string]$ParentType, [string]$ParentName) {
    if ($Def.PSObject.Properties['condition']) {
        $c = Get-Value $Ctx $Def.condition
        if ($c -eq $false) { return }
        if (Test-Unknown $c) { Add-Note "$($Def.type) ($Origin): its condition can't be known offline: taken as true" }
    }
    $type = [string]$Def.type
    $script:partial = $false
    $name = ConvertTo-Str (Get-Value $Ctx $Def.name)
    if ($ParentType) { $type = "$ParentType/$type"; $name = "$ParentName/$name" }
    $rg = $Ctx.Rg
    $sub = $Ctx.Sub
    if ($type -ieq 'Microsoft.Resources/deployments') {
        if ($Def.PSObject.Properties['resourceGroup']) { $rg = ConvertTo-Str (Get-Value $Ctx $Def.resourceGroup) }
        if ($Def.PSObject.Properties['subscriptionId']) { $sub = ConvertTo-Str (Get-Value $Ctx $Def.subscriptionId) }
    }
    $id = Get-ResourceIdText $Ctx.Sub $Ctx.Rg $type @($name.Split('/'))
    $rec = [pscustomobject]@{ Type = $type; Name = $name; Id = $id; Rg = $rg; Sub = $sub; Ctx = $Ctx; Def = $Def; Origin = $Origin; Partial = (Test-Standin ($name.Split('/'))[-1]); Existing = [bool]($Def.existing -eq $true); Props = $null; Inner = $null; Runtime = @{} }
    [void]$Ctx.Store.Recs.Add($rec)
    $Ctx.Store.ById[$id.ToLower()] = $rec
    if ($Symbol) { $Ctx.Symbols[$Symbol] = $rec }
    $i = 0
    foreach ($child in @($Def.resources | Where-Object { $_ })) { Expand-Resource $Ctx $child '' "$Origin/$i" $type $name; $i++ }
}
function Expand-Resource($Ctx, $Def, [string]$Symbol, [string]$Origin, [string]$ParentType, [string]$ParentName) {
    if ($Def.PSObject.Properties['copy'] -and $Def.copy.name) {
        $count = Get-Value $Ctx $Def.copy.count
        if (Test-Unknown $count) { Add-Note "$($Def.type) ($Origin): its loop's count can't be known offline: read once"; $count = 1 }
        for ($i = 0; $i -lt [int]$count; $i++) { Add-Rec (New-CopyCtx $Ctx ([string]$Def.copy.name) $i) $Def $Symbol "$Origin#$i" $ParentType $ParentName }
    } else { Add-Rec $Ctx $Def $Symbol $Origin $ParentType $ParentName }
}
function Expand-Template($Ctx) {
    $res = $Ctx.Template.resources
    $list = @()
    if ($res -is [array]) { for ($i = 0; $i -lt $res.Count; $i++) { $list += , @('', $res[$i], "$($Ctx.Path)/$i") } }
    elseif ($res) { foreach ($p in $res.PSObject.Properties) { $list += , @($p.Name, $p.Value, "$($Ctx.Path)/$($p.Name)") } }
    $recs = $Ctx.Store.Recs
    $before = $recs.Count
    foreach ($x in $list) { Expand-Resource $Ctx $x[1] $x[0] $x[2] '' '' }
    # Modules: their own template, with the parameters given here (evaluated here).
    for ($i = $before; $i -lt $recs.Count; $i++) {
        $r = $recs[$i]
        if ($r.Type -ieq 'Microsoft.Resources/deployments' -and -not $r.Existing -and [object]::ReferenceEquals($r.Ctx.Template, $Ctx.Template)) { [void](Get-ModuleCtx $r) }
    }
}
function Get-ModuleCtx($Rec) {
    if ($Rec.Inner) { return $Rec.Inner }
    $p = $Rec.Def.properties
    $g = @{}
    foreach ($q in @($p.parameters.PSObject.Properties)) {
        if ($q.Value.PSObject.Properties['value']) { $g[$q.Name] = Get-Value $Rec.Ctx $q.Value.value }
        else { $g[$q.Name] = New-Unknown "module parameter $($q.Name)" }
    }
    $loc = $Rec.Ctx.RgLocation
    if ($Rec.Rg -ne $Rec.Ctx.Rg) { $loc = $script:rgLocations[$Rec.Rg] }
    $inner = New-Ctx $p.template $g $Rec.Rg $loc $Rec.Sub $Rec.Origin $Rec.Ctx.Store
    $Rec.Inner = $inner
    Expand-Template $inner
    return $inner
}
function Get-Props($Rec) {
    if ($null -ne $Rec.Props) { return , $Rec.Props }
    $Rec.Props = [ordered]@{}   # while it is read (a cycle reads it empty)
    $v = Get-Value $Rec.Ctx $Rec.Def.properties
    if ($v -isnot [Collections.IDictionary]) { $v = [ordered]@{} }
    $Rec.Props = $v
    return , $v
}
function Get-Leaf([string]$Name) { return ($Name.Split('/'))[-1] }
# What reference() gives: the properties as the template sets them, and what Azure would add (host names,
# endpoints, an identity's ids), made up from the names so the apps' settings can be matched.
function Get-Reference($Ctx, $Target, [bool]$Full) {
    $rec = Find-Rec $Ctx $Target
    if (-not $rec) { return (New-Unknown "reference($(ConvertTo-Str $Target))") }
    $key = "$Full"
    if ($rec.Runtime.ContainsKey($key)) { return , $rec.Runtime[$key] }
    $n = Get-Leaf $rec.Name
    $seed = $rec.Id.ToLower()
    $p = [ordered]@{}
    if ($rec.Type -ine 'Microsoft.Resources/deployments') { $props = Get-Props $rec; foreach ($k in $props.Keys) { $p[$k] = $props[$k] } }
    switch ($rec.Type.ToLower()) {
        'microsoft.storage/storageaccounts' { $p.primaryEndpoints = [ordered]@{ blob = "https://$n.blob.core.windows.net/"; queue = "https://$n.queue.core.windows.net/"; table = "https://$n.table.core.windows.net/"; file = "https://$n.file.core.windows.net/"; dfs = "https://$n.dfs.core.windows.net/"; web = "https://$n.z6.web.core.windows.net/" } }
        'microsoft.servicebus/namespaces' { $p.serviceBusEndpoint = "https://$n.servicebus.windows.net:443/" }
        'microsoft.keyvault/vaults' { $p.vaultUri = "https://$n.vault.azure.net/" }
        'microsoft.sql/servers' { $p.fullyQualifiedDomainName = "$n.database.windows.net" }
        'microsoft.insights/components' { $ik = Get-SynthGuid "$seed|ikey"; $p.InstrumentationKey = $ik; $p.ConnectionString = "InstrumentationKey=$ik;IngestionEndpoint=https://westeurope-5.in.applicationinsights.azure.com/" }
        'microsoft.operationalinsights/workspaces' { $p.customerId = Get-SynthGuid "$seed|customer" }
        'microsoft.managedidentity/userassignedidentities' { $p.principalId = Get-SynthGuid "$seed|principal"; $p.clientId = Get-SynthGuid "$seed|client"; $p.tenantId = New-Unknown 'the tenant' }
        'microsoft.web/sites' { $p.defaultHostName = "$n.azurewebsites.net" }
        'microsoft.web/staticsites' { $p.defaultHostname = "$n.azurestaticapps.net" }
        'microsoft.app/managedenvironments' { $p.defaultDomain = "$(Get-Hash $seed 5).westeurope.azurecontainerapps.io" }
        'microsoft.app/containerapps' { $fq = Get-AppFqdn $rec; if ($fq) { $p.latestRevisionFqdn = $fq; if ($p.configuration -and $p.configuration.ingress) { $p.configuration.ingress.fqdn = $fq } } }
        'microsoft.containerregistry/registries' { $p.loginServer = "$n.azurecr.io" }
        'microsoft.appconfiguration/configurationstores' { $p.endpoint = "https://$n.azconfig.io" }
        'microsoft.resources/deployments' { $p.outputs = Get-ModuleOutputs $rec }
    }
    $r = $p
    if ($Full) { $r = [ordered]@{ id = $rec.Id; name = $rec.Name; type = $rec.Type; properties = $p; identity = (Get-Identity $rec) } }
    $rec.Runtime[$key] = $r
    return , $r
}
function Get-AppFqdn($Rec) {
    $props = Get-Props $Rec
    $envId = ConvertTo-Str (Get-Prop $props 'environmentId')
    if (-not $envId) { $envId = ConvertTo-Str (Get-Prop $props 'managedEnvironmentId') }
    $er = Find-Rec $Rec.Ctx $envId
    if (-not $er) { return '' }
    return "$(Get-Leaf $Rec.Name).$(Get-Hash $er.Id.ToLower() 5).westeurope.azurecontainerapps.io"
}
function Get-ModuleOutputs($Rec) {
    $inner = Get-ModuleCtx $Rec
    $o = [ordered]@{}
    if ($inner.Template.outputs) { foreach ($p in $inner.Template.outputs.PSObject.Properties) { $o[$p.Name] = [ordered]@{ value = (Get-Value $inner $p.Value.value) } } }
    return , $o
}
function Get-Identity($Rec) {
    $i = $Rec.Def.identity
    if (-not $i) { return $null }
    $v = Get-Value $Rec.Ctx $i
    $o = [ordered]@{ type = ConvertTo-Str (Get-Prop $v 'type') }
    if ($o.type -match 'SystemAssigned') { $o.principalId = Get-SynthGuid "$($Rec.Id.ToLower())|principal" }
    $ua = Get-Prop $v 'userAssignedIdentities'
    if ($ua -is [Collections.IDictionary] -and $ua.Count) {
        $u = [ordered]@{}
        foreach ($k in $ua.Keys) { $kid = [string]$k; if (-not $kid.StartsWith('/')) { $kid = "/subscriptions/$($Rec.Ctx.Sub)/resourceGroups/$($Rec.Ctx.Rg)/providers/$kid" }; $u[$kid] = [ordered]@{ principalId = (Get-SynthGuid "$($kid.ToLower())|principal"); clientId = (Get-SynthGuid "$($kid.ToLower())|client") } }
        $o.userAssignedIdentities = $u
    }
    return , $o
}

# The resource groups and their regions: a subscription-scope template makes them (Microsoft.Resources/resourceGroups);
# a resource-group template is deployed to one that isn't in it.
function Read-Environment([string]$Env) {
    $store = [pscustomobject]@{ Recs = (New-Object Collections.ArrayList); ById = @{} }
    $script:rgLocations = @{}
    $rg = "rg-$Env"
    $root = New-Ctx $template $given[$Env] $rg '' $subId '' $store
    # Resource groups first (their names and regions are what the modules deploy to).
    $res = @()
    if ($template.resources -is [array]) { $res = $template.resources } elseif ($template.resources) { $res = @($template.resources.PSObject.Properties | ForEach-Object { $_.Value }) }
    foreach ($r in $res) {
        if ([string]$r.type -ieq 'Microsoft.Resources/resourceGroups') {
            $script:partial = $false
            $n = ConvertTo-Str (Get-Value $root $r.name)
            $script:partial = $false
            $l = ConvertTo-Str (Get-Value $root $r.location)
            if (-not $script:partial) { $script:rgLocations[$n] = $l }
        }
    }
    Expand-Template $root
    return [pscustomobject]@{ Env = $Env; Recs = $store.Recs; ById = $store.ById; RgLocations = $script:rgLocations; PlaceholderRg = $rg }
}

# --- the snapshot import.ps1 reads (the az answers, made from the template) ------------------------------------

# A copy without values that look like secrets (by their name or their look): '<not kept>'.
function Get-Scrubbed($V, [string]$Name = '') {
    $secretName = '(?i)(password|passwd|secret|connection[-_ ]?string|access[-_ ]?key|api[-_ ]?key|account[-_ ]?key|token|sas)'
    if ($V -is [string]) {
        if (($Name -match $secretName -and $V) -or $V -match '(?i)(accountkey|sharedaccesskey|password|pwd)\s*=') { return '<not kept>' }
        return $V
    }
    if ($V -is [Collections.IDictionary]) { $o = [ordered]@{}; foreach ($k in @($V.Keys)) { $o[[string]$k] = Get-Scrubbed $V[$k] ([string]$k) }; return , $o }
    if ($V -is [array]) { $r = @(foreach ($x in $V) { , (Get-Scrubbed $x $Name) }); return , $r }
    if ($V -is [Management.Automation.PSCustomObject]) { $o = [ordered]@{}; foreach ($p in $V.PSObject.Properties) { $o[$p.Name] = Get-Scrubbed $p.Value $p.Name }; return , $o }
    return $V
}
$skipTypes = @('microsoft.resources/deployments', 'microsoft.resources/resourcegroups', 'microsoft.authorization/roleassignments', 'microsoft.insights/diagnosticsettings', 'microsoft.authorization/locks')
function Get-Str($V) { $script:partial = $false; return (ConvertTo-Str $V) }
function New-Snapshot($E) {
    $calls = [ordered]@{}
    $calls['account show'] = [ordered]@{ id = $subId; name = 'Bicep template'; tenantId = ''; user = [ordered]@{ name = 'import-bicep' } }
    $byType = { param($t) @($E.Recs | Where-Object { $_.Type -ieq $t -and -not $_.Existing }) }
    $children = { param($rec, $t) $prefix = "$($rec.Name)/"; @($E.Recs | Where-Object { $_.Type -ieq "$($rec.Type)/$t" -and $_.Name.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -and -not $_.Existing }) }
    $items = @($E.Recs | Where-Object { -not $_.Existing -and $_.Type.Split('/').Count -eq 2 -and $skipTypes -notcontains $_.Type.ToLower() -and -not $_.Def.scope })
    foreach ($x in @($E.Recs | Where-Object { $_.Existing -and $_.Type.Split('/').Count -eq 2 -and $skipTypes -notcontains $_.Type.ToLower() })) { Add-Note "$($x.Name) ($($x.Type)): an existing resource the template uses, not one it makes: not imported (add it with -AddResource -Import, or by hand)" }
    $groups = @($items | ForEach-Object { $_.Rg } | Select-Object -Unique)
    foreach ($g in $groups) {
        $calls["resource list -g $g"] = @($items | Where-Object { $_.Rg -eq $g } | ForEach-Object {
                $sku = Get-Value $_.Ctx $_.Def.sku
                [ordered]@{ id = $_.Id; name = $_.Name; type = $_.Type; location = (Get-Str (Get-Value $_.Ctx $_.Def.location)); kind = (Get-Str (Get-Value $_.Ctx $_.Def.kind)); sku = [ordered]@{ name = (Get-Str (Get-Prop $sku 'name')); tier = (Get-Str (Get-Prop $sku 'tier')) } }
            })
        $calls["group show -n $g"] = [ordered]@{ name = $g; location = [string]$E.RgLocations[$g] }
    }
    foreach ($it in $items) {
        $g = $it.Rg; $n = $it.Name; $t = $it.Type.ToLower()
        $props = Get-Props $it
        $calls["resource show --ids $($it.Id)"] = [ordered]@{ id = $it.Id; name = $n; type = $it.Type; properties = (Get-Scrubbed (Get-Reference $it.Ctx $it.Id $false)) }
        switch ($t) {
            'microsoft.containerregistry/registries' { $calls["acr show -g $g -n $n"] = [ordered]@{ sku = (Get-Value $it.Ctx $it.Def.sku); loginServer = "$n.azurecr.io"; adminUserEnabled = (Get-Prop $props 'adminUserEnabled'); anonymousPullEnabled = (Get-Prop $props 'anonymousPullEnabled'); publicNetworkAccess = (Get-Prop $props 'publicNetworkAccess') } }
            'microsoft.app/managedenvironments' {
                $calls["containerapp env show -g $g -n $n"] = [ordered]@{ properties = (Get-Reference $it.Ctx $it.Id $false) }
                $calls["monitor diagnostic-settings list --resource $($it.Id)"] = @($E.Recs | Where-Object { $_.Type -ieq 'Microsoft.Insights/diagnosticSettings' -and (Get-Str (Get-Value $_.Ctx $_.Def.scope)) -match [regex]::Escape((Get-Leaf $n)) + '$' } | ForEach-Object { [ordered]@{ workspaceId = (Get-Str (Get-Prop (Get-Props $_) 'workspaceId')) } })
            }
            'microsoft.app/containerapps' {
                $calls["containerapp show -g $g -n $n"] = [ordered]@{ identity = (Get-Identity $it); properties = (Get-Reference $it.Ctx $it.Id $false) }
                $auth = @(& $children $it 'authConfigs') | Select-Object -First 1
                $calls["containerapp auth show -g $g -n $n"] = $(if ($auth) { [ordered]@{ properties = (Get-Props $auth) } } else { $null })
            }
            'microsoft.storage/storageaccounts' { $calls["storage queue list --account-name $n --auth-mode login"] = @(@($E.Recs | Where-Object { $_.Type -ieq 'Microsoft.Storage/storageAccounts/queueServices/queues' -and $_.Name.StartsWith("$n/", [StringComparison]::OrdinalIgnoreCase) }) | ForEach-Object { [ordered]@{ name = (Get-Leaf $_.Name) } }) }
            'microsoft.sql/servers' { $calls["sql db list -g $g -s $n"] = @(& $children $it 'databases' | ForEach-Object { $sku = Get-Value $_.Ctx $_.Def.sku; [ordered]@{ name = (Get-Leaf $_.Name); currentServiceObjectiveName = (Get-Str (Get-Prop $sku 'name')) } }) }
            'microsoft.servicebus/namespaces' {
                $calls["servicebus queue list -g $g --namespace-name $n"] = @(& $children $it 'queues' | ForEach-Object { [ordered]@{ name = (Get-Leaf $_.Name) } })
                $calls["servicebus topic list -g $g --namespace-name $n"] = @(& $children $it 'topics' | ForEach-Object { [ordered]@{ name = (Get-Leaf $_.Name) } })
            }
            'microsoft.cdn/profiles' {
                $ogs = @(& $children $it 'originGroups')
                $calls["afd origin-group list -g $g --profile-name $n"] = @($ogs | ForEach-Object { [ordered]@{ name = (Get-Leaf $_.Name) } })
                foreach ($og in $ogs) { $calls["afd origin list -g $g --profile-name $n --origin-group-name $(Get-Leaf $og.Name)"] = @(& $children $og 'origins' | ForEach-Object { [ordered]@{ hostName = (Get-Str (Get-Prop (Get-Props $_) 'hostName')) } }) }
                $eps = @(& $children $it 'afdEndpoints')
                $calls["afd endpoint list -g $g --profile-name $n"] = @($eps | ForEach-Object { [ordered]@{ name = (Get-Leaf $_.Name) } })
                foreach ($ep in $eps) { $calls["afd route list -g $g --profile-name $n --endpoint-name $(Get-Leaf $ep.Name)"] = @(& $children $ep 'routes' | ForEach-Object { [ordered]@{ cacheConfiguration = (Get-Prop (Get-Props $_) 'cacheConfiguration') } }) }
            }
            'microsoft.web/staticsites' { $calls["staticwebapp show -g $g -n $n"] = [ordered]@{ buildProperties = (Get-Prop $props 'buildProperties'); repositoryUrl = (Get-Str (Get-Prop $props 'repositoryUrl')); branch = (Get-Str (Get-Prop $props 'branch')); defaultHostname = "$n.azurestaticapps.net" } }
            'microsoft.web/sites' {
                $kind = Get-Str (Get-Value $it.Ctx $it.Def.kind)
                $calls["webapp show -g $g -n $n"] = [ordered]@{ name = $n; kind = $kind; defaultHostName = "$n.azurewebsites.net"; serverFarmId = (Get-Str (Get-Prop $props 'serverFarmId')); identity = (Get-Identity $it) }
                $cfg = [ordered]@{}
                $sc = Get-Prop $props 'siteConfig'
                if ($sc -is [Collections.IDictionary]) { foreach ($k in $sc.Keys) { $cfg[$k] = $sc[$k] } }
                $web = @(& $children $it 'config' | Where-Object { (Get-Leaf $_.Name) -eq 'web' }) | Select-Object -First 1
                if ($web) { $wp = Get-Props $web; foreach ($k in $wp.Keys) { $cfg[$k] = $wp[$k] } }
                $calls["webapp config show -g $g -n $n"] = $cfg
                $calls["functionapp show -g $g -n $n"] = [ordered]@{ functionAppConfig = (Get-Prop $props 'functionAppConfig') }
                $settings = @()
                foreach ($s in (Get-Prop $cfg 'appSettings')) { if ($s) { $settings += , ([ordered]@{ name = (Get-Str (Get-Prop $s 'name')); value = (Get-Str (Get-Prop $s 'value')) }) } }
                $as = @(& $children $it 'config' | Where-Object { (Get-Leaf $_.Name) -eq 'appsettings' }) | Select-Object -First 1
                if ($as) { $ap = Get-Props $as; foreach ($k in $ap.Keys) { $settings += , ([ordered]@{ name = [string]$k; value = (Get-Str $ap[$k]) }) } }
                $calls["webapp config appsettings list -g $g -n $n"] = $settings
                $cs = @()
                foreach ($s in (Get-Prop $cfg 'connectionStrings')) { if ($s) { $cs += , ([ordered]@{ name = (Get-Str (Get-Prop $s 'name')); value = (Get-Str (Get-Prop $s 'connectionString')) }) } }
                $csr = @(& $children $it 'config' | Where-Object { (Get-Leaf $_.Name) -eq 'connectionstrings' }) | Select-Object -First 1
                if ($csr) { $cp = Get-Props $csr; foreach ($k in $cp.Keys) { $cs += , ([ordered]@{ name = [string]$k; value = (Get-Str (Get-Prop $cp[$k] 'value')) }) } }
                $calls["webapp config connection-string list -g $g -n $n"] = $cs
                foreach ($s in @($settings + $cs)) {
                    if ([string]$s.value -match '@Microsoft\.KeyVault\(') { Add-Note "$n`: setting $($s.name) is a Key Vault reference: put its secret into the vault's secrets in the map (by hand, names only)" }
                }
            }
        }
    }
    # Role assignments: the principal (an identity's or an app's), the scope, the role by its id (catalog/roles.json).
    $assign = @()
    foreach ($ra in @($E.Recs | Where-Object { $_.Type -ieq 'Microsoft.Authorization/roleAssignments' })) {
        $p = Get-Props $ra
        $role = ((Get-Str (Get-Prop $p 'roleDefinitionId')).Split('/'))[-1].ToLower()
        $principal = Get-Str (Get-Prop $p 'principalId')
        $scope = "/subscriptions/$($ra.Ctx.Sub)/resourceGroups/$($ra.Ctx.Rg)"
        if ($ra.Def.scope) { $scope = Get-Str (Get-Value $ra.Ctx $ra.Def.scope); if (-not $scope.StartsWith('/')) { $scope = "/subscriptions/$($ra.Ctx.Sub)/resourceGroups/$($ra.Ctx.Rg)/providers/$scope" } }
        if (-not $roleNames.ContainsKey($role)) { Add-Note "a role assignment ($role on $(Get-Leaf $scope)) is no role of catalog/roles.json: not imported (add the role by hand)"; continue }
        $assign += , ([ordered]@{ principalId = $principal; scope = $scope; roleDefinitionName = $roleNames[$role] })
    }
    $calls['role assignment list --all'] = $assign
    return [pscustomobject]@{ Calls = $calls; Groups = $groups; Ids = @($items | ForEach-Object { $_.Id }) }
}

# --- per environment, and the spec ------------------------------------------------------------------------------

$order = @($envNames.Keys)
$envs = @($given.Keys | Sort-Object { $order.IndexOf($_) })
$primary = $envs[0]
if ($envs -contains 'prod') { $primary = 'prod' }
$read = [ordered]@{}
foreach ($e in $envs) { $read[$e] = Read-Environment $e }
if ($script:usedKeys) { Add-Note 'the template reads keys or connection strings (list...()): the kit connects the apps by their identities instead (no keys); their settings name the resources, so what they use is still found' }

$Prim = $read[$primary]
$snap = New-Snapshot $Prim
if (-not $snap.Groups.Count) { throw "$(Split-Path $full -Leaf) makes no resource this import can read." }
$snapFile = Join-Path ([IO.Path]::GetTempPath()) "lazybicep-snapshot-$([guid]::NewGuid().ToString('N')).json"
[IO.File]::WriteAllText($snapFile, (ConvertTo-Json -InputObject ([ordered]@{ calls = $snap.Calls }) -Depth 30), $utf8)
$main = @($snap.Groups | Where-Object { $_ -eq $Prim.PlaceholderRg }) | Select-Object -First 1
if (-not $main) { $main = @($Prim.Recs | Where-Object { $snap.Groups -contains $_.Rg } | Group-Object Rg | Sort-Object Count -Descending | ForEach-Object { $_.Name }) | Select-Object -First 1 }
$importArgs = @{ Snapshot = $snapFile; ResourceGroup = @($snap.Groups); Environment = $primary; MainGroup = $main; PassThru = $true; Ids = @($snap.Ids) }
if ($Prompts) { $importArgs.Prompts = $Prompts }
try { $imp = & (Join-Path $infra 'import.ps1') @importArgs } finally { if (-not $env:LAZYBICEP_KEEP_SNAPSHOT) { Remove-Item $snapFile -ErrorAction SilentlyContinue } else { Write-Host $snapFile } }

# Each environment's names: the same template resource (its place in the template) in that environment.
function Find-ByName($E, [string]$Name) {
    return @($E.Recs | Where-Object { -not $_.Existing -and (Get-Leaf $_.Name) -ieq $Name -and $skipTypes -notcontains $_.Type.ToLower() }) | Select-Object -First 1
}
$unresolved = New-Object Collections.ArrayList
$environments = [ordered]@{}
foreach ($e in $envs) {
    $R = $read[$e]
    $a = [ordered]@{}
    $names = [ordered]@{}
    $groupsOut = [ordered]@{}
    foreach ($p in @($imp.environment.names.PSObject.Properties)) {
        if ($p.Name -eq 'resourceGroup' -and [string]$p.Value -eq $Prim.PlaceholderRg) { Add-Note "the template is deployed to a resource group it doesn't name: each environment's group gets the kit's name (infra/naming.json), or answer names.resourceGroup"; continue }
        $src = Find-ByName $Prim ([string]$p.Value)
        if ($p.Name -eq 'resourceGroup') { $src = @($Prim.Recs | Where-Object { $_.Type -ieq 'Microsoft.Resources/resourceGroups' -and $_.Name -ieq [string]$p.Value }) | Select-Object -First 1 }
        if (-not $src) { $names[$p.Name] = [string]$p.Value; continue }
        $mine = @($R.Recs | Where-Object { $_.Origin -eq $src.Origin -and $_.Type -eq $src.Type }) | Select-Object -First 1
        if (-not $mine) { Add-Note "$e has no $($p.Name) (the template's condition leaves it out there): its name is asked, or take it out of the map for $e"; continue }
        if ($mine.Partial) { $names[$p.Name] = ''; [void]$unresolved.Add("${e}: names.$($p.Name) ($(Show-Standins (Get-Leaf $mine.Name)): made with what only Azure knows)"); continue }
        $names[$p.Name] = Get-Leaf $mine.Name
        if ($imp.environment.groups -and $imp.environment.groups.PSObject.Properties[$p.Name] -and $mine.Rg -ne $R.PlaceholderRg) { $groupsOut[$p.Name] = $mine.Rg }
    }
    $a['$schema'] = '../answers.schema.json'
    if ($imp.environment.prefix) { $a.prefix = [string]$imp.environment.prefix }
    $mainRg = $R.PlaceholderRg
    $loc = ''
    if ($R.RgLocations.Count) { $loc = @($R.RgLocations.Values | Where-Object { $_ }) | Select-Object -First 1 }
    if (-not $loc) {
        $loc = @($R.Recs | Where-Object { $_.Def.location -and -not $_.Existing } | ForEach-Object { Get-Str (Get-Value $_.Ctx $_.Def.location) } | Where-Object { $_ -and -not $script:partial -and $_ -ne 'global' } | Group-Object | Sort-Object Count -Descending | ForEach-Object { $_.Name }) | Select-Object -First 1
    }
    if ($loc) { $a.location = ($loc -replace '\s', '').ToLower() }
    else { [void]$unresolved.Add("${e}: location (the template takes the resource group's region)") }
    $swa = @($R.Recs | Where-Object { $_.Type -ieq 'Microsoft.Web/staticSites' -and -not $_.Existing }) | Select-Object -First 1
    if ($swa) { $sl = Get-Str (Get-Value $swa.Ctx $swa.Def.location); if ($sl -and -not $script:partial) { $a.staticLocation = ($sl -replace '\s', '').ToLower() } }
    $a.names = $names
    $a.groups = $groupsOut
    # A Function App's Flex Consumption plan: the map's resource it runs on (the setup knows which).
    $extra = @()
    foreach ($x in @($imp.extraNames)) {
        $src = Find-ByName $Prim ([string]$x.name)
        $mine = $null
        if ($src) { $mine = @($R.Recs | Where-Object { $_.Origin -eq $src.Origin }) | Select-Object -First 1 }
        if ($mine -and -not $mine.Partial) { $extra += , ([ordered]@{ of = [string]$x.of; connection = [string]$x.connection; name = (Get-Leaf $mine.Name) }) }
    }
    if ($extra.Count) { $a.extraNames = $extra }
    # Each resource's SKU here (the map's size answer, when the catalog offers it).
    $sizes = [ordered]@{}
    foreach ($p in @($imp.environment.names.PSObject.Properties)) {
        $src = Find-ByName $Prim ([string]$p.Value)
        if (-not $src) { continue }
        $mine = @($R.Recs | Where-Object { $_.Origin -eq $src.Origin -and $_.Type -eq $src.Type }) | Select-Object -First 1
        if (-not $mine -or -not $mine.Def.sku) { continue }
        $sku = Get-Str (Get-Prop (Get-Value $mine.Ctx $mine.Def.sku) 'name')
        if ($sku -and -not $script:partial) { $sizes[$p.Name] = $sku }
    }
    if ($sizes.Count) { $a.sizes = $sizes }
    $environments[$e] = $a
}

# --- the original template, kept ---------------------------------------------------------------------------

$originalDir = ''
if ($keepOriginal) {
    $originalDir = Join-Path $infra 'original'
    if (Test-Path $originalDir) { throw "infra/original/ is there already: the template infra/main.bicep is copied there before the kit generates its own; move infra/original/ away first (nothing was written)." }
    $files = New-Object Collections.ArrayList
    $queue = New-Object Collections.Queue
    $queue.Enqueue($full)
    while ($queue.Count) {
        $f = $queue.Dequeue()
        if ($files -contains $f) { continue }
        [void]$files.Add($f)
        foreach ($m in @(Get-ModuleFiles $f)) { $queue.Enqueue($m) }
    }
    foreach ($f in @($paramFiles.Values)) { if ($files -notcontains $f) { [void]$files.Add($f) } }
    foreach ($f in $files) {
        if ($f.StartsWith($templateDir + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { $rel = $f.Substring($templateDir.Length).TrimStart('\', '/') }
        else { $rel = Join-Path 'outside' $f.Substring([IO.Path]::GetPathRoot($f).Length) }
        $to = Join-Path $originalDir $rel
        New-Item -ItemType Directory -Force -Path (Split-Path $to -Parent) | Out-Null
        Copy-Item -LiteralPath $f -Destination $to
    }
    Add-Note "infra/main.bicep (the original template, with $($files.Count - 1) module and parameter file(s)) is copied to infra/original/: the kit generates infra/main.bicep from the map; delete infra/original/ once the first start shows no surprises"
    $left = @($paramFiles.Values | Where-Object { (Split-Path $_ -Parent) -eq $templateDir } | ForEach-Object { Split-Path $_ -Leaf })
    if ($left.Count) { Add-Note "$($left -join ', ') in infra/ belong to the original template (copied to infra/original/ too): delete them there, the kit's answers are infra/environments/<env>.json" }
}

if (-not $imp.environment.prefix) {
    foreach ($e in $envs) { [void]$unresolved.Add("${e}: prefix (the names share no prefix)") }
    $imp.project.name = (Split-Path (Split-Path $infra -Parent) -Leaf)
}
# What only Azure knows stays open in the answers until a person puts the real value (-Validate lists it).
foreach ($e in $envs) {
    $open = @($unresolved | Where-Object { $_ -like "${e}: *" } | ForEach-Object { $_.Substring($e.Length + 2) })
    if ($open.Count) { $environments[$e].bicepOpen = $open }
}

$templateRel = $full
$here = (Get-Location).Path
if ($full.StartsWith($here, [StringComparison]::OrdinalIgnoreCase)) { $templateRel = $full.Substring($here.Length).TrimStart('\', '/') }
$kindOfKey = @{}
foreach ($r in @($imp.resources)) { $kindOfKey[[string]$r.key] = [string]$r.kind }
foreach ($r in @($imp.resources | Where-Object { $_.PSObject.Properties['roles'] -and $_.roles })) {
    foreach ($q in @($r.roles.PSObject.Properties)) {
        $bpFile = Join-Path $infra "catalog\$($kindOfKey[$q.Name]).json"
        if (-not (Test-Path $bpFile)) { continue }
        $offered = @((Get-Content $bpFile -Raw -Encoding UTF8 | ConvertFrom-Json).users.roles.options | Where-Object { $_ })
        if (-not $offered.Count) { continue }
        $kept = @()
        foreach ($role in @($q.Value)) {
            if ($offered -contains $role) { $kept += $role; continue }
            $service = (@(([string]$role).Split(' ')) | Select-Object -First 3) -join ' '
            $near = @($offered | Where-Object { $_ -like "$service *" -and $_ -like '*Contributor' }) | Select-Object -First 1
            if ($near) { $kept += $near; Add-Note "$($r.key) has $role on $($q.Name) in the template; the catalog offers $near (the nearest)" }
            else { Add-Note "$($r.key) has $role on $($q.Name) in the template; the catalog offers $($offered -join ', '): add it by hand if it is needed" }
        }
        $r.roles.($q.Name) = @($kept | Select-Object -Unique)
    }
}
foreach ($r in @($imp.resources)) { foreach ($f in @('title', 'azureName')) { if ($r.PSObject.Properties[$f]) { $r.$f = Show-Standins ([string]$r.$f) } }; if ($r.PSObject.Properties['evidence']) { $r.evidence = @($r.evidence | ForEach-Object { Show-Standins ([string]$_) }) } }
$project = $imp.project
$project.description = "$($project.name) on Azure (imported from $templateRel)"
$spec = [ordered]@{
    '$comment' = "Suggested by infra/import-bicep.ps1 from $templateRel. A spec for .\infra\azure-setup.ps1 -Init -SpecFile (infra/LAZYBICEP.md, 'Importing from Bicep'); 'evidence', 'azureName', 'notes', 'missing' and 'bicep' are only for reading."
    project = $project
    resources = @($imp.resources)
    notes = @(@($imp.notes) + @($notes))
    missing = @($imp.missing)
    prompts = $imp.prompts
    environments = $environments
    bicep = [ordered]@{
        template = $templateRel
        parameterFiles = [ordered]@{}
        unresolved = @($unresolved)
        original = $(if ($originalDir) { 'infra/original/' } else { '' })
    }
}
foreach ($k in $paramFiles.Keys) { $spec.bicep.parameterFiles[$k] = (Split-Path $paramFiles[$k] -Leaf) }
$json = ConvertTo-Json -InputObject $spec -Depth 20
if ($Out) { [IO.File]::WriteAllText([IO.Path]::GetFullPath($(if ([IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path $here $Out })), $json, $utf8) }
if ($PassThru) { return ($json | ConvertFrom-Json) }

# --- the report ---------------------------------------------------------------------------------------------

Write-Host ''
Write-Host "  $templateRel   (environments: $((@($envs | ForEach-Object { if ($paramFiles.Contains($_)) { "$_ <- $(Split-Path $paramFiles[$_] -Leaf)" } else { "$_ (defaults)" } })) -join ', '))" -ForegroundColor White
Write-Host ''
Write-Host '  SUGGESTED RESOURCES' -ForegroundColor White
foreach ($r in @($spec.resources)) {
    Write-Host ("    {0,-15} {1,-16} {2}" -f $r.kind, $r.key, $r.azureName) -ForegroundColor Green
    if ($r.uses) { Write-Host "                    uses $(@($r.uses) -join ', ')" -ForegroundColor DarkGray }
}
if (@($spec.missing).Count) {
    Write-Host ''
    Write-Host '  NOT IN THE CATALOG' -ForegroundColor White
    foreach ($m in @($spec.missing)) { Write-Host "    ! $($m.name) ($($m.type)): $(@($m.resources) -join ', ')" -ForegroundColor Yellow }
    if ($spec.prompts) { Write-Host "    A prompt to add each: $($spec.prompts)" -ForegroundColor Yellow }
}
if ($unresolved.Count) {
    Write-Host ''
    Write-Host '  OPEN (only Azure knows them; answer them in infra/environments/<env>.json)' -ForegroundColor White
    foreach ($u in $unresolved) { Write-Host "    ! $u" -ForegroundColor Yellow }
}
if (@($spec.notes).Count) {
    Write-Host ''
    Write-Host '  NOTES' -ForegroundColor White
    foreach ($n in @($spec.notes)) { Write-Host "    ! $n" -ForegroundColor Yellow }
}
Write-Host ''
Write-Host '  NEXT' -ForegroundColor White
Write-Host "    .\infra\azure-setup.ps1 -Init -ImportBicep $templateRel     the map and every environment's answers" -ForegroundColor Green
Write-Host ''
