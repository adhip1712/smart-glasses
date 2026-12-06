import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  // Keep the original Android application ID so existing Android installs
  // can receive this build as an in-place update.
  appId: 'com.visionarynexus.app',
  appName: 'Minin',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
}

export default config
