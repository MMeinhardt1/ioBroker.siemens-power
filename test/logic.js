'use strict';

const assert = require('node:assert');
const { buildBlocks, decode } = require('../lib/decoder');
const { Statistics } = require('../lib/statistics');
const { MODELS } = require('../lib/models');
const { lookup, LANGUAGES } = require('../lib/i18n');

describe('Model 7KT1666', () => {
    const m = MODELS[0];
    it('bus addresses = manual - 1, unique states', () => {
        assert.strictEqual(m.registers.find(r => r.key === 'P_Sys').addr, 57);
        assert.strictEqual(m.registers.find(r => r.key === 'E_Bezug').addr, 6687);
        const s = m.registers.map(r => r.state);
        assert.strictEqual(new Set(s).size, s.length);
    });
    it('blocks respect the 32 register limit', () => {
        const b = buildBlocks(m.registers, { maxGap: m.maxGap, maxQty: m.maxBlock, invalid: new Set() });
        b.forEach(x => assert.ok(x.qty <= 32, `${x.start}+${x.qty}`));
        assert.ok(b.length <= 4, `${b.length} Bloecke`);
    });
    it('decodes active power (S32) and meter reading (Wh -> kWh)', () => {
        const p = m.registers.find(r => r.key === 'P_Sys');
        assert.strictEqual(decode(p, [0xffff, 0xfc18], 57).value, -10);
        const e = m.registers.find(r => r.key === 'E_Bezug');
        assert.strictEqual(decode(e, [0x0001, 0x86a0], 6687).value, 100);
    });
});

describe('Consumption statistics', () => {
    function make() {
        const out = {};
        return { s: new Statistics((rel, val) => (out[rel] = val)), out };
    }
    it('today/yesterday, month, year', () => {
        const { s, out } = make();
        s.onCounter('import', 1000);
        s.update(new Date(2026, 10, 30, 23, 0).getTime());
        s.onCounter('import', 1012.5);
        s.update(new Date(2026, 10, 30, 23, 59).getTime());
        assert.strictEqual(out['Verbrauch.Bezug_heute'], 12.5);
        s.onCounter('import', 1013);
        s.update(new Date(2026, 11, 1, 0, 1).getTime());
        assert.strictEqual(out['Verbrauch.Bezug_gestern'], 13);
        assert.strictEqual(out['Verbrauch.Bezug_Vormonat'], 13);
        assert.strictEqual(out['Verbrauch.Bezug_heute'], 0);
        assert.strictEqual(out['Verbrauch.Bezug_Jahr'], 13);
    });
    it('ignores a single smaller meter value, restores start values', () => {
        const { s, out } = make();
        const now = new Date(2026, 10, 15, 12).getTime();
        s.restore({ 'Verbrauch.Intern.Bezug_Start_Tag': 990, 'Verbrauch.Intern.Bezug_Zeitraum_Tag': '2026-11-15' });
        s.onCounter('import', 1000);
        s.onCounter('import', 0);
        s.update(now);
        assert.strictEqual(out['Verbrauch.Bezug_heute'], 10);
    });
});

describe('Translations of object names', () => {
    it('every object name has all languages', () => {
        /** @type {string[]} */
        const names = MODELS.flatMap(m => m.registers.map(r => r.name));
        const stats = new Statistics((_rel, _val, name) => names.push(name));
        stats.onCounter('import', 10);
        stats.onCounter('export', 5);
        stats.update(Date.UTC(2026, 0, 15, 12));
        names.push(
            'Voltage',
            'Current',
            'Power',
            'Power factor',
            'Grid',
            'Energy',
            'Partial counters',
            'Consumption',
            'Internal',
            'Selected model',
            'Modbus requests since start',
            'Missing answers since start',
            'Of these answered on the second attempt',
            'Requests without answer (even after retry)',
            'Time of the last missing answer',
            'Duration of the last poll cycle',
            'Longest response time in the last poll cycle',
        );
        const missing = [];
        for (const name of new Set(names)) {
            const t = lookup(name);
            for (const lang of LANGUAGES) {
                if (!t || !t[lang]) {
                    missing.push(`${name} (${lang})`);
                }
            }
        }
        assert.deepStrictEqual(missing, []);
    });
});

describe('Names of versions before 0.4.0', () => {
    it('every old German name maps to a translated English name', () => {
        /** @type {Record<string, string>} */
        const legacy = require('../lib/legacy-names.json');
        const missing = Object.entries(legacy).filter(([, en]) => !lookup(en));
        assert.deepStrictEqual(missing, []);
    });
});
