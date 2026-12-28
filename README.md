![Logo](admin/siemens-power.png)

# ioBroker.siemens-power

**[Deutsche Dokumentation](docs/de/README.md)**

ioBroker adapter for Siemens SENTRON 7KT PAC1600 energy meters via Modbus – directly over RS-485, via Modbus TCP, or as RTU frames over TCP (e.g. an ESP32 bridge running `stream_server`).

## Supported models

| Model                                       | Status |
| ------------------------------------------- | ------ |
| Siemens 7KT1666 (3-phase, 80 A, Modbus RTU) | tested |

Other devices of the series (e.g. 7KT1665 for current transformers or the single-phase 7KT1661) have their own register tables. They can be added as a new file in `lib/models/`, registered in `lib/models/index.js` and in the dropdown in `admin/jsonConfig.json`.

## Notes on the 7KT1666

- **Addresses:** on the bus, the manual's addresses **minus 1** apply (verified by scanning a real device). The model file already contains the bus addresses.
- **Block size:** the device answers at most about 32 registers per request. The adapter respects this.
- **Factory settings:** address 1, 9600 baud, 8N1, Modbus RTU (P8-01 … P8-05).
- **Export:** to also count energy fed back (PV, battery), set **P1-02 = ON** on the meter.

## Data points

| Folder            | Content                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `Spannung`        | voltage L1-N, L2-N, L3-N, L1-L2, L2-L3, L3-L1, system averages                                       |
| `Strom`           | current L1, L2, L3                                                                                   |
| `Leistung`        | active, reactive and apparent power per phase and total                                              |
| `Leistungsfaktor` | power factor per phase and total                                                                     |
| `Netz.Frequenz`   | grid frequency                                                                                       |
| `Energie`         | meter readings active/reactive energy import/export (kWh/kvarh), partial counters                    |
| `Verbrauch`       | import and export today/yesterday, month/previous month, year/previous year; persist across restarts |
| `info`            | connection, requests, missing answers, cycle duration                                                |

State IDs are German (e.g. `Spannung.L1_N`), so existing scripts, Node-RED flows and InfluxDB/Grafana queries keep working. The object names are shown in all 11 ioBroker languages.

If an answer is missing, the request is repeated without closing the connection. The adapter only reconnects after 3 unanswered requests in a row.

## Migration from the ioBroker modbus adapter

`tools/migrate-from-modbus.js` (ioBroker JavaScript script) copies the InfluxDB settings, keeping the same aliases, from `modbus.0.holdingRegisters.*` to the new data points. Grafana keeps working unchanged. Run it once with `DRY_RUN = true` first.

## Troubleshooting

Set the instance log level to **debug** to see:

- every Modbus request with its response time (`FC03 104+16: ok in 87 ms`), missing answers and retries,
- one summary line per poll cycle (`Cycle: 22/22 blocks ok, 5 values changed, 1450 ms, slowest answer 120 ms`),
- with the option _Log raw register values_ additionally every received block as raw numbers.

The states under `info.*` (requests, timeouts, retries, cycle duration, slowest answer) are always available.

## Installation

```bash
iob url https://github.com/MMeinhardt1/ioBroker.siemens-power
```

Then add an instance in ioBroker Admin under Adapters. The adapter is not listed in the official ioBroker repository yet.

## Changelog

### **WORK IN PROGRESS**

- Docs: installation without `iob add`, the adapter is not in the official repository yet

### 0.4.1 (2026-12-20)

- Existing objects with the German names of older versions are translated once at start (no need to wait for the next daily or monthly value)
- `info` and `info.connection` have translated names

### 0.4.0 (2026-12-20)

- Object names (states and folders) are now translated into all 11 ioBroker languages; state IDs are unchanged
- All code comments and log messages are now in English
- A repeatedly failing read block is logged as a warning only once, then on debug level until it works again
- Dev: release-script configuration (`.releaseconfig.json`), `AGENTS.md`, `DEVELOPMENT.md`; German documentation moved to `docs/de/README.md`; migration script renamed to `tools/migrate-from-modbus.js`

### 0.3.0 (2026-12-19)

- The wait between Modbus requests now uses the adapter's built-in `delay()`
- Dev: tests also run with Node.js 26; `@alcalzone/release-script-plugin-license` 5.2.2; Dependabot configuration added

### 0.2.2 (2026-12-11)

- Tested with js-controller 8.0 (integration tests pass against 8.0.x)
- Dev: updated `@iobroker/testing` to 6.3.4, which supports js-controller 8 (5.x failed with `iobroker.json: ENOENT` because js-controller 8 sets itself up on first start)

### 0.2.1 (2026-11-17)

- Translations of the admin interface (`admin/i18n`) and of title, description and news in `io-package.json` for es, fr, it, nl, pl, pt, ru, uk and zh-cn (previously English text in these languages)

### 0.2.0 (2026-11-16)

- Adapter renamed from `siemens-7kt1666` to `siemens-power` (repository `ioBroker.siemens-power`); data points are now `siemens-power.0.*`
- Detailed debug logging: response time of every request, one summary line per poll cycle, optional raw register dump (new option _Log raw register values_)
- New state `info.responseMsMax` (slowest answer in the last poll cycle)
- IP address / host name is checked in the admin UI (cannot be saved when invalid) and cleaned up at start-up (e.g. a trailing comma)
- New instances are created disabled, so they do not start before they are configured
- A GitHub release with these notes is created automatically for every new version (no npm publishing)

### 0.1.0 (2026-11-15)

- Initial release: Siemens 7KT1666, consumption per day/month/year

## License

MIT License

Copyright (c) 2026 MMeinhardt1

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
