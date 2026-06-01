import nodemailer from 'nodemailer';
import * as aws from "@aws-sdk/client-ses";
import path from 'path';

export class EmailService {
    constructor(config, credentials) {
        // Base configuration
        const sesConfig = {
            apiVersion: "2010-12-01",
            region: config.aws.region || "ap-south-1"
        };

        // CONDITIONAL LOGIC:
        // If keys exist in the file, use them (Local Dev).
        // If keys are missing, skip this block and use IAM Role (Production/Kubernetes).
        if (credentials.aws && credentials.aws.accessKeyId && credentials.aws.secretAccessKey) {
            console.log("🔑 Using explicit AWS credentials from config.");
            sesConfig.credentials = {
                accessKeyId: credentials.aws.accessKeyId,
                secretAccessKey: credentials.aws.secretAccessKey,
            };
        } else {
            console.log("🛡️ No explicit keys found in config. Attempting to use AWS IAM Role...");
        }

        // Initialize SES Client with the dynamic config
        this.ses = new aws.SES(sesConfig);

        // Create Nodemailer transporter wrapping SES
        this.transporter = nodemailer.createTransport({
            SES: { ses: this.ses, aws },
        });
        
        this.senderEmail = config.aws.senderEmail;
        this.recipientEmails = config.aws.recipientEmails;
    }

    async sendReport(reportFiles) {
        if (!this.recipientEmails || this.recipientEmails.length === 0) {
            console.log("⚠️ No recipients configured for email reports.");
            return;
        }

        console.log(`\n📧 Sending reports to: ${this.recipientEmails.join(', ')}...`);

        // Prepare attachments
        const attachments = reportFiles.map(filePath => ({
            filename: path.basename(filePath),
            path: filePath
        }));

        try {
            const info = await this.transporter.sendMail({
                from: this.senderEmail,
                to: this.recipientEmails,
                subject: `KWALA Workflow Test Results - ${new Date().toISOString().split('T')[0]}`,
                html: `
                    <h3>Performance Test Execution Complete</h3>
                    <p>Please find the attached performance test reports.</p>
                    <ul>
                        ${attachments.map(a => `<li>${a.filename}</li>`).join('')}
                    </ul>
                `,
                attachments: attachments
            });

            console.log(`✅ Email sent successfully! Message ID: ${info.messageId}`);
        } catch (error) {
            console.error("❌ Failed to send email:", error.message);
        }
    }
}