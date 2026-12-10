@echo off
chcp 65001 >nul
title Export Figma pour ProtoLab
cd /d "%~dp0"
where python >nul 2>nul
if errorlevel 1 goto nopython
echo.
echo Export Figma pour ProtoLab
echo ==========================
echo Collez le lien Figma : un ecran ou une section (clic droit, Copier le lien),
echo ou le lien du fichier puis le nom de la page.
echo.
set /p LIEN=Lien Figma : 
set /p PAGE=Nom de la page (Entree si le lien vise un ecran) : 
if "%PAGE%"=="" goto ecran
python export_figma.py "%LIEN%" --page "%PAGE%"
goto fin
:ecran
python export_figma.py "%LIEN%"
goto fin
:nopython
echo Python est introuvable : installez-le (python.org) ou utilisez celui de ProtoLab.
:fin
echo.
pause
