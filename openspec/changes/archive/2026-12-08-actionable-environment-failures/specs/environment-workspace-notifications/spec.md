## ADDED Requirements

### Requirement: Actionable Environment failure guidance
Retained errors SHALL identify the app and failed operation or unexpected exit and offer a concise observational next step. The sidebar and existing agent completion notices SHALL use matching guidance for the same evidence, distinguishing connection, authorization, configuration and application failures only from allowlisted structured facts; unestablished causes SHALL remain unknown. Summaries MUST NOT expose raw output, secrets or receipts. Guidance SHALL NOT trigger mutations or retries. Existing wakeup routing, deduplication and generic Events SHALL remain unchanged.

#### Scenario: Diagnosis is not established
- **WHEN** a terminal failure lacks recognized structured evidence, including when raw output appears diagnostic
- **THEN** the notice reports the failure and unknown cause with a safe inspection step, without echoing the raw output or retrying

### Requirement: Read-only details from Environment errors
The Environment sidebar SHALL offer a separate Open operation details action for errors with potentially available receipts. Activation SHALL do at most one exact on-demand read through the existing authorized operation capability without polling. Unavailable details SHALL show a neutral outcome without revealing data or authorization boundaries. Late results MUST NOT surface after switching workspace or leaving the detail view. Opening, reading, closing and diagnosis MUST NOT acknowledge a notification; existing acknowledgment eligibility remains independent of receipt availability.

#### Scenario: Authorized detail read
- **WHEN** a user opens an error with a retained receipt accessible in the current scope
- **THEN** the matching receipt details are shown on demand and the error remains until explicitly acknowledged

#### Scenario: Receipt is no longer available to the viewer
- **WHEN** a receipt is expired, foreign or inaccessible to the current fixed scope
- **THEN** the interface indicates “Operation details unavailable in this scope” without exposing receipt data or broadening access, and leaves existing acknowledgment rights unchanged
