import fetch from 'node-fetch';

const workflowName = process.argv[2] || 'workflow-nEsNVifPEuQk';
const deployer = '0x7605f78e515655ce92bc81a7311f730c2905c88c';

async function checkActionLogs() {
    try {
        const url = `https://kwala-test.kalp.network/workflow/actionLog/view/list/${deployer}`;
        console.log(`📡 Fetching action logs from: ${url}\n`);
        
        const response = await fetch(url);
        const data = await response.json();
        const logs = data.action_logs || [];
        
        console.log(`📊 Total action logs: ${logs.length}\n`);
        
        // Find workflow
        const workflowActions = logs.filter(l => l.workflow_id && l.workflow_id.includes(workflowName));
        
        if (workflowActions.length > 0) {
            console.log(`✅ Found ${workflowActions.length} action(s) for ${workflowName}:\n`);
            workflowActions.forEach((action, i) => {
                console.log(`Action ${i + 1}:`);
                console.log(`  Action ID: ${action.action_id}`);
                console.log(`  Chain ID: ${action.chain_id}`);
                console.log(`  Success: ${action.success}`);
                console.log(`  Execution Time: ${action.execution_time}s`);
                console.log(`  Workflow Start: ${action.workflow_starttime} (${new Date(action.workflow_starttime * 1000).toISOString()})`);
                console.log(`  Action Created: ${action.created_at}`);
                
                // Calculate delay
                const workflowStart = new Date(action.workflow_starttime * 1000);
                const actionCreated = new Date(action.created_at);
                const delaySeconds = Math.floor((actionCreated - workflowStart) / 1000);
                
                console.log(`  ⏱️ Action Execution Delay: ${delaySeconds} seconds`);
                
                if (delaySeconds > 60) {
                    console.log(`  ⚠️ ⚠️ ⚠️ PERFORMANCE ISSUE: Delay exceeds 60s threshold!`);
                }
                
                console.log(`  Error: ${action.error || 'None'}`);
                console.log('');
            });
        } else {
            console.log(`❌ No actions found for workflow: ${workflowName}\n`);
            console.log(`📋 Recent workflows in logs (latest 10):`);
            logs.slice(0, 10).forEach((l, i) => {
                console.log(`  ${i+1}. ${l.workflow_id || 'N/A'} - ${l.created_at || 'N/A'} - Success: ${l.success}`);
            });
        }
    } catch (error) {
        console.error('❌ Error:', error.message);
    }
}

checkActionLogs();
