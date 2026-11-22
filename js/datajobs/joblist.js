import ViewHandler from '/SWAC/swac/ViewHandler.js';

/** Mount into an empty, uniquely named container after swac_components_complete.
 * The source supplies job definitions; SmartDataJobs supplies their live state.
 */
export async function createJobList(container, {
    fromName = 'datajobs',
    fromWheres = {},
    objectId,
    relations,
    loadRelations = loadJobRelations,
    apiBase = '/SmartDataJobs/smartdatajobs/jobexecution/',
    smartdataurl = '/SmartData',
    storage = 'smartmonitoring',
    collection = 'datajobs',
    refreshInterval = 5000
} = {}) {
    if (!container || !container.id)
        throw new Error('Joblist requires a container with a unique id.');

    if (objectId != null) {
        if (!/^\d+$/.test(String(objectId)))
            throw new Error('Invalid monitoring object id.');
        const assignments = await window.swac.Model.load({
            fromName: collection + '_join_oo',
            fromWheres: {storage, filter: 'oo_id,eq,' + objectId}
        });
        const ids = new Set(assignments.getSets().filter(link => link?.datajob_id != null)
            .map(link => String(link.datajob_id)));
        if (ids.size) {
            relations = relations ?? await loadJobRelations(null, {collection, storage});
            // Include every active successor, without following links back to other roots.
            const pending = [...ids];
            for (let index = 0; index < pending.length; index++) {
                for (const edge of relations) {
                    const child = String(edge.childId);
                    if (String(edge.parentId) === pending[index] && !ids.has(child)) {
                        ids.add(child);
                        pending.push(child);
                    }
                }
            }
            relations = relations.filter(edge => ids.has(String(edge.parentId)) && ids.has(String(edge.childId)));
            const filter = 'id,in,' + [...ids].join(',');
            fromWheres = {...fromWheres, filter: fromWheres.filter ? fromWheres.filter + '&filter=' + filter : filter};
        } else {
            // An empty assignment must never fall back to showing all jobs.
            fromName = 'none';
            fromWheres = {};
            relations = [];
        }
    }

    const response = await fetch(new URL('../../sites/datajobs/joblist.html', import.meta.url));
    if (!response.ok)
        throw new Error('Could not load joblist.html: ' + response.status);
    container.innerHTML = await response.text();

    const list = container.querySelector('[data-joblist="list"]');
    const history = container.querySelector('[data-joblist="history"]');
    const modal = container.querySelector('[data-joblist="history-modal"]');
    const message = container.querySelector('[data-joblist="message"]');
    list.id = container.id + '_list';
    history.id = container.id + '_history';
    modal.id = container.id + '_history_modal';
    const where = Object.entries(fromWheres).flatMap(([key, value]) =>
        String(value).split('&' + key + '=').map(part => key + '=' + part)).join(' AND ');
    list.setAttribute('swa', 'Present FROM ' + fromName + (where ? ' WHERE ' + where : ''));

    const states = new Map();
    const busy = new Set();
    let edges = relations || [];
    let view;
    let refreshPromise;
    let stateError = '';
    let logError = '';
    let actionError = '';
    const text = key => window.swac.lang.getTranslationForId(key) || key;
    const parents = id => [...new Set(edges.filter(edge => String(edge.childId) === String(id))
        .map(edge => String(edge.parentId)))];
    const current = record => states.get(String(record.id));
    const active = state => state === 'running' || state === 'waiting';

    function rootId(id) {
        id = String(id);
        const seen = new Set();
        while (!seen.has(id)) {
            seen.add(id);
            const previous = parents(id);
            if (!previous.length) return id;
            if (previous.length !== 1) return null;
            id = previous[0];
        }
        return null;
    }
    function chainActive(record) {
        const root = rootId(record.id);
        if (root === null || [...busy].some(id => rootId(id) === root)) return true;
        const members = [...states].filter(([id]) => rootId(id) === root);
        const rootTime = Date.parse(states.get(root)?.log?.ts);
        const failed = members.some(([, info]) => !active(info.state) && info.logCurrent
            && lastOutcome(info.log) === 'failed'
            && (!Number.isFinite(rootTime) || Date.parse(info.log?.ts) >= rootTime));
        // Waiting successors cannot proceed after a failure; allow restarting the chain.
        return members.some(([, info]) => info.state === 'running'
            || (info.state === 'waiting' && !failed));
    }
    function hasRunningDescendant(record) {
        return hasDescendant(record, info => info?.state === 'running');
    }
    function hasDescendant(record, matches) {
        const pending = [String(record.id)];
        const visited = new Set(pending);
        for (let index = 0; index < pending.length; index++) {
            for (const edge of edges) {
                const child = String(edge.childId);
                if (String(edge.parentId) !== pending[index] || visited.has(child)) continue;
                visited.add(child);
                if (matches(states.get(child))) return true;
                pending.push(child);
            }
        }
        return false;
    }

    // Display rules; execution guards and API calls remain separate.
    function showStart(record) {
        return !!current(record)?.state && current(record).state !== 'running'
            && !parents(record.id).length && !hasRunningDescendant(record);
    }
    function showReplay(record) {
        const info = current(record);
        return !!info?.state && !active(info.state) && parents(record.id).length > 0
            && rootId(record.id) !== null && info.logCurrent && lastOutcome(info.log) === 'failed';
    }
    function showStop(record) {
        return current(record)?.state === 'running' || hasRunningDescendant(record);
    }

    function canStart(record) {
        return !!current(record)?.state && !parents(record.id).length && !chainActive(record);
    }
    function canReplay(record) {
        return showReplay(record) && !chainActive(record);
    }
    function canStop(record) {
        return current(record)?.state === 'running' && current(record)?.stoppable === true;
    }

    window[history.id + '_options'] = {showWhenNoData: true};
    window[list.id + '_options'] = {
        rowHover: true,
        showWhenNoData: true,
        customAfterAddSet: () => queueMicrotask(() => { if (view) render(); }),
        plugins: new Map([
            ['TableFilter', {id: 'TableFilter', active: true}],
            ['TableSort', {id: 'TableSort', active: true}],
            ['TableHierarchy', {
                id: 'TableHierarchy', active: true, linear: true,
                ...(relations === undefined ? {loadRelations: async component => {
                    edges = await loadRelations(component, {collection, storage});
                    return edges;
                }} : {relations}),
                expandWhen: record => current(record)?.state === 'running'
            }],
            ['TableActions', {
                id: 'TableActions', active: true,
                actions: [
                    {
                        id: container.id + '_show', icon: 'history',
                        get title() { return text('job_show_histoy'); },
                        onClick: show
                    },
                    {
                        id: container.id + '_play', icon: 'play',
                        get title() { return text('job_start'); },
                        visible: showStart,
                        disabled: record => busy.has(String(record.id)) || !canStart(record),
                        onClick: record => execute('start', record, canStart)
                    },
                    {
                        id: container.id + '_replay', icon: 'refresh',
                        get title() { return text('job_replay'); },
                        visible: showReplay,
                        disabled: record => busy.has(String(record.id)),
                        onClick: record => execute('start', record, canReplay)
                    },
                    {
                        id: container.id + '_stopJob', icon: 'ban',
                        get title() { return text('job_stop'); },
                        visible: showStop,
                        disabled: record => busy.has(String(record.id)),
                        onClick: record => execute('stop', record, canStop)
                    }
                ]
            }]
        ])
    };

    const handler = new ViewHandler();
    await handler.load(history);
    await handler.load(list);
    view = list.swac_comp;

    window.swac.lang.translateAll(container);
    render();
    await refresh();
    // Poll only while this instance is attached; no global lifecycle changes.
    function poll() {
        if (refreshInterval > 0 && container.isConnected)
            setTimeout(async () => {
                if (!container.isConnected) return;
                await refresh();
                poll();
            }, refreshInterval);
    }
    poll();
    view.refreshJobStatus = refresh;
    return view;

    async function request(action, id) {
        const base = new URL(apiBase.endsWith('/') ? apiBase : apiBase + '/', window.location.href);
        const url = new URL(action, base);
        for (const [key, value] of Object.entries({smartdataurl, storage, collection, ...(id == null ? {} : {id})}))
            url.searchParams.set(key, value);
        const response = await fetch(url, {credentials: 'same-origin', cache: 'no-store'});
        const body = await response.json();
        if (!response.ok || body.errors?.length)
            throw new Error(body.errors?.join('; ') || 'HTTP ' + response.status);
        if (action === 'start' && Array.isArray(body.jobs)) {
            const failures = body.jobs.filter(job => job.state === 'failed' || job.paramError);
            if (failures.length) {
                const details = failures.map(job => {
                    const reason = [...new Set([job.paramError, job.statemsg].filter(Boolean))].join(' — ');
                    return (job.name || '#' + (job.id ?? id)) + ': ' + (reason || text('job_result_error'));
                });
                throw new Error(details.join('; '));
            }
        }
        return body;
    }
    async function latestLog(id, runtime) {
        const hint = runtime.lastlog?.[0];
        if (hint && Object.hasOwn(hint, 'result')) return hint;
        const source = await window.swac.Model.load({
            fromName: collection + '_log',
            fromWheres: {storage, filter: 'datajob_id,eq,' + id, order: 'ts,DESC', size: 1},
            fromHeaders: view.options.fromHeaders,
            reloadInterval: refreshInterval > 0 ? refreshInterval : 1000
        });
        // Model returns a cached sparse source, potentially containing older logs.
        return source.getSets().filter(Boolean).reduce((latest, log) => {
            if (!latest) return log;
            const delta = Date.parse(log.ts) - Date.parse(latest.ts);
            return delta > 0 || (delta === 0 && Number(log.id) > Number(latest.id)) ? log : latest;
        }, null);
    }
    function refresh() {
        if (!refreshPromise)
            refreshPromise = refreshState().finally(() => { refreshPromise = null; });
        return refreshPromise;
    }
    async function refreshState() {
        if (objectId != null && !rows().length) {
            render();
            return;
        }
        stateError = '';
        logError = '';
        try {
            const body = await request('states');
            if (!Array.isArray(body.jobs) || body.jobs.some(job => job.error && job.id == null))
                throw new Error('Invalid SmartDataJobs states response.');

            // BEGIN DEBUG RESPONSE: remove this block after testing.
            if (objectId == null) {
                // Local sample responses only. Negative ids distinguish them from real jobs.
                const log = (state, step, statemsg = '', timeout = false) => ({
                    ts: '2026-11-22T10:' + String(step).padStart(2, '0') + ':00Z',
                    result: JSON.stringify({state, statemsg}),
                    iserror: state === 'failed' || state === 'error',
                    wastimeout: timeout
                });
                const job = (id, name, state, lastlog = {result: null}) => ({
                    id, name: '[DEBUG] ' + name, state, stoppable: false, lastlog: [lastlog]
                });
                const debugJobs = [
                    // Running chain: successful steps stay yellow, the last step waits.
                    job(-10, 'Kette läuft — Schritt 1', 'stopped', log('finished', 0)),
                    job(-11, 'Kette läuft — Schritt 2', 'running'),
                    job(-12, 'Kette läuft — Schritt 3', 'waiting'),

                    // Complete chain: all three steps turn green.
                    job(-20, 'Kette erfolgreich — Schritt 1', 'stopped', log('finished', 0)),
                    job(-21, 'Kette erfolgreich — Schritt 2', 'stopped', log('finished', 1)),
                    job(-22, 'Kette erfolgreich — Schritt 3', 'stopped', log('finished', 2)),

                    // Failed chain: yellow success, red error, gray waiting.
                    job(-30, 'Kette mit Fehler — Schritt 1', 'stopped', log('finished', 0)),
                    job(-31, 'Kette mit Fehler — Schritt 2', 'stopped', log('failed', 1, 'Verarbeitung fehlgeschlagen (Exitcode 2).')),
                    job(-32, 'Kette mit Fehler — Schritt 3', 'waiting'),

                    // Timeout chain: the failed step gets a distinct red timeout badge.
                    job(-40, 'Kette mit Timeout — Schritt 1', 'stopped', log('finished', 0)),
                    job(-41, 'Kette mit Timeout — Schritt 2', 'stopped', log('failed', 1, 'Execution timeout nach 30 Sekunden.', true)),
                    job(-42, 'Kette mit Timeout — Schritt 3', 'waiting'),

                    // Independent jobs for comparing all badge variants.
                    job(-1, 'Einzeljob — läuft', 'running'),
                    job(-2, 'Einzeljob — wartet', 'waiting'),
                    job(-3, 'Einzeljob — erfolgreich', 'stopped', log('finished', 0)),
                    job(-4, 'Einzeljob — Fehler', 'stopped', log('failed', 0, 'Beispiel für einen fehlgeschlagenen Job.')),
                    job(-5, 'Einzeljob — Timeout', 'stopped', log('failed', 0, 'Execution timeout nach 30 Sekunden.', true)),
                    job(-6, 'Einzeljob — noch nicht ausgeführt', 'stopped'),
                    job(-7, 'Einzeljob — abgebrochen', 'stopped', log('stopped', 0, 'Ausführung wurde abgebrochen.'))
                ];
                const debugEdges = [
                    {parentId: -10, childId: -11}, {parentId: -11, childId: -12},
                    {parentId: -20, childId: -21}, {parentId: -21, childId: -22},
                    {parentId: -30, childId: -31}, {parentId: -31, childId: -32},
                    {parentId: -40, childId: -41}, {parentId: -41, childId: -42}
                ];
                const newEdges = debugEdges.filter(edge => !edges.some(existing =>
                    existing.parentId === edge.parentId && existing.childId === edge.childId));
                if (newEdges.length) {
                    edges = [...edges, ...newEdges];
                    view.getPlugin('TableHierarchy').swac_comp.setRelations(edges);
                }
                body.jobs.push(...debugJobs);
                // Add missing display rows once; polling only replaces the sample response.
                const visibleIds = new Set(rows().map(row => String(row.swac_dataset.id)));
                const newJobs = debugJobs.filter(job => !visibleIds.has(String(job.id)));
                if (newJobs.length)
                    view.addData(view.options.fromName, newJobs.map(({id, name}) => ({id, name})));
            }
            // END DEBUG RESPONSE

            const runtime = new Map(body.jobs.map(job => [String(job.id), job]));
            const needed = new Set(rows().map(row => String(row.swac_dataset.id)));
            for (const id of [...needed]) for (const parent of parents(id)) needed.add(parent);
            const next = new Map([...runtime].map(([id, job]) => [id, {
                state: typeof job.state === 'string' ? job.state : null,
                stoppable: job.stoppable === true, log: null, logCurrent: false
            }]));
            await Promise.all([...needed].map(async id => {
                if (!runtime.has(id)) return;
                try {
                    const log = await latestLog(id, runtime.get(id));
                    const timestamp = runtime.get(id).lastlog?.[0]?.ts;
                    Object.assign(next.get(id), {log, logCurrent: !!log
                        && (!timestamp || Date.parse(timestamp) === Date.parse(log.ts))});
                } catch (error) {
                    logError = text('job_logs_unavailable');
                    console.error('Joblist: latest result could not be loaded.', error);
                }
            }));
            states.clear();
            for (const [id, info] of next) states.set(id, info);
        } catch (error) {
            states.clear();
            stateError = text('job_states_unavailable');
            console.error('Joblist: live states could not be loaded.', error);
        }
        render();
    }
    function rows() {
        return [...list.querySelectorAll('tr.swac_repeatedForSet')].filter(row => row.swac_dataset);
    }
    function render() {
        const {scrollX, scrollY} = window;
        for (const th of list.querySelectorAll('th[data-job-column]')) {
            // Preserve TableFilter's input and its original attribute key.
            const node = th.firstChild;
            const title = text('job_column_' + th.getAttribute('data-job-column').replace(/^job_/, ''));
            if (node?.nodeType === 3 && node.nodeValue !== title) node.nodeValue = title;
        }
        const actionHeader = list.querySelector('.swac_tableactions_header');
        if (actionHeader) update(actionHeader, 'textContent', text('job_column_actions'));
        for (const row of rows()) {
            const info = current(row.swac_dataset);
            const outcome = lastOutcome(info?.log);
            const result = outcome === 'ok'
                ? {label: 'job_result_success', tone: 'success'}
                : outcome === 'failed'
                    ? {label: resultLabel(info.log), tone: 'danger'}
                    : {label: 'job_result_unknown', tone: 'neutral'};
            const status = info?.state === 'running'
                ? {label: 'job_status_running', tone: 'warning'}
                : info?.state === 'waiting'
                    ? {label: 'job_status_waiting', tone: 'neutral'}
                    : info?.state === 'stopped'
                        ? (outcome === '—' ? {label: 'job_status_stopped', tone: 'neutral'} : result)
                        : {label: 'job_status_unknown', tone: 'neutral'};
            badge(row.querySelector('[attrname="job_status"]'), status,
                active(info?.state) ? '' : resultMessage(info?.log));
            badge(row.querySelector('[attrname="job_last_result"]'), result, resultMessage(info?.log));
            // The current API has no execution duration. Never derive it from log gaps.
            update(row.querySelector('[attrname="job_last_duration"]'), 'textContent', '—');
            const isRoot = !parents(row.swac_dataset.id).length;
            const rootTime = Date.parse(info?.log?.ts);
            const failedChild = isRoot && hasDescendant(row.swac_dataset, child =>
                child?.logCurrent && !active(child.state) && lastOutcome(child.log) === 'failed'
                && (!Number.isFinite(rootTime) || Date.parse(child.log?.ts) >= rootTime));
            const warning = row.querySelector('[data-job-chain-warning]');
            update(warning, 'hidden', !failedChild);
            update(warning, 'title', text('job_chain_child_failed'));
            if (warning.getAttribute('aria-label') !== text('job_chain_child_failed'))
                warning.setAttribute('aria-label', text('job_chain_child_failed'));
            update(row.querySelector('[data-job-running]'), 'hidden',
                info?.state !== 'running' && !(isRoot && hasRunningDescendant(row.swac_dataset)));
        }
        view.getPlugin('TableHierarchy').swac_comp.render();
        view.getPlugin('TableActions').swac_comp.refresh();
        update(message, 'textContent', [stateError, logError, actionError].filter(Boolean).join(' '));
        update(message, 'hidden', !message.textContent);
        update(message, 'className', actionError ? 'uk-alert-danger' : 'uk-alert-warning');
        if (window.scrollX !== scrollX || window.scrollY !== scrollY)
            window.scrollTo({left: scrollX, top: scrollY, behavior: 'instant'});
    }
    function badge(element, {label, tone}, tooltip) {
        update(element, 'className', 'uk-badge ' + (tone === 'neutral'
            ? 'uk-background-muted uk-text-emphasis' : 'uk-label-' + tone));
        if (element.getAttribute('swac_lang') !== label) element.setAttribute('swac_lang', label);
        update(element, 'textContent', text(label));
        update(element, 'title', tooltip || '');
    }
    function update(element, property, value) {
        if (element[property] !== value) element[property] = value;
    }
    async function execute(action, record, allowed) {
        const id = String(record.id);
        if (busy.has(id) || !allowed(record)) return;
        busy.add(id);
        actionError = '';
        render();
        try {
            await request(action, id);
            if (refreshPromise) await refreshPromise;
            await refresh();
        } catch (error) {
            actionError = text('job_action_failed') + ' ' + error.message;
            if (refreshPromise) await refreshPromise;
            await refresh();
        } finally {
            busy.delete(id);
            render();
        }
    }
    function show(record) {
        history.swac_comp.removeAllData();
        const params = new URLSearchParams({storage, filter: 'datajob_id,eq,' + record.id, order: 'id,DESC'});
        history.swac_comp.addDataFromReference('ref://' + collection + '_log?' + params)
            .catch(error => { actionError = text('job_action_failed') + ' ' + error.message; render(); });
        UIkit.modal(modal).show();
    }
}

