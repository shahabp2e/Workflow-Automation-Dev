import fs from 'fs/promises';
import path from 'path';
import { FeatureMatrixReportGenerator } from './FeatureMatrixReportGenerator.js';
import { HtmlReportGenerator } from './HtmlReportGenerator.js';

/**
 * ResultsManager - Handles result tracking and reporting
 */
export class ResultsManager {
    constructor(config, walletAddress = null) {
        this.config = config;
        this.walletAddress = walletAddress;
        this.featureMatrixGenerator = new FeatureMatrixReportGenerator();
        this.htmlGenerator = new HtmlReportGenerator(config);
        this.results = {
            successful: [],
            failed: [],
            verificationFailed: [], // YAML verification failures
            workflows: [],          // All TX-submitted workflows (Pass + Pending)
            statusFailed: [],       // Workflows whose final status was a failure
            allErrors: [], // Track all errors including those that were retried
            totalAttempted: 0,
            totalSuccessful: 0,
            totalFailed: 0,
            totalVerificationFailed: 0,
            totalPassed: 0,
            totalPending: 0,
            totalStatusFailed: 0,
            startTime: null,
            endTime: null,
            averageResponseTime: 0,
            averageWorkflowTime: 0,
            walletAddress: walletAddress
        };
    }

    /**
     * Start tracking
     */
    start() {
        this.results.startTime = Date.now();
    }

    /**
     * End tracking
     */
    end() {
        this.results.endTime = Date.now();
        this.calculateStatistics();
    }

    /**
     * Record a deployment attempt
     */
    recordDeployment(result) {
        this.results.totalAttempted++;
        
        if (result.success) {
            this.results.successful.push(result);
            this.results.totalSuccessful++;
        } else {
            // Check if it's a verification failure
            if (result.verificationFailed) {
                this.results.verificationFailed.push(result);
                this.results.totalVerificationFailed++;
            } else {
                this.results.failed.push(result);
                this.results.totalFailed++;
            }
        }
    }

    /**
     * Record a workflow (TX-submitted successfully, tracking final status)
     */
    recordWorkflow(result) {
        if (result.success) {
            this.results.workflows.push(result);
            this.results.totalPassed++;
        } else {
            this.results.statusFailed.push(result);
            this.results.totalStatusFailed++;
        }
    }

    /**
     * Record any error (including those that will be retried)
     */
    recordError(errorInfo) {
        this.results.allErrors.push({
            ...errorInfo,
            timestamp: Date.now()
        });
    }

    /**
     * Calculate statistics
     */
    calculateStatistics() {
        // Average deployment response time
        const totalResponseTime = [...this.results.successful, ...this.results.failed]
            .reduce((sum, r) => sum + r.responseTime, 0);
        this.results.averageResponseTime = this.results.totalAttempted > 0 
            ? totalResponseTime / this.results.totalAttempted 
            : 0;
        
        // Average workflow response time
        const totalWorkflowTime = [...this.results.workflows]
            .reduce((sum, r) => sum + (r.responseTime || 0), 0);
        this.results.averageWorkflowTime = this.results.workflows.length > 0
            ? totalWorkflowTime / this.results.workflows.length
            : 0;
    }

    /**
     * Save results to file
     */
    async saveResults(filename = 'performance_test_results.json') {
        try {
            const outputDir = this.config.results.outputDirectory || './results';
            
            // Create output directory if it doesn't exist
            try {
                await fs.mkdir(outputDir, { recursive: true });
            } catch (error) {
                // Directory already exists
            }
            
            const filepath = path.join(outputDir, filename);
            await fs.writeFile(filepath, JSON.stringify(this.results, null, 2));
            console.log(`\nResults saved to: ${filepath}`);
            
            // Generate reports - errors will now propagate
            try {
                await this.generateFeatureMatrixReport();
            } catch (excelError) {
                console.error('⚠️  Excel report generation failed, continuing with HTML...');
            }
            
            await this.generateHtmlReport();
            
            return filepath;
        } catch (error) {
            console.error(`Error saving results: ${error.message}`);
            throw error;
        }
    }

