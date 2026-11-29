export type PermissionResult = 'granted' | 'denied' | 'unsupported';

/** Push och notiser. Stub tills E13-06 (webbpush, sedan APNs/FCM) byggs. */
export interface Notifications {
  supported(): boolean;
  requestPermission(): Promise<PermissionResult>;
}

export const notifications: Notifications = {
  supported: () => false,
  requestPermission: async () => 'unsupported'
};
