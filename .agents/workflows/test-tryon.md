---
description: Run automated try-on tests on item, outfit, and model images, evaluate with AI Judge, and improve prompts.
---
# Virtual Try-On Regression & Evaluation Workflow

This workflow executes and evaluates virtual try-on test suites using the project's visual test runner and the Gemini-powered AI Judge to identify visual bugs and optimize prompts.

**When the user invokes `/test-tryon`:**

1. **Prerequisites & Setup**:
   - Ensure `GEMINI_API_KEY` is set in the environment.
   - Ensure `TEST_EMAIL` and `TEST_PASSWORD` (or `TEST_USER_JWT`) are configured for authentication against the Supabase Edge Functions.

2. **Step 1: Execute Test Suites**:
   - Run the visual try-on runner for the selected suite or all suites.
   - Command: `TEST_EMAIL=xxx TEST_PASSWORD=xxx node tests/tryon_runner.mjs [--suite <suite_name>] [--delay 15000]`
   - Verify that results are downloaded and saved to `tests/visual_results/`.

3. **Step 2: Run AI Judge Evaluation**:
   - Run the AI evaluation script to score results and diagnose prompt issues.
   - Command: `GEMINI_API_KEY=xxx node tests/tryon_ai_judge.mjs [--suite <suite_name>]`
   - Review the final console output.

4. **Step 3: Analyze Reports & Optimize**:
   - Inspect the generated markdown report: `tests/visual_results/ai_judge_report.md`.
   - Identify test cases marked as **FAIL** or **REVIEW** (especially those with low identity preservation or garment mismatch).
   - Read the specific prompt suggestions generated for these failed cases.
   - Modify the corresponding prompt templates in `supabase/functions/lib/prompt_engine/prompts/` (e.g., `base.ts`, `item_modules.ts`, `styling_modules.ts`, or `style_modules.ts`) to fix the issues.
   - Re-run the tests for the failed cases using the `--filter` option to verify the improvements.
