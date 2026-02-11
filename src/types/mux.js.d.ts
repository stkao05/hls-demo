declare module 'mux.js' {
  namespace mp4 {
    interface TransmuxerOptions {
      keepOriginalTimestamps?: boolean;
      remux?: boolean;
    }

    interface TransmuxedSegment {
      type: 'video' | 'audio' | 'combined';
      data: Uint8Array;
      initSegment?: Uint8Array;
    }

    class Transmuxer {
      constructor(options?: TransmuxerOptions);
      on(event: 'data', callback: (segment: TransmuxedSegment) => void): void;
      on(event: 'done', callback: () => void): void;
      push(data: Uint8Array): void;
      flush(): void;
      reset(): void;
    }
  }

  export = muxjs;
  export as namespace muxjs;
}
