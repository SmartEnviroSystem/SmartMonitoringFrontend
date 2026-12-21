import ViewHandler from '/SWAC/swac/ViewHandler.js';
import Model from '/SWAC/swac/Model.js';

// Shared by the anomaly overview and the data availability: asks SmartDataLyser
// for the overview of the selected devices and shows it as categorical Heatmap.
const overviewDefaults = {
    lyserUrl: '/SmartDataLyser/smartdatalyser/anomaly/overview',
    storage: 'smartmonitoring',
    numericTypes: ['int2', 'int4', 'int8', 'float4', 'float8', 'numeric', 'decimal'],
    excludedAttributes: ['id', 'oo_id', 'pos_accuracy', 'pos_altitude_accuracy', 'pos_heading', 'pos_speed']
};

// Column size per period unit of Dataselect: a year shows months, a month days, a day hours
const UNIT_BUCKETS = {year: 'month', month: 'day', day: 'hour'};

export function getText(key, fallback) {
    let language = window.swac && window.swac.lang;
    return language ? language.getTranslationForId(key) || fallback : fallback;
}

/**
 * Gets time attribute and numeric columns of every selected device.
 *
 * @param {Object} selection Selection of Dataselect
 * @param {Boolean} needsValues If false a time attribute is enough (availability only needs the timestamps)
 * @returns {Object} {series, notChecked}, notChecked are the devices that can not be
 *  checked, each with id, name and message (shown in their row)
 */
export async function buildSeries(selection, needsValues = true) {
    let series = [];
    let notChecked = [];
    for (let set of selection.sets) {
        let definitions;
        try {
            definitions = await Model.getValueDefinitions({fromName: set.collection}) || [];
        } catch (error) {
            // The device names a table SmartData does not have, the other devices are still checked
            notChecked.push({id: set.id, name: set.name, message: getText('data_overview_notable', 'Data table not found')});
            continue;
        }
        let timeDef = definitions.find(def => def.name === 'ts') || definitions.find(def => String(def.type).startsWith('timestamp'));
        let attributes = definitions.filter(def => overviewDefaults.numericTypes.includes(def.type)
                    && !overviewDefaults.excludedAttributes.includes(def.name)).map(def => def.name);
        if (!timeDef || (needsValues && attributes.length === 0)) {
            notChecked.push({id: set.id, name: set.name, message: getText('data_overview_skipped', 'No checkable values')});
            continue;
        }
        series.push({id: set.id, name: set.name, collection: set.collection, filter: set.filter,
            dateattribute: timeDef.name, attributes: attributes});
    }
    return {series, notChecked};
}

/**
 * Texts for the Heatmap option rowMessages: devices that could not be checked and
 * rows SmartDataLyser reports an error for.
 *
 * @param {Object[]} notChecked Result of buildSeries()
 * @param {Object[]} rows Rows of the answer of SmartDataLyser
 * @returns {Object} Text by device id
 */
export function rowMessages(notChecked, rows) {
    let messages = {};
    for (let device of notChecked)
        messages[device.id] = device.message;
    for (let row of rows) {
        if (row.error)
            messages[row.id] = row.error;
    }
    return messages;
}

/**
 * @returns {String} Status text when no device can be checked
 */
export function notCheckedText(notChecked) {
    return notChecked.map(device => device.name + ': ' + device.message).join(' · ');
}

/**
 * @returns {String} Text of an error. SWAC also rejects with plain texts, they have no message.
 */
export function errorText(error) {
    return (error && error.message) || String(error);
}

/**
 * Asks SmartDataLyser for the overview. The column size follows the period unit
 * of the selection, without a unit SmartDataLyser chooses it.
 *
 * @param {Object} selection Selection of Dataselect
 * @param {Object[]} series Result of buildSeries()
 * @param {Boolean} detectors If false only data and gaps are searched (faster)
 * @param {Object} parameters Parameters of the detectors (maxdelta, minduration in seconds, ...), missing ones are determined automatically
 * @returns {Promise<Object>} Answer with start, end, bucket, buckets and rows
 */
export async function requestOverview(selection, series, detectors = true, parameters = {}) {
    let response = await fetch(overviewDefaults.lyserUrl, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        // The SmartData address comes from configuration.js, as on the other pages
        body: JSON.stringify(Object.assign({smartdataurl: window.swac.config.globalparams.smartdataurlnenc, storage: overviewDefaults.storage,
            start: selection.from, end: selection.to, bucket: UNIT_BUCKETS[selection.unit] || null,
            detectors: detectors, series: series}, parameters))
    });
    let result = await response.json().catch(() => ({}));
    if (!response.ok)
        throw new Error((result.errors && result.errors.join(' ')) || 'HTTP ' + response.status);
    return result;
}

