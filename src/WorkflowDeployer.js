import { ethers } from "ethers";
import fetch from 'node-fetch';
import https from 'https';

/**
 * WorkflowDeployer - Handles workflow deployment and activation
 */
export class WorkflowDeployer {
    constructor(config, credentials) {
        this.config = config;
        this.provider = new ethers.JsonRpcProvider(config.network.rpcUrl);
        this.wallet = new ethers.Wallet(credentials.deployer.privateKey, this.provider);
        this.verifyApiUrl = 'https://dev-kwala-web2-backend.p2eppl.com/workflow/verify';
        
        // Create HTTPS agent to handle SSL certificate validation
        this.httpsAgent = new https.Agent({
            rejectUnauthorized: false // Disable SSL verification for development/test environments
        });
    }

    /**
     * Verify YAML workflow before deployment (compilation check)
     */
    async verifyWorkflowYaml(workflowYaml, testCase = 'unknown') {
        const startTime = Date.now();
        const NETWORK_ERROR_CODES = ['EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND'];
        const MAX_RETRIES = 2;
        const RETRY_DELAY_MS = 3000;

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            if (attempt > 0) {
                console.log(`  🔄 Verification retry ${attempt}/${MAX_RETRIES} after network error...`);
                await new Promise(r => setTimeout(r, RETRY_DELAY_MS));
            }

            try {
                console.log(`  📡 Calling verification API: ${this.verifyApiUrl}`);

                const response = await fetch(this.verifyApiUrl, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({
                        yaml: workflowYaml,
                        user_address: this.wallet.address
                    }),
                    agent: this.httpsAgent
                });

                const responseTime = Date.now() - startTime;
                const httpStatusCode = response.status;

                console.log(`  📊 API Response - Status: ${httpStatusCode}, Time: ${responseTime}ms`);

                const result = await response.json();
                console.log(`  📋 API Response Body:`, JSON.stringify(result, null, 2));

                const syntaxCheck = result.syntax_check === true;
                const schemaValidation = result.schema_validation === true;

                if (!response.ok || result.error || result.success === false || !syntaxCheck || !schemaValidation) {
                    const errorMsg = result.error || result.message ||
                        (!syntaxCheck ? 'Syntax check failed' : '') +
                        (!schemaValidation ? 'Schema validation failed' : '') ||
                        `HTTP ${httpStatusCode}: ${response.statusText}`;

                    console.log(`  ❌ Verification Failed - Error: ${errorMsg}`);
                    console.log(`  📊 Checks - Syntax: ${syntaxCheck}, Schema: ${schemaValidation}`);

                    return {
                        success: false,
                        testCase: testCase,
                        error: errorMsg,
                        errorDetails: result,
                        responseTime: responseTime,
                        httpStatusCode: httpStatusCode,
                        verificationFailed: true,
                        apiResponse: result,
                        syntaxCheck: syntaxCheck,
                        schemaValidation: schemaValidation
                    };
                }

                console.log(`  ✅ Verification Successful - Syntax: ${syntaxCheck}, Schema: ${schemaValidation}`);
                return {
                    success: true,
                    testCase: testCase,
                    responseTime: responseTime,
                    httpStatusCode: httpStatusCode,
                    result: result,
                    apiResponse: result,
                    syntaxCheck: syntaxCheck,
                    schemaValidation: schemaValidation
                };

            } catch (error) {
                const isNetworkError = NETWORK_ERROR_CODES.some(code => error.message.includes(code) || error.code === code);

                if (isNetworkError && attempt < MAX_RETRIES) {
                    console.log(`  ⚠️ Verification network error (${error.code || error.message}) — will retry`);
                    continue;
                }

                const responseTime = Date.now() - startTime;

                if (isNetworkError) {
                    // All retries exhausted on a network error — caller will skip verification and deploy anyway
                    console.log(`  ⚠️ Verification server unreachable after ${MAX_RETRIES + 1} attempts — proceeding to deploy without verification`);
                    return {
                        success: false,
                        networkError: true,
                        testCase: testCase,
                        error: `Verification server unreachable: ${error.message}`,
                        errorDetails: error,
                        responseTime: responseTime,
                        verificationFailed: false
                    };
                }

                console.log(`  ⚠️ Verification Exception:`, error.message);
                return {
                    success: false,
                    testCase: testCase,
                    error: `YAML verification failed: ${error.message}`,
                    errorDetails: error,
                    responseTime: responseTime,
                    verificationFailed: true
                };
            }
        }
    }

    /**
     * Get nonce for the wallet
     */
    async getNonce() {
        try {
            const nonceResponse = await fetch(this.config.network.rpcUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    method: 'eth_getTransactionCount',
                    params: [this.wallet.address, 'pending'],
                    id: Date.now()
                })
            });
            const nonceResult = await nonceResponse.json();
            return nonceResult.result;
        } catch (error) {
            console.error("Error getting nonce:", error.message);
            throw error;
        }
    }

    /**
     * Deploy a workflow
     */
    async deployWorkflow(workflowName, workflowYaml, nonce) {
        const startTime = Date.now();
        
        try {
            // Encode function data
            const iface = new ethers.Interface(["function deployWorkflow(string,string)"]);
            const data = iface.encodeFunctionData("deployWorkflow", [workflowYaml, "v2"]);

            // Create transaction
            const tx = {
                to: this.config.contract.address,
                nonce: nonce,
                data: data,
                chainId: this.config.network.chainId,
                gasPrice: this.config.deployment.gasPrice,
                gasLimit: this.config.deployment.gasLimit,
                value: 0n,
                type: 0
            };

            // Sign transaction
            const signedTx = await this.wallet.signTransaction(tx);

            // Send raw transaction
            const sendResponse = await fetch(this.config.network.rpcUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    method: 'eth_sendRawTransaction',
                    params: [signedTx],
                    id: Date.now()
                })
            });
            
            const responseTime = Date.now() - startTime;
            
            // Capture HTTP status code
            const httpStatusCode = sendResponse.status;
            
            // Check if HTTP response is not OK
            if (!sendResponse.ok) {
                const errorText = await sendResponse.text();
                return {
                    success: false,
                    workflowName: workflowName,
                    nonce: nonce,
                    error: `HTTP ${sendResponse.status}: ${sendResponse.statusText}`,
                    errorCode: sendResponse.status,
                    errorData: errorText,
                    fullError: errorText,
                    responseTime: responseTime,
                    httpStatusCode: httpStatusCode,
                    owner: this.wallet.address
                };
            }
            
            const sendResult = await sendResponse.json();

            if (sendResult.error) {
                // Log the full RPC error for debugging
                console.log(`  ⚠️ RPC Error Details:`);
                console.log(`     Message: ${sendResult.error.message || 'N/A'}`);
                console.log(`     Code: ${sendResult.error.code || 'N/A'}`);
                if (sendResult.error.data) {
                    console.log(`     Data: ${JSON.stringify(sendResult.error.data)}`);
                }
                console.log(`     Full Error: ${JSON.stringify(sendResult.error)}`);
                
                // Capture detailed error information
                const errorDetails = {
                    message: sendResult.error.message || 'Unknown error',
                    code: sendResult.error.code,
                    data: sendResult.error.data
                };
                
                // Check for retryable errors: MVCC_READ_CONFLICT, status code 11, or GatewayTransaction errors
                const errorString = JSON.stringify(sendResult.error);
                const isMVCCError = errorString.includes('MVCC_READ_CONFLICT') || 
                                   errorString.includes('status code 11');
                const isGatewayError = errorString.includes('GatewayTransaction') && 
                                      errorString.includes('status code:500');
                
                if (isMVCCError || isGatewayError) {
                    const errorType = isMVCCError ? 'MVCC_READ_CONFLICT' : 'Gateway Error (500)';
                    console.log(`  🔍 ${errorType} detected during deployment. Marking for retry...`);
                    
                    return {
                        success: false,
                        workflowName: workflowName,
                        nonce: nonce,
                        error: errorDetails.message,
                        errorCode: errorDetails.code,
                        errorData: errorDetails.data,
                        fullError: JSON.stringify(sendResult.error),
                        responseTime: responseTime,
                        httpStatusCode: httpStatusCode,
                        shouldRetry: true,
                        mvccError: isMVCCError,
                        gatewayError: isGatewayError,
                        owner: this.wallet.address
                    };
                }
                
                return {
                    success: false,
                    workflowName: workflowName,
                    nonce: nonce,
                    error: errorDetails.message,
                    errorCode: errorDetails.code,
                    errorData: errorDetails.data,
                    fullError: JSON.stringify(sendResult.error),
                    responseTime: responseTime,
                    httpStatusCode: httpStatusCode,
                    owner: this.wallet.address
                };
            }
            
       
            let txHash;
            if (typeof sendResult.result === 'string') {
                txHash = sendResult.result;
            } else if (sendResult.result && sendResult.result.txHash) {
                txHash = sendResult.result.txHash;
            } else if (sendResult.result && sendResult.result.hash) {
                txHash = sendResult.result.hash;
            } else {
                txHash = JSON.stringify(sendResult.result);
            }
            
            // Fetch immediate status after deployment
            const deploymentResult = {
                success: true,
                workflowName: workflowName,
                nonce: nonce,
                txHash: txHash,
                responseTime: responseTime,
                httpStatusCode: httpStatusCode,
                owner: this.wallet.address
            };
            
            // Wait a moment for status to update
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // Fetch current status
            const statusDetails = await this.getWorkflowStatusDetails(workflowName);
            if (statusDetails.status) {
                deploymentResult.currentStatus = statusDetails.status;
                deploymentResult.statusDetails = statusDetails;
                console.log(`  📊 Current Status: ${statusDetails.status}`);
                
                // Check if deployment actually failed on backend
                if (statusDetails.status === 'DEPLOYMENT_FAILED' || statusDetails.status === 'INITIALISATION_FAILED') {
                    deploymentResult.success = false;
                    deploymentResult.error = statusDetails.error || statusDetails.message || 'Deployment failed on backend';
                    deploymentResult.blockchainError = true;
                    console.log(`  ⚠️ Backend indicates failure: ${deploymentResult.error}`);
                }
            }
            
            return deploymentResult;
        } catch (error) {
            const responseTime = Date.now() - startTime;
            
            // Try to fetch status even on exception
            let currentStatus = 'UNKNOWN';
            let statusDetails = null;
            try {
                statusDetails = await this.getWorkflowStatusDetails(workflowName);
                currentStatus = statusDetails.status || 'UNKNOWN';
            } catch (statusError) {
                console.error(`  ⚠️ Could not fetch status: ${statusError.message}`);
            }
            
            // Capture detailed error information
            return {
                success: false,
                workflowName: workflowName,
                nonce: nonce,
                error: error.message || 'Unknown error',
                errorStack: error.stack,
                errorName: error.name,
                fullError: JSON.stringify(error, Object.getOwnPropertyNames(error)),
                responseTime: responseTime,
                httpStatusCode: null, // No HTTP status for network errors
                currentStatus: currentStatus,
                statusDetails: statusDetails,
                blockchainError: true,
                owner: this.wallet.address
            };
        }
    }

    /**
     * Check workflow status via API
     */
    async checkWorkflowStatus(workflowName) {
        try {
            const statusUrl = `${this.config.api.statusApiBase}/${workflowName}/status`;
            const response = await fetch(statusUrl);
            const data = await response.json();
            return data.status;
        } catch (error) {
            console.error(`Error checking status for ${workflowName}:`, error.message);
            return null;
        }
    }
    
    /**
     * Get detailed workflow status including error information
     */
    async getWorkflowStatusDetails(workflowName) {
        try {
            const statusUrl = `${this.config.api.statusApiBase}/${workflowName}/status`;
            const response = await fetch(statusUrl);
            const data = await response.json();
            return data;
        } catch (error) {
            console.error(`Error fetching status details for ${workflowName}:`, error.message);
            return { status: null, error: error.message };
        }
    }

    async getBalance() {
        try {
            const balanceResponse = await fetch(this.config.network.rpcUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    method: 'eth_getBalance',
                    params: [this.wallet.address, 'latest'],
                    id: 1
                })
            });
            const balanceResult = await balanceResponse.json();
            const balance = BigInt(balanceResult.result || "0x0");
            return ethers.formatEther(balance);
        } catch (error) {
            console.error("Error getting balance:", error.message);
            return "0";
        }
    }

    /**
     * Recharge wallet balance using the recharge API
     */
    async rechargeBalance() {
        try {
            console.log("💳 Initiating balance recharge...");
            const rechargeUrl = 'https://dev-kwala-web2-backend.p2eppl.com/user/recharge/7605f78e515655ce92bc81a7311f730c2905c88c';
            
            const response = await fetch(rechargeUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            if (!response.ok) {
                throw new Error(`Recharge API returned status ${response.status}`);
            }

            const result = await response.json();
            console.log("✅ Balance recharged successfully:", result);
            
            // Wait a moment for balance to be reflected
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            const newBalance = await this.getBalance();
            console.log("💰 New balance:", newBalance, "KWALA\n");
            
            return { success: true, balance: newBalance };
        } catch (error) {
            console.error("❌ Error recharging balance:", error.message);
            return { success: false, error: error.message };
        }
    }

    /**
     * Check balance and recharge if below threshold
     */
    async checkAndRecharge(minBalanceKWALA = 0.01) {
        try {
            const balance = await this.getBalance();
            const balanceNum = parseFloat(balance);

            if (balanceNum < minBalanceKWALA) {
                console.log(`⚠️  Balance (${balance} KWALA) is below threshold (${minBalanceKWALA} KWALA)`);
                return await this.rechargeBalance();
            }

            return { success: true, balance, recharged: false };
        } catch (error) {
            console.error("Error checking balance:", error.message);
            return { success: false, error: error.message };
        }
    }
}
