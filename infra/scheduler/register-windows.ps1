# 공고 수집 자동 실행을 Windows 작업 스케줄러에 등록한다 (수집 담당 PC 한 곳에서만).
#
#   powershell -ExecutionPolicy Bypass -File infra\scheduler\register-windows.ps1            # 등록 (하루 3번 + 매시간 감시)
#   powershell -ExecutionPolicy Bypass -File infra\scheduler\register-windows.ps1 -DryRun    # 등록할 내용만 보기
#   powershell -ExecutionPolicy Bypass -File infra\scheduler\register-windows.ps1 -Remove    # 등록 해제
#
# - B103\CollectorDaily : 정한 시각마다 collector.daily (수집 → 중복 묶기 → 원문 → 문항 → 정리 → 보고서 → 공유 DB 올리기)
# - B103\CollectorHealth: 매시간 collector.health (마지막 정상 보고서가 오래되면 알림)
# - 꺼져 있던 PC를 켜면 놓친 실행을 한 번 돌린다(StartWhenAvailable). 앞 실행이 아직 돌면 새 실행은 건너뛴다(daily.lock).
# - 현재 사용자로 로그인해 있을 때 실행한다. 로그는 services\ai\data\logs\ 에 쌓인다.
param(
    [string[]]$Times = @("07:10", "13:10", "19:10"),
    [switch]$DryRun,
    [switch]$Remove
)
$ErrorActionPreference = "Stop"
$TaskPath = "\B103\"

if ($Remove) {
    foreach ($name in @("CollectorDaily", "CollectorHealth")) {
        if (Get-ScheduledTask -TaskPath $TaskPath -TaskName $name -ErrorAction SilentlyContinue) {
            Unregister-ScheduledTask -TaskPath $TaskPath -TaskName $name -Confirm:$false
            Write-Output "해제: $TaskPath$name"
        }
    }
    return
}

$ai = (Resolve-Path (Join-Path $PSScriptRoot "..\..\services\ai")).Path
$uv = (Get-Command uv -ErrorAction Stop).Source
$logs = Join-Path $ai "data\logs"

function New-CollectorAction([string]$module, [string]$log) {
    # cmd로 감싸 로그 파일에 이어 쓴다. 한글 출력이 깨지지 않게 UTF-8로 둔다
    $cmd = "set PYTHONIOENCODING=utf-8&& `"$uv`" run python -m $module >> `"$logs\$log`" 2>&1"
    New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c $cmd" -WorkingDirectory $ai
}

$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 3)
$dailyTriggers = $Times | ForEach-Object { New-ScheduledTaskTrigger -Daily -At $_ }
$healthTrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 1)

$tasks = @(
    @{ Name = "CollectorDaily"; Action = (New-CollectorAction "collector.daily" "daily.log"); Triggers = $dailyTriggers;
       Description = "B103 공고 수집 ($($Times -join ', '))" },
    @{ Name = "CollectorHealth"; Action = (New-CollectorAction "collector.health" "health.log"); Triggers = @($healthTrigger);
       Description = "B103 공고 수집 멈춤 감시 (매시간)" }
)

foreach ($t in $tasks) {
    Write-Output "$TaskPath$($t.Name): $($t.Description)"
    Write-Output "  실행: cmd.exe $($t.Action.Arguments)"
    Write-Output "  위치: $($t.Action.WorkingDirectory)"
    if (-not $DryRun) {
        New-Item -ItemType Directory -Force $logs | Out-Null
        Register-ScheduledTask -TaskPath $TaskPath -TaskName $t.Name -Action $t.Action -Trigger $t.Triggers `
            -Settings $settings -Description $t.Description -Force | Out-Null
        Write-Output "  등록 완료"
    }
}
if ($DryRun) { Write-Output "(DryRun: 등록하지 않았습니다)" }
