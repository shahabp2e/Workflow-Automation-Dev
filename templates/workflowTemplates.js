/**
 * Workflow Templates
 * Define different workflow YAML templates here
 */

export const workflowTemplates = {
    // Default workflow template with NFT update
    nftPointsWorkflow: {
        name: "nft_points_workflow",
        description: "Workflow for updating NFT points",
        template: (workflowName, expiresIn) => `Actions:
    - APIEndpoint: https://workflow-notification-test.kalp.network/push_notification
      APIPayload:
        Message: Add points hit
      Bytecode: NA
      ChainID: NA
      EncodedABI: NA
      Metadata: NA
      Name: NFT_updated
      RetriesUntilSuccess: 5
      TargetContract: NA
      TargetFunction: NA
      TargetParams: NA
      Type: post
    - APIEndpoint: NA
      APIPayload:
        Message: NA
      Bytecode: NA
      ChainID: 80002
      EncodedABI: NA
      Metadata: NA
      Name: update_nft
      RetriesUntilSuccess: 5
      TargetContract: 0xb7cf7ab91c847e529a438f3620c5b58b5f37aeb4
      TargetFunction: function updateNFT(string memory userId, uint256 points)
      TargetParams:
        - re.event("\["([^"]+)"")
        - re.event(",\s*"([^"]+)"")
      Type: call
Execution:
    Mode: parallel
Name: ${workflowName}
Trigger:
    ActionStatusNotificationPOSTURL: https://workflow-notification-test.kalp.network/push_notification
    ActionStatusNotificationAPIKey: NA
    ExecuteAfter: event
    ExpiresIn: ${expiresIn}
    Meta: NA
    RecurringChainID: 80002
    RecurringEventFilter: NA
    RecurringEventName: AddPoints(string,uint256)
    RecurringSourceContract: 0xb7cf7ab91c847e529a438f3620c5b58b5f37aeb4
    RepeatEvery: event
    TriggerChainID: 80002
    TriggerEventName: AddPoints(string,uint256)
    TriggerEventFilter: NA
    TriggerSourceContract: 0xb7cf7ab91c847e529a438f3620c5b58b5f37aeb4`
    },

    // Add more workflow templates here as needed
    // Example: customWorkflow: { ... }
};

/**
 * Get a workflow template by name
 * @param {string} templateName - Name of the template
 * @returns {object} Template object
 */
export function getTemplate(templateName) {
    const template = workflowTemplates[templateName];
    if (!template) {
        throw new Error(`Template '${templateName}' not found`);
    }
    return template;
}
