# Tests for skills/at-reporting/scripts/ATSharePoint.ps1 against an in-memory stand-in for the
# PnP cmdlets it uses (no tenant or PnP module needed).   pwsh tests/test-ATSharePoint.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$script = Join-Path $root 'skills/at-reporting/scripts/ATSharePoint.ps1'
$atcsv = Join-Path $root 'skills/at-reporting/scripts/at_csv.py'
$schema = Get-Content (Join-Path $root 'sharepoint/list-schema.json') -Raw | ConvertFrom-Json
$work = Join-Path ([IO.Path]::GetTempPath()) ("atsp-" + [guid]::NewGuid())
New-Item -ItemType Directory $work | Out-Null
$script:fail = 0
function Check($cond, $msg) { if ($cond) { Write-Host "PASS  $msg" } else { Write-Host "FAIL  $msg"; $script:fail++ } }

# ---- in-memory site ----
$global:Site = @{}
$typeMap = @{ Text = 'Text'; Note = 'Note'; Number = 'Number'; Date = 'DateTime'; Boolean = 'Boolean'; Choice = 'Choice' }
foreach ($ds in $schema.datasets) {
    $fields = @([pscustomobject]@{ InternalName = 'Title'; Title = 'Title'; TypeAsString = 'Text'; Hidden = $false; ReadOnlyField = $false })
    $fields += [pscustomobject]@{ InternalName = 'Modified'; Title = 'Modified'; TypeAsString = 'DateTime'; Hidden = $false; ReadOnlyField = $true }
    foreach ($f in $ds.fields | Where-Object name -ne 'Title') { $fields += [pscustomobject]@{ InternalName = $f.name; Title = $f.name; TypeAsString = $typeMap[$f.type]; Hidden = $false; ReadOnlyField = $false } }
    $global:Site[$ds.list] = @{ Fields = $fields; Items = [Collections.ArrayList]::new(); Next = 1 }
}
$global:FailKey = $null
function global:Get-PnPList { [CmdletBinding()] param($Identity, $Connection) if ($global:Site.ContainsKey($Identity)) { [pscustomobject]@{ Title = $Identity } } }
function global:Get-PnPField { [CmdletBinding()] param($List, $Connection) $global:Site[$List].Fields }
function global:Get-PnPListItem { [CmdletBinding()] param($List, $PageSize, $Connection) $global:Site[$List].Items.ToArray() }
function global:Add-PnPListItem { [CmdletBinding()] param($List, $Values, $Connection)
    if ($global:FailKey -and $Values.Values -contains $global:FailKey) { throw "The list item could not be added (test)." }
    foreach ($k in $Values.Keys) { if (-not ($global:Site[$List].Fields | Where-Object InternalName -eq $k)) { throw "Column '$k' does not exist." } }
    $it = @{ Id = $global:Site[$List].Next++ }; foreach ($k in $Values.Keys) { $it[$k] = $Values[$k] }
    [void]$global:Site[$List].Items.Add($it); $it }
function global:Set-PnPListItem { [CmdletBinding()] param($List, $Identity, $Values, $UpdateType, $Connection)
    $it = $global:Site[$List].Items | Where-Object { $_.Id -eq $Identity }; foreach ($k in $Values.Keys) { $it[$k] = $Values[$k] }; $it }
function Run($action, $folder, [string[]] $extra = @()) {
    $out = & $script -SiteUrl 'https://contoso.sharepoint.com/sites/at' -Action $action -Folder $folder -NoConnect @extra 6>&1 | Out-String
    @{ Out = $out; Code = $LASTEXITCODE; Json = (Get-Content (Join-Path $folder 'sharepoint-result.json') -Raw | ConvertFrom-Json) }
}
function L($json, $list) { $json.lists | Where-Object list -eq $list }

# ---- template-format CSVs from the original exports ----
$csv = Join-Path $work 'csv'
& python3 $atcsv normalise (Join-Path $root 'samples') $csv --date-order MDY | Out-Null

$r = Run 'Preview' $csv
Check ((L $r.Json 'AT Weekly Ops').added -eq 1 -and (L $r.Json 'AT Weekly Ops').skipped -eq 3) 'Preview: 1 weekly row to add, 3 blank-key rows skipped'
Check ((L $r.Json 'AT Top Issues').added -eq 5 -and (L $r.Json 'AT Roadmap').added -eq 7) 'Preview: issues and roadmap rows to add'
Check ($global:Site['AT Weekly Ops'].Items.Count -eq 0) 'Preview writes nothing'

