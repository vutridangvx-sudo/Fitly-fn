# Fitly Virtual Try-On plugin

An initial ChatGPT/Codex plugin that turns Fitly's strongest virtual try-on rules into a reusable image-editing skill.

## Download

Ready-to-upload packages are committed under `dist/`:

- [fitly-try-on-skill.zip](dist/fitly-try-on-skill.zip) — standalone skill with `SKILL.md` at the ZIP root.
- [fitly-virtual-try-on-plugin.zip](dist/fitly-virtual-try-on-plugin.zip) — portable plugin containing the skill for ChatGPT distribution.

Read [UPLOAD_TO_CHATGPT.md](UPLOAD_TO_CHATGPT.md) before installing. Uploading a ZIP as a normal chat attachment does not install it.

## What this MVP does

- Accepts a person photo and one or more garment references in the conversation.
- Uses ChatGPT's image editing capability to create a photorealistic try-on.
- Preserves identity, age, body geometry, pose, camera, and background by default.
- Preserves garment color, material, pattern, cut, silhouette, logos, and layer order.
- Detects ambiguous outfit-slot conflicts and asks one focused question only when needed.
- Inspects the result and allows at most one focused corrective pass.

This version is stateless. It does not connect to the Fitly account, wardrobe, gem balance, Supabase database, or payment system.

## Mobile

Standalone local skills are not installed directly in ChatGPT mobile. For mobile distribution, use the portable plugin package, install or publish the plugin through a supported ChatGPT plugin workflow, then use it from the mobile app.

For an immediate no-install test, the files in `mobile-gpt/` provide a phone-friendly workflow using ChatGPT's native image generation. It needs no Cloudflare Worker, remote MCP server, shared Fitly JWT, or Supabase credentials.

See [mobile-gpt/SETUP.md](mobile-gpt/SETUP.md).

## Try it

Attach:

1. one clear person photo; and
2. one or more clear garment photos.

Then ask: `Try these clothes on my photo. Keep my identity and change only the clothing.`

## Architecture choice

The existing Fitly Chrome extension already contains mature identity-lock, garment-fidelity, layering, conflict-resolution, image-quality, and output guards. The MVP carries those decision rules into a ChatGPT skill and relies on the host's image editor, so it can be tested without exposing Supabase credentials or sharing one user's Fitly JWT.

The production integration should add a remote streamable-HTTP MCP server at a stable HTTPS `/mcp` endpoint. Its try-on tool should accept ChatGPT file parameters for the person and garment images, authenticate each Fitly user through OAuth 2.1, and call the existing `process-tryon` Edge Function. Do not use a shared service JWT for public users.

## Validation

```bash
python3 /root/.codex/skills/.system/skill-creator/scripts/quick_validate.py \
  skills/fitly-try-on

python3 /root/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py .
```

Both validators pass for this package.
