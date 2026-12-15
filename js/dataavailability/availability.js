import {openMenu} from './navigation.js';
import {getText, buildSeries, rowMessages, notCheckedText, errorText, requestOverview, bucketLabels, renderHeatmap, renderComponent, runWhenPreselected} from '../analysis/overviewdata.js?v=20261214';
import {loadHeliosWindow} from './helios.js';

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
    for (let [from1, until1] of first) {
        for (let [from2, until2] of second) {
            let from = Math.max(from1, from2);
            let until = Math.min(until1, until2);
            if (until > from)
                common.push([from, until]);
        }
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
function formatTime(time, timeZone) {
    let date = new Date(time);
    let format = {timeZone, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'};
    if (date.getSeconds() !== 0)
        format.second = '2-digit';
    return date.toLocaleString(undefined, format);
}

/**
 * Draws the Heatmap from the last answer.
 */
async function renderAvailability() {
    let result = availabilityState.result;
    if (result.timeZone) {
        const description = document.querySelector('.availability-page .uk-article-meta');
        const key = result.step === 1 ? 'data_availability_minutes' : 'data_availability_helios_desc';
        description.setAttribute('swac_lang', key);
        description.textContent = getText(key, description.textContent);
    }
    let labels = result.timeZone ? result.buckets.map(value => clockTime(value, result.timeZone))
            : bucketLabels(result.buckets, result.bucket);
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
        cornerLabel: result.step ? result.step + ' min' : getText('data_bucket_' + result.bucket, result.bucket),
        rowMessages: rowMessages(availabilityState.notChecked, result.rows),
        cellText: function (set, label) {
            let share = shares.get(set.id + '|' + label);
            return share === undefined ? null : percentText(share);
        }
    });
    await renderTimeline(result, shown, common, rows, bounds);
}

function clockTime(value, timeZone) {
    return new Intl.DateTimeFormat('de-DE', {timeZone, hour: '2-digit', minute: '2-digit'}).format(value);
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
            label: item => item.raw.period ? item.raw.period.map(t => formatTime(t, result.timeZone)).join(' – ') : ''
        }},
        scales: {
            y: {title: {display: false}},
            x_period: {type: 'time', position: 'top', min: new Date(result.start).getTime(), max: new Date(result.end).getTime(),
                title: {display: false},
                // Same labels as the columns of the Heatmap
                time: {unit: result.bucket},
                ticks: {stepSize: result.step || 1, callback: value => result.timeZone
                    ? clockTime(value, result.timeZone) : bucketLabels([value], result.bucket)[0]}}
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

async function createAvailability(event) {
    if (event)
        event.preventDefault();
    let comp = document.getElementById(availabilityOptions.sourceId).swac_comp;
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
        let series = built.series;
        series.forEach(curSeries => curSeries.notnull = selection.attribute || null);
        if (series.length === 0) {
            setStatus(notCheckedText(built.notChecked));
            return;
        }
        let result = await requestOverview(selection, series, false);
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

    if (result.timeZone) {
        const start = result.buckets[index];
        const end = result.buckets[index + 1] ?? result.end;
        const selected = event.detail.set.id;
        // HELIOS IDs belong to a different database. Keep the detail view in the archive.
        const devices = result.rows.filter(row => selected === COMMON_ID
            ? !hidden.has(row.id) : row.id === selected);
        const zoom = result.step > 1 ? async () => {
            availabilityState.result = {...result, start, end, step: 1,
                buckets: Array.from({length: 5}, (_, minute) => start + minute * 60000)};
            await renderAvailability();
        } : null;
        openMenu(devices, clockTime(start, result.timeZone), clockTime(end, result.timeZone), zoom);
        return;
    }

    // Preserve the local timestamp format used by the database.
    const normalize = value => value.length === 16 ? value + ':00' : value;
    const start = [result.start, result.buckets[index]].map(normalize).sort().at(-1);
    const end = [result.end, result.buckets[index + 1] ?? result.end].map(normalize).sort()[0];
    const checkedDevices = new Set(result.rows.map(row => String(row.id)));
    const devices = availabilityState.order.map(item => item.set).filter(device =>
        String(event.detail.set.id) === String(COMMON_ID) ? checkedDevices.has(String(device.id)) && !hidden.has(device.id)
            : String(device.id) === String(event.detail.set.id));
    const zoom = ['year', 'month', 'day'].includes(result.bucket) ? () => zoomIn(event) : null;
    openMenu(devices, start, end, zoom);
}
function initialise() {
    document.addEventListener('swac_' + availabilityOptions.gridId + '_heatmap_cell_clicked', openCell);
    document.addEventListener('swac_' + availabilityOptions.gridId + '_heatmap_row_toggled', toggleDevice);
    const params = new URLSearchParams(location.search);
    if (params.get('source') === 'helios') {
        document.querySelector('#availability_form').remove();
        const description = document.querySelector('[swac_lang="data_availability_desc"]');
        description.setAttribute('swac_lang', 'data_availability_helios_desc');
        const form = document.getElementById('helios_form');
        const select = form.elements.window;
        select.value = params.get('window') === 'satellite' ? 'satellite' : 'camera';
        form.hidden = false;
        form.addEventListener('submit', showHelios);
        document.addEventListener('swac_components_complete', showHelios, {once: true});
        return;
    }
    document.querySelector('#availability_form').addEventListener('submit', createAvailability);
    if (new URLSearchParams(location.search).has('oo_id')) {
        runWhenPreselected(availabilityOptions.sourceId, createAvailability);
    } else {
        document.addEventListener('swac_components_complete', showExampleYear, {once: true});
    }
}

async function showHelios(event) {
    event.preventDefault();
    const form = document.getElementById('helios_form');
    const select = form.elements.window;
    if (select.disabled)
        return;
    const button = form.querySelector('button');
    button.disabled = select.disabled = true;
    setStatus(getText('data_overview_running', 'Checking the devices ...'), true);
    try {
        const url = new URL(location.href);
        url.searchParams.set('window', select.value);
        history.replaceState(history.state, '', url);
        availabilityState.result = await loadHeliosWindow(select.value);
        availabilityState.order = availabilityState.result.rows;
        await renderAvailability();
        setStatus('');
    } catch (error) {
        availabilityState.result = null;
        for (const selector of ['.availability_result', '.availability_timeline']) {
            const container = document.querySelector(selector);
            container.firstElementChild?.swac_comp?.delete();
            container.replaceChildren();
        }
        setStatus(getText('data_overview_error', 'The overview could not be created') + ' – ' + error.message);
    } finally {
        button.disabled = select.disabled = false;
    }
}

async function showExampleYear() {
    let source = document.getElementById(availabilityOptions.sourceId).swac_comp;
    if (!source || !source.sets || source.getSelection())
        return;
    let devices = [...source.sets.values()];
    let findDevice = collection => devices.find(device => device.data_collection === collection);
    let examples = [
        findDevice('exampledata_pictures'),
        findDevice('exampledata_anomalies') || findDevice('exampledata_timeseries'),
        findDevice('exampledata_geotimeseries')
    ].filter(Boolean);
    if (examples.length > 0) {
        await source.setSelection(examples.map(device => device.id));
        await createAvailability();
    }
}

initialise();
