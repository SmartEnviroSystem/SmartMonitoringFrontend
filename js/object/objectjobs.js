import ViewHandler from '/SWAC/swac/ViewHandler.js';
import {settings, usages, objectTargets, targetKey, sessionKey, readJSON} from '../datajobs/effects.js';
import {badge} from '../datajobs/effectview.js';
import {ensureJobViewAvailable} from '../datajobs/jobavailability.js';
import {createJobList, lastOutcome} from '../datajobs/joblist.js';

const text = key => window.swac.lang.getTranslationForId(key);

function node(tag, className = '', content = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = content;
    return element;
}

function translated(tag, key, className) {
    const element = node(tag, className, text(key));
    element.setAttribute('swac_lang', key);
    return element;
}

// Keep one entry per object, job storage and job id, including manual-only links.
export function groupObjectJobs(objects, assignments, usage, context) {
    const groups = new Map();
    const owners = new Map();
    let ambiguous = false;
    for (const object of objects) {
        if (!/^\d+$/.test(object?.id)) continue;
        const group = {object, jobs: new Map()};
        groups.set(String(object.id), group);
        for (const target of objectTargets(object, context)) {
            const key = targetKey(target);
            if (!owners.has(key)) owners.set(key, []);
            owners.get(key).push(group);
        }
    }
    function entry(group, storage, id) {
        if (!group.jobs.has(storage)) group.jobs.set(storage, new Map());
        const jobs = group.jobs.get(storage);
        if (!jobs.has(id)) jobs.set(id, {effects: [], manual: false});
        return jobs.get(id);
    }
    for (const link of assignments) {
        const group = groups.get(String(link?.oo_id));
        const id = String(link?.datajob_id);
        if (!group || !/^\d+$/.test(id)) continue;
        if (usage.primary && !usage.primary.jobs.has(id)) continue;
        entry(group, context.storage, id).manual = true;
    }
    for (const [job, effects] of usage.jobs) {
        for (const effect of effects) {
            const candidates = owners.get(effect.key) || [];
            // A shared collection alone cannot identify the object.
            if (candidates.length > 1) ambiguous = true;
            for (const group of candidates) {
                if (candidates.length > 1 && !group.jobs.get(job.storage)?.get(job.id)?.manual) continue;
                entry(group, job.storage, job.id).effects.push(effect);
            }
        }
    }
    return {linked: [...groups.values()].filter(group => group.jobs.size), ambiguous};
}

async function loadGroups(context, objectId) {
    const model = window.swac.Model;
    const objects = await model.loadSets({fromName: 'tbl_observedobject',
        fromWheres: {includes: 'id,name,data_collection,meta_collection', order: 'name,ASC'}});
    const targets = new Map();
    for (const object of objects) {
        if (objectId != null && String(object.id) !== String(objectId)) continue;
        for (const target of objectTargets(object, context)) targets.set(targetKey(target), target);
    }
    const [usage, assignments] = await Promise.all([
        usages(context, [...targets.values()]),
        model.loadSets({fromName: context.collection + '_join_oo'})
            .catch(() => null)
    ]);
    const {linked, ambiguous} = groupObjectJobs(objects, assignments || [], usage, context);
    const groups = linked.filter(group => objectId == null || String(group.object.id) === String(objectId));
    groups.sort((a, b) => String(a.object.name).localeCompare(String(b.object.name)));
    return {groups, ambiguous, partial: usage.partial || !assignments};
}

