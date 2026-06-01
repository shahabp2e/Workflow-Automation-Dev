# Simple Test Verification Script
# Validates all 4 phases of workflow testing

Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host " WORKFLOW TEST VERIFICATION" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# Check if results file exists
$resultsFile = ".\results\performance_test_results.json"
if (-not (Test-Path $resultsFile)) {
    Write-Host "`nERROR: Results file not found: $resultsFile" -ForegroundColor Red
    Write-Host "Please run the test first with: node index.js" -ForegroundColor Yellow
    exit 1
}

$fileInfo = Get-Item $resultsFile
$ageMinutes = [math]::Round(((Get-Date) - $fileInfo.LastWriteTime).TotalMinutes, 1)
Write-Host "`nResults file age: $ageMinutes minutes" -ForegroundColor Gray

if ($ageMinutes -gt 60) {
    Write-Host "WARNING: Results may be stale (older than 1 hour)" -ForegroundColor Yellow
}

Write-Host "`nLoading results..." -ForegroundColor Cyan
$results = Get-Content $resultsFile | ConvertFrom-Json

# ==========================================
# PHASE 1: YAML VERIFICATION (COMPILATION)
# ==========================================
Write-Host "`n========================================" -ForegroundColor Blue
Write-Host " PHASE 1: YAML VERIFICATION" -ForegroundColor Blue
Write-Host "========================================" -ForegroundColor Blue

$totalAttempted = $results.totalAttempted
$verificationFailed = if ($results.verificationFailed) { $results.verificationFailed.Count } else { 0 }
$verificationPassed = $totalAttempted - $verificationFailed

Write-Host "Total YAMLs Checked: $totalAttempted"
Write-Host "PASSED: $verificationPassed" -ForegroundColor Green
Write-Host "FAILED: $verificationFailed" -ForegroundColor $(if ($verificationFailed -gt 0) { "Red" } else { "Gray" })

if ($verificationFailed -gt 0) {
    Write-Host "`nFailed Verifications:" -ForegroundColor Red
    $results.verificationFailed | Select-Object -First 5 | ForEach-Object {
        Write-Host "  - $($_.testCase): $($_.error)" -ForegroundColor Red
    }
    if ($verificationFailed -gt 5) {
        Write-Host "  ... and $($verificationFailed - 5) more" -ForegroundColor Gray
    }
}

# ==========================================
# PHASE 2: DEPLOYMENT
# ==========================================
Write-Host "`n========================================" -ForegroundColor Blue
Write-Host " PHASE 2: DEPLOYMENT" -ForegroundColor Blue
Write-Host "========================================" -ForegroundColor Blue

$totalDeployed = $results.totalDeployed
$deploymentFailed = if ($results.deploymentFailed) { $results.deploymentFailed.Count } else { 0 }
$deploymentSuccess = $totalDeployed - $deploymentFailed

Write-Host "Total Deployments: $totalDeployed"
Write-Host "SUCCESS: $deploymentSuccess" -ForegroundColor Green
Write-Host "FAILED: $deploymentFailed" -ForegroundColor $(if ($deploymentFailed -gt 0) { "Red" } else { "Gray" })

if ($deploymentFailed -gt 0) {
    Write-Host "`nFailed Deployments:" -ForegroundColor Red
    $results.deploymentFailed | Select-Object -First 5 | ForEach-Object {
        Write-Host "  - $($_.testCase): $($_.error)" -ForegroundColor Red
    }
    if ($deploymentFailed -gt 5) {
        Write-Host "  ... and $($deploymentFailed - 5) more" -ForegroundColor Gray
    }
}

# ==========================================
# PHASE 3: ACTIVATION
# ==========================================
Write-Host "`n========================================" -ForegroundColor Blue
Write-Host " PHASE 3: ACTIVATION" -ForegroundColor Blue
Write-Host "========================================" -ForegroundColor Blue

$activationAttempts = if ($results.activationResults) { $results.activationResults.Count } else { 0 }
$activationSuccess = 0
$activationFailed = 0
$activationTimeout = 0

if ($results.activationResults) {
    $results.activationResults | ForEach-Object {
        if ($_.success -eq $true) {
            $activationSuccess++
        } elseif ($_.timeout -eq $true) {
            $activationTimeout++
        } else {
            $activationFailed++
        }
    }
}

