import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

import { HOME_OPENS_TO_KEY } from '../config/storageKeys';

export type HomeOpensTo = 'chat' | 'boards';

// One value per app, so Settings and Home agree the moment it changes.
let current: HomeOpensTo | null = null;
const listeners = new Set<(v: HomeOpensTo) => void>();

export const setHomeOpensTo = async (v: HomeOpensTo) => {
  current = v;
  listeners.forEach((l) => l(v));
  await AsyncStorage.setItem(HOME_OPENS_TO_KEY, v);
};

/** "Home opens to: Chat / Boards", per device. null until read from storage. */
export const useHomePreference = (): HomeOpensTo | null => {
  const [v, setV] = useState<HomeOpensTo | null>(current);
  useEffect(() => {
    listeners.add(setV);
    if (current === null) {
      AsyncStorage.getItem(HOME_OPENS_TO_KEY)
        .then((s) => {
          if (current === null) current = s === 'boards' ? 'boards' : 'chat';
          setV(current);
        })
        .catch(() => setV((current = 'chat')));
    }
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
};

/** Tests only. */
export const resetHomePreferenceForTests = () => {
  current = null;
};
