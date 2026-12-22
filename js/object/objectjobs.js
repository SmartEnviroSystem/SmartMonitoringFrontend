import ViewHandler from '/SWAC/swac/ViewHandler.js';
import {settings, loadObjectJobs, sessionKey, readJSON} from '../datajobs/effects.js';
import {badge} from '../datajobs/effectview.js';
import {ensureJobViewAvailable} from '../datajobs/jobavailability.js';
import {createJobList, lastOutcome, pipelineHistory} from '../datajobs/joblist.js';

const text = key => window.swac.lang.getTranslationForId(key);

function node(tag, className = '', content = '') {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = content;
    return element;
}

function chevron() {
    const icon = node('span', 'object-chevron');
    icon.setAttribute('uk-icon', 'chevron-right');
    icon.setAttribute('aria-hidden', 'true');
    return icon;
}

function translated(tag, key, className) {
    const element = node(tag, className, text(key));
    element.setAttribute('swac_lang', key);
    return element;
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
                cell.textContent = value == null ? '-' : typeof value === 'object' ? JSON.stringify(value) : value;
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
        return time ? records[0]?.[time.name] : null;
    };
}

function dateLabel(value) {
    const date = new Date(value ?? NaN);
    return Number.isFinite(+date) ? date.toLocaleString(window.swac.lang.activeLang) : '';
}

function renderPipelines(host, pipelines, storage, shared) {
    host.replaceChildren();
    for (const {pipeline, snapshot, action} of pipelines) {
        const current = snapshot?.currentRun;
        const waiting = snapshot?.waitingRuns?.length || 0;
        const panel = node('div', 'job-pipeline-summary');
        const heading = node('div', 'job-pipeline-name', 'Pipeline: ' + (pipeline.name || '#' + pipeline.id));
        const play = node('button', 'uk-icon-button job-pipeline-start');
        play.type = 'button';
        play.disabled = action.disabled;
        play.title = text('job_start_pipeline');
        play.setAttribute('aria-label', play.title + ' - ' + (pipeline.name || '#' + pipeline.id));
        const icon = node('span');
        icon.setAttribute('uk-icon', 'icon: play');
        icon.setAttribute('aria-hidden', 'true');
        play.append(icon);
        play.addEventListener('click', action.start);
        panel.append(heading);
        if (typeof pipeline.desc === 'string' && pipeline.desc.trim())
            panel.append(node('div', 'uk-text-meta', pipeline.desc.trim()));
        if (current || snapshot?.state === 'running') {
            const running = translated('span', 'job_status_running', 'uk-badge uk-label-warning uk-margin-small-left');
            if (current?.chainrunid) running.title = current.chainrunid;
            heading.append(running);
        }
        if (waiting || snapshot?.state === 'waiting') {
            const queued = node('span', 'uk-badge uk-label-warning uk-margin-small-left', text('job_status_waiting'));
            if (waiting) queued.append(' (' + waiting + ')');
            heading.append(queued);
        }
        if (!current && !waiting && snapshot?.state === 'idle')
            heading.append(translated('span', 'job_pipeline_idle',
                'uk-badge uk-background-muted uk-text-emphasis uk-margin-small-left'));
        const result = node('span', '', text(snapshot ? 'job_effect_loading' : 'job_status_unknown'));
        const last = node('div', 'job-pipeline-last');
        const label = text('object_jobs_last_run') || text('job_column_last_result');
        if (label) last.append(node('span', 'uk-text-meta', label + ': '));
        last.append(result);
        panel.append(last, play);
        host.append(panel);
        if (!snapshot) continue;
        pipelineHistory(shared, storage, pipeline.id, snapshot).then(run => {
            result.textContent = text(run?.label || 'job_status_unknown');
            if (run?.id) {
                result.title = run.id;
                const time = dateLabel(run.ts);
                if (time) result.after(' (' + time + ')');
                result.className = 'uk-badge ' + (run.label === 'job_result_error' ? 'uk-label-danger'
                    : run.label === 'job_result_success' ? 'uk-label-success' : 'uk-background-muted uk-text-emphasis');
            }
        });
    }
}

