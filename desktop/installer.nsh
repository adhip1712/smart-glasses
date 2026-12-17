; Minin installer lifecycle hooks.
; This must run in preInit: electron-builder checks for running app instances
; immediately after preInit and before customInit.
; Request a normal Electron single-instance shutdown, then force-close only
; the Minin process if it has not exited after the timeout.
!macro preInit
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command "$$p = Get-CimInstance Win32_Process | Where-Object { $$_.Name -eq ''Minin.exe'' } | Select-Object -First 1; if ($$p) { Start-Process -FilePath $$p.ExecutablePath -ArgumentList ''--installer-shutdown'' -WindowStyle Hidden; try { Wait-Process -Id $$p.ProcessId -Timeout 20 -ErrorAction Stop } catch {}; if (Get-Process -Id $$p.ProcessId -ErrorAction SilentlyContinue) { Stop-Process -Id $$p.ProcessId -Force } }"'
!macroend
