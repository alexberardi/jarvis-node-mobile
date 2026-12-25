import AsyncStorage from '@react-native-async-storage/async-storage';

export const CLOUD_CONFIG_URL = 'https://config.jarvisautomation.io';

import { SERVICE_CONFIG_KEY as CACHE_KEY, MANUAL_CONFIG_URL_KEY as MANUAL_URL_KEY } from './storageKeys';

export interface ServiceConfig {
  authBaseUrl: string;
  commandCenterUrl: string;
  configServiceUrl: string | null;
  notificationsUrl: string;
  pantryUrl: string;
  /**
   * The server's Pantry stores from `/services` (`pantries`, jarvisd), first = default. Absent on
   * an older server or a config cached before it was read: the app then uses `pantryUrl` alone.
   */
  pantries?: PantryStore[];
  /**
   * The web app (`jarvis-admin` in `/services`, jarvisd): the brain-down banner reads its
   * `/api/setup/state` and links to its Brain page. Absent on an older server or a config cached
   * before it was read.
   */
  adminUrl?: string;
}

/** One Pantry store: the server makes the id; the app shows the name and talks to the URL. */
export interface PantryStore {
  id: string;
  url: string;
  name: string;
}

let currentConfig: ServiceConfig = {
  authBaseUrl: '',
  commandCenterUrl: '',
  configServiceUrl: null,
  notificationsUrl: '',
  pantryUrl: '',
};

export const getServiceConfig = (): ServiceConfig => currentConfig;

export const setServiceConfig = (config: ServiceConfig): void => {
  currentConfig = config;
};

export const getAuthApiBaseUrl = (): string => currentConfig.authBaseUrl;

export const getCommandCenterUrl = (): string => currentConfig.commandCenterUrl;

export const cacheConfig = async (config: ServiceConfig): Promise<void> => {
  await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(config));
};

export const loadCachedConfig = async (): Promise<ServiceConfig | null> => {
  const raw = await AsyncStorage.getItem(CACHE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ServiceConfig;
  } catch {
    return null;
  }
};

export const clearCachedConfig = async (): Promise<void> => {
  await AsyncStorage.removeItem(CACHE_KEY);
};

export const saveManualConfigUrl = async (url: string | null): Promise<void> => {
  if (url) {
    await AsyncStorage.setItem(MANUAL_URL_KEY, url);
  } else {
    await AsyncStorage.removeItem(MANUAL_URL_KEY);
  }
};

export const loadManualConfigUrl = async (): Promise<string | null> => {
  return AsyncStorage.getItem(MANUAL_URL_KEY);
};
