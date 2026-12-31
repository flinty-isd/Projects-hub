<#
.SYNOPSIS
    Sets up one project on the projects site from a build file: the same result as flow PC1,
    for when the flow is not in use or the PMO wants to run it by hand.

.DESCRIPTION
    Reads the build file (from the Project Control Centre page or the hpuk-project-builder skill)
    and creates, in this order:
      * a row in PMO Workstreams, with the project ID as the workstream code
      * rows in the shared lists (plan, RAID, actions, budget and so on)
      * a folder in the Portfolio Document Repository with the project documents
      * three views (milestones, open RAID, open actions) and one page in Site Pages, published

    It only adds. It never changes or deletes an existing row, document, view or page, so it is
    safe to run again after a failure: whatever is already there is skipped.
    -PlanOnly connects, checks the site and says what would be created, changing nothing.

.PARAMETER SiteUrl
    The projects site. The lists must exist first (Provision-ProjectLists.ps1 -Sets pmo,project).
.PARAMETER BuildFile
    The "PRJ-YYYY-NNN build.json" file.

.NOTES
    Requires PnP.PowerShell 2.x and a named account with Edit rights on the site (D-03: never a
    shared or service account).

.EXAMPLE
    ./New-ProjectInSharePoint.ps1 -SiteUrl <projects-site-url> -BuildFile './PRJ-2027-001 build.json' -ClientId <pnp-app-id> -Interactive -PlanOnly
    ./New-ProjectInSharePoint.ps1 -SiteUrl <projects-site-url> -BuildFile './PRJ-2027-001 build.json' -ClientId <pnp-app-id> -Interactive
#>
param(
    [Parameter(Mandatory)] [string] $SiteUrl,
    [Parameter(Mandatory)] [string] $BuildFile,
    [string] $ClientId,
    [string] $Tenant,
    [string] $Thumbprint,
    [switch] $Interactive,
    [switch] $PlanOnly
)

$ErrorActionPreference = 'Stop'
$SiteUrl = $SiteUrl.TrimEnd('/')
$allowed = 'Project Plan', 'Project Budget', 'Project Benefits', 'Project Suppliers', 'Project Stakeholders', 'Project Communications', 'Project RACI', 'Project Resources',
    'Project Requirements', 'Project Gates', 'Project Handover', 'Project Lessons', 'Project Weekly Reports', 'Master RAID Log', 'Action and Decision Tracker', 'Change Requests'

# --- Check the file before signing in ---
# AsHashtable keeps every value as text or number; dates stay exactly as written.
try { $b = Get-Content -LiteralPath $BuildFile -Raw -Encoding utf8 | ConvertFrom-Json -AsHashtable -Depth 100 } catch { throw "Not a project build file: $($_.Exception.Message)" }
if ($b -isnot [System.Collections.IDictionary] -or $b.format -ne 'hpuk-project-build') { throw 'Not a project build file. Download one from the Project Control Centre, or make one with the skill.' }
if ($b.version -ne 1) { throw 'This build file comes from a different version. Make it again.' }
$id = [string] $b.project.id
if ($id -cnotmatch '^PRJ-\d{4}-\d{3}$') { throw 'The project ID must look like PRJ-2027-001.' }
$bad = @(@($b.lists) + @($b.views) | Where-Object { $allowed -cnotcontains $_.list } | ForEach-Object { $_.list })
if ($bad) { throw "The file asks to write to lists this script does not use: $($bad -join ', ')" }

$clientArg = if ($ClientId) { @{ ClientId = $ClientId } } else { @{} }
$conn = if ($Interactive) { Connect-PnPOnline -Url $SiteUrl -Interactive @clientArg -ReturnConnection }
        else { Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -Thumbprint $Thumbprint -ReturnConnection }

$verbose = 'application/json;odata=verbose'
function Q([string] $s) { [uri]::EscapeDataString($s.Replace("'", "''")) }
function Get-Rest([string] $Uri) { Invoke-PnPSPRestMethod -Method Get -Url "$SiteUrl/_api/$Uri" -Connection $conn }
function Send-Rest([string] $Uri, $Body, [string] $Type = 'application/json;odata=nometadata') {
    $a = @{ Method = 'Post'; Url = "$SiteUrl/_api/$Uri"; ContentType = $Type; Connection = $conn }
    if ($Type -eq $verbose) { $a.Accept = $verbose }
    if ($null -ne $Body) { $a.Content = if ($Body -is [string]) { $Body } else { $Body | ConvertTo-Json -Depth 10 -Compress } }
    Invoke-PnPSPRestMethod @a
}

