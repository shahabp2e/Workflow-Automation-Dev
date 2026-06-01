import ExcelJS from 'exceljs';
import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';

/**
 * Feature Matrix Report Generator
 * Generates Excel report with Pass/Fail status based on workflow activation across all chains
 */
export class FeatureMatrixReportGenerator {
    constructor() {
        this.chains = [];
    }

    /**
     * Fetch supported chains from API
     */
    async fetchSupportedChains() {
        try {
            const response = await fetch('http://143.110.186.152:3001/getSupportedChains', {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' }
            });
            
            if (!response.ok) {
                console.log('Unexpected API response format, using fallback chains');
                this.chains = this.getFallbackChains();
                return;
            }
            
            const data = await response.json();
            
            if (Array.isArray(data)) {
                this.chains = data;
                console.log(`✓ Fetched ${this.chains.length} supported chains from API`);
            } else {
                console.log('Unexpected API response format, using fallback chains');
                this.chains = this.getFallbackChains();
            }
        } catch (error) {
            console.error('Error fetching chains:', error.message);
            console.log('Using fallback chains');
            this.chains = this.getFallbackChains();
        }
    }

    /**
     * Get fallback chains if API fails
     */
    getFallbackChains() {
        return [
            { chainId: 1, chainName: 'Ethereum', network: 'Mainnet' },
            { chainId: 5, chainName: 'Goerli', network: 'Testnet' },
            { chainId: 11155111, chainName: 'Sepolia', network: 'Testnet' },
            { chainId: 10, chainName: 'Optimism', network: 'Mainnet' },
            { chainId: 137, chainName: 'Polygon', network: 'Mainnet' },
            { chainId: 80001, chainName: 'Mumbai', network: 'Testnet' },
            { chainId: 80002, chainName: 'Amoy', network: 'Testnet' },
            { chainId: 56, chainName: 'BSC', network: 'Mainnet' },
            { chainId: 97, chainName: 'BSC', network: 'Testnet' },
            { chainId: 43114, chainName: 'Avalanche', network: 'Mainnet' },
            { chainId: 250, chainName: 'Fantom', network: 'Mainnet' },
            { chainId: 42161, chainName: 'Arbitrum', network: 'Mainnet' },
            { chainId: 111, chainName: 'KWALA Test', network: 'Testnet' },
            { chainId: 1905, chainName: 'KWALA', network: 'Mainnet' }
        ];
    }

    /**
     * Generate feature matrix report based on workflow activation
     */
    async generateReport(results, outputPath = null) {
        try {
            // Fetch chains first
            console.log('  → Fetching supported chains...');
            await this.fetchSupportedChains();

            console.log('  → Creating Excel workbook...');
            const workbook = new ExcelJS.Workbook();
            workbook.creator = 'KWALA Workflow Testing Framework';
            workbook.created = new Date();
            workbook.modified = new Date();

            // Create feature matrix sheet
            console.log('  → Creating Feature Matrix sheet...');
            this.createFeatureMatrixSheet(workbook, results);

            // Create action verification sheet if data available
            if (results.actionVerifications && results.actionVerifications.length > 0) {
                console.log(`  → Creating Action Verification sheet (${results.actionVerifications.length} verifications)...`);
                    // pass full results so the sheet can lookup testCase -> YAML when action logs lack fields
                        this.createActionVerificationSheet(workbook, results.actionVerifications, results);
            }

            // Create failed workflows sheet if data available (TX-level failures + WORKFLOW_FAILED)
            const allFailed = [...(results.failed || []), ...(results.statusFailed || [])];
            if (allFailed.length > 0) {
                console.log(`  → Creating Failed Workflows sheet (${allFailed.length} failures)...`);
                this.createFailedWorkflowsSheet(workbook, allFailed, results.verificationFailed || []);
            }

            // Create failed actions sheet if data available
            if (results.actionVerifications && results.actionVerifications.length > 0) {
                console.log('  → Creating Failed Actions sheet...');
                this.createFailedActionsSheet(workbook, results.actionVerifications);
            }

            // Create timing summary sheet
            console.log('  → Creating Timing Summary sheet...');
            this.createTimingSummarySheet(workbook, results);

            // Save to file (override existing report)
            const finalPath = outputPath || `./results/Testing_Report_KWALA_Feature_Matrix.xlsx`;
            console.log(`  → Writing Excel file to: ${finalPath}...`);
            await workbook.xlsx.writeFile(finalPath);
            
            console.log(`\n📊 Feature Matrix Report saved to: ${finalPath}`);
            console.log('✓ Feature Matrix Report generated successfully');
            
            return finalPath;
        } catch (error) {
            console.error(`❌ Error in generateReport: ${error.message}`);
            console.error(`Stack: ${error.stack}`);
            throw error; // Re-throw to propagate to caller
        }
    }

