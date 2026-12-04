/**
 * Plattformsadapter (E13-02). Använd bara den här modulen för allt som är plattformsspecifikt:
 * lagring, ljud, notiser, taligenkänning, delning och filer. `scripts/check-platform.mjs` stoppar direkt användning
 * av webbläsar-API:erna utanför `src/platform/`.
 */
export { asyncStore, isQuotaError, kv, storageHealth } from './storage';
export type { AsyncStore, AsyncStoreOptions, KeyValueStore, StorageHealth } from './storage';
export { persistence } from './persistence';
export type { PersistResult } from './persistence';
export { createLifecycle, lifecycle } from './lifecycle';
export type { Lifecycle, LifecycleReason } from './lifecycle';
export { audioGate, createAudioGate } from './audioGate';
export type { AudioGate } from './audioGate';
export { bootActivate, createUpdateChannel, hardRefresh, lastHardRefresh, lastUpdateReloadAt, registerServiceWorker, updates, UPDATE_CHECK_INTERVAL_MS } from './updates';
export type { CheckResult, UpdateChannel, UpdateState } from './updates';
export * from './updatePolicy';
export { createWebAudioPlayer, player } from './audio';
export type { AudioPlayer } from './audio';
export { notifications } from './notifications';
export { createNotifications } from './notifications';
export type { Notifications, PermissionResult, PushSubscriptionData } from './notifications';
export { speech } from './speech';
export type { Speech } from './speech';
export { share } from './share';
export type { Share, ShareData, ShareResult } from './share';
export { createFiles, files } from './files';
export type { Files, SaveResult } from './files';
export { createHaptics, haptics } from './haptics';
export type { Haptics, HapticsEnv, ImpactStyle, NotificationKind } from './haptics';
export { env, isStandalone, platformName } from './env';
export { install, isTouchMac, userAgent } from './install';
export { createWebTts, getSpeechDialect, pickSpanishVoice, setSpeechDialect, tts } from './tts';
export type { SpeechDialect, Tts } from './tts';
export type { PlatformName } from './env';
