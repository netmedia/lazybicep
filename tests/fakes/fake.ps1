#Requires -Version 5.1
# LazyBicep tests: the fake az and gh (tests\fakes\az.cmd, gh.cmd). Every call is appended to the file
# $env:LAZYBICEP_FAKE_LOG (one line: the tool and its arguments); the answer is canned: a signed-in account with
# one subscription, an empty subscription (no resource group, no resource, every name free), a GitHub CLI that
# isn't signed in. Nothing here reaches Azure or GitHub.
$tool = $args[0]
$rest = @($args | Select-Object -Skip 1)
$line = "$tool $($rest -join ' ')"
if ($env:LAZYBICEP_FAKE_LOG) { Add-Content -LiteralPath $env:LAZYBICEP_FAKE_LOG -Value $line -Encoding UTF8 }

$sub = '11111111-2222-3333-4444-555555555555'
$tenant = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
$me = '99999999-8888-7777-6666-555555555555'
function Out-Json($Value) { [Console]::Out.WriteLine((ConvertTo-Json -InputObject $Value -Depth 6 -Compress)); exit 0 }
function Fail([string]$Text) { [Console]::Error.WriteLine("ERROR: $Text"); exit 1 }

if ($tool -eq 'gh') {
    if ($env:LAZYBICEP_FAKE_GH -ne 'signedin') { Fail 'not signed in (fake gh)' }
    # Signed in (LAZYBICEP_FAKE_GH=signedin), for Deploy: every branch exists with one commit, a workflow run starts,
    # the runs are the "gh workflow run" lines of the log (id 1000 + the line), and each succeeds unless its workflow
    # is LAZYBICEP_FAKE_FAIL.
    function Arg([string]$Name) { $i = [array]::IndexOf($rest, $Name); if ($i -ge 0 -and $i + 1 -lt $rest.Count) { return [string]$rest[$i + 1] }; return '' }
    function Get-Runs {
        $lines = @(Get-Content -LiteralPath $env:LAZYBICEP_FAKE_LOG -Encoding UTF8)
        for ($n = 0; $n -lt $lines.Count; $n++) {
            if ($lines[$n] -notmatch '^gh workflow run (\S+) ') { continue }
            $wf = $Matches[1]
            $repo = ''; $ref = ''; $nonce = ''
            if ($lines[$n] -match '--repo (\S+)') { $repo = $Matches[1] }
            if ($lines[$n] -match '--ref (\S+)') { $ref = $Matches[1] }
            if ($lines[$n] -match 'nonce=(\w+)') { $nonce = $Matches[1] }
            [pscustomobject]@{ databaseId = 1000 + $n; workflow = $wf; repo = $repo; headBranch = $ref; displayTitle = "Deploy $nonce".Trim() }
        }
    }
    $sub2 = "$($rest[0]) $($rest[1])"
    if ($sub2 -eq 'auth status') { exit 0 }
    if ($rest[0] -eq 'api') {
        $path = [string]$rest[1]
        if ($path -match '^repos/[^/]+/[^/]+/commits/(.+)$') { Out-Json ([ordered]@{ sha = '4f2c1a0d9e8b7c6a5f4e3d2c1b0a998877665544'; commit = @{ message = "Last change on $([uri]::UnescapeDataString($Matches[1]))`n`nits body" } }) }
        if ($path -match '^repos/[^/]+/[^/]+$') { Out-Json ([ordered]@{ full_name = $path.Substring(6); default_branch = 'main' }) }
        Fail "not found (fake gh api $path)"
    }
    if ($sub2 -eq 'workflow run') { exit 0 }
    if ($sub2 -eq 'run list') {
        $wf = Arg '--workflow'; $repo = Arg '--repo'; $branch = Arg '--branch'
        Out-Json @(Get-Runs | Where-Object { $_.workflow -eq $wf -and $_.repo -eq $repo -and (-not $branch -or $_.headBranch -eq $branch) } | Select-Object databaseId, headBranch, displayTitle)
    }
    if ($sub2 -eq 'run watch' -or $sub2 -eq 'run view') {
        $run = @(Get-Runs | Where-Object { [string]$_.databaseId -eq [string]$rest[2] })[0]
        $ok = -not ($run -and $env:LAZYBICEP_FAKE_FAIL -and $run.workflow -eq $env:LAZYBICEP_FAKE_FAIL)
        if ($sub2 -eq 'run watch') { if ($ok) { exit 0 } else { exit 1 } }
        Out-Json ([ordered]@{ conclusion = $(if ($ok) { 'success' } else { 'failure' }); headSha = '4f2c1a0d9e8b7c6a5f4e3d2c1b0a998877665544' })
    }
    Fail "unknown (fake gh $sub2)"
}

$words = @($rest | Where-Object { $_ -notlike '-*' } | Select-Object -First 3)
$cmd = ($words -join ' ')
switch -Regex ($cmd) {
    '^account show' { Out-Json ([ordered]@{ id = $sub; name = 'Contoso Demo'; tenantId = $tenant; state = 'Enabled'; isDefault = $true; user = @{ name = 'dev@contoso.com'; type = 'user' } }) }
    '^account list' { Out-Json @([ordered]@{ id = $sub; name = 'Contoso Demo'; tenantId = $tenant; state = 'Enabled'; isDefault = $true }) }
    '^account get-access-token' { Fail 'no token (fake az)' }
    '^cloud show' { Out-Json 'https://login.microsoftonline.com/' }
    '^group exists' { [Console]::Out.WriteLine('false'); exit 0 }
    '^provider show' { Out-Json 'Registered' }
    '^ad signed-in-user show' { Out-Json ([ordered]@{ id = $me; userPrincipalName = 'dev@contoso.com'; displayName = 'Dev' }) }
    '^acr check-name' { Out-Json ([ordered]@{ nameAvailable = $true }) }
    '^bicep' { exit 0 }
    '^rest' {
        $url = [string]($rest[[array]::IndexOf($rest, '--url') + 1])
        if ($url -match 'checkNameAvailability') { Out-Json ([ordered]@{ nameAvailable = $true; available = $true }) }
        Fail "not found (fake az rest $url)"
    }
}
# Lists are empty, a resource that is shown doesn't exist, anything else answers nothing.
if ($rest -contains 'list' -or $cmd -match '\blist') { Out-Json @() }
if ($cmd -match '\bshow\b|\bshow-deleted\b|\bexists\b') { Fail "not found (fake az $cmd)" }
exit 0
