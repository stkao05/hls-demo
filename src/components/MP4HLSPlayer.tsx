import { useRef, useEffect, useState } from 'react';
import Hls from 'hls.js';
import { createFile, type ISOFile } from 'mp4box';

interface ClipConfig {
  url: string;
  duration: number;
}

interface ClipsConfig {
  clips: ClipConfig[];
}

interface MP4HLSPlayerProps {
  configUrl?: string;
}

interface FragmentedMP4 {
  initSegment: ArrayBuffer;
  mediaSegment: ArrayBuffer;
  duration: number;
  codec: string;
}

/**
 * Converts a standard MP4 to fragmented MP4 (fMP4) using mp4box.js
 * fMP4 is what HLS actually expects for MP4-based segments
 */
async function convertToFragmentedMP4(mp4Url: string): Promise<FragmentedMP4> {
  const response = await fetch(mp4Url);
  if (!response.ok) throw new Error(`Failed to fetch ${mp4Url}`);
  
  const arrayBuffer = await response.arrayBuffer();
  
  return new Promise((resolve, reject) => {
    const mp4File = createFile() as ISOFile;
    let codec = '';
    let duration = 0;
    let initSegment: ArrayBuffer | null = null;
    const mediaSegments: ArrayBuffer[] = [];
    let totalTracks = 0;
    let segmentsReceived = 0;
    let resolved = false;

    mp4File.onReady = (info) => {
      console.log('MP4 info:', info);
      
      duration = info.duration / info.timescale;

      // Build codec string and set up segmentation
      const codecs: string[] = [];
      totalTracks = info.videoTracks.length + info.audioTracks.length;
      
      if (info.videoTracks.length > 0) {
        const track = info.videoTracks[0];
        codecs.push(track.codec);
        mp4File.setSegmentOptions(track.id, null, { nbSamples: 1000 });
      }
      
      if (info.audioTracks.length > 0) {
        const track = info.audioTracks[0];
        codecs.push(track.codec);
        mp4File.setSegmentOptions(track.id, null, { nbSamples: 1000 });
      }

      codec = codecs.join(', ');

      // Get initialization segment - must be called after setSegmentOptions
      const initSegs = mp4File.initializeSegmentation();
      console.log('Init segments:', initSegs);
      
      // initializeSegmentation can return either:
      // - An array of {id, buffer} objects (one per track)
      // - An object with {tracks, buffer} where buffer is the combined init segment
      if (initSegs) {
        if (Array.isArray(initSegs) && initSegs.length > 0) {
          // Array format - combine all init segments
          if (initSegs.length === 1) {
            initSegment = initSegs[0].buffer;
          } else {
            const totalLen = initSegs.reduce((sum, seg) => sum + seg.buffer.byteLength, 0);
            const combined = new Uint8Array(totalLen);
            let off = 0;
            for (const seg of initSegs) {
              combined.set(new Uint8Array(seg.buffer), off);
              off += seg.buffer.byteLength;
            }
            initSegment = combined.buffer;
          }
        } else if ('buffer' in initSegs && initSegs.buffer) {
          // Object format with combined buffer
          initSegment = initSegs.buffer as ArrayBuffer;
        }
      }

      // Start extracting samples
      mp4File.start();
    };

    mp4File.onSegment = (id: number, _user: unknown, buffer: ArrayBuffer) => {
      console.log(`Segment received for track ${id}, size: ${buffer.byteLength}`);
      mediaSegments.push(buffer);
      segmentsReceived++;
      
      // Wait for segments from ALL tracks before resolving
      if (segmentsReceived >= totalTracks) {
        checkComplete();
      }
    };

    mp4File.onError = (e: Error) => {
      console.error('MP4Box error:', e);
      reject(e);
    };

    const checkComplete = () => {
      if (resolved) return;
      
      // We need init segment and segments from all tracks
      if (initSegment && mediaSegments.length >= totalTracks) {
        resolved = true;
        
        // Combine all media segments
        const totalLength = mediaSegments.reduce((sum, seg) => sum + seg.byteLength, 0);
        const combined = new Uint8Array(totalLength);
        let offset = 0;
        for (const seg of mediaSegments) {
          combined.set(new Uint8Array(seg), offset);
          offset += seg.byteLength;
        }

        console.log(`Fragmentation complete: init=${initSegment.byteLength}, media=${combined.byteLength}, tracks=${totalTracks}`);

        resolve({
          initSegment,
          mediaSegment: combined.buffer,
          duration,
          codec,
        });
      }
    };

    // Feed the file to mp4box
    const mp4Buffer = arrayBuffer as ArrayBuffer & { fileStart: number };
    mp4Buffer.fileStart = 0;
    mp4File.appendBuffer(mp4Buffer);
    mp4File.flush();

    // Fallback timeout - if onSegment never fires or not all tracks produce segments
    setTimeout(() => {
      if (resolved) return;
      
      if (initSegment && mediaSegments.length > 0) {
        // Got some segments but not all - use what we have
        console.warn(`Only received ${mediaSegments.length}/${totalTracks} track segments, proceeding anyway`);
        checkComplete();
        
        // Force resolve if checkComplete didn't
        if (!resolved) {
          resolved = true;
          const totalLength = mediaSegments.reduce((sum, seg) => sum + seg.byteLength, 0);
          const combined = new Uint8Array(totalLength);
          let offset = 0;
          for (const seg of mediaSegments) {
            combined.set(new Uint8Array(seg), offset);
            offset += seg.byteLength;
          }
          resolve({
            initSegment,
            mediaSegment: combined.buffer,
            duration,
            codec,
          });
        }
      } else if (initSegment && mediaSegments.length === 0) {
        console.warn('No media segments produced, using original buffer');
        resolved = true;
        resolve({
          initSegment,
          mediaSegment: arrayBuffer,
          duration,
          codec,
        });
      } else if (!initSegment) {
        reject(new Error('No initialization segment produced - MP4 may be corrupted or incompatible'));
      }
    }, 1000);
  });
}

