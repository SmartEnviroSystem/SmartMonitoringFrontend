import {instance, invalidateEffects, sessionKey, loadEffects, objectTargets, readJSON, settings, uniqueObject, usages} from './effects.js';

const icons = new Map([
    ['read', 'eye'],
    ['write', 'pencil'],
    ['delete', 'trash'],
    ['mark', 'tag'],
    ['send', 'mail'],
    ['file', 'file'],
    ['exec', 'code']
]);

const effectType = effect => icons.has(effect.kind) ? effect.kind : 'other';

export const text = key => window.swac.lang.getTranslationForId('job_effect_' + key);
const externalTypes = new Map([
    ['send', 'recipient'], ['file', 'document'], ['exec', 'command'],
    ['read', 'network'], ['write', 'network']
]);

function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    node.className = className;
    return node;
}

export function label(effect) {
    return text(effectType(effect));
}

function resource(effect) {
    if (effect.external)
        return text(effect.resource || externalTypes.get(effect.kind) || 'resource');
    if (effect.resource) return text(effect.resource);
    return [effect.smartdataurl, effect.storage, effect.collection].map(part => part || '?').join(' / ');
}

function badge(effect, compact = false) {
    const type = effectType(effect);
    const icon = icons.get(type) || 'link';
    const node = element('span', '', 'uk-badge uk-margin-small-right job-effect job-effect-' + type);
    const origin = effect.external ? 'external' : effect.key ? 'automatic' : 'unresolved';
    node.title = [label(effect), resource(effect), text(origin)].join(' - ');
    node.setAttribute('aria-label', node.title);
    const symbol = element('span');
    symbol.setAttribute('uk-icon', 'icon: ' + icon + '; ratio: 0.75');
    const caption = element('span', compact ? node.title : label(effect), 'uk-margin-small-left');
    caption.hidden = compact;
    node.append(symbol, caption);
    // Keep the API kind searchable alongside the translated caption.
    if (icons.has(type)) {
        const alias = element('span', ' ' + type + ' ');
        alias.hidden = true;
        node.append(alias);
    }
    return node;
}

function status(key) {
    return element('span', text(key), 'uk-badge uk-background-muted uk-text-emphasis uk-margin-small-right');
}

function effectTable(...columns) {
    const table = element('table', '', 'uk-table uk-table-small uk-table-divider uk-table-middle');
    const head = table.createTHead().insertRow();
    for (const key of columns) head.append(element('th', text(key)));
    return table;
}

function jobUrl(id, storage) {
    return '../datajobs/job_detals.html?' + new URLSearchParams({id, storage});
}

// Scope results and listeners to this mounted view. Discard late responses after changes.
const observers = new WeakMap();

function observe(container, load, paint, onLanguageChange) {
    observers.get(container)?.();
    const controller = new AbortController();
    const context = () => JSON.stringify([sessionKey(), settings()]);
    const initial = context();
    let revision = 0;
    let latest;
    document.addEventListener('swac_lang_loaded', () => {
        if (!container.isConnected) return dispose();
        onLanguageChange?.();
        if (latest !== undefined) paint(latest);
    }, {signal: controller.signal});
    async function refresh() {
        if (!container.isConnected) return dispose();
        if (context() !== initial) return location.reload();
        const current = ++revision;
        let result;
        try { result = await load(); }
        catch { result = null; }
        if (current !== revision || !container.isConnected) return;
        if (context() !== initial) return location.reload();
        latest = result;
        paint(result);
    }
    function dispose() {
        revision++;
        observers.delete(container);
        controller.abort();
        clearInterval(timer);
    }
    const timer = setInterval(() => {
        if (!container.isConnected) dispose();
        else if (!document.hidden) refresh();
    }, 60000);
    observers.set(container, dispose);
    for (const event of ['focus', 'datajobs-changed', 'storage', 'pageshow']) {
        window.addEventListener(event, e => {
            if (event === 'storage' && e.key !== 'swac_currentUser') return;
            if (event === 'pageshow' && !e.persisted) return;
            if (event === 'datajobs-changed') invalidateEffects();
            refresh();
        }, {signal: controller.signal});
    }
    refresh();
    return refresh;
}

export async function resolveObjects(job, context) {
    const targets = new Map(job.effects.filter(effect => effect.key &&
        effect.storage === context.storage && effect.smartdataurl === instance(context.smartdataurl))
        .map(effect => [effect.key, effect]));
    const links = new Map();
    if (!targets.size) return links;
    const base = instance(context.smartdataurl) + '/smartdata/';
    const url = new URL('records/tbl_observedobject', base);
    url.search = new URLSearchParams({storage: context.storage, includes: 'id,data_collection,meta_collection'});
    const body = await readJSON(url, context.headers);
    if (!Array.isArray(body.records)) throw new Error('Invalid object list');
    await Promise.allSettled([...targets].map(async ([key, target]) => {
        const object = uniqueObject(body.records, target, context);
        if (!object || !/^[\w-]+$/.test(target.collection)) return;
        const defs = new URL('collection/' + encodeURIComponent(target.collection), base);
        defs.searchParams.set('storage', context.storage);
        const definition = await readJSON(defs, context.headers);
        if (definition.name !== target.collection || definition.storage !== target.storage) return;
        links.set(key, '../object/view.html?' + new URLSearchParams({oo_id: object.id,
            ...(object.data_collection ? {data_collection: object.data_collection} : {})}));
    }));
    return links;
}