// Keep one card (and one table preview) per job. Jobs shared by several
// pipelines get a common heading listing exactly those pipelines.
function groupCards(rows, memberships, edges, storage, shared, pipelineStart) {
    const groups = new Map();
    for (const row of rows) {
        const pipelines = memberships(row.swac_dataset);
        if (!pipelines.length) continue;
        const key = JSON.stringify(pipelines.map(pipeline => pipeline.id));
        if (!groups.has(key)) groups.set(key, {pipelines, cards: []});
        groups.get(key).cards.push(row);
    }
    const headings = [];
    for (const {pipelines, cards} of groups.values()) {
        // Its own table body frames the pipeline with its jobs.
        const body = node('tbody', 'job-pipeline-group');
        cards[0].closest('table').append(body);
        const header = node('tr', 'job-pipeline-heading');
        const cell = header.insertCell();
        cell.colSpan = cards[0].cells.length;
        body.append(header);
        headings.push({cell, pipelines});

        // Follow the chain through intermediate jobs even if they use other objects.
        const first = pipelines[0];
        const order = new Set([String(first.startjob_id)]);
        const chain = edges.filter(edge => String(edge.chainid) === String(first.id));
        for (const id of order) {
            for (const edge of chain) {
                if (String(edge.parentId) === id) order.add(String(edge.childId));
            }
        }
        const rank = new Map([...order].map((id, index) => [id, index]));
        const position = row => rank.get(String(row.swac_dataset.id)) ?? order.size;
        cards.sort((a, b) => position(a) - position(b));
        body.append(...cards);
    }
    let states = new Map();
    function paint() {
        for (const {cell, pipelines} of headings) {
            renderPipelines(cell, pipelines.map(pipeline => ({
                pipeline, snapshot: states.get(String(pipeline.id)), action: pipelineStart(pipeline)
            })), storage, shared);
        }
    }
    shared.translate.add(paint);
    return snapshots => {
        states = snapshots;
        paint();
    };
}