// Display only collections from the object definition on the configured instance.
async function mountTable(host, collection, objectId, shared) {
    if (!/^[\w-]+$/.test(collection)) throw new Error('Invalid collection');
    const {definitions, context, request} = shared;
    if (!definitions.has(collection)) {
        const load = window.swac.Model.getValueDefinitions({fromName: collection})
            .catch(error => { definitions.delete(collection); throw error; });
        definitions.set(collection, load);
    }
    const fields = await definitions.get(collection);
    const has = name => fields.some(field => field.name === name);
    const time = fields.find(field => field.name === 'ts')
        || fields.find(field => String(field.type).startsWith('timestamp'));
    const order = time?.name || (has('id') ? 'id' : null);
    const base = new URL(context.smartdataurl.replace(/\/?$/, '/'), location.href);
    const url = new URL('smartdata/records/' + encodeURIComponent(collection), base);
    url.search = new URLSearchParams({storage: context.storage, size: 5});
    if (order && /^\w+$/.test(order)) url.searchParams.set('order', order + ',DESC');
    if (has('oo_id')) url.searchParams.set('filter', 'oo_id,eq,' + objectId);
    if (time && /^\w+$/.test(time.name)) url.searchParams.append('filter', time.name + ',nis');

    // Present receives a fresh snapshot in server order. A shared, accumulating
    // SWAC store would keep deleted rows and old values for existing ids.
    host.setAttribute('swa', 'Present');
    host.innerHTML = `<table class="uk-table uk-table-small uk-table-divider uk-table-striped">
        <thead><tr></tr></thead>
        <tbody><tr class="swac_repeatForSet"></tr></tbody>
    </table>`;
    // Bind arbitrary column names and database values as text, including JSON.
    window[host.id + '_options'] = {
        showWhenNoData: true,
        plugins: new Map(),
        customAfterAddSet(set, rows) {
            for (const value of set.cells) {
                const cell = rows[0].insertCell();
                cell.textContent = value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : value;
                cell.title = cell.textContent;
            }
        }
    };
    try {
        await new ViewHandler().load(host);
    } finally {
        delete window[host.id + '_options'];
    }
    const view = host.swac_comp;
    const header = host.querySelector('thead tr');
    return async () => {
        const body = await request(url.href, () => readJSON(url, view.options.fromHeaders));
        if (body.records !== null && !Array.isArray(body.records)) throw new Error('Invalid records');
        const records = (body.records || []).slice(0, 5);
        const columns = [...new Set(records.flatMap(record => Object.keys(record)))];
        view.removeAllData();
        view.removeNoDataInformation(host);
        header.replaceChildren(...columns.map(column => node('th', '', column)));
        if (!records.length) view.insertNoDataInformation();
        else view.addData(collection, records.map((record, index) => ({
            id: index + 1, cells: columns.map(column => record[column])
        })));
    };
}

function mountCard(row, record, link, object, storage, section, shared) {
    const name = row.querySelector('a');
    name.href = window.swac.config.app_root + '/sites/datajobs/job_detals.html?' + new URLSearchParams({id: record.id, storage});
    const toggle = node('button', 'uk-icon-button uk-margin-small-right');
    toggle.type = 'button';
    toggle.setAttribute('uk-icon', 'chevron-down');
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', record.name || '#' + record.id);
    toggle.addEventListener('click', () => {
        const collapsed = row.classList.toggle('job-collapsed');
        toggle.setAttribute('aria-expanded', String(!collapsed));
        if (!collapsed) for (const update of tables) update();
    });
    const tables = [];
    name.before(toggle);
    name.className = 'uk-text-bold';
    name.textContent = record.name || '#' + record.id;
    name.after(node('div', 'uk-text-meta', [record.action, storage].filter(Boolean).join(' · ')));
    const effects = row.querySelector('[attrname="job_effects"]');
    function renderEffects() {
        effects.replaceChildren();
        if (link.manual) effects.append(translated('span', 'object_jobs_manual', 'uk-label uk-margin-small-right'));
        for (const effect of link.effects) {
            const icon = badge(effect);
            if (link.effects.length > 1) icon.append(' · ' + effect.collection);
            effects.append(icon);
        }
    }
    renderEffects();
    shared.translate.add(renderEffects);
    for (const attr of ['status', 'last_result', 'last_duration']) {
        const field = row.querySelector('[attrname="job_' + attr + '"]');
        field.before(translated('span', 'job_column_' + attr, 'uk-text-meta uk-margin-small-right'));
    }
    const time = node('time');
    time.dataset.jobTime = '';
    const when = row.insertCell();
    when.append(translated('span', 'job_history_time', 'uk-text-meta uk-margin-small-right'), time);
    const database = row.insertCell();
    database.className = 'job-database';
    const targets = link.effects.length ? link.effects : objectTargets(object, shared.context);
    const collections = new Set(targets.map(target => target.collection));
    if (!collections.size) database.append(translated('p', 'object_jobs_no_table', 'uk-text-muted'));
    if (!link.effects.length && collections.size)
        database.append(translated('div', 'object_jobs_manual_table', 'uk-text-meta'));
    for (const collection of collections) {
        const details = node('details');
        const summary = node('summary', 'uk-text-bold', collection);
        const host = node('div', 'uk-overflow-auto');
        const loading = node('span');
        loading.setAttribute('uk-spinner', 'ratio: 0.6');
        const error = translated('p', 'object_jobs_table_error', 'uk-text-warning');
        error.hidden = true;
        host.id = section.id + '_table_' + section.tables.length;
        details.append(summary, loading, error, host);
        database.append(details);
        let refresh, pending;
        async function update() {
            if (!section.open || row.classList.contains('job-collapsed') || !details.open || pending) return;
            pending = true;
            try {
                refresh ??= await mountTable(host, collection, object.id, shared);
                await refresh();
                host.hidden = false;
                error.hidden = true;
            } catch {
                host.hidden = true;
                error.hidden = false;
            } finally {
                loading.remove();
                pending = false;
            }
        }
        tables.push(update);
        section.tables.push(update);
        details.addEventListener('toggle', update);
        details.open = true;
    }
}

