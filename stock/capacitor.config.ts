import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.frigo.stock',
  appName: 'Stock',
  webDir: 'dist',
  server: {
    url: 'https://frigo.tfsn.dev',
    cleartext: false
  }
};

export default config;