    /**
     * Generate Feature Matrix Report
     */
    async generateFeatureMatrixReport() {
        try {
            console.log('📊 Generating Excel Feature Matrix Report...');
            await this.featureMatrixGenerator.generateReport(this.results);
            console.log('✅ Excel Feature Matrix Report generated successfully');
        } catch (error) {
            console.error(`❌ ERROR generating Feature Matrix report: ${error.message}`);
            console.error(`Stack trace: ${error.stack}`);
            // Re-throw to make failure visible
            throw error;
        }
    }

    /**
     * Generate HTML Report
     */
    async generateHtmlReport() {
        try {
            await this.htmlGenerator.generateReport(this.results);
        } catch (error) {
            console.error(`Error generating HTML report: ${error.message}`);
        }
    }

    /**
     * Display summary
     */
    displaySummary() {
        const duration = (this.results.endTime - this.results.startTime) / 1000;
        const deploymentSuccessRate = this.results.totalAttempted > 0
            ? (this.results.totalSuccessful / this.results.totalAttempted * 100).toFixed(2)
            : 0;
        const workflowPassRate = this.results.totalAttempted > 0
            ? (this.results.totalPassed / this.results.totalAttempted * 100).toFixed(2)
            : 0;
        const actualRequestsPerSecond = duration > 0 
            ? (this.results.totalAttempted / duration).toFixed(2)
            : 0;
        
        console.log("\n" + "=".repeat(60));
        console.log("PERFORMANCE TEST SUMMARY");
        console.log("=".repeat(60));
        console.log(`Total Duration: ${duration.toFixed(2)} seconds`);
        console.log(`\nYAML VERIFICATION:`);
        console.log(`  Total Verified: ${this.results.totalAttempted}`);
        console.log(`  Verification Passed: ${this.results.totalAttempted - this.results.totalVerificationFailed}`);
        console.log(`  Verification Failed: ${this.results.totalVerificationFailed}`);
        console.log(`\nDEPLOYMENT:`);
        console.log(`  Total Requests: ${this.results.totalAttempted - this.results.totalVerificationFailed}`);
        console.log(`  Successful: ${this.results.totalSuccessful} (${deploymentSuccessRate}%)`);
        console.log(`  Failed: ${this.results.totalFailed}`);
        console.log(`  Average Response Time: ${this.results.averageResponseTime.toFixed(2)}ms`);
        console.log(`\nWORKFLOW STATUS:`);
        console.log(`  ✅ Pass (WORKFLOW_DEPLOYED): ${this.results.totalPassed}`);
        console.log(`  ⏳ Pending (in progress):    ${this.results.totalPending || 0}`);
        console.log(`  ❌ Failed:                   ${this.results.totalStatusFailed + this.results.totalFailed}`);
        console.log(`  Pass Rate: ${workflowPassRate}%`);
        console.log(`\nTHROUGHPUT:`);
        console.log(`  Actual Requests/Second: ${actualRequestsPerSecond}`);
        console.log("=".repeat(60));
        
        this.displaySampleResults();
    }