// Closed objects have no mounted job list. Query recent logs in batches and
// remove jobs already covered so a frequent writer cannot hide slower jobs.
async function refreshCounters(sections, context) {
    const byStorage = new Map();
    for (const section of sections) {
        if (section.open) continue;
        for (const [storage, links] of section.jobs) {
            if (!byStorage.has(storage)) byStorage.set(storage, new Map());
            const jobs = byStorage.get(storage);
            for (const id of links.keys()) {
                if (!jobs.has(id)) jobs.set(id, []);
                jobs.get(id).push(section);
            }
        }
    }
    const base = new URL(context.smartdataurl.replace(/\/?$/, '/'), location.href);
    for (const [storage, jobs] of byStorage) {
        const url = new URL('smartdata/records/' + context.collection + '_log', base);
        while (jobs.size) {
            const ids = [...jobs.keys()].slice(0, 100);
            url.search = new URLSearchParams({storage, filter: 'datajob_id,in,' + ids.join(','),
                order: 'ts,DESC', size: 100, includes: 'datajob_id,ts,runstate,iserror,wastimeout,result'});
            const {records} = await readJSON(url);
            if (records !== null && !Array.isArray(records)) return;
            const latest = new Map();
            for (const log of records || []) {
                const id = String(log.datajob_id);
                if (!latest.has(id)) latest.set(id, log);
            }
            const before = jobs.size;
            for (const id of ids) {
                if (!latest.has(id) && records?.length) continue;
                for (const section of jobs.get(id)) {
                    if (!section.open) section.setOutcome(storage, id, latest.get(id));
                }
                jobs.delete(id);
            }
            if (jobs.size === before) break;
        }
    }
}

