import type { ConnectionType, NetworkStatus } from '../store/network.store';

interface Reading {
  type?: string | null;
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
}

const KNOWN: ConnectionType[] = ['wifi', 'cellular', 'ethernet', 'bluetooth'];

/**
 * Only a phone with no network at all is offline. Android's own internet check can lag for a long
 * time or be blocked by a DNS filter, VPN or router while everything else loads, so a failed check
 * only means "degraded": requests are still made, and they decide what works.
 */
export function readNetwork(state: Reading): { status: NetworkStatus; connectionType: ConnectionType } {
  if (state.isConnected === false) return { status: 'offline', connectionType: 'none' };
  if (state.isConnected == null) return { status: 'unknown', connectionType: 'unknown' };
  const connectionType = KNOWN.find((type) => type === state.type) ?? 'other';
  return { status: state.isInternetReachable === false ? 'degraded' : 'online', connectionType };
}