function mountCard(row, record, link, object, storage, section, shared) {
    const name = row.querySelector('a');
    name.href = window.swac.config.app_root + '/sites/datajobs/job_detals.html?' + new URLSearchParams({id: record.id, storage});
    const toggle = node('button', 'job-toggle');
    toggle.type = 'button';
    toggle.append(chevron());
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-label', record.name || '#' + record.id);
    toggle.addEventListener('click', () => {
        const collapsed = row.classList.toggle('job-collapsed');
        toggle.setAttribute('aria-expanded', String(!collapsed));
        if (!collapsed) for (const update of tables) update();
    });
    const tables = [];
    // The whole line opens the card, except its controls and selected text.
    row.addEventListener('click', event => {
        if (!event.target.closest('a, button, .job-database') && !String(window.getSelection())) toggle.click();
    });
    name.before(toggle);
    name.className = 'uk-text-bold';
    name.textContent = record.name || '#' + record.id;
    const metadata = node('div', 'uk-text-meta');
    if (record.action) metadata.append(translated('span', 'object_jobs_action'), ': ', record.action);
    if (shared.context.storages.length > 1) {
        const source = node('div');
        source.append(translated('span', 'object_jobs_storage'), ': ', storage);
        metadata.append(source);
    }
    name.after(metadata);
    const effects = row.querySelector('[attrname="job_effects"]');
    function renderEffects() {
        effects.replaceChildren();
        for (const effect of link.effects) {
            const icon = badge(effect);
            if (link.effects.length > 1) icon.append(': ' + effect.collection);
            effects.append(icon);
        }
    }
    renderEffects();
    shared.translate.add(renderEffects);
    for (const attr of ['status', 'last_result', 'last_duration']) {
        const field = row.querySelector('[attrname="job_' + attr + '"]');
        field.before(translated('span', 'job_column_' + attr, 'job-label'));
    }
    const time = node('time');
    time.dataset.jobTime = '';
    const when = row.insertCell();
    when.append(translated('span', 'job_history_time', 'job-label'), time);
    const database = row.insertCell();
    database.className = 'job-database';
    const collections = new Set(link.effects.map(effect => effect.collection));
    for (const collection of collections) {
        const details = node('details');
        const summary = node('summary', 'uk-text-bold');
        const latest = node('time');
        const info = node('span', 'uk-text-meta uk-margin-left');
        info.append(translated('span', 'object_jobs_latest'), ': ', latest);
        info.hidden = true;
        summary.append(chevron(), collection, info);
        let timestamp;
        const renderTime = () => {
            latest.textContent = dateLabel(timestamp);
            info.hidden = !latest.textContent;
        };
        shared.translate.add(renderTime);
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
                timestamp = await refresh();
                renderTime();
                host.hidden = false;
                error.hidden = true;
            } catch {
                timestamp = null;
                renderTime();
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
        result = await loadObjectJobs(context, objectId);
    } catch {
        container.replaceChildren(translated('p', 'object_jobs_error', 'uk-alert-warning'));
        return;
    }
    const sections = [];
    const shared = {context, histories: new Map(), definitions: new Map(), translate: new Set(), request};
    const pending = new Map();
    function request(key, load) {
        if (!pending.has(key)) pending.set(key, load().finally(() => pending.delete(key)));
        return pending.get(key);
    }
    container.replaceChildren();
    if (result.unavailable) container.append(translated('p', 'job_effect_failed', 'uk-alert-warning'));
    else if (result.partial) container.append(translated('p', 'object_jobs_partial', 'uk-alert-warning'));
    if (result.ambiguous) container.append(translated('p', 'job_effect_shared', 'uk-alert-warning'));
    if (!result.groups.length && !result.partial && !result.ambiguous)
        container.append(translated('p', 'object_jobs_empty', 'uk-text-muted'));
    const filter = node('select', 'uk-select uk-width-medium');
    const empty = translated('p', 'object_jobs_no_match', 'uk-text-muted');
    empty.hidden = true;
    for (const kind of ['all', 'read', 'write', 'failed']) {
        const option = translated('option', 'object_jobs_' + kind);
        option.value = kind;
        filter.append(option);
    }
    function applyFilter() {
        for (const section of sections) {
            section.hidden = filter.value !== 'all' && !section.filters.has(filter.value);
        }
        empty.hidden = sections.some(section => !section.hidden);
    }
    filter.addEventListener('change', applyFilter);
    if (result.groups.length && objectId == null) {
        const label = translated('label', 'object_jobs_filter', 'uk-margin-small-right');
        filter.id = container.id + '_filter';
        label.htmlFor = filter.id;
        container.append(label, filter, empty);
    }
    for (const {object, jobs} of result.groups) {
        const standalone = objectId != null;
        const section = standalone ? node('div', 'object-jobs')
            : node('details', 'object-jobs object-card');
        section.id = container.id + '_object_' + object.id;
        section.tables = [];
        section.views = [];
        sections.push(section);
        const body = standalone ? section : node('div', 'object-card-body');
        if (standalone) {
            section.open = true;
        } else {
            const count = [...jobs.values()].reduce((sum, map) => sum + map.size, 0);
            const summary = node('summary');
            const counter = node('span', 'uk-badge uk-margin-small-left', count);
            const failed = new Set();
            section.jobs = jobs;
            section.filters = new Set();
            for (const links of jobs.values()) {
                for (const link of links.values()) {
                    for (const effect of link.effects) section.filters.add(effect.kind);
                }
            }
            section.setOutcome = (storage, id, log) => {
                const key = storage + ':' + id;
                if (lastOutcome(log) === 'failed') failed.add(key);
                else failed.delete(key);
                if (failed.size) section.filters.add('failed');
                else section.filters.delete('failed');
                if (filter.value === 'failed') applyFilter();
                counter.classList.toggle('object-jobs-failed', failed.size > 0);
            };
            summary.append(chevron(), node('span', 'uk-text-bold', object.name || '#' + object.id), counter);
            const detail = translated('a', 'object_jobs_details', 'uk-link-text');
            detail.href = window.swac.config.app_root + '/sites/object/view.html?' + new URLSearchParams({oo_id: object.id,
                ...(object.data_collection ? {data_collection: object.data_collection} : {})});
            summary.append(detail);
            section.append(summary, body);
        }
        container.append(section);
        let loaded = false;
        async function showJobs() {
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
                            group: (rows, memberships, edges, pipelineStart) =>
                                groupCards(rows, memberships, edges, storage, shared, pipelineStart),
                            update(row, info) {
                                if (info?.log) section.setOutcome?.(storage, row.swac_dataset.id, info.log);
                                const time = row.querySelector('[data-job-time]');
                                if (!time) return;
                                const value = dateLabel(info?.log?.ts) || '-';
                                if (time.textContent !== value) time.textContent = value;
                            }
                        }
                    });
                    if (view) section.views.push(view);
                } catch {
                    host.replaceChildren(translated('p', 'object_jobs_error', 'uk-alert-warning'));
                }
            }
        }
        if (standalone) await showJobs();
        else section.addEventListener('toggle', showJobs);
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
