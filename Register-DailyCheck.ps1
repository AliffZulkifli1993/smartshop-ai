<#
.SYNOPSIS
  Runs the SmartShop AI daily check from Windows Task Scheduler, even when the app is closed.
.DESCRIPTION
  Creates one task for the signed-in user. No admin rights or stored password. It imports CSV files from data\inbox
  and saves alerts. It never buys, sends or deletes anything.
.EXAMPLE
  .\Register-DailyCheck.ps1 -WhatIf
.EXAMPLE
  .\Register-DailyCheck.ps1 -At 08:00
.EXAMPLE
  .\Register-DailyCheck.ps1 -Remove
#>
[CmdletBinding(SupportsShouldProcess)]
param(
    [ValidatePattern('^([01]\d|2[0-3]):[0-5]\d$')][string]$At = '08:00',
    [switch]$Remove
)
$ErrorActionPreference = 'Stop'
$name = 'SmartShop AI daily check'
if ($Remove) {
    if (-not (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue)) { Write-Host 'There is no schedule to remove.'; return }
    if ($PSCmdlet.ShouldProcess($name, 'Remove schedule')) { Unregister-ScheduledTask -TaskName $name -Confirm:$false; Write-Host 'Schedule removed.' }
    return
}
$node = (Get-Command node.exe -ErrorAction Stop).Source
$script = Join-Path $PSScriptRoot 'app\daily.mjs'
$action = New-ScheduledTaskAction -Execute $node -Argument "`"$script`"" -WorkingDirectory $PSScriptRoot
$trigger = New-ScheduledTaskTrigger -Daily -At $At
$options = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
$me = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
if ($PSCmdlet.ShouldProcess("$name at $At every day", 'Create schedule')) {
    Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $options -Principal $me -Force | Out-Null
    Write-Host "Scheduled every day at $At (this PC's time). You must be signed in to Windows."
}
