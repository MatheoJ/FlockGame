# Kill any process using port 2567 (Colyseus server)
$connections = Get-NetTCPConnection -LocalPort 2567 -ErrorAction SilentlyContinue
if ($connections) {
    $pids = $connections | Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($pid in $pids) {
        $proc = Get-Process -Id $pid -ErrorAction SilentlyContinue
        if ($proc) {
            Write-Host "Killing $($proc.ProcessName) (PID $pid) on port 2567"
            Stop-Process -Id $pid -Force
        }
    }
} else {
    Write-Host "Nothing running on port 2567"
}
