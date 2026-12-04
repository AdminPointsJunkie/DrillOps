param([string]$OutputPath = (Join-Path $PSScriptRoot 'DrillOps-CAD-QAQC-win-x64.zip'))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$packageRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$packageOutput = [IO.Path]::GetFullPath($OutputPath)
if (Test-Path -LiteralPath $packageOutput) { throw 'The output ZIP already exists. Choose another output filename.' }
$names = @('DrillOps CAD QAQC.exe','DrillOpsCadChecker.cs','app.manifest','build-gui.ps1','package.ps1','runtime-win-x64.zip','profiles.mjs','runner.mjs','bridge.mjs','run-cli.mjs','README.md','THIRD-PARTY-NOTICES.txt')
$files = @($names | ForEach-Object { Get-Item -LiteralPath (Join-Path $packageRoot $_) })
$files += @(Get-ChildItem -LiteralPath (Join-Path $packageRoot 'engine') -File)
$files += @(Get-ChildItem -LiteralPath (Join-Path $packageRoot 'tests') -File)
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
