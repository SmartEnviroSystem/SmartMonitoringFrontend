import {getText, buildSeries, requestOverview, bucketLabels, renderHeatmap, runWhenPreselected} from '../analysis/overviewdata.js';

// Data availability: when the selected devices have values, and when all shown
// devices have values at the same time. SmartDataLyser delivers the exact periods
// with values per device, the common periods are calculated here, so devices can
// be hidden without loading again.
var availabilityOptions = {
    sourceId: 'availability_source',
    gridId: 'availability_grid'
};

// Last answer and the devices hidden by the user
var availabilityState = {
    result: null,
    names: {},
    labels: [],
    hidden: new Set(),
    requestNo: 0
};

// Id of the row with the common periods, the first row of the Heatmap
const COMMON_ID = 0;

function setStatus(message, loading = false) {
    document.querySelector('.availability_status').textContent = message || '';
    document.querySelector('.availability_loading').hidden = !loading;
}

function getCategories() {
    return {
        normal: {label: getText('data_availability_available', 'Data available'), color: '#2ca02c'},
        partial: {label: getText('data_availability_partial', 'Partly data'), color: '#9ca3af', icon: 'minus'},
        common: {label: getText('data_availability_common', 'All at the same time'), color: '#7f77dd', icon: 'link'},
        commonpartial: {label: getText('data_availability_commonpartial', 'Partly at the same time'), color: '#cecbf6', icon: 'link'}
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
 * @returns full if the periods cover the whole bucket, partial if they cover a part, otherwise undefined (no data)
 */
function cellValue(periods, from, until, full, partial) {
    let covered = 0;
    for (let [periodFrom, periodUntil] of periods)
        covered += Math.max(0, Math.min(periodUntil, until) - Math.max(periodFrom, from));
    // One second tolerance, SmartDataLyser delivers whole seconds
    if (covered >= until - from - 1000)
        return full;
    return covered > 0 ? partial : undefined;
}

function formatTime(time) {
    return new Date(time).toLocaleString(undefined, {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'});
}

function renderToggles(rows) {
    let area = document.querySelector('.availability_toggles');
    area.replaceChildren();
    if (rows.length < 2)
        return;
    let title = document.createElement('span');
    title.className = 'uk-text-meta uk-margin-small-right';
    title.textContent = getText('data_availability_shown', 'Shown') + ':';
    area.append(title);
    for (let row of rows) {
        let box = document.createElement('input');
        box.type = 'checkbox';
        box.className = 'uk-checkbox uk-margin-small-right';
        box.checked = !availabilityState.hidden.has(String(row.id));
        box.addEventListener('change', function () {
            if (box.checked)
                availabilityState.hidden.delete(String(row.id));
            else
                availabilityState.hidden.add(String(row.id));
            renderAvailability();
        });
        let label = document.createElement('label');
        label.className = 'uk-margin-right';
        label.append(box, availabilityState.names[row.id] || row.name);
        area.append(label);
    }
}

function renderCommonPeriods(common, shownCount) {
    let area = document.querySelector('.availability_common');
    if (shownCount < 2) {
        area.textContent = getText('data_availability_twodevices', 'Show at least two devices to see common periods.');
        return;
    }
    if (common.length === 0) {
        area.textContent = getText('data_availability_nocommon', 'No common period in the selected period.');
        return;
    }
    area.textContent = getText('data_availability_commonperiods', 'Common periods') + ': '
            + common.map(([from, until]) => formatTime(from) + ' – ' + formatTime(until)).join(' · ');
}

/**
 * Draws the Heatmap from the last answer, without the hidden devices.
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
    let shown = result.rows.filter(row => !availabilityState.hidden.has(String(row.id)));
    // The key of every column is always set, also for no data (undefined),
    // otherwise the Heatmap drops columns
    let rows = shown.map(function (row) {
        let periods = toPeriods(row.coverage);
        let set = {id: row.id, name: availabilityState.names[row.id] || row.name};
        labels.forEach((label, index) => set[label] = cellValue(periods, bounds[index][0], bounds[index][1], null, 'partial'));
        return set;
    });
    let common = shown.length > 1 ? shown.map(row => toPeriods(row.coverage)).reduce(intersect) : [];
    if (shown.length > 1) {
        let set = {id: COMMON_ID, name: getText('data_availability_common', 'All at the same time')};
        labels.forEach((label, index) => set[label] = cellValue(common, bounds[index][0], bounds[index][1], 'common', 'commonpartial'));
        rows.unshift(set);
    }
    renderToggles(result.rows);
    renderCommonPeriods(common, shown.length);
    await renderHeatmap(availabilityOptions.gridId, document.querySelector('.availability_result'), rows, labels, getCategories());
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
        let {series, skipped} = await buildSeries(selection);
        let messages = skipped.length > 0 ? [getText('data_overview_skipped', 'No checkable values') + ': ' + skipped.join(', ')] : [];
        if (series.length === 0) {
            setStatus(messages.join(' '));
            return;
        }
        let result = await requestOverview(selection, series, false);
        if (requestNo !== availabilityState.requestNo)
            return;
        availabilityState.result = result;
        availabilityState.names = Object.fromEntries(series.map(curSeries => [curSeries.id, curSeries.name]));
        await renderAvailability();
        for (let row of availabilityState.result.rows) {
            if (row.error)
                messages.push(availabilityState.names[row.id] + ': ' + row.error);
        }
        setStatus(messages.join(' '));
    } catch (error) {
        setStatus(getText('data_overview_error', 'The overview could not be created') + ' - ' + error.message);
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

function initialise() {
    document.querySelector('#availability_form').addEventListener('submit', createAvailability);
    document.addEventListener('swac_' + availabilityOptions.gridId + '_heatmap_cell_clicked', zoomIn);
    runWhenPreselected(availabilityOptions.sourceId, createAvailability);
}

initialise();
