@echo off
title Circuit Builder
cd /d "%~dp0"
where node >nul 2>nul || (echo Circuit Builder needs Node.js: https://nodejs.org & pause & exit /b)
node server.mjs --open
if errorlevel 1 pause
