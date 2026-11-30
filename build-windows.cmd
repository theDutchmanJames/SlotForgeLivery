@echo off
rem Build the Windows portable app and installer (x64).
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or newer, then run this builder again.
  pause
  exit /b 1
)
rem The builder is TypeScript that Node 24 or newer runs directly; older versions cannot start it.
for /f %%v in ('node -p "parseInt(process.versions.node)"') do set "LIVERY_NODE=%%v"
if %LIVERY_NODE% LSS 24 (
  echo Livery needs Node.js 24 or newer; this computer has Node.js %LIVERY_NODE%. Install Node.js 24, then run this builder again.
  pause
  exit /b 1
)
node scripts\build-desktop.cts windows %*
