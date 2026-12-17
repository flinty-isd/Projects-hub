<#
.SYNOPSIS
    Reads and writes the AT Reporting Centre SharePoint lists from CSV files (PnP PowerShell).

.DESCRIPTION
    -Action Export   Lists -> <List>.csv in -Folder (template format). Shows what is live now:
                     existing keys, next free IDs, values to compare against.
    -Action Preview  CSVs in -Folder -> what Import would do, per list and per row: add, update
                     (with the columns that change) or unchanged. Writes nothing.
    -Action Import   Applies the preview: adds new keys, updates changed rows. Never deletes.
                     Unchanged rows are not touched, so re-running is safe.

    Files are matched to lists by name: "<List title>.csv" (as at_csv.py writes them). Rows are
    matched on the dataset key (WeekKey, BlockerID, ...); rows with no key are skipped. Dates
    must be YYYY-MM-DD (run at_csv.py normalise first). Dates are written as midday UTC so
    they show as the same day in any UK or European site time zone.

    The column definitions come from ../references/schema.json. List columns are matched by
    display name or internal name, so lists created another way still work; a column the list
    lacks is reported and skipped, not created (use the Reporting Centre's "Create or repair
    lists", or provisioning/Provision-ATReportingCentre.ps1, to add it).

    Results are also written as JSON to -ResultPath (default <Folder>/sharepoint-result.json).

.NOTES
    Requires PnP.PowerShell 2.x and Edit rights on the lists. Interactive sign-in needs your
    tenant's PnP app registration (-ClientId).

.EXAMPLE
    ./ATSharePoint.ps1 -SiteUrl https://contoso.sharepoint.com/sites/at -ClientId <id> -Interactive -Action Preview -Folder ./out
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $SiteUrl,
    [Parameter(Mandatory)] [ValidateSet('Export', 'Preview', 'Import')] [string] $Action,
    [Parameter(Mandatory)] [string] $Folder,
    [string[]] $Lists,
    [string] $ResultPath,
    [string] $ClientId,
    [string] $Tenant,
    [string] $Thumbprint,
    [switch] $Interactive,
    [switch] $NoConnect
)

$ErrorActionPreference = 'Stop'
$schema = Get-Content (Join-Path $PSScriptRoot '../references/schema.json') -Raw | ConvertFrom-Json
$datasets = @($schema.datasets | Where-Object { -not $Lists -or $Lists -contains $_.list })
if (-not $ResultPath) { $ResultPath = Join-Path $Folder 'sharepoint-result.json' }
if (-not (Test-Path $Folder)) { New-Item -ItemType Directory -Path $Folder | Out-Null }

$conn = $null
if (-not $NoConnect) {
    $clientArg = if ($ClientId) { @{ ClientId = $ClientId } } else { @{} }
    $conn = if ($Interactive) { Connect-PnPOnline -Url $SiteUrl -Interactive @clientArg -ReturnConnection }
            else { Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -Thumbprint $Thumbprint -ReturnConnection }
}
$c = if ($conn) { @{ Connection = $conn } } else { @{} }

function Get-Norm([string] $s) { ($s -replace '_x0020_', '').ToLower() -replace '[^a-z0-9]', '' }

function Get-FieldMap($ds, $fields) {
    $map = [ordered]@{}; $missing = @(); $used = @{}
    $usable = @($fields | Where-Object { -not $_.Hidden -and (-not $_.ReadOnlyField -or $_.InternalName -eq 'Title') })
    foreach ($f in $ds.fields) {
        $n = Get-Norm $f.name
        $hit = $usable | Where-Object { (Get-Norm $_.Title) -eq $n -and -not $used[$_.InternalName] } | Select-Object -First 1
        if (-not $hit) { $hit = $usable | Where-Object { (Get-Norm $_.InternalName) -eq $n -and -not $used[$_.InternalName] } | Select-Object -First 1 }
        if ($hit) { $map[$f.name] = $hit; $used[$hit.InternalName] = $true } else { $missing += $f.name }
    }
    @{ Map = $map; Missing = $missing }
}

# Item value -> template text (YYYY-MM-DD dates, plain numbers, True/False, names for people).
function ConvertTo-Text($value, [string] $type) {
    if ($null -eq $value) { return '' }
    if ($value -is [datetime]) { return $value.ToLocalTime().ToString('yyyy-MM-dd') }
    if ($value -is [bool]) { return $(if ($value) { 'True' } else { 'False' }) }
    if ($value -is [double] -or $value -is [int] -or $value -is [decimal]) { return ([double]$value).ToString([cultureinfo]::InvariantCulture) }
    if ($value -is [array]) { return (@($value | ForEach-Object { ConvertTo-Text $_ $type }) -join '; ') }
    foreach ($p in 'LookupValue', 'Email', 'Url', 'Label') { if ($value.PSObject.Properties[$p]) { return [string]$value.$p } }
    [string]$value
}

