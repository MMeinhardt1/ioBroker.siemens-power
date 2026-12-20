// Migration from the Modbus adapter (modbus.0, Siemens 7KT1666) to the adapter siemens-power.0
// Type: JavaScript (ioBroker script). Requirement: "Enable command setObject" in the javascript instance.
//
// Steps:
//  1. Start siemens-power.0 once (creates the states), then stop modbus.0.
//     The bridge serves only one client per port - both at the same time on port 5022 does not work.
//  2. Run this script with DRY_RUN = true, check the log, then run it again with DRY_RUN = false.
//  3. In midea-heatpump.0 enter "siemens-power.0.Energie.Wirk_Bezug" as electricity meter.
//
// What the script does: for every register below modbus.0.holdingRegisters the matching state of the new adapter
// is looked up by its address. The InfluxDB setting (including the alias, e.g. SZ_Wirkenergie_Bezug) is moved and
// disabled at the old state. Same alias = Grafana keeps working unchanged.

const DRY_RUN = true;
const OLD = 'modbus.0.holdingRegisters.';
const NEW = 'siemens-power.0.';
const INFLUX = 'influxdb.0';

// bus address -> new state
const TARGET = {
    1: 'Spannung.L1_N', // U_L1N
    3: 'Spannung.L2_N', // U_L2N
    5: 'Spannung.L3_N', // U_L3N
    7: 'Strom.L1', // I_L1
    9: 'Strom.L2', // I_L2
    11: 'Strom.L3', // I_L3
    13: 'Spannung.L1_L2', // U_L1L2
    15: 'Spannung.L2_L3', // U_L2L3
    17: 'Spannung.L3_L1', // U_L3L1
    19: 'Leistung.Wirk_L1', // P_L1
    21: 'Leistung.Wirk_L2', // P_L2
    23: 'Leistung.Wirk_L3', // P_L3
    25: 'Leistung.Blind_L1', // Q_L1
    27: 'Leistung.Blind_L2', // Q_L2
    29: 'Leistung.Blind_L3', // Q_L3
    31: 'Leistung.Schein_L1', // S_L1
    33: 'Leistung.Schein_L2', // S_L2
    35: 'Leistung.Schein_L3', // S_L3
    37: 'Leistungsfaktor.L1', // PF_L1
    39: 'Leistungsfaktor.L2', // PF_L2
    41: 'Leistungsfaktor.L3', // PF_L3
    49: 'Netz.Frequenz', // frequency
    51: 'Spannung.LN_System', // U_LN_Sys
    53: 'Spannung.LL_System', // U_LL_Sys
    57: 'Leistung.Wirk_Gesamt', // P_Sys
    59: 'Leistung.Blind_Gesamt', // Q_Sys
    61: 'Leistung.Schein_Gesamt', // S_Sys
    63: 'Leistungsfaktor.Gesamt', // PF_Sys
    6687: 'Energie.Wirk_Bezug', // E_Bezug
    6689: 'Energie.Wirk_Lieferung', // E_Lieferung
    6691: 'Energie.Blind_Bezug', // Eq_Bezug
    6693: 'Energie.Blind_Lieferung', // Eq_Lieferung
    6697: 'Energie.Teil.Wirk_Bezug', // E_Teil_Bezug
    6699: 'Energie.Teil.Wirk_Lieferung', // E_Teil_Lieferung
    6701: 'Energie.Teil.Blind_Bezug', // Eq_Teil_Bezug
    6703: 'Energie.Teil.Blind_Lieferung', // Eq_Teil_Lieferung
};

(async () => {
    const ids = [];
    $(`state[id=${OLD}*]`).each(id => ids.push(id));
    let moved = 0;
    for (const oldId of ids) {
        const m = oldId.slice(OLD.length).match(/^(\d+)_/);
        const target = m && TARGET[Number(m[1])];
        if (!target) {
            continue;
        }
        const oldObj = await getObjectAsync(oldId);
        const cust = oldObj && oldObj.common && oldObj.common.custom && oldObj.common.custom[INFLUX];
        if (!cust || !cust.enabled) {
            continue;
        }
        const newId = NEW + target;
        if (!(await getObjectAsync(newId))) {
            log(`${newId} missing - start the adapter once`, 'warn');
            continue;
        }
        log(`${DRY_RUN ? '[DRY] ' : ''}${oldId} -> ${newId} (Alias ${cust.aliasId || '-'})`);
        if (!DRY_RUN) {
            await extendObjectAsync(newId, { common: { custom: { [INFLUX]: cust } } });
            await extendObjectAsync(oldId, { common: { custom: { [INFLUX]: { ...cust, enabled: false } } } });
        }
        moved++;
    }
    log(`${DRY_RUN ? '[DRY] ' : ''}${moved} Influx settings moved`);
    stopScript();
})();
