$ErrorActionPreference = 'Stop'

try {
    $project = Split-Path -Parent $PSScriptRoot
    $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    $launcher = Join-Path $project 'start.bat'
    $icon = Join-Path $project 'public\unfiltered.ico'

    if (-not $desktop -or -not (Test-Path -LiteralPath $desktop -PathType Container)) {
        throw 'The Windows desktop folder is unavailable.'
    }
    if (-not (Test-Path -LiteralPath $launcher -PathType Leaf) -or
        -not (Test-Path -LiteralPath $icon -PathType Leaf)) {
        throw 'Extract the entire Unfiltered folder first.'
    }

    $shell = New-Object -ComObject WScript.Shell
    $linkPath = Join-Path $desktop 'Unfiltered.lnk'
    $description = 'Open the Unfiltered journal'
    $shortcut = $shell.CreateShortcut($linkPath)
    if ((Test-Path -LiteralPath $linkPath) -and $shortcut.Description -ne $description) {
        throw 'An existing desktop shortcut already uses the name Unfiltered.'
    }

    $shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\cmd.exe'
    $shortcut.Arguments = '/d /s /c ""{0}""' -f $launcher
    $shortcut.WorkingDirectory = $project
    $shortcut.IconLocation = "$icon,0"
    $shortcut.Description = $description
    $shortcut.Save()
    Write-Output 'Created the Unfiltered desktop shortcut.'
} catch {
    Write-Output "Desktop shortcut could not be created. $($_.Exception.Message) You can still use start.bat."
    exit 1
}
