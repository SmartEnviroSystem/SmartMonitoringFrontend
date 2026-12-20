import {openMenu} from './navigation.js';
import {getText, buildSeries, rowMessages, notCheckedText, errorText, requestOverview, bucketLabels, renderHeatmap, renderComponent, runWhenPreselected} from '../analysis/overviewdata.js?v=20261214';

// Data availability: when the selected devices have values, and when all of them
// have values at the same time. SmartDataLyser delivers the exact periods with
// values per device, the common periods are calculated here.
var availabilityOptions = {
    sourceId: 'availability_source',
    gridId: 'availability_grid',
    timelineId: 'availability_timeline',
    // Height of one row of the timeline in pixels
    timelineRowHeight: 34
};

// Last answer, needed to zoom into a clicked cell
var availabilityState = {
    result: null,
    names: {},
    // Devices that could not be checked, with their message, and the selected devices in order
    notChecked: [],
    order: [],
    labels: [],
    requestNo: 0,
    // Ids of the devices hidden with the eye button, they stay hidden when paging
    hidden: new Set()
};

// Id of the row with the common periods, the first row of the Heatmap
const COMMON_ID = 0;

function setStatus(message, loading = false) {
    document.querySelector('.availability_status').textContent = message || '';
    document.querySelector('.availability_loading').hidden = !loading;
}

function getCategories() {
    return {
        normal: {label: getText('data_availability_available', 'Data available'), color: '#008566'},
        partial: {label: getText('data_availability_partial', 'Partly with gaps'), color: '#ffb000'},
        common: {label: getText('data_availability_common', 'All at the same time'), color: '#2356a1', icon: 'link'},
        commonpartial: {label: getText('data_availability_commonpartial', 'Partial overlap'), color: '#cc79a7', icon: 'link'}
    };
}

function toPeriods(coverage) {
    return (coverage || []).map(period => [new Date(period.from).getTime(), new Date(period.until).getTime()]);
}

function intersect(first, second) {
    let common = [];
    // Coverage intervals are sorted and disjoint. Scan both lists once.
    let i=0, j=0;
    while (i<first.length && j<second.length) {
        const from=Math.max(first[i][0],second[j][0]);
        const until=Math.min(first[i][1],second[j][1]);
        if (from<until) common.push([from,until]);
        if (first[i][1]<second[j][1]) i++;
        else j++;
    }
    return common;
}

/**
 * @returns Share of the bucket the periods cover, from 0 to 1
 */
function coveredShare(periods, from, until) {
    let covered = 0;
    for (let [periodFrom, periodUntil] of periods)
        covered += Math.max(0, Math.min(periodUntil, until) - Math.max(periodFrom, from));
    return until > from ? Math.min(1, covered / (until - from)) : 0;
}

/**
 * Sets the cells of a Heatmap row: full if the periods cover the whole bucket,
 * partial if they cover a part, otherwise undefined (no data).
 * If shares is given, the share of partial cells is noted there, key: id|label.
 */
function fillCells(set, periods, labels, bounds, full, partial, shares = null) {
    labels.forEach(function (label, index) {
        let share = coveredShare(periods, bounds[index][0], bounds[index][1]);
        set[label] = share === 1 ? full : share > 0 ? partial : undefined;
        if (shares && share > 0 && share < 1)
            shares.set(set.id + '|' + label, share);
    });
}

/**
 * @returns Percentage rounded down, so a cell with a gap never shows 100%
 */
function percentText(share) {
    return share < 0.01 ? '<1%' : Math.floor(share * 100) + '%';
}

/**
 * Seconds are shown when they are not 0, otherwise short gaps would look like one point in time.
 */
