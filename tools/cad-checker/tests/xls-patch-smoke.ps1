$ErrorActionPreference = 'Stop'
$sourceRoot = Split-Path -Parent $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$testDirectory = Join-Path ([IO.Path]::GetTempPath()) ('DrillOps-xls-patch-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $testDirectory | Out-Null
$executable = Join-Path $testDirectory 'XlsPatch.Tests.exe'
$compilerArguments = @('/nologo','/target:exe','/main:CollarXlsFixtureTests','/platform:x64','/langversion:5',('/out:'+$executable),
 '/reference:System.dll','/reference:System.Core.dll','/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll',
 '/reference:System.Net.Http.dll','/reference:System.Web.Extensions.dll','/reference:Microsoft.CSharp.dll',
 '/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll','/reference:System.Xml.dll') +
 @(Get-ChildItem -LiteralPath $sourceRoot -Filter '*.cs' -File | ForEach-Object FullName) + @((Join-Path $PSScriptRoot 'CollarXlsFixture.Tests.cs'))
try {
 & $compiler @compilerArguments
 if($LASTEXITCODE -ne 0){throw 'XLS fixture test compilation failed.'}
 & $executable
 if($LASTEXITCODE -ne 0){throw 'XLS fixture test failed.'}
} finally {
 Remove-Item -LiteralPath $executable -Force -ErrorAction SilentlyContinue
 Remove-Item -LiteralPath $testDirectory -Force -ErrorAction SilentlyContinue
}
