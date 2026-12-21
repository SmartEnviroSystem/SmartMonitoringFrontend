import {instance, invalidateEffects, sessionKey, loadEffects, loadObjectTargets, readJSON, settings} from './effects.js';
import {enabled, jobOf} from './jobruntime.js';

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

// A missing value leaves the decision to the backend.
export function reuseState(value) {
    return value == null ? 'automatic' : enabled(value) ? 'allowed' : 'never';
}

export function paintReuse(icon, value) {
    const state = reuseState(value);
    const title = window.swac.lang.getTranslationForId('job_reuse_' + state);
    if (icon.dataset.jobReuse !== state) icon.dataset.jobReuse = state;
    if (icon.title === title) return;
    icon.title = title;
    icon.setAttribute('aria-label', title);
}

export function badge(effect, compact = false) {
    const type = effectType(effect);
    const icon = icons.get(type) || 'link';
    const node = element('span', '', 'uk-badge uk-margin-small-right job-effect job-effect-' + (effect.category || 'unknown'));
    const origin = effect.external ? 'external' : effect.key ? 'automatic' : 'unresolved';
    node.title = [label(effect), ...(effect.category && effect.category !== 'read' ? [text(effect.category)] : []),
        resource(effect), text(origin)].join(' - ');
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

export function observe(container, load, paint, onLanguageChange) {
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
    const owners = await loadObjectTargets(context);
    await Promise.allSettled([...targets].map(async ([key, target]) => {
        const object = owners.get(key);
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

export function mountDetails(container, context, id, reusable) {
    const section = element('section', '', 'uk-margin');
    const content = element('div', text('loading'), 'uk-overflow-auto');
    content.setAttribute('role', 'status');
    content.setAttribute('swac_lang', 'job_effect_loading');
    const title = element('h3', text('title'), 'uk-heading-divider');
    title.setAttribute('swac_lang', 'job_effect_title');
    const reuse = element('p');
    const reuseIcon = element('span', '', 'job-reuse uk-margin-small-right');
    reuseIcon.dataset.jobReuse = reuseState(reusable);
    reuseIcon.setAttribute('uk-icon', 'icon: copy; ratio: 0.75');
    reuseIcon.setAttribute('aria-hidden', 'true');
    const reuseKey = 'job_reuse_' + reuseState(reusable);
    const reuseText = element('span', window.swac.lang.getTranslationForId(reuseKey));
    reuseText.setAttribute('swac_lang', reuseKey);
    reuse.append(reuseIcon, reuseText);
    section.append(reuse, title, content);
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

export function mountList(container, context, rows, onLanguageChange) {
    let painted = new WeakSet();
    let result;
    function paintRow(row) {
        const cell = row.querySelector('[attrname="job_effects"]');
        if (!cell || painted.has(cell)) return;
        painted.add(cell);
        const id = String(jobOf(row).id);
        const job = result?.jobs.get(id);
        const link = row.querySelector('a[href*="job_detals"]');
        if (link) link.href = jobUrl(id, context.storage);
        cell.replaceChildren();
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
        for (const effect of job?.effects || []) cell.append(badge(effect, true));
    }
    function render() {
        for (const row of rows()) paintRow(row);
    }
    render();
    const refresh = observe(container, () => loadEffects(context), value => {
        result = value;
        painted = new WeakSet();
        render();
        container.querySelector('table')?.swac_tableHierarchy?.filter();
    }, onLanguageChange);
    return {render, refresh};
}

export function paintObjectEffects(row, link, storage) {
    const cell = row.querySelector('[attrname="job_effects"]');
    const anchor = row.querySelector('a[href*="job_detals"]');
    if (anchor) anchor.href = jobUrl(link.job.id, storage);
    cell.replaceChildren(status('automatic'));
    for (const effect of link.effects) cell.append(badge(effect), effect.collection + ' ');
    cell.append(element('div', link.job.action, 'uk-text-small uk-text-muted'));
}