    /**
     * Display sample results
     */
    displaySampleResults() {
        if (this.results.successful.length > 0) {
            console.log("\n✓ Sample Successful Deployments (first 5):");
            this.results.successful.slice(0, 5).forEach((r, idx) => {
                console.log(`  ${idx + 1}. ${r.workflowName}`);
                console.log(`     Test Case: ${r.testCase || 'N/A'}`);
                if (r.actionName && r.actionType) {
                    console.log(`     Action: ${r.actionType} - ${r.actionName}`);
                }
                console.log(`     ChainID: ${r.chainId || 'N/A'}`);
                if (r.chainIdRemark) {
                    console.log(`     ⓘ ChainID Note: ${r.chainIdRemark}`);
                }
                console.log(`     TxHash: ${r.txHash}`);
                console.log(`     HTTP Status: ${r.httpStatusCode || 'N/A'}`);
                console.log(`     Response Time: ${r.responseTime}ms`);
            });
        }
        
        if (this.results.workflows.length > 0) {
            console.log("\n✓ Sample Deployed Workflows (first 5):");
            this.results.workflows.slice(0, 5).forEach((r, idx) => {
                console.log(`  ${idx + 1}. ${r.workflowName}`);
                console.log(`     Test Case: ${r.testCase || 'N/A'}`);
                console.log(`     ChainID: ${r.chainId || 'N/A'}`);
                console.log(`     TxHash: ${r.txHash}`);
                console.log(`     Status: ${r.actualStatus || r.status || 'PENDING'}`);
                console.log(`     HTTP Status: ${r.httpStatusCode || 'N/A'}`);
                console.log(`     Response Time: ${r.responseTime != null ? r.responseTime + 'ms' : 'N/A'}`);
            });
        }
        
        if (this.results.verificationFailed.length > 0) {
            console.log("\n✗ YAML Verification Failures:");
            this.results.verificationFailed.forEach((r, idx) => {
                console.log(`  ${idx + 1}. Test Case: ${r.testCase || 'N/A'}`);
                console.log(`     Error: ${r.error}`);
                console.log(`     HTTP Status: ${r.httpStatusCode || 'N/A'}`);
                console.log(`     Response Time: ${r.responseTime}ms`);
                if (r.errorDetails && typeof r.errorDetails === 'object') {
                    console.log(`     Details: ${JSON.stringify(r.errorDetails).substring(0, 200)}`);
                }
            });
        }
        
        if (this.results.failed.length > 0) {
            console.log("\n✗ Failed Deployments:");
            this.results.failed.forEach((r, idx) => {
                console.log(`  ${idx + 1}. ${r.workflowName}`);
                console.log(`     Test Case: ${r.testCase || 'N/A'}`);
                console.log(`     ChainID: ${r.chainId || 'N/A'}`);
                console.log(`     HTTP Status: ${r.httpStatusCode || 'N/A'}`);
                console.log(`     Error: ${r.error}`);
                if (r.errorCode) {
                    console.log(`     Error Code: ${r.errorCode}`);
                }
                if (r.errorData) {
                    const truncatedData = r.errorData.length > 150 ? 
                        r.errorData.substring(0, 150) + '...' : r.errorData;
                    console.log(`     Error Details: ${truncatedData}`);
                }
                console.log(`     Response Time: ${r.responseTime}ms`);
            });
        }
        
        if (this.results.statusFailed.length > 0) {
            console.log("\n✗ Workflow Status Failures:");
            this.results.statusFailed.forEach((r, idx) => {
                console.log(`  ${idx + 1}. ${r.workflowName}`);
                console.log(`     Test Case: ${r.testCase || 'N/A'}`);
                console.log(`     ChainID: ${r.chainId || 'N/A'}`);
                console.log(`     HTTP Status: ${r.httpStatusCode || 'N/A'}`);
                console.log(`     Error: ${r.error}`);
                if (r.errorType) {
                    console.log(`     Error Type: ${r.errorType}`);
                }
                if (r.errorCode) {
                    console.log(`     Error Code: ${r.errorCode}`);
                }
                if (r.errorData) {
                    const truncatedData = r.errorData.length > 150 ? 
                        r.errorData.substring(0, 150) + '...' : r.errorData;
                    console.log(`     Error Details: ${truncatedData}`);
                }
                if (r.fullError) {
                    console.log(`     Full RPC Error: ${r.fullError.substring(0, 200)}`);
                }
                if (r.statusDetails) {
                    console.log(`     Status Details: ${JSON.stringify(r.statusDetails)}`);
                }
            });
        }
    }

    /**
     * Get current results
     */
    getResults() {
        return this.results;
    }
}
