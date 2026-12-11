import type { NextConfig } from "next";

// GitHub Pages serves a project site under /<repo>, so the deploy workflow
// sets this; locally it is unset and the site lives at the root.
const basePath = process.env.PAGES_BASE_PATH || undefined;

const nextConfig: NextConfig = {
  // The whole site is rendered from data/statify.db at build time and served
  // as plain files, so it can live on a static host with no server.
  output: "export",
  trailingSlash: true,
  basePath,
  images: {
    // No image optimizer exists on a static host. The avatars were already
    // served unoptimized: the NFL media CDN applies its own transform.
    unoptimized: true,
    // The two hosts nflverse's own feeds point at: ESPN for team logos
    // (teams.logo_url) and NFL's media CDN for player headshots
    // (players.headshot_url). Both URLs come from the feed, never hand-built,
    // so this list is the only place the hostnames are written down.
    remotePatterns: [
      { protocol: "https", hostname: "a.espncdn.com" },
      { protocol: "https", hostname: "static.www.nfl.com" },
    ],
  },
};

export default nextConfig;
