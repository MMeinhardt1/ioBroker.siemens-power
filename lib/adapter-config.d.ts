// Extends the AdapterConfig type with the native configuration from io-package.json (type check only).

declare global {
    /** modbus-serial v8 has no constructor type for its CommonJS export */
    type ModbusRTUConstructor = new () => import('modbus-serial');

    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace ioBroker {
        interface AdapterConfig {
            model: string;
            connectionType: 'tcprtu' | 'tcp' | 'serial';
            host: string;
            port: number;
            unitId: number;
            serialPort: string;
            baudRate: number;
            parity: string;
            stopBits: number;
            pollInterval: number;
            timeout: number;
            requestDelay: number;
            retries: number;
            maxBlock: number;
            logRawValues: boolean;
        }
    }
}

export {};
