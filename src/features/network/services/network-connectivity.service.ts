import NetInfo, { NetInfoState } from '@react-native-community/netinfo';
import { AppState } from 'react-native';
import { useNetworkStore } from '../store/network.store';
import { useDeviceStateStore } from '../../device/store/device-state.store';
import { readNetwork } from '../utils/read-network';

type ReconnectionListener = () => void;

/** Moving between Wi-Fi and mobile data passes through a moment with neither. */
const DISCONNECT_DELAY_MS = 900;
const RECONNECT_DELAY_MS = 1200;

class NetworkConnectivityService {
  private isInitialized = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectionListeners = new Set<ReconnectionListener>();

  async initialize(): Promise<void> {
    if (this.isInitialized) return;
    this.isInitialized = true;

    NetInfo.addEventListener((state) => this.apply(state));
    // Android can drop network events while the app sleeps, so ask again whenever it is opened
    AppState.addEventListener('change', (next) => {
      if (next === 'active') void this.refresh();
    });
    await this.refresh();
  }

  async refresh(): Promise<void> {
    try {
      this.apply(await NetInfo.refresh());
    } catch (e) {
      console.warn('[NetworkService] Could not read the network state:', e);
    }
  }

  private apply(state: NetInfoState): void {
    const { status, connectionType } = readNetwork(state);
    if (this.disconnectTimer) clearTimeout(this.disconnectTimer);
    this.disconnectTimer = null;

    if (status === 'offline') {
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.disconnectTimer = setTimeout(() => {
        useNetworkStore.getState().setNetworkState({
          status, connectionType, isInternetReachable: false, lastOfflineAt: Date.now(),
        });
        useDeviceStateStore.getState().setConnection('none');
      }, DISCONNECT_DELAY_MS);
      return;
    }

    const before = useNetworkStore.getState();
    useNetworkStore.getState().setNetworkState({
      status, connectionType, isInternetReachable: state.isInternetReachable ?? null, lastOnlineAt: Date.now(),
    });
    useDeviceStateStore.getState().setConnection(
      connectionType === 'wifi' || connectionType === 'cellular' ? connectionType : 'unknown'
    );

    const recovered = before.status === 'offline' || (before.status === 'degraded' && status === 'online');
    const switched = before.connectionType !== connectionType && before.lastOnlineAt !== null;
    if (recovered || switched) this.scheduleReconnection();
  }

  private scheduleReconnection(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      try {
        const { useRecommendationsStore } = await import('../../recommendations/store/recommendations.store');
        await useRecommendationsStore.getState().refreshAfterReconnect();
      } catch (e) {
        console.warn('[NetworkService] Could not refresh Home after reconnecting:', e);
      }
      try {
        const { useConnectedLibrariesStore } = await import('../../connected-libraries/store/connected-libraries.store');
        useConnectedLibrariesStore.getState().retryFailedSyncs();
      } catch (e) {
        console.warn('[NetworkService] Could not update connected apps after reconnecting:', e);
      }
      try {
        const { DownloadQueueManager } = await import('../../download/services/download-queue-manager');
        DownloadQueueManager.processQueue();
      } catch (e) {
        console.warn('[NetworkService] Could not resume downloads after reconnecting:', e);
      }
    }, RECONNECT_DELAY_MS);
    // What is on screen should not wait for Home
    this.reconnectionListeners.forEach((listener) => {
      try {
        listener();
      } catch (e) {
        console.warn('[NetworkService] Reconnection listener error:', e);
      }
    });
  }

  /** Called when the phone gets its internet back or moves to another network. */
  onReconnected(listener: ReconnectionListener): () => void {
    this.reconnectionListeners.add(listener);
    return () => {
      this.reconnectionListeners.delete(listener);
    };
  }
}

export const networkConnectivityService = new NetworkConnectivityService();