Write-Host "Total Activations: $activationAttempts"
Write-Host "SUCCESS: $activationSuccess" -ForegroundColor Green
Write-Host "FAILED: $activationFailed" -ForegroundColor $(if ($activationFailed -gt 0) { "Red" } else { "Gray" })
Write-Host "TIMEOUT: $activationTimeout" -ForegroundColor $(if ($activationTimeout -gt 0) { "Yellow" } else { "Gray" })

if ($activationFailed -gt 0) {
    Write-Host "`nFailed Activations:" -ForegroundColor Red
    $results.activationResults | Where-Object { $_.success -eq $false -and $_.timeout -ne $true } | Select-Object -First 5 | ForEach-Object {
        Write-Host "  - $($_.workflowId): $($_.status)" -ForegroundColor Red
    }
}

if ($activationTimeout -gt 0) {
    Write-Host "`nTimeout Activations:" -ForegroundColor Yellow
    $results.activationResults | Where-Object { $_.timeout -eq $true } | Select-Object -First 5 | ForEach-Object {
        Write-Host "  - $($_.workflowId): Status=$($_.status)" -ForegroundColor Yellow
    }
}

# ==========================================
# PHASE 4: FINAL STATUS
# ==========================================
Write-Host "`n========================================" -ForegroundColor Blue
Write-Host " PHASE 4: FINAL STATUS" -ForegroundColor Blue
Write-Host "========================================" -ForegroundColor Blue

$workflowDeployed = 0
$workflowFailed = 0
$workflowTimeout = 0

if ($results.activationResults) {
    $results.activationResults | ForEach-Object {
        if ($_.workflowDeployed -eq $true) {
            $workflowDeployed++
        } elseif ($_.timeout -eq $true) {
            $workflowTimeout++
        } else {
            $workflowFailed++
        }
    }
}

Write-Host "WORKFLOW_DEPLOYED: $workflowDeployed" -ForegroundColor Green
Write-Host "FAILED (DEPLOYMENT_FAILED/INITIALISATION_FAILED): $workflowFailed" -ForegroundColor $(if ($workflowFailed -gt 0) { "Red" } else { "Gray" })
Write-Host "TIMEOUT (Still PENDING/INITIALISING): $workflowTimeout" -ForegroundColor $(if ($workflowTimeout -gt 0) { "Yellow" } else { "Gray" })

if ($workflowFailed -gt 0) {
    Write-Host "`nFailed Workflows:" -ForegroundColor Red
    $results.activationResults | Where-Object { $_.workflowDeployed -ne $true -and $_.timeout -ne $true } | Select-Object -First 5 | ForEach-Object {
        Write-Host "  - $($_.workflowId): $($_.status)" -ForegroundColor Red
        if ($_.error) {
            Write-Host "    Error: $($_.error)" -ForegroundColor Gray
        }
    }
}

# ==========================================
# SUMMARY
# ==========================================
Write-Host "`n========================================" -ForegroundColor Cyan
Write-Host " OVERALL SUMMARY" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

Write-Host "Phase 1 (YAML Verification): $(if ($verificationFailed -eq 0) { 'ALL PASSED' } else { "$verificationFailed FAILED" })" -ForegroundColor $(if ($verificationFailed -eq 0) { "Green" } else { "Red" })
Write-Host "Phase 2 (Deployment): $(if ($deploymentFailed -eq 0) { 'ALL PASSED' } else { "$deploymentFailed FAILED" })" -ForegroundColor $(if ($deploymentFailed -eq 0) { "Green" } else { "Red" })
Write-Host "Phase 3 (Activation): $(if ($activationFailed -eq 0) { 'ALL PASSED' } else { "$activationFailed FAILED, $activationTimeout TIMEOUT" })" -ForegroundColor $(if ($activationFailed -eq 0) { "Green" } else { "Yellow" })
Write-Host "Phase 4 (Final Status): $workflowDeployed DEPLOYED, $workflowTimeout TIMEOUT, $workflowFailed FAILED" -ForegroundColor $(if ($workflowFailed -eq 0 -and $workflowTimeout -eq 0) { "Green" } else { "Yellow" })

Write-Host "`nReports Location: .\results\" -ForegroundColor Cyan
Write-Host "  - performance_test_results.json" -ForegroundColor Gray
Write-Host "  - Testing_Report_KWALA_Feature_Matrix.xlsx" -ForegroundColor Gray
Write-Host "  - performance_report.html" -ForegroundColor Gray

Write-Host "`n========================================`n" -ForegroundColor Cyan
