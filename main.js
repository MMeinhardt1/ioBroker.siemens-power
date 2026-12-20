'use strict';

/*
 * ioBroker.siemens-power
 * Siemens SENTRON 7KT PAC1600 energy meter via Modbus (RTU over TCP, Modbus TCP or RS-485).
 */

const utils = require('@iobroker/adapter-core');
const ModbusConnection = require('./lib/modbus');
const { buildBlocks, decode } = require('./lib/decoder');
const { getModel } = require('./lib/models');
const { Statistics } = require('./lib/statistics');
const { translateName } = require('./lib/i18n');

/** German names of versions before 0.4.0 -> English names, used once by _migrateNames() */
const LEGACY_NAMES = /** @type {Record<string, string>} */ (require('./lib/legacy-names.json'));

/** English names of the folders (IDs stay German for compatibility) */
const FOLDER_NAMES = /** @type {Record<string, string>} */ ({
    Spannung: 'Voltage',
    Strom: 'Current',
    Leistung: 'Power',
    Leistungsfaktor: 'Power factor',
    Netz: 'Grid',
    Energie: 'Energy',
    'Energie.Teil': 'Partial counters',
    Verbrauch: 'Consumption',
    'Verbrauch.Intern': 'Internal',
});

/**
 * Check an IPv4 address or host name (same rule as the validator in admin/jsonConfig.json).
 *
 * @param {string} host - cleaned-up host
 * @returns {boolean} true if usable
 */
