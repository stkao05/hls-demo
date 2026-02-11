export interface ClipMetadata {
  url: string;
  duration: number;
}

/**
 * Generates a virtual HLS M3U8 playlist from clip metadata.
 * Uses #EXT-X-DISCONTINUITY tags between clips to signal decoder reset,
 * preventing glitches at clip boundaries.
 */
export function generateM3U8(clips: ClipMetadata[]): string {
  if (clips.length === 0) {
    throw new Error('At least one clip is required');
  }

  // Target duration must be >= longest segment (rounded up)
  const maxDuration = Math.ceil(Math.max(...clips.map((c) => c.duration)));

  const lines: string[] = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    `#EXT-X-TARGETDURATION:${maxDuration}`,
  ];

  clips.forEach((clip, index) => {
    // Add discontinuity tag before each clip except the first
    if (index > 0) {
      lines.push('#EXT-X-DISCONTINUITY');
    }
    lines.push(`#EXTINF:${clip.duration.toFixed(6)},`);
    lines.push(clip.url);
  });

  // Mark as VOD (non-live) content
  lines.push('#EXT-X-ENDLIST');

  return lines.join('\n');
}

/**
 * Creates a Blob URL from the M3U8 playlist string.
 * Remember to call URL.revokeObjectURL() when done to prevent memory leaks.
 */
export function createM3U8BlobUrl(clips: ClipMetadata[]): string {
  const m3u8Content = generateM3U8(clips);
  const blob = new Blob([m3u8Content], { type: 'application/x-mpegURL' });
  return URL.createObjectURL(blob);
}
