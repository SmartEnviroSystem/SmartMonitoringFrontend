document.addEventListener('swac_components_complete', async () => {
    const container = document.getElementById('job_details');
    try {
        const {ensureJobViewAvailable} = await import('./jobavailability.js');
        const {settings, instance} = await import('./effects.js');
        const context = settings();
        const params = new URLSearchParams(location.search);
        const id = params.get('id');
        const storage = params.get('storage') ?? context.storage;
        if (!/^\d+$/.test(id) || !context.storages.includes(storage)) throw new Error('Invalid job');
        if (!await ensureJobViewAvailable(container, context)) return;
        const {default: ViewHandler} = await import('/SWAC/swac/ViewHandler.js');
        // SWAC appends WHERE arguments to the configured storage. Use a single
        // explicit records URL for jobs from an additional configured storage.
        const source = instance(context.smartdataurl) + '/smartdata/records/datajobs?storage=' + encodeURIComponent(storage);
        container.setAttribute('swa', storage === context.storage ? container.dataset.swa
            : 'Present FROM ' + source + ' WHERE filter=id,eq,' + id);
        let record;
        window.job_details_options = {
            customAfterAddSet(set) { if (String(set.id) === id) record = set; }
        };
        await new ViewHandler().load(container);
        if (record && container.swac_comp) {
            // The heading shows these two.
            for (const key of ['name', 'desc']) {
                if (record[key]) document.querySelector(`[data-job="${key}"]`).textContent = record[key];
                container.querySelector(`[data-job-attribute="${key}"]`)?.remove();
            }
            const {mountDetails} = await import('./effectview.js');
            mountDetails(container, {...context, storage, headers: container.swac_comp.options.fromHeaders}, id, record.reusable);
        }
    } catch (error) {
        console.error('Job details could not be loaded.', error);
        container.removeAttribute('swa');
        const message = document.createElement('p');
        message.className = 'uk-alert-warning';
        message.setAttribute('swac_lang', 'job_view_unavailable');
        message.textContent = window.swac.lang.getTranslationForId('job_view_unavailable');
        container.replaceChildren(message);
    } finally {
        container.hidden = false;
    }
}, {once: true});
