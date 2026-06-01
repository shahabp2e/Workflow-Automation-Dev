#!/usr/bin/env pwsh
# Comprehensive Test Verification Script
# Monitors and validates all 4 phases of workflow testing

Write-Host "`n=======================================" -ForegroundColor Cyan
Write-Host "WORKFLOW TEST VERIFICATION" -ForegroundColor Cyan
Write-Host "=======================================" -ForegroundColor Cyan

# Wait for test to complete
Write-Host "`nWaiting for test to complete..." -ForegroundColor Yellow
Write-Host "   (This may take 10-20 minutes for 20 workflows)`n"

# Check if test is still running
$processRunning = Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "*node.exe*" }
if ($processRunning) {
    Write-Host "[OK] Test is running (PID: $($processRunning.Id))" -ForegroundColor Green
} else {
    Write-Host "[WARN] Test process not found - may have completed" -ForegroundColor Yellow
}

# Check if results file exists and is recent
$resultsFile = ".\results\performance_test_results.json"
if (Test-Path $resultsFile) {
    $fileInfo = Get-Item $resultsFile
    $ageMinutes = [math]::Round(((Get-Date) - $fileInfo.LastWriteTime).TotalMinutes, 1)
    Write-Host "[OK] Results file exists (Last modified: $ageMinutes minutes ago)" -ForegroundColor Green
    
    if ($ageMinutes -lt 30) {
        Write-Host "`n[INFO] Loading results for verification...`n" -ForegroundColor Cyan
        
        $results = Get-Content $resultsFile | ConvertFrom-Json
        
        # PHASE 1: YAML VERIFICATION
        Write-Host "=======================================" -ForegroundColor Blue
        Write-Host "PHASE 1: YAML VERIFICATION (COMPILATION)" -ForegroundColor Blue
        Write-Host "=======================================" -ForegroundColor Blue
        
        $totalAttempted = $results.totalAttempted
        $verificationFailed = if ($results.verificationFailed) { $results.verificationFailed.Count } else { 0 }
        $verificationPassed = $totalAttempted - $verificationFailed
        
        Write-Host "Total YAMLs: $totalAttempted"
        Write-Host "[PASS] Verification PASSED: $verificationPassed" -ForegroundColor Green
        Write-Host "[FAIL] Verification FAILED: $verificationFailed" -ForegroundColor $(if ($verificationFailed -gt 0) { "Red" } else { "Gray" })
        
        if ($verificationFailed -gt 0) {
            Write-Host "`nFailed YAMLs:" -ForegroundColor Red
            $results.verificationFailed | ForEach-Object {
                Write-Host "  - $($_.testCase): $($_.error)" -ForegroundColor Red
            }
        }
        
        # PHASE 2: DEPLOYMENT
        Write-Host "`n=======================================" -ForegroundColor Blue
        Write-Host "PHASE 2: DEPLOYMENT" -ForegroundColor Blue
        Write-Host "=======================================" -ForegroundColor Blue
        
        $totalDeployments = $totalAttempted - $verificationFailed
        $deploymentSuccess = $results.totalSuccessful
        $deploymentFailed = $results.totalFailed
        
        Write-Host "Total Deployments: $totalDeployments"
        Write-Host "✅ Deployment SUCCESS: $deploymentSuccess" -ForegroundColor Green
        Write-Host "❌ Deployment FAILED: $deploymentFailed" -ForegroundColor $(if ($deploymentFailed -gt 0) { "Red" } else { "Gray" })
        
        if ($deploymentFailed -gt 0) {
            Write-Host "`nFailed Deployments:" -ForegroundColor Red
            $results.failed | Select-Object -First 5 | ForEach-Object {
                Write-Host "  - $($_.workflowName) ($($_.testCase))" -ForegroundColor Red
                Write-Host "    Error: $($_.error)" -ForegroundColor Red
            }
            if ($results.failed.Count -gt 5) {
                Write-Host "  ... and $($results.failed.Count - 5) more" -ForegroundColor Red
            }
        }
        
        # PHASE 3: ACTIVATION
        # PHASE 3: WORKFLOW STATUS
        Write-Host "`n=======================================" -ForegroundColor Blue
        Write-Host "PHASE 3: WORKFLOW STATUS" -ForegroundColor Blue
        Write-Host "=======================================" -ForegroundColor Blue

        $totalTracked = $results.totalPassed + $results.totalPending + $results.totalStatusFailed
        $workflowPassed = $results.totalPassed
        $workflowPending = $results.totalPending
        $workflowStatusFailed = $results.totalStatusFailed

        Write-Host "Total Tracked: $totalTracked"
        Write-Host "✅ Pass (WORKFLOW_DEPLOYED): $workflowPassed" -ForegroundColor Green
        Write-Host "⏳ Pending (in progress):    $workflowPending" -ForegroundColor Yellow
        Write-Host "❌ Status Failed:             $workflowStatusFailed" -ForegroundColor $(if ($workflowStatusFailed -gt 0) { "Red" } else { "Gray" })

        if ($workflowStatusFailed -gt 0) {
            Write-Host "`nWorkflow Status Failures:" -ForegroundColor Red
            $results.statusFailed | Select-Object -First 5 | ForEach-Object {
                Write-Host "  - $($_.workflowName) ($($_.testCase))" -ForegroundColor Red
                Write-Host "    Status: $($_.status)" -ForegroundColor Red
                Write-Host "    Error: $($_.error)" -ForegroundColor Red
            }
            if ($results.statusFailed.Count -gt 5) {
                Write-Host "  ... and $($results.statusFailed.Count - 5) more" -ForegroundColor Red
            }
        }

        # PHASE 4: FINAL STATUS
        Write-Host "`n=======================================" -ForegroundColor Blue
        Write-Host "PHASE 4: FINAL STATUS" -ForegroundColor Blue
        Write-Host "=======================================" -ForegroundColor Blue

        $workflowDeployed = ($results.workflows | Where-Object { $_.workflowDeployed -eq $true }).Count
        $workflowTimeout = ($results.workflows | Where-Object { $_.workflowDeployed -eq $false -and $_.success -eq $true }).Count
        $workflowFailed = ($results.statusFailed | Where-Object { $_.status -match "FAILED" }).Count

        Write-Host "✅ WORKFLOW_DEPLOYED: $workflowDeployed" -ForegroundColor Green
        Write-Host "⚠️  PENDING (Not deployed yet): $workflowTimeout" -ForegroundColor Yellow
        Write-Host "❌ FAILED (DEPLOYMENT/INITIALISATION): $workflowFailed" -ForegroundColor $(if ($workflowFailed -gt 0) { "Red" } else { "Gray" })

        # Show workflows that reached WORKFLOW_DEPLOYED
        if ($workflowDeployed -gt 0) {
            Write-Host "`n✅ Workflows that reached WORKFLOW_DEPLOYED:" -ForegroundColor Green
            $results.workflows | Where-Object { $_.workflowDeployed -eq $true } | Select-Object -First 10 | ForEach-Object {
                Write-Host "  ✓ $($_.workflowName) - $($_.testCase)" -ForegroundColor Green
            }
            if ($workflowDeployed -gt 10) {
                Write-Host "  ... and $($workflowDeployed - 10) more" -ForegroundColor Green
            }
        }

        # Show workflows still pending
        if ($workflowTimeout -gt 0) {
            Write-Host "`n⚠️ Workflows still PENDING:" -ForegroundColor Yellow
            $results.workflows | Where-Object { $_.workflowDeployed -eq $false -and $_.success -eq $true } | Select-Object -First 5 | ForEach-Object {
                Write-Host "  ⚠ $($_.workflowName) - Status: $($_.status)" -ForegroundColor Yellow
            }
        }

        # Show workflows with FAILED status
        if ($workflowFailed -gt 0) {
            Write-Host "`n❌ Workflows with FAILED status:" -ForegroundColor Red
            $results.statusFailed | Where-Object { $_.status -match "FAILED" } | ForEach-Object {
                Write-Host "  ✗ $($_.workflowName) - Status: $($_.status)" -ForegroundColor Red
            }
        }
        
        # SUMMARY
        Write-Host "`n=======================================" -ForegroundColor Cyan
        Write-Host "OVERALL SUMMARY" -ForegroundColor Cyan
        Write-Host "=======================================" -ForegroundColor Cyan
        
        $allPassed = ($verificationFailed -eq 0 -and $deploymentFailed -eq 0 -and $activationFailed -eq 0)
        
        Write-Host "📊 Phase 1 (YAML Verification): $(if ($verificationFailed -eq 0) { '✅ ALL PASSED' } else { "❌ $verificationFailed FAILED" })" -ForegroundColor $(if ($verificationFailed -eq 0) { "Green" } else { "Red" })
        Write-Host "Phase 2 (Deployment): $(if ($deploymentFailed -eq 0) { 'ALL PASSED' } else { "$deploymentFailed FAILED" })" -ForegroundColor $(if ($deploymentFailed -eq 0) { "Green" } else { "Red" })
        Write-Host "Phase 3 (Activation): $(if ($activationFailed -eq 0) { 'ALL PASSED' } else { "$activationFailed FAILED" })" -ForegroundColor $(if ($activationFailed -eq 0) { "Green" } else { "Red" })
        Write-Host "Phase 4 (Final Status): $workflowDeployed DEPLOYED, $workflowTimeout TIMEOUT, $workflowFailed FAILED" -ForegroundColor $(if ($workflowFailed -eq 0) { "Green" } else { "Yellow" })
        
        Write-Host "`nReports Location: .\results\" -ForegroundColor Cyan
        Write-Host "   - performance_test_results.json" -ForegroundColor Gray
        Write-Host "   - Testing_Report_KWALA_Feature_Matrix.xlsx" -ForegroundColor Gray
        Write-Host "   - performance_report.html" -ForegroundColor Gray
        
    } else {
        Write-Host "⚠ Results file is old ($ageMinutes minutes). Run a new test." -ForegroundColor Yellow
    }
} else {
    Write-Host "❌ Results file not found. Test may not have completed yet." -ForegroundColor Red
}

Write-Host "`n=======================================" -ForegroundColor Cyan
Write-Host "END OF VERIFICATION" -ForegroundColor Cyan
Write-Host "=======================================" -ForegroundColor Cyan
