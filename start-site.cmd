@echo off
chcp 65001 >nul
title Weather site
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org and try again. & pause & exit /b 1)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || (echo Node.js is too old. Install the LTS version from https://nodejs.org and try again. & pause & exit /b 1)
start "" /min cmd /c "timeout /t 4 /nobreak >nul & start http://localhost:4310"
echo Keep this window open while using the site. Close it to stop.
node server.mjs
pause
