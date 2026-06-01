import fs from 'fs/promises';
import path from 'path';
import { ResultsManager } from './src/ResultsManager.js';

async function regenerateReports() {
    try {
        // Load config
        const config = JSON.parse(await fs.readFile('config/config.json', 'utf-8'));
        
        // Load results - use the version with verifications
        const results = JSON.parse(await fs.readFile('results/performance_test_results_with_verifications.json', 'utf-8'));
        
        // Create ResultsManager
        const rm = new ResultsManager(config, results.walletAddress);
        rm.results = results;
        
        console.log('🔄 Regenerating Reports...\n');
        
        console.log('📊 Generating Feature Matrix Report...');
        try {
            const featurePath = path.join('results', 'Testing_Report_KWALA_Feature_Matrix.xlsx');
            await rm.featureMatrixGenerator.generateReport(rm.results, featurePath);
        } catch (error) {
            console.warn(`⚠️  Feature Matrix error: ${error.message}`);
            console.log('   (File may be open - close Excel and try again)');
        }
        
        console.log('\n📄 Generating HTML Report...');
        try {
            const htmlPath = path.join('results', 'performance_report.html');
            await rm.htmlGenerator.generateReport(rm.results, htmlPath);
        } catch (error) {
            console.warn(`⚠️  HTML Report error: ${error.message}`);
        }
        
        console.log('\n✅ Reports regenerated successfully!');
        console.log('📊 Report location: results/');
        console.log('📝 Note: If Excel file is locked, close it and run again');
        
    } catch (error) {
        console.error('❌ Error regenerating reports:', error.message);
        console.error(error.stack);
        process.exit(1);
    }
}

regenerateReports();
