// Bozze e impostazioni salvate sul telefono.
import AsyncStorage from '@react-native-async-storage/async-storage';

const K_DRAFTS = 'foldoki:bozze';
const K_SETTINGS = 'foldoki:impostazioni';

export const DEFAULT_SETTINGS = {
  voices: ['', '', ''], active: 0, rate: 1, readNotes: false, announce: true,
  pairing: null, // { name, hosts, port, token }
  citation: {},
  device: '',
};

export async function loadDrafts() {
  try { return JSON.parse((await AsyncStorage.getItem(K_DRAFTS)) || '[]'); } catch { return []; }
}
export async function saveDrafts(list) {
  await AsyncStorage.setItem(K_DRAFTS, JSON.stringify(list));
}
export async function loadSettings() {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse((await AsyncStorage.getItem(K_SETTINGS)) || '{}') }; } catch { return { ...DEFAULT_SETTINGS }; }
}
export async function saveSettings(s) {
  await AsyncStorage.setItem(K_SETTINGS, JSON.stringify(s));
}
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
