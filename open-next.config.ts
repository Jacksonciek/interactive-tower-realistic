import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// The site is a single static page with no ISR or data cache, so no R2
// incremental cache (and no R2 bucket) is needed.
export default defineCloudflareConfig({});
