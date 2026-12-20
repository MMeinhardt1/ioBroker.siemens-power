// Types of the model definitions (type check only, no effect at runtime)

export type RegType = 'U16' | 'S16' | 'U32' | 'S32';

export interface RegisterDef {
    /** protocol address (0-based, as sent on the bus) */
    addr: number;
    key: string;
    type: RegType;
    factor?: number;
    unit?: string;
    /** target state (relative to the instance) */
    state: string;
    /** English name, translated via lib/names.json */
    name: string;
    role: string;
    /** meter reading (for the daily/monthly/yearly values) */
    counter?: 'import' | 'export';
    group?: 'live' | 'settings';
    desc?: string;
}

export interface ModelDef {
    id: string;
    label: string;
    manufacturer: string;
    registers: RegisterDef[];
    /** addresses the device rejects */
    invalidAddresses: number[];
    /** largest number of registers per request the device handles */
    maxBlock: number;
    /** gaps up to this size may be read along (the device returns 0 there) */
    maxGap: number;
}
