@echo off
rem LazyBicep tests: a fake Azure CLI. Logs the call and answers from tests\fakes\fake.ps1; never reaches Azure.
powershell -NoProfile -File "%~dp0fake.ps1" az %*
exit /b %errorlevel%
