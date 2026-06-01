import { PerformanceTest, loadConfig } from './index.js';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function runSingleTest() {
    try {
        console.log('=== SINGLE YAML TEST ===\n');

        const configPath = join(__dirname, 'config', 'config.json');
        const credentialsPath = join(__dirname, 'config', 'credentials.json');

        const config = await loadConfig(configPath);
        const credentials = await loadConfig(credentialsPath);

        const test = new PerformanceTest(config, credentials, {
            yamlDirectory: join(__dirname, 'data', 'yaml_test_single'),
            statusCheckTimeout: 20000
        });

        await test.run();

        console.log('\n✅ Single YAML test completed successfully!');
        process.exit(0);
    } catch (error) {
        console.error('\n❌ Test failed:', error);
        console.error(error.stack);
        process.exit(1);
    }
}

runSingleTest();
