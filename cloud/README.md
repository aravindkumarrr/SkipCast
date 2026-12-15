# Host SkipCast on Cloudflare Free

This hosted build serves SkipCast over HTTPS from a `workers.dev` address. D1 stores your settings, queue, history, transcript pastes, and segment edits. You can sign in with a private password on the existing Workers Free plan. Once deployed, it works independently of your computer.

The hosted build supports YouTube embeds, SponsorBlock, and a browser scan of manually pasted transcripts. YouTube can restrict individual embeds. Automatic caption retrieval and Groq analysis are available in the desktop build. The cloud database starts fresh, and playback and history stay available when a particular video has no SponsorBlock markers. No paid Cloudflare plan, purchased domain, or API key is required for the hosted features. Cloudflare Free quotas apply. [Workers and D1 pricing](https://developers.cloudflare.com/workers/platform/pricing/)

## 1. Build and deploy

Use Node.js **22.18 or later**. In the repository root, run:

```sh
npm ci --prefix frontend
npm ci --prefix cloud
cd cloud
npm run build
npx wrangler login --scopes account:read user:read workers:write workers_scripts:write d1:write
npx wrangler d1 create skipcast --update-config=false
```

Sign in to the Cloudflare account on the Free plan. Copy the D1 database ID printed by the last command, replace `YOUR_D1_ID` below with it, then run:

```sh
node scripts/configure.mjs YOUR_D1_ID
npx wrangler d1 migrations apply skipcast --remote --config wrangler.local.jsonc
npx wrangler deploy --config wrangler.local.jsonc
```

The setup script writes the database ID into an ignored config file for this checkout. Wrangler prints the hosted address. At first, this address returns **403 Access denied** until you configure sign-in. The Worker checks authentication on pages, assets, and API requests.

## 2. Set a private password

Generate a high-entropy password and its SHA-256 hash in a private terminal:

```sh
node -e "const c=require('node:crypto'); const p=c.randomBytes(24).toString('base64url'); console.log('Password',p); console.log('Hash',c.createHash('sha256').update(p).digest('hex'))"
npx wrangler secret put SKIPCAST_PASSWORD_SHA256 --config wrangler.local.jsonc
```

Enter **only the hash** at Wrangler's secret prompt. Save the password in your password manager. Open the hosted address in Safari and sign in at the browser prompt with username `skipcast` and the generated password. The password prompt uses HTTPS. You can rotate the password by repeating these two commands with newly generated values. This setup uses Workers Free and skips the Zero Trust checkout.

In a private browsing tab, verify that the site and `/api/history` prompt for credentials. Then sign in, play an embeddable YouTube video, save a queue item, and refresh to check that it persists.

## Optional email sign-in with Cloudflare Access

Use this route if you already have Zero Trust activated or want to use Cloudflare's separate Zero Trust onboarding. Cloudflare may ask for a payment method even when you select Free.

1. Enable **Zero Trust Free** in Cloudflare if your account has never used it.
2. Open **Workers & Pages → skipcast → Access → Protect this Worker behind Access**. Choose production and previews, and use an **Allow** policy for your exact email address.
3. In the Zero Trust dashboard, find your **team domain** (for example, `your-team.cloudflareaccess.com`). Open **Access controls → Applications**, edit the new application, and copy its **Application Audience (AUD) Tag** from **Additional settings**.
4. Run the following commands in `cloud/`. Wrangler prompts for each value. The team domain is a hostname without `https://`. Enter the exact email address you allowed in Cloudflare Access.

```sh
npx wrangler secret put ACCESS_TEAM_DOMAIN --config wrangler.local.jsonc
npx wrangler secret put ACCESS_AUD --config wrangler.local.jsonc
npx wrangler secret put ACCESS_OWNER_EMAIL --config wrangler.local.jsonc
```

Open your `workers.dev` address in Safari on the iPhone and sign in. Once email sign-in works, remove `SKIPCAST_PASSWORD_SHA256` with `wrangler secret delete` if you want to use email sign-in exclusively. [Worker Access setup](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [How to find the AUD tag](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/#get-your-aud-tag)

If you already use the YouTube Data API and want description and duration metadata, store its key with `npx wrangler secret put YOUTUBE_API_KEY --config wrangler.local.jsonc`. Public metadata works without that secret.

## Update from GitHub

For automatic deploys, connect this repository under **Workers & Pages → skipcast → Settings → Builds** after the first deploy. Set these values:

| Field | Value |
| --- | --- |
| Production branch | The branch containing the cloud deployment files |
| Root directory | `cloud` |
| Build command | `npm ci --prefix ../frontend && npm ci && npm run build` |
| Deploy command | `npm run deploy:git` |
| Build environment variable | `SKIPCAST_D1_ID`, set to your D1 database ID |

Keep the Worker name `skipcast` to match the Wrangler configuration. The Access values belong in the deployed Worker's secrets. Apply any future D1 migrations before deploying code that needs them. [Workers Builds setup](https://developers.cloudflare.com/workers/ci-cd/builds/)

## Verify locally

From `cloud/`, after installing both packages:

```sh
npm run check
npm test
npm run build
npx wrangler d1 migrations apply skipcast --local
npm run dev
```

Open `http://127.0.0.1:8787`. This command enables a loopback-only test identity for local development. A deployed Worker requires either the private password or a signed Access token for the configured application and owner.
