param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('protect', 'unprotect')]
    [string]$Mode,
    [Parameter(Mandatory = $true)]
    [string]$KeyFile
)

$ErrorActionPreference = 'Stop'

try {
    Add-Type -AssemblyName System.Security
    $entropy = [System.Text.Encoding]::UTF8.GetBytes('DymoniteLibraryBackupKey-v1')
    if ($Mode -eq 'protect') {
        $reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput())
        $encoded = $reader.ReadToEnd()
        $key = [Convert]::FromBase64String($encoded)
        if ($key.Length -ne 32) { throw 'Invalid key length.' }
        $protected = [System.Security.Cryptography.ProtectedData]::Protect(
            $key,
            $entropy,
            [System.Security.Cryptography.DataProtectionScope]::CurrentUser
        )
        $stream = [System.IO.File]::Open(
            $KeyFile,
            [System.IO.FileMode]::CreateNew,
            [System.IO.FileAccess]::Write,
            [System.IO.FileShare]::None
        )
        try {
            $stream.Write($protected, 0, $protected.Length)
            $stream.Flush($true)
        }
        finally { $stream.Dispose() }

        # Restrict the DPAPI blob to the designated Windows account.
        $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
        $acl = [System.Security.AccessControl.FileSecurity]::new()
        $acl.SetAccessRuleProtection($true, $false)
        $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
            $identity,
            [System.Security.AccessControl.FileSystemRights]::FullControl,
            [System.Security.AccessControl.AccessControlType]::Allow
        )
        $acl.AddAccessRule($rule)
        [System.IO.File]::SetAccessControl($KeyFile, $acl)
        [Array]::Clear($key, 0, $key.Length)
        [Array]::Clear($protected, 0, $protected.Length)
    }
    else {
        $protected = [System.IO.File]::ReadAllBytes($KeyFile)
        $key = [System.Security.Cryptography.ProtectedData]::Unprotect(
            $protected,
            $entropy,
            [System.Security.Cryptography.DataProtectionScope]::CurrentUser
        )
        if ($key.Length -ne 32) { throw 'Invalid key length.' }
        [Console]::Out.Write([Convert]::ToBase64String($key))
        [Array]::Clear($key, 0, $key.Length)
        [Array]::Clear($protected, 0, $protected.Length)
    }
}
catch {
    # Never emit exception details: they can contain local paths or process data.
    [Console]::Error.WriteLine('DPAPI operation failed.')
    exit 1
}
