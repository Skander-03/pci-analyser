# ===========================================================================
# build.ps1 -- Script de build PCI Analyser Desktop V4
# Produit : dist\PCI_Analyser.exe (fichier unique, autonome)
# Usage   : .\build.ps1  (depuis PCI-analyserV4)
# ===========================================================================

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  PCI Analyser -- Build Desktop V4"       -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# -- 1. Verifier Python -------------------------------------------------------
$python = "python"
try {
    $pyVer = & $python --version 2>&1
    Write-Host "[OK] Python : $pyVer" -ForegroundColor Green
} catch {
    Write-Host "[ERREUR] Python introuvable dans le PATH." -ForegroundColor Red
    exit 1
}

# -- 2. Creer / utiliser un venv ----------------------------------------------
$venvDir = Join-Path $PSScriptRoot ".venv"
if (-not (Test-Path "$venvDir\Scripts\python.exe")) {
    Write-Host "[INFO] Creation du venv..." -ForegroundColor Yellow
    & $python -m venv $venvDir
}
$pip    = "$venvDir\Scripts\pip.exe"
$python = "$venvDir\Scripts\python.exe"
Write-Host "[OK] venv : $venvDir" -ForegroundColor Green

# -- 3. Installer les dependances ---------------------------------------------
Write-Host ""
Write-Host "[INFO] Installation des dependances..." -ForegroundColor Yellow
& $pip install -r requirements_desktop.txt --quiet
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERREUR] pip install a echoue." -ForegroundColor Red
    exit 1
}
Write-Host "[OK] Dependances installees." -ForegroundColor Green

# -- 4. Verifier l'icone ------------------------------------------------------
if (-not (Test-Path "icon.ico")) {
    Write-Host "[WARN] icon.ico absent -- icone par defaut PyInstaller utilisee." -ForegroundColor Yellow
} else {
    Write-Host "[OK] icon.ico trouve." -ForegroundColor Green
}

# -- 5. Nettoyer les anciens builds -------------------------------------------
Write-Host ""
Write-Host "[INFO] Nettoyage..." -ForegroundColor Yellow
if (Test-Path "dist\PCI_Analyser.exe") { Remove-Item -Force "dist\PCI_Analyser.exe" }
if (Test-Path "build")                 { cmd /c "rd /s /q build" 2>$null }
Write-Host "[OK] Nettoyage termine." -ForegroundColor Green

# -- 6. Lancer PyInstaller ----------------------------------------------------
Write-Host ""
Write-Host "[INFO] Build PyInstaller (2-5 min)..." -ForegroundColor Yellow
& $python -m PyInstaller pci_analyser.spec --noconfirm
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERREUR] PyInstaller a echoue. Voir les logs ci-dessus." -ForegroundColor Red
    exit 1
}

# -- 7. Resultat --------------------------------------------------------------
$exePath = Join-Path $PSScriptRoot "dist\PCI_Analyser.exe"
if (Test-Path $exePath) {
    $sizeMB = [math]::Round((Get-Item $exePath).Length / 1MB, 1)
    Write-Host ""
    Write-Host "========================================" -ForegroundColor Green
    Write-Host "  BUILD REUSSI !" -ForegroundColor Green
    Write-Host "  Exe  : dist\PCI_Analyser.exe ($sizeMB MB)" -ForegroundColor Green
    Write-Host "  --> Un seul fichier a distribuer. Au premier lancement," -ForegroundColor Green
    Write-Host "      un dossier data\ est cree a cote de l'exe (projets, uploads, DB)." -ForegroundColor Green
    Write-Host "========================================" -ForegroundColor Green
} else {
    Write-Host "[ERREUR] L'exe n'a pas ete genere." -ForegroundColor Red
    exit 1
}