# Template text -> value to write, by the list column's type. Returns @{ Ok; Value; Why }.
function ConvertTo-SpValue([string] $text, [string] $spType) {
    $t = $text.Trim()
    switch -Regex ($spType) {
        '^DateTime$' {
            if (-not $t) { return @{ Ok = $true; Value = $null } }
            if ($t -match '^(\d{4})-(\d{2})-(\d{2})$') { return @{ Ok = $true; Value = [datetime]::new([int]$Matches[1], [int]$Matches[2], [int]$Matches[3], 12, 0, 0, [DateTimeKind]::Utc) } }
            return @{ Ok = $false; Why = "'$t' is not YYYY-MM-DD (run at_csv.py normalise)" }
        }
        '^(Number|Currency)$' {
            if (-not $t) { return @{ Ok = $true; Value = $null } }
            $n = 0.0
            if ([double]::TryParse(($t -replace '[,\s]', ''), [Globalization.NumberStyles]::Float, [cultureinfo]::InvariantCulture, [ref]$n)) { return @{ Ok = $true; Value = $n } }
            return @{ Ok = $false; Why = "'$t' is not a number" }
        }
        '^Boolean$' { return @{ Ok = $true; Value = ($t -match '^(true|yes|y|1)$') } }
        '^MultiChoice$' { return @{ Ok = $true; Value = @($t -split ';' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) } }
        '^(User|UserMulti|Lookup|LookupMulti|TaxonomyFieldType|TaxonomyFieldTypeMulti|URL|Calculated|Computed)$' { return @{ Ok = $false; Why = "column type $spType is not written by this script" } }
        default {
            if ($spType -eq 'Text' -and $text.Length -gt 255) { return @{ Ok = $false; Why = 'longer than 255 characters' } }
            return @{ Ok = $true; Value = $text }
        }
    }
}

function Test-Same($old, $new, [string] $spType) {
    if ($spType -eq 'DateTime') { return (ConvertTo-Text $old $spType) -eq $(if ($new) { $new.ToString('yyyy-MM-dd') } else { '' }) }
    if ($spType -in 'Number', 'Currency') { if ($null -eq $old -or $null -eq $new) { return ($null -eq $old) -eq ($null -eq $new) }; return [double]$old -eq [double]$new }
    if ($spType -eq 'Boolean') { return [bool]$old -eq [bool]$new }
    (ConvertTo-Text $old $spType).Trim() -eq ([string](@($new) -join '; ')).Trim()
}

function Write-TemplateCsv([string] $path, $headers, $rows) {
    $q = { param($v) '"' + ([string]$v).Replace('"', '""') + '"' }
    $lines = @(($headers | ForEach-Object { & $q $_ }) -join ',')
    foreach ($r in $rows) { $lines += ($headers | ForEach-Object { & $q $r[$_] }) -join ',' }
    [IO.File]::WriteAllText($path, ($lines -join "`r`n") + "`r`n", [Text.UTF8Encoding]::new($true))
}

$result = [ordered]@{ site = $SiteUrl; action = $Action; when = (Get-Date).ToUniversalTime().ToString('s') + 'Z'; lists = @() }

foreach ($ds in $datasets) {
    $file = Join-Path $Folder "$($ds.list).csv"
    if ($Action -ne 'Export' -and -not (Test-Path $file)) { continue }
    $res = [ordered]@{ list = $ds.list; file = (Split-Path $file -Leaf); added = 0; updated = 0; unchanged = 0; skipped = 0; failed = 0; missingColumns = @(); rows = @(); notes = @() }
    $result.lists += $res
    $list = Get-PnPList -Identity $ds.list @c -ErrorAction SilentlyContinue
    if (-not $list) { $res.notes += "List '$($ds.list)' not found on the site."; $res.failed = 1; continue }
    $fm = Get-FieldMap $ds (Get-PnPField -List $ds.list @c)
    $map = $fm.Map; $res.missingColumns = $fm.Missing
    if (-not $map.Contains($ds.key)) { $res.notes += "List has no $($ds.key) column; nothing can be matched."; $res.failed = 1; continue }
    $keyCol = $map[$ds.key].InternalName
    $items = @(Get-PnPListItem -List $ds.list -PageSize 2000 @c)

    if ($Action -eq 'Export') {
        $rows = foreach ($it in $items) {
            $r = @{}; foreach ($f in $ds.fields) { $r[$f.name] = if ($map.Contains($f.name)) { ConvertTo-Text $it[$map[$f.name].InternalName] $map[$f.name].TypeAsString } else { '' } }; $r
        }
        Write-TemplateCsv $file @($ds.fields.name) @($rows)
        $res.exported = $items.Count
        $keys = @($rows | ForEach-Object { $_[$ds.key] } | Where-Object { $_ })
        $nums = @($keys | ForEach-Object { if ($_ -match '(\d+)$') { [int]$Matches[1] } })
        if ($nums.Count -and $ds.key -notin 'WeekKey', 'MonthKey', 'Workstream') { $res.notes += "Highest key number: $(($nums | Measure-Object -Maximum).Maximum)" }
        continue
    }

    $byKey = @{}
    foreach ($it in $items) { $k = [string]$it[$keyCol]; if ($k.Trim() -and -not $byKey.ContainsKey($k.Trim())) { $byKey[$k.Trim()] = $it } }
    $hasTitleColumn = @($map.Values | Where-Object InternalName -eq 'Title').Count -gt 0
    $seen = @{}
    foreach ($row in (Import-Csv -Path $file -Encoding UTF8)) {
        $key = ([string]$row.($ds.key)).Trim()
        if (-not $key) { $res.skipped++; continue }
        if ($seen[$key]) { $res.notes += "$key appears more than once in the file; only the first row was used."; continue }
        $seen[$key] = $true
        $values = @{}; $problems = @()
        foreach ($f in $ds.fields) {
            if (-not $map.Contains($f.name) -or -not ($row.PSObject.Properties.Name -contains $f.name)) { continue }
            $col = $map[$f.name]
            $v = ConvertTo-SpValue ([string]$row.($f.name)) $col.TypeAsString
            if ($v.Ok) { $values[$col.InternalName] = $v.Value } else { $problems += "$($f.name): $($v.Why)" }
        }
        if (-not $hasTitleColumn) { $values['Title'] = $key }
        $existing = $byKey[$key]
        $changed = @()
        if ($existing) {
            foreach ($name in @($values.Keys)) {
                $col = $map.Values | Where-Object InternalName -eq $name | Select-Object -First 1
                $type = if ($col) { $col.TypeAsString } else { 'Text' }
                if (Test-Same $existing[$name] $values[$name] $type) { $values.Remove($name) } else { $changed += $(if ($col) { $col.Title } else { $name }) }
            }
        }
        $op = if (-not $existing) { 'add' } elseif ($changed.Count) { 'update' } else { 'unchanged' }
        $entry = [ordered]@{ key = $key; action = $op; changed = $changed; problems = $problems }
        if ($Action -eq 'Import' -and $op -ne 'unchanged') {
            try {
                if ($op -eq 'add') { $new = Add-PnPListItem -List $ds.list -Values $values @c; $byKey[$key] = $new }
                else { Set-PnPListItem -List $ds.list -Identity $existing.Id -Values $values -UpdateType Update @c | Out-Null }
            } catch { $entry.action = 'failed'; $entry.error = $_.Exception.Message }
        }
        switch ($entry.action) { 'add' { $res.added++ } 'update' { $res.updated++ } 'unchanged' { $res.unchanged++ } 'failed' { $res.failed++ } }
        $res.rows += $entry
    }
}

$result | ConvertTo-Json -Depth 6 | Set-Content -Path $ResultPath -Encoding utf8
$verb = @{ Export = 'Exported'; Preview = 'Would change'; Import = 'Changed' }[$Action]
Write-Host "$verb on $SiteUrl"
foreach ($l in $result.lists) {
    if ($Action -eq 'Export') { Write-Host ("  {0}: {1} items -> {2}{3}" -f $l.list, $l.exported, $l.file, $(if ($l.notes) { ' · ' + ($l.notes -join ' · ') } else { '' })); continue }
    Write-Host ("  {0}: {1} add, {2} update, {3} unchanged, {4} skipped (no key), {5} failed" -f $l.list, $l.added, $l.updated, $l.unchanged, $l.skipped, $l.failed)
    foreach ($r in $l.rows | Where-Object { $_.action -ne 'unchanged' }) {
        Write-Host ("    {0} {1}{2}{3}{4}" -f $r.action.ToUpper(), $r.key, $(if ($r.changed) { ': ' + ($r.changed -join ', ') } else { '' }), $(if ($r.problems) { ' [not written: ' + ($r.problems -join '; ') + ']' } else { '' }), $(if ($r.error) { ' ERROR ' + $r.error } else { '' }))
    }
    if ($l.missingColumns) { Write-Host "    list lacks columns (skipped): $($l.missingColumns -join ', ')" }
    foreach ($n in $l.notes) { Write-Host "    note: $n" }
}
Write-Host "Result: $ResultPath"
if (@($result.lists | Where-Object { $_.failed -gt 0 }).Count) { exit 1 }
