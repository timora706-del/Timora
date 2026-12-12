import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.timora',
  appName: 'Timora',
  webDir: 'dist',
  server: {
    // Serve the bundled app under the production hostname so hCaptcha
    // (sitekey registered for timora-8zl.pages.dev) accepts the origin
    // instead of warning about localhost.
    androidScheme: 'https',
    hostname: 'timora-8zl.pages.dev'
  }
};

export default config;