/** Mount all linked objects or limit the reusable view to one oo_id. */
export async function createObjectJobs(container, {objectId} = {}) {
    if (!container?.id) throw new Error('Object jobs require a container with a unique id.');
    const context = settings();
    const identity = JSON.stringify([sessionKey(), context]);
    const availability = ensureJobViewAvailable(container, context);
    if (!await availability) return;
    container.replaceChildren(translated('p', 'job_effect_loading'));
    let result;
    try {
        result = await loadGroups(context, objectId);
    } catch {
        container.replaceChildren(translated('p', 'object_jobs_error', 'uk-alert-warning'));
        return;
    }
    const sections = [];
    const shared = {context, definitions: new Map(), translate: new Set(), request};
    const pending = new Map();
    function request(key, load) {
        if (!pending.has(key)) pending.set(key, load().finally(() => pending.delete(key)));
        return pending.get(key);
    }
    container.replaceChildren();
    if (result.partial) container.append(translated('p', 'object_jobs_partial', 'uk-alert-warning'));
    if (result.ambiguous) container.append(translated('p', 'object_jobs_shared', 'uk-alert-warning'));
    if (!result.groups.length && !result.partial && !result.ambiguous)
        container.append(translated('p', 'object_jobs_empty', 'uk-text-muted'));
    for (const {object, jobs} of result.groups) {
        const section = node('details', 'object-jobs uk-card uk-card-default uk-card-small uk-margin');
        section.id = container.id + '_object_' + object.id;
        section.tables = [];
        section.views = [];
        sections.push(section);
        const count = [...jobs.values()].reduce((sum, map) => sum + map.size, 0);
        const summary = node('summary', 'uk-card-header');
        const chevron = node('span', 'object-chevron');
        chevron.setAttribute('uk-icon', 'chevron-right');
        chevron.setAttribute('aria-hidden', 'true');
        const counter = node('span', 'uk-badge uk-margin-small-left', count);
        const failed = new Set();
        section.jobs = jobs;
        section.setOutcome = (storage, id, log) => {
            const key = storage + ':' + id;
            if (lastOutcome(log) === 'failed') failed.add(key);
            else failed.delete(key);
            counter.classList.toggle('object-jobs-failed', failed.size > 0);
        };
        summary.append(chevron, node('span', 'uk-text-bold', object.name || '#' + object.id), counter);
        const body = node('div', 'uk-card-body');
        const detail = translated('a', 'object_jobs_details', 'uk-link-text');
        detail.href = window.swac.config.app_root + '/sites/object/view.html?' + new URLSearchParams({oo_id: object.id,
            ...(object.data_collection ? {data_collection: object.data_collection} : {})});
        summary.append(detail);
        section.append(summary, body);
        container.append(section);
        let loaded = false;
        section.addEventListener('toggle', async () => {
            if (!section.open) return;
            if (loaded) return refresh(section, true);
            loaded = true;
            for (const [storage, links] of jobs) {
                const host = node('div');
                host.id = section.id + '_jobs_' + body.childElementCount;
                body.append(host);
                host.append(translated('p', 'job_effect_loading'));
                try {
                    const view = await createJobList(host, {
                        storage, fromWheres: {filter: 'id,in,' + [...links.keys()].join(',')},
                        refreshInterval: 0,
                        cards: {
                            availability,
                            states: load => request('states:' + storage, load),
                            latest: (id, load) => request('log:' + storage + ':' + id, load),
                            mount: (row, record) => mountCard(row, record, links.get(String(record.id)),
                                object, storage, section, shared),
                            update(row, info) {
                                if (info?.log) section.setOutcome(storage, row.swac_dataset.id, info.log);
                                const time = row.querySelector('[data-job-time]');
                                if (!time) return;
                                const date = new Date(info?.log?.ts ?? NaN);
                                const value = Number.isFinite(+date) ? date.toLocaleString(window.swac.lang.activeLang) : '—';
                                if (time.textContent !== value) time.textContent = value;
                            }
                        }
                    });
                    if (view) section.views.push(view);
                } catch {
                    host.replaceChildren(translated('p', 'object_jobs_error', 'uk-alert-warning'));
                }
            }
        });
        if (objectId != null) section.open = true;
    }
    function refresh(section, tables) {
        for (const view of section.views) view.refreshJobStatus();
        if (tables) for (const update of section.tables) update();
    }
    let tick = 0;
    if (!sections.length) return;
    let updating = false;
    async function updateCounters() {
        if (updating) return;
        updating = true;
        try {
            await refreshCounters(sections, context);
        } catch {
            // Keep the last known results until the next successful refresh.
        } finally {
            updating = false;
        }
    }
    updateCounters();
    function translate() {
        for (const render of shared.translate) render();
    }
    document.addEventListener('swac_lang_loaded', translate);
    const timer = setInterval(() => {
        if (!container.isConnected) return dispose();
        if (document.hidden) return;
        if (identity !== JSON.stringify([sessionKey(), settings()])) return location.reload();
        tick++;
        if (tick % 6 === 0) updateCounters();
        for (const section of sections) if (section.open) refresh(section, tick % 6 === 0);
    }, 5000);
    function dispose() {
        clearInterval(timer);
        document.removeEventListener('swac_lang_loaded', translate);
    }
    return dispose;
}
