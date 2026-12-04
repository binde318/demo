# NOVA Memo Portal Backend

This module is the Spring Boot API for NOVA Memo Portal. It owns memo workflow enforcement, authorization, Oracle persistence, document storage, notifications, reminders, audit history, and the REST API consumed by the React frontend.

For the complete application overview, user roles, memo lifecycle, and business rules, see the [root README](../README.md).

## Stack

| Area | Technology                                                                                            |
| --- |-------------------------------------------------------------------------------------------------------|
| Runtime | Java 21, Spring Boot 3.3                                                                               |
| API | Spring MVC, OpenAPI / springdoc                                                                       |
| Security | Spring Security OAuth 2.0 Resource Server, Microsoft Entra JWTs                                       |
| Persistence | Spring Data JPA, Oracle                                                                               |
| Migrations | Flyway scripts under `src/main/resources/db/migration/oracle` and `.../sqlserver`, applied on startup |
| Documents | Local filesystem or SharePoint via Microsoft Graph                                                    |
| Email and reminders | Spring Mail and scheduled services                                                                    |
| Tests | JUnit, Spring Boot Test, Spring Security Test                                                         |

## Responsibilities

- Creates and tracks memos, including ownership and references in the format `MEM-YYYY-NNNN`.
- Enforces Legal, committee-route, terminal Board-stage, revision, resubmission, and replacement flows.
- Applies access control for memo originators, active committee members, Board members, and Secretariat.
- Stores document metadata, versions, content hashes, and storage references.
- Records audit events, route revisions, individual member reviews, comments, page-specific annotations, and notification-delivery history.
- Calculates route due dates from configurable calendar-day SLA settings.
- Sends notifications and reminders when configured.
- Integrates with Microsoft Entra, Microsoft Graph directory search, and SharePoint document libraries.

## Package structure

```text
src/main/java/com/novabank/memo/
├── config/        # Security, OpenAPI, and application defaults
├── controller/    # REST endpoints and error handling
├── dto/           # API request and response types
├── entity/        # JPA entities
├── enums/         # Workflow statuses, decisions, and route types
├── repository/    # Spring Data persistence repositories
└── service/       # Workflow, audit, storage, SLA, and notification logic
```

`MemoService` is the principal workflow service. It coordinates status transitions, route advancement, ownership checks, documents, audit records, and notifications. Member and Board-chair decision endpoints record member decisions and apply chair-controlled outcomes.

## Security model

When `app.security.enabled=true`, all API endpoints require a valid bearer token except:

- `/api/readiness`
- `/actuator/**`
- `/swagger-ui/**` and `/swagger-ui.html`
- `/v3/api-docs/**`

Tokens are validated against Microsoft Entra signing keys, trusted issuer values, and the configured API audience. The application reads Entra `roles` claims and maps them to Spring `ROLE_*` authorities.

`MEMO_SECRETARIAT` grants administrative workflow access, including Legal decisions, route updates, configuration, visibility settings, notification history, and access to all memos. It does not grant committee or Board outcome authority: both the stage-decision and member-decision APIs require the assigned chairman to advance or close a stage.

## Workflow implementation

The API implements the following memo statuses:

```text
DRAFT
SECRETARIAT_REVIEW
AWAITING_ROUTE
PENDING_ROUTE_STEP
DEFERRED
RETURNED_TO_ORIGINATOR
BOARD_REVIEW
APPROVED
DECLINED
```

The normal flow is:

```text
Submission → Secretariat / Legal review → Ordered route steps → Optional Board review → Approved or declined
```

Key implementation rules:

- Legal may clear, approve, return, or defer a memo. Return and deferment require a comment.
- Route steps are ordered committee targets. A Board-escalation flag appends the configured Board as a terminal route stage, including for a direct-to-Board memo. Active and completed steps cannot be changed; Secretariat can update only future queued steps.
- A deferred route step needs a next meeting date. Secretariat resumes it when appropriate.
- A returned memo can be revised by its owner and then resubmitted for Legal review.
- A declined memo is terminal, but its owner or Secretariat may create a linked replacement memo.
- Committee and Board members can record individual decisions. Only the configured chairman advances, conditionally approves, approves, or declines the active committee or Board decision.
- Secretariat controls workflow-progress visibility. Secretariat and active committee or Board members can control raw-comment visibility; owners receive only refined Secretariat wording when raw comments are hidden.
- When a final committee step is approved, the Board terminal stage is activated when required; otherwise the backend closes the memo as approved.

