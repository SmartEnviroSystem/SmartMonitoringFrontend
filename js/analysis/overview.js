import {getText, buildSeries, rowMessages, notCheckedText, errorText, requestOverview, bucketLabels, renderHeatmap, runWhenPreselected} from './overviewdata.js';

// Anomaly overview: checks all numeric columns of the selected devices at
// SmartDataLyser and shows the most important anomaly per period as categorical Heatmap.
var overviewOptions = {
    sourceId: 'overview_source',
    gridId: 'overview_grid',
    detailPage: 'anomalies.html'
};

// Last result, needed to open the details of a clicked cell
var overviewState = {
    labels: [],
    buckets: [],
    bucket: null,
    start: null,
    end: null,
    cells: {}
};
var lastRequestNo = 0;

// UIkit has no icon for "jumping between extremes"
UIkit.icon.add('anomaly-pulse', '<svg width="20" height="20" viewBox="0 0 20 20"><polyline fill="none" stroke="#000" stroke-width="1.3" points="1,10 5,10 7,4 10,16 13,4 15,10 19,10"/></svg>');

/**
 * Gets the filled advanced settings as entered, e.g. {maxdelta: '5', minduration: '30'} (minutes).
 */
function getSettings() {
    let settings = {};
    for (let input of document.querySelectorAll('#overview_form input[name]')) {
        if (input.value !== '')
            settings[input.name] = input.value;
    }
    return settings;
}

function setStatus(message, loading = false) {
    document.querySelector('.overview_status').textContent = message || '';
    document.querySelector('.overview_loading').hidden = !loading;
}

function getCategories() {
    return {
        // Green: everything is fine
        normal: {label: getText('data_overview_normal', 'Normal'), color: '#2ca02c'},
        // Spikes and steps, named like the check on the detail page
        rateofchange: {label: getText('data_anomalies_rateofchange', 'Changes too fast'), color: '#d62728', icon: 'bolt'},
        flatline: {label: getText('data_anomalies_flatline', 'Constant for too long'), color: '#ff7f0e', icon: 'minus'},
        oscillation: {label: getText('data_anomalies_oscillation', 'Jumping between extremes'), color: '#9467bd', icon: 'anomaly-pulse'},
        // Grey without icon, the same as in the data availability
        missing: {label: getText('data_overview_missing', 'Data gap'), color: '#6b7280'}
    };
}

/**
 * @param {Object} result Answer of SmartDataLyser
 * @param {Object} names Device names by id. The names in the answer lose
 *  everything after a quotation mark (JSON output of ResponseObjectBuilder).
 * @param {Object[]} notChecked Devices that could not be checked, they get a row with their message
 * @param {Object[]} order Selected devices, the rows keep their order
 */
async function renderGrid(result, names, notChecked, order) {
    let labels = bucketLabels(result.buckets, result.bucket);
    overviewState = {labels: labels, buckets: result.buckets, bucket: result.bucket, start: result.start, end: result.end, cells: {}};
    // Heatmap categories: null = normal, undefined = no data. The key is always set,
    // otherwise the Heatmap drops periods in which no device has data.
    let rows = result.rows.map(function (row) {
        overviewState.cells[row.id] = row.cells;
        let set = {id: row.id, name: names[row.id] || row.name};
        row.cells.forEach(function (cell, index) {
            set[labels[index]] = cell.category === 'normal' ? null : cell.category === 'nodata' ? undefined : cell.category;
        });
        return set;
    });
    // Devices without data table or checkable values show their message instead of the tiles
    for (let device of notChecked) {
        let set = {id: device.id, name: device.name};
        labels.forEach(label => set[label] = undefined);
        rows.push(set);
    }
    let position = Object.fromEntries(order.map((device, index) => [device.id, index]));
    rows.sort((first, second) => position[first.id] - position[second.id]);
    // At most 31 columns (days of a month), so the tiles can fill the whole width
    await renderHeatmap(overviewOptions.gridId, document.querySelector('.overview_result'), rows, labels, getCategories(),
            {fillWidth: true, rowMessages: rowMessages(notChecked, result.rows)});
}

async function createOverview(event) {
    if (event)
        event.preventDefault();
    let comp = document.getElementById(overviewOptions.sourceId).swac_comp;
    let selection = comp && comp.getSelection ? comp.getSelection() : null;
    if (!selection)
        return;
    // When paging quickly an older answer may arrive later, only the last request is shown
    let requestNo = ++lastRequestNo;
    setStatus(getText('data_overview_running', 'Checking the devices ...'), true);
    try {
        let built = await buildSeries(selection);
        let series = built.series;
        if (series.length === 0) {
            setStatus(notCheckedText(built.notChecked));
            return;
        }
        // SmartDataLyser expects numbers and the duration in seconds, it is entered in minutes
        let parameters = {};
        for (let [name, value] of Object.entries(getSettings()))
            parameters[name] = name === 'minduration' ? Number(value) * 60 : Number(value);
        let result = await requestOverview(selection, series, true, parameters);
        if (requestNo !== lastRequestNo)
            return;
        let names = Object.fromEntries(series.map(curSeries => [curSeries.id, curSeries.name]));
        // Messages of single devices are shown in their row
        await renderGrid(result, names, built.notChecked, selection.sets);
        setStatus('');
    } catch (error) {
        setStatus(getText('data_overview_error', 'The overview could not be created') + ' - ' + errorText(error));
    }
}

/**
 * Opens the detail page for the clicked cell: device, the measured value that
 * caused the category and the period of the cell (e.g. the clicked month).
 * Normal cells have nothing to show. An hour holds too few values to determine
 * the thresholds, there the whole day of the overview is analysed.
 */
function openDetails(event) {
    let index = overviewState.labels.indexOf(event.detail.attribute);
    let cell = (overviewState.cells[event.detail.set.id] || [])[index];
    if (!cell || !cell.attribute)
        return;
    let ofCell = overviewState.bucket !== 'hour';
    // The settings go along, so the details are found with the same parameters
    let params = new URLSearchParams(Object.assign({
        oo_id: event.detail.set.id,
        attribute: cell.attribute,
        start: ofCell ? overviewState.buckets[index] : overviewState.start,
        end: ofCell ? overviewState.buckets[index + 1] || overviewState.end : overviewState.end
    }, getSettings()));
    window.location.href = overviewOptions.detailPage + '?' + params.toString();
}

function initialise() {
    document.querySelector('#overview_form').addEventListener('submit', createOverview);
    document.addEventListener('swac_' + overviewOptions.gridId + '_heatmap_cell_clicked', openDetails);
    runWhenPreselected(overviewOptions.sourceId, createOverview);
}

initialise();
