---
description: Restore context from CONTEXT.md and recent session logs
---

# Resume Session Context

**When the user invokes `/resume` (optionally with a topic keyword):**

1. **Role**: Act as a Context Restorer. Load all relevant context so work can continue seamlessly.

2. **Execution Steps**:
   - Read `CONTEXT.md` to understand current project state.
   - List files in `.agents/session-logs/` directory.
   - If a topic keyword was provided:
     - Search session log filenames and contents for the keyword.
     - Load matching session summaries (everything above "Raw Notes").
   - If no keyword:
     - Load the 3 most recent session log summaries.
   - Present a formatted context restoration:

```
══════════════════════════════════════════════
 RESUMING: {project name}
══════════════════════════════════════════════

CURRENT STATUS:
{from CONTEXT.md}

RECENT DECISIONS:
{from CONTEXT.md}

MOST RECENT SESSION: {date} - {topic}
{summary from latest log}

NEXT STEPS:
{from CONTEXT.md}

KNOWN ISSUES:
{from CONTEXT.md}
══════════════════════════════════════════════
```

3. **Output**: The formatted context block above, ready to continue work.

4. **Goal**: Eliminate the need to re-explain project context at the start of every session.
