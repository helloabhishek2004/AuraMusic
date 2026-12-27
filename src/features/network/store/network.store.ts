import { create } from 'zustand';

export type NetworkStatus = 'unknown' | 'online' | 'offline' | 'degraded';
export type ConnectionType = 'wifi' | 'cellular' | 'ethernet' | 'bluetooth' | 'other' | 'none' | 'unknown';

export interface NetworkState {
  status: NetworkStatus;
  isOnline: boolean;
  isOffline: boolean;
  isDegraded: boolean;
  isInternetReachable: boolean | null;
  connectionType: ConnectionType;
  lastOnlineAt: number | null;
  lastOfflineAt: number | null;

  // Actions
  setNetworkState: (partial: Partial<Omit<NetworkState, 'setNetworkState' | 'reportDegraded'>>) => void;
  reportDegraded: (isDegraded: boolean) => void;
}

export const useNetworkStore = create<NetworkState>((set, get) => ({
  status: 'unknown',
  // Until the phone says otherwise, requests are worth trying
  isOnline: true,
  isOffline: false,
  isDegraded: false,
  isInternetReachable: null,
  connectionType: 'unknown',
  lastOnlineAt: null,
  lastOfflineAt: null,

  setNetworkState: (partial) => {
    const current = get();
    const updated = { ...current, ...partial };
    
    const isOnline = updated.status !== 'offline';
    const isOffline = updated.status === 'offline';
    const isDegraded = updated.status === 'degraded';

    set({
      ...partial,
      isOnline,
      isOffline,
      isDegraded,
    });
  },

  reportDegraded: (isDegraded: boolean) => {
    const current = get();
    if (isDegraded && current.status === 'online') {
      set({ status: 'degraded', isDegraded: true });
    } else if (!isDegraded && current.status === 'degraded') {
      set({ status: 'online', isDegraded: false });
    }
  },
}));
