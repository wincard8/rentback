@echo off
setlocal
cd /d "%~dp0"

rem Keep esbuild/Vite temporary files inside the project. Some environments
rem deny write/delete access to the system TEMP directory, which breaks Vite's
rem dependency optimizer and leaves the page stuck on an error overlay.
if not exist ".tmp" mkdir ".tmp"
set "TEMP=%CD%\.tmp"
set "TMP=%CD%\.tmp"

set "LOCAL_NODE_DIR=C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin"
set "LOCAL_PNPM=C:\Users\Administrator\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs"

if exist "%LOCAL_NODE_DIR%\node.exe" (
  if not exist "node_modules\vite\package.json" (
    echo Installing dependencies...
    "%LOCAL_NODE_DIR%\node.exe" "%LOCAL_PNPM%" install
    if errorlevel 1 (
      echo Dependency installation failed.
      pause
      exit /b 1
    )
  )
  set "PATH=%LOCAL_NODE_DIR%;%PATH%"
  "%LOCAL_NODE_DIR%\node.exe" "%LOCAL_PNPM%" dev --host 127.0.0.1 --port 5173
  exit /b %errorlevel%
)

where pnpm >nul 2>nul
if errorlevel 1 (
  echo Node.js 20.19+ and pnpm are required.
  echo Install them, then run: pnpm install ^&^& pnpm dev
  pause
  exit /b 1
)

if not exist "node_modules\vite\package.json" (
  echo Installing dependencies...
  call pnpm install
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

call pnpm dev --host 127.0.0.1 --port 5173