$r = Run 'Import' $csv
Check ($r.Code -eq 0) 'Import succeeds'
$w = $global:Site['AT Weekly Ops'].Items[0]
Check ($w.WeekStartDate -eq [datetime]::new(2026, 6, 15, 12, 0, 0, [DateTimeKind]::Utc) -and $w.TotalContainers -eq 0 -and $w.ShiftTargetUtilisation -eq '8,500%' -and $w.Title -eq '2026-W25') 'Import: dates at midday UTC, numbers typed, percentages kept as text, Title = key'
$b = $global:Site['AT Blockers'].Items[0]
Check ($b.Escalated1 -eq $false -and $b.BlockerID -eq 'BLK-001' -and $b.Title -eq '') 'Import: boolean typed; real Title column left as given'
Check ($global:Site['AT Blockers'].Items.Count -eq 1) 'Duplicate export (AT Blockers 1.csv) not imported twice'

$r = Run 'Preview' $csv
Check (@($r.Json.lists | Where-Object { $_.added -or $_.updated }).Count -eq 0) 'Re-run: everything unchanged'

# change one value
$f = Join-Path $csv 'AT Blockers.csv'
(Get-Content $f -Raw -Encoding utf8).Replace('"Medium"', '"High"') | Set-Content $f -Encoding utf8BOM -NoNewline
$r = Run 'Preview' $csv
$row = (L $r.Json 'AT Blockers').rows | Where-Object key -eq 'BLK-001'
Check ($row.action -eq 'update' -and ($row.changed -join ',') -eq 'Severity') 'Preview names the changed column only'
$r = Run 'Import' $csv
Check ($global:Site['AT Blockers'].Items[0].Severity -eq 'High' -and $global:Site['AT Blockers'].Items.Count -eq 1) 'Import updates by key, no duplicate'

# export round trip
$exp = Join-Path $work 'export'
$r = Run 'Export' $exp
$a = Import-Csv (Join-Path $exp 'AT Weekly Ops.csv') -Encoding UTF8
Check ($a.Count -eq 1 -and $a[0].WeekStartDate -eq '2026-06-15' -and $a[0].TotalContainers -eq '0' -and $a[0].Utilisation -eq '0%') 'Export writes template format'
Check ((L $r.Json 'AT Decisions').notes -match 'Highest key number: 3') 'Export reports the highest key number'
$v = & python3 $atcsv validate $exp --today 2026-12-17 | Out-String
Check ($v -match 'Category and status look swapped') 'Exported CSVs validate with at_csv.py'

# bad values, missing column, failures
$bad = Join-Path $work 'bad'; New-Item -ItemType Directory $bad | Out-Null
Set-Content (Join-Path $bad 'AT Top Issues.csv') -Encoding utf8BOM -Value @(
    '"Title","IssueID","Detail","WeekLabel","Occurrences","Status","RaisedDate"',
    '"A","ISS-100","d","Week 30","lots","Open","13/02/2026"',
    '"B","ISS-101","d","Week 30","2","Open","2026-07-20"')
$global:Site['AT Top Issues'].Fields = @($global:Site['AT Top Issues'].Fields | Where-Object InternalName -ne 'WeekLabel')
$global:FailKey = 'ISS-101'
$r = Run 'Import' $bad
$l = L $r.Json 'AT Top Issues'
$row = $l.rows | Where-Object key -eq 'ISS-100'
Check ($row.action -eq 'add' -and ($row.problems -join ';') -match 'Occurrences.*not a number' -and ($row.problems -join ';') -match 'RaisedDate.*not YYYY-MM-DD') 'Bad values are reported and left out, the rest written'
Check (($l.missingColumns -join ',') -eq 'WeekLabel') 'Missing list column reported'
Check ($l.failed -eq 1 -and $r.Code -eq 1 -and $r.Out -match 'FAILED ISS-101 ERROR') 'A failed write is reported and the script exits 1'

Remove-Item $work -Recurse -Force
if ($script:fail) { Write-Host "`n$($script:fail) check(s) failed"; exit 1 } else { Write-Host "`nAll checks passed" }
