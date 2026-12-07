import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.weicalvin.voicestudio',
  appName: 'VoiceStudio Local',
  webDir: 'dist',
  server: {
    cleartext: true,
    allowNavigation: ['127.0.0.1', 'localhost'],
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#07090D',
  },
};

export default config;