    /**
     * Create feature matrix sheet with columns: Owner, Initial Trigger, Repeat Trigger, and all chains
     * Pass/Fail based on workflow activation status
     */
    createFeatureMatrixSheet(workbook, results) {
        const sheet = workbook.addWorksheet('Feature Matrix', {
            views: [{ state: 'frozen', xSplit: 4, ySplit: 2 }]
        });

        // Collect workflow data - focus on activated workflows
        const workflowMap = new Map();
        
        // Add chains that were actually tested
        const testedChains = new Set();
        
        // Process YAML verification failures first
        (results.verificationFailed || []).forEach(result => {
            const testCase = result.testCase || 'Unknown';
            const chainId = result.chainId;
            const owner = result.owner || 'N/A';
            
            testedChains.add(chainId);
            
            // Create a workflow entry for verification failures
            const workflowKey = `${testCase}_verification_failed`;
            if (!workflowMap.has(workflowKey)) {
                workflowMap.set(workflowKey, {
                    name: testCase,
                    initialTrigger: 'YAML_VERIFICATION_FAILED',
                    repeatTrigger: 'N/A',
                    owner: owner,
                    deployedChains: new Set([chainId]),
                    chains: {
                        [chainId]: {
                            status: 'YAML_VERIFICATION_FAILED',
                            error: result.error,
                            remark: `YAML verification failed: ${result.error}`
                        }
                    }
                });
            }
        });
        
        // Process successful and failed deployments
        [...(results.successful || []), ...(results.failed || [])].forEach(result => {
            const workflowName = result.workflowName || 'Unknown';
            const executeAfter = result.executeAfter || 'N/A';
            const repeatEvery = result.repeatEvery || 'N/A';
            const chainId = result.chainId;
            const owner = result.owner || 'N/A';
            
            testedChains.add(chainId);
            
            if (!workflowMap.has(workflowName)) {
                workflowMap.set(workflowName, {
                    name: workflowName,
                    initialTrigger: executeAfter,
                    repeatTrigger: repeatEvery,
                    owner: owner,
                    deployedChains: new Set(),
                    chains: {}
                });
            }
            
            // Track which chains this workflow was deployed on
            const workflow = workflowMap.get(workflowName);
            workflow.deployedChains.add(chainId);
        });

        // Process activated and failed activations - THIS DETERMINES PASS/PENDING/FAIL
        const PASS_STATUSES = ['WORKFLOW_DEPLOYED', 'WORKFLOW_ACTIVATED'];
        const FAIL_STATUSES = ['DEPLOYMENT_FAILED', 'INITIALISATION_FAILED', 'TRIGGER_WEBHOOK_FAILED', 'ACTIVATION_FAILED', 'WORKFLOW_FAILED'];

        [...(results.workflows || []), ...(results.statusFailed || []), ...(results.failed || [])].forEach(result => {
            const workflowName = result.workflowName || 'Unknown';
            const executeAfter = result.executeAfter || 'N/A';
            const repeatEvery = result.repeatEvery || 'N/A';
            const chainId = result.chainId;
            const owner = result.owner || 'N/A';

            testedChains.add(chainId);

            // Use actualStatus for accurate Pass/Pending/Fail determination
            const actualStatus = result.actualStatus || result.status || '';
            let cellStatus;
            if (PASS_STATUSES.includes(actualStatus)) {
                cellStatus = 'Pass';
            } else if (FAIL_STATUSES.includes(actualStatus) || result.success === false) {
                cellStatus = 'Fail';
            } else {
                cellStatus = 'Pending'; // PENDING or other in-progress
            }

            if (!workflowMap.has(workflowName)) {
                workflowMap.set(workflowName, {
                    name: workflowName,
                    initialTrigger: executeAfter,
                    repeatTrigger: repeatEvery,
                    owner: owner,
                    deployedChains: new Set(),
                    chains: {}
                });
            }

            const workflow = workflowMap.get(workflowName);
            workflow.deployedChains.add(chainId);

            if (!workflow.chains[chainId]) {
                workflow.chains[chainId] = [];
            }
            workflow.chains[chainId].push(cellStatus);
        });

        // Merge API chains with tested chains
        const allChainIds = new Set([
            ...this.chains.map(c => c.chainId),
            ...Array.from(testedChains)
        ]);

        // Create chain map for display names
        const chainMap = new Map();
        this.chains.forEach(chain => {
            chainMap.set(chain.chainId, `${chain.chainName} (${chain.chainId})`);
        });

        // Add tested chains that are not in API response
        Array.from(testedChains).forEach(chainId => {
            if (!chainMap.has(chainId)) {
                chainMap.set(chainId, `Chain ${chainId}`);
            }
        });

        const sortedChainIds = Array.from(allChainIds).sort((a, b) => a - b);

    // Title Row
        const titleRow = sheet.getRow(1);
        titleRow.height = 35;
        titleRow.values = ['Testing Report-KWALA - Workflow Execution Status'];
        
    // Merge title across all columns (add 1 for Chain column, 1 for Error column, 1 for Remark column)
    const totalColumns = 3 + 1 + sortedChainIds.length + 1 + 1;
    sheet.mergeCells(1, 1, 1, totalColumns);
        
        // Style title row
        titleRow.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
        titleRow.alignment = { horizontal: 'center', vertical: 'middle' };
        titleRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E40AF' }
        };

        // Header Row 2: Column headers
        const headerRow = sheet.getRow(2);
        headerRow.height = 30;
        headerRow.values = [
            'Owner',
            'Initial Trigger',
            'Repeat Trigger',
            'Chain',
            ...sortedChainIds.map(chainId => chainMap.get(chainId) || `Chain ${chainId}`),
            'Error',
            'Remark'
        ];

