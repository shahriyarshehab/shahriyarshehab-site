# Admin setup

The public site is hosted on GitHub Pages. The admin editor uses a Cloudflare Worker to verify a username and password and to write posts to this repository. Do not put credentials in this repository or share them in chat.

## Deploy the admin API

From the repository root, sign in to your Cloudflare account and deploy the Worker:

```powershell
npx wrangler@latest login
npx wrangler@latest deploy
```

In the Cloudflare dashboard, create a fine-grained GitHub token restricted to `shahriyarshehab/shahriyarshehab-site` with **Contents: read and write** permission. Then add these Worker secrets. Wrangler prompts for each value:

```powershell
npx wrangler@latest secret put ADMIN_USERNAME
npx wrangler@latest secret put ADMIN_PASSWORD
npx wrangler@latest secret put SESSION_SECRET
npx wrangler@latest secret put GITHUB_TOKEN
```

Use a unique password with at least 16 characters. Generate a separate random session secret of at least 32 characters. Keep both, along with the GitHub token, in Cloudflare secrets only.

## Connect the admin page

The Worker deploy output includes its `workers.dev` URL. Set that URL in `admin/settings.js`:

```js
window.ADMIN_API_URL = "https://shahriyar-vlog-admin.YOUR-SUBDOMAIN.workers.dev";
```

Replace the example URL with the actual Worker URL, commit, and push the change. GitHub Pages will deploy the updated admin page. Sign in at `/admin/`; posts saved there are committed to `content/posts.json` and published by the Pages workflow. Cover photos uploaded from the editor are validated and saved under `assets/uploads/` (up to 5 MB per image); choose an uploaded photo, then save the post to publish it.