# --- Check the site ---
$titles = @((Get-Rest 'web/lists?$select=Title&$top=5000').value.Title)
$missing = @($allowed + 'PMO Workstreams', 'Portfolio Document Repository' | Where-Object { $titles -notcontains $_ })
if ($missing) { throw "These lists are missing from $SiteUrl`: $($missing -join ', '). Run Provision-ProjectLists.ps1 -Sets pmo,project first." }
$found = @((Get-Rest "web/lists/GetByTitle('PMO Workstreams')/items?`$select=Id,Title,WorkstreamCode&`$filter=WorkstreamCode eq '$id' or Title eq '$(Q $b.project.name)'").value | Where-Object { $_ })
$other = @($found | Where-Object { $_.WorkstreamCode -ne $id -or $_.Title -ne $b.project.name })
if ($other) { throw "The project ID or name is already used by $($other[0].WorkstreamCode) $($other[0].Title). Change it and make a new build file." }

# --- What is already there ---
$rows = foreach ($l in @($b.lists)) {
    $have = @((Get-Rest "web/lists/GetByTitle('$(Q $l.list)')/items?`$select=ProjectRef&`$top=5000&`$filter=startswith(ProjectRef,'$id ')").value.ProjectRef)
    [pscustomobject]@{ List = $l.list; Add = @($l.items | Where-Object { $have -cnotcontains $_.ref }); InFile = @($l.items).Count }
}
$webPath = ([uri] $SiteUrl).AbsolutePath
$haveFiles = try { @((Get-Rest "web/GetFolderByServerRelativePath(decodedurl='$webPath/PortfolioDocuments/$id')/Files?`$select=Name&`$top=1000").value.Name) } catch { @() }
$newFiles = @($b.files | Where-Object { $haveFiles -notcontains $_.name })
$pageApi = "web/GetFileByServerRelativePath(decodedurl='$webPath/SitePages/$id.aspx')"
$page = try { Get-Rest "$pageApi/ListItemAllFields?`$select=Id,CanvasContent1" } catch { $null }

Write-Output "$(if ($PlanOnly) { 'PLAN ONLY: nothing will be changed' } else { 'CHANGES WILL BE MADE' }) on $SiteUrl"
Write-Output "Project $id $($b.project.name). Classification: $($b.project.classification). Everyone who can open this site can read it."
Write-Output "  PMO Workstreams: $(if ($found) { 'row exists' } else { 'add 1 row' })"
foreach ($r in $rows) { Write-Output "  $($r.List): add $($r.Add.Count) of $($r.InFile)" }
Write-Output "  Documents: add $($newFiles.Count) of $(@($b.files).Count) to PortfolioDocuments/$id"
Write-Output "  Page: $(if ($page.CanvasContent1) { 'exists, left alone' } else { "create SitePages/$id.aspx and publish it" })"
if ($PlanOnly) { return }

# --- People: an email with no account leaves the owner empty ---
$failed = [System.Collections.Generic.List[string]]::new()
$who = @{}
foreach ($k in 'pm', 'sponsor', 'service') {
    $mail = $b.project["${k}Email"]; $who[$k] = 'null'
    if ($mail) { try { $who[$k] = [string] (Send-Rest 'web/ensureuser' @{ logonName = "i:0#.f|membership|$mail" }).Id } catch { Write-Warning "No account found for $mail, so their items have no owner." } }
}
function Set-People([string] $s) { $s.Replace('"@@PM@@"', $who.pm).Replace('"@@SPONSOR@@"', $who.sponsor).Replace('"@@SERVICE@@"', $who.service) }

# --- Workstream, then rows ---
$ws = if ($found) { $found[0].Id } else { (Send-Rest "web/lists/GetByTitle('PMO Workstreams')/items" (Set-People $b.workstream.body)).Id }
if (-not $ws) { throw 'The PMO Workstreams row was not created, so nothing else was added.' }
foreach ($r in $rows) {
    foreach ($i in $r.Add) {
        try { Send-Rest "web/lists/GetByTitle('$(Q $r.List)')/items" (Set-People $i.body.Replace('"@@WS@@"', "$ws")) | Out-Null }
        catch { $failed.Add("$($r.List): $($i.ref): $($_.Exception.Message)") }
    }
    Write-Output "  $($r.List): done"
}