        // Style header row
        headerRow.font = { bold: true, size: 12, color: { argb: 'FFFFFFFF' } };
        headerRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF2563EB' }
        };

    // Set column widths
        sheet.getColumn(1).width = 45; // Owner
        sheet.getColumn(2).width = 18; // Initial Trigger
        sheet.getColumn(3).width = 18; // Repeat Trigger
        sheet.getColumn(4).width = 25; // Chain
        
        // Chain status columns (Pass/Fail/Status)
        for (let i = 5; i <= sortedChainIds.length + 4; i++) {
            sheet.getColumn(i).width = 20;
        }
        // Error column
        sheet.getColumn(sortedChainIds.length + 5).width = 60;
        // Remark column
        sheet.getColumn(sortedChainIds.length + 6).width = 60;

        // Add workflow data rows
        let currentRow = 3;
        const workflows = Array.from(workflowMap.values());

        workflows.forEach((workflow, index) => {
            const row = sheet.getRow(currentRow);
            row.height = 25;

            // Get deployed chains as a readable string
            const deployedChainsList = Array.from(workflow.deployedChains || [])
                .sort((a, b) => a - b)
                .map(chainId => chainMap.get(chainId) || `Chain ${chainId}`)
                .join(', ');

            const rowData = [
                workflow.owner,
                workflow.initialTrigger,
                workflow.repeatTrigger,
                deployedChainsList || 'N/A'
            ];

            // Add chain status (Pass/Fail based on activation)
            // Only show Pass/Fail for chains this workflow was actually deployed on
            sortedChainIds.forEach(chainId => {
                // Check if this workflow was deployed on this chain
                if (!workflow.deployedChains.has(chainId)) {
                    // Not deployed on this chain - show N/A
                    rowData.push('N/A');
                } else {
                    // Check for YAML verification failure first
                    const chainInfo = workflow.chains[chainId];
                    if (chainInfo && chainInfo.status === 'YAML_VERIFICATION_FAILED') {
                        rowData.push('YAML_VERIFICATION_FAILED');
                    } else {
                        // Deployed on this chain - determine Pass/Pending/Fail
                        const chainResults = workflow.chains[chainId] || [];
                        if (chainResults.length === 0) {
                            rowData.push('N/A');
                        } else {
                            // Priority: Pass > Pending > Fail
                            if (chainResults.some(r => r === 'Pass')) {
                                rowData.push('Pass');
                            } else if (chainResults.some(r => r === 'Pending')) {
                                rowData.push('Pending');
                            } else {
                                rowData.push('Fail');
                            }
                        }
                    }
                }
            });

            // Add error column (collect all errors for this workflow)
            // Only add error if workflow doesn't have Pass status (i.e., has failures or incomplete deployments)
            let errorMessage = 'N/A';
            const relatedResults = [...(results.successful || []), ...(results.failed || []), ...(results.workflows || []), ...(results.statusFailed || [])].filter(r => r.workflowName === workflow.name);
            
            // Check if workflow has any Pass status in the chain columns
            const hasPassStatus = rowData.slice(4, 4 + sortedChainIds.length).some(status => status === 'Pass');
            
            // Only collect errors if workflow doesn't have Pass status
            if (!hasPassStatus) {
                // Check for deployment or activation errors
                for (const rr of relatedResults) {
                    if (rr.error) {
                        errorMessage = rr.error;
                        break;
                    }
                }
                
                // Also check allErrors array for deployment timing issues
                if (errorMessage === 'N/A' && results.allErrors) {
                    const workflowErrors = results.allErrors.filter(e => e.workflowName === workflow.name);
                    if (workflowErrors.length > 0) {
                        // Get the most relevant error
                        const error = workflowErrors[0];
                        errorMessage = error.error || error.info || error.note || 'Unknown error';
                    }
                }
            }
            
            rowData.push(errorMessage);

            // Add remark column (take first remark found for this workflow from results)
            let remark = 'N/A';
            for (const rr of relatedResults) {
                if (rr.chainIdRemark) {
                    remark = rr.chainIdRemark;
                    break;
                }
                if (rr.remark) {
                    remark = rr.remark;
                    break;
                }
            }

            rowData.push(remark);

            row.values = rowData;

            // Zebra striping
            const bgColor = index % 2 === 0 ? 'FFF9FAFB' : 'FFFFFFFF';
            row.eachCell((cell, colNumber) => {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: bgColor }
                };
                cell.alignment = { horizontal: 'center', vertical: 'middle' };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
                };

                // Determine if this is the Error column or Remark column
                const errorColNumber = 5 + sortedChainIds.length;
                const remarkColNumber = errorColNumber + 1;
                
                // Color code Pass/Fail/Status (skip Owner, Initial Trigger, Repeat Trigger, Chain, Error, Remark columns)
                if (colNumber > 4 && colNumber < errorColNumber) {
                    const value = cell.value;
                    const text = (value || '').toString().toLowerCase();
                    if (text === 'pass') {
                        cell.font = { color: { argb: 'FF059669' }, bold: true };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD1FAE5' } };
                    } else if (text === 'pending') {
                        cell.font = { color: { argb: 'FFB45309' }, bold: true };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } };
                    } else if (text === 'fail') {
                        cell.font = { color: { argb: 'FFDC2626' }, bold: true };
                        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } };
                    } else if (text.includes('yaml_verification_failed') || (text.includes('yaml') && text.includes('failed'))) {
                        cell.font = { color: { argb: 'FFDC2626' }, bold: true, size: 9 };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFECACA' }
                        };
                        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                    } else if (text === 'n/a' || text === 'na') {
                        cell.font = { color: { argb: 'FF6B7280' } };
                    } else if (typeof value === 'string' && value.length > 0) {
                        // Status values like PENDING, INITIALISED, CLAIMED, etc.
                        cell.font = { color: { argb: 'FF2563EB' }, bold: false, size: 9 };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFDBEAFE' }
                        };
                        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                    }
                }
                
                // Special styling for Error column
                if (colNumber === errorColNumber) {
                    const value = cell.value;
                    if (value !== 'N/A' && value !== '') {
                        cell.font = { color: { argb: 'FFDC2626' }, size: 9 };
                        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                    } else {
                        cell.font = { color: { argb: 'FF6B7280' } };
                    }
                }
                
                // Special styling for Remark column
                if (colNumber === remarkColNumber) {
                    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                }
            });

            currentRow++;
        });

        // Add borders to title row
        titleRow.eachCell(cell => {
            cell.border = {
                top: { style: 'medium', color: { argb: 'FF1E40AF' } },
                left: { style: 'thin', color: { argb: 'FF1E40AF' } },
                bottom: { style: 'thin', color: { argb: 'FF1E40AF' } },
                right: { style: 'thin', color: { argb: 'FF1E40AF' } }
            };
        });

        // Add borders to header row
        headerRow.eachCell(cell => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FF2563EB' } },
                left: { style: 'thin', color: { argb: 'FF2563EB' } },
                bottom: { style: 'medium', color: { argb: 'FF2563EB' } },
                right: { style: 'thin', color: { argb: 'FF2563EB' } }
            };
        });

        // Hide the Chain column (column 4)
        sheet.getColumn(4).hidden = true;

        // Add autofilter to header row
        const lastColumn = sortedChainIds.length + 6; // Owner, Initial, Repeat, Chain + all chains + Error + Remark
        sheet.autoFilter = {
            from: { row: 2, column: 1 },
            to: { row: 2, column: lastColumn }
        };

        console.log(`  ✓ Added autofilter to Feature Matrix sheet (columns A-${String.fromCharCode(64 + lastColumn)})`);
        console.log(`  ✓ Hidden Chain column (column D)`);
    }

    /**
     * Create action verification sheet with workflow execution details
     */
    createActionVerificationSheet(workbook, actionVerifications, resultsContext = {}) {
        const sheet = workbook.addWorksheet('Action Verification', {
            views: [{ state: 'frozen', xSplit: 4, ySplit: 2 }]
        });

        console.log('\n📋 Creating Action Verification Sheet...');

        // Group verifications by workflow name
        const workflowMap = new Map();
        const testedChains = new Set();
        
        actionVerifications.forEach(verification => {
            const workflowName = verification.workflowName || 'Unknown';
            const chainId = verification.chainId;
            
            testedChains.add(chainId);
            
            if (!workflowMap.has(workflowName)) {
                workflowMap.set(workflowName, {
                    name: workflowName,
                    owner: verification.owner || verification.deployer || 'N/A',
                    initialTrigger: verification.executeAfter || 'N/A',
                    repeatTrigger: verification.repeatEvery || 'N/A',
                    chains: {}
                });
            }
            
            const workflow = workflowMap.get(workflowName);
            
            // Determine Pass/Failed status based on verification
            let status = 'N/A';
            if (verification.verificationStatus === 'VERIFIED_SUCCESS') {
                status = 'Passed';
            } else if (verification.verificationStatus === 'VERIFIED_WITH_FAILURES') {
                status = 'Failed';
            } else if (verification.verificationStatus === 'NO_ACTIONS_FOUND') {
                status = 'Not Found';
            }
            
            workflow.chains[chainId] = {
                status: status,
                verificationStatus: verification.verificationStatus,
                actionCount: verification.actionCount,
                successfulActions: verification.successfulActions,
                failedActions: verification.failedActions,
                message: verification.verificationMessage,
                actionDetails: verification.actionDetails || []
            };
        });

        // Merge API chains with tested chains (same as Feature Matrix)
        const allChainIds = new Set([
            ...this.chains.map(c => c.chainId),
            ...Array.from(testedChains)
        ]);

        // Create chain map for display names
        const chainMap = new Map();
        this.chains.forEach(chain => {
            chainMap.set(chain.chainId, `${chain.chainName} (${chain.chainId})`);
        });

        // Add tested chains that are not in API response
        Array.from(testedChains).forEach(chainId => {
            if (!chainMap.has(chainId)) {
                chainMap.set(chainId, `Chain ${chainId}`);
            }
        });

        // Sort all chains
        const sortedChainIds = Array.from(allChainIds).sort((a, b) => a - b);

    // Title row
        const titleRow = sheet.getRow(1);
        titleRow.height = 35;
        titleRow.values = ['Action Verification Report - Post-Deployment Execution Status'];
        
    // Merge title across all columns
    // Columns: Owner, InitialTrigger, RepeatTrigger, Action Type, Action ID, Verified Chains, [per-chain cols], Actions Details, Verification Message
    const totalColumns = 6 + sortedChainIds.length + 2;
    sheet.mergeCells(1, 1, 1, totalColumns);
        
        titleRow.font = { bold: true, size: 16, color: { argb: 'FFFFFFFF' } };
        titleRow.alignment = { horizontal: 'center', vertical: 'middle' };
        titleRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF1E40AF' }
        };

        // Header row
        const headerRow = sheet.getRow(2);
        headerRow.height = 25;
        headerRow.values = [
            'Owner',
            'Initial Trigger',
            'Repeat Trigger',
            'Action Type',
            'Action',
            'Verified Chains',
            ...sortedChainIds.map(chainId => chainMap.get(chainId) || `Chain ${chainId}`),
            'Actions Details',
            'Verification Message'
        ];

        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF2563EB' }
        };
        headerRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

        // Set column widths
        sheet.getColumn(1).width = 45; // Owner
        sheet.getColumn(2).width = 18; // Initial Trigger
        sheet.getColumn(3).width = 18; // Repeat Trigger
        sheet.getColumn(4).width = 18; // Action Type
        sheet.getColumn(5).width = 22; // Action ID
        sheet.getColumn(6).width = 25; // Verified Chains

        // Chain status columns
        for (let i = 7; i <= sortedChainIds.length + 6; i++) {
            sheet.getColumn(i).width = 20;
        }

        // Details columns
        sheet.getColumn(sortedChainIds.length + 7).width = 40; // Actions Details
        sheet.getColumn(sortedChainIds.length + 8).width = 60; // Verification Message

        let currentRow = 3;

        // Populate data rows
        const workflows = Array.from(workflowMap.values());
        workflows.forEach((workflow, index) => {
            const row = sheet.getRow(currentRow);
            row.height = 25;

            // Get list of verified chains
            const verifiedChainsList = Object.keys(workflow.chains)
                .sort((a, b) => Number(a) - Number(b))
                .map(chainId => chainMap.get(Number(chainId)) || `Chain ${chainId}`)
                .join(', ');

            // Build actions details summary
            const actionsDetails = Object.entries(workflow.chains)
                .map(([chainId, data]) => {
                    const chainName = chainMap.get(Number(chainId)) || `Chain ${chainId}`;
                    return `${chainName}: ${data.actionCount} actions (${data.successfulActions} success, ${data.failedActions} failed)`;
                })
                .join('; ');

            // Get first non-empty message
            const message = Object.values(workflow.chains)
                .map(data => data.message)
                .find(msg => msg && msg !== 'N/A') || 'N/A';

            // Determine a sample action type and id (take first action if present)
            let sampleActionType = 'N/A';
            let sampleActionId = 'N/A';
            // Try to find any chain data with action details
            const firstChainEntry = Object.values(workflow.chains).find(c => c && c.actionCount && c.actionCount > 0);
            if (firstChainEntry && firstChainEntry.actionDetails && firstChainEntry.actionDetails.length > 0) {
                const sample = firstChainEntry.actionDetails[0];
                sampleActionId = sample.actionId || sample.action_id || 'N/A';
                sampleActionType = sample.actionType || sample.action_type || 'N/A';
            }

            // If actionType or actionId still N/A, try to fallback to YAML contents for this workflow
            try {
                // First check if resultsContext contains yamlContents map
                const yamlContents = resultsContext && resultsContext.yamlContents ? resultsContext.yamlContents : {};
                let yamlContent = yamlContents[workflow.name] || yamlContents[workflow.workflowName] || '';

                // If not available, try to find testCase from results arrays and read YAML from data/yaml_workflows
                if (!yamlContent && resultsContext) {
                    const allResults = [ ...(resultsContext.successful || []), ...(resultsContext.failed || []), ...(resultsContext.workflows || []), ...(resultsContext.statusFailed || []) ];
                    const matched = allResults.find(r => r.workflowName === workflow.name);
                    if (matched && matched.testCase) {
                        const candidatePath = path.join(__dirname, '..', 'data', 'yaml_workflows', matched.testCase);
                        if (fs.existsSync(candidatePath)) {
                            yamlContent = fs.readFileSync(candidatePath, 'utf8');
                        }
                    }
                }

                if (yamlContent && (sampleActionType === 'N/A' || sampleActionId === 'N/A')) {
                    // Parse YAML robustly and extract the first Action's Name and Type
                    try {
                        const parsed = yaml.load(yamlContent);
                        // Actions could be under different casings
                        const actions = parsed && (parsed.Actions || parsed.actions || parsed.Action || parsed.action);
                        if (Array.isArray(actions) && actions.length > 0) {
                            const a = actions[0] || {};
                            if ((sampleActionId === 'N/A' || !sampleActionId) && (a.Name || a.name || a.actionId || a.id)) {
                                sampleActionId = a.Name || a.name || a.actionId || a.id;
                            }
                            if ((sampleActionType === 'N/A' || !sampleActionType) && (a.Type || a.type || a.actionType)) {
                                sampleActionType = a.Type || a.type || a.actionType;
                            }
                        }
                    } catch (yamlErr) {
                        // If parsing fails, leave N/A and continue
                    }
                }
            } catch (err) {
                // swallow
            }

            // If still not found, try to pull actionName/actionType from the top-level results arrays
            try {
                if ((sampleActionType === 'N/A' || sampleActionId === 'N/A') && resultsContext) {
                    const candidates = [ ...(resultsContext.successful || []), ...(resultsContext.failed || []) ];
                    const matchedResult = candidates.find(r => r.workflowName === workflow.name);
                    if (matchedResult) {
                        if ((sampleActionId === 'N/A' || !sampleActionId) && (matchedResult.actionName || matchedResult.action_name)) {
                            sampleActionId = matchedResult.actionName || matchedResult.action_name;
                        }
                        if ((sampleActionType === 'N/A' || !sampleActionType) && (matchedResult.actionType || matchedResult.action_type)) {
                            sampleActionType = matchedResult.actionType || matchedResult.action_type;
                        }
                    }
                }
            } catch (err) {
                // non-fatal
            }

            const rowData = [
                workflow.owner,
                workflow.initialTrigger,
                workflow.repeatTrigger,
                sampleActionType,
                sampleActionId,
                verifiedChainsList || 'N/A'
            ];

            // Add chain status (Passed/Failed) for each chain column
            sortedChainIds.forEach(chainId => {
                const chainData = workflow.chains[chainId];
                if (chainData) {
                    rowData.push(chainData.status);
                } else {
                    rowData.push('N/A');
                }
            });

            // Add details columns
            rowData.push(actionsDetails || 'N/A');
            rowData.push(message);

            row.values = rowData;

            // Zebra striping and styling
            const bgColor = index % 2 === 0 ? 'FFF9FAFB' : 'FFFFFFFF';
            row.eachCell((cell, colNumber) => {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: bgColor }
                };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
                };

                // Color code chain status columns (columns 5 through 4+sortedChainIds.length)
                const chainColumnsStart = 5;
                const chainColumnsEnd = 4 + sortedChainIds.length;
                
                if (colNumber >= chainColumnsStart && colNumber <= chainColumnsEnd) {
                    const value = cell.value;
                    const text = (value || '').toString().toLowerCase();
                    if (text.includes('pass')) {
                        cell.font = { color: { argb: 'FF059669' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFD1FAE5' }
                        };
                    } else if (text.includes('fail')) {
                        cell.font = { color: { argb: 'FFDC2626' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFEE2E2' }
                        };
                    } else if (text.includes('not found')) {
                        cell.font = { color: { argb: 'FFF59E0B' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFEF3C7' }
                        };
                    } else if (text === 'n/a' || text === 'na') {
                        cell.font = { color: { argb: 'FF6B7280' }, bold: false };
                    }
                }

                // Left-align details and message columns
                if (colNumber === sortedChainIds.length + 5 || colNumber === sortedChainIds.length + 6) {
                    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                }
            });

            currentRow++;
        });

        // Hide the Initial Trigger and Repeat Trigger columns as requested
        try {
            sheet.getColumn(2).hidden = true; // Initial Trigger
            sheet.getColumn(3).hidden = true; // Repeat Trigger
        } catch (err) {
            console.warn('Could not hide Initial/Repeat Trigger columns:', err.message);
        }

        // Hide the Verified Chains column (now column 6)
        sheet.getColumn(6).hidden = true;

        // Hide the details columns by default (users can unhide if needed)
        const actionsDetailsColIndex = 6 + sortedChainIds.length + 1; // after verifiedChains and chain cols
        const messageColIndex = actionsDetailsColIndex + 1;
        sheet.getColumn(actionsDetailsColIndex).hidden = true;
        sheet.getColumn(messageColIndex).hidden = true;

        // Add borders to title and header rows
        titleRow.eachCell(cell => {
            cell.border = {
                top: { style: 'medium', color: { argb: 'FF1E40AF' } },
                left: { style: 'thin', color: { argb: 'FF1E40AF' } },
                bottom: { style: 'thin', color: { argb: 'FF1E40AF' } },
                right: { style: 'thin', color: { argb: 'FF1E40AF' } }
            };
        });

        headerRow.eachCell(cell => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FF2563EB' } },
                left: { style: 'thin', color: { argb: 'FF2563EB' } },
                bottom: { style: 'medium', color: { argb: 'FF2563EB' } },
                right: { style: 'thin', color: { argb: 'FF2563EB' } }
            };
        });

        // Add borders to title and header rows
        titleRow.eachCell(cell => {
            cell.border = {
                top: { style: 'medium', color: { argb: 'FF1E40AF' } },
                left: { style: 'thin', color: { argb: 'FF1E40AF' } },
                bottom: { style: 'thin', color: { argb: 'FF1E40AF' } },
                right: { style: 'thin', color: { argb: 'FF1E40AF' } }
            };
        });

        headerRow.eachCell(cell => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FF2563EB' } },
                left: { style: 'thin', color: { argb: 'FF2563EB' } },
                bottom: { style: 'medium', color: { argb: 'FF2563EB' } },
                right: { style: 'thin', color: { argb: 'FF2563EB' } }
            };
        });

        // Add autofilter to header row
        const lastColumn = 4 + sortedChainIds.length + 2;
        sheet.autoFilter = {
            from: { row: 2, column: 1 },
            to: { row: 2, column: lastColumn }
        };

        console.log(`  ✓ Created Action Verification sheet with ${workflows.length} workflow(s)`);
        console.log(`  ✓ Added ${sortedChainIds.length} chain columns`);
        console.log(`  ✓ Hidden columns: Verified Chains (column D), Actions Details, Verification Message`);
        console.log(`  ✓ Added autofilter to Action Verification sheet`);
    }

    /**
     * Create failed workflows sheet with detailed error information
     */
    createFailedWorkflowsSheet(workbook, failedWorkflows, verificationFailed) {
        const sheet = workbook.addWorksheet('Failed Workflows', {
            views: [{ state: 'frozen', xSplit: 0, ySplit: 2 }]
        });

        console.log('\n📋 Creating Failed Workflows Sheet...');

        // Title row
        const titleRow = sheet.getRow(1);
        titleRow.height = 35;
        titleRow.getCell(1).value = 'Failed Workflows Report - Detailed Error Analysis';
        titleRow.getCell(1).font = { size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
        titleRow.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFDC2626' }
        };
        titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
        sheet.mergeCells('A1:M1');

        // Header row
        const headerRow = sheet.getRow(2);
        headerRow.height = 25;
        headerRow.values = [
            'Failure Type',
            'Workflow Name',
            'Test Case',
            'Chain ID',
            'Owner',
            'Execute After',
            'Repeat Every',
            'Error Type',
            'Error Message',
            'Error Code',
            'HTTP Status',
            'Timestamp',
            'Retry Info'
        ];

        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFDC2626' }
        };
        headerRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

        // Set column widths
        sheet.getColumn(1).width = 18;  // Failure Type
        sheet.getColumn(2).width = 28;  // Workflow Name
        sheet.getColumn(3).width = 35;  // Test Case
        sheet.getColumn(4).width = 12;  // Chain ID
        sheet.getColumn(5).width = 45;  // Owner
        sheet.getColumn(6).width = 18;  // Execute After
        sheet.getColumn(7).width = 18;  // Repeat Every
        sheet.getColumn(8).width = 20;  // Error Type
        sheet.getColumn(9).width = 60;  // Error Message
        sheet.getColumn(10).width = 15; // Error Code
        sheet.getColumn(11).width = 12; // HTTP Status
        sheet.getColumn(12).width = 22; // Timestamp
        sheet.getColumn(13).width = 25; // Retry Info

        let currentRow = 3;

        // Combine all failures
        const allFailures = [];

        // Add verification failures
        verificationFailed.forEach(failure => {
            allFailures.push({
                failureType: 'YAML Verification',
                workflowName: 'N/A',
                testCase: failure.testCase || 'Unknown',
                chainId: failure.chainId || 'N/A',
                owner: failure.owner || 'N/A',
                executeAfter: 'N/A',
                repeatEvery: 'N/A',
                errorType: 'YAML_VALIDATION_ERROR',
                errorMessage: failure.error || 'Unknown error',
                errorCode: 'N/A',
                httpStatus: 'N/A',
                timestamp: failure.timestamp ? new Date(failure.timestamp).toLocaleString() : 'N/A',
                retryInfo: 'Not applicable'
            });
        });

        // Add deployment/activation failures
        failedWorkflows.forEach(failure => {
            const errorType = failure.mvccError ? 'MVCC_READ_CONFLICT' :
                            failure.gatewayError ? 'GATEWAY_ERROR' :
                            failure.errorCode ? `ERROR_${failure.errorCode}` : 'UNKNOWN_ERROR';

            const retryInfo = failure.retried ? 
                `Retried: ${failure.retrySuccessful ? 'Success' : 'Failed'}` :
                failure.shouldRetry ? 'Should retry' : 'No retry';

            allFailures.push({
                failureType: failure.phase || 'Deployment',
                workflowName: failure.workflowName || 'Unknown',
                testCase: failure.testCase || 'Unknown',
                chainId: failure.chainId || 'N/A',
                owner: failure.owner || 'N/A',
                executeAfter: failure.executeAfter || 'N/A',
                repeatEvery: failure.repeatEvery || 'N/A',
                errorType: errorType,
                errorMessage: failure.error || failure.fullError || 'Unknown error',
                errorCode: failure.errorCode || 'N/A',
                httpStatus: failure.httpStatusCode || 'N/A',
                timestamp: failure.timestamp ? new Date(failure.timestamp).toLocaleString() : 'N/A',
                retryInfo: retryInfo
            });
        });

        // Sort by failure type, then timestamp
        allFailures.sort((a, b) => {
            if (a.failureType !== b.failureType) {
                return a.failureType.localeCompare(b.failureType);
            }
            return a.timestamp.localeCompare(b.timestamp);
        });

        // Populate data rows
        allFailures.forEach((failure, index) => {
            const row = sheet.getRow(currentRow);
            row.height = 30;

            row.values = [
                failure.failureType,
                failure.workflowName,
                failure.testCase,
                failure.chainId,
                failure.owner,
                failure.executeAfter,
                failure.repeatEvery,
                failure.errorType,
                failure.errorMessage,
                failure.errorCode,
                failure.httpStatus,
                failure.timestamp,
                failure.retryInfo
            ];

            // Zebra striping
            const bgColor = index % 2 === 0 ? 'FFFEF2F2' : 'FFFFFFFF';
            row.eachCell((cell, colNumber) => {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: bgColor }
                };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
                };

                // Color code Failure Type column (column 1)
                if (colNumber === 1) {
                    const value = cell.value;
                    if (value === 'YAML Verification') {
                        cell.font = { color: { argb: 'FFF59E0B' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFEF3C7' }
                        };
                    } else if (value === 'Deployment') {
                        cell.font = { color: { argb: 'FFDC2626' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFECACA' }
                        };
                    } else if (value === 'Activation') {
                        cell.font = { color: { argb: 'FFDC2626' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFECACA' }
                        };
                    }
                }

                // Color code Error Type column (column 8)
                if (colNumber === 8) {
                    const value = cell.value;
                    if (value === 'MVCC_READ_CONFLICT') {
                        cell.font = { color: { argb: 'FFF59E0B' }, bold: true };
                    } else if (value === 'GATEWAY_ERROR') {
                        cell.font = { color: { argb: 'FFDC2626' }, bold: true };
                    } else if (value === 'YAML_VALIDATION_ERROR') {
                        cell.font = { color: { argb: 'FFF59E0B' }, bold: true };
                    }
                }

                // Left-align error message column (column 9)
                if (colNumber === 9) {
                    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                }
            });

            currentRow++;
        });

        // Add borders to title and header rows
        titleRow.eachCell(cell => {
            cell.border = {
                top: { style: 'medium', color: { argb: 'FFDC2626' } },
                left: { style: 'thin', color: { argb: 'FFDC2626' } },
                bottom: { style: 'thin', color: { argb: 'FFDC2626' } },
                right: { style: 'thin', color: { argb: 'FFDC2626' } }
            };
        });

        headerRow.eachCell(cell => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FFDC2626' } },
                left: { style: 'thin', color: { argb: 'FFDC2626' } },
                bottom: { style: 'medium', color: { argb: 'FFDC2626' } },
                right: { style: 'thin', color: { argb: 'FFDC2626' } }
            };
        });

        // Add autofilter to header row (columns A through M)
        sheet.autoFilter = {
            from: { row: 2, column: 1 },
            to: { row: 2, column: 13 }
        };

        // Hide sensitive/less-useful columns by default for Failed Workflows sheet
        // Keep Workflow Name visible as requested; hide Failure Type, Test Case, Chain ID
        try {
            sheet.getColumn(1).hidden = true; // Failure Type
            // sheet.getColumn(2) = Workflow Name -> leave visible
            sheet.getColumn(3).hidden = true; // Test Case
            sheet.getColumn(4).hidden = true; // Chain ID
        } catch (err) {
            // If hiding fails for any reason, log and continue (non-fatal)
            console.warn('Could not hide some columns in Failed Workflows sheet:', err.message);
        }

        console.log(`  ✓ Created Failed Workflows sheet with ${allFailures.length} failure(s)`);
        console.log(`  ✓ Added autofilter to Failed Workflows sheet (columns A-M)`);
    }

    /**
     * Create failed actions sheet with detailed action failure information
     */
    createFailedActionsSheet(workbook, actionVerifications) {
        // Extract failed actions from action verifications
        const failedActions = [];

        actionVerifications.forEach(verification => {
            if (verification.failedActions > 0 || verification.verificationStatus === 'VERIFIED_WITH_FAILURES') {
                // Get failed action details
                if (verification.actionDetails && Array.isArray(verification.actionDetails)) {
                    verification.actionDetails.forEach(action => {
                        if (!action.success) {
                            failedActions.push({
                    workflowName: verification.workflowName,
                    owner: verification.owner || verification.deployer || 'N/A',
                    actionId: action.actionId,
                    chainId: action.chainId || verification.chainId,
                    executeAfter: verification.executeAfter || 'N/A',
                    repeatEvery: verification.repeatEvery || 'N/A',
                    triggerType: verification.triggerTypeSimplified || 'N/A',
                    executionTime: action.executionTime || 'N/A',
                    gasFees: action.gasFees || 'N/A',
                    error: action.error || 'Unknown error',
                    timestamp: action.timestamp || 'N/A',
                    nextRun: action.nextRun ? new Date(action.nextRun * 1000).toLocaleString() : 'N/A'
                            });
                        }
                    });
                }
            }
        });

        // Only create sheet if there are failed actions
        if (failedActions.length === 0) {
            console.log('\n✅ No failed actions to report - skipping Failed Actions sheet');
            return;
        }

        const sheet = workbook.addWorksheet('Failed Actions', {
            views: [{ state: 'frozen', xSplit: 0, ySplit: 2 }]
        });

        console.log('\n📋 Creating Failed Actions Sheet...');

        // Title row
        const titleRow = sheet.getRow(1);
        titleRow.height = 35;
        titleRow.getCell(1).value = 'Failed Actions Report - Post-Deployment Action Execution Failures';
        titleRow.getCell(1).font = { size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
        titleRow.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFDC2626' }
        };
        titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.mergeCells('A1:M1');

        // Header row
        const headerRow = sheet.getRow(2);
        headerRow.height = 25;
        headerRow.values = [
            'Workflow Name',
            'Owner',
            'Action ID',
            'Chain ID',
            'Execute After',
            'Repeat Every',
            'Trigger Type',
            'Execution Time (s)',
            'Gas Fees',
            'Error Message',
            'Timestamp',
            'Next Run',
            'Status'
        ];

        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFDC2626' }
        };
        headerRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

    // Set column widths
    sheet.getColumn(1).width = 30;  // Workflow Name
    sheet.getColumn(2).width = 45;  // Owner
    sheet.getColumn(3).width = 25;  // Action ID
    sheet.getColumn(4).width = 12;  // Chain ID
    sheet.getColumn(5).width = 18;  // Execute After
    sheet.getColumn(6).width = 18;  // Repeat Every
    sheet.getColumn(7).width = 18;  // Trigger Type
    sheet.getColumn(8).width = 18;  // Execution Time
    sheet.getColumn(9).width = 22;  // Gas Fees
    sheet.getColumn(10).width = 60;  // Error Message
    sheet.getColumn(11).width = 22; // Timestamp
    sheet.getColumn(12).width = 22; // Next Run
    sheet.getColumn(13).width = 15; // Status

        let currentRow = 3;

        // Populate data rows
        failedActions.forEach((action, index) => {
            const row = sheet.getRow(currentRow);
            row.height = 30;

            row.values = [
                action.workflowName,
                action.owner || 'N/A',
                action.actionId,
                action.chainId,
                action.executeAfter,
                action.repeatEvery,
                action.triggerType,
                action.executionTime,
                action.gasFees,
                action.error,
                action.timestamp,
                action.nextRun,
                'FAILED'
            ];

            // Zebra striping with red tint
            const bgColor = index % 2 === 0 ? 'FFFEF2F2' : 'FFFFFFFF';
            row.eachCell((cell, colNumber) => {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: bgColor }
                };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
                };

                // Left-align error message column (column 9)
                if (colNumber === 9) {
                    cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
                }

                // Color code Status column (column 12)
                if (colNumber === 12) {
                    cell.font = { color: { argb: 'FFDC2626' }, bold: true };
                    cell.fill = {
                        type: 'pattern',
                        pattern: 'solid',
                        fgColor: { argb: 'FFFECACA' }
                    };
                }
            });

            currentRow++;
        });

        // Add borders to title and header rows
        titleRow.eachCell(cell => {
            cell.border = {
                top: { style: 'medium', color: { argb: 'FFDC2626' } },
                left: { style: 'thin', color: { argb: 'FFDC2626' } },
                bottom: { style: 'thin', color: { argb: 'FFDC2626' } },
                right: { style: 'thin', color: { argb: 'FFDC2626' } }
            };
        });

        headerRow.eachCell(cell => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FFDC2626' } },
                left: { style: 'thin', color: { argb: 'FFDC2626' } },
                bottom: { style: 'medium', color: { argb: 'FFDC2626' } },
                right: { style: 'thin', color: { argb: 'FFDC2626' } }
            };
        });

        // Add autofilter to header row (columns A through L)
        sheet.autoFilter = {
            from: { row: 2, column: 1 },
            to: { row: 2, column: 12 }
        };

        console.log(`  ✓ Created Failed Actions sheet with ${failedActions.length} failed action(s)`);
        console.log(`  ✓ Added autofilter to Failed Actions sheet (columns A-L)`);
    }

    /**
     * Create timing summary sheet with phase timing breakdown
     */
    createTimingSummarySheet(workbook, results) {
        const sheet = workbook.addWorksheet('Timing Summary', {
            views: [{ state: 'frozen', xSplit: 0, ySplit: 2 }]
        });

        console.log('\n⏱️  Creating Timing Summary Sheet...');

        // Title row
        const titleRow = sheet.getRow(1);
        titleRow.height = 35;
        titleRow.getCell(1).value = 'Workflow Timing Summary - Phase-by-Phase Breakdown';
        titleRow.getCell(1).font = { size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
        titleRow.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF667EEA' }
        };
        titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' };
        sheet.mergeCells('A1:J1');

        // Header row
        const headerRow = sheet.getRow(2);
        headerRow.height = 25;
        headerRow.values = [
            'Workflow Name',
            'Test Case',
            'Chain ID',
            'YAML Verification (ms)',
            'Deployment TX (ms)',
            'Wait for CLAIMED (ms)',
            'Activation TX (ms)',
            'Wait for DEPLOYED (ms)',
            'Total Time (ms)',
            'Status'
        ];

        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        headerRow.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FF667EEA' }
        };
        headerRow.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

        // Set column widths
        sheet.getColumn(1).width = 30;  // Workflow Name
        sheet.getColumn(2).width = 35;  // Test Case
        sheet.getColumn(3).width = 12;  // Chain ID
        sheet.getColumn(4).width = 18;  // YAML Verification
        sheet.getColumn(5).width = 18;  // Deployment TX
        sheet.getColumn(6).width = 18;  // Wait for CLAIMED
        sheet.getColumn(7).width = 18;  // Activation TX
        sheet.getColumn(8).width = 18;  // Wait for DEPLOYED
        sheet.getColumn(9).width = 18;  // Total Time
        sheet.getColumn(10).width = 20; // Status

        let currentRow = 3;

        // Collect timing data from successful and activated workflows
        const timingData = [];

        // Process successful deployments
        [...(results.successful || []), ...(results.failed || [])].forEach(deployment => {
            const workflowName = deployment.workflowName;
            
            // Find corresponding activation
            const activation = [...(results.workflows || []), ...(results.statusFailed || [])].find(
                a => a.workflowName === workflowName
            );

            timingData.push({
                workflowName: workflowName,
                testCase: deployment.testCase || 'Unknown',
                chainId: deployment.chainId || 'N/A',
                verificationTime: deployment.verificationTime || 'N/A',
                deploymentTxTime: deployment.responseTime || 'N/A',
                waitForClaimed: activation?.deploymentToClaimed || 'N/A',
                activationTxTime: activation?.responseTime || 'N/A',
                waitForDeployed: activation?.activationToDeployed || 'N/A',
                totalTime: activation?.totalActivationTime || 'N/A',
                status: activation?.status || deployment.status || 'Unknown'
            });
        });

        // Populate data rows
        timingData.forEach((timing, index) => {
            const row = sheet.getRow(currentRow);
            row.height = 25;

            const formatTime = (val) => {
                if (val === 'N/A' || val === null || val === undefined) return 'N/A';
                return typeof val === 'number' ? val : val;
            };

            row.values = [
                timing.workflowName,
                timing.testCase,
                timing.chainId,
                formatTime(timing.verificationTime),
                formatTime(timing.deploymentTxTime),
                formatTime(timing.waitForClaimed),
                formatTime(timing.activationTxTime),
                formatTime(timing.waitForDeployed),
                formatTime(timing.totalTime),
                timing.status
            ];

            // Zebra striping
            const bgColor = index % 2 === 0 ? 'FFF9FAFB' : 'FFFFFFFF';
            row.eachCell((cell, colNumber) => {
                cell.fill = {
                    type: 'pattern',
                    pattern: 'solid',
                    fgColor: { argb: bgColor }
                };
                cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: false };
                cell.border = {
                    top: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    left: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
                    right: { style: 'thin', color: { argb: 'FFE5E7EB' } }
                };

                // Color code Status column (column 10)
                if (colNumber === 10) {
                    const value = cell.value;
                    if (value === 'WORKFLOW_DEPLOYED') {
                        cell.font = { color: { argb: 'FF059669' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFD1FAE5' }
                        };
                    } else if (value === 'DEPLOYMENT_FAILED' || value === 'INITIALISATION_FAILED' || value === 'TRIGGER_WEBHOOK_FAILED') {
                        cell.font = { color: { argb: 'FFDC2626' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFEE2E2' }
                        };
                    } else {
                        cell.font = { color: { argb: 'FFF59E0B' }, bold: true };
                        cell.fill = {
                            type: 'pattern',
                            pattern: 'solid',
                            fgColor: { argb: 'FFFEF3C7' }
                        };
                    }
                }

                // Format timing columns as numbers
                if (colNumber >= 4 && colNumber <= 9 && cell.value !== 'N/A') {
                    cell.numFmt = '#,##0';
                }
            });

            currentRow++;
        });

        // Add summary statistics
        currentRow += 2;
        const summaryRow = sheet.getRow(currentRow);
        summaryRow.height = 30;
        summaryRow.getCell(1).value = 'Average Times:';
        summaryRow.getCell(1).font = { bold: true, size: 12 };
        summaryRow.getCell(1).fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: 'FFE0E7FF' }
        };

        // Calculate averages
        const validTimes = {
            verification: timingData.filter(t => typeof t.verificationTime === 'number').map(t => t.verificationTime),
            deploymentTx: timingData.filter(t => typeof t.deploymentTxTime === 'number').map(t => t.deploymentTxTime),
            waitClaimed: timingData.filter(t => typeof t.waitForClaimed === 'number').map(t => t.waitForClaimed),
            activationTx: timingData.filter(t => typeof t.activationTxTime === 'number').map(t => t.activationTxTime),
            waitDeployed: timingData.filter(t => typeof t.waitForDeployed === 'number').map(t => t.waitForDeployed),
            total: timingData.filter(t => typeof t.totalTime === 'number').map(t => t.totalTime)
        };

        const avg = (arr) => arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 0;

        summaryRow.getCell(4).value = avg(validTimes.verification);
        summaryRow.getCell(5).value = avg(validTimes.deploymentTx);
        summaryRow.getCell(6).value = avg(validTimes.waitClaimed);
        summaryRow.getCell(7).value = avg(validTimes.activationTx);
        summaryRow.getCell(8).value = avg(validTimes.waitDeployed);
        summaryRow.getCell(9).value = avg(validTimes.total);

        for (let col = 4; col <= 9; col++) {
            const cell = summaryRow.getCell(col);
            cell.font = { bold: true, size: 11 };
            cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FFE0E7FF' }
            };
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
            cell.numFmt = '#,##0';
        }

        // Add borders to title and header rows
        titleRow.eachCell(cell => {
            cell.border = {
                top: { style: 'medium', color: { argb: 'FF667EEA' } },
                left: { style: 'thin', color: { argb: 'FF667EEA' } },
                bottom: { style: 'thin', color: { argb: 'FF667EEA' } },
                right: { style: 'thin', color: { argb: 'FF667EEA' } }
            };
        });

        headerRow.eachCell(cell => {
            cell.border = {
                top: { style: 'thin', color: { argb: 'FF667EEA' } },
                left: { style: 'thin', color: { argb: 'FF667EEA' } },
                bottom: { style: 'medium', color: { argb: 'FF667EEA' } },
                right: { style: 'thin', color: { argb: 'FF667EEA' } }
            };
        });

        // Add autofilter to header row (columns A through J)
        sheet.autoFilter = {
            from: { row: 2, column: 1 },
            to: { row: 2, column: 10 }
        };

        console.log(`  ✓ Created Timing Summary sheet with ${timingData.length} workflow(s)`);
        console.log(`  ✓ Added autofilter to Timing Summary sheet (columns A-J)`);
        console.log(`  ✓ Average times calculated and displayed`);
    }
}
