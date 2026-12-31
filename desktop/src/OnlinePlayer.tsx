import { useEffect, useRef, useState } from 'react';
import { core, type Track, type VideoEvent } from './core';
import { useStore } from './store';

// Plays online songs. The listener asked for artwork instead of the service's own
// player, so it has no place in the interface. CONTEXT.md says what that risks.

declare global {
  interface Window {
    onYouTubeIframeAPIReady?: () => void;
  }
}

let api: Promise<void> | null = null;

/** Loads the player's script, once. */
function loadApi() {
  api ??= new Promise<void>((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve();
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      api = null;
      script.remove();
      reject(new Error());
    };
    document.head.append(script);
  });
  return api;
}

function reasonFor(code: number) {
  if (code === 100) return 'it is private or was removed';
  if (code === 101 || code === 150) return 'its owner does not allow it here';
  return `the player reported error ${code}`;
}

function Online({ track }: { track: Track | null }) {
  const holder = useRef<HTMLDivElement>(null);
  const player = useRef<YT.Player | null>(null);
  const loaded = useRef('');
  // Goes up when the player's script must be asked for again.
  const [attempt, setAttempt] = useState(0);
  const id = track?.source === 'youtube' ? track.id : '';

  const load = (target: YT.Player) => {
    const state = useStore.getState().player;
    const wanted = state?.track?.source === 'youtube' ? state.track.id : '';
    if (loaded.current === wanted) return;
    loaded.current = wanted;
    if (!wanted) return target.stopVideo();
    const from = state!.position > 1 ? state!.position : 0;
    // Minimised, or just reopened: get it ready, and wait to be told to play.
    if (state!.playing) target.loadVideoById(wanted, from);
    else target.cueVideoById(wanted, from);
  };

  useEffect(() => {
    let closed = false;
    let created: YT.Player | null = null;
    const report = (event: VideoEvent) => loaded.current && void core.videoEvent(loaded.current, event);

    loadApi().then(
      () => {
        if (closed) return;
        const spot = document.createElement('div');
        holder.current!.append(spot);
        created = new YT.Player(spot, {
          width: '100%',
          height: '100%',
          playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3 },
          events: {
            onReady: ({ target }) => {
              if (closed) return;
              player.current = target;
              target.getIframe().tabIndex = -1;
              target.setVolume(useStore.getState().player?.volume ?? 100);
              load(target);
            },
            onStateChange: ({ data }) => {
              if (data === YT.PlayerState.PLAYING) report({ event: 'playing' });
              if (data === YT.PlayerState.PAUSED) report({ event: 'paused' });
              if (data === YT.PlayerState.ENDED) report({ event: 'ended' });
            },
            onAutoplayBlocked: () => report({ event: 'paused' }),
            onError: ({ data }) => report({ event: 'failed', reason: reasonFor(data) }),
          },
        });
      },
      () => {
        loaded.current = useStore.getState().player?.track?.id ?? '';
        report({ event: 'failed', reason: 'there is no connection' });
      },
    );

    const timer = setInterval(() => {
      // Until there is a player, its script may not have loaded either.
      if (!player.current || player.current.getPlayerState() !== YT.PlayerState.PLAYING) return;
      report({ event: 'progress', position: player.current.getCurrentTime(), duration: player.current.getDuration() });
    }, 500);
    const listening = core.onVideo((command) => {
      const target = player.current;
      if (!target) return void (command.do === 'load' && setAttempt((count) => count + 1));
      if (command.do === 'load') target.loadVideoById(loaded.current, command.value);
      if (command.do === 'play') target.playVideo();
      if (command.do === 'pause') target.pauseVideo();
      if (command.do === 'seek') target.seekTo(command.value, true);
      if (command.do === 'volume') target.setVolume(command.value);
    });

    return () => {
      closed = true;
      clearInterval(timer);
      void listening.then((stop) => stop());
      created?.destroy();
      player.current = null;
      loaded.current = '';
      holder.current?.replaceChildren();
    };
  }, [attempt]);

  useEffect(() => {
    if (player.current) load(player.current);
  }, [id]);

  // Not "display: none", which would stop the browser from playing it.
  return <div className="online" ref={holder} aria-hidden="true" inert />;
}

/** How long the player waits for another online song before its memory is given back, in milliseconds */
const IDLE = 5 * 60 * 1000;

/** Started by the first online song, then kept for a while, so the next one starts sooner. */
export function OnlinePlayer() {
  const track = useStore((state) => state.player?.track ?? null);
  const [needed, setNeeded] = useState(false);
  const online = track?.source === 'youtube';
  if (online && !needed) setNeeded(true);
  useEffect(() => {
    if (online || !needed) return;
    const timer = setTimeout(() => setNeeded(false), IDLE);
    return () => clearTimeout(timer);
  }, [online, needed]);
  return needed ? <Online track={track} /> : null;
}
