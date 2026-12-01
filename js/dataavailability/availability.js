// Data availability: which device delivered values when. Reuses the anomaly
// overview (js/analysis/overview.js), but only tells data, gaps and no data apart.

// Several devices and a period, see SWAC component Dataselect
var overview_source_options = {
    multiple: true,
    showPeriod: true,
    showAttribute: false
};

var overview_page_options = {
    // Cells only show availability, there are no details to open
    detailPage: null,
    categories: getText => ({
        normal: {label: getText('data_availability_available', 'Data available'), color: '#2ca02c'},
        missing: {label: getText('data_availability_missing', 'Gap'), color: '#6b7280', icon: 'ban'}
    }),
    // Anomalies are values as well: everything except gaps and no data counts as available
    cellCategory: category => category === 'nodata' ? undefined : category === 'missing' ? 'missing' : null
};
