$ErrorActionPreference = 'Stop'
$buildRoot = $PSScriptRoot
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The Windows .NET Framework C# compiler is unavailable.' }
$arguments = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/langversion:5', '/utf8output',
  ('/win32manifest:' + (Join-Path $buildRoot 'app.manifest')),
  ('/out:' + (Join-Path $buildRoot 'DrillOps CAD QAQC.exe')),
  '/reference:System.dll', '/reference:System.Core.dll', '/reference:System.Drawing.dll',
  '/reference:System.Windows.Forms.dll', '/reference:System.Net.Http.dll', '/reference:System.Web.Extensions.dll', '/reference:Microsoft.CSharp.dll',
  '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll', '/reference:System.Xml.dll'
  ) + @(Get-ChildItem -LiteralPath $buildRoot -Filter '*.cs' -File | ForEach-Object FullName)
& $compiler @arguments
if ($LASTEXITCODE -ne 0) { throw 'CAD QAQC desktop build failed.' }
Get-Item -LiteralPath (Join-Path $buildRoot 'DrillOps CAD QAQC.exe') | Select-Object FullName,Length,LastWriteTime
