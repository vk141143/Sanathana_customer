import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.Harved.com',
  appName: 'Harived',
  webDir: 'dist',
  plugins: {
    PushNotifications: {
      presentationOptions: ['alert']
    }
  }
};

export default config;
