import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { WorkflowDeployer } from './src/WorkflowDeployer.js';
import { ResultsManager } from './src/ResultsManager.js';
import { ActionVerifier } from './src/ActionVerifier.js';
import { getTemplate } from './templates/workflowTemplates.js';
import { EmailService } from './src/EmailService.js';
import { generateRandomName, generateFutureExpiresIn, sleep } from './src/utils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * PerformanceTest - Main orchestrator for workflow deployment performance testing
 */
class PerformanceTest {
    constructor(config, credentials, options = {}) {
        this.config = config;
        this.credentials = credentials;
        this.options = options;
        this.deployer = new WorkflowDeployer(config, credentials);
        this.resultsManager = new ResultsManager(config, this.deployer.wallet.address);
        this.actionVerifier = new ActionVerifier(config);
        this.yamlContents = {};
    }

    /**
     * Run the performance test
     */
    async run() {
        console.log("=== WORKFLOW DEPLOYMENT PERFORMANCE TEST ===\n");
        console.log("Configuration:");
        console.log(`  - Requests per second: ${this.config.performance.requestsPerSecond}`);
        console.log(`  - Total duration: ${this.config.performance.totalDurationSeconds} seconds`);
        console.log(`  - Expected total requests: ${this.config.performance.requestsPerSecond * this.config.performance.totalDurationSeconds}`);
        console.log(`  - Network: ${this.config.network.rpcUrl}`);
        console.log(`  - Contract: ${this.config.contract.address}\n`);

        // Get initial balance and recharge if needed
        const balance = await this.deployer.getBalance();
        console.log("Initial balance:", balance, "KWALA");
        
        // Check if balance is low and recharge if necessary (threshold: 0.01 KWALA)
        const rechargeResult = await this.deployer.checkAndRecharge(0.01);
        if (rechargeResult.recharged) {
            console.log("✅ Balance topped up successfully\n");
        } else {
            console.log("✅ Balance sufficient\n");
        }
        
        console.log("Starting deployment test...\n");

        // Start tracking
        this.resultsManager.start();

        const delayBetweenRequests = 1000 / this.config.performance.requestsPerSecond;
        
        // Priority 1: Check for YAML files — use custom directory if provided via options
        const yamlDir = this.options.yamlDirectory || path.join(__dirname, 'data', 'yaml_workflows');
        let yamlFiles = [];
        try {
            const files = await fs.readdir(yamlDir);
            // Filter YAML files and exclude templates/documentation files
            yamlFiles = files.filter(f => {
                const lower = f.toLowerCase();
                return (lower.endsWith('.yaml') || lower.endsWith('.yml')) 
                    && !lower.includes('template') 
                    && !lower.includes('readme')
                    && !lower.includes('example');
            });
            
            // Sort files: priority files first, then alphabetically
            yamlFiles.sort((a, b) => {
                const aLower = a.toLowerCase();
                const bLower = b.toLowerCase();
                const aPriority = aLower.includes('priority');
                const bPriority = bLower.includes('priority');
                
                // Priority files come first
                if (aPriority && !bPriority) return -1;
                if (!aPriority && bPriority) return 1;
                
                // Otherwise alphabetical
                return a.localeCompare(b);
            });
        } catch (err) {
            // No yaml_workflows directory
            yamlFiles = [];
        }

        // Priority 2: Check for workflows.json data file
        const dataFilePath = path.join(__dirname, 'data', 'workflows.json');
        let dataEntries = null;
        if (yamlFiles.length === 0) {
            try {
                const raw = await fs.readFile(dataFilePath, 'utf-8');
                dataEntries = JSON.parse(raw);
                if (!Array.isArray(dataEntries) || dataEntries.length === 0) {
                    dataEntries = null;
                }
            } catch (err) {
                // No data file - proceed with generated workloads
                dataEntries = null;
            }
        }

        let totalIterations;
        if (yamlFiles.length > 0) {
            console.log(`  - Using YAML files from: ${yamlDir} ( ${yamlFiles.length} files )`);
            totalIterations = yamlFiles.length;
        } else if (dataEntries) {
            console.log(`  - Using data file: ${dataFilePath} ( ${dataEntries.length} entries )`);
            totalIterations = dataEntries.length;
        } else {
            totalIterations = this.config.performance.requestsPerSecond * this.config.performance.totalDurationSeconds;
        }

        const PASS_STATUSES = ['WORKFLOW_DEPLOYED', 'WORKFLOW_ACTIVATED'];
        const FAIL_STATUSES = ['DEPLOYMENT_FAILED', 'INITIALISATION_FAILED', 'TRIGGER_WEBHOOK_FAILED', 'ACTIVATION_FAILED', 'WORKFLOW_FAILED'];
        const RESOLVED_STATUSES = [...PASS_STATUSES, ...FAIL_STATUSES];

        for (let i = 0; i < totalIterations; i++) {
            const iterationStart = Date.now();
            
            // Prepare workflow parameters (from YAML file, data file entry, or generated)
            let entry = null;
            let yamlContent = null;
            
            if (yamlFiles.length > 0) {
                // Load YAML file
                const yamlFilePath = path.join(yamlDir, yamlFiles[i]);
                try {
                    yamlContent = await fs.readFile(yamlFilePath, 'utf-8');
                    console.log(`  📄 Loaded YAML from: ${yamlFiles[i]}`);
                } catch (err) {
                    console.error(`  ✗ Failed to read ${yamlFiles[i]}: ${err.message}`);
                }
            } else if (dataEntries) {
                entry = dataEntries[i];
            }

            // Determine template and workflow YAML
            let workflowName;
            let workflowYaml;
            let expiresIn;
            let chainId = null;
            let actionName = null;
            let actionType = null;
            let chainIdRemark = null;

            if (yamlContent) {
                // Extract workflow name from YAML content
                const nameMatch = yamlContent.match(/^Name:\s*(.+)$/m);
                const extractedName = nameMatch ? nameMatch[1].trim() : null;
                
                // Generate random name if placeholder or missing
                if (!extractedName || extractedName === 'DYNAMIC_NAME_PLACEHOLDER') {
                    workflowName = generateRandomName();
                    // Replace the placeholder in YAML content
                    yamlContent = yamlContent.replace(/^Name:\s*.+$/m, `Name: ${workflowName}`);
                } else {
                    workflowName = extractedName;
                }
                
                // Generate ExpiresIn timestamp: 2 hours from now
                const now = Math.floor(Date.now() / 1000);
                expiresIn = now + (2 * 60 * 60); // 2 hours in seconds
                
                // Replace ExpiresIn in YAML content with dynamic timestamp
                // Match both numeric values and DYNAMIC_TIMESTAMP_PLACEHOLDER
                const expiresMatch = yamlContent.match(/^\s*ExpiresIn:\s*(.+)$/m);
                if (expiresMatch) {
                    const originalValue = expiresMatch[1].trim();
                    console.log(`  🔄 Replacing ExpiresIn: ${originalValue} → ${expiresIn}`);
                    yamlContent = yamlContent.replace(/^\s*ExpiresIn:\s*.+$/m, `  ExpiresIn: ${expiresIn}`);
                } else {
                    console.log(`  ⚠️ ExpiresIn not found in YAML, adding it`);
                    // If ExpiresIn not found, add it after ExecuteAfter
                    yamlContent = yamlContent.replace(/^(\s*ExecuteAfter:.+)$/m, `$1\n  ExpiresIn: ${expiresIn}`);
                }
                // Verify API requires SmartWallet to be a valid EVM address; literal NA is treated as missing
                                const deployerAddr = this.deployer.wallet.address;
                                if (/^\s*SmartWallet:\s*NA\s*$/m.test(yamlContent)) {
                                    yamlContent = yamlContent.replace(/^(\s*SmartWallet:\s*)NA\s*$/gm, `$1${deployerAddr}`);
                                    console.log(`  🔄 Replaced SmartWallet: NA → ${deployerAddr} (deployer)`);
                                }

                // Extract ChainID from Actions section ONLY (ignore Trigger/Recurring ChainID)
                const actionsMatch = yamlContent.match(/Actions:\s*\n([\s\S]*?)(?=\nExecution:)/m);
                
                if (actionsMatch) {
                    const actionsBlock = actionsMatch[1];
                    
                    // Extract all ChainIDs from all actions (handle multiple actions)
                    const chainMatches = actionsBlock.matchAll(/^\s*ChainID:\s*(.+)$/gm);
                    const allChainIds = [];
                    const allActionNames = [];
                    const allActionTypes = [];
                    
                    // Extract all action names and types
                    const nameMatches = actionsBlock.matchAll(/^\s*-?\s*Name:\s*(.+)$/gm);
                    for (const match of nameMatches) {
                        allActionNames.push(match[1].trim());
                    }
                    
                    const typeMatches = actionsBlock.matchAll(/^\s*Type:\s*(.+)$/gm);
                    for (const match of typeMatches) {
                        allActionTypes.push(match[1].trim());
                    }
                    
                    // Collect all ChainIDs
                    for (const match of chainMatches) {
                        const chainValue = match[1].trim();
                        allChainIds.push(chainValue);
                    }
                    
                    // Priority: Use first non-NA ChainID, otherwise use first NA
                    let selectedChainId = null;
                    let selectedIndex = -1;
                    
                    for (let i = 0; i < allChainIds.length; i++) {
                        const chainValue = allChainIds[i];
                        if (chainValue !== 'NA' && chainValue.toLowerCase() !== 'na' && !isNaN(chainValue)) {
                            selectedChainId = parseInt(chainValue);
                            selectedIndex = i;
                            break;
                        }
                    }
                    
                    // If no valid ChainID found, use first one (even if NA)
                    if (selectedChainId === null && allChainIds.length > 0) {
                        selectedIndex = 0;
                        const chainValue = allChainIds[0];
                        if (chainValue === 'NA' || chainValue.toLowerCase() === 'na') {
                            chainIdRemark = `ChainID is NA in Actions section for ${allActionTypes[0] || 'action'} '${allActionNames[0] || 'unknown'}' - using default network chain`;
                            chainId = this.config.network.chainId;
                        }
                    } else if (selectedChainId !== null) {
                        chainId = selectedChainId;
                    }
                    
                    // Set action name and type from the selected action
                    if (selectedIndex >= 0) {
                        actionName = allActionNames[selectedIndex] || null;
                        actionType = allActionTypes[selectedIndex] || null;
                    }
                    
                    // If still no chainId, set default
                    if (chainId === null) {
                        chainIdRemark = `ChainID not found in Actions section - using default network chain`;
                        chainId = this.config.network.chainId;
                    }
                } else {
                    // Actions section not found
                    chainIdRemark = `Actions section not found in YAML - using default network chain`;
                    chainId = this.config.network.chainId;
                }
                
                workflowYaml = yamlContent;
            } else if (entry) {
                // Name
                workflowName = entry.name || generateRandomName();

                // ChainID from entry or default
                chainId = entry.chainId || this.config.network.chainId;

                // ExpiresIn: support explicit timestamp, days offset, or fallback
                if (entry.expiresInTimestamp) {
                    expiresIn = entry.expiresInTimestamp;
                } else if (entry.expiresInDays || entry.expiresInDays === 0) {
                    const now = Math.floor(Date.now() / 1000);
                    expiresIn = now + Math.floor(entry.expiresInDays) * 24 * 60 * 60;
                } else {
                    expiresIn = generateFutureExpiresIn();
                }

                // If YAML provided directly in data file, use it; otherwise use template
                if (entry.yaml) {
                    // allow placeholders for ${workflowName} and ${expiresIn}
                    workflowYaml = entry.yaml.replace(/\$\{workflowName\}/g, workflowName).replace(/\$\{expiresIn\}/g, String(expiresIn));
                } else {
                    const templateName = entry.templateName || this.options.templateName || 'nftPointsWorkflow';
                    const template = getTemplate(templateName);
                    workflowYaml = template.template(workflowName, expiresIn);
                }
            } else {
                // No data entries - fallback to original behavior
                workflowName = generateRandomName();
                expiresIn = generateFutureExpiresIn();
                chainId = this.config.network.chainId;
                const templateName = this.options.templateName || 'nftPointsWorkflow';
                const template = getTemplate(templateName);
                workflowYaml = template.template(workflowName, expiresIn);
            }
            
            // Step 1: Verify YAML before deployment (compilation check)
            const testCaseName = yamlFiles.length > 0 ? yamlFiles[i] : (dataEntries ? `Data Entry ${i + 1}` : `Generated ${i + 1}`);
            console.log(`\n${"=".repeat(80)}`);
            console.log(`[${i + 1}/${totalIterations}] 🔍 YAML VERIFICATION PHASE: ${testCaseName}`);
            console.log(`${"=".repeat(80)}`);
            
            // Track timing: YAML Verification
            const verificationStartTime = Date.now();
            const verificationResult = await this.deployer.verifyWorkflowYaml(workflowYaml, testCaseName);
            const verificationTime = Date.now() - verificationStartTime;
            
            if (!verificationResult.success) {
                if (verificationResult.networkError) {
                    // Verification server was down — YAML is known-good, proceed to deploy
                    console.log(`\n  ⚠️  VERIFICATION SKIPPED (server unreachable) — deploying anyway`);
                    console.log(`  📛 Reason: ${verificationResult.error}`);
                    console.log(`  ➡️  Proceeding to deployment...\n`);
                } else {
                    console.log(`\n  ❌ YAML VERIFICATION FAILED`);
                    console.log(`  📛 Error: ${verificationResult.error}`);
                    console.log(`  ⏱️  Response Time: ${verificationResult.responseTime}ms`);
                    console.log(`  🌐 HTTP Status: ${verificationResult.httpStatusCode || 'N/A'}`);
                    if (verificationResult.apiResponse) {
                        console.log(`  📦 Full API Response:`, JSON.stringify(verificationResult.apiResponse, null, 2));
                    }
                    console.log(`  ⏭️  Skipping deployment for this workflow\n`);

                    // Record as verification failure and skip deployment
                    this.resultsManager.recordDeployment({
                        success: false,
                        verificationFailed: true,
                        testCase: testCaseName,
                        chainId: chainId,
                        error: verificationResult.error,
                        errorDetails: verificationResult.errorDetails,
                        responseTime: verificationResult.responseTime,
                        httpStatusCode: verificationResult.httpStatusCode,
                        owner: this.deployer.wallet.address,
                        apiResponse: verificationResult.apiResponse
                    });

                    // Skip to next workflow
                    continue;
                }
            } else {
                console.log(`\n  ✅ YAML VERIFICATION PASSED`);
                console.log(`  ⏱️  Verification Time: ${verificationTime}ms`);
                console.log(`  ⏱️  API Response Time: ${verificationResult.responseTime}ms`);
                console.log(`  ✔️  Syntax Check: ${verificationResult.syntaxCheck ? '✅ PASS' : '❌ FAIL'}`);
                console.log(`  ✔️  Schema Validation: ${verificationResult.schemaValidation ? '✅ PASS' : '❌ FAIL'}`);
                console.log(`  ➡️  Proceeding to deployment...\n`);
            }
            
            // Check balance before deployment and recharge if necessary
            const balanceCheck = await this.deployer.checkAndRecharge(0.01);
            if (balanceCheck.recharged) {
                console.log(`  💳 Balance recharged before deployment ${i + 1}\n`);
            }
            
            // Get current nonce
            let nonce = await this.deployer.getNonce();
            
            // Step 2: Deploy workflow
            console.log(`[${i + 1}/${totalIterations}] Deploying: ${workflowName} | ChainID: ${chainId} | ExpiresIn: ${expiresIn} | Nonce: ${nonce}`);
            
            // Measure deployment transaction time (time to send & get response for deploy TX)
            const deploymentTxStartTime = Date.now();
            let deployResult = await this.deployer.deployWorkflow(workflowName, workflowYaml, nonce);
            const deploymentTxTime = Date.now() - deploymentTxStartTime;
            // Attach deployment TX time to the result for reporting and for activation timing
            deployResult.deploymentTxTime = deploymentTxTime;
            
            // MVCC/Gateway error: don't retry — retrying causes a duplicate Gateway-500.
            // Instead wait 5s and check actual blockchain status (the original tx often commits).
            let hadMVCC = false;
            if (deployResult.shouldRetry && (deployResult.mvccError || deployResult.gatewayError)) {
                hadMVCC = true;
                const errorType = deployResult.mvccError ? 'MVCC_READ_CONFLICT' : 'Gateway Error (500)';
                console.log(`  ⚠️  ${errorType} — waiting 5s to check if original TX committed...`);

                this.resultsManager.recordError({
                    phase: 'Deployment',
                    workflowName: workflowName,
                    testCase: yamlFiles.length > 0 ? yamlFiles[i] : (dataEntries ? `Data Entry ${i + 1}` : `Generated ${i + 1}`),
                    chainId: chainId,
                    errorType: errorType,
                    error: deployResult.error,
                    httpStatusCode: deployResult.httpStatusCode,
                    retried: false,
                });

                await sleep(5000);

                const statusAfterMVCC = await this.deployer.checkWorkflowStatus(workflowName);
                console.log(`  🔎 Status after 5s: ${statusAfterMVCC}`);

                if (statusAfterMVCC === 'WORKFLOW_DEPLOYED' || statusAfterMVCC === 'WORKFLOW_ACTIVATED') {
                    // TX self-healed — it committed despite the MVCC error
                    console.log(`  ✅ Original TX committed — workflow deployed`);
                    deployResult.success = true;
                    deployResult.mvccSelfHealed = true;
                    deployResult.currentStatus = statusAfterMVCC;
                } else {
                    // PENDING or any other status = TX was rejected by Fabric orderer.
                    // The backend created a PENDING record but the TX never committed.
                    // Polling will never resolve this — mark as failed immediately.
                    console.log(`  ✗ ${errorType} — TX rejected, status: ${statusAfterMVCC || 'unknown'}`);
                }
            }
            
            // Add chainId and testCase to deployment result
            deployResult.chainId = chainId;
            deployResult.testCase = yamlFiles.length > 0 ? yamlFiles[i] : (dataEntries ? `Data Entry ${i + 1}` : `Generated ${i + 1}`);
            
            // Add action metadata and chainId remark
            if (chainIdRemark) {
                deployResult.chainIdRemark = chainIdRemark;
            }
            if (actionName) {
                deployResult.actionName = actionName;
            }
            if (actionType) {
                deployResult.actionType = actionType;
            }
            
            // Store YAML content for action verification later
            if (workflowYaml) {
                this.yamlContents[workflowName] = workflowYaml;
            }
            
            // Extract event listening information from YAML
            const triggerEventMatch = workflowYaml.match(/^\s*TriggerEventName:\s*(.+)$/m);
            const recurringEventMatch = workflowYaml.match(/^\s*RecurringEventName:\s*(.+)$/m);
            const executeAfterMatch = workflowYaml.match(/^\s*ExecuteAfter:\s*(.+)$/m);
            const repeatEveryMatch = workflowYaml.match(/^\s*RepeatEvery:\s*(.+)$/m);
            
            if (triggerEventMatch && triggerEventMatch[1].trim() !== 'NA') {
                deployResult.triggerEventName = triggerEventMatch[1].trim();
                deployResult.hasEventListening = true;
            }
            if (recurringEventMatch && recurringEventMatch[1].trim() !== 'NA') {
                deployResult.recurringEventName = recurringEventMatch[1].trim();
                deployResult.hasEventListening = true;
            }
            // Extract ExecuteAfter feature from YAML (e.g., immediate, event, blockNumber, interval)
            if (executeAfterMatch && executeAfterMatch[1]) {
                deployResult.executeAfter = executeAfterMatch[1].trim();
            } else {
                deployResult.executeAfter = 'N/A';
            }
            // Extract RepeatEvery feature from YAML (e.g., oracle_price, time_interval, NA)
            if (repeatEveryMatch && repeatEveryMatch[1]) {
                deployResult.repeatEvery = repeatEveryMatch[1].trim();
            } else {
                deployResult.repeatEvery = 'N/A';
            }
            
            // Add verification timing to deploy result
            deployResult.verificationTime = verificationTime;
            
            // Record deployment result
            this.resultsManager.recordDeployment(deployResult);
            
            if (deployResult.success) {
                console.log(`  ✓ TX Submitted | TxHash: ${deployResult.txHash || 'N/A'} | Immediate Status: ${deployResult.currentStatus || 'PENDING'} | Response: ${deployResult.responseTime}ms`);
                this.resultsManager.recordWorkflow({
                    workflowName,
                    chainId,
                    testCase: testCaseName,
                    executeAfter: deployResult.executeAfter,
                    repeatEvery: deployResult.repeatEvery,
                    txHash: deployResult.txHash,
                    responseTime: deployResult.responseTime,
                    httpStatusCode: deployResult.httpStatusCode,
                    actionName: deployResult.actionName,
                    actionType: deployResult.actionType,
                    chainIdRemark: deployResult.chainIdRemark,
                    triggerEventName: deployResult.triggerEventName,
                    recurringEventName: deployResult.recurringEventName,
                    hasEventListening: deployResult.hasEventListening,
                    success: true,
                    workflowDeployed: PASS_STATUSES.includes(deployResult.currentStatus || ''),
                    status: deployResult.currentStatus || 'PENDING',
                    actualStatus: deployResult.currentStatus || 'PENDING',
                    deploymentTxTime: deploymentTxTime,
                });
            } else {
                console.log(`  ✗ Deployment Failed | Error: ${deployResult.error} | Response: ${deployResult.responseTime}ms`);
            }

            // After clean success: 8s gap to reduce MVCC conflicts on the Fabric orderer.
            // After MVCC self-heal: 3s (5s wait already ran). After failed MVCC: 8s extra.
            if (i < totalIterations - 1) {
                const extraDelay = !hadMVCC ? 8000 : (deployResult.success ? 3000 : 8000);
                await sleep(extraDelay);
            }

            console.log(`\n${"=".repeat(80)}\n`);
        }

        // End tracking
        this.resultsManager.end();

        // Post-deployment status check — poll until all resolve or timeout
        const POLL_INTERVAL_MS = 10000;  // check every 10s
        const MAX_WAIT_MS = this.options.statusCheckTimeout || 120000;
        const toCheck = this.resultsManager.results.workflows.filter(r => !RESOLVED_STATUSES.includes(r.actualStatus));

        if (toCheck.length > 0) {
            console.log(`\n⏳ Polling status for ${toCheck.length} workflow(s) (max ${MAX_WAIT_MS / 1000}s, every ${POLL_INTERVAL_MS / 1000}s)...`);
            const pollStart = Date.now();
            let pollRound = 0;

            while (Date.now() - pollStart < MAX_WAIT_MS) {
                await sleep(POLL_INTERVAL_MS);
                pollRound++;
                const elapsed = Math.round((Date.now() - pollStart) / 1000);
                console.log(`\n🔎 Poll #${pollRound} (${elapsed}s elapsed) — checking ${toCheck.filter(r => !RESOLVED_STATUSES.includes(r.actualStatus)).length} pending workflow(s)...`);

                await Promise.all(toCheck.map(async (record) => {
                    if (RESOLVED_STATUSES.includes(record.actualStatus)) return; // already settled
                    const status = await this.deployer.checkWorkflowStatus(record.workflowName);
                    record.actualStatus = status;
                    record.status = status;
                    if (PASS_STATUSES.includes(status)) {
                        record.workflowDeployed = true;
                        console.log(`  ✅ ${record.workflowName}: ${status}`);
                    } else if (FAIL_STATUSES.includes(status)) {
                        record.workflowDeployed = false;
                        record.success = false;
                        record.error = status;
                        console.log(`  ❌ ${record.workflowName}: ${status}`);
                    } else {
                        console.log(`  ⏳ ${record.workflowName}: ${status}`);
                    }
                }));

                const stillPending = toCheck.filter(r => !RESOLVED_STATUSES.includes(r.actualStatus));
                if (stillPending.length === 0) {
                    console.log(`  ✓ All workflows resolved.`);
                    break;
                }
            }
        }

        // Move actual failures out of workflows into statusFailed — always run, not just after polling
        const actuallyFailed = this.resultsManager.results.workflows.filter(
            r => FAIL_STATUSES.includes(r.actualStatus)
        );
        actuallyFailed.forEach(r => this.resultsManager.results.statusFailed.push(r));
        this.resultsManager.results.workflows = this.resultsManager.results.workflows.filter(
            r => !FAIL_STATUSES.includes(r.actualStatus)
        );
        // Update counts
        this.resultsManager.results.totalPassed = this.resultsManager.results.workflows.filter(r => r.workflowDeployed).length;
        this.resultsManager.results.totalPending = this.resultsManager.results.workflows.filter(r => !r.workflowDeployed).length;
        this.resultsManager.results.totalStatusFailed = this.resultsManager.results.statusFailed.length;
        const pass = this.resultsManager.results.totalPassed;
        const pending = this.resultsManager.results.totalPending;
        const fail = this.resultsManager.results.totalStatusFailed + this.resultsManager.results.totalFailed;
        console.log(`\n📊 Status Check: ✅ Pass: ${pass}  ⏳ Pending: ${pending}  ❌ Fail: ${fail}`);

        // Run action verification phase
        console.log(`\n🔍 Starting Action Verification Phase...`);
        const actionVerifications = await this.actionVerifier.verifyMultipleWorkflows(
            this.resultsManager.results, 
            this.yamlContents
        );
        
        // Add action verification results to results manager
        this.resultsManager.results.actionVerifications = actionVerifications;
        
        // Save and display results
        await this.resultsManager.saveResults();
        this.resultsManager.displaySummary();

        // Send Email Report
        if (this.config.aws && this.credentials.aws) {
            try {
                const emailService = new EmailService(this.config, this.credentials);
                
                // Locate the generated report files
                const resultsDir = this.config.results?.outputDirectory || './results';
                const resolvedDir = path.resolve(resultsDir);
                
                // Read files from results directory
                const files = await fs.readdir(resolvedDir);
                
                // Filter for Excel and HTML reports generated in the last 5 minutes
                const now = Date.now();
                const recentReports = [];
                
                for (const file of files) {
                    if (file.endsWith('.xlsx') || file.endsWith('.html')) {
                        const fullPath = path.join(resolvedDir, file);
                        const stats = await fs.stat(fullPath);
                        // Only attach files modified in the last 5 minutes (current run)
                        if (now - stats.mtimeMs < 5 * 60 * 1000) {
                            recentReports.push(fullPath);
                        }
                    }
                }

                if (recentReports.length > 0) {
                    await emailService.sendReport(recentReports);
                } else {
                    console.log("\n⚠️ No recent reports found to email.");
                }
                
            } catch (err) {
                console.error("\n⚠️ Email service error:", err.message);
            }
        }
    }

}

/**
 * Load configuration from file
 */
async function loadConfig(configPath) {
    try {
        const data = await fs.readFile(configPath, 'utf-8');
        return JSON.parse(data);
    } catch (error) {
        console.error(`Error loading config from ${configPath}:`, error.message);
        throw error;
    }
}

/**
 * Main entry point
 */
async function main() {
    try {
        // Load configuration files
        const config = await loadConfig(path.join(__dirname, 'config', 'config.json'));
        const credentials = await loadConfig(path.join(__dirname, 'config', 'credentials.json'));
        
        // Create and run performance test
        const test = new PerformanceTest(config, credentials, {
            templateName: 'nftPointsWorkflow'
        });
        
        await test.run();
        
    } catch (error) {
        console.error("\n✗ Performance test failed:", error);
        process.exitCode = 1;
    }
}

// Run if this is the main module
if (import.meta.url.startsWith('file:')) {
    const modulePath = fileURLToPath(import.meta.url);
    const scriptPath = process.argv[1];
    
    if (modulePath === scriptPath) {
        main();
    }
}

export { PerformanceTest, loadConfig };
