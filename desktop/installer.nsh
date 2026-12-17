; Minin installer lifecycle hooks.
; Ask the running app to quit through Electron's single-instance IPC first.
; Only if it does not exit within 20 seconds, close that Minin process as a fallback.
!macro customInit
  nsExec::ExecToLog 'powershell.exe -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -Command "$$p = Get-CimInstance Win32_Process | Where-Object { $$_.Name -eq ''Minin.exe'' } | Select-Object -First 1; if ($$p) { Start-Process -FilePath $$p.ExecutablePath -ArgumentList ''--installer-shutdown'' -WindowStyle Hidden; try { Wait-Process -Id $$p.ProcessId -Timeout 20 -ErrorAction Stop } catch {}; if (Get-Process -Id $$p.ProcessId -ErrorAction SilentlyContinue) { Stop-Process -Id $$p.ProcessId -Force } }"'
!macroend
