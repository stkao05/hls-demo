declare module 'mp4box' {
  interface MP4Track {
    id: number;
    codec: string;
    type: 'video' | 'audio';
    nb_samples: number;
    duration: number;
    timescale: number;
    bitrate: number;
    width?: number;
    height?: number;
    language?: string;
  }

  interface MP4Info {
    duration: number;
    timescale: number;
    isFragmented: boolean;
    isProgressive: boolean;
    hasIOD: boolean;
    brands: string[];
    tracks: MP4Track[];
    videoTracks: MP4Track[];
    audioTracks: MP4Track[];
  }

  interface SegmentOptions {
    nbSamples?: number;
    rapAlignement?: boolean;
  }

  interface ISOFile {
    onReady?: (info: MP4Info) => void;
    onSegment?: (id: number, user: unknown, buffer: ArrayBuffer, sampleNumber: number, isLast: boolean) => void;
    onError?: (error: Error) => void;

    appendBuffer(buffer: ArrayBuffer & { fileStart: number }): number;
    start(): void;
    stop(): void;
    flush(): void;

    setSegmentOptions(trackId: number, user: unknown, options?: SegmentOptions): void;
    initializeSegmentation(): { id: number; user: unknown; buffer: ArrayBuffer }[];

    seek(time: number, useRap?: boolean): { offset: number; time: number };
  }

  export function createFile(): ISOFile;
  export { ISOFile, MP4Info, MP4Track };
}
