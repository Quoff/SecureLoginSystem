param(
    [Parameter(Mandatory = $true)]
    [string]$Root
)

$ErrorActionPreference = 'Stop'
try {
    $resolvedRoot = [System.IO.Path]::GetPathRoot([System.IO.Path]::GetFullPath($Root))
    if ([string]::IsNullOrWhiteSpace($resolvedRoot) -or $resolvedRoot -notmatch '^[A-Za-z]:\\$') {
        throw 'Backup root must be a mounted Windows drive.'
    }
    $driveLetter = $resolvedRoot.Substring(0, 1)
    $volume = Get-Volume -DriveLetter $driveLetter -ErrorAction Stop
    $drive = [System.IO.DriveInfo]::new($resolvedRoot)
    $identity = [string]$volume.UniqueId
    if (-not $drive.IsReady -or [string]::IsNullOrWhiteSpace($identity)) {
        throw 'Backup volume is not ready or has no stable identity.'
    }
    [Console]::Out.Write((@{
        root = $resolvedRoot
        id = $identity
        ready = $true
    } | ConvertTo-Json -Compress))
}
catch {
    [Console]::Error.WriteLine('Configured backup volume could not be verified.')
    exit 1
}
