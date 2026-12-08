$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The Windows .NET Framework C# compiler is unavailable.' }

# Only a console test entry point is run. The native GUI and audit runner never start.
# Generated binaries stay in a unique temporary folder outside the portable package.
$testDirectory = Join-Path ([IO.Path]::GetTempPath()) ('DrillOps-checklist-smoke-' + [Guid]::NewGuid().ToString('N'))
$testExecutable = Join-Path $testDirectory 'ChecklistState.Tests.exe'
New-Item -ItemType Directory -Path $testDirectory | Out-Null
try {
    $arguments = @('/nologo', '/target:exe', '/main:ChecklistStateTests', '/platform:x64', '/langversion:5', '/utf8output',
      ('/out:' + $testExecutable),
      '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Drawing.dll',
      '/reference:System.Windows.Forms.dll', '/reference:System.Net.Http.dll', '/reference:System.Web.Extensions.dll',
      '/reference:Microsoft.CSharp.dll', '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll', '/reference:System.Xml.dll'
      ) + @(Get-ChildItem -LiteralPath $sourceRoot -Filter '*.cs' -File | ForEach-Object FullName) +
      @(Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.Tests.cs' -File | ForEach-Object FullName)
    & $compiler @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Checklist regression test compilation failed.' }
    & $testExecutable
    if ($LASTEXITCODE -ne 0) { throw 'Checklist regression tests failed.' }
}
finally {
    # Delete only the exact generated file and its now-empty unique folder.
    Remove-Item -LiteralPath $testExecutable -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $testDirectory -Force -ErrorAction SilentlyContinue
}
