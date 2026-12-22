document.addEventListener('swac_components_complete', async () => {
    const {createObjectJobs} = await import('./objectjobs.js');
    await createObjectJobs(document.getElementById('object_jobs'));
}, {once: true});
