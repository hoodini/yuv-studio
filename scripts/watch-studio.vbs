' Runs watch-studio.ps1 with no window (a scheduled PowerShell flashes one). Waits, so checks never overlap.
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
WScript.Quit CreateObject("WScript.Shell").Run("powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & folder & "\watch-studio.ps1""", 0, True)
