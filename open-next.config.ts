import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// The site is a single static page with no ISR or data cache, so no R2
// incremental cache (and no R2 bucket) is needed.
//
// Cloudflare's build runs `npm run build`, which has to make .open-next/worker.js for the
// deploy. OpenNext calls Next directly, or it would call `npm run build` again and never end.
export default { ...defineCloudflareConfig({}), buildCommand: "next build" };
