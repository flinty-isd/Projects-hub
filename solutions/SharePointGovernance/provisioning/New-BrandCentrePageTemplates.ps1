<#
.SYNOPSIS
    Creates or checks the four page templates that flow 10 copies, in the brand centre's
    SitePages/Templates folder.

.DESCRIPTION
    Flow 10 (page creation request) builds every new page from one of four template pages on the
    SharePoint brand centre site: Standard page, Policy or procedure, Team or department, and
    Project page. The file names must match the PageTemplateFiles environment variable (defaults
    below).

    -CheckOnly changes nothing. It reads each template back exactly as flow 10 does
    (GetFileByServerRelativePath ... /ListItemAllFields with CanvasContent1) and reports whether
    it exists, has content, is published (a major version, so everyone can read it) and which
    [[tokens]] it contains. Use it on templates that were made by hand in the brand centre.

    Without -CheckOnly, missing templates are created as Article pages saved as page templates,
    with headings and guidance text, then published. Existing templates are left alone unless you
    add -Replace. The read-back then runs as for -CheckOnly.

    Flow 10 fills in these tokens wherever they appear in a template's text:
      [[PageOwner]]      the request's content owner
      [[NextReviewDue]]  today plus the request's review interval
      [[SiteTitle]]      the target site's title from the Site Register
      [[Department]]     the target site's department from the Site Register

    Not yet run against the tenant: check the read-back output, and open each template in the
    brand centre (New > Page shows them under "From your organisation") before T30.

.PARAMETER BrandCentreSiteUrl
    The brand centre site, the same value as the BrandCentreSiteUrl environment variable.

.PARAMETER ClientId
    Client ID of the Entra app registration PnP.PowerShell signs in with (interactive, delegated).
    Your own account needs edit rights on the brand centre's Site Pages library.

.PARAMETER CheckOnly
    Read back only; create or change nothing.

.PARAMETER Replace
    Delete and recreate templates that already exist (their history goes to the recycle bin).

.EXAMPLE
    ./New-BrandCentrePageTemplates.ps1 -BrandCentreSiteUrl https://hphneu.sharepoint.com/sites/BrandGuide -ClientId <app-id> -CheckOnly
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string] $BrandCentreSiteUrl,
    [Parameter(Mandatory)] [string] $ClientId,
    [switch] $CheckOnly,
    [switch] $Replace
)

$ErrorActionPreference = 'Stop'

function Guide([string] $text) { "<p><em>$text</em></p>" }

$details = '<h2>Page details</h2><p>Content owner: [[PageOwner]] · Next review: [[NextReviewDue]] · Site: [[SiteTitle]]</p>'

$templates = @(
    @{ File = 'Standard-page.aspx'; Title = 'Standard page'; Sections = @(
        "<h2>Summary</h2>" + (Guide 'Two or three sentences: what this page is for and who should read it.'),
        "<h2>Main content</h2>" + (Guide 'Use a Heading 2 for each topic and keep paragraphs short. Link to documents in a library; don''t attach files to the page.'),
        "<h2>Contacts</h2>" + (Guide 'Name the team or shared mailbox that answers questions about this page.') + $details ) },
    @{ File = 'Policy-or-procedure.aspx'; Title = 'Policy or procedure'; Sections = @(
        "<h2>Purpose</h2>" + (Guide 'Why this policy or procedure exists, in one or two sentences.'),
        "<h2>Scope</h2>" + (Guide 'Who and what it applies to, and any exclusions.'),
        "<h2>Policy or procedure</h2>" + (Guide 'State the rules, or number the steps in order. One action per step.'),
        "<h2>Responsibilities</h2>" + (Guide 'Who does what: roles, not named people.'),
        "<h2>Related documents</h2>" + (Guide 'Link to the approved documents and forms in their library.'),
        "<h2>Contact</h2>" + (Guide 'The team or shared mailbox for questions.'),
        "<h2>Document control</h2><p>Owner: [[PageOwner]] · Department: [[Department]] · Next review: [[NextReviewDue]] · Site: [[SiteTitle]]</p>" + (Guide 'Record the approved version, the approver and the approval date here.') ) },
    @{ File = 'Team-or-department.aspx'; Title = 'Team or department'; Sections = @(
        "<h2>About us</h2>" + (Guide 'Who [[Department]] is and the part it plays at Hutchison Ports UK.'),
        "<h2>What we do</h2>" + (Guide 'The services the team provides and to whom.'),
        "<h2>How to contact us</h2>" + (Guide 'Shared mailbox, Teams channel or request form. Avoid personal addresses.'),
        "<h2>Key documents and links</h2>" + (Guide 'Link to the documents, sites and tools people ask for most.') + $details ) },
    @{ File = 'Project-page.aspx'; Title = 'Project page'; Sections = @(
        "<h2>Overview</h2>" + (Guide 'What the project is and why it is happening.'),
        "<h2>Objectives</h2>" + (Guide 'What will be different when it is finished. Make each objective measurable.'),
        "<h2>Timeline</h2>" + (Guide 'Key milestones and dates.'),
        "<h2>Team</h2>" + (Guide 'Sponsor, project manager and workstream leads, by role.'),
        "<h2>Updates</h2>" + (Guide 'Latest progress, newest first.'),
        "<h2>Contact</h2>" + (Guide 'The project mailbox or Teams channel.') + $details ) }
)

