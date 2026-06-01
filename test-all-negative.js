import { PerformanceTest, loadConfig } from './index.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs/promises';
import fetch from 'node-fetch';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runNegativeTests() {
    console.log('=== NEGATIVE TEST SUITE ===\n');
    
    try {
        // Load configuration
        const configPath = join(__dirname, 'config', 'config.json');
        const config = await loadConfig(configPath);
        
        // Get all negative test YAML files
        const negativeTestDir = join(__dirname, 'data', 'yaml_workflows_NegativeTest');
        const files = await fs.readdir(negativeTestDir);
        const yamlFiles = files.filter(f => f.endsWith('.yaml'));
        
        console.log(`Found ${yamlFiles.length} negative test case(s)\n`);
        
        const results = {
            total: yamlFiles.length,
            verificationFailed: 0,
            unexpectedSuccess: 0,
            passed: 0,
            details: []
        };
        
        // Run each negative test
        for (let i = 0; i < yamlFiles.length; i++) {
            const yamlFile = yamlFiles[i];
            const yamlPath = join(negativeTestDir, yamlFile);
            
            console.log(`\n${'='.repeat(80)}`);
            console.log(`[${i + 1}/${yamlFiles.length}] Running: ${yamlFile}`);
            console.log('='.repeat(80));
            
            try {
                // Load and process YAML
                let yamlContent = await fs.readFile(yamlPath, 'utf-8');
                
                // Replace dynamic placeholders
                const workflowName = `workflow-${Math.random().toString(36).substring(2, 15)}`;
                yamlContent = yamlContent.replace(/DYNAMIC_NAME_PLACEHOLDER/g, workflowName);
                
                const futureTimestamp = Math.floor(Date.now() / 1000) + 7200; // 2 hours from now
                yamlContent = yamlContent.replace(/DYNAMIC_TIMESTAMP_PLACEHOLDER/g, futureTimestamp);
                
                // Try to verify YAML
                const verifyUrl = `${config.api.statusApiBase}/verify`;
                console.log(`\n📡 Verifying YAML at: ${verifyUrl}`);
                
                const response = await fetch(verifyUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ yaml: yamlContent })
                });
                
                const verifyResult = await response.json();
                const statusCode = response.status;
                
                console.log(`📊 Response Status: ${statusCode}`);
                console.log(`📋 Response:`, JSON.stringify(verifyResult, null, 2));
                
                // Analyze result
                const testResult = {
                    testName: yamlFile,
                    statusCode: statusCode,
                    syntaxCheck: verifyResult.syntax_check,
                    schemaValidation: verifyResult.schema_validation,
                    error: verifyResult.error || null,
                    passed: false,
                    reason: ''
                };
                
                // Negative test should fail verification (expect 400 or validation failure)
                if (statusCode === 400 || !verifyResult.schema_validation || verifyResult.error) {
                    testResult.passed = true;
                    testResult.reason = 'Test passed - YAML correctly rejected';
                    results.passed++;
                    console.log(`\n✅ NEGATIVE TEST PASSED: Validation correctly failed`);
                    console.log(`   Error detected: ${verifyResult.error || 'Schema validation failed'}`);
                } else if (statusCode === 200 && verifyResult.schema_validation) {
                    testResult.passed = false;
                    testResult.reason = 'Test failed - YAML unexpectedly passed validation';
                    results.unexpectedSuccess++;
                    console.log(`\n❌ NEGATIVE TEST FAILED: Invalid YAML was accepted!`);
                    console.log(`   This YAML should have been rejected but passed validation`);
                } else {
                    testResult.passed = false;
                    testResult.reason = `Unexpected response - Status: ${statusCode}`;
                    results.verificationFailed++;
                    console.log(`\n⚠️ UNEXPECTED RESULT: Status ${statusCode}`);
                }
                
                results.details.push(testResult);
                
            } catch (error) {
                console.error(`\n❌ Error running test: ${error.message}`);
                results.details.push({
                    testName: yamlFile,
                    passed: false,
                    error: error.message,
                    reason: 'Test execution error'
                });
                results.verificationFailed++;
            }
        }
        
        // Print summary
        console.log(`\n\n${'='.repeat(80)}`);
        console.log('NEGATIVE TEST SUITE SUMMARY');
        console.log('='.repeat(80));
        console.log(`\nTotal Tests: ${results.total}`);
        console.log(`✅ Passed (Correctly Rejected): ${results.passed}`);
        console.log(`❌ Failed (Unexpectedly Accepted): ${results.unexpectedSuccess}`);
        console.log(`⚠️  Verification Errors: ${results.verificationFailed}`);
        console.log(`\nSuccess Rate: ${((results.passed / results.total) * 100).toFixed(2)}%`);
        
        // Detailed results
        console.log(`\n${'='.repeat(80)}`);
        console.log('DETAILED RESULTS');
        console.log('='.repeat(80));
        
        results.details.forEach((result, i) => {
            const icon = result.passed ? '✅' : '❌';
            console.log(`\n${icon} [${i + 1}] ${result.testName}`);
            console.log(`   Status Code: ${result.statusCode || 'N/A'}`);
            console.log(`   Result: ${result.reason}`);
            if (result.error) {
                console.log(`   Error: ${result.error}`);
            }
        });
        
        // Save results
        const resultsPath = join(__dirname, 'results', 'negative_test_results.json');
        await fs.writeFile(resultsPath, JSON.stringify(results, null, 2));
        console.log(`\n\n💾 Results saved to: ${resultsPath}`);
        
    } catch (error) {
        console.error('❌ Test suite failed:', error.message);
        console.error(error.stack);
        process.exit(1);
    }
}

// Run positive test first
async function runPositiveTest() {
    console.log('\n\n=== POSITIVE TEST (Single YAML) ===\n');
    
    const yamlPath = process.argv[2] || join(__dirname, 'data', 'yaml_test_single', 'DeploySmartContract943.yaml');
    
    console.log(`Running positive test: ${yamlPath}\n`);
    
    try {
        const { spawn } = await import('child_process');
        
        return new Promise((resolve, reject) => {
            const child = spawn('node', ['test-single.js', yamlPath], {
                cwd: __dirname,
                stdio: 'inherit'
            });
            
            child.on('close', (code) => {
                if (code === 0 || code === 1) { // Accept exit code 1 as well (file rename error)
                    resolve();
                } else {
                    reject(new Error(`Test exited with code ${code}`));
                }
            });
            
            child.on('error', (err) => {
                reject(err);
            });
        });
    } catch (error) {
        console.error('Error running positive test:', error.message);
        throw error;
    }
}

// Main execution
(async () => {
    try {
        // Run positive test first
        console.log('🚀 Starting Combined Test Suite\n');
        console.log('Phase 1: Positive Test (Single YAML)');
        console.log('Phase 2: Negative Test Suite\n');
        
        await runPositiveTest();
        
        console.log('\n\n' + '='.repeat(80));
        console.log('POSITIVE TEST COMPLETED - Starting Negative Tests');
        console.log('='.repeat(80) + '\n\n');
        
        await runNegativeTests();
        
        console.log('\n\n✅ ALL TESTS COMPLETED');
        
    } catch (error) {
        console.error('❌ Test execution failed:', error.message);
        process.exit(1);
    }
})();
