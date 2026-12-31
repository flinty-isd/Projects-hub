<#
.SYNOPSIS
    Adds the starting rows to Document Sign-off Rules: who signs each type of document, in order.

.DESCRIPTION
    Order: service owner, then PMO or IT Operations, then sponsor, so the sponsor only sees documents
    the others have agreed. A document type that already has a rule is left alone, so the PMO's own
    changes are safe. Nothing is changed or deleted. -PlanOnly shows what would be added.

.PARAMETER PmoApprovers
    Email of the PMO signatory. Separate several with ; and the first to answer decides.
.PARAMETER ITOperationsApprovers
    Email of the IT Operations signatory, who accepts BAU handovers.

.NOTES
    Requires PnP.PowerShell 2.x, a named account with Edit rights, and the lists
    (Provision-PMOHub.ps1 or Provision-ProjectLists.ps1 -Sets pmo) in place.

.EXAMPLE
    ./Add-SignOffRules.ps1 -SiteUrl <site-url> -PmoApprovers <pmo-lead-email> -ITOperationsApprovers <it-ops-email> -ClientId <pnp-app-id> -Interactive -PlanOnly
#>
param(
    [Parameter(Mandatory)] [string] $SiteUrl,
    [Parameter(Mandatory)] [string] $PmoApprovers,
    [Parameter(Mandatory)] [string] $ITOperationsApprovers,
    [string] $ClientId,
    [string] $Tenant,
    [string] $Thumbprint,
    [switch] $Interactive,
    [switch] $PlanOnly
)

$ErrorActionPreference = 'Stop'
$SiteUrl = $SiteUrl.TrimEnd('/')
foreach ($e in "$PmoApprovers;$ITOperationsApprovers".Split(';')) { if ($e.Trim() -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw "Not an email address: '$e'" } }
$rules = [ordered]@{
    'Project Initiation Document (PID)' = 'Service owner', 'PMO', 'Sponsor'
    'Business Case'                     = 'Service owner', 'PMO', 'Sponsor'
    'Approved Baseline Charter'         = 'Service owner', 'PMO', 'Sponsor'
    'Stage Gate Submission'             = 'PMO', 'Sponsor'
    'BAU Handover'                      = 'Service owner', 'IT Operations'
    'Closure Report'                    = 'Service owner', 'PMO', 'Sponsor'
    'Other'                             = , 'Project manager'
}
$emails = @{ 'PMO' = $PmoApprovers; 'IT Operations' = $ITOperationsApprovers }

$clientArg = if ($ClientId) { @{ ClientId = $ClientId } } else { @{} }
$conn = if ($Interactive) { Connect-PnPOnline -Url $SiteUrl -Interactive @clientArg -ReturnConnection }
        else { Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -Thumbprint $Thumbprint -ReturnConnection }
$items = "$SiteUrl/_api/web/lists/GetByTitle('Document Sign-off Rules')/items"
$have = @((Invoke-PnPSPRestMethod -Method Get -Url "$items`?`$select=DocumentType&`$top=5000" -Connection $conn).value.DocumentType)

Write-Output $(if ($PlanOnly) { 'PLAN ONLY: nothing will be changed' } else { 'CHANGES WILL BE MADE' })
foreach ($type in $rules.Keys) {
    if ($have -contains $type) { Write-Output "  = $type has rules already, left alone"; continue }
    Write-Output "  + ${type}: $($rules[$type] -join ', then ')"
    if ($PlanOnly) { continue }
    $n = 0
    foreach ($role in $rules[$type]) {
        $n++
        $row = @{ Title = "$type $n $role"; DocumentType = $type; StepOrder = $n; SignatoryRole = $role; ApproverEmails = [string] $emails[$role]; Active = $true }
        Invoke-PnPSPRestMethod -Method Post -Url $items -Content ($row | ConvertTo-Json -Compress) -ContentType 'application/json;odata=nometadata' -Connection $conn | Out-Null
    }
}
