---
name: Task issue
about: Create a task issue using the standard repository structure
title: '[P1][TASK] '
---

# [P1][TASK] <short task title>

## 1. Business/Technical Context

<Describe why this task is needed, including business and technical background. Reference related issues with #number.>

## 2. Goal

<Describe the expected outcome in one or two concise paragraphs.>

## 3. Scope

### In scope

- <What must be implemented>
- <What must be implemented>

### Out of scope

- <What is explicitly excluded>
- <What is explicitly excluded>

## 4. Acceptance Criteria (AC)

- [ ] <Measurable result 1>
- [ ] <Measurable result 2>
- [ ] <Measurable result 3>

## 5. Technical Requirements

- <Required technical constraints or architectural decisions>
- <Dependencies on other tasks/issues, if any>

## 6. Tests

- <Unit test scenarios>
- <Integration/API test scenarios>
- <Edge cases and concurrency/error scenarios>

## 7. Branch naming

Use a prefix matching the change type:

- `feature/<short-kebab-case-name>` for new functionality
- `fix/<short-kebab-case-name>` for bug fixes
- `docs/<short-kebab-case-name>` for documentation-only changes
- `refactor/<short-kebab-case-name>` for refactoring
- `chore/<short-kebab-case-name>` for maintenance/technical chores

## 8. Implementation Checklist

- [ ] <Design/contract alignment (if needed)>
- [ ] <Core implementation>
- [ ] <Tests>
- [ ] <Documentation>

## 9. Suggested commits (optional)

- `feat(scope): <commit summary>`
- `test(scope): <commit summary>`
- `docs(scope): <commit summary>`
