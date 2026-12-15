// The SmartDataHELIOS deployment serves the imported observations at this site.
// Only request timestamps for records that actually contain the relevant payload.
const recordsUrl = '/SmartDataHELIOS/smartdata/records/';
const sources = [
    {id: 12, name: 'ASI 16515', collection: 'rosenheim_th_asi16515', field: 'path'},
    {id: 13, name: 'Suntracker · MS-80SH A', collection: 'rosenheim_th_suntracker', field: 'bestrahlung_solms80sh_a'},
    {id: 90, name: 'Satellit · IR_108', collection: 'rosenheim_satelitedata', field: 'IR_108', raster: true}
];

// Archive windows in Rosenheim summer time. The Suntracker column stores local
// timestamps without offset, the camera and satellite return offset timestamps.
const windows = {
    camera: '2026-06-15T12:00:00',
    satellite: '2025-05-16T06:00:00'
};
const minute = 60000;
const limit = 720;
const cache = new Map();

function occupiedMinutes(records, start) {
    const minutes = new Set();
    for (const {ts} of records) {
        const time = Date.parse(/(?:Z|[+-]\d\d:\d\d)$/.test(ts) ? ts : ts + '+02:00');
        const offset = Math.floor((time - start) / minute);
        if (!Number.isInteger(offset) || offset < 0 || offset >= 60)
            throw new Error('HELIOS: ' + ts);
        minutes.add(offset);
    }
    const coverage = [];
    for (const offset of [...minutes].sort((a, b) => a - b)) {
        const from = start + offset * minute;
        const previous = coverage[coverage.length - 1];
        if (previous && previous.until === from)
            previous.until += minute;
        else
            coverage.push({from, until: from + minute});
    }
    return coverage;
}

function localArchiveTime(epoch) {
    // Both configured archive hours lie in CEST (UTC+02:00).
    return new Date(epoch + 2 * 3600000).toISOString().slice(0, 19);
}

async function readTimes(source, from, until, size, signal) {
    const params = new URLSearchParams({storage: 'smartmonitoring', includes: 'ts',
        size: String(size), order: 'ts,asc'});
    params.append('filter', 'ts,ge,' + localArchiveTime(from));
    params.append('filter', 'ts,lt,' + localArchiveTime(until));
    params.append('filter', source.field + ',nis');
    const response = await fetch(recordsUrl + source.collection + '?' + params, {signal});
    if (!response.ok)
        throw new Error(source.name + ' · HTTP ' + response.status);
    const data = await response.json();
    if (!Array.isArray(data.records) || data.errors?.length)
        throw new Error(source.name + ' · ' + (data.errors || ['HELIOS']).join(' '));
    return data.records;
}

async function readRasterMinutes(source, start, end, signal) {
    // Thousands of pixels can share a timestamp. SmartData applies size before
    // unique, so a capped GROUP BY can silently omit entire later acquisitions.
    // Seek straight to the next minute after the earliest available pixel.
    const records = [];
    let from = start;
    for (let request = 0; request < 8 && from < end; request++) {
        const [record] = await readTimes(source, from, end, 1, signal);
        if (!record)
            return records;
        const ts = Date.parse(record.ts);
        if (!(ts >= from && ts < end))
            throw new Error(source.name + ' · ' + record.ts);
        records.push(record);
        from = (Math.floor(ts / minute) + 1) * minute;
    }
    if (from < end)
        throw new Error(source.name + ' · HELIOS request limit');
    return records;
}

export async function loadHeliosWindow(key) {
    if (cache.has(key))
        return cache.get(key);
    const localStart = windows[key];
    if (!localStart)
        throw new Error('HELIOS: ' + key);
    const start = Date.parse(localStart + '+02:00');
    const end = start + 60 * minute;
    const rows = [];
    const signal = AbortSignal.timeout(30000);
    for (const source of sources) {
        const records = source.raster ? await readRasterMinutes(source, start, end, signal)
            : await readTimes(source, start, end, limit + 1, signal);
        if (records.length > limit)
            throw new Error(source.name + ' · > ' + limit + ' timestamps');
        rows.push({id: source.id, name: source.name, coverage: occupiedMinutes(records, start)});
    }
    const result = {start, end, rows, bucket: 'minute', step: 5, timeZone: 'Europe/Berlin',
        buckets: Array.from({length: 12}, (_, i) => start + i * 5 * minute)};
    cache.set(key, result);
    return result;
}
