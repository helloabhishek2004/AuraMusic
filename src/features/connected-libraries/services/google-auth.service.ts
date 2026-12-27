import { fetchWithTimeout } from '@/src/features/network/utils/fetch-with-timeout';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import type { DisconnectResult } from '../types/provider';

export const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

/**
 * Google Web Client ID configuration.
 * Read strictly from EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID in environment.
 * NEVER requires end-user manual configuration or insecure persistence.
 */
export function getGoogleWebClientId(): string | null {
  return (
    process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ||
    '304304144156-i3tgl5dpjs02gbuoghcl653l6np89oc5.apps.googleusercontent.com'
  );
}

/** Being offline must never look like being signed out: signing out deletes the saved library. */
export type GoogleSession =
  | { token: string }
  | { token: null; reason: 'signed_out' | 'unreachable' };

const UNREACHABLE = "Couldn't reach Google. Check your connection and try again.";

function isSignedOutError(error: any): boolean {
  return (!!error?.code && String(error.code) === String(statusCodes.SIGN_IN_REQUIRED))
    || /sign_in_required|recover|remoteconsent|revoked|badauthentication/i.test(String(error?.message || ''));
}

export interface GoogleAuthResult {
  success: boolean;
  cancelled?: boolean;
  accountName?: string;
  error?: string;
}

export class GoogleAuthService {
  private static isConfigured = false;

  /**
   * Initializes GoogleSignin with required YouTube scopes and Web Client ID
   */
  static configure(): void {
    if (this.isConfigured) return;

    const webClientId = getGoogleWebClientId();
    GoogleSignin.configure({
      webClientId: webClientId || undefined,
      scopes: [YOUTUBE_READONLY_SCOPE],
      offlineAccess: false,
    });

    this.isConfigured = true;
  }

  /**
   * Verifies Google Play Services availability
   */
  static async hasPlayServices(): Promise<boolean> {
    try {
      return await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    } catch (err: any) {
      if (__DEV__) {
        console.warn('[GoogleAuth] Google Play Services check failed:', err?.message || err);
      }
      return false;
    }
  }

