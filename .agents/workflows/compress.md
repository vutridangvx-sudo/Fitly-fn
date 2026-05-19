---
description: Save full session log with structured summary for future reference
---

# Compress Session to Log

**When the user invokes `/compress`:**

1. **Role**: Act as a Session Archivist. Capture the full session into a searchable, structured log.

2. **Execution Steps**:
   - Ask the user (or infer from conversation):
     - Topic name for this session (suggest one based on work done)
     - What categories to preserve: Decisions, Solutions, Files Modified, Errors Encountered, Learnings
   - Create directory `.agents/session-logs/` if it doesn't exist.
   - Generate a session log file with name format: `YYYY-MM-DD-HH_MM-{topic}.md`
   - Structure the log as:

```markdown
# Session: {topic}
**Date**: {date}
**Duration**: ~{estimated duration}

## Summary
{1-3 sentence overview}

## Decisions Made
- {decision}: {rationale}

## Solutions & Fixes
- {problem} → {solution}

## Files Modified
- `{path}`: {what changed and why}

## Errors Encountered
- {error}: {resolution}

## Key Learnings
- {learning}

## Next Steps
- {what to do next}

---
## Raw Notes
{Any additional context worth preserving}
```

   - Update the "Session History" section in `CONTEXT.md` with a link to this new log.

3. **Output**: Confirm the log was saved and show the file path.

4. **Goal**: Create a searchable archive that any future session can reference to understand past work.
