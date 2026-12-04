export interface LlamaDevice {
    readonly id: string;
    readonly name: string;
}
/** Parse the device lines of `llama-server --list-devices`. */
export declare function parseDevices(output: string): LlamaDevice[];
/** Throw unless `device` is listed and is an NVIDIA GPU. */
export declare function assertNvidiaDevice(output: string, device: string): LlamaDevice;
export declare function requireNvidiaDevice(command: string, device: string, signal: AbortSignal): Promise<LlamaDevice>;
