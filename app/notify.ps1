# Shows one Windows notification. The text comes from environment variables, so it is never run as a command.
$ErrorActionPreference = 'Stop'
try {
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
    $safe = { param($text) [Security.SecurityElement]::Escape(($text -replace '[\x00-\x08\x0B\x0C\x0E-\x1F]', '')) }
    $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
    $xml.LoadXml("<toast activationType=`"protocol`" launch=`"$(& $safe $env:SMARTSHOP_LINK)`"><visual><binding template=`"ToastGeneric`"><text>$(& $safe $env:SMARTSHOP_TITLE)</text><text>$(& $safe $env:SMARTSHOP_TEXT)</text></binding></visual></toast>")
    # Windows needs a registered app name. This is the built-in one for PowerShell, so no registry change is needed.
    $app = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
    $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($app)
    # The status is empty until the first notification, so only a clear "Disabled..." answer counts as blocked.
    $setting = try { [string]$notifier.Setting } catch { '' }
    if ($setting -like 'Disabled*') { Write-Output "BLOCKED $setting"; exit 2 }
    $notifier.Show((New-Object Windows.UI.Notifications.ToastNotification $xml))
    Start-Sleep -Milliseconds 500
    Write-Output 'SENT'
} catch { Write-Output "FAILED $($_.Exception.Message)"; exit 1 }
