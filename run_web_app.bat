taskkill /f /im node.exe
start /b npx serve www
timeout /t 2 /nobreak > nul
start http://localhost:3000