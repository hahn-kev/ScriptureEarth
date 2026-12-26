// Config for the preview server's `astro dev`: the site config, plus no dev
// toolbar and no hot reload (no websocket from the page back to the server).
import base from '../astro.config.mjs';

export default {
  ...base,
  devToolbar: { enabled: false },
  vite: {
    ...base.vite,
    server: { ...base.vite?.server, hmr: false },
  },
};
