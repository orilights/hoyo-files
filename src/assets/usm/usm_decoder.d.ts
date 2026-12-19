/* tslint:disable */
/* eslint-disable */

export class MpegPlayer {
    free(): void;
    [Symbol.dispose](): void;
    configure(header: Uint8Array, start: number): void;
    finish(): void;
    constructor();
    next_frame(): Uint8ClampedArray | undefined;
    push(data: Uint8Array): void;
    skip_frame(): boolean;
    readonly count: number;
    readonly fps: number;
    readonly height: number;
    readonly width: number;
}

export class SeekIndex {
    free(): void;
    [Symbol.dispose](): void;
    constructor(offset: number, num: number, den: number);
    push(b: Uint8Array): Float64Array;
    set_timeline(codec: string, frame: number): void;
    readonly offset: number;
}

export class UsmStreamDecoder {
    free(): void;
    [Symbol.dispose](): void;
    finish(): any;
    constructor(key: string, codec: string, profile: string, md5?: string | null);
    push(data: Uint8Array): any;
    seek(offset: number, time_ms: number): void;
}

export function export_mkv(data: Uint8Array, key_hex: string, channel: number | null | undefined, flac: Function | null | undefined, profile: string, expected_md5: string): Uint8Array;

export function init(): void;

export function ivf_rate(h: Uint8Array): Uint32Array;

export function probe_video(b: Uint8Array): string;

export function sync_offset(b: Uint8Array): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_mpegplayer_free: (a: number, b: number) => void;
    readonly __wbg_seekindex_free: (a: number, b: number) => void;
    readonly __wbg_usmstreamdecoder_free: (a: number, b: number) => void;
    readonly export_mkv: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => [number, number, number, number];
    readonly init: () => void;
    readonly ivf_rate: (a: number, b: number) => [number, number, number, number];
    readonly mpegplayer_configure: (a: number, b: number, c: number, d: number) => [number, number];
    readonly mpegplayer_count: (a: number) => number;
    readonly mpegplayer_finish: (a: number) => [number, number];
    readonly mpegplayer_fps: (a: number) => number;
    readonly mpegplayer_height: (a: number) => number;
    readonly mpegplayer_new: () => number;
    readonly mpegplayer_next_frame: (a: number) => [number, number, number];
    readonly mpegplayer_push: (a: number, b: number, c: number) => [number, number];
    readonly mpegplayer_skip_frame: (a: number) => [number, number, number];
    readonly mpegplayer_width: (a: number) => number;
    readonly pl_alloc: (a: number) => number;
    readonly pl_resize: (a: number, b: number) => number;
    readonly pl_free: (a: number) => void;
    readonly probe_video: (a: number, b: number) => [number, number, number, number];
    readonly seekindex_new: (a: number, b: number, c: number) => number;
    readonly seekindex_offset: (a: number) => number;
    readonly seekindex_push: (a: number, b: number, c: number) => [number, number, number, number];
    readonly seekindex_set_timeline: (a: number, b: number, c: number, d: number) => void;
    readonly sync_offset: (a: number, b: number) => number;
    readonly usmstreamdecoder_finish: (a: number) => [number, number, number];
    readonly usmstreamdecoder_new: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number, number];
    readonly usmstreamdecoder_push: (a: number, b: number, c: number) => [number, number, number];
    readonly usmstreamdecoder_seek: (a: number, b: number, c: number) => [number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