export function mountDetails(container, context, id) {
    const section = element('section', '', 'uk-margin');
    const content = element('div', text('loading'), 'uk-overflow-auto');
    content.setAttribute('role', 'status');
    content.setAttribute('swac_lang', 'job_effect_loading');
    const title = element('h3', text('title'), 'uk-heading-divider');
    title.setAttribute('swac_lang', 'job_effect_title');
    section.append(title, content);
    container.after(section);
    const objectContext = {...settings(), headers: context.headers};
    observe(section, async () => {
        const index = await loadEffects(context, id);
        const job = index.jobs.get(id);
        if (!job) return null;
        const links = await resolveObjects(job, objectContext).catch(() => new Map());
        return {job, links};
    }, result => {
        content.removeAttribute('swac_lang');
        content.replaceChildren();
        const job = result?.job;
        if (!job || job.error || job.incomplete)
            content.append(element('p', text(!job ? 'failed' : job.error ? 'broken' : 'incomplete'), 'uk-alert-warning'));
        else if (!job.effects.length)
            content.append(element('p', text('empty')));
        if (!job?.effects.length) return;
        const table = effectTable('access', 'resource', 'assignment');
        const rows = table.createTBody();
        for (const effect of job.effects) {
            const row = rows.insertRow();
            row.insertCell().append(badge(effect));
            const cell = row.insertCell();
            cell.className = 'uk-text-break';
            const href = result.links.get(effect.key);
            if (href) {
                const link = element('a', resource(effect));
                link.href = href;
                cell.append(link);
            } else cell.textContent = resource(effect);
            row.insertCell().append(status(effect.external ? 'external' : href ? 'automatic' : 'unresolved'));
        }
        content.append(table);
    });
}

export function mountList(container, context, rows, object, manual, onLanguageChange) {
    const targets = objectTargets(object, settings());
    const panel = element('section', '', 'uk-margin uk-overflow-auto');
    if (targets.length) {
        panel.textContent = text('usage_loading');
        panel.setAttribute('swac_lang', 'job_effect_usage_loading');
        container.append(panel);
    }
    const search = element('input', '', 'uk-input uk-form-small uk-margin-small-top');
    search.type = 'search';
    let painted = new WeakSet();
    let result;
    function paintRow(row) {
        const cell = row.querySelector('[attrname="job_effects"]');
        if (!cell || painted.has(cell)) return;
        painted.add(cell);
        const id = String(row.swac_dataset.id);
        const job = result?.primary?.jobs.get(id);
        const link = row.querySelector('a[href*="job_detals"]');
        if (link) link.href = jobUrl(id, context.storage);
        cell.replaceChildren();
        if (manual.has(id)) cell.append(status('manual'));
        const matches = result?.jobs.get(job);
        if (matches) cell.append(status('automatic'));
        if (result === undefined) {
            const spinner = element('span');
            spinner.setAttribute('uk-spinner', 'ratio: 0.5');
            spinner.setAttribute('aria-label', text('loading'));
            cell.append(spinner);
            return;
        }
        if (!job || job.error || job.incomplete) {
            const warning = element('span', text(job?.error ? 'invalid' : job ? 'partial' : 'unavailable'),
                'uk-badge uk-label-warning uk-margin-small-right');
            warning.title = text(!job ? 'failed' : job.error ? 'broken' : 'incomplete');
            cell.append(warning);
        } else if (!job.effects.length) cell.append('-');
        for (const effect of job?.effects || []) {
            if (matches?.has(effect)) cell.append(badge(effect), effect.collection + ' ');
            else cell.append(badge(effect, true));
        }
        if (matches) cell.append(element('div', job.action, 'uk-text-small uk-text-muted'));
    }
    function render() {
        const displayed = new Set();
        for (const row of rows()) {
            displayed.add(String(row.swac_dataset.id));
            paintRow(row);
        }
        if (!targets.length || result === undefined) return;
        const focused = document.activeElement === search;
        search.placeholder = text('search');
        search.setAttribute('aria-label', search.placeholder);
        panel.removeAttribute('swac_lang');
        panel.replaceChildren(element('h4', text('usage')));
        if (!result || result.unavailable || result.partial)
            panel.append(element('p', text(!result || result.unavailable ? 'failed' : 'incomplete'), 'uk-alert-warning'));
        if (!result?.jobs.size) {
            if (result && !result.partial) panel.append(text('no_usage'));
            return;
        }
        const table = effectTable('job', 'action', 'access');
        const body = table.createTBody();
        for (const [job, effects] of result.jobs) {
            if (job.storage === context.storage && displayed.has(job.id)) continue;
            const row = body.insertRow();
            const link = element('a', job.name);
            link.href = jobUrl(job.id, job.storage);
            row.insertCell().append(link, element('div', job.storage, 'uk-text-small uk-text-muted'));
            row.insertCell().textContent = job.action;
            const cell = row.insertCell();
            for (const effect of effects) cell.append(badge(effect), ' ' + effect.collection + ' ');
        }
        if (body.rows.length < result.jobs.size) panel.append(element('p', text('assigned'), 'uk-text-small uk-text-muted'));
        if (!body.rows.length) return;
        search.oninput = () => {
            for (const row of body.rows)
                row.hidden = !row.textContent.toLowerCase().includes(search.value.toLowerCase());
        };
        search.oninput();
        panel.append(status('automatic'), search, table);
        if (focused) search.focus({preventScroll: true});
    }
    render();
    const refresh = observe(container, () => usages(context, targets), value => {
        result = value;
        painted = new WeakSet();
        render();
        container.querySelector('table')?.swac_tableHierarchy?.filter();
    }, onLanguageChange);
    return {render, refresh};
}
