import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import type { NavTab } from '../types';
import { supabase } from '../lib/supabase';
import { getCustomerAccessToken } from '../lib/customerAccessToken';

const destinations: readonly string[] = ['home', 'library', 'music', 'festivals', 'sadhana', 'explore'];
const TEMPLE_NOTIFICATION_CHANNEL_ID = 'harived_temple_bell_v1';

function isDestination(value: unknown): value is NavTab {
  return typeof value === 'string' && destinations.includes(value);
}

async function saveDeviceToken(token: string): Promise<void> {
  const accessToken = await getCustomerAccessToken();
  if (!accessToken) {
    console.info('[push] Device registration skipped while signed out.');
    return;
  }

  const { data, error } = await supabase.functions.invoke('register-device-token', {
    body: { token },
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (error) throw new Error(`Push device registration failed: ${error.message}`);
  if (!data || data.registered !== true) throw new Error('Push device registration returned an invalid response.');
}

export async function setupPushNotifications(
  onDestination: (destination: NavTab) => void,
): Promise<() => void> {
  if (Capacitor.getPlatform() !== 'android') return () => {};
  const listeners: PluginListenerHandle[] = [];
  const removeListeners = () => {
    for (const listener of listeners.splice(0)) void listener.remove();
  };

  try {
    try {
      await PushNotifications.createChannel({
        id: TEMPLE_NOTIFICATION_CHANNEL_ID,
        name: 'Harived Temple Notifications',
        description: 'Spiritual updates, devotional reminders and festival notifications.',
        sound: 'temple_bell.wav',
        vibration: true,
        importance: 4,
      });
    } catch (error) {
      console.error('[push] Android notification channel could not be created:', error);
    }
    listeners.push(await PushNotifications.addListener('registration', token => {
      if (import.meta.env.VITE_HARIVED_PUSH_DIAGNOSTICS === 'true') {
        console.info('[push] FCM registration token received');
      }
      void saveDeviceToken(token.value).catch(error => {
        console.error('[push] Device registration failed:', error);
      });
    }));
    listeners.push(await PushNotifications.addListener('registrationError', error => {
      console.error('[push] Native registration failed:', error.error);
    }));
    listeners.push(await PushNotifications.addListener('pushNotificationActionPerformed', action => {
      const destination = action.notification.data?.destination;
      if (isDestination(destination)) onDestination(destination);
    }));

    let permission = await PushNotifications.checkPermissions();
    if (permission.receive !== 'granted') permission = await PushNotifications.requestPermissions();
    if (permission.receive !== 'granted') return removeListeners;
    await PushNotifications.register();
    return removeListeners;
  } catch (error) {
    removeListeners();
    throw error;
  }
}