# --- Documents ---
if ($newFiles) { Resolve-PnPFolder -SiteRelativePath "PortfolioDocuments/$id" -Connection $conn | Out-Null }
foreach ($f in $newFiles) {
    try {
        $stream = [IO.MemoryStream]::new([Convert]::FromBase64String($f.b64))
        Add-PnPFile -Folder "PortfolioDocuments/$id" -FileName $f.name -Stream $stream -Values @{ DocumentType = $f.type; Workstream = $ws; ApprovalStatus = 'Draft' } -Connection $conn | Out-Null
    } catch { $failed.Add("Document $($f.name): $($_.Exception.Message)") }
}
Write-Output "  Documents: done"

# --- Views and page ---
if (-not $page.CanvasContent1) {
    try {
        $canvas = $b.page.canvas.Replace('@@SITE@@', $SiteUrl)
        foreach ($v in @($b.views)) {
            $list = "web/lists/GetByTitle('$(Q $v.list)')"
            $view = @((Get-Rest "$list/views?`$select=Id,Title&`$filter=Title eq '$(Q $v.title)'").value | Where-Object { $_ })[0].Id
            if (-not $view) { $view = (Send-Rest "$list/views/add" $v.body.Replace('@@WSID@@', "$ws") $verbose).d.Id }
            $canvas = $canvas.Replace("@@LIST:$($v.key)@@", [string] (Get-Rest "$list`?`$select=Id").Id).Replace("@@VIEW:$($v.key)@@", [string] $view)
        }
        $pageId = if ($page.Id) { $page.Id } else { (Send-Rest 'sitepages/pages' @{ PageLayoutType = 'Article'; Name = "$id.aspx"; PromotedState = 0; Title = $b.page.title }).Id }
        $out = try { Send-Rest "sitepages/pages($pageId)/checkoutpage" } catch { $null }   # fails harmlessly if already checked out to you
        Send-Rest "sitepages/pages($pageId)/savepage" @{ Title = $b.page.title; Description = $b.page.description; CanvasContent1 = $canvas; LayoutWebpartsContent = [string] $out.LayoutWebpartsContent } | Out-Null
        Send-Rest "$pageApi/CheckIn(comment='Project set up',checkintype=1)" | Out-Null
    } catch { $failed.Add("Page: $($_.Exception.Message)") }
}

# --- Read back: judge success on what is in SharePoint now ---
$check = foreach ($l in @($b.lists)) {
    $now = @((Get-Rest "web/lists/GetByTitle('$(Q $l.list)')/items?`$select=ProjectRef&`$top=5000&`$filter=startswith(ProjectRef,'$id ')").value.ProjectRef)
    $gone = @($l.items | Where-Object { $now -cnotcontains $_.ref }).Count
    [pscustomobject]@{ What = $l.list; Expected = @($l.items).Count; Missing = $gone }
}
$now = try { @((Get-Rest "web/GetFolderByServerRelativePath(decodedurl='$webPath/PortfolioDocuments/$id')/Files?`$select=Name&`$top=1000").value.Name) } catch { @() }
$check = @($check) + [pscustomobject]@{ What = 'Documents'; Expected = @($b.files).Count; Missing = @($b.files | Where-Object { $now -notcontains $_.name }).Count }
$back = try { Get-Rest "$pageApi/ListItemAllFields?`$select=Id,CanvasContent1,File/Level&`$expand=File" } catch { $null }
$check += [pscustomobject]@{ What = 'Published page'; Expected = 1; Missing = [int] (-not ($back.CanvasContent1 -and $back.File.Level -eq 1)) }
$check | Format-Table -AutoSize | Out-String | Write-Output
$short = @($check | Where-Object Missing)
if ($short -or $failed.Count) {
    $failed | ForEach-Object { Write-Warning $_ }
    throw "The project is only partly set up: $(($short | ForEach-Object { "$($_.What) ($($_.Missing) missing)" }) -join ', '). Fix the cause and run the same command again: nothing is added twice."
}
Write-Output "Ready: $SiteUrl/SitePages/$id.aspx"
