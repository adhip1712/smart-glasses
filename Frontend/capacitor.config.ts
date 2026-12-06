import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.visionarynexus.app',
  appName: 'Minin',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
  },
};

export default config;