/**
 * MP4 HLS Player - Converts MP4 files to fMP4 and creates an HLS playlist.
 * 
 * This approach:
 * 1. Fetches each MP4 file
 * 2. Converts to fragmented MP4 (fMP4) using mp4box.js
 * 3. Creates Blob URLs for init and media segments
 * 4. Generates HLS v7 playlist with EXT-X-MAP for each segment
 * 5. Plays via hls.js
 * 
 * This works because hls.js supports fMP4 segments with EXT-X-MAP.
 */
export function MP4HLSPlayer({ configUrl = '/clips/clips.json' }: MP4HLSPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const blobUrlsRef = useRef<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [status, setStatus] = useState<string>('Initializing...');

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const cleanup = () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current = [];
    };

    cleanup();

    async function loadPlaylist() {
      try {
        setIsLoading(true);
        setError(null);
        setStatus('Fetching clip configuration...');

        // Fetch clip metadata
        const response = await fetch(configUrl);
        if (!response.ok) {
          throw new Error(`Failed to load config: ${response.status}`);
        }

        const config: ClipsConfig = await response.json();
        if (!config.clips || config.clips.length === 0) {
          throw new Error('No clips found in config');
        }

        // Get MP4 URLs
        const mp4Urls = config.clips.map((clip) => {
          const url = clip.url.startsWith('http') ? clip.url : `${window.location.origin}${clip.url}`;
          return url.replace('.ts', '.mp4');
        });

        // Convert each MP4 to fMP4
        const fragments: FragmentedMP4[] = [];
        const initUrls: string[] = [];
        const mediaUrls: string[] = [];

        for (let i = 0; i < mp4Urls.length; i++) {
          setStatus(`Converting clip ${i + 1}/${mp4Urls.length} to fMP4...`);
          console.log(`Converting ${mp4Urls[i]}...`);

          const fmp4 = await convertToFragmentedMP4(mp4Urls[i]);
          fragments.push(fmp4);

          // Create blob URLs for init and media segments
          const initBlob = new Blob([fmp4.initSegment], { type: 'video/mp4' });
          const initUrl = URL.createObjectURL(initBlob);
          initUrls.push(initUrl);
          blobUrlsRef.current.push(initUrl);

          const mediaBlob = new Blob([fmp4.mediaSegment], { type: 'video/mp4' });
          const mediaUrl = URL.createObjectURL(mediaBlob);
          mediaUrls.push(mediaUrl);
          blobUrlsRef.current.push(mediaUrl);

          console.log(`Clip ${i + 1}: init=${initUrl}, media=${mediaUrl}, duration=${fmp4.duration}s`);
        }

        setStatus('Generating HLS playlist...');

        // Generate HLS v7 playlist with EXT-X-MAP for fMP4
        const maxDuration = Math.ceil(Math.max(...fragments.map((f) => f.duration)));
        let m3u8 = '#EXTM3U\n';
        m3u8 += '#EXT-X-VERSION:7\n';
        m3u8 += `#EXT-X-TARGETDURATION:${maxDuration}\n`;
        m3u8 += '#EXT-X-MEDIA-SEQUENCE:0\n';
        m3u8 += '#EXT-X-PLAYLIST-TYPE:VOD\n';

        fragments.forEach((fmp4, index) => {
          if (index > 0) {
            m3u8 += '#EXT-X-DISCONTINUITY\n';
          }
          // EXT-X-MAP specifies the initialization segment for fMP4
          m3u8 += `#EXT-X-MAP:URI="${initUrls[index]}"\n`;
          m3u8 += `#EXTINF:${fmp4.duration.toFixed(6)},\n`;
          m3u8 += `${mediaUrls[index]}\n`;
        });

        m3u8 += '#EXT-X-ENDLIST\n';

        console.log('Generated fMP4 HLS playlist:\n', m3u8);

        // Create Blob URL for the playlist
        const playlistBlob = new Blob([m3u8], { type: 'application/x-mpegURL' });
        const playlistUrl = URL.createObjectURL(playlistBlob);
        blobUrlsRef.current.push(playlistUrl);

        // Check hls.js support
        if (!Hls.isSupported()) {
          throw new Error('hls.js is not supported in this browser.');
        }

        setStatus('Loading HLS playlist...');

        const hls = new Hls({
          debug: false,
          // Start loading from the beginning
          startPosition: 0,
          // Lower the buffer thresholds for faster start
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          // Ensure we start from position 0
          startFragPrefetch: true,
        });

        hls.loadSource(playlistUrl);
        hls.attachMedia(video!);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          console.log('fMP4 HLS manifest loaded');
          setStatus('Ready to play');
          setIsLoading(false);
          // Ensure video starts at beginning
          if (video) video.currentTime = 0;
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

      } catch (err) {
        console.error('MP4 HLS Player error:', err);
        setError(err instanceof Error ? err.message : 'Failed to load');
        setIsLoading(false);
      }
    }

    loadPlaylist();

    return cleanup;
  }, [configUrl]);

  return (
    <div className="hls-player-container">
      {error && <div className="hls-player-error">{error}</div>}
      {isLoading && (
        <div className="hls-player-loading">
          <div>{status}</div>
        </div>
      )}
      <video
        ref={videoRef}
        controls
        playsInline
        className="hls-player-video"
        style={{ display: isLoading ? 'none' : 'block' }}
      >
        Your browser does not support video playback.
      </video>
      <div className="player-warning">
        This converts MP4 → fMP4 in browser, then plays via HLS. 
        Works on desktop browsers. iOS requires native fMP4 files.
      </div>
    </div>
  );
}