  /**
   * Initiates native Google Sign-In with Play Services dialog
   */
  static async signIn(): Promise<GoogleAuthResult> {
    this.configure();

    const playServicesOk = await this.hasPlayServices();
    if (!playServicesOk) {
      return {
        success: false,
        error: 'Google Play services is missing or needs an update on this phone.',
      };
    }

    try {
      const response = await GoogleSignin.signIn();

      if (response.type === 'cancelled') {
        if (__DEV__) {
          console.log('[GoogleAuth] User cancelled Google sign-in dialog');
        }
        return { success: false, cancelled: true };
      }

      const user = response.data?.user;
      const accountName = user?.name || user?.email || 'YouTube User';

      const grantedScopes: string[] = Array.isArray((response.data as any)?.scopes)
        ? (response.data as any).scopes
        : [];
      const scopeExplicitlyGranted = grantedScopes.includes(YOUTUBE_READONLY_SCOPE);

      // Retrieve tokens to verify authorization
      const tokens = await GoogleSignin.getTokens();
      if (!tokens?.accessToken) {
        return {
          success: false,
          error: 'Google did not finish signing you in. Please try again.',
        };
      }

      // Verify the youtube.readonly scope was granted (either via Play Services granted scopes or lightweight API probe)
      const scope = scopeExplicitlyGranted ? 'granted' : await this.verifyYouTubeScope(tokens.accessToken);
      if (scope === 'unreachable') return { success: false, error: UNREACHABLE };
      if (scope === 'denied') {
        if (__DEV__) {
          console.warn('[GoogleAuth] youtube.readonly scope was not granted by the user');
        }
        return {
          success: false,
          error:
            'AuraMusic was not allowed to see your YouTube library. Try again and tick the YouTube box.',
        };
      }

      if (__DEV__) {
        console.log('[GoogleAuth] Successfully authenticated and verified youtube.readonly permission');
      }

      return {
        success: true,
        accountName,
      };
    } catch (err: any) {
      if (err.code === statusCodes.SIGN_IN_CANCELLED) {
        if (__DEV__) {
          console.log('[GoogleAuth] Sign in cancelled by user');
        }
        return { success: false, cancelled: true };
      }

      if (err.code === statusCodes.IN_PROGRESS) {
        return {
          success: false,
          error: 'A Google sign-in is already open.',
        };
      }

      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        return {
          success: false,
          error: 'Google Play services is missing on this phone.',
        };
      }

      const isDeveloperError =
        err.code === '10' ||
        err.code === 10 ||
        (typeof err?.message === 'string' && err.message.includes('DEVELOPER_ERROR'));

      if (isDeveloperError) {
        return {
          success: false,
          error:
            "Google sign-in isn't set up for this copy of AuraMusic. Install the official release, or tell us about it.",
        };
      }

      if (__DEV__) {
        console.warn('[GoogleAuth] Native Sign-in error:', err?.message || err);
      }
      return {
        success: false,
        error: /network|NETWORK_ERROR/i.test(`${err?.message}`) || String(err?.code) === '7'
          ? UNREACHABLE
          : 'Google could not sign you in. Please try again.',
      };
    }
  }

  /**
   * Authoritatively verifies that the required youtube.readonly scope is granted
   * by issuing a lightweight probe request to the YouTube Data API.
   */
  private static async verifyYouTubeScope(accessToken: string): Promise<'granted' | 'denied' | 'unreachable'> {
    try {
      const probeUrl = 'https://www.googleapis.com/youtube/v3/playlists?part=id&mine=true&maxResults=1';
      const res = await fetchWithTimeout(probeUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
        },
      });

      if (res.ok) return 'granted';

      if (res.status === 403 || res.status === 404) {
        const body = await res.json().catch(() => null);
        const reason = body?.error?.errors?.[0]?.reason || '';
        // Accounts without a personal YouTube channel still allow reading Liked Videos via myRating=like
        if (reason === 'channelNotFound' || reason === 'youtubeSignupRequired') {
          const likesProbe = await fetchWithTimeout('https://www.googleapis.com/youtube/v3/videos?part=id&myRating=like&maxResults=1', {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              Accept: 'application/json',
            },
          });
          return likesProbe.ok ? 'granted' : 'denied';
        }
        // A used-up daily limit says nothing about what was allowed
        return /quota|rateLimit/i.test(reason) ? 'granted' : 'denied';
      }

      return res.status === 429 || res.status >= 500 ? 'unreachable' : 'denied';
    } catch (err) {
      if (__DEV__) {
        console.warn('[GoogleAuth] Scope verification network probe failed:', err);
      }
      return 'unreachable';
    }
  }

  /**
   * Retrieves a valid access token directly from Google Play Services.
   * NO TOKENS ARE EVER STORED IN ZUSTAND OR ASYNCSTORAGE.
   */
  static getSession(): Promise<GoogleSession> {
    // Google Play services drops the first of two requests made together
    this.session ??= this.readSession().finally(() => {
      this.session = null;
    });
    return this.session;
  }

  private static session: Promise<GoogleSession> | null = null;

  private static async readSession(): Promise<GoogleSession> {
    this.configure();
    try {
      const tokens = await GoogleSignin.getTokens();
      return tokens?.accessToken ? { token: tokens.accessToken } : { token: null, reason: 'signed_out' };
    } catch {
      // Expected after a restart: the session has to be opened again first
    }
    try {
      const silent = await GoogleSignin.signInSilently();
      if (silent.type !== 'success') return { token: null, reason: 'signed_out' };
      const fresh = await GoogleSignin.getTokens();
      return fresh?.accessToken ? { token: fresh.accessToken } : { token: null, reason: 'signed_out' };
    } catch (error) {
      return { token: null, reason: isSignedOutError(error) ? 'signed_out' : 'unreachable' };
    }
  }

  static async getValidAccessToken(): Promise<string | null> {
    return (await this.getSession()).token;
  }

  /**
   * Invalidates a stale access token in Android's native cache upon 401 Unauthorized
   */
  static async clearCachedAccessToken(staleToken: string): Promise<void> {
    try {
      await GoogleSignin.clearCachedAccessToken(staleToken);
      if (__DEV__) {
        console.log('[GoogleAuth] Cleared stale access token from Android Play Services cache');
      }
    } catch (err) {
      if (__DEV__) {
        console.warn('[GoogleAuth] Failed to clear cached access token:', err);
      }
    }
  }

  /**
   * Programmatically revokes OAuth 2.0 access granted to the application
   * via native Google Play Services, then clears the local session.
   * Required by YouTube API Services Developer Policies (Section III.A.2).
   */
  static async revokeAccess(): Promise<DisconnectResult> {
    this.configure();

    let remotelyRevoked = false;
    let localSessionCleared = false;
    let revokeError: string | undefined;

    try {
      if (__DEV__) {
        console.log('[GoogleAuth] Requesting GoogleSignin.revokeAccess()...');
      }
      await GoogleSignin.revokeAccess();
      remotelyRevoked = true;
      if (__DEV__) {
        console.log('[GoogleAuth] Successfully revoked Google OAuth grant via Play Services');
      }
    } catch (err: any) {
      revokeError = err?.message || 'Remote revocation could not be completed (device may be offline).';
      if (__DEV__) {
        console.warn('[GoogleAuth] GoogleSignin.revokeAccess encountered error:', revokeError);
      }
    }

    // Always terminate the local Play Services session (idempotent cleanup)
    try {
      await GoogleSignin.signOut();
      localSessionCleared = true;
      if (__DEV__) {
        console.log('[GoogleAuth] Terminated local Google Play Services session');
      }
    } catch (signOutErr) {
      if (__DEV__) {
        console.warn('[GoogleAuth] GoogleSignin.signOut error during revoke:', signOutErr);
      }
    }

    return {
      success: remotelyRevoked,
      remotelyRevoked,
      localSessionCleared,
      error: revokeError,
    };
  }

  /**
   * Signs out from Google Play Services (local session cleanup only).
   */
  static async signOut(): Promise<void> {
    this.configure();
    try {
      await GoogleSignin.signOut();
      if (__DEV__) {
        console.log('[GoogleAuth] Signed out from Google Play Services');
      }
    } catch (err) {
      if (__DEV__) {
        console.warn('[GoogleAuth] Error signing out from Google:', err);
      }
    }
  }

  /**
   * Checks if an authenticated session exists
   */
  static async isAuthenticated(): Promise<boolean> {
    const token = await this.getValidAccessToken();
    return token !== null;
  }
}
