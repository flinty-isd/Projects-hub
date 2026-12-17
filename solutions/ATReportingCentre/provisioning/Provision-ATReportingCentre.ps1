<#
.SYNOPSIS
    Creates the AT Reporting Centre lists and uploads the page to a SharePoint site.

.DESCRIPTION
    Reads sharepoint/list-schema.json and:
      * creates each list that doesn't exist yet, makes Title optional, turns on versioning and
        adds any missing column (names match the CSV headers; Choice columns allow fill-in values
        so unexpected source values are kept, not rejected)
      * creates the AT CSV Drop library that flow AT1 watches (Import status, Import summary,
        Imported rows, Import stamp) and a Site Assets/AT Import folder for the Office Script
        runner workbook
      * optionally imports the CSV files in -CsvFolder into the lists (rows matched on the
        dataset key: an existing key updates that item; blank-key rows are skipped)
      * uploads AT-Reporting-Centre.html to -Folder as AT-Reporting-Centre.aspx

    The page upload needs custom script allowed on the site for the duration of the upload
    (see DEPLOY-AND-TEST.md, step 2). The lists don't.

    Safe to re-run: existing lists and columns are left alone; the page is overwritten, which is
    how a new version is rolled out.

.NOTES
    Requires PnP.PowerShell 2.x, run as an owner of the site (or an app registration with
    Sites.FullControl.All). Not yet run against a tenant: try it on a test site first.

.EXAMPLE
    ./Provision-ATReportingCentre.ps1 -SiteUrl https://contoso.sharepoint.com/sites/hpuk-autonomous-trucks `
        -ClientId <pnp-app-id> -Interactive

.EXAMPLE
    # Lists only, then load the original exports into them
    ./Provision-ATReportingCentre.ps1 -SiteUrl https://contoso.sharepoint.com/sites/hpuk-autonomous-trucks `
        -ClientId <pnp-app-id> -Interactive -SkipPage -CsvFolder ./samples -CsvDateOrder MDY
#>
param(
    [Parameter(Mandatory)] [string] $SiteUrl,
    [string] $Folder = 'SiteAssets',
    [string] $CsvFolder,
    [ValidateSet('MDY', 'DMY')] [string] $CsvDateOrder = 'MDY',
    [string] $ClientId,
    [string] $Tenant,
    [string] $Thumbprint,
    [switch] $Interactive,
    [switch] $SkipLists,
    [switch] $SkipPage
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$schema = Get-Content (Join-Path $root 'sharepoint/list-schema.json') -Raw | ConvertFrom-Json
$SiteUrl = $SiteUrl.TrimEnd('/')

# Interactive sign-in needs your tenant's PnP app registration (-ClientId) since PnP's shared app
# was retired on 9 Sep 2024.
$clientArg = if ($ClientId) { @{ ClientId = $ClientId } } else { @{} }
if ($Interactive -and -not $ClientId) { Write-Warning 'No -ClientId given: sign-in fails unless a default PnP client ID is set on this machine.' }
$conn = if ($Interactive) { Connect-PnPOnline -Url $SiteUrl -Interactive @clientArg -ReturnConnection }
        else { Connect-PnPOnline -Url $SiteUrl -ClientId $ClientId -Tenant $Tenant -Thumbprint $Thumbprint -ReturnConnection }

function ConvertTo-XmlText([string] $s) { [System.Security.SecurityElement]::Escape($s) }

function Get-FieldXml($f) {
    $n = $f.name -replace '[^A-Za-z0-9]', ''
    $a = "Name=`"$n`" StaticName=`"$n`" DisplayName=`"$(ConvertTo-XmlText $f.name)`""
    switch ($f.type) {
        'Note'    { "<Field Type=`"Note`" $a NumLines=`"6`" RichText=`"FALSE`" />" }
        'Number'  { "<Field Type=`"Number`" $a />" }
        'Date'    { "<Field Type=`"DateTime`" $a Format=`"DateOnly`" />" }
        'Boolean' { "<Field Type=`"Boolean`" $a><Default>0</Default></Field>" }
        'Choice'  { "<Field Type=`"Choice`" $a Format=`"Dropdown`" FillInChoice=`"TRUE`"><CHOICES>$(($f.choices | ForEach-Object { "<CHOICE>$(ConvertTo-XmlText $_)</CHOICE>" }) -join '')</CHOICES></Field>" }
        default   { "<Field Type=`"Text`" $a MaxLength=`"255`" />" }
    }
}

if (-not $SkipLists) {
    foreach ($ds in $schema.datasets) {
        $list = Get-PnPList -Identity $ds.list -Connection $conn -ErrorAction SilentlyContinue
        if (-not $list) {
            Write-Host "Creating list '$($ds.list)'"
            $list = New-PnPList -Title $ds.list -Template GenericList -EnableVersioning -Connection $conn
            Set-PnPList -Identity $ds.list -Description "AT Reporting Centre: $($ds.name)" -Connection $conn | Out-Null
        } else { Write-Host "List '$($ds.list)' exists" }
        Set-PnPField -List $ds.list -Identity Title -Values @{ Required = $false } -Connection $conn | Out-Null
        $existing = Get-PnPField -List $ds.list -Connection $conn
        foreach ($f in $ds.fields) {
            if ($f.name -eq 'Title') { continue }
            $internal = $f.name -replace '[^A-Za-z0-9]', ''
            if ($existing | Where-Object { $_.InternalName -eq $internal -or $_.Title -eq $f.name }) { continue }
            Write-Host "  adding column $($f.name) ($($f.type))"
            Add-PnPFieldFromXml -List $ds.list -FieldXml (Get-FieldXml $f) -Connection $conn | Out-Null
            $view = Get-PnPView -List $ds.list -Connection $conn | Where-Object DefaultView
            if ($view) { $view.ViewFields.Add($internal); $view.Update() }
        }
        Invoke-PnPQuery -Connection $conn
    }

    # The AT CSV Drop library flow AT1 watches, with the columns the flow writes back.
    foreach ($lib in $schema.libraries) {
        if (-not (Get-PnPList -Identity $lib.listTitle -Connection $conn -ErrorAction SilentlyContinue)) {
            Write-Host "Creating library '$($lib.listTitle)'"
            New-PnPList -Title $lib.listTitle -Template DocumentLibrary -EnableVersioning -Connection $conn | Out-Null
            Set-PnPList -Identity $lib.listTitle -Description $lib.listDescription -Connection $conn | Out-Null
        } else { Write-Host "Library '$($lib.listTitle)' exists" }
        $existing = Get-PnPField -List $lib.listTitle -Connection $conn
        foreach ($f in $lib.fields) {
            if ($existing | Where-Object InternalName -eq $f.internalName) { continue }
            Write-Host "  adding column $($f.displayName) ($($f.type))"
            $a = "Name=`"$($f.internalName)`" StaticName=`"$($f.internalName)`" DisplayName=`"$(ConvertTo-XmlText $f.displayName)`""
            $xml = switch ($f.type) {
                'Choice'   { "<Field Type=`"Choice`" $a Format=`"Dropdown`"><Default>$(ConvertTo-XmlText $f.default)</Default><CHOICES>$(($f.choices | ForEach-Object { "<CHOICE>$(ConvertTo-XmlText $_)</CHOICE>" }) -join '')</CHOICES></Field>" }
                'Note'     { "<Field Type=`"Note`" $a NumLines=`"6`" RichText=`"FALSE`" />" }
                'Number'   { "<Field Type=`"Number`" $a />" }
                'DateTime' { "<Field Type=`"DateTime`" $a Format=`"DateTime`" />" }
                default    { "<Field Type=`"Text`" $a MaxLength=`"255`" />" }
            }
            Add-PnPFieldFromXml -List $lib.listTitle -FieldXml $xml -Connection $conn | Out-Null
            $view = Get-PnPView -List $lib.listTitle -Connection $conn | Where-Object DefaultView
            if ($view) { $view.ViewFields.Add($f.internalName); $view.Update() }
        }
        Invoke-PnPQuery -Connection $conn
    }

    # Folder for the Office Script runner workbook and the saved script (DEPLOY-AND-TEST.md, step 4).
    Resolve-PnPFolder -SiteRelativePath 'SiteAssets/AT Import' -Connection $conn | Out-Null
    Write-Host "Folder 'Site Assets/AT Import' ready for AT-Import-Runner.xlsx and the AT-Parse-CSV script"
}

function ConvertTo-SpDate([string] $s) {
    if ([string]::IsNullOrWhiteSpace($s)) { return $null }
    if ($s -match '^(\d{4})-(\d{1,2})-(\d{1,2})') { return [datetime]::new([int]$Matches[1], [int]$Matches[2], [int]$Matches[3], 12, 0, 0, [DateTimeKind]::Utc) }
    if ($s -match '^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})') {
        $a = [int]$Matches[1]; $b = [int]$Matches[2]; $y = [int]$Matches[3]; if ($y -lt 100) { $y += 2000 }
        if ($a -gt 12 -or ($b -le 12 -and $CsvDateOrder -eq 'DMY')) { $d = $a; $m = $b } else { $m = $a; $d = $b }
        return [datetime]::new($y, $m, $d, 12, 0, 0, [DateTimeKind]::Utc)
    }
    throw "'$s' is not a date"
}

if ($CsvFolder) {
    foreach ($ds in $schema.datasets) {
        $file = Join-Path $CsvFolder "$($ds.list).csv"
        if (-not (Test-Path $file)) { continue }
        $rows = Import-Csv $file -Encoding UTF8
        $existing = @{}
        Get-PnPListItem -List $ds.list -PageSize 2000 -Connection $conn | ForEach-Object { $k = [string]$_[$ds.key]; if ($k -and -not $existing.ContainsKey($k)) { $existing[$k] = $_.Id } }
        $added = 0; $updated = 0; $failed = 0
        foreach ($r in $rows) {
            $key = [string]$r.($ds.key)
            if ([string]::IsNullOrWhiteSpace($key)) { continue }
            $values = @{}
            foreach ($f in $ds.fields) {
                $v = [string]$r.($f.name)
                $name = if ($f.name -eq 'Title') { 'Title' } else { $f.name -replace '[^A-Za-z0-9]', '' }
                switch ($f.type) {
                    'Number'  { $values[$name] = if ($v.Trim()) { [double]($v -replace '[,%\s]', '') } else { $null } }
                    'Date'    { $values[$name] = ConvertTo-SpDate $v }
                    'Boolean' { $values[$name] = $v -match '^(true|yes|y|1)$' }
                    default   { $values[$name] = $v }
                }
            }
            if (-not ($ds.fields | Where-Object name -eq 'Title')) { $values['Title'] = $key }
            try {
                if ($existing.ContainsKey($key)) { Set-PnPListItem -List $ds.list -Identity $existing[$key] -Values $values -Connection $conn | Out-Null; $updated++ }
                else { $item = Add-PnPListItem -List $ds.list -Values $values -Connection $conn; $existing[$key] = $item.Id; $added++ }
            } catch { Write-Warning "$($ds.list) $key : $($_.Exception.Message)"; $failed++ }
        }
        Write-Host "$($ds.list): $added added, $updated updated, $failed failed (from $file)"
    }
}

if (-not $SkipPage) {
    $page = Join-Path $root 'AT-Reporting-Centre.html'
    $tmp = Join-Path ([System.IO.Path]::GetTempPath()) 'AT-Reporting-Centre.aspx'
    Copy-Item $page $tmp -Force
    try {
        $f = Add-PnPFile -Path $tmp -Folder $Folder -Connection $conn
        Write-Host "Uploaded page: $($SiteUrl.Substring(0, $SiteUrl.IndexOf('/', 8)))$($f.ServerRelativeUrl)"
    } catch {
        Write-Warning "Upload of the .aspx page failed: $($_.Exception.Message)"
        Write-Warning 'The site probably blocks custom script. See DEPLOY-AND-TEST.md, step 2, then re-run with -SkipLists.'
    } finally { Remove-Item $tmp -ErrorAction SilentlyContinue }
}
