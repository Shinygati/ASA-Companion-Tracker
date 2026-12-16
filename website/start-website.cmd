@echo off
title ASA Companion Tracker website
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 18 or newer from nodejs.org first. & pause & exit /b 1)
node server.js
pause
