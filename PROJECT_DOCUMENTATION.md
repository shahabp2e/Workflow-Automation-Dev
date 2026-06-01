# KWALA Workflow QA Automation — Project Documentation

This document describes the **kwala-workflow-framework** under `framework/`: a Node.js harness for deploying, activating, and validating KWALA workflows on an EVM network, with reporting and optional email.

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [High-Level Architecture](#high-level-architecture)
3. [Folder Structure](#folder-structure)
4. [Code Flow](#code-flow)
5. [Key Components](#key-components)
6. [Configuration & Setup](#configuration--setup)
7. [Test Automation Details](#test-automation-details)
8. [Test Cases (Inventory & Usage)](#test-cases-inventory--usage)
9. [Data Handling](#data-handling)
10. [Common Workflows](#common-workflows)
11. [Best Practices](#best-practices)
12. [Known Issues & Limitations](#known-issues--limitations)
13. [Suggestions for Improvement](#suggestions-for-improvement)
14. [Quick Start Guide](#quick-start-guide)

---

## Project Overview

### What is this project about?

- Automates **YAML workflow** verification (remote API), **on-chain deployment** (smart contract `deployWorkflow`), **activation** (chaincode + status polling to `WORKFLOW_DEPLOYED`), and **post-run action verification** (action log API).
- Produces **JSON**, **Excel** (feature matrix), and **HTML** reports; optionally emails artifacts via **AWS SES**.

### What problem does it solve?

- **Regression and integration coverage** across many trigger/action combinations (events, block numbers, oracle price, time intervals, API calls, smart contract calls) without manual repetition.
- Centralizes **retries** (e.g. MVCC / gateway errors) and **status polling** for flaky blockchain/API behavior.

### Tech stack

| Area | Technology |
|------|------------|
| Runtime | **Node.js** (ES modules: `"type": "module"`) |
| Blockchain | **ethers v6** |
| HTTP | **node-fetch** v3 |
| YAML / parsing | **js-yaml** (reports; workflow files are plain text) |
| Reports | **exceljs**, custom **HTML** |
| Email | **@aws-sdk/client-ses**, **nodemailer** |
| Container | **Docker** (`Dockerfile`, `docker-compose.yml`) |
| Ops | **Kubernetes CronJob** (`kwala-workflow-automation-cronjob.yaml`) |

**Not used here:** Selenium, TestNG, RestAssured — this is API + on-chain + Node scripting.

---

## High-Level Architecture

### Overall architecture

1. **`index.js`** — `PerformanceTest` orchestrates: balance checks → iterate workloads → verify → deploy → activate → action verification → save reports → optional email.
2. **`WorkflowDeployer`** — RPC wallet, POST verify API, raw transactions for deploy/activate, REST polling for status/chaincode.
3. **`ResultsManager`** — Aggregates outcomes; writes **`performance_test_results.json`**; triggers Excel + HTML generators.
4. **`ActionVerifier`** — After the main loop, validates action logs vs YAML expectations (wait times depend on trigger type).
5. **Report generators** — Feature matrix (Excel), summary HTML; feature matrix may call an external **getSupportedChains** API with fallbacks.

### Component interaction

- **PerformanceTest** owns **WorkflowDeployer**, **ResultsManager**, **ActionVerifier**.
- **ResultsManager.saveResults()** calls **FeatureMatrixReportGenerator** and **HtmlReportGenerator**.
- **EmailService** runs after save if **`config.aws`** and **`credentials.aws`** are present; attaches recent `.xlsx` / `.html` from the results directory.

### Flow (text)

```
config.json + credentials.json
         │
         ▼
PerformanceTest.run
         │
         ├─► For each workload (YAML / JSON entry / generated template):
         │       ├─► verifyWorkflowYaml ──► POST /workflow/verify
         │       ├─► deployWorkflow ──► eth_sendRawTransaction
         │       ├─► retries on MVCC/gateway (limited)
         │       └─► activateWorkflowSequentially
         │               CLAIMED → getChaincodeAddress → activateWorkflow → WORKFLOW_DEPLOYED
         │
         ├─► ActionVerifier.verifyMultipleWorkflows
         │
         └─► saveResults → JSON + Excel + HTML → optional EmailService
```

---

## Folder Structure

| Path | Purpose |
|------|---------|
| `framework/index.js` | Entry: `PerformanceTest`, `loadConfig`, `main()` |
| `framework/config/` | `config.json` (tracked), `credentials.json` (gitignored; use `credentials.example.json`) |
| `framework/src/` | `WorkflowDeployer.js`, `ResultsManager.js`, `ActionVerifier.js`, `EmailService.js`, report generators, `utils.js` |
| `framework/templates/` | `workflowTemplates.js` — JS string templates (e.g. `nftPointsWorkflow`) |
| `framework/data/yaml_workflows/` | **Primary test corpus** — one `.yaml` per scenario (see [Test Cases](#test-cases-inventory--usage)) |
| `framework/data/yaml_test_single/` | Single-YAML runs via `npm run test:single` |
| `framework/results/` | Output JSON / HTML / Excel (often gitignored) |
| `framework/test-single.js` | Swaps `yaml_test_single` into the path the main runner reads |
| `framework/test-all-negative.js` | Negative tests from `data/yaml_workflows_NegativeTest/` (folder may need to be added) |
| `Dockerfile`, `docker-compose.yml` | Container: mounts `config`, `data`, `results` |

---

## Code Flow

### Entry point

- `node index.js` or `npm start` / `npm test` from **`framework/`** → `main()` loads `config/config.json` and `config/credentials.json` → `new PerformanceTest(...).run()`.

### Execution order

1. Log settings; `getBalance` + `checkAndRecharge` (threshold `0.01` KWALA).
2. `ResultsManager.start()`.
3. **Workload resolution** (first match wins):
   - If `data/yaml_workflows/` contains `.yaml`/`.yml` (excluding filenames containing `template`, `readme`, `example`): **one iteration per file** (sorted; filenames containing `priority` first).
   - Else if `data/workflows.json` exists and is a non-empty array: one iteration per entry.
   - Else: `requestsPerSecond × totalDurationSeconds` generated runs using `getTemplate` (default `nftPointsWorkflow`).
4. Per iteration: YAML preprocessing (`Name`, `ExpiresIn`, `ChainID` from Actions when possible).
5. `verifyWorkflowYaml` — syntax + schema must pass.
6. `deployWorkflow` — record; optional single retry on MVCC/gateway-class errors.
7. On success or “tx error but status still progressing”: `activateWorkflowSequentially` (CLAIMED → activation → `WORKFLOW_DEPLOYED` with documented timeouts).
8. `ActionVerifier.verifyMultipleWorkflows` → `saveResults` → `displaySummary` → optional email.

### APIs (as wired in code)

- Verify: `https://kwala-test.kalp.network/workflow/verify` (see `WorkflowDeployer.verifyWorkflowYaml`).
- Status / chaincode: bases from `config.api`.
- Action logs: `ActionVerifier` uses paths under Kalp workflow hosts (see `ActionVerifier.js`).
- Reports: optional `http://143.110.186.152:3001/getSupportedChains` in `FeatureMatrixReportGenerator`.

---

## Key Components

| Module | Responsibility |
|--------|------------------|
| `PerformanceTest` (`index.js`) | Main loop, YAML preprocessing, orchestration |
| `WorkflowDeployer` | Nonce, sign/send txs, verify API, waits, recharge helper |
| `ResultsManager` | Buckets (success/fail/verification/activation/errors), stats, save + report hooks |
| `ActionVerifier` | Trigger parsing, waits, action log fetch and checks |
| `FeatureMatrixReportGenerator` | Excel feature matrix |
| `HtmlReportGenerator` | `performance_report.html` |
| `EmailService` | SES (explicit keys or IAM) |
| `workflowTemplates.js` | Named templates for non-file runs |
| `utils.js` | `generateRandomName`, `generateFutureExpiresIn`, `sleep` |

---

## Configuration & Setup

### Run locally

1. `cd framework`
2. `npm install`
3. `cp config/credentials.example.json config/credentials.json` — set `deployer.privateKey`; optional AWS keys for email.
4. Adjust `config/config.json`: `network`, `contract`, `api`, `performance`, `results`, `aws`.
5. Add or keep YAML under `data/yaml_workflows/` (or use JSON/template mode).
6. `npm start`

### Dependencies

See `framework/package.json`: ethers, exceljs, js-yaml, node-fetch, @aws-sdk/client-ses, nodemailer.

### Environment

- `docker-compose.yml` sets `NODE_ENV=production`. No `.env` file is required; behavior is driven by JSON config files.

### Config files

- **`config/config.json`**: RPC, chain ID, contract, gas, API bases, polling, performance, results path, AWS, `airflow` (unused in `src/` — see limitations).
- **`config/credentials.json`**: private key + optional AWS credentials.

---

## Test Automation Details

- **Style:** Custom **integration** runner (not Jest/Mocha suites); scenarios are **data-driven** from YAML/JSON/templates.
- **Assertions:** Distributed across verify API, RPC responses, HTTP status polling, and action log verification.
- **Reports:** `performance_test_results.json`, Excel feature matrix, `performance_report.html`; email attaches files touched in the last 5 minutes in the results directory.

---

## Test Cases (Inventory & Usage)

### How test cases are selected

| Mode | Condition | Behavior |
|------|-----------|----------|
| **YAML directory (default)** | One or more `.yaml`/`.yml` in `data/yaml_workflows/` (excluding names with `template`, `readme`, `example`) | Each file = **one test case**; execution order: `priority` in filename first, then alphabetical |
| **JSON data file** | No YAML files in `yaml_workflows/` **and** `data/workflows.json` is a non-empty array | One iteration per JSON object |
| **Generated / performance** | No YAML and no valid JSON array | `requestsPerSecond × totalDurationSeconds` runs using **`nftPointsWorkflow`** (or `options.templateName`) |

### Dynamic placeholders (YAML)

- **`DYNAMIC_NAME_PLACEHOLDER`** or missing/placeholder `Name` → runtime random workflow name.
- **`ExpiresIn`** is often rewritten (e.g. ~2 hours from run time) when present in YAML.
- **`ChainID: NA`** in Actions may fall back to `config.network.chainId` (see results `chainIdRemark`).

### Inventory: `data/yaml_workflows/` (current repo)

These files are the **regression corpus** when present; each row is one deploy/activate cycle.

| # | File | Focus (from name / typical pattern) |
|---|------|-------------------------------------|
| 1 | `address_tracking.yaml` | Address-tracking trigger flow |
| 2 | `AddressTrackingWithBlockNumber.yaml` | Address tracking + block number |
| 3 | `AddressWithAddress.yaml` | Address-related trigger/actions |
| 4 | `AddressWithOrcalePrice.yaml` | Address + oracle price (filename typo: Orcale) |
| 5 | `AddressWithTime.yaml` | Address + time dimension |
| 6 | `Blocknumber_WithEvent_Action_APICall.yaml` | Block number + event + API call action |
| 7 | `Blocknumberwithadd.yaml` | Block number variant |
| 8 | `BlockNumberListeningOnKalp1906.yaml` | Block listening on chain 1906 context |
| 9 | `BlockNumber_NA_With_ActionCall_SmartContract.yaml` | BlockNumber NA + smart contract call |
| 10 | `BlockNumber_TimeInterval_ActionDeploySmartContract.yaml` | Time interval + deploy contract action |
| 11 | `BlockNumberWithOraclePriceSHIBU.yaml` | Oracle price (SHIBU) |
| 12 | `BlockNumberWithTimestamp.yaml` | Block + timestamp |
| 13 | `DeploySmartContract943.yaml` | Deploy smart contract scenario |
| 14 | `Event_NA_With_APICall.yaml` | Event NA + API call |
| 15 | `EventWithAddressTrackingOnKalp1906.yaml` | Event + address tracking (Kalp 1906) |
| 16 | `EvenWithEventOnKalp1906.yaml` | Event on Kalp 1906 (filename: Even*) |
| 17 | `Immediate_NA_ActionAPI.yaml` | Immediate trigger, NA repeat, API action |
| 18 | `Immediate_Time_Interval_Action_Post_API_Call.yaml` | Immediate + time interval + POST API |
| 19 | `Oracleprice_with_NA_Action_API_Call.yaml` | Oracle price + NA + API (filename casing) |
| 20 | `OraclePrice_With_OraclePrice_Action_Post_API_CALL.yaml` | Oracle price + POST API |
| 21 | `RegressionEventWIthEvent.yaml` | Regression event pairing |
| 22 | `Sepolia_Timestamp_With__Event_Action_Deploy_smart_contract.yaml` | Sepolia + timestamp + event + deploy contract |
| 23 | `Timestamp_With_Event_Action_API_CAll.yaml` | Timestamp + event + API call |
| 24 | `Timestamp_WithNA_ActionCallSmartContract.yaml` | Timestamp + NA + contract call |
| 25 | `Timestamp_WithOraclePrice_ActionCallSmartContract.yaml` | Timestamp + oracle + contract call |

\* Exact behavior is defined **inside each YAML**; the table maps **file names** to rough intent for navigation.

### Inventory: `data/yaml_test_single/`

| File | Purpose |
|------|---------|
| `Address.yaml` | **Single-scenario** run: `ExecuteAfter: address_tracking`, event-driven trigger (e.g. `Profile(string)`), recurring event, **post** action (`APICAll`), uses `DYNAMIC_NAME_PLACEHOLDER` and `DYNAMIC_TIMESTAMP_PLACEHOLDER`. |

Run with:

```bash
npm run test:single
```

This script **renames** `yaml_workflows` ↔ `yaml_test_single` so the main runner only sees the single folder’s content; avoid concurrent runs.

### Inventory: `data/yaml_workflows/workflows.json` (sample JSON entries)

Not used while **any** `.yaml` exists in `yaml_workflows/`. If you move YAMLs aside, the runner looks for **`framework/data/workflows.json`** (not inside `yaml_workflows/`). The committed sample defines:

| Entry | Description |
|-------|-------------|
| `management-report-workflow-1` | `nftPointsWorkflow`, `expiresInDays: 2` |
| `management-report-workflow-2` | `nftPointsWorkflow`, `expiresInDays: 3` |
| `custom-yaml-workflow` | Inline minimal `yaml` string (custom definition) |

Copy or symlink to `framework/data/workflows.json` if you rely on JSON-driven runs.

### Template-based tests (no YAML file)

- **`nftPointsWorkflow`** in `templates/workflowTemplates.js`: NFT/update + event trigger sample used when the framework generates workloads (no YAML/JSON data mode).

### Negative tests

- **`test-all-negative.js`** expects YAML under **`data/yaml_workflows_NegativeTest/`** (directory may not exist yet). Each file is processed to expect verification/deployment failure as appropriate.

### Scripts summary

| Script | Command | Role |
|--------|---------|------|
| Full suite (all `yaml_workflows` files) | `npm start` / `node index.js` | Default regression |
| Single YAML folder | `npm run test:single` | `test-single.js` |
| Negative suite | `node test-all-negative.js` | Requires negative YAML directory |

---

## Data Handling

| Data | Location |
|------|----------|
| Workflow YAML | `data/yaml_workflows/`, `data/yaml_test_single/` |
| JSON workflow list (optional) | Intended: `data/workflows.json` at `framework/data/` |
| Sample JSON in repo | `data/yaml_workflows/workflows.json` — see path caveat in [Known Issues](#known-issues--limitations) |
| Results | `results/` per `config.results.outputDirectory` |

---

## Common Workflows

### Add a new test case

1. Add `framework/data/yaml_workflows/<Name>.yaml` with valid KWALA workflow YAML.
2. Run `npm start` from `framework/`.

### Debug a failure

1. Console: verification prints API body; deploy prints RPC errors.
2. Open `results/performance_test_results.json`: `failed`, `verificationFailed`, `activationFailed`, `allErrors`.
3. Open `performance_report.html` and generated Excel.
4. Use `check-action-logs.js` if you need focused log inspection.

---

## Best Practices

- Keep secrets in `credentials.json` only; never commit.
- Reuse `WorkflowDeployer` for new API or chain behavior instead of duplicating fetch/sign logic.
- Prefer one scenario per YAML file for clear pass/fail attribution in reports.

---

## Known Issues & Limitations

- **`airflow`** in `config.json` is not referenced in `src/`.
- **`workflows.json` path:** `index.js` loads `data/workflows.json`; the sample file lives under `yaml_workflows/` — align copy or fix path.
- **`test-all-negative.js`** requires `yaml_workflows_NegativeTest/` — may be missing.
- Verify HTTP client uses `rejectUnauthorized: false` — dev/test only; treat carefully.
- **`test-single.js`** directory rename is brittle; prefer a configurable data path (future improvement).
- Sanitize committed `config.json` if it contains real URLs, emails, or third-party credentials.

---

## Suggestions for Improvement

- Single canonical location for `workflows.json` and documentation update.
- Externalize hardcoded URLs (verify API, action logs, getSupportedChains) into `config.json`.
- Replace directory swap in `test-single.js` with a `--data-dir` flag.
- Add `npm run negative` and sample negative YAMLs.

---

## Quick Start Guide (first day)

1. **Prerequisites:** Node 18+ (Dockerfile uses 20), npm, funded test wallet, network/API access matching `config.json`.
2. `cd framework && npm install`
3. `cp config/credentials.example.json config/credentials.json` — add `deployer.privateKey`.
4. Review `config/config.json` (RPC, contract, APIs).
5. Run **`npm start`** with at least one YAML in `data/yaml_workflows/`, or **`npm run test:single`** with YAML in `yaml_test_single/`.
6. Inspect `results/performance_test_results.json` and `results/performance_report.html`.
7. Read `index.js` (`PerformanceTest.run`) and `src/WorkflowDeployer.js` for behavior details.

---

*Generated for the `framework/` codebase. Test case inventory reflects filenames present in the repository at documentation time; open individual YAML files for exact triggers, actions, and chain IDs.*
