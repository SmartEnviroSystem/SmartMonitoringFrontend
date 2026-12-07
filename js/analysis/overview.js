import {getText, buildSeries, requestOverview, bucketLabels, renderHeatmap, runWhenPreselected} from './overviewdata.js';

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
    start: null,
    end: null,
    cells: {}
};
var lastRequestNo = 0;

// UIkit has no icon for "jumping between extremes"
UIkit.icon.add('anomaly-pulse', '<svg width="20" height="20" viewBox="0 0 20 20"><polyline fill="none" stroke="#000" stroke-width="1.3" points="1,10 5,10 7,4 10,16 13,4 15,10 19,10"/></svg>');

function setStatus(message, loading = false) {
    document.querySelector('.overview_status').textContent = message || '';
    document.querySelector('.overview_loading').hidden = !loading;
}

function getCategories() {
    return {
        // Green: everything is fine
        normal: {label: getText('data_overview_normal', 'Normal'), color: '#2ca02c'},
        outlier: {label: getText('data_overview_outlier', 'Outlier'), color: '#d62728', icon: 'warning'},
        jump: {label: getText('data_overview_jump', 'Jump'), color: '#d62728', icon: 'bolt'},
        flatline: {label: getText('data_anomalies_flatline', 'Constant for too long'), color: '#ff7f0e', icon: 'minus'},
        oscillation: {label: getText('data_anomalies_oscillation', 'Jumping between extremes'), color: '#9467bd', icon: 'anomaly-pulse'},
        missing: {label: getText('data_overview_missing', 'Missing values'), color: '#6b7280', icon: 'ban'}
    };
}

/**
 * @param {Object} result Answer of SmartDataLyser
 * @param {Object} names Device names by id. The names in the answer lose
 *  everything after a quotation mark (JSON output of ResponseObjectBuilder).
 */
async function renderGrid(result, names) {
    let labels = bucketLabels(result.buckets, result.bucket);
    overviewState = {labels: labels, start: result.start, end: result.end, cells: {}};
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
    await renderHeatmap(overviewOptions.gridId, document.querySelector('.overview_result'), rows, labels, getCategories());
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
        let {series, skipped} = await buildSeries(selection);
        let messages = skipped.length > 0 ? [getText('data_overview_skipped', 'No checkable values') + ': ' + skipped.join(', ')] : [];
        if (series.length === 0) {
            setStatus(messages.join(' '));
            return;
        }
        let result = await requestOverview(selection, series);
        if (requestNo !== lastRequestNo)
            return;
        let names = Object.fromEntries(series.map(curSeries => [curSeries.id, curSeries.name]));
        await renderGrid(result, names);
        for (let row of result.rows) {
            if (row.error)
                messages.push(names[row.id] + ': ' + row.error);
        }
        setStatus(messages.join(' '));
    } catch (error) {
        setStatus(getText('data_overview_error', 'The overview could not be created') + ' - ' + error.message);
    }
}

/**
 * Opens the detail page for the clicked cell: device and the measured value that
 * caused the category. Normal cells have nothing to show.
 * The whole period of the overview is analysed, because the thresholds are
 * determined from the period (a single hour or minute holds too few values).
 */
function openDetails(event) {
    let index = overviewState.labels.indexOf(event.detail.attribute);
    let cell = (overviewState.cells[event.detail.set.id] || [])[index];
    if (!cell || !cell.attribute)
        return;
    let params = new URLSearchParams({
        oo_id: event.detail.set.id,
        attribute: cell.attribute,
        start: overviewState.start,
        end: overviewState.end
    });
    window.location.href = overviewOptions.detailPage + '?' + params.toString();
}

function initialise() {
    document.querySelector('#overview_form').addEventListener('submit', createOverview);
    document.addEventListener('swac_' + overviewOptions.gridId + '_heatmap_cell_clicked', openDetails);
    runWhenPreselected(overviewOptions.sourceId, createOverview);
}

initialise();
