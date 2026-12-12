import ViewHandler from '/SWAC/swac/ViewHandler.js';
import Model from '/SWAC/swac/Model.js';

window.heatmap_view_options = {
    datadescription: 'heatmap_legend',
    autoLegend: true,
    customBeforeAddSet: function (set) {
        const hidden = this.options.attrVisibility[0].hide;
        for (const name of Object.keys(set)) {
            if (!this.options.attributeOrder.includes(name) && !hidden.includes(name))
                hidden.push(name);
        }
        if (set.ts == null || set.ts === '')
            return;
        const date = new Date(set.ts);
        if (Number.isFinite(date.getTime()))
            set.ts = date.toLocaleString(document.documentElement.lang || 'de-DE');
    },
    customAfterLoad: function (requestor) {
        const heading = requestor.querySelector('th[swac_attrname="ts"]');
        if (heading) {
            heading.setAttribute('swac_lang', 'data_heatmap_datetime');
            heading.textContent = window.swac.lang.dict.app.data_heatmap_datetime;
        }
    }
};
window.heatmap_legend_options = {formatAttributeBorders: false};
window.heatmap_source_options = {attributeRequired: true};

function getHeatmapSelection() {
    let source = document.getElementById('heatmap_source').swac_comp;
    return (source && source.getSelection && source.getSelection()) || {};
}

let heatmapUpdate = Promise.resolve();
function updateHeatmap() {
    let result = document.getElementById('heatmap_result');
    result.hidden = true;
    heatmapUpdate = heatmapUpdate.then(async function () {
        let collection = getHeatmapSelection().collection;
        let attribute = getHeatmapSelection().attribute;
        if (!collection || !attribute)
            return;
        let definitions = await Model.getValueDefinitions({fromName: collection});
        let availableAttributes = definitions.map(function (definition) {
            return definition.name;
        });
        let previous = document.getElementById('heatmap_view');
        if (previous && previous.swac_comp)
            previous.swac_comp.delete();
        const columns = ['ts', attribute];
        window.heatmap_view_options.attributeOrder = columns;
        window.heatmap_view_options.attrVisibility = [{hide: availableAttributes.filter(function (name) {
            return !columns.includes(name);
        })}];
        let requestor = document.createElement('div');
        requestor.id = 'heatmap_view';
        requestor.setAttribute('swa', 'Heatmap FROM ' + collection);
        result.replaceChildren(requestor);
        let loading = document.querySelector('.heatmap_loading');
        loading.hidden = false;
        try {
            await new ViewHandler().load(requestor);
        } finally {
            loading.hidden = true;
        }
        // Selection may have changed while the heatmap was loading
        result.hidden = collection !== getHeatmapSelection().collection
                || attribute !== getHeatmapSelection().attribute;
    }).catch(function (error) {
        console.error('Heatmap could not load the selected data.', error);
    });
}

document.addEventListener('swac_heatmap_source_dataselect_changed', updateHeatmap);

