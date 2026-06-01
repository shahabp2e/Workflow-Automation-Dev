import fs from 'fs/promises';
import path from 'path';

/**
 * HtmlReportGenerator - Generates HTML reports from test results
 */
export class HtmlReportGenerator {
    constructor(config) {
        this.config = config;
    }

    /**
     * Generate HTML report from results
     */
    async generateReport(results, outputPath = null) {
        const html = this.createHtmlContent(results);
        
        if (!outputPath) {
            const outputDir = this.config.results.outputDirectory || './results';
            outputPath = path.join(outputDir, 'performance_report.html');
        }

        // Ensure directory exists
        const dir = path.dirname(outputPath);
        await fs.mkdir(dir, { recursive: true });

        await fs.writeFile(outputPath, html);
        console.log(`\n📊 HTML Report saved to: ${outputPath}`);
        return outputPath;
    }

    /**
     * Create HTML content
     */
    createHtmlContent(results) {
        const duration = (results.endTime - results.startTime) / 1000;
        const deploymentSuccessRate = results.totalAttempted > 0
            ? (results.totalPassed / results.totalAttempted * 100).toFixed(2)
            : 0;
        const totalPending = results.totalPending || 0;
        const workflowStatusRate = results.totalAttempted > 0
            ? (results.totalPassed / results.totalAttempted * 100).toFixed(2)
            : 0;
        const actualRequestsPerSecond = duration > 0 
            ? (results.totalAttempted / duration).toFixed(2)
            : 0;

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>KWALA Workflow Performance Test Report</title>
    <style>
        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }
        
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            padding: 20px;
            min-height: 100vh;
        }
        
        .container {
            max-width: 1200px;
            margin: 0 auto;
            background: white;
            border-radius: 15px;
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
            overflow: hidden;
        }
        
        .header {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 40px;
            text-align: center;
        }
        
        .header h1 {
            font-size: 2.5em;
            margin-bottom: 10px;
            font-weight: 700;
        }
        
        .header p {
            font-size: 1.1em;
            opacity: 0.9;
        }
        
        .summary {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
            gap: 20px;
            padding: 40px;
            background: #f8f9fa;
        }
        
        .stat-card {
            background: white;
            padding: 25px;
            border-radius: 10px;
            box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
            transition: transform 0.2s;
        }
        
        .stat-card:hover {
            transform: translateY(-5px);
            box-shadow: 0 5px 20px rgba(0, 0, 0, 0.15);
        }
        
        .stat-card h3 {
            color: #667eea;
            font-size: 0.9em;
            text-transform: uppercase;
            letter-spacing: 1px;
            margin-bottom: 10px;
        }
        
        .stat-card .value {
            font-size: 2.5em;
            font-weight: 700;
            color: #2d3748;
            margin-bottom: 5px;
        }
        
        .stat-card .label {
            color: #718096;
            font-size: 0.9em;
        }
        
        .success { color: #48bb78; }
        .warning { color: #ed8936; }
        .danger { color: #f56565; }
        .info { color: #4299e1; }
        
        .issues-section {
            background: #fff5f5;
            border-left: 5px solid #f56565;
            padding: 30px 40px;
            margin: 0;
        }
        
        .issues-section h2 {
            color: #c53030;
            font-size: 1.5em;
            margin-bottom: 20px;
            display: flex;
            align-items: center;
            gap: 10px;
        }
        
        .issue-item {
            background: white;
            border-left: 3px solid #fc8181;
            padding: 15px 20px;
            margin-bottom: 15px;
            border-radius: 5px;
            box-shadow: 0 2px 5px rgba(0, 0, 0, 0.05);
        }
        
        .issue-item:last-child {
            margin-bottom: 0;
        }
        
        .issue-title {
            font-weight: 600;
            color: #2d3748;
            margin-bottom: 8px;
            font-size: 1.05em;
        }
        
        .issue-details {
            color: #718096;
            font-size: 0.9em;
            line-height: 1.6;
        }
        
        .issue-count {
            background: #f56565;
            color: white;
            padding: 5px 12px;
            border-radius: 20px;
            font-size: 0.9em;
            font-weight: 600;
        }
        
        .section {
            padding: 40px;
        }
        
        .section h2 {
            color: #2d3748;
            font-size: 1.8em;
            margin-bottom: 20px;
            padding-bottom: 10px;
            border-bottom: 3px solid #667eea;
        }
        
        .progress-bar-container {
            background: #e2e8f0;
            border-radius: 10px;
            height: 30px;
            margin: 20px 0;
            overflow: hidden;
            position: relative;
        }
        
        .progress-bar {
            height: 100%;
            background: linear-gradient(90deg, #48bb78 0%, #38a169 100%);
            transition: width 0.3s ease;
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-weight: 600;
            font-size: 0.9em;
        }
        
        .table-container {
            overflow-x: auto;
            margin: 20px 0;
        }
        
        table {
            width: 100%;
            border-collapse: collapse;
            background: white;
            border-radius: 10px;
            overflow: hidden;
            box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
        }
        
        thead {
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
        }
        
        th, td {
            padding: 15px;
            text-align: left;
        }
        
        th {
            font-weight: 600;
            text-transform: uppercase;
            font-size: 0.85em;
            letter-spacing: 1px;
        }
        
        tbody tr {
            border-bottom: 1px solid #e2e8f0;
            transition: background 0.2s;
        }
        
        tbody tr:hover {
            background: #f7fafc;
        }
        
        tbody tr:last-child {
            border-bottom: none;
        }
        
        .status-badge {
            display: inline-block;
            padding: 5px 12px;
            border-radius: 20px;
            font-size: 0.85em;
            font-weight: 600;
        }
        
        .status-success {
            background: #c6f6d5;
            color: #22543d;
        }
        
        .status-failed {
            background: #fed7d7;
            color: #742a2a;
        }
        
        .tx-hash {
            font-family: 'Courier New', monospace;
            font-size: 0.85em;
            color: #4299e1;
            word-break: break-all;
        }
        
        .empty-state {
            text-align: center;
            padding: 40px;
            color: #718096;
        }
        
        .empty-state svg {
            width: 100px;
            height: 100px;
            margin-bottom: 20px;
            opacity: 0.5;
        }
        
        .footer {
            background: #2d3748;
            color: white;
            padding: 30px;
            text-align: center;
        }
        
        .timestamp {
            font-size: 0.9em;
            opacity: 0.8;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>🚀 KWALA Workflow Performance Test</h1>
            <p>Workflow Deployment Report</p>
        </div>
        
        ${this.generateNetworkInfoSection(results)}
        
        <div class="summary">
            <div class="stat-card">
                <h3>Total Duration</h3>
                <div class="value info">${duration.toFixed(2)}s</div>
                <div class="label">Test execution time</div>
            </div>
            
            <div class="stat-card">
                <h3>Total Deployments</h3>
                <div class="value">${results.totalAttempted}</div>
                <div class="label">${results.totalPassed} TX accepted, ${(results.totalFailed || 0) + (results.totalStatusFailed || 0)} TX failed</div>
            </div>
            
            <div class="stat-card">
                <h3>TX Success Rate</h3>
                <div class="value ${parseFloat(deploymentSuccessRate) >= 90 ? 'success' : parseFloat(deploymentSuccessRate) >= 70 ? 'warning' : 'danger'}">${deploymentSuccessRate}%</div>
                <div class="label">Transactions submitted successfully</div>
            </div>

            <div class="stat-card">
                <h3>Avg Response Time</h3>
                <div class="value info">${results.averageResponseTime.toFixed(0)}ms</div>
                <div class="label">Average deployment time</div>
            </div>

            <div class="stat-card">
                <h3>Workflow Status</h3>
                <div style="display:flex; gap:12px; justify-content:center; margin:8px 0; flex-wrap:wrap;">
                    <span style="color:#059669; font-size:1.3em; font-weight:700;">✅ ${results.totalPassed}</span>
                    <span style="color:#B45309; font-size:1.3em; font-weight:700;">⏳ ${totalPending}</span>
                    <span style="color:#DC2626; font-size:1.3em; font-weight:700;">❌ ${results.totalStatusFailed}</span>
                </div>
                <div class="label">Pass / Pending / Fail</div>
            </div>
            
            <div class="stat-card">
                <h3>Throughput</h3>
                <div class="value info">${actualRequestsPerSecond}</div>
                <div class="label">Requests per second</div>
            </div>
        </div>
        
        <div class="section">
            <h2>📊 Performance Metrics</h2>

            <div style="margin: 30px 0;">
                <h3 style="color: #4a5568; margin-bottom: 10px;">Workflow Pass Rate</h3>
                ${parseFloat(workflowStatusRate) > 0
                    ? `<div class="progress-bar-container">
                        <div class="progress-bar" style="width: ${workflowStatusRate}%">
                            ${workflowStatusRate}%
                        </div>
                    </div>`
                    : totalPending > 0
                        ? `<div style="background:#FEF3C7; border-radius:10px; padding:14px 20px; color:#92400E; font-weight:600;">
                            ⏳ ${totalPending} workflow(s) still PENDING — pass rate will update once final statuses are received from Kwala backend.
                          </div>`
                        : `<div class="progress-bar-container">
                            <div class="progress-bar" style="width:0%">0%</div>
                          </div>`
                }
            </div>
        </div>
        
        ${this.generateSuccessfulActivationsSection(results)}
        ${this.generateFailedDeploymentsSection(results)}
        ${this.generateFailedActivationsSection(results)}
        
        ${this.generateIssuesSection(results)}
        
        <div class="footer">
            <div class="timestamp">
                Report generated on ${new Date(results.endTime).toLocaleString()}
            </div>
            <div style="margin-top: 10px; font-size: 0.85em; opacity: 0.7;">
                KWALA Workflow Framework v1.0.0
            </div>
        </div>
    </div>
</body>
</html>`;
    }

    /**
     * Generate issues section - highlights errors and failures at the top
     */
    generateIssuesSection(results) {
        const issues = [];
        
        // First, add all tracked errors (including retries and info/timing entries)
        if (results.allErrors && results.allErrors.length > 0) {
            results.allErrors.forEach(error => {
                const retryStatus = error.retried 
                    ? (error.retrySuccessful ? '✅ Retry Succeeded' : '❌ Retry Failed')
                    : 'No Retry';

                // Determine severity: timing/info entries should be informational
                const severity = (error.phase && (error.phase.toLowerCase().includes('tim') || error.phase.toLowerCase().includes('time'))) ? 'info' : 'error';

                issues.push({
                    type: `${error.phase}${error.retried ? ' (Retried)' : ''}`,
                    testCase: error.testCase || 'Unknown',
                    workflowName: error.workflowName || 'Unknown',
                    chainId: error.chainId || 'N/A',
                    statusCode: error.httpStatusCode || error.currentStatus || 'N/A',
                    errorType: error.errorType || (severity === 'info' ? 'Timing Note' : 'Unknown'),
                    error: error.error || error.note || 'Unknown',
                    retryStatus: retryStatus,
                    timestamp: error.timestamp,
                    wasRetried: error.retried || false,
                    severity: severity,
                    currentStatus: error.currentStatus || null,
                    note: error.note || null
                });
            });
        }
        
        // Collect all activation failures
        if (results.statusFailed && results.statusFailed.length > 0) {
            results.statusFailed.forEach(failure => {
                issues.push({
                    type: 'Workflow Status Failed',
                    testCase: failure.testCase || 'Unknown',
                    workflowName: failure.workflowName || 'Unknown',
                    chainId: failure.chainId || 'N/A',
                    statusCode: failure.httpStatusCode || 'N/A',
                    errorType: 'Final Failure',
                    error: failure.error || 'Unknown error',
                    retryStatus: 'Final Result',
                    timestamp: failure.timestamp,
                    wasRetried: false
                });
            });
        }
        
        // If no issues, don't show the section
        if (issues.length === 0) {
            return '';
        }
        
        const issueItems = issues.map((issue, idx) => {
            const isInfo = issue.severity === 'info';
            const icon = isInfo ? 'ℹ️' : (issue.wasRetried ? '🔄' : '🔴');
            
            // Determine stage badge color
            let stageBadge = '';
            if (issue.type.includes('Deployment')) {
                stageBadge = '<span style="padding: 3px 10px; background: #e6fffa; color: #234e52; border-radius: 12px; font-size: 0.85em; font-weight: 600; margin-right: 8px;">📦 Deployment Stage</span>';
            } else if (issue.type.includes('Workflow Status')) {
                stageBadge = '<span style="padding: 3px 10px; background: #fef5e7; color: #7d6608; border-radius: 12px; font-size: 0.85em; font-weight: 600; margin-right: 8px;">📊 Status Failed</span>';
            } else if (issue.type.includes('Timing')) {
                stageBadge = '<span style="padding: 3px 10px; background: #ebf8ff; color: #2c5282; border-radius: 12px; font-size: 0.85em; font-weight: 600; margin-right: 8px;">⏱️ Timing Info</span>';
            }
            
            const retryBadge = issue.retryStatus !== 'No Retry' && issue.retryStatus !== 'Final Result' ? `<span style="padding: 3px 10px; background: ${issue.retryStatus.includes('Succeeded') ? '#c6f6d5' : '#fed7d7'}; color: ${issue.retryStatus.includes('Succeeded') ? '#22543d' : '#742a2a'}; border-radius: 12px; font-size: 0.85em; font-weight: 600;">${issue.retryStatus}</span>` : '';
            const detailsExtra = `${issue.currentStatus ? `<br><strong>Current Status:</strong> ${issue.currentStatus}` : ''}${issue.note ? `<br><strong>Note:</strong> ${issue.note}` : ''}`;

            return `
            <div class="issue-item" style="border-left-color: ${isInfo ? '#63b3ed' : '#fc8181'}; background: ${isInfo ? '#ebf8ff' : 'white'};">
                <div class="issue-title">
                    ${icon} <strong>${issue.testCase}</strong>
                    ${stageBadge}
                    ${retryBadge}
                </div>
                <div class="issue-details">
                    <strong>Workflow:</strong> ${issue.workflowName}<br>
                    <strong>Chain ID:</strong> ${issue.chainId}<br>
                    <strong>HTTP Status:</strong> ${issue.statusCode}<br>
                    <strong>Error Type:</strong> ${issue.errorType}<br>
                    <strong>Error:</strong> ${issue.error}
                    ${detailsExtra}
                </div>
            </div>
        `; }).join('');
        
        return `
        <div class="issues-section">
            <h2>
                ⚠️ Issues & Errors During Workflow Process
                <span class="issue-count">${issues.length}</span>
            </h2>
            <p style="color: #718096; margin-bottom: 20px; font-size: 0.95em;">
                This section shows all errors encountered during the workflow deployment process.
            </p>
            ${issueItems}
        </div>`;
    }

    /**
     * Generate successful deployments section
     */
    generateSuccessfulDeploymentsSection(results) {
        if (results.successful.length === 0) {
            return `
        <div class="section">
            <h2>✅ Successful Deployments</h2>
            <div class="empty-state">
                <p>No successful deployments</p>
            </div>
        </div>`;
        }

        const rows = results.successful.slice(0, 10).map((r, idx) => `
            <tr>
                <td>${idx + 1}</td>
                <td><strong>${r.testCase || 'N/A'}</strong></td>
                <td>
                    <strong>${r.workflowName}</strong>
                    ${r.actionName && r.actionType ? `<br><small style="color: #718096;">Action: ${r.actionType} - ${r.actionName}</small>` : ''}
                </td>
                <td>
                    <span class="info">${r.chainIdRemark ? `<span title="${r.chainIdRemark}">${r.chainId || 'N/A'} ⓘ</span>` : (r.chainId || 'N/A')}</span>
                </td>
                <td><span class="tx-hash">${r.txHash}</span></td>
                <td>${r.responseTime}ms</td>
                <td><code style="background: ${r.httpStatusCode === 200 ? '#c6f6d5' : '#e2e8f0'}; padding: 3px 8px; border-radius: 4px; font-size: 0.85em;">${r.httpStatusCode || 'N/A'}</code></td>
                <td><span class="status-badge status-success">TX Accepted</span></td>
            </tr>
        `).join('');

        return `
        <div class="section">
            <h2>✅ TX Accepted — Awaiting Final Status (Top 10)</h2>
            <p style="color: #718096; margin-bottom: 16px; font-size: 0.95em;">
                These transactions were accepted by the blockchain RPC. Final status (Pass/Pending/Fail) is shown in the <strong>Workflow Status</strong> section below.
            </p>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Test Case</th>
                            <th>Workflow Name</th>
                            <th>Chain ID</th>
                            <th>Transaction Hash</th>
                            <th>Response Time</th>
                            <th>HTTP Status</th>
                            <th>TX Result</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows}
                    </tbody>
                </table>
            </div>
            ${results.successful.length > 10 ? `<p style="text-align: center; margin-top: 20px; color: #718096;">Showing 10 of ${results.successful.length} accepted transactions</p>` : ''}
        </div>`;
    }

    /**
     * Generate workflow status section (Pass / Pending)
     */
    generateSuccessfulActivationsSection(results) {
        if (results.workflows.length === 0) {
            return `
        <div class="section">
            <h2>📊 Workflow Status</h2>
            <div class="empty-state">
                <p>No deployed workflows</p>
            </div>
        </div>`;
        }

        const FAIL_STATUSES_HTML = ['DEPLOYMENT_FAILED', 'INITIALISATION_FAILED', 'TRIGGER_WEBHOOK_FAILED', 'ACTIVATION_FAILED', 'WORKFLOW_FAILED'];
        const rows = results.workflows.slice(0, 10).map((r, idx) => {
            const actualStatus = r.actualStatus || r.status || 'PENDING';
            const isPass = actualStatus === 'WORKFLOW_DEPLOYED' || actualStatus === 'WORKFLOW_ACTIVATED';
            const isFail = FAIL_STATUSES_HTML.includes(actualStatus);
            const badge = isPass
                ? `<span class="status-badge status-success">✅ Pass</span>`
                : isFail
                    ? `<span class="status-badge status-failed">❌ ${actualStatus}</span>`
                    : `<span class="status-badge" style="background:#FEF3C7;color:#92400E;">⏳ Pending</span>`;
            const chainDisplay = r.chainIdRemark
                ? `<span title="${r.chainIdRemark}">${r.chainId || 'N/A'} ⓘ</span>`
                : (r.chainId || 'N/A');
            return `
            <tr>
                <td>${idx + 1}</td>
                <td><strong>${r.testCase || 'N/A'}</strong></td>
                <td>
                    <strong>${r.workflowName}</strong>
                    ${r.actionName && r.actionType ? `<br><small style="color:#718096;">Action: ${r.actionType} - ${r.actionName}</small>` : ''}
                </td>
                <td><span class="info">${chainDisplay}</span></td>
                <td><span class="tx-hash">${r.txHash || 'N/A'}</span></td>
                <td>${r.responseTime != null ? r.responseTime + 'ms' : 'N/A'}</td>
                <td>${badge}</td>
            </tr>
        `;
        }).join('');

        return `
        <div class="section">
            <h2>📊 Workflow Status${results.workflows.length > 10 ? ' (Top 10)' : ''}</h2>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Test Case</th>
                            <th>Workflow Name</th>
                            <th>Chain ID</th>
                            <th>Transaction Hash</th>
                            <th>Response Time</th>
                            <th>Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows}
                    </tbody>
                </table>
            </div>
            ${results.workflows.length > 10 ? `<p style="text-align: center; margin-top: 20px; color: #718096;">Showing 10 of ${results.workflows.length} workflows</p>` : ''}
        </div>`;
    }

    /**
     * Generate failed deployments section
     */
    generateFailedDeploymentsSection(results) {
        if (results.failed.length === 0) {
            return '';
        }

        const rows = results.failed.map((r, idx) => {
            // Only show Code if it exists; only show Data if it exists (no N/A rows)
            let errorDetails = '';
            if (r.errorCode) {
                errorDetails += `<br><small><strong>RPC Code:</strong> ${r.errorCode}</small>`;
            }
            if (r.errorData) {
                errorDetails += `<br><small><strong>Data:</strong> ${r.errorData.substring(0, 200) + (r.errorData.length > 200 ? '...' : '')}</small>`;
            }

            // HTTP 200 on RPC errors is JSON-RPC behavior — show "RPC Error" badge to avoid confusion
            const hasRpcError = r.errorCode || r.error;
            const httpDisplay = hasRpcError && r.httpStatusCode === 200
                ? `<code style="background:#FED7D7; padding:3px 8px; border-radius:4px; font-size:0.85em;" title="HTTP 200 is normal for JSON-RPC — the error is inside the response body">RPC Error</code>`
                : `<code style="background:${r.httpStatusCode >= 500 ? '#fed7d7' : r.httpStatusCode >= 400 ? '#feebc8' : '#e2e8f0'}; padding:3px 8px; border-radius:4px; font-size:0.85em;">${r.httpStatusCode || 'N/A'}</code>`;

            return `
            <tr>
                <td>${idx + 1}</td>
                <td><strong>${r.testCase || 'N/A'}</strong></td>
                <td><strong>${r.workflowName}</strong></td>
                <td><span class="info">${r.chainId || 'N/A'}</span></td>
                <td>
                    <div style="max-width: 400px;">
                        <strong>${r.error}</strong>
                        ${errorDetails}
                    </div>
                </td>
                <td>${r.responseTime}ms</td>
                <td>${httpDisplay}</td>
                <td><span class="status-badge status-failed">Failed</span></td>
            </tr>
        `}).join('');

        return `
        <div class="section">
            <h2>❌ Failed Deployments</h2>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Test Case</th>
                            <th>Workflow Name</th>
                            <th>Chain ID</th>
                            <th>Error</th>
                            <th>Response Time</th>
                            <th>HTTP</th>
                            <th>Result</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows}
                    </tbody>
                </table>
            </div>
        </div>`;
    }

    /**
     * Get chain information (name and network type)
     */
    getChainInfo(chainId) {
        const chainMap = {
            // Ethereum
            1: { name: 'Ethereum', type: 'Mainnet' },
            5: { name: 'Ethereum Goerli', type: 'Testnet' },
            11155111: { name: 'Ethereum Sepolia', type: 'Testnet' },
            // Polygon
            137: { name: 'Polygon', type: 'Mainnet' },
            80001: { name: 'Polygon Mumbai', type: 'Testnet' },
            80002: { name: 'Polygon Amoy', type: 'Testnet' },
            // BNB
            56: { name: 'BNB Smart Chain', type: 'Mainnet' },
            97: { name: 'BNB Testnet', type: 'Testnet' },
            // Avalanche
            43114: { name: 'Avalanche C-Chain', type: 'Mainnet' },
            43113: { name: 'Avalanche Fuji', type: 'Testnet' },
            // Kwala
            1904: { name: 'Kwala', type: 'Mainnet' },
            1905: { name: 'KWALA Network', type: 'Testnet' },
            1906: { name: 'Kwala Devnet', type: 'Testnet' },
            1907: { name: 'Kwala Loadnet', type: 'Testnet' },
            1910: { name: 'Kwala Testnet', type: 'Testnet' },
            // Optimism
            10: { name: 'Optimism', type: 'Mainnet' },
            420: { name: 'Optimism Goerli', type: 'Testnet' },
            11155420: { name: 'Optimism Sepolia', type: 'Testnet' },
            // Arbitrum
            42161: { name: 'Arbitrum One', type: 'Mainnet' },
            421613: { name: 'Arbitrum Goerli', type: 'Testnet' },
            421614: { name: 'Arbitrum Sepolia', type: 'Testnet' },
            // Base
            8453: { name: 'Base', type: 'Mainnet' },
            84532: { name: 'Base Sepolia', type: 'Testnet' },
            // Celo
            42220: { name: 'Celo', type: 'Mainnet' },
            44787: { name: 'Celo Alfa', type: 'Testnet' },
            11142220: { name: 'Celo Sepolia', type: 'Testnet' },
            // Other
            250: { name: 'Fantom Opera', type: 'Mainnet' },
            4002: { name: 'Fantom Testnet', type: 'Testnet' }
        };
        
        return chainMap[chainId] || { name: `Chain ${chainId}`, type: 'Unknown' };
    }

    /**
     * Generate network and blockchain information section
     */
    generateNetworkInfoSection(results) {
        // Extract unique chain IDs from results
        const chainIds = new Set();
        const eventListeningWorkflows = [];
        
        // Chain IDs from all attempted workflows
        [...results.successful, ...results.failed].forEach(r => {
            if (r.chainId) chainIds.add(r.chainId);
        });

        // Event listening only from successfully deployed workflows (not failed ones)
        results.successful.forEach(r => {
            if (r.hasEventListening || r.triggerEventName || r.recurringEventName) {
                eventListeningWorkflows.push({
                    name: r.workflowName,
                    triggerEventName: r.triggerEventName || 'N/A',
                    recurringEventName: r.recurringEventName || 'N/A',
                    chainId: r.chainId || 'N/A'
                });
            }
        });
        
        const chainIdsArray = Array.from(chainIds);
        
        // Get chain names and determine network type
        const chainInfos = chainIdsArray.map(id => this.getChainInfo(id));
        const chainNames = chainInfos.map(info => info.name).join(', ');
        const networkTypes = [...new Set(chainInfos.map(info => info.type))];
        const networkType = networkTypes.length === 1 ? networkTypes[0] : networkTypes.join(' / ');
        
        return `
        <div class="section" style="background: linear-gradient(135deg, #e0f2fe 0%, #dbeafe 100%); padding: 30px 40px; margin: 0;">
            <h2 style="color: #1e40af; margin-bottom: 20px; display: flex; align-items: center; gap: 10px;">
                <span>🌐</span> Network & Blockchain Configuration
            </h2>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; margin-bottom: 20px;">
                <div style="background: white; padding: 20px; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                    <h3 style="color: #667eea; margin-bottom: 10px; font-size: 0.9em;">⛓️ Chain Name${chainIdsArray.length > 1 ? 's' : ''}</h3>
                    <div style="color: #2d3748; font-size: 1.1em; font-weight: 600; line-height: 1.6;">
                        ${chainNames || this.getChainInfo(this.config.network.chainId).name}
                    </div>
                </div>
                <div style="background: white; padding: 20px; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                    <h3 style="color: #667eea; margin-bottom: 10px; font-size: 0.9em;">🌍 Network Type</h3>
                    <div style="color: #2d3748; font-size: 1.2em; font-weight: 600;">
                        ${networkType}
                    </div>
                    <div style="color: #718096; font-size: 0.85em; margin-top: 5px;">
                        ${chainIdsArray.length > 1 ? 'Multi-chain' : 'Single chain'}
                    </div>
                </div>
                <div style="background: white; padding: 20px; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                    <h3 style="color: #667eea; margin-bottom: 10px; font-size: 0.9em;">🔢 Chain ID${chainIdsArray.length > 1 ? 's' : ''}</h3>
                    <div style="color: #2d3748; font-size: 1.2em; font-weight: 600;">
                        ${chainIdsArray.length > 0 ? chainIdsArray.join(', ') : this.config.network.chainId}
                    </div>
                </div>
                <div style="background: white; padding: 20px; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                    <h3 style="color: #667eea; margin-bottom: 10px; font-size: 0.9em;">📡 Event Listening</h3>
                    <div style="color: #2d3748; font-size: 1.2em; font-weight: 600;">
                        ${eventListeningWorkflows.length} Workflow${eventListeningWorkflows.length !== 1 ? 's' : ''}
                    </div>
                </div>
            </div>
            ${eventListeningWorkflows.length > 0 ? `
            <div style="background: white; padding: 20px; border-radius: 10px; box-shadow: 0 2px 8px rgba(0,0,0,0.1); margin-top: 20px;">
                <h3 style="color: #667eea; margin-bottom: 15px; font-size: 1.1em;">📡 Event Listening Configuration</h3>
                <div style="overflow-x: auto;">
                    <table style="width: 100%; border-collapse: collapse;">
                        <thead style="background: #4e0380;">
                            <tr>
                                <th style="padding: 10px; text-align: left; border-bottom: 2px solid #e2e8f0;">Workflow</th>
                                <th style="padding: 10px; text-align: left; border-bottom: 2px solid #e2e8f0;">Trigger Event</th>
                                <th style="padding: 10px; text-align: left; border-bottom: 2px solid #c1cbda;">Recurring Event</th>
                                <th style="padding: 10px; text-align: left; border-bottom: 2px solid #e2e8f0;">Blockchain</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${eventListeningWorkflows.map(w => {
                                const chainInfo = w.chainId !== 'N/A' ? this.getChainInfo(w.chainId) : { name: 'N/A', type: '' };
                                return `
                            <tr>
                                <td style="padding: 10px; border-bottom: 1px solid #e2e8f0;"><strong>${w.name}</strong></td>
                                <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-family: 'Courier New', monospace; font-size: 0.85em;">${w.triggerEventName}</td>
                                <td style="padding: 10px; border-bottom: 1px solid #e2e8f0; font-family: 'Courier New', monospace; font-size: 0.85em;">${w.recurringEventName}</td>
                                <td style="padding: 10px; border-bottom: 1px solid #e2e8f0;">
                                    <div style="display: flex; flex-direction: column; gap: 2px;">
                                        <strong style="color: #2d3748;">${chainInfo.name}</strong>
                                        <span style="font-size: 0.8em; color: #718096;">${chainInfo.type} (ID: ${w.chainId})</span>
                                    </div>
                                </td>
                            </tr>
                            `;
                            }).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
            ` : ''}
        </div>`;
    }

    /**
     * Generate failed workflows section
     */
    generateFailedActivationsSection(results) {
        if (results.statusFailed.length === 0) {
            return '';
        }

        const rows = results.statusFailed.map((r, idx) => {
            let errorDetails = '';
            
            // Show error type if present (e.g., INITIALISATION_FAILED)
            if (r.errorType) {
                errorDetails += `<br><small><strong>Error Type:</strong> ${r.errorType}</small>`;
            }
            
            // Show RPC error details if present
            if (r.errorCode || r.errorData || r.fullError) {
                if (r.errorCode) {
                    errorDetails += `<br><small><strong>Code:</strong> ${r.errorCode}</small>`;
                }
                if (r.errorData) {
                    errorDetails += `<br><small><strong>Data:</strong> ${r.errorData.substring(0, 200) + (r.errorData.length > 200 ? '...' : '')}</small>`;
                }
                if (r.fullError) {
                    errorDetails += `<br><small><strong>RPC Error:</strong> ${r.fullError.substring(0, 300) + (r.fullError.length > 300 ? '...' : '')}</small>`;
                }
            }
            
            // Show status details if present (e.g., from workflow engine)
            if (r.statusDetails) {
                const detailsStr = JSON.stringify(r.statusDetails, null, 2);
                errorDetails += `<br><small><strong>Status Details:</strong><pre style="margin: 5px 0; padding: 5px; background: #f8f9fa; border-radius: 3px; font-size: 11px; max-height: 100px; overflow-y: auto;">${detailsStr}</pre></small>`;
            }
            
            return `
            <tr>
                <td>${idx + 1}</td>
                <td><strong>${r.testCase || 'N/A'}</strong></td>
                <td><strong>${r.workflowName}</strong></td>
                <td><span class="info">${r.chainId || 'N/A'}</span></td>
                <td>
                    <div style="max-width: 400px;">
                        <strong>${r.error}</strong>
                        ${errorDetails}
                    </div>
                </td>
                <td><code style="background: ${r.httpStatusCode >= 500 ? '#fed7d7' : r.httpStatusCode >= 400 ? '#feebc8' : '#e2e8f0'}; padding: 3px 8px; border-radius: 4px; font-size: 0.85em;">${r.httpStatusCode || 'N/A'}</code></td>
                <td><span class="status-badge status-failed">Failed</span></td>
            </tr>
        `}).join('');

        return `
        <div class="section">
            <h2>❌ Failed Workflows</h2>
            <div class="table-container">
                <table>
                    <thead>
                        <tr>
                            <th>#</th>
                            <th>Test Case</th>
                            <th>Workflow Name</th>
                            <th>Chain ID</th>
                            <th>Error</th>
                            <th>HTTP Status</th>
                            <th>Result</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows}
                    </tbody>
                </table>
            </div>
        </div>`;
    }
}
