# Fitly Virtual Try-On plugin

A ChatGPT/Codex plugin that turns Fitly's virtual try-on rules into a reusable image-editing skill.

## Installation status

The repository contains valid skill and plugin packages, but Fitly is not yet published in the universal Plugins Directory. Downloading or attaching a ZIP to a normal ChatGPT conversation does not install the skill. A refresh alone will not make `fitly-try-on` appear until the plugin has been installed from a marketplace or published to a workspace/public directory.

## Packages

Distribution artifacts are committed under `dist/`:

- [fitly-try-on-skill.zip](dist/fitly-try-on-skill.zip) — standalone skill for supported desktop/Codex authoring workflows.
- [fitly-virtual-try-on-plugin.zip](dist/fitly-virtual-try-on-plugin.zip) — portable plugin package containing the skill.

These are distribution artifacts, not direct mobile installers. Read [UPLOAD_TO_CHATGPT.md](UPLOAD_TO_CHATGPT.md) for the supported paths.

## Install for local testing

This branch includes a repo marketplace at `.agents/plugins/marketplace.json`.

```bash
codex plugin marketplace add dangvu008/Fitly-fn \
  --ref codex/fitly-chatgpt-plugin-mvp

codex plugin add fitly-virtual-try-on@fitly
```

Restart the ChatGPT desktop app, install or enable the plugin from the Fitly marketplace source, and test it in a new chat. If the repository is private, the local Git environment must already have GitHub access.

## Mobile

Standalone local skills cannot be installed directly in ChatGPT mobile. To expose this skill on mobile, first install and publish the plugin to a ChatGPT workspace, or submit it to the universal Plugins Directory. Then start a new mobile chat and select `Fitly Virtual Try-On`.

For immediate testing without installation, use the prompt-based workflow in [mobile-gpt/SETUP.md](mobile-gpt/SETUP.md).

## What this MVP does

- Accepts a person photo and one or more garment references.
- Uses ChatGPT image editing to create a photorealistic try-on.
- Preserves identity, age, body geometry, pose, camera, and background.
- Preserves garment color, material, pattern, cut, silhouette, logos, and layer order.
- Resolves ambiguous outfit-slot conflicts with one focused question.
- Inspects the result and permits at most one corrective pass.

This version is stateless. It does not connect to the Fitly account, wardrobe, gem balance, Supabase database, or payment system.

## Try it

Attach one clear person photo and one or more clear garment photos, then ask:

`Try these clothes on my photo. Keep my identity and change only the clothing.`

## Production follow-up

A production integration with Fitly accounts, wardrobe, and gems should expose a remote streamable-HTTP MCP server at a stable HTTPS `/mcp` endpoint, authenticate each user through OAuth 2.1, and call the existing `process-tryon` Edge Function. Do not use a shared service JWT for public users.

## Validation

```bash
python3 /root/.codex/skills/.system/skill-creator/scripts/quick_validate.py \
  skills/fitly-try-on

python3 /root/.codex/skills/.system/plugin-creator/scripts/validate_plugin.py .
```

Both validators pass for this package.