function resultLabel(log) {
    const timeout = log?.wastimeout;
    if (timeout === true || timeout === 'true' || timeout === 1) return 'job_result_timeout';
    return ['stopped', 'aborted', 'cancelled'].includes(resultState(log))
        ? 'job_result_aborted' : 'job_result_error';
}

function resultMessage(log) {
    let result = log?.result;
    if (typeof result === 'string') {
        try { result = JSON.parse(result); } catch { return ''; }
    }
    return typeof result === 'object' && result !== null
        ? String(result.statemsg || result.stateMsg || result.paramError || '') : '';
}

function resultState(log) {
    let result = log?.result;
    if (typeof result === 'string') {
        try { result = JSON.parse(result); } catch { return result.toLowerCase(); }
    }
    return typeof result?.state === 'string' ? result.state.toLowerCase() : null;
}

function lastOutcome(log) {
    if (!log) return '—';
    const yes = value => value === true || value === 'true' || value === 1;
    const no = value => value === false || value === 'false' || value === 0;
    if (yes(log.iserror) || yes(log.wastimeout)
            || ['failed', 'error', 'stopped', 'aborted', 'cancelled'].includes(resultState(log))) return 'failed';
    if (['finished', 'ok', 'success'].includes(resultState(log))
            || (no(log.iserror) && no(log.wastimeout))) return 'ok';
    return '—';
}

async function loadJobRelations(view, {collection, storage}) {
    const source = await window.swac.Model.load({
        fromName: collection + '_chain',
        fromWheres: {storage, filter: 'active,eq,true'},
        fromHeaders: view?.options.fromHeaders
    });
    return source.getSets()
        .filter(link => link && (link.active === true || link.active === 'true' || link.active === 1))
        .map(link => ({parentId: link.pre_job_id, childId: link.post_job_id}));
}
