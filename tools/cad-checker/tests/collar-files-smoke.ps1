$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$testDirectory = Join-Path ([IO.Path]::GetTempPath()) ('DrillOps-collar-files-compile-' + [Guid]::NewGuid().ToString('N'))
$testExecutable = Join-Path $testDirectory 'CollarCorrectionFiles.Tests.exe'
New-Item -ItemType Directory -Path $testDirectory | Out-Null
try {
    $arguments = @('/nologo', '/target:exe', '/main:CollarCorrectionFilesTests', '/platform:x64', '/langversion:5', '/utf8output',
      ('/out:' + $testExecutable), '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Web.Extensions.dll',
      (Join-Path $sourceRoot 'CollarCorrectionFiles.cs'), (Join-Path $PSScriptRoot 'CollarCorrectionFiles.Tests.cs'))
    & $compiler @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Native collar file test compilation failed.' }
    & $testExecutable
    if ($LASTEXITCODE -ne 0) { throw 'Native collar file tests failed.' }
}
finally {
    Remove-Item -LiteralPath $testExecutable -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $testDirectory -Force -ErrorAction SilentlyContinue
}
