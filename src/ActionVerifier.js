import fetch from 'node-fetch';

/**
 * ActionVerifier - Verifies workflow actions after deployment based on trigger configuration
 */
export class ActionVerifier {
    constructor(config) {
        this.config = config;
        this.actionLogsCache = new Map();
    }

    /**
     * Calculate wait time based on trigger type from YAML
     */
    calculateWaitTime(triggerType, triggerConfig = {}) {
        const waitTimes = {
            'Immediate': 10000,        // 10 seconds
            'BlockNumber': 30000,      // 30 seconds
            'TimeInterval': (triggerConfig.interval || 60) * 1000 + 10000, // interval + buffer
            'Event': 60000,            // 60 seconds
            'OraclePrice': 45000,      // 45 seconds
            'NA': 15000                // 15 seconds default
        };

        return waitTimes[triggerType] || 30000;
    }

    /**
     * Parse trigger type from YAML content
     * Returns both simplified type (for wait time calculation) and display type (for reports)
     */
    parseTriggerType(yamlContent) {
        try {
            // Extract ExecuteAfter and RepeatEvery for display
            const executeAfterMatch = yamlContent.match(/^\s*ExecuteAfter:\s*(.+)$/m);
            const repeatEveryMatch = yamlContent.match(/^\s*RepeatEvery:\s*(.+)$/m);
            
            const executeAfter = executeAfterMatch ? executeAfterMatch[1].trim() : 'NA';
            const repeatEvery = repeatEveryMatch ? repeatEveryMatch[1].trim() : 'NA';
            
            // Build display trigger type (matches Feature Matrix format)
            let displayType = executeAfter;
            if (repeatEvery && repeatEvery !== 'NA') {
                displayType = `${executeAfter} + ${repeatEvery}`;
            }
            
            // Extract Trigger section for wait time calculation
            const triggerMatch = yamlContent.match(/Trigger:\s*\n([\s\S]*?)(?=\n(?:Recurring|Actions|Execution):)/m);
            if (!triggerMatch) return { 
                type: 'NA', 
                displayType: displayType,
                executeAfter: executeAfter,
                repeatEvery: repeatEvery,
                config: {} 
            };

            const triggerSection = triggerMatch[1];

            // Determine simplified type for wait time calculation
            let simplifiedType = 'Immediate';
            let config = {};

            // Check for different trigger types
            if (triggerSection.includes('BlockNumber:') && !triggerSection.includes('BlockNumber: NA')) {
                const blockMatch = triggerSection.match(/BlockNumber:\s*(\d+)/);
                simplifiedType = 'BlockNumber';
                config = { blockNumber: blockMatch ? parseInt(blockMatch[1]) : null };
            } else if (triggerSection.includes('Event:') && !triggerSection.includes('Event: NA')) {
                const eventMatch = triggerSection.match(/Event:\s*"([^"]+)"/);
                simplifiedType = 'Event';
                config = { event: eventMatch ? eventMatch[1] : null };
            } else if (triggerSection.includes('OraclePrice:') && !triggerSection.includes('OraclePrice: NA')) {
                simplifiedType = 'OraclePrice';
            }

            // Check recurring section for TimeInterval
            const recurringMatch = yamlContent.match(/Recurring:\s*\n([\s\S]*?)(?=\nActions:)/m);
            if (recurringMatch) {
                const recurringSection = recurringMatch[1];
                if (recurringSection.includes('TimeInterval:') && !recurringSection.includes('TimeInterval: NA')) {
                    const intervalMatch = recurringSection.match(/TimeInterval:\s*(\d+)/);
                    if (simplifiedType === 'Immediate') {
                        simplifiedType = 'TimeInterval';
                    }
                    config.interval = intervalMatch ? parseInt(intervalMatch[1]) : 60;
                }
            }

            return { 
                type: simplifiedType,  // For wait time calculation
                displayType: displayType,  // For display in reports (matches Feature Matrix)
                executeAfter: executeAfter,
                repeatEvery: repeatEvery,
                config: config 
            };
        } catch (error) {
            console.error('Error parsing trigger type:', error.message);
            return { 
                type: 'NA', 
                displayType: 'NA',
                executeAfter: 'NA',
                repeatEvery: 'NA',
                config: {} 
            };
        }
    }

    /**
     * Fetch action logs for a deployer address
     */
    async fetchActionLogs(deployerAddress) {
        try {
            const url = `https://kwala-test.kalp.network/workflow/actionLog/view/list/${deployerAddress.toLowerCase()}`;
            console.log(`  📡 Fetching action logs from: ${url}`);

            const response = await fetch(url, {
                method: 'GET',
                headers: { 'Content-Type': 'application/json' }
            });

            if (!response.ok) {
                console.log(`  ⚠️ Action logs API returned status ${response.status}`);
                return [];
            }

            const data = await response.json();
            const actionLogs = data.action_logs || [];
            
            console.log(`  ✓ Fetched ${actionLogs.length} action logs`);
            return actionLogs;
        } catch (error) {
            console.error(`  ❌ Error fetching action logs: ${error.message}`);
            return [];
        }
    }

    /**
     * Verify actions for a specific workflow
     */
    async verifyWorkflowActions(workflowName, deployerAddress, triggerInfo, yamlContent) {
        console.log(`\n🔍 Verifying actions for workflow: ${workflowName}`);
        console.log(`  Trigger Type: ${triggerInfo.displayType || triggerInfo.type}`);

        // Calculate wait time based on simplified trigger type
        const waitTime = this.calculateWaitTime(triggerInfo.type, triggerInfo.config);
        console.log(`  ⏳ Waiting ${waitTime / 1000}s for trigger to execute...`);

        // Wait for trigger to potentially execute
        await new Promise(resolve => setTimeout(resolve, waitTime));

        // Fetch action logs
        const actionLogs = await this.fetchActionLogs(deployerAddress);

        // Filter logs for this specific workflow
        const workflowActions = actionLogs.filter(log => log.workflow_id === workflowName);

        console.log(`  📊 Found ${workflowActions.length} action(s) for this workflow`);

        // Analyze actions
        const verification = {
            workflowName: workflowName,
            triggerType: triggerInfo.type,
            triggerConfig: triggerInfo.config,
            actionsFound: workflowActions.length > 0,
            actionCount: workflowActions.length,
            successfulActions: workflowActions.filter(a => a.success).length,
            failedActions: workflowActions.filter(a => !a.success).length,
            allSuccessful: workflowActions.length > 0 && workflowActions.every(a => a.success),
            lastExecution: workflowActions.length > 0 ? workflowActions[0] : null,
            actionDetails: workflowActions.map(action => ({
                actionId: action.action_id,
                chainId: action.chain_id,
                success: action.success,
                executionTime: action.execution_time,
                gasFees: action.gas_fees,
                error: action.error || 'None',
                timestamp: action.created_at,
                nextRun: action.next_run
            })),
            verificationStatus: 'PENDING'
        };

        // Determine verification status
        if (workflowActions.length === 0) {
            verification.verificationStatus = 'NO_ACTIONS_FOUND';
            verification.verificationMessage = 'No actions executed yet. May need more time or trigger conditions not met.';
            console.log(`  ⚠️ Status: ${verification.verificationStatus}`);
        } else if (verification.allSuccessful) {
            verification.verificationStatus = 'VERIFIED_SUCCESS';
            verification.verificationMessage = `All ${workflowActions.length} action(s) executed successfully.`;
            console.log(`  ✅ Status: ${verification.verificationStatus}`);
        } else {
            verification.verificationStatus = 'VERIFIED_WITH_FAILURES';
            verification.verificationMessage = `${verification.successfulActions} succeeded, ${verification.failedActions} failed.`;
            console.log(`  ⚠️ Status: ${verification.verificationStatus}`);
        }

        // Show action details
        if (workflowActions.length > 0) {
            console.log(`  📋 Action Details:`);
            workflowActions.forEach((action, index) => {
                console.log(`    ${index + 1}. Action: ${action.action_id}`);
                console.log(`       Chain: ${action.chain_id}, Success: ${action.success}`);
                console.log(`       Execution Time: ${action.execution_time}s`);
                console.log(`       Gas Fees: ${action.gas_fees}`);
                if (action.error) {
                    console.log(`       Error: ${action.error}`);
                }
                if (action.next_run) {
                    const nextRunDate = new Date(action.next_run * 1000);
                    console.log(`       Next Run: ${nextRunDate.toLocaleString()}`);
                }
            });
        }

        return verification;
    }

    /**
     * Verify actions for multiple workflows
     */
    async verifyMultipleWorkflows(workflowResults, yamlContents) {
        console.log('\n' + '='.repeat(80));
        console.log('🔍 ACTION VERIFICATION PHASE');
        console.log('='.repeat(80));

        const verifications = [];
        const deployerWorkflows = new Map();

        // Filter and group only WORKFLOW_DEPLOYED workflows by deployer
        const workflowDeployedResults = [...(workflowResults.workflows || [])].filter(result => {
            // Only include workflows that have successfully reached WORKFLOW_DEPLOYED status
            return result.success === true && result.workflowDeployed === true;
        });

        console.log(`\n📊 Found ${workflowDeployedResults.length} workflow(s) with WORKFLOW_DEPLOYED status`);

        if (workflowDeployedResults.length === 0) {
            console.log(`⚠️ No workflows with WORKFLOW_DEPLOYED status. Skipping action verification.`);
            return verifications;
        }

        // Group workflows by deployer
        workflowDeployedResults.forEach(result => {
            if (!result.owner) return;
            
            const deployer = result.owner.toLowerCase();
            if (!deployerWorkflows.has(deployer)) {
                deployerWorkflows.set(deployer, []);
            }
            deployerWorkflows.get(deployer).push(result);
        });

        console.log(`\n📊 Verifying actions for ${deployerWorkflows.size} deployer(s)...`);

        // Process each deployer's workflows
        for (const [deployer, workflows] of deployerWorkflows.entries()) {
            console.log(`\n👤 Deployer: ${deployer}`);
            console.log(`  Workflows (WORKFLOW_DEPLOYED): ${workflows.length}`);

            // Fetch action logs once per deployer
            const actionLogs = await this.fetchActionLogs(deployer);
            
            // Cache for this session
            this.actionLogsCache.set(deployer, actionLogs);

            for (const workflow of workflows) {
                const workflowName = workflow.workflowName;
                const yamlContent = yamlContents[workflowName] || '';

                // Parse trigger type
                const triggerInfo = this.parseTriggerType(yamlContent);

                // Filter logs for this workflow
                const workflowActions = actionLogs.filter(log => log.workflow_id === workflowName);

                const verification = {
                    workflowName: workflowName,
                    deployer: deployer,
                    chainId: workflow.chainId,
                    triggerType: triggerInfo.displayType,  // Use displayType for report
                    triggerTypeSimplified: triggerInfo.type,  // Keep simplified for calculations
                    executeAfter: triggerInfo.executeAfter,
                    repeatEvery: triggerInfo.repeatEvery,
                    triggerConfig: triggerInfo.config,
                    actionsFound: workflowActions.length > 0,
                    actionCount: workflowActions.length,
                    successfulActions: workflowActions.filter(a => a.success).length,
                    failedActions: workflowActions.filter(a => !a.success).length,
                    allSuccessful: workflowActions.length > 0 && workflowActions.every(a => a.success),
                    lastExecution: workflowActions.length > 0 ? workflowActions[0] : null,
                    actionDetails: workflowActions.map(action => ({
                        actionId: action.action_id,
                        chainId: action.chain_id,
                        success: action.success,
                        executionTime: action.execution_time,
                        gasFees: action.gas_fees,
                        error: action.error || 'None',
                        timestamp: action.created_at,
                        nextRun: action.next_run
                    }))
                };

                // Determine verification status
                if (workflowActions.length === 0) {
                    verification.verificationStatus = 'NO_ACTIONS_FOUND';
                    verification.verificationMessage = 'No actions executed yet. Trigger conditions may not be met.';
                } else if (verification.allSuccessful) {
                    verification.verificationStatus = 'VERIFIED_SUCCESS';
                    verification.verificationMessage = `All ${workflowActions.length} action(s) executed successfully.`;
                } else {
                    verification.verificationStatus = 'VERIFIED_WITH_FAILURES';
                    verification.verificationMessage = `${verification.successfulActions} succeeded, ${verification.failedActions} failed.`;
                }

                verifications.push(verification);

                // Log summary
                const statusIcon = verification.verificationStatus === 'VERIFIED_SUCCESS' ? '✅' : 
                                  verification.verificationStatus === 'NO_ACTIONS_FOUND' ? '⏳' : '⚠️';
                console.log(`  ${statusIcon} ${workflowName}: ${verification.verificationMessage}`);
            }
        }

        // Print summary
        this.printVerificationSummary(verifications);

        return verifications;
    }

    /**
     * Print verification summary
     */
    printVerificationSummary(verifications) {
        console.log('\n' + '='.repeat(80));
        console.log('📊 ACTION VERIFICATION SUMMARY');
        console.log('='.repeat(80));

        const totalWorkflows = verifications.length;
        const verified = verifications.filter(v => v.verificationStatus === 'VERIFIED_SUCCESS').length;
        const noActions = verifications.filter(v => v.verificationStatus === 'NO_ACTIONS_FOUND').length;
        const withFailures = verifications.filter(v => v.verificationStatus === 'VERIFIED_WITH_FAILURES').length;

        console.log(`\n📈 Total Workflows: ${totalWorkflows}`);
        console.log(`✅ Verified Success: ${verified}`);
        console.log(`⏳ No Actions Found: ${noActions}`);
        console.log(`⚠️ With Failures: ${withFailures}`);

        // Breakdown by trigger type
        console.log('\n📋 Breakdown by Trigger Type:');
        const byTrigger = {};
        verifications.forEach(v => {
            if (!byTrigger[v.triggerType]) {
                byTrigger[v.triggerType] = { total: 0, verified: 0, noActions: 0 };
            }
            byTrigger[v.triggerType].total++;
            if (v.verificationStatus === 'VERIFIED_SUCCESS') byTrigger[v.triggerType].verified++;
            if (v.verificationStatus === 'NO_ACTIONS_FOUND') byTrigger[v.triggerType].noActions++;
        });

        Object.entries(byTrigger).forEach(([trigger, stats]) => {
            console.log(`  ${trigger}: ${stats.verified}/${stats.total} verified, ${stats.noActions} pending`);
        });

        console.log('\n' + '='.repeat(80));
    }

    /**
     * Get cached action logs for a deployer
     */
    getCachedActionLogs(deployerAddress) {
        return this.actionLogsCache.get(deployerAddress.toLowerCase()) || [];
    }
}
