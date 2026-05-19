---
description: Preserve key learnings and decisions to CONTEXT.md
---

# Preserve Session Context

**When the user invokes `/preserve`:**

1. **Role**: Act as a Knowledge Curator. Extract and preserve the most valuable information from this session.

2. **Execution Steps**:
   - Review the current conversation for:
     - Key architectural/technical decisions (with rationale)
     - Solutions to problems encountered
     - Patterns discovered or established
     - Files modified and why
   - Read the current `CONTEXT.md` file.
   - Update `CONTEXT.md` with new information, keeping it under 200 lines:
     - Update "Current Status" section
     - Add new entries to "Recent Decisions" (keep last 10)
     - Update "Next Steps" based on what was accomplished
     - Update "Known Issues" if any were found or resolved
   - If `CONTEXT.md` exceeds 200 lines, move older decisions to `.agents/session-logs/archive/decisions-archive.md`.

3. **Output**: Show the user what was preserved (diff or summary).

4. **Goal**: Ensure the next session can pick up exactly where this one left off without re-explaining context.
