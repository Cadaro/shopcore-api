# Agent execution rules for this repository

These rules are mandatory for automated code agents working in this repository.

## 1) Issue-first workflow and branch creation

1. Read the full issue before making any change and extract the exact branch name from the **"Branch naming"** section.
2. Create and checkout the branch via terminal using the exact name from the issue, keeping the prefix and slash (for example: `feature/admin-order-management`):
   `git checkout -b <exact-branch-name>`
3. Verify `git branch --show-current` matches the issue-defined name exactly. Agent-generated fallback names or stripped prefixes are forbidden.
4. If the branch name is missing, unclear, or branch creation fails, stop and ask before editing any files.
5. Present a concise implementation plan in chat and wait for explicit user approval before starting implementation. (Do not create GitHub issue attachments or comments unless explicitly asked).
6. Do not implement out-of-scope fixes during the task; list any discovered issues briefly under an "Out of scope / Follow-up suggestions" section in the final PR description.

## 2) Testing and validation commands

1. Prepare `.env.test` (if missing) and start test Docker services once (leave containers running between runs; do not run `test:stop` or `test:clean`):
   `cp -n .env.test.example .env.test && npm run test:services`
2. During development, run only targeted Japa test files relevant to your changes (never use `test:watch`):
   `npm run test:ci -- --files="tests/<path-to-test>.spec.ts"`
3. Before opening a PR, run the full validation suite once and report real results (leave `test:coverage` to CI):
   `npm run lint && npm run format:check && npm run typecheck && npm run build && npm run test:ci`
4. If tests or services fail to start, stop and report the exact command attempted, exact error output, and missing prerequisites.

## 3) Architecture and code conventions

Reference implementations (follow their exact file naming, structure, typing, and admin/customer split):

- Customer flow: `app/services/order_service.ts`
- Admin flow: `app/services/admin_order_service.ts`

1. **Imports:** Always use Node subpath imports (`#controllers/*`, `#services/*`, `#mappers/*`, `#types/*`, `#validators/*`, `#models/*`, `#common/*`) instead of deep relative paths (`../../`).
2. **Constants & Contracts:** Prefer `enum` over union types for reusable domain constants. Place abstract classes in `app/types/contracts` (not in `app/types` root).
3. **Admin vs Customer Separation:** Keep admin and customer endpoints in dedicated route, controller, and service paths.
4. **Service Inheritance:** When admin and customer services share business logic, extract common logic into a shared base service (`extends`/`override` for domain-specific differences). If inheritance adds unnecessary complexity, keep services separate.
5. **Domain Boundaries:** Keep distinct business processes in separate services (for example, payment processing and refund processing must not be mixed in one service).
6. **Controller Rules:**
   - Never inline `await` calls inside `return response.*(...)`. Assign the result to a local variable first (type is inferred from the service contract), then return it:
     ```ts
     const createdOrder = await this.orderService.createOrder(payload, userId);
     return response.created(createdOrder);
     ```
   - Use standard REST action names (`index` for lists, `store` for creation, `show` for single resource by ID) or strict business action verbs (for example: `cancel`). Prefixed method names like `adminIndex` or `adminStore` are forbidden.
7. **Service Return Contracts & DTOs:**
   - Write strongly typed service methods with explicit parameter and return type annotations (avoid `any`):
     ```ts
     async createOrder(orderCreate: OrderCreateRequestDto, userId: string): Promise<OrderCreatedDto> {
       // implementation
     }
     ```
   - Never return raw Lucid models or entity DTOs when an endpoint contract requires a response DTO.
   - Use dedicated mappers (`#mappers/*`) for rich entities or multi-field responses. Inline mapping inside services is acceptable only for minimal responses (2–3 fields).
8. **Routing Discipline:** Follow existing `start/routes.ts` structure, naming, middleware, and module boundaries.

## 4) Self-review and PR safety

1. Before running final validation, inspect `git diff` against Section 3 (routing wiring, admin/customer separation, domain service boundaries, explicit typing, DTO contracts and mappers).
2. Follow `.github/pull_request_template.md` for the PR description.
3. Never commit `.env.test.example` (unless explicitly required by the issue) and never include secrets, tokens, or sensitive data—even fake/mock ones—in commits, logs, PR titles, or descriptions.