function formatTime(time) {
    let date = new Date(time);
    let format = {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'};
    if (date.getSeconds() !== 0)
        format.second = '2-digit';
    return date.toLocaleString(undefined, format);
}

/**
 * Draws the Heatmap from the last answer.
 */
async function renderAvailability() {
    let result = availabilityState.result;
    let labels = bucketLabels(result.buckets, result.bucket);
    availabilityState.labels = labels;
    let start = new Date(result.start).getTime();
    let end = new Date(result.end).getTime();
    // A bucket only counts inside the selected period
    let bounds = result.buckets.map((value, index) => [
            Math.max(new Date(value).getTime(), start),
            Math.min(index + 1 < result.buckets.length ? new Date(result.buckets[index + 1]).getTime() : end, end)]);
    // The key of every column is always set, also for no data (undefined),
    // otherwise the Heatmap drops columns
    let shares = new Map();
    let rows = result.rows.map(function (row) {
        let set = {id: row.id, name: availabilityState.names[row.id] || row.name};
        fillCells(set, toPeriods(row.coverage), labels, bounds, 'normal', 'partial', shares);
        return set;
    });
    // Devices without data table show their message instead of the tiles, they have no eye
    // button and do not count for the common periods
    for (let device of availabilityState.notChecked) {
        let set = {id: device.id, name: device.name};
        labels.forEach(label => set[label] = undefined);
        rows.push(set);
    }
    let position = Object.fromEntries(availabilityState.order.map((device, index) => [device.id, index]));
    rows.sort((first, second) => position[first.id] - position[second.id]);
    // Hidden devices do not count for the common periods
    let shown = result.rows.filter(row => !availabilityState.hidden.has(row.id));
    let common = shown.length ? shown.map(row => toPeriods(row.coverage)).reduce(intersect) : [];
    if (result.rows.length > 1) {
        let set = {id: COMMON_ID, name: getText('data_availability_common', 'All at the same time')};
        // Without percentages, they are only shown for the devices
        fillCells(set, common, labels, bounds, 'common', 'commonpartial');
        rows.unshift(set);
    }
    // Full width as in the anomaly overview, every device row gets an eye button.
    // The top left cell names the columns (month, day, hour), partly covered device cells show their percentage.
    await renderHeatmap(availabilityOptions.gridId, document.querySelector('.availability_result'), rows, labels, getCategories(), {
        fillWidth: true, rowToggle: result.rows.map(row => row.id), hiddenRows: [...availabilityState.hidden],
        cornerLabel: getText('data_bucket_' + result.bucket, result.bucket),
        rowMessages: rowMessages(availabilityState.notChecked, result.rows),
        cellText: function (set, label) {
            let share = shares.get(set.id + '|' + label);
            return share === undefined ? null : percentText(share);
        }
    });
    await renderTimeline(result, shown, common, rows, bounds);
}



/**
 * Draws the exact periods with data as timeline: one row per shown device
 * (and the common periods), one bar per period, the time on top.
 *
 * @param {Object} result Answer of SmartDataLyser
 * @param {Object[]} shown Rows of the devices that are not hidden
 * @param {Number[][]} common Common periods [from, until] in milliseconds
 */
async function renderTimeline(result, shown, common, rows, bounds) {
    let categories = getCategories();
    let sets = [];
    // A row without periods gets one set without period, so it is still shown
    let addRow = function (id, periods) {
        const row = rows.find(row => row.id === id);
        const first = sets.length;
        // Clip the observed intervals to each cell so their colour matches its legend entry.
        bounds.forEach(([start, end], index) => {
            const category = categories[row[availabilityState.labels[index]]];
            if (!category)
                return;
            for (const [from, until] of periods) {
                const period = [Math.max(from, start), Math.min(until, end)];
                if (period[1] <= period[0])
                    continue;
                const last = sets[sets.length - 1];
                if (sets.length > first && last.color === category.color && last.period[1] === period[0])
                    last.period[1] = period[1];
                else
                    sets.push({id: sets.length + 1, name: row.name, period, color: category.color});
            }
        });
        if (sets.length === first)
            sets.push({id: first + 1, name: row.name, period: null});
    };
    if (result.rows.length > 1)
        addRow(COMMON_ID, common);
    // Rows in the order of the selection, devices without data table stay empty
    let periods = new Map(shown.map(row => [row.id, toPeriods(row.coverage)]));
    availabilityState.notChecked.forEach(device => periods.set(device.id, []));
    for (let device of availabilityState.order) {
        if (periods.has(device.id))
            addRow(device.id, periods.get(device.id));
    }
    let container = document.querySelector('.availability_timeline');
    let rowCount = new Set(sets.map(set => set.name)).size;
    // Colour per bar from its set, the timeline has only one data source
    let color = context => (context.raw && context.raw.color) || categories.normal.color;
    window['Barchart_' + availabilityOptions.timelineId + '_options'] = {
        indexAxis: 'y',
        // Width to height, so every row gets the same height
        aspectRatio: (container.clientWidth || 1000) / (rowCount * availabilityOptions.timelineRowHeight + 40),
        legend: {display: false},
        // The view always shows the selected period, the mouse wheel scrolls the page
        zoom: false,
        tooltip: {callbacks: {
            title: items => items[0].raw.name,
            label: item => item.raw.period ? item.raw.period.map(t => formatTime(t)).join(' – ') : ''
        }},
        scales: {
            y: {title: {display: false}},
            x_period: {type: 'time', position: 'top', min: new Date(result.start).getTime(), max: new Date(result.end).getTime(),
                title: {display: false},
                // Same labels as the columns of the Heatmap
                time: {unit: result.bucket},
                ticks: {stepSize: 1, callback: value => bucketLabels([value], result.bucket)[0]}}
        }
    };
    await renderComponent(availabilityOptions.timelineId, container, 'Charts', sets, {
        xAxisAttrName: 'name',
        yAxisAttrNames: ['period'],
        sourceColors: {[availabilityOptions.timelineId + '_data_period']: color},
        plugins: new Map([['Barchart', {id: 'Barchart', active: true}]])
    });
}

/**
 * A device was hidden or shown with the eye button: the common periods are calculated again.
 */
function toggleDevice(event) {
    if (event.detail.hidden)
        availabilityState.hidden.add(event.detail.set.id);
    else
        availabilityState.hidden.delete(event.detail.set.id);
    renderAvailability();
}

// SmartDataLyser materialises timestamps before computing coverage. Keep only
// one query in flight, even when the user changes periods while a year loads.
let pendingOverview = Promise.resolve();
async function loadPeriod(selection, series, requestNo, originKey) {
    const current = () => requestNo === availabilityState.requestNo;
    const query = period => {
        const response = pendingOverview.then(() => current() ? requestOverview(period, series, false, {smartdataurl: sources()[originKey]}) : null);
        pendingOverview = response.catch(() => {});
        return response;
    };
    if (selection.unit !== 'year' || originKey !== 'helios')
        return query(selection);

    const result = {start: selection.from, end: selection.to, bucket: 'month', buckets: [],
        rows: series.map(({id, name}) => ({id, name, coverage: []}))};
    const year = selection.from.slice(0, 4);
    const boundary = month => year + '-' + String(month).padStart(2, '0') + '-01T00:00';
    for (let month = 1; month <= 12 && current(); month++) {
        const from = boundary(month);
        const to = month === 12 ? selection.to : boundary(month + 1);
        setStatus(getText('data_overview_running', 'Checking the devices ...') + ' ' + month + '/12', true);
        const part = await query({...selection, from, to, unit: 'month'});
        if (!current()) return null;
        result.buckets.push(from);
        for (const row of result.rows) {
            const data = part?.rows?.find(item => String(item.id) === String(row.id));
            if (!Array.isArray(data?.coverage) || data.error)
                throw Error(row.name + ' · ' + from.slice(0, 7) + ' · ' + (data?.error || 'Invalid response'));
            // Clip the backend lookback at month boundaries, joining continuous runs.
            for (const span of data.coverage) {
                const start = Math.max(Date.parse(from), Date.parse(span.from));
                const end = Math.min(Date.parse(to), Date.parse(span.until));
                if (!Number.isFinite(start + end)) throw Error(row.name + ' · Invalid interval');
                if (start >= end) continue;
                const previous = row.coverage.at(-1);
                if (previous && previous.until >= start)
                    previous.until = Math.max(previous.until, end);
                else
                    row.coverage.push({from: start, until: end});
            }
        }
    }
    return result;
}

async function createAvailability(event) {
    if (event)
        event.preventDefault();
    let comp = document.getElementById(availabilityOptions.sourceId)?.swac_comp;
    let selection = comp && comp.getSelection ? comp.getSelection() : null;
    if (!selection)
        return;
    // When paging quickly an older answer may arrive later, only the last request is shown
    let requestNo = ++availabilityState.requestNo;
    setStatus(getText('data_overview_running', 'Checking the devices ...'), true);
    try {
        // Only the timestamps are needed, the database groups them. With a measured value
        // selected only timestamps where it is not empty count.
        let built = await buildSeries(selection, false);
        if (requestNo !== availabilityState.requestNo) return;
        let series = built.series;
        series.forEach(curSeries => curSeries.notnull = selection.attribute || null);
        if (series.length === 0) {
            setStatus(notCheckedText(built.notChecked));
            return;
        }
        const selected = new Map(selection.sets.map(item => [item.id, item.set]));
        let result;
        for (const key of Object.keys(sources())) {
            const group = series.filter(item => selected.get(item.id).originKey === key);
            if (!group.length) continue;
            const native = group.map(item => {
                const device = selected.get(item.id);
                return {...item, id: device.deviceId, collection: device.table,
                    filter: 'oo_id,neoeq,' + device.deviceId};
            });
            const part = await loadPeriod(selection, native, requestNo, key);
            if (requestNo !== availabilityState.requestNo) return;
            if (!result) result = {...part, rows: []};
            if (result.bucket !== part.bucket || String(result.buckets) !== String(part.buckets))
                throw Error('Zeitachsen der Datenquellen stimmen nicht überein.');
            for (const row of part.rows)
                result.rows.push({...row, id: deviceKey(key, row.id)});
        }
        if (requestNo !== availabilityState.requestNo)
            return;
        availabilityState.result = result;
        availabilityState.names = Object.fromEntries(series.map(curSeries => [curSeries.id, curSeries.name]));
        availabilityState.notChecked = built.notChecked;
        availabilityState.order = selection.sets;
        // Messages of single devices are shown in their row
        await renderAvailability();
        setStatus('');
    } catch (error) {
        if (requestNo !== availabilityState.requestNo) return;
        setStatus(getText('data_overview_error', 'The overview could not be created') + ' - ' + errorText(error));
    }
}

/**
 * A click on a cell shows its month, day or year, so one can zoom from a year into a day.
 */
function zoomIn(event) {
    let unit = {year: 'year', month: 'month', day: 'day'}[availabilityState.result.bucket];
    let index = availabilityState.labels.indexOf(event.detail.attribute);
    if (!unit || index < 0)
        return;
    document.getElementById(availabilityOptions.sourceId).swac_comp.setPeriod(new Date(availabilityState.result.buckets[index]), unit);
}

function openCell(event) {
    const {result, labels, hidden} = availabilityState;
    const index = labels.indexOf(event.detail.attribute);
    if (!result || index < 0)
        return;

    // Preserve the local timestamp format used by the database.
    const normalize = value => value.length === 16 ? value + ':00' : value;
    const start = [result.start, result.buckets[index]].map(normalize).sort().at(-1);
    const end = [result.end, result.buckets[index + 1] ?? result.end].map(normalize).sort()[0];
    const checkedDevices = new Set(result.rows.map(row => String(row.id)));
    const devices = availabilityState.order.map(item => item.set).filter(device =>
        String(event.detail.set.id) === String(COMMON_ID) ? checkedDevices.has(String(device.id)) && !hidden.has(device.id)
            : String(device.id) === String(event.detail.set.id));
    const zoom = ['year', 'month', 'day'].includes(result.bucket) ? () => zoomIn(event) : null;
    openMenu(devices.map(d => ({...d, id:d.deviceId, data_collection:d.table})), start, end, zoom);
}
function sources() {
    return window.swac.config.globalparams.availabilitySources;
}

// Local links keep their numeric IDs. Negate positive HELIOS IDs only inside the UI.
function deviceKey(key, id) {
    return key === 'helios' ? -Number(id) : Number(id);
}

async function deviceList(key) {
    const base = sources()[key] + '/smartdata/';
    const params = new URLSearchParams({storage:'smartmonitoring', filter:'data_collection,nis', order:'name,ASC',
        includes:'id,name,data_collection,collection_media'});
    const response = await fetch(base + 'records/tbl_observedobject?' + params, {signal:AbortSignal.timeout(20000)});
    if (!response.ok) throw Error('HTTP ' + response.status);
    const data = await response.json();
    if (!Array.isArray(data.records) || data.errors?.length) throw Error(data.errors?.join(' ') || 'Invalid response');
    return data.records.map(d => ({
        ...d, originKey:key, deviceId:d.id, id:deviceKey(key, d.id), table:d.data_collection,
        name:(key === 'helios' ? 'HELIOS' : 'Lokal') + ' · ' + d.name,
        data_collection:base + 'collection/' + encodeURIComponent(d.data_collection) + '?storage=smartmonitoring'
    }));
}

async function setupDevices() {
    const keys = Object.keys(sources());
    const results = await Promise.allSettled(keys.map(deviceList));
    const devices = results.flatMap(r => r.status === 'fulfilled' ? r.value : []);
    document.getElementById('availability_warning').textContent = results.map((r,i) =>
        r.status === 'rejected' ? keys[i] + ' · ' + r.reason.message : '').filter(Boolean).join(' · ');
    if (!devices.length) return;
    const url = new URL(location.href);
    if (url.searchParams.get('source') === 'helios') {
        const ids = url.searchParams.get('oo_id');
        if (ids) url.searchParams.set('oo_id', ids.split(',').map(id => /^\d+$/.test(id) ? deviceKey('helios', id) : id).join(','));
        url.searchParams.delete('source');
        history.replaceState(history.state, '', url);
    }
    runWhenPreselected(availabilityOptions.sourceId, createAvailability);
    await renderComponent(availabilityOptions.sourceId, document.getElementById('availability_controls'),
        'Dataselect', devices, {...window.availability_source_options, urlParam:'oo_id'});
}

function initialise() {
    document.addEventListener('swac_components_complete', () => setupDevices().catch(e => setStatus(errorText(e))), {once:true});
    document.querySelector('#availability_form').addEventListener('submit', createAvailability);
    document.addEventListener('swac_' + availabilityOptions.gridId + '_heatmap_cell_clicked', openCell);
    document.addEventListener('swac_' + availabilityOptions.gridId + '_heatmap_row_toggled', toggleDevice);
}

initialise();
