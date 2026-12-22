/*
 * Options for sites/datavisus/solarview.html (pattern: js/datavisus/calendar.js).
 * All logic lives in the SWAC component Solarview (SWAC: components/Solarview).
 *
 * URL parameters (read by the component, written back while navigating):
 *   data_collection  table of the selected device (set by oo_change)
 *   date, time       day and local time, e.g. date=2026-07-15&time=13:00
 *   attrs            selected measurements, e.g. bestrahlung_solms57sh_a,zenith_solms57sh_a
 *   lat, lon         manual coordinates (only if no location is found in tbl_location)
 */

// Device selector as on the charts page. Day, time and selection are kept when the device changes.
window['oo_change_options'] = {
    selectedParam: 'data_collection',
    keepCurrentParams: ['date', 'time', 'attrs'],
    paramsFromSet: ['data_collection'],
    fixedParams: {},
    setOoId: false
};

// Solarview: all options see README (section Solarview) or desc.opts of the component
window['solarview_options'] = {
    // Without ?data_collection= SWAC requests no data and would hide the component.
    showWhenNoData: true,
    // Location: link tbl_location_join_oo, then tbl_location with the device name, then this map
    // (only an id from tbl_location, never coordinates), otherwise manual input on the page.
    locationIds: {},
    // Columns with "zenith" in the name are measured zenith angles (elevation = 90° − value).
    // Override per column: 'zenith', 'elevation' or 'none', e.g. {zenith_solms57sh_a: 'zenith'}
    sunAttributes: {}
};
