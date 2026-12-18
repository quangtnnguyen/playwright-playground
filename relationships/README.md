# Product relationships

> Generated from `relationships/map.ts`; run `npm run relationships:doc` to update.

## Relationships

| ID | Caller | Callee | Purpose | Interface | Status | Environments | Flows |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 | contracts-routing.api | uap-standard-proxy.proxy-runtime | Route contract cancellation operations to the provider | REST search, quote, and cancel | active | local | cr-cancellation |
| R2 | uap-standard-proxy.proxy-runtime | transformer.api | Transform provider requests and responses | REST evaluate | active | local | cr-cancellation |
| R3a | uap-standard-proxy.config-ui | uap-standard-proxy.config-api | Manage proxy configuration | REST configuration API | active | - | - |
| R3b | uap-standard-proxy.config-ui | transformer.api | Manage transformer configuration | REST Transformer API | active | - | - |
| R4 | uap-standard-proxy.proxy-runtime | external:tmis-provider | Call the TMIS provider | HTTPS REST token, search, quote, and cancel | active | local | cr-cancellation |
| R5 | express-recoveries.api | contracts-routing.api | Submit cancellation requests | REST cancellation | planned | local | - |

## Flows

### cr-cancellation: Contracts Routing cancellation via TMIS

- contracts-routing.api -> uap-standard-proxy.proxy-runtime: search, quote, cancel; observed through Contracts Routing response and logs.
- uap-standard-proxy.proxy-runtime -> transformer.api: evaluate; observed through transformed response and error details.
- uap-standard-proxy.proxy-runtime -> external:tmis-provider: token, search, quote, cancel; observed through simulator request journal.

Prerequisites: P1, P2, P3, P4, P5, P6.
Case prerequisites (checked only by the cases that need them): P7, P8, P9.

## Prerequisites per environment

### local

| ID | Prerequisite | Owner | Check | Seed action | Surfaces |
| --- | --- | --- | --- | --- | --- |
| P1 | Contracts Routing TMIS provider, lender, and link | cr-migrations | P1 | manual | contracts-routing.api |
| P2 | UAP integrator for the Contracts Routing client | this repository | P2 | create | uap-standard-proxy.config-api |
| P3 | TMIS provider, endpoints, transformers, and mappers | uap-migrations and TMIS onboarding | P3 | manual | uap-standard-proxy.config-api, transformer.api |
| P4 | TMIS endpoint and authentication origins point to the simulator | this repository | P4 | repoint | uap-standard-proxy.config-api |
| P5 | Simulator is healthy and has default mappings | this repository | P5 | manual | - |
| P6 | Contracts Routing runs in flow mode | .env.docker | P6 | manual | contracts-routing.api |
| P7 | Mazda provider 14439473524072747789 and its link to lender 28894464156139754 (T002 cases) | cr-migrations | P7 | manual | contracts-routing.api |
| P8 | TMISFAULT provider, endpoints, and integrator permission; token URL on the simulator fault listener; local stack hooks active (hook cases) | uap-migrations and fis-local docker_server.py | P8 | manual | uap-standard-proxy.config-api, contracts-routing.api |
| P9 | Effective search timeout above 15 s and quote timeout above 11 s (time-budget cases) | fis-local compose | P9 | manual | contracts-routing.api |

