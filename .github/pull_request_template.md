<!--
Set the PR TITLE in the GitHub title field, not in this PR description body.

Use this exact title format: <prefix>: <change summary>

Derive <prefix> from the branch name (part before "/"):
- feature/*  -> feat
- fix/*      -> fix
- docs/*     -> docs
- refactor/* -> feat
- chore/*    -> chore
- test/*     -> test

Rules:
- Do not use [TASK], [P1], or similar tags in the title.
- Keep <change summary> short, specific, and action-oriented.
- Example: refactor/admin-role-assignment-route -> feat: move role assignment endpoint into admin route group
-->

## Description

<!-- Briefly describe the change and why it is needed. -->

## Related issue

Closes #

## Tests

<!-- Fill in the required checks below with actual results from this PR. -->

- `npm run test:ci` - {number of tests} tests passed.
- `npm run test:coverage:ci` - {number of tests} tests passed; coverage thresholds passed ({percentage of tests statements}, {percentage of tests branches}, {percentage of tests functions}, {percentage of tests lines}).
- `npm run lint` - passed.
- `npm run typecheck` - passed.
- `npm run format:check` - passed.
- `npm run build` - passed.

## Breaking changes

<!-- Describe any backward-incompatible changes, or write "None". -->

## Checklist

- [ ] PR title follows `<prefix>: <change summary>` and the branch-prefix mapping above.
- [ ] This change addresses the scope of the related issue.
- [ ] I added or updated tests appropriate for the change.
- [ ] I ran the required tests and quality checks.
- [ ] I updated the documentation if needed.
- [ ] I reviewed the impact on backward compatibility.
