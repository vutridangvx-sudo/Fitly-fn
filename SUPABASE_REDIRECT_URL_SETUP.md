# Supabase Redirect URL Setup

This extension uses `chrome.identity.launchWebAuthFlow()` for Google OAuth.
Chrome only completes that flow when Supabase redirects back to this format:

```text
https://<extension-id>.chromiumapp.org/
```

If Supabase has not allowlisted that exact URL, Google login fails with:

```text
Authorization page could not be loaded
```

or the UI toast:

```text
Khong the mo trang dang nhap Google...
```

## 1. Get the current redirect URL

Open the extension background/service worker console and run:

```js
console.log('Extension ID:', chrome.runtime.id);
console.log('Redirect URL:', chrome.identity.getRedirectURL());
```

Example:

```text
Extension ID: icgfeehjaijodkckhloogpnckaepfbap
Redirect URL: https://icgfeehjaijodkckhloogpnckaepfbap.chromiumapp.org/
```

## 2. Add the redirect URL to Supabase

In Supabase Dashboard:

1. Open `Authentication`
2. Open `URL Configuration`
3. Add the exact redirect URL from step 1 to `Redirect URLs`

Recommended entries:

```text
https://<extension-id>.chromiumapp.org/
https://<extension-id>.chromiumapp.org/**
```

## 3. Verify Google provider setup

In Supabase Dashboard:

1. Open `Authentication`
2. Open `Providers`
3. Ensure `Google` is enabled
4. Confirm the Google client ID and secret are valid

In Google Cloud Console, the OAuth client should still allow the Supabase callback:

```text
https://<your-project-ref>.supabase.co/auth/v1/callback
```

You do not send Google directly to `chromiumapp.org`; Google returns to Supabase first, and Supabase then redirects back to the extension.

## 4. Keep the extension ID stable during local development

If you load the extension unpacked without a fixed `manifest.key`, Chrome can give you a different extension ID in another profile or environment. That changes the redirect URL and breaks the allowlist again.

Use the helper script:

```bash
./generate_extension_key.sh
```

Then:

1. Generate `key.pem`
2. Copy the printed public key into `manifest.json` as `"key": "..."`
3. Reload the unpacked extension
4. Re-check `chrome.runtime.id`
5. Add the new redirect URL to Supabase if the ID changed

`key.pem` must stay private and is already ignored by `.gitignore`.

## 5. Quick checklist

- `chrome.identity.getRedirectURL()` matches a URL in Supabase `Redirect URLs`
- Google provider is enabled in Supabase
- Google OAuth client points to `https://<project-ref>.supabase.co/auth/v1/callback`
- The unpacked extension uses a stable `manifest.key` if you need a stable ID

## 6. After changing config

1. Reload the extension in `chrome://extensions`
2. Retry `Dang nhap voi Google`
3. If it still fails, compare the exact runtime redirect URL again; one-character mismatches are enough to break OAuth
