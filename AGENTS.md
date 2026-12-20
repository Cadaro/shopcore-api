# Agent execution rules for this repository

These rules are mandatory for automated code agents working in this repository.

## 1) Issue-first workflow and branch creation

1. Read the full issue before making any change.
2. Read branch name from issue section **"Branch naming"**.
3. Create branch with the exact branch name from the issue, including prefix and slash (for example: `feature/admin-order-management`).
4. Do not remove, change, or shorten the prefix.
5. After branch creation, verify current branch name is an exact match.
6. If branch name is unclear or any step fails, stop and ask before coding.
7. Agent-generated fallback names are forbidden. Never continue work on a branch that does not exactly match the issue-defined name.
8. If an app-managed rename strips prefix (for example creates `delivery-options-catalog` instead of `feature/delivery-options-catalog`), treat it as a hard block and request correction through an authorized mechanism before any file edits.

## 2) Testing requirements

1. Run tests in Docker with Redis and MySQL using `.env.test` prepared from `.env.test.example`.
2. If tests cannot be run, report:
   - exact command attempted,
   - exact failure reason,
   - what is required to run tests successfully.
3. Before finishing work, run the full test suite for the repository. Do not run only newly added or modified tests.
4. Before opening a PR, run the required validation set and report real results:
   - tests/coverage using local workflow (`npm test` and `npm run test:coverage`) or CI-mode commands (`npm run test:ci` and `npm run test:coverage:ci`) with test services running,
   - `npm run lint`,
   - `npm run typecheck`,
   - `npm run format:check`,
   - `npm run build`.

## 3) PR safety

1. Never include sensitive data in PR title, PR description, comments, commits, logs, or attachments, even if it is fake.
2. Do not include `.env.test.example` in PR changes unless the issue explicitly requires editing that file.
3. Pull request description structure must follow `.github/pull_request_template.md`.

## 4) Architecture and code conventions

1. Prefer `enum` over union types for reusable domain constants.
2. Place abstract classes in `types/contracts` (not in `types` root).
3. Keep admin endpoints and customer endpoints separated into dedicated route/controller/service paths.
4. If admin and customer services implement similar business logic, create a shared base service and let both admin and customer services inherit from it.
5. Method overriding after inheritance is allowed when admin/customer behavior must differ; keep common logic in the base service and override only the domain-specific part.
6. If introducing `extends` and `override` is unnecessary or adds complexity, keep separate admin and customer logic instead of forcing shared abstractions.
7. In controllers, do not inline awaited service calls directly inside `return response.*(...)`. First assign result to a local variable, then return the response with that variable.
   - Preferred:
     - `const someData = await this.someService.fetchSomeData(param1, param2)`
     - `return response.ok(someData)`
8. Service return contracts:
   - Service methods must declare explicit DTO return types (for example: `async someFunction(param1, param2): Promise<ReturnedDto>`).
   - Returning entity DTOs from service methods is forbidden when endpoint/service contract requires a dedicated response DTO.
9. DTO mapping rules:
   - For rich entities or responses with many fields, map to dedicated response DTOs using dedicated mappers.
   - For minimal responses (about 2-3 fields), inline mapping in service is acceptable and a dedicated mapper is optional.
10. Routing architecture discipline:

- Every new endpoint in `routes.ts` must follow the repository routing structure, naming, and module boundaries.
- Validate that route/controller/service wiring is correct (method, path, middleware, controller action) before closing the task.

11. Domain-service boundaries:

- Do not mix separate business processes in one service when they are distinct domains.
- Example: order payment processing and refund processing are separate concerns and must be implemented in separate services/flows.

12. Controller and routing naming conventions:

- Use `index` for listing/reading collection resources.
- Use `store` for creating/saving new resources.
- Use `show` for reading a single resource by dedicated identifier parameter.
- Other method names are allowed only for strict business actions (for example: `cancel` for order cancellation).
- Names like `adminIndex`, `adminStore`, and similar prefixed variants are forbidden in controllers and routing.

## 5) Post-change review requirements

1. After implementing code changes and running tests, run a subagent code review.
2. The review must check consistency with existing repository implementation and programming patterns.
3. Subagent review is not sufficient by itself. Perform a manual architecture review focused on:
   - routing consistency,
   - admin/customer separation,
   - service/domain boundaries,
   - DTO contract and mapper usage.
4. If subagent review misses pattern violations found manually, manual findings are authoritative and must be fixed before completion.

## 6) Follow-up issue handling

1. If, during task implementation, you identify code that needs a fix or improvement outside the current issue scope, create a new follow-up issue.
2. Add a relation comment in the new issue using one of these formats:
   - `After #<current-issue-number>`
   - `Before #<current-issue-number>`
3. Treat the newly created issue as a follow-up to the currently executed task.
4. Do not implement out-of-scope work in the current issue. Capture it only as follow-up work.

## 7) Pre-implementation planning artifact

1. Before starting implementation work, create an implementation plan.
2. Attach the plan to the current issue as an artifact (for example: a platform-generated issue attachment, file, or plan link visible in the issue context).
3. If attaching an artifact is not possible, post the plan as an issue comment that starts with `### Implementation plan`.
4. Obtain explicit user approval of the plan (in chat or on the issue) before starting implementation.
5. Use the approved plan as the execution baseline for the task.
