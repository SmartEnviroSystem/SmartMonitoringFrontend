import {settings} from './effects.js';

/** The Jobs navigation route is the shared switch for the job views. */
export async function ensureJobViewAvailable(container, {smartdataurl = settings().smartdataurl} = {}) {
    let available = false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
        const base = smartdataurl.endsWith('/') ? smartdataurl : smartdataurl + '/';
        const url = new URL('smartdata/records/tbl_navigationroute', new URL(base, window.location.href));
        url.search = new URLSearchParams({storage: settings().storage, filter: 'id,eq,2000', includes: 'id,active'});
        const response = await fetch(url, {credentials: 'include', cache: 'no-store', signal: controller.signal});
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const body = await response.json();
        if (!Array.isArray(body.records)) throw new Error('Invalid Jobs route response.');
        available = body.records.some(route => String(route.id) === '2000'
            && (route.active === true || route.active === 'true' || route.active === 1));
    } catch (error) {
        console.warn('Job view availability could not be checked.', error);
    } finally {
        clearTimeout(timer);
    }
    if (!available) {
        const objectView = container.closest('#objectarticle');
        objectView?.querySelector('[data-object-jobs-tab]')?.remove();
        objectView?.querySelector('[data-object-jobs-panel]')?.remove();
        const message = document.createElement('p');
        message.className = 'uk-alert-warning';
        message.setAttribute('role', 'status');
        message.setAttribute('swac_lang', 'job_view_unavailable');
        const translated = window.swac.lang.getTranslationForId('job_view_unavailable');
        message.textContent = translated && translated !== 'job_view_unavailable'
            ? translated : 'Diese Ansicht ist nicht verfügbar';
        container.replaceChildren(message);
    }
    return available;
}
