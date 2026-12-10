document.addEventListener('swac_components_complete', async () => {
    const container = document.getElementById('job_details');
    try {
        const {ensureJobViewAvailable} = await import('./jobavailability.js');
        if (!await ensureJobViewAvailable(container)) return;
        const {default: ViewHandler} = await import('/SWAC/swac/ViewHandler.js');
        container.setAttribute('swa', container.dataset.swa);
        await new ViewHandler().load(container);
    } catch (error) {
        console.error('Job details could not be loaded.', error);
        container.removeAttribute('swa');
        const message = document.createElement('p');
        message.className = 'uk-alert-warning';
        message.setAttribute('swac_lang', 'job_view_unavailable');
        message.textContent = window.swac.lang.getTranslationForId('job_view_unavailable');
        container.replaceChildren(message);
    }
}, {once: true});