Import-Module PnP.PowerShell -ErrorAction Stop
Connect-PnPOnline -Url $BrandCentreSiteUrl -ClientId $ClientId -Interactive
$web = Get-PnPWeb -Includes ServerRelativeUrl
$templatesPath = "$($web.ServerRelativeUrl.TrimEnd('/'))/SitePages/Templates"

function Read-Template([string] $file) {
    # The same read flow 10 makes (as the requester) to copy a template.
    $path = "$templatesPath/$file".Replace("'", "''")
    $url = "$($BrandCentreSiteUrl.TrimEnd('/'))/_api/web/GetFileByServerRelativePath(decodedurl='$path')/ListItemAllFields?`$select=Id,Title,CanvasContent1,PageLayoutType,OData__UIVersionString"
    try { Invoke-PnPSPRestMethod -Method Get -Url $url } catch { $null }
}

if (-not $CheckOnly) {
    foreach ($t in $templates) {
        $exists = Read-Template $t.File
        if ($exists -and -not $Replace) { Write-Host "Exists, left alone: $($t.File)"; continue }
        if ($exists) {
            Write-Host "Replacing: $($t.File)"
            Remove-PnPFile -ServerRelativeUrl "$templatesPath/$($t.File)" -Recycle -Force
        }
        $name = [IO.Path]::GetFileNameWithoutExtension($t.File)
        $page = Add-PnPPage -Name $name -Title $t.Title -LayoutType Article -PromoteAs Template
        $i = 1
        foreach ($html in $t.Sections) {
            Add-PnPPageSection -Page $page -SectionTemplate OneColumn -Order $i | Out-Null
            Add-PnPPageTextPart -Page $page -Section $i -Column 1 -Text $html | Out-Null
            $i++
        }
        Set-PnPPage -Identity $page -Publish | Out-Null
        Write-Host "Created: $($t.File)"
    }
}

# Read-back: what flow 10 will see.
$failed = 0
foreach ($t in $templates) {
    $r = Read-Template $t.File
    if (-not $r) { Write-Warning "MISSING  $($t.File): not found in $templatesPath"; $failed++; continue }
    $tokens = ([regex]::Matches([string]$r.CanvasContent1, '\[\[[A-Za-z]+\]\]') | ForEach-Object Value | Sort-Object -Unique) -join ' '
    $version = [string]$r.OData__UIVersionString
    $published = $version -match '^\d+\.0$'
    $ok = (-not [string]::IsNullOrWhiteSpace($r.CanvasContent1)) -and $published
    $line = "{0,-8} {1,-28} version {2,-6} layout {3,-8} tokens: {4}" -f ($(if ($ok) { 'OK' } else { 'CHECK' })), $t.File, $version, $r.PageLayoutType, ($(if ($tokens) { $tokens } else { 'none' }))
    if ($ok) { Write-Host $line } else { Write-Warning "$line  (needs content and a published major version)"; $failed++ }
}
if ($failed) { Write-Warning "$failed template(s) need attention before flow 10 can use them."; exit 1 }
Write-Host 'All four templates are ready for flow 10.'