/**
 * @returns {Object} ISO calendar week {week, year}, the Thursday of the week decides the year
 */
function isoWeek(date) {
    let thursday = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
    let firstDay = Date.UTC(thursday.getUTCFullYear(), 0, 1);
    return {week: Math.ceil(((thursday - firstDay) / 86400000 + 1) / 7), year: thursday.getUTCFullYear()};
}

/**
 * Short column labels: what all columns share (e.g. the year) is left out.
 *
 * @param {String[]} buckets Starts of the columns
 * @param {String} bucket minute, hour, day, week, month or year
 * @returns {String[]} Unique label per column
 */
export function bucketLabels(buckets, bucket) {
    let dates = buckets.map(value => new Date(value));
    let first = dates[0];
    let last = dates[dates.length - 1];
    let sameYear = first && first.getFullYear() === last.getFullYear();
    let sameMonth = sameYear && first.getMonth() === last.getMonth();
    let sameDay = sameMonth && first.getDate() === last.getDate();
    let pad = number => String(number).padStart(2, '0');
    let dayMonth = date => pad(date.getDate()) + '.' + pad(date.getMonth() + 1) + '.';
    // Weeks start on Monday, as calendar weeks. The year is only added when the weeks span two years.
    let weeks = bucket === 'week' ? dates.map(isoWeek) : [];
    let sameWeekYear = weeks.every(curWeek => curWeek.year === weeks[0].year);
    return dates.map(function (date, index) {
        if (bucket === 'week')
            return 'KW ' + weeks[index].week + (sameWeekYear ? '' : '/' + String(weeks[index].year).slice(2));
        if (bucket === 'minute')
            return pad(date.getHours()) + ':' + pad(date.getMinutes());
        if (bucket === 'hour')
            return sameDay ? pad(date.getHours()) : dayMonth(date) + ' ' + pad(date.getHours());
        if (bucket === 'day')
            return sameMonth ? String(date.getDate()) : dayMonth(date);
        if (bucket === 'month')
            return date.toLocaleDateString(undefined, sameYear ? {month: 'short'} : {month: 'short', year: '2-digit'});
        if (bucket === 'year')
            return String(date.getFullYear());
        return dayMonth(date);
    });
}

/**
 * Shows the rows as categorical Heatmap in the container, instead of the previous one.
 *
 * @param {String} gridId Id of the Heatmap
 * @param {DOMElement} container Element the Heatmap is placed in
 * @param {Object[]} rows One dataset per row, the labels as keys (null = normal, undefined = no data)
 * @param {String[]} labels Column labels in their order
 * @param {Object} categories Categories of the Heatmap
 * @param {Object} options Further options of the Heatmap, e.g. {fillWidth: true}
 */
export async function renderHeatmap(gridId, container, rows, labels, categories, options = {}) {
    await renderComponent(gridId, container, 'Heatmap', rows,
            Object.assign({mode: 'categories', categories: categories, attributeOrder: labels}, options));
}

/**
 * Shows a SWAC component with the data in the container, instead of the previous one.
 *
 * @param {String} id Id of the component, the data is in window[id + '_data'], the options in window[id + '_options']
 * @param {DOMElement} container Element the component is placed in
 * @param {String} componentName e.g. Heatmap or Charts
 * @param {Object[]} data Datasets
 * @param {Object} options Options of the component
 */
export async function renderComponent(id, container, componentName, data, options) {
    let previous = document.getElementById(id);
    if (previous && previous.swac_comp)
        previous.swac_comp.delete();
    // SWAC keeps loaded sets and only fills in missing keys on the next load,
    // the old values would stay
    delete Model.store[id + '_data'];
    window[id + '_data'] = data;
    window[id + '_options'] = options;
    let requestor = document.createElement('div');
    requestor.id = id;
    requestor.setAttribute('swa', componentName + ' FROM ' + id + '_data OPTIONS ' + id + '_options');
    container.replaceChildren(requestor);
    await new ViewHandler().load(requestor);
}

/**
 * Calls the callback once the devices from the URL are selected (shared link, back from details).
 */
export function runWhenPreselected(sourceId, callback) {
    if (!new URLSearchParams(window.location.search).get('oo_id'))
        return;
    let eventName = 'swac_' + sourceId + '_dataselect_changed';
    document.addEventListener(eventName, function onPreselected(evt) {
        if (evt.detail.changed !== 'set')
            return;
        document.removeEventListener(eventName, onPreselected);
        if (evt.detail.selection)
            callback();
    });
}
