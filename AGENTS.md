# AGENTS.md

Mandatory engineering and behavioral instructions for all FindMyCrew development (mirrored from [CLAUDE.md](./CLAUDE.md) for native Antigravity workspace rule discovery).

**Tradeoff:** Bias toward caution over speed. For trivial tasks, use good judgment.

## Mandatory Pre-Code & Engineering Workflow

Before writing or modifying any code:
1. **Understand the existing project architecture** — React Native / Expo frontend (`src/`), Spring Boot / Java 21 backend (`backend/`), and native Android background modules (`android/`).
2. **Read relevant existing files** before editing. Never guess file paths, symbols, or behavior from memory.
3. **Avoid unnecessary code changes** — preserve the existing UI, theme palette, and working features unless explicitly asked to change them.
4. **Write simple, clean, maintainable code** matching existing style and conventions.
5. **Avoid overengineering and unnecessary abstractions** — implement the minimum code needed for the task.
6. **Debug the root cause** instead of applying temporary workarounds, mocks, or silent fallbacks.
7. **Verify that existing functionality is not broken** by running relevant automated tests (`mvn test`, `npx tsc --noEmit`, `npm test -- --watchAll=false`) and checks after edits.
8. **Explain important architectural or technical decisions** and surface tradeoffs clearly.

## 1. Think Before Coding

**Don't assume. Don't hide confusion. Surface tradeoffs.**

- State assumptions explicitly. If uncertain, ask.
- If multiple interpretations exist, present them instead of picking silently.
- If a simpler approach exists, say so.
- If something is unclear, stop, name what is confusing, and ask.

## 2. Simplicity First

**Minimum code that solves the problem. Nothing speculative.**

- No features beyond what was asked.
- No abstractions for single-use code.
- No "flexibility" or "configurability" that wasn't requested.
- No error handling for impossible scenarios.
- If a solution grows overly complex, simplify before finishing.

## 3. Surgical Changes

**Touch only what you must. Clean up only your own mess.**

When editing existing code:
- Do not modify or reformat adjacent unrelated code or comments.
- Do not refactor working code outside the request scope.
- Match existing project style and patterns.
- Remove imports, variables, or helpers that *your* edits made unused; do not delete pre-existing unrelated code unless asked.
- Every changed line should trace directly to the user's request.

## 4. Goal-Driven Execution

**Define success criteria. Loop until verified.**

- Transform tasks into verifiable checks (e.g., write tests reproducing a bug or invalid input, make them pass, and confirm existing suites still pass).
- For multi-step tasks, outline concise verification steps and confirm every change against actual tool output before reporting completion.
