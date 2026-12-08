param([string]$OutputPath = (Join-Path $PSScriptRoot 'DrillOps-CAD-QAQC-win-x64.zip'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$packageRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$packageOutput = [IO.Path]::GetFullPath($OutputPath)
if (Test-Path -LiteralPath $packageOutput) { throw 'The output ZIP already exists. Choose another output filename.' }
$names = @(
  'DrillOps CAD QAQC.exe','app.manifest','build-gui.ps1','package.ps1','runtime-win-x64.zip',
  'profiles.mjs','runner.mjs','bridge.mjs','run-cli.mjs','correction-cli.mjs','README.md','THIRD-PARTY-NOTICES.txt',
  'DrillOpsCadChecker.cs','CollarCorrections.cs','CollarCorrectionFiles.cs','CollarXlsPatch.cs',
  'engine/audit_bore_tails.mjs','engine/audit_combined.mjs','engine/build_combined_audit_report.mjs',
  'engine/cad-collar-patch.mjs','engine/cad-empty-blocks.mjs','engine/cad-dynamic-guids.mjs','engine/collar-corrections.mjs','engine/portable-workbook.mjs',
  'engine/verify_audit_report.mjs','engine/xlsx-cell-patch.mjs',
  'tests/bridge.test.mjs','tests/cad-empty-blocks.test.mjs','tests/cad-dynamic-guids.test.mjs','tests/carborough-engine.test.mjs','tests/checklist-smoke.ps1',
  'tests/ChecklistState.Tests.cs','tests/collar-corrections.test.mjs','tests/collar-files-smoke.ps1',
  'tests/CollarCorrectionFiles.Tests.cs','tests/CollarCorrectionState.Tests.cs','tests/CollarXlsFixture.Tests.cs',
  'tests/runner.test.mjs','tests/tails-engine.test.mjs','tests/xls-patch-smoke.ps1','tests/xlsx-cell-patch.test.mjs'
)
$files = @($names | ForEach-Object { Get-Item -LiteralPath (Join-Path $packageRoot $_) })
$checksumText = ($files | ForEach-Object { (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash + '  ' + $_.FullName.Substring($packageRoot.Length + 1).Replace('\','/') }) -join "`n"
$checksums = Join-Path $packageRoot 'checksums.sha256'
[IO.File]::WriteAllText($checksums, $checksumText + "`n", (New-Object Text.UTF8Encoding($false)))
$files += Get-Item -LiteralPath $checksums
$archive = [IO.Compression.ZipFile]::Open($packageOutput, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($file in $files) {
    $entryName = 'DrillOps-CAD-QAQC/' + $file.FullName.Substring($packageRoot.Length + 1).Replace('\','/')
    $compression = if ($file.Extension -eq '.zip') { [IO.Compression.CompressionLevel]::NoCompression } else { [IO.Compression.CompressionLevel]::Optimal }
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $file.FullName, $entryName, $compression) | Out-Null
  }
} finally { $archive.Dispose() }
Get-Item -LiteralPath $packageOutput | Select-Object FullName,Length
Get-FileHash -LiteralPath $packageOutput -Algorithm SHA256
