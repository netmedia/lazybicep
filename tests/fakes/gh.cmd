@echo off
rem LazyBicep tests: a fake GitHub CLI (never signed in). Logs the call; never reaches GitHub.
powershell -NoProfile -File "%~dp0fake.ps1" gh %*
exit /b %errorlevel%