See the [root README business rules](../README.md#business-rules) for the full rule reference.

## Local development

### Prerequisites

- Java 17
- Oracle database access
- Maven Wrapper support (`mvnw` is included)
- Microsoft Entra application registrations when authentication is enabled
- Microsoft Graph and SharePoint access when integrated document storage or directory search is enabled

### Configuration

The application defaults to the `dev` profile and port `9092`.

Configuration files:

- `src/main/resources/application.properties` — shared defaults
- `src/main/resources/application-dev.properties` — development profile
- `src/main/resources/application-prod.properties` — production profile

Provide environment-specific values through an IDE run configuration, shell environment, deployment environment, or approved secret manager. Do not commit credentials or client secrets.

```text
DB_URL=jdbc:oracle:thin:@<host>:<port>/<service>
DB_USERNAME=<database-user>
DB_PASSWORD=<database-password>

AZURE_ISSUER_URI=https://login.microsoftonline.com/<tenant-id>/v2.0
AZURE_JWK_SET_URI=https://login.microsoftonline.com/<tenant-id>/discovery/v2.0/keys
AZURE_API_CLIENT_ID=<api-client-id>

AZURE_TENANT_ID=<tenant-id>
AZURE_GRAPH_CLIENT_ID=<graph-client-id>
AZURE_GRAPH_CLIENT_SECRET=<graph-client-secret>

SHAREPOINT_DRIVE_ID=<document-library-drive-id>
SHAREPOINT_FOLDER=Memo Portal Dev

SMTP_HOST=<smtp-host>
SMTP_USERNAME=<smtp-user>
SMTP_PASSWORD=<smtp-password>
```

Useful optional values:

```text
SERVER_PORT=9092
DDL_AUTO=validate
APP_SECURITY_ENABLED=true
APP_DOCUMENTS_PROVIDER=sharepoint
APP_NOTIFICATIONS_ENABLED=true
APP_SLA_DAYS=5
```

### Run the API

macOS and Linux:

```bash
./mvnw spring-boot:run
```

Windows:

```bat
mvnw.cmd spring-boot:run
```

Open Swagger UI at:

```text
http://localhost:9092/swagger-ui.html
```

## API overview

All application endpoints are under `/api`.

| Area | Endpoint group |
| --- | --- |
| Session | `/api/session` |
| Memos, routes, Legal, decisions, documents | `/api/memos/**` |
| Comments and annotations | `/api/memos/{reference}/comments`, `/api/memos/{reference}/annotations` |
| Final documents | `/api/memos/{reference}/final-document` |
| Configuration | `/api/config/**` |
| Dependency readiness | `/api/readiness` |

Use Swagger UI for endpoint contracts, request validation, and response schemas.

## Tests

Run the test suite:

```bash
./mvnw test
```

Build the deployable JAR:

```bash
./mvnw clean package
```

The test suite covers workflow access and transitions, calendar-day SLA calculations, security configuration, audit events, and notifications.

## Build pipeline

`azure-pipelines.yml` builds the backend with Java 17 and Maven, then publishes the `backend/target` directory as the `memo-backend` pipeline artifact.

## Operational and security notes

- Use `ddl-auto=validate` outside ephemeral test environments to detect schema drift without changing production data.
- Flyway applies schema migrations on startup, before Hibernate validates the schema. Scripts live in `db/migration/oracle` and `db/migration/sqlserver`; keep the two folders in step (a test checks that their versions match).
- Every script checks whether its change already exists before applying it, so schemas upgraded by hand before Flyway are safe: they are baselined at version 0 and each script skips what is already there. Write new scripts the same way.
- Flyway records applied scripts in `memo_flyway_schema_history`. The database user needs permission to create and alter tables, indexes and sequences.
- The local PostgreSQL profile and tests let Hibernate create the schema and do not run Flyway.
- On startup, the API creates the memo reference sequence if needed and advances it past existing memo reference numbers. The database user needs permission to create the sequence on first deployment.
- Keep database, Entra, Graph, SharePoint, and SMTP secrets out of source control.
- Use least-privilege Microsoft Graph permissions and verify SharePoint library access for the application identity.
- The readiness endpoint can check database, Entra, and optionally SharePoint dependencies without exposing credentials.
- Document uploads accept PDFs only, with a 25 MB file limit and 30 MB request limit.
