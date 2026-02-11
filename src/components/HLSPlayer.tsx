import { useRef, useEffect, useState } from 'react';
import Hls from 'hls.js';
import { createM3U8BlobUrl } from '../utils/generateM3U8';

interface ClipConfig {
  ts_url: string;
  mp4_url: string;
  duration: number;
}

interface ClipsConfig {
  clips: ClipConfig[];
}

interface HLSPlayerProps {
  configUrl?: string;
}

export function HLSPlayer({ configUrl = '/clips/clips.json' }: HLSPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Clean up previous instance
    const cleanup = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };

    cleanup();

    async function loadPlaylist() {
      try {
        setIsLoading(true);
        setError(null);

        // Fetch clip metadata from config
        const response = await fetch(configUrl);
        if (!response.ok) {
          throw new Error(`Failed to load clips config: ${response.status}`);
        }

        const config: ClipsConfig = await response.json();

        if (!config.clips || config.clips.length === 0) {
          throw new Error('No clips found in config');
        }

        // Convert relative URLs to absolute URLs (required for Blob-based M3U8)
        const clipsWithAbsoluteUrls = config.clips.map((clip) => ({
          url: clip.ts_url.startsWith('http')
            ? clip.ts_url
            : `${window.location.origin}${clip.ts_url}`,
          duration: clip.duration,
        }));

        // Generate M3U8 blob URL
        const blobUrl = createM3U8BlobUrl(clipsWithAbsoluteUrls);
        blobUrlRef.current = blobUrl;

        console.log('Generated M3U8 playlist from config:', clipsWithAbsoluteUrls);

        const videoElement = videoRef.current;
        if (!videoElement) {
          setError('Video element not available');
          setIsLoading(false);
          return;
        }

        if (Hls.isSupported()) {
          // Use hls.js for browsers that support MSE
          const hls = new Hls({
            debug: false,
          });

          hls.loadSource(blobUrl);
          hls.attachMedia(videoElement);

          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            console.log('HLS manifest loaded (dynamic)');
            setIsLoading(false);
          });

          hls.on(Hls.Events.ERROR, (_event, data) => {
            console.error('HLS error:', data);
            if (data.fatal) {
              switch (data.type) {
                case Hls.ErrorTypes.NETWORK_ERROR:
                  setError('Network error - trying to recover...');
                  hls.startLoad();
                  break;
                case Hls.ErrorTypes.MEDIA_ERROR:
                  setError('Media error - trying to recover...');
                  hls.recoverMediaError();
                  break;
                default:
                  setError(`Fatal error: ${data.details}`);
                  hls.destroy();
                  break;
              }
            }
          });

          hlsRef.current = hls;
        } else if (videoElement.canPlayType('application/vnd.apple.mpegurl')) {
          // Fallback to native HLS for iOS Safari
          videoElement.src = blobUrl;
          setIsLoading(false);

          videoElement.addEventListener('error', () => {
            if (videoElement.error) {
              setError(`Video error: ${videoElement.error.message}`);
            }
          });
        } else {
          setError('HLS is not supported in this browser');
          setIsLoading(false);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load playlist');
        setIsLoading(false);
      }
    }

    loadPlaylist();

    return cleanup;
  }, [configUrl]);

  return (
    <div className="hls-player-container">
      {error && <div className="hls-player-error">{error}</div>}
      {isLoading && <div className="hls-player-loading">Loading playlist...</div>}
      <video
        ref={videoRef}
        controls
        playsInline
        className="hls-player-video"
        style={{ display: isLoading ? 'none' : 'block' }}
      >
        Your browser does not support video playback.
      </video>
    </div>
  );
}
