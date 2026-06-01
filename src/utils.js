/**
 * Utility functions for workflow generation
 */

/**
 * Generate random alphanumeric string
 */
export function generateRandomName(length = 12) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return `workflow-${result}`;
}

/**
 * Generate future timestamp (random between 1-365 days from now)
 */
export function generateFutureExpiresIn(minDays = 1, maxDays = 3) {
    const now = Math.floor(Date.now() / 1000); // Current Unix timestamp
    const daysInFuture = Math.floor(Math.random() * (maxDays - minDays + 1)) + minDays;
    const futureTimestamp = now + (daysInFuture * 24 * 60 * 60);
    return futureTimestamp;
}

/**
 * Sleep for a specified duration
 */
export function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}
