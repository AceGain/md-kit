# WiX supplies localized databases. Ship only the base with embedded UI transforms.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$English,
    [string]$BaseMsi = $English,
    [Parameter(Mandatory)][string]$Output
)
$ErrorActionPreference = 'Stop'
$installer = New-Object -ComObject WindowsInstaller.Installer
$English = (Resolve-Path -LiteralPath $English).Path
$BaseMsi = (Resolve-Path -LiteralPath $BaseMsi).Path
$Output = [IO.Path]::GetFullPath($Output, $PWD.Path)
if ($English -notmatch '_en-US\.msi$' -or $Output -match '_[a-z]{2}-[a-z]{2}\.msi$' -or $BaseMsi -eq $Output) {
    throw 'Expected an English input and a separate language-neutral output filename'
}
$work = [IO.Directory]::CreateTempSubdirectory('mdkit-msi-').FullName
function Read-MsiValue($db, $sql) {
    $view = $db.OpenView($sql)
    [void]$view.Execute()
    while ($row = $view.Fetch()) { $row.StringData(1) }
    [void]$view.Close()
}
function Get-MsiProperty($db, $name) {
    Read-MsiValue $db "SELECT Value FROM Property WHERE Property='$name'"
}
function Assert-Translation($db, $transform) {
    # ViewTransform + ChangeCodePage. Reject payload, identity and installer logic changes.
    $db.ApplyTransform($transform, 288)
    $view = $db.OpenView('SELECT * FROM `_TransformView`')
    $view.Execute()
    while ($row = $view.Fetch()) {
        $column = $row.StringData(1) + '.' + $row.StringData(2)
        if ($column -eq 'Property.Value' -and $row.StringData(3) -eq 'ProductLanguage') { continue }
        if ($column -notin 'Control.Text','Control.Help','Dialog.Title','RadioButton.Text','UIText.Text','Error.Message','ActionText.Description','ActionText.Template') {
            throw "Non-localizable change in MSI transform: $column $($row.StringData(3))"
        }
    }
    $view.Close()
}

$source = $installer.OpenDatabase($English, 0)
$code = Get-MsiProperty $source 'ProductCode'
if ($code -notmatch '^\{[0-9A-F-]{36}\}$') { throw 'Invalid ProductCode' }
$dest = Join-Path $work 'output.msi'
Copy-Item -LiteralPath $BaseMsi -Destination $dest
$base = $installer.OpenDatabase($dest, 1)
foreach ($field in 'ProductVersion','ProductName','UpgradeCode','ProductLanguage') {
    if ((Get-MsiProperty $source $field) -ne (Get-MsiProperty $base $field)) { throw "Mismatched $field" }
}
$product = Get-MsiProperty $base 'ProductCode'
$arch = $base.SummaryInformation(0).Property(7).Split(';')[0]
if ($arch -notin 'x64','Arm64' -or (Get-MsiProperty $base 'ProductLanguage') -ne '1033') { throw 'Invalid MSI base' }
$locales = [ordered]@{ 'zh-CN' = '2052'; 'zh-TW' = '1028' }
foreach ($locale in $locales.Keys) {
    $id = $locales[$locale]
    $localized = Join-Path $work "$id.msi"
    Copy-Item -LiteralPath ($English -replace '_en-US\.msi$', "_$locale.msi") -Destination $localized
    $db = $installer.OpenDatabase($localized, 1)
    if ((Get-MsiProperty $db 'ProductLanguage') -ne $id) { throw "Missing language $locale" }
    # WiX generates a different ProductCode per link. Translations must not change it.
    $view = $db.OpenView("UPDATE Property SET Value='$code' WHERE Property='ProductCode'")
    $view.Execute()
    $view.Close()
    $mst = Join-Path $work "$id.mst"
    if (!$db.GenerateTransform($source, $mst)) { throw "Empty language transform: $locale" }
    $db.CreateTransformSummaryInfo($source, $mst, 32, 0)
    Assert-Translation ($installer.OpenDatabase($BaseMsi, 0)) $mst
    $view = $base.OpenView('SELECT `Name`,`Data` FROM `_Storages`')
    $view.Execute()
    $record = $installer.CreateRecord(2)
    $record.StringData(1) = $id
    $record.SetStream(2, $mst)
    $view.Modify(3, $record)
    $view.Close()
}
$summary = $base.SummaryInformation(2)
$summary.Property(7) = "$arch;1033,2052,1028"
$summary.Property(9) = [guid]::NewGuid().ToString('B').ToUpperInvariant()
$summary.Persist()
$base.Commit()
[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($summary)
[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($base)
$source = $view = $record = $db = $null
[GC]::Collect()
[GC]::WaitForPendingFinalizers()
$labels = @{ '1033' = 'Add mdkit-cli to the system PATH'; '2052' = '将 mdkit-cli 添加到系统 PATH'; '1028' = '將 mdkit-cli 加入系統 PATH' }
foreach ($id in $labels.Keys) {
    $db = $installer.OpenDatabase($dest, 0)
    if ($db.SummaryInformation(0).Property(7) -ne "$arch;1033,2052,1028") { throw 'Incorrect MSI languages' }
    if ($id -ne '1033') { $db.ApplyTransform(":$id", 0) }
    $label = Read-MsiValue $db 'SELECT `Text` FROM `Control` WHERE `Dialog_`=''MDKitPathDlg'' AND `Control`=''PathCheck'''
    if ($label -cne $labels[$id] -or (Get-MsiProperty $db 'ProductLanguage') -ne $id -or (Get-MsiProperty $db 'ProductCode') -ne $product) {
        throw "MSI language check failed for $id"
    }
    Write-Host "$arch $id $label"
}
Copy-Item -LiteralPath $dest -Destination $Output -Force
$db = $null
[GC]::Collect()
[GC]::WaitForPendingFinalizers()
foreach ($name in 'output.msi','2052.msi','1028.msi','2052.mst','1028.mst') {
    Remove-Item -LiteralPath (Join-Path $work $name) -Force
}
Remove-Item -LiteralPath $work
