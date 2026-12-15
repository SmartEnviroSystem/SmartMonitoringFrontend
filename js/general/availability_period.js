(() => {
    const params = new URLSearchParams(location.search);
    const start = params.get('start');
    const end = params.get('end');
    const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;
    if (!timestamp.test(start ?? '') || !timestamp.test(end ?? '') || Date.parse(start) >= Date.parse(end))
        return;

    for (const id of document.currentScript.dataset.targets.split(' ')) {
        const node = document.getElementById(id);
        const requestor = node.getAttribute('swa');
        const index = requestor.indexOf(' OPTIONS ');
        const clauses = ' AND filter=ts,ge,' + start + ' AND filter=ts,lt,' + end;
        node.setAttribute('swa', index < 0 ? requestor + clauses
            : requestor.slice(0, index) + clauses + requestor.slice(index));
    }

    if (params.get('aggregate') === 'hour') {
        document.addEventListener('swac_charts_complete', () => {
            const component = document.getElementById('charts')?.swac_comp;
            const plugin = component?.getPlugin('Datafilterbar')?.swac_comp;
            if (plugin) {
                plugin.menu.querySelector('.swac_datafilterbar_aggamount').value = '1';
                plugin.menu.querySelector('.swac_datafilterbar_aggunit').value = 'hours';
                plugin.applyAllFilters();
            }
        }, {once: true});
    }
})();