function isValidHost(host) {
    const ipv4 = /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
    const name =
        /^(?=.{1,253}$)(?!\d+(\.\d+)*$)([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
    return ipv4.test(host) || name.test(host);
}

const STAT_TICK_MS = 60_000;
const RECONNECT_AFTER_FAILURES = 3;

/**
 * Adapter for Siemens 7KT energy meters.
 */
class Siemens7kt extends utils.Adapter {
    /**
     * @param {Partial<utils.AdapterOptions>} [options] - adapter options
     */
    constructor(options) {
        super({ ...options, name: 'siemens-power' });
        /** @type {ModbusConnection | null} */
        this.modbus = null;
        /** @type {import('./lib/models/types').ModelDef | undefined} */
        this.model = undefined;
        /** @type {Statistics | null} */
        this.stats = null;
        this._stopped = false;
        this._pollTimer = null;
        this._tickTimer = null;
        /** blocks whose last read failed (to log a recurring error only once at warn level) */
        this._blockErrors = new Set();
        /** @type {Set<number>} */
        this._invalid = new Set();
        this._last = new Map();
        this._objects = new Map();
        /** values changed in the current poll cycle (for the debug summary) */
        this._changed = 0;

        this.on('ready', this.onReady.bind(this));
        this.on('unload', this.onUnload.bind(this));
    }

    /**
     * The adapter has started.
     */
    async onReady() {
        const cfg = this.config;
        // tolerate typos such as "192.168.1.10," or " http://host/"
        cfg.host = String(cfg.host || '')
            .trim()
            .replace(/^[a-z]+:\/\//i, '')
            .replace(/^[\s,;]+|[\s,;/]+$/g, '');
        await this.setStateAsync('info.connection', { val: false, ack: true });
        this.model = getModel(cfg.model);
        if (!this.model) {
            this.log.error(`Unknown model "${cfg.model}" - please select a model in the instance settings`);
            return;
        }
        if (cfg.connectionType !== 'serial' && !isValidHost(cfg.host)) {
            this.log.warn(
                cfg.host
                    ? `Invalid IP address / host name "${cfg.host}" – please check the instance configuration`
                    : 'No IP address configured – please configure the instance',
            );
            return;
        }
        this.log.info(`Model: ${this.model.label}`);
        this.model.invalidAddresses.forEach(a => this._invalid.add(a));

        await this._createObjects();
        await this._migrateNames();

        this.stats = new Statistics((rel, val, name, unit, role) => this._put(rel, val, { name, unit, role }));
        await this._restoreStatistics();

        this.modbus = new ModbusConnection(
            {
                connectionType: cfg.connectionType || 'tcprtu',
                host: cfg.host,
                port: Number(cfg.port) || 502,
                serialPort: cfg.serialPort,
                baudRate: Number(cfg.baudRate) || 9600,
                parity: cfg.parity || 'none',
                stopBits: Number(cfg.stopBits) || 1,
                unitId: Number(cfg.unitId) || 1,
                timeout: Number(cfg.timeout) || 3000,
                requestDelay: Math.max(0, Number(cfg.requestDelay) || 0),
                retries: Math.max(0, Math.min(3, Number(cfg.retries ?? 1))),
            },
            this,
        );
        this._tickTimer = this.setInterval(() => this.stats && this.stats.update(), STAT_TICK_MS);
        await this._connectAndPoll();
    }

    /**
     * Create the states for all registers.
     */
    async _createObjects() {
        for (const reg of this.model.registers) {
            await this._ensureObject(
                reg.state,
                { name: reg.name, type: 'number', role: reg.role, unit: reg.unit, read: true, write: false },
                { register: reg.addr, manualAddress: reg.addr + 1 },
            );
        }
        const info = [
            ['info.model', 'Selected model', 'string', 'info.name'],
            ['info.requests', 'Modbus requests since start', 'number', 'value'],
            ['info.timeouts', 'Missing answers since start', 'number', 'value'],
            ['info.retriesOk', 'Of these answered on the second attempt', 'number', 'value'],
            ['info.failures', 'Requests without answer (even after retry)', 'number', 'value'],
            ['info.lastTimeout', 'Time of the last missing answer', 'number', 'date'],
            ['info.cycleMs', 'Duration of the last poll cycle', 'number', 'value'],
            ['info.responseMsMax', 'Longest response time in the last poll cycle', 'number', 'value'],
        ];
        for (const [id, name, type, role] of info) {
            await this._ensureObject(id, {
                name,
                type: /** @type {ioBroker.CommonType} */ (type),
                role,
                read: true,
                write: false,
                unit: id === 'info.cycleMs' || id === 'info.responseMsMax' ? 'ms' : undefined,
            });
        }
        await this.setStateAsync('info.model', { val: this.model.label, ack: true });
    }

    /**
     * Versions before 0.4.0 created objects with German names (plain strings). Replace them once with the
     * English name translated into all languages. Names that are already translated or were changed by the
     * user are not touched.
     */
    async _migrateNames() {
        const prefix = `${this.namespace}.`;
        const list = await this.getObjectListAsync({ startkey: prefix, endkey: `${prefix}\u9999` });
        let count = 0;
        for (const row of list.rows) {
            const obj = row.value;
            const name = obj && obj.common ? obj.common.name : undefined;
            if (typeof name !== 'string') {
                continue;
            }
            const rel = row.id.slice(prefix.length);
            const en = (obj.type === 'folder' && FOLDER_NAMES[rel]) || LEGACY_NAMES[name] || name;
            const translated = translateName(en);
            if (translated === name) {
                continue;
            }
            await this.extendObjectAsync(rel, { common: { name: translated } });
            count++;
        }
        if (count) {
            this.log.info(`Translated the names of ${count} existing objects`);
        }
    }

    /**
     * Create or update an object (and missing folders above it), once per ID and start.
     *
     * @param {string} id - relative ID
     * @param {Partial<ioBroker.StateCommon>} common - common
     * @param {object} [native] - native
     * @returns {Promise<void>}
     */
    _ensureObject(id, common, native) {
        let p = this._objects.get(id);
        if (!p) {
            p = (async () => {
                const parts = id.split('.');
                for (let i = 1; i < parts.length; i++) {
                    const fid = parts.slice(0, i).join('.');
                    if (fid === 'info' || this._objects.has(`#${fid}`)) {
                        continue;
                    }
                    this._objects.set(`#${fid}`, Promise.resolve());
                    await this.extendObjectAsync(fid, {
                        type: 'folder',
                        common: { name: translateName(FOLDER_NAMES[fid] || parts[i - 1]) },
                        native: {},
                    });
                }
                const c = { ...common };
                if (c.name !== undefined) {
                    c.name = translateName(c.name);
                }
                if (!c.unit) {
                    delete c.unit;
                }
                await this.extendObjectAsync(id, {
                    type: 'state',
                    common: /** @type {ioBroker.StateCommon} */ (c),
                    native: native || {},
                });
            })();
            this._objects.set(id, p);
        }
        return p;
    }

    /**
     * Write a calculated value (creating the object if needed), only when it changed.
     *
     * @param {string} rel - relative ID
     * @param {ioBroker.StateValue} val - value
     * @param {{ name: string, unit?: string, role?: string }} meta - description
     */
    _put(rel, val, meta) {
        if (this._last.get(rel) === val) {
            return;
        }
        this._last.set(rel, val);
        const type = typeof val === 'number' ? 'number' : typeof val === 'boolean' ? 'boolean' : 'string';
        this._ensureObject(rel, {
            name: meta.name,
            type,
            role: meta.role || 'value',
            unit: meta.unit,
            read: true,
            write: false,
        })
            .then(() => this.setStateAsync(rel, { val, ack: true }))
            .catch(e => this.log.warn(`State ${rel}: ${e.message}`));
    }

    /**
     * Write the value of an existing state, only when it changed.
     *
     * @param {string} rel - relative ID
     * @param {ioBroker.StateValue} val - value
     */
    _set(rel, val) {
        if (this._last.get(rel) === val) {
            return;
        }
        this._last.set(rel, val);
        this._changed++;
        this.setStateAsync(rel, { val, ack: true }).catch(e => this.log.warn(`State ${rel}: ${e.message}`));
    }

    /**
     * Read the start values of the consumption statistics from the own states.
     */
    async _restoreStatistics() {
        try {
            const states = await this.getStatesAsync('Verbrauch.Intern.*');
            /** @type {Record<string, ioBroker.StateValue>} */
            const rel = {};
            for (const [id, st] of Object.entries(states || {})) {
                if (st) {
                    rel[id.slice(this.namespace.length + 1)] = st.val;
                }
            }
            this.stats.restore(rel);
        } catch (e) {
            this.log.warn(`Could not restore the consumption values: ${e.message}`);
        }
    }

    /**
     * Connect and start polling (retry after 30 s on errors).
     */
    async _connectAndPoll() {
        if (this._stopped) {
            return;
        }
        const ok = await this.modbus.connect();
        if (this._stopped) {
            return;
        }
        await this.setStateAsync('info.connection', { val: ok, ack: true });
        if (ok) {
            this.log.info(
                `Connected to ${this.config.connectionType === 'serial' ? this.config.serialPort : `${this.config.host}:${this.config.port}`}`,
            );
            this._poll();
        } else {
            this._pollTimer = this.setTimeout(() => this._connectAndPoll(), 30_000);
        }
    }

    /**
     * One poll cycle.
     */
    async _poll() {
        if (this._stopped) {
            return;
        }
        const pollMs = Math.max(2, Number(this.config.pollInterval) || 10) * 1000;
        const t0 = Date.now();
        const blocks = buildBlocks(this.model.registers, {
            maxGap: this.model.maxGap,
            maxQty: Math.max(2, Math.min(this.model.maxBlock, Number(this.config.maxBlock) || this.model.maxBlock)),
            invalid: this._invalid,
        });
        let okBlocks = 0;
        this._changed = 0;
        for (const b of blocks) {
            if (this._stopped) {
                return;
            }
            if (await this._readBlock(b)) {
                okBlocks++;
            }
            if (!this.modbus.connected || this.modbus.stats.consecutiveFailures >= RECONNECT_AFTER_FAILURES) {
                break;
            }
        }
        const maxMs = this.modbus.takeMaxResponseMs();
        this.log.debug(
            `Cycle: ${okBlocks}/${blocks.length} blocks ok, ${this._changed} values changed, ` +
                `${Date.now() - t0} ms, slowest answer ${maxMs} ms`,
        );
        this._set('info.responseMsMax', maxMs);
        this.stats.update();
        const s = this.modbus.stats;
        this._set('info.requests', s.requests);
        this._set('info.timeouts', s.timeouts);
        this._set('info.retriesOk', s.retriesOk);
        this._set('info.failures', s.failures);
        if (s.lastTimeout) {
            this._set('info.lastTimeout', s.lastTimeout);
        }
        this._set('info.cycleMs', Date.now() - t0);

        if (!this.modbus.connected || this.modbus.stats.consecutiveFailures >= RECONNECT_AFTER_FAILURES) {
            this.log.warn(`Meter does not answer (${s.consecutiveFailures} requests without answer) - reconnecting`);
            await this.setStateAsync('info.connection', { val: false, ack: true });
            await this.modbus.disconnect();
            this._pollTimer = this.setTimeout(() => this._connectAndPoll(), 5_000);
            return;
        }
        this._pollTimer = this.setTimeout(() => this._poll(), Math.max(500, pollMs - (Date.now() - t0)));
    }

    /**
     * Read a block; on "Illegal Data Address" read the registers one by one and remember rejected addresses.
     *
     * @param {{ start: number, qty: number, regs: import('./lib/models/types').RegisterDef[] }} b - block
     * @returns {Promise<boolean>} true if all registers were read
     */
    async _readBlock(b) {
        try {
            const data = await this.modbus.readHolding(b.start, b.qty);
            this._blockErrors.delete(`${b.start}-${b.start + b.qty - 1}`);
            if (this.config.logRawValues) {
                this.log.debug(`Raw ${b.start}-${b.start + b.qty - 1}: ${data.join(' ')}`);
            }
            for (const reg of b.regs) {
                const d = decode(reg, data, b.start);
                if (d) {
                    this._set(reg.state, d.value);
                    if (reg.counter) {
                        this.stats.onCounter(reg.counter, d.value);
                    }
                }
            }
            return true;
        } catch (err) {
            if (err.kind === 'illegal' && b.regs.length > 1) {
                this.log.info(`Block ${b.start}-${b.start + b.qty - 1} rejected - reading registers one by one`);
                let all = true;
                for (const reg of b.regs) {
                    all = (await this._readBlock({ start: reg.addr, qty: 2, regs: [reg] })) && all;
                }
                return all;
            }
            if (err.kind === 'illegal') {
                this._invalid.add(b.regs[0].addr);
                this.log.warn(
                    `Register ${b.regs[0].addr} (${b.regs[0].key}) is rejected by the meter and will no longer be read`,
                );
                return false;
            }
            if (err.kind === 'timeout') {
                this.log.debug(`Block ${b.start}-${b.start + b.qty - 1}: no answer`);
            } else {
                const key = `${b.start}-${b.start + b.qty - 1}`;
                if (this._blockErrors.has(key)) {
                    this.log.debug(`Block ${key}: ${err.message}`);
                } else {
                    this._blockErrors.add(key);
                    this.log.warn(`Block ${key}: ${err.message} (repeated errors are logged at debug level)`);
                }
            }
            return false;
        }
    }

    /**
     * @param {() => void} callback - callback
     */
    async onUnload(callback) {
        this._stopped = true;
        try {
            if (this._pollTimer) {
                this.clearTimeout(this._pollTimer);
            }
            if (this._tickTimer) {
                this.clearInterval(this._tickTimer);
            }
            if (this.modbus) {
                await this.modbus.disconnect();
            }
            await this.setStateAsync('info.connection', { val: false, ack: true });
        } catch {
            // ignore
        } finally {
            callback();
        }
    }
}

if (require.main !== module) {
    module.exports = options => new Siemens7kt(options);
} else {
    new Siemens7kt();
}
