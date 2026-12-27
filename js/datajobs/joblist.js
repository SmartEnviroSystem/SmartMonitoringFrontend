import {settings, loadObjectJobs, readJSON} from './effects.js';
import {mountList, observe, paintObjectEffects, paintReuse, text as effectText} from './effectview.js';
import ViewHandler from '/SWAC/swac/ViewHandler.js';
import {ensureJobViewAvailable} from './jobavailability.js';
import {enabled, jobOf, pipelineMembers, pipelinesForJob, normalizeJobStates} from './jobruntime.js';
import {createJobHistory, createHistoryLoader, formatDuration, errorDescription} from './jobhistory.js';

// UIkit has no stop icon and no list of past runs.
UIkit.icon.add('stop', '<svg width="20" height="20" viewBox="0 0 20 20"><rect fill="none" stroke="#000" x="5.5" y="5.5" width="9" height="9"/></svg>');
UIkit.icon.add('job-history', '<svg width="20" height="20" viewBox="0 0 20 20"><path fill="none" stroke="#000" d="M3.5,4.5 H16.5 M3.5,9.5 H8 M3.5,14.5 H7"/><circle fill="none" stroke="#000" cx="13" cy="12.5" r="4.5"/><polyline fill="none" stroke="#000" points="13,9.8 13,12.7 15,13.8"/></svg>');

// Keep the full table and its filters in the object tab. Only rebuild the
// tables when the set of linked jobs changes, not on every status update.
export async function createObjectJobLists(container, objectId) {
    if (!/^\d+$/.test(String(objectId))) throw new Error('Invalid monitoring object id.');
    const context = settings();
    const availability = ensureJobViewAvailable(container, context);
    if (!await availability) return;
    const notice = document.createElement('p');
    notice.textContent = effectText('usage_loading');
    container.replaceChildren(notice);
    let tables = [];
    let signature;
    let sequence = 0;
    observe(container, () => loadObjectJobs(context, objectId), result => {
        const jobs = result?.groups[0]?.jobs || new Map();
        const message = !result || result.unavailable ? 'failed' : !jobs.size ? 'no_usage' : null;
        notice.hidden = !message;
        notice.className = message === 'no_usage' ? 'uk-text-muted' : 'uk-alert-warning';
        notice.textContent = message ? effectText(message) : '';
        const next = JSON.stringify([...jobs].map(([storage, links]) => [storage, [...links.keys()].sort()]));
        if (signature === next) {
            for (const table of tables) {
                table.links = jobs.get(table.storage);
                table.view?.refreshJobEffects();
            }
            return;
        }
        signature = next;
        for (const table of tables) {
            table.view?.delete();
            table.host.remove();
        }
        tables = [];
        for (const [storage, links] of jobs) {
            const host = document.createElement('div');
            host.id = container.id + '_jobs_' + (++sequence);
            container.append(host);
            const table = {host, storage, links, availability};
            tables.push(table);
            createJobList(host, {storage, linkedTable: table, fromWheres: {filter: 'id,in,' + [...links.keys()].join(',')}})
                .then(view => {
                    if (host.isConnected) table.view = view;
                    else view?.delete();
                }).catch(() => {
                    host.textContent = effectText('failed');
                    signature = undefined;
                });
        }
    });
}

/** Mount into an empty, uniquely named container after swac_components_complete.
 * The source supplies job definitions; SmartDataJobs supplies their live state.
 */
export async function createJobList(container, {
    fromName = 'datajobs',
    fromWheres = {},
    linkedTable,
    relations,
    loadRelations = loadJobRelations,
    apiBase = settings().apiBase,
    smartdataurl = settings().smartdataurl,
    storage = fromWheres.storage || settings().storage,
    collection = 'datajobs',
    cards,
    refreshInterval = 5000
} = {}) {
    if (!container || !container.id)
        throw new Error('Joblist requires a container with a unique id.');
    if (!await (cards?.availability ?? linkedTable?.availability ?? ensureJobViewAvailable(container, {smartdataurl}))) return null;

    if (storage !== settings().storage && fromName === collection) {
        fromName = smartdataurl.replace(/\/$/, '') + '/smartdata/records/' + encodeURIComponent(collection)
            + '?storage=' + encodeURIComponent(storage);
        fromWheres = {...fromWheres};
        delete fromWheres.storage;
    }
    let effectsView, updateCardPipelines;
    let pipelines = [];
    let pipelineStates = new Map();
    let standaloneStates = new Map();
    let topologyError = '';
    let allEdges = [];
    try {
        const source = await window.swac.Model.load({fromName: collection + '_pipelines', fromWheres: {storage}});
        pipelines = source.getSets().filter(Boolean);
        if (cards || linkedTable) {
            allEdges = await loadRelations(null, {collection, storage});
            const ids = linkedTable?.links;
            relations = ids ? allEdges.filter(edge => ids.has(String(edge.parentId))
                && ids.has(String(edge.childId))) : allEdges;
        }
    } catch (error) {
        topologyError = 'job_pipeline_setup_unavailable';
        console.error('Joblist: pipeline definitions could not be loaded.', error);
    }

    const template = new URL('../../sites/datajobs/joblist.html', import.meta.url);
    const response = await fetch(template, {cache: 'no-store'});
    if (!response.ok)
        throw new Error('Could not load joblist.html: ' + response.status);
    container.innerHTML = await response.text();

    const list = container.querySelector('[data-joblist="list"]');
    const history = container.querySelector('[data-joblist="history"]');
    const modal = container.querySelector('[data-joblist="history-modal"]');
    const message = container.querySelector('[data-joblist="message"]');
    // Only the plain list gives each pipeline its own row above its jobs.
    const pipelineRows = relations === undefined && !cards && !linkedTable;
    const pipelineViews = [];
    const pipelineRuns = new Map();
    const histories = new Map();
    list.id = container.id + '_list';
    history.id = container.id + '_history';
    modal.id = container.id + '_history_modal';
    const actionColors = document.createElement('style');
    actionColors.textContent = [
        ['play', '#32d296'],
        ['startPipeline', '#32d296'],
        ['stopJob', '#8b0000'],
        ['stopPipeline', '#8b0000'],
        ['replay', '#faa05a']
    ].map(([action, color]) =>
        `#${CSS.escape(list.id)} button[id^="${CSS.escape(container.id + '_' + action + '_')}"]:enabled svg { color: ${color}; }`
    ).join('\n') + `\n#${CSS.escape(list.id)} button[data-job-start-waiting]:enabled svg { color: #faa05a; }`;
    container.appendChild(actionColors);
    const where = Object.entries(fromWheres).flatMap(([key, value]) =>
        String(value).split('&' + key + '=').map(part => key + '=' + part)).join(' AND ');
    list.setAttribute('swa', 'Present FROM ' + fromName + (where ? ' WHERE ' + where : ''));

    const states = new Map();
    const busy = new Set();
    const confirming = new Set();
    const actionErrors = new Map();
    const stoppedByAction = new Set();
    let edges = relations || [];
    if (!allEdges.length) allEdges = edges;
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

    const memberships = record => pipelinesForJob(record.id, pipelines, allEdges);
    const pipelineFor = record => {
        if (record.pipeline) return record.pipeline;
        const matches = memberships(record);
        return matches.length === 1 ? matches[0] : null;
    };
    const isPipelineRoot = (record, pipeline) => String(record.id) === String(pipeline.startjob_id);
    const hasEdges = record => allEdges.some(edge => String(edge.parentId) === String(record.id)
        || String(edge.childId) === String(record.id));
    function chainActive(record) {
        const own = pipelineRows && !record.pipeline ? memberships(record) : [pipelineFor(record)].filter(Boolean);
        if (own.length) return busy.has(String(record.id)) || own.some(pipeline => {
            const snapshot = pipelineStates.get(String(pipeline.id));
            return !snapshot || snapshot.state !== 'idle' || !!snapshot.waitingRuns?.length
                || busy.has(pipelineRowId(pipeline))
                || [...busy].some(id => pipelineMembers(pipeline, allEdges).has(id));
        });
        return active(current(record)?.state) || busy.has(String(record.id));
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

    const pipelineRowId = pipeline => 'pipeline-' + pipeline.id;
    const otherRoots = new Map();
    const startJob = pipeline => otherRoots.get(String(pipeline.startjob_id))
        ?? rows().map(jobOf).find(job => String(job.id) === String(pipeline.startjob_id));
    function pipelineStart(pipeline) {
        const record = {id: pipelineRowId(pipeline), pipeline};
        return {
            disabled: !canStartPipeline(record),
            start: () => execute('startPipeline', record, canStartPipeline, pipeline.id)
        };
    }
    function rootPipeline(record) {
        if (record.pipeline || pipelineRows) return record.pipeline ?? null;
        const pipeline = pipelineFor(record);
        return pipeline?.id != null && isPipelineRoot(record, pipeline) ? pipeline : null;
    }
    function showStart(record) {
        return current(record)?.known && !topologyError && enabled(record.active)
            && (!active(current(record).state) || waitingSingleJob(record))
            && (pipelineRows || memberships(record).length <= 1) && (!hasEdges(record) || !!memberships(record).length);
    }
    function showStartPipeline(record) {
        if (record.pipeline) {
            const job = startJob(record.pipeline);
            return !!job && !!current(job)?.known && !topologyError && enabled(job.active) && !showStopPipeline(record);
        }
        return !!rootPipeline(record) && showStart(record) && !showStopPipeline(record);
    }
    function canStartPipeline(record) {
        const root = cards && record.pipeline ? startJob(record.pipeline) : record;
        return !!root && showStartPipeline(record) && !confirming.has(String(root.id)) && !chainActive(record)
            && !(cards && active(current(root)?.state)) && !hasRunningDescendant(root);
    }
    function showReplay(record) {
        const info = current(record);
        return info?.known && !active(info.state) && memberships(record).length === 1
            && !isPipelineRoot(record, pipelineFor(record)) && info.logCurrent && lastOutcome(info.log) === 'failed';
    }
    function showStopPipeline(record) {
        const pipeline = rootPipeline(record);
        const snapshot = pipeline && pipelineStates.get(String(pipeline.id));
        return !!snapshot && (active(snapshot.state) || !!snapshot.currentRun || !!snapshot.waitingRuns?.length);
    }
    const showStop = record => active(standaloneStates.get(String(record.id)));
    const waitingSingleJob = record => standaloneStates.get(String(record.id)) === 'waiting'
        && current(record)?.state === 'waiting' && !current(record).pipelineLive;
    function canStart(record) { return showStart(record) && (waitingSingleJob(record) || !chainActive(record)); }
    function canReplay(record) { return showReplay(record) && !chainActive(record); }
    // SmartDataJobs treats a missing stoppable flag as true.
    const stoppable = job => job?.stoppable == null || enabled(job.stoppable);
    const canStop = record => showStop(record) && stoppable(record);
    function canStopPipeline(record) {
        if (!showStopPipeline(record)) return false;
        const ids = pipelineMembers(rootPipeline(record), allEdges);
        return rows().every(row => !ids.has(String(jobOf(row).id)) || stoppable(jobOf(row)));
    }
    async function start(record) {
        const id = String(record.id);
        if (!canStart(record) || busy.has(id) || confirming.has(id)) return;
        if (waitingSingleJob(record)) {
            confirming.add(id);
            render();
            try {
                await UIkit.modal.confirm(text('job_start_waiting_confirm'), {
                    i18n: {ok: text('job_start_now'), cancel: text('job_cancel')}
                });
            } catch {
                return; // Closing or cancelling the dialog must not execute a job.
            } finally {
                confirming.delete(id);
                render();
            }
            // Polling can change the state while the confirmation is open.
            return execute('startOnce', record, item => waitingSingleJob(item) && canStart(item));
        }
        return execute('start', record, canStart);
    }

    const historyLoader = createHistoryLoader({
        smartdataurl, apiBase, storage, collection,
        headers: () => view.options.fromHeaders, text
    });
    const showHistory = createJobHistory(history, {
        text, resultState, resultLabel, lastOutcome,
        resultMessage: log => resultMessage(log, text),
        names: id => rows().map(jobOf).find(job => String(job.id) === String(id))?.name || '#' + id,
        pipelineEdges: pipeline => allEdges.filter(edge => String(edge.chainid) === String(pipeline.id)),
        pipelineName: id => pipelines.find(pipeline => String(pipeline.id) === String(id))?.name || '#' + id,
        canOpenPipeline: id => pipelines.some(pipeline => String(pipeline.id) === String(id)),
        openPipeline: (id, chainrunid) => {
            const pipeline = pipelines.find(item => String(item.id) === String(id));
            show({name: pipeline.name || '#' + id, pipeline}, chainrunid);
        },
        isRunning: (pipeline, chainrunid) => !!chainrunid
            && pipelineStates.get(String(pipeline.id))?.currentRun?.chainrunid === chainrunid,
        ...historyLoader
    });
    window[list.id + '_options'] = {
        rowHover: !cards,
        showWhenNoData: true,
        customAfterAddSet: () => queueMicrotask(() => { if (view) { render(); effectsView?.render(); } }),
        plugins: new Map([
            ['TableFilter', {id: 'TableFilter', active: true, caseSensitive: false, defaultMatch: 'contains'}],
            ['TableSort', {id: 'TableSort', active: true}],
            ['TableHierarchy', {
                id: 'TableHierarchy', active: true, linear: true,
                ...(relations === undefined ? {loadRelations: async component => {
                    edges = await loadRelations(component, {collection, storage});
                    allEdges = edges;
                    return edges;
                }} : {relations}),
                expandWhen: set => current(set.job ?? set)?.state === 'running'
            }],
            ['TableActions', {
                id: 'TableActions', active: true,
                actions: [
                    {
                        id: container.id + '_show', icon: 'job-history',
                        get title() { return text('job_show_histoy'); },
                        onClick: show
                    },
                    {
                        id: container.id + '_play', icon: 'play',
                        get title() { return text('job_start'); },
                        visible: showStart,
                        disabled: record => busy.has(String(record.id)) || confirming.has(String(record.id)) || !canStart(record),
                        onClick: start
                    },
                    {
                        id: container.id + '_startPipeline', icon: pipelineRows ? 'play' : 'git-branch',
                        get title() { return text('job_start_pipeline'); },
                        visible: showStartPipeline,
                        disabled: record => !canStartPipeline(record),
                        onClick: record => execute('startPipeline', record, canStartPipeline, rootPipeline(record)?.id)
                    },
                    {
                        id: container.id + '_replay', icon: 'refresh',
                        get title() { return text('job_restart_step_once'); },
                        visible: showReplay,
                        disabled: record => busy.has(String(record.id)) || !canReplay(record),
                        onClick: record => execute('startOnce', record, canReplay)
                    },
                    {
                        id: container.id + '_stopJob', icon: 'stop',
                        get title() { return text('job_stop'); },
                        visible: showStop,
                        disabled: record => busy.has(String(record.id)) || !canStop(record),
                        onClick: record => execute('stop', record, canStop)
                    },
                    {
                        id: container.id + '_stopPipeline', icon: pipelineRows ? 'stop' : 'minus-circle',
                        get title() { return text('job_stop_pipeline'); },
                        visible: showStopPipeline,
                        disabled: record => busy.has(String(record.id)) || !canStopPipeline(record),
                        onClick: record => execute('stopPipeline', record, canStopPipeline, rootPipeline(record)?.id)
                    }
                ]
            }]
        ])
    };

    // Further rows of a shared job act on the job itself.
    for (const action of window[list.id + '_options'].plugins.get('TableActions').actions) {
        for (const key of ['visible', 'disabled', 'onClick']) {
            const call = action[key];
            if (call) action[key] = set => call(set.job ?? set);
        }
    }

    if (cards) {
        // Keep Present and TableActions, but let the object group its own rows.
        const plugins = window[list.id + '_options'].plugins;
        const actions = plugins.get('TableActions');
        actions.actions = actions.actions.filter(action => action.id !== container.id + '_startPipeline');
        for (const name of ['TableHierarchy', 'TableFilter', 'TableSort']) plugins.delete(name);
        list.classList.add('job-cards');
        list.querySelector('thead').hidden = true;
        // The card supplies its own link text and storage-aware URL.
        list.querySelector('a').replaceChildren();
    }
    const handler = new ViewHandler();
    await handler.load(list);
    view = list.swac_comp;

    // The whole row opens a pipeline, except its controls and selected text.
    if (!cards) list.addEventListener('click', event => {
        if (event.target.closest('a, button, input') || String(window.getSelection())) return;
        const toggle = event.target.closest('tr')?.querySelector('.swac_tablehierarchy_cell > button');
        toggle?.click();
        toggle?.blur();
    });
    if (pipelineRows) addPipelineRows();
    window.swac.lang.translateAll(container);
    if (cards) {
        const cardRows = rows();
        for (const row of cardRows) cards.mount(row, jobOf(row));
        updateCardPipelines = cards.group(cardRows, memberships, allEdges, pipelineStart);
        // An object may only show downstream jobs. Check the actual start jobs
        // in one request without adding unrelated cards to this view.
        const missing = new Set(cardRows.flatMap(row => memberships(jobOf(row)))
            .filter(pipeline => !startJob(pipeline)).map(pipeline => String(pipeline.startjob_id))
            .filter(id => /^\d+$/.test(id)));
        if (missing.size) {
            const base = new URL(smartdataurl.replace(/\/?$/, '/'), location.href);
            const url = new URL('smartdata/records/' + encodeURIComponent(collection), base);
            url.search = new URLSearchParams({storage, includes: 'id,active', size: missing.size,
                filter: 'id,in,' + [...missing].join(',')});
            try {
                const {records} = await readJSON(url, view.options.fromHeaders);
                for (const job of records || []) {
                    if (missing.has(String(job.id))) otherRoots.set(String(job.id), job);
                }
            } catch {
                // Leave starts disabled when the root cannot be checked.
            }
        }
    } else if (linkedTable) {
        view.refreshJobEffects = () => {
            renderHeaders();
            for (const row of rows()) {
                const link = linkedTable.links.get(String(jobOf(row).id));
                if (link) paintObjectEffects(row, link, storage);
            }
            view.getPlugin('TableHierarchy').swac_comp.filter();
        };
        view.refreshJobEffects();
    } else {
        effectsView = mountList(container, {
            apiBase, smartdataurl, storage, collection, headers: view.options.fromHeaders
        }, rows, renderHeaders);
        view.refreshJobEffects = effectsView.refresh;
    }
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

    async function request(action, id, parameters = {}) {
        const base = new URL(apiBase.endsWith('/') ? apiBase : apiBase + '/', window.location.href);
        const url = new URL(action, base);
        for (const [key, value] of Object.entries({smartdataurl, storage, collection, ...(id == null ? {} : {id}), ...parameters}))
            url.searchParams.set(key, value);
        const response = await fetch(url, {credentials: 'same-origin', cache: 'no-store'});
        const body = await response.json();
        if (!response.ok || body.errors?.length)
            throw new Error(body.errors?.join('; ') || 'HTTP ' + response.status);
        if (['start', 'startOnce', 'startPipeline'].includes(action) && (Array.isArray(body.jobs) || body.job)) {
            const failures = (body.jobs || [body.job]).filter(job => job.state === 'failed' || job.paramError || job.error);
            if (failures.length) {
                const details = failures.map(job => {
                    const reason = [...new Set([job.paramError, job.statemsg, job.error].filter(Boolean))].join(' - ');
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
        const logs = await historyLoader.loadLogs('datajob_id', id, 1);
        return logs[0] || null;
    }
    function refresh() {
        if (!refreshPromise)
            refreshPromise = refreshState().finally(() => { refreshPromise = null; });
        return refreshPromise;
    }
    async function refreshState() {
        if (linkedTable && !rows().length) {
            render();
            return;
        }
        stateError = '';
        logError = '';
        try {
            const body = await (cards ? cards.states(() => request('states')) : request('states'));
            const definitions = rows().map(jobOf);
            const next = normalizeJobStates(body, definitions, pipelines, allEdges);
            standaloneStates = new Map(body.jobs.map(job => [String(job.id), job.state]));
            pipelineStates = new Map(body.pipelines.map(pipeline => [String(pipeline.chainid), pipeline]));
            if (body.logError || body.pipelines.some(pipeline => pipeline.currentRun?.error))
                logError = text('job_logs_unavailable');
            const needed = new Set(definitions.map(record => String(record.id)));
            await Promise.all([...needed].map(async id => {
                const info = next.get(id);
                if (!info || info.pipelineLive) return;
                if (info.log && (!(cards || linkedTable) || !info.contexts.length)) return;
                try {
                    const load = () => latestLog(id, {});
                    const log = cards ? await cards.latest(id, load) : await load();
                    if (info.log && (!log || Date.parse(info.log.ts) >= Date.parse(log.ts))) return;
                    // Preserve the standalone log scope of the regular list.
                    if (!cards && !linkedTable && info.standalone && log?.chainid != null) return;
                    Object.assign(info, {log, logCurrent: !!log});
                } catch (error) {
                    logError = text('job_logs_unavailable');
                    console.error('Joblist: latest result could not be loaded.', error);
                }
            }));
            states.clear();
            for (const [id, info] of next) states.set(id, info);
            for (const {record} of pipelineViews) loadPipelineRun(record.pipeline);
        } catch (error) {
            states.clear();
            pipelineStates.clear();
            standaloneStates.clear();
            stateError = text('job_states_unavailable');
            console.error('Joblist: live states could not be loaded.', error);
        }
        render();
    }
    function rows() {
        return [...list.querySelectorAll('tr.swac_repeatedForSet')].filter(row => row.swac_dataset && !row.swac_dataset.pipeline
            && (!cards || row.closest('table') === list.querySelector('table')));
    }
    // A job belongs to every pipeline whose edges use it. It keeps its own row in
    // the first one and gets a further row for the same record in each other one.
    function addPipelineRows() {
        const records = new Map(rows().map(row => [String(jobOf(row).id), jobOf(row)]));
        const sets = [];
        const placed = new Set();
        const shown = new Set();
        const relations = [];
        for (const pipeline of pipelines) {
            const start = String(pipeline.startjob_id);
            if (!records.has(start)) continue;
            shown.add(String(pipeline.id));
            const record = {id: pipelineRowId(pipeline), name: pipeline.name || '#' + pipeline.id, pipeline};
            sets.push(record);
            const ids = new Map();
            for (const id of pipelineMembers(pipeline, allEdges)) {
                const job = records.get(id);
                if (!job) continue;
                const key = placed.has(id) ? record.id + '-' + id : id;
                if (key !== id) sets.push({id: key, name: job.name, job});
                placed.add(id);
                ids.set(id, key);
            }
            relations.push({parentId: record.id, childId: ids.get(start)});
            for (const edge of allEdges) {
                if (String(edge.chainid) === String(pipeline.id)) relations.push({
                    parentId: ids.get(String(edge.parentId)) ?? edge.parentId,
                    childId: ids.get(String(edge.childId)) ?? edge.childId
                });
            }
        }
        // Edges without a pipeline still group jobs that no pipeline uses.
        relations.push(...allEdges.filter(edge => !shown.has(String(edge.chainid))
            && !placed.has(String(edge.parentId)) && !placed.has(String(edge.childId))));
        // SWAC only creates rows for sets of the main source, others count as child sets.
        view.addData(view.options.mainSource, sets);
        for (const row of list.querySelectorAll('tr.swac_repeatedForSet'))
            if (row.swac_dataset?.pipeline) mountPipelineRow(row, row.swac_dataset);
        view.getPlugin('TableHierarchy').swac_comp.setRelations(relations);
    }
    function mountPipelineRow(row, record) {
        const link = row.querySelector('a');
        const description = row.querySelector('[data-job-description]');
        row.classList.add('job-pipeline');
        link.replaceWith(...link.childNodes);
        const desc = record.pipeline.desc;
        if (typeof desc === 'string' && desc.trim()) {
            description.textContent = desc.trim();
            description.hidden = false;
        } else {
            description.remove();
        }
        row.querySelector('[attrname="job_effects"]').textContent = '';
        row.querySelector('[attrname="job_last_duration"]').textContent = '';
        pipelineViews.push({row, record});
    }
    function loadPipelineRun(pipeline) {
        const id = String(pipeline.id);
        const snapshot = pipelineStates.get(id);
        if (!snapshot) return;
        const context = {smartdataurl, apiBase, collection, headers: () => view.options.fromHeaders};
        pipelineHistory({histories, context}, storage, id, snapshot).then(run => {
            if (pipelineRuns.get(id) === run) return;
            pipelineRuns.set(id, run);
            render();
        });
    }
    // Expand once per failed run. An expandWhen predicate would force the
    // pipeline back open on every click, including after a manual collapse.
    function expandFailedPipeline(entry, snapshot, previous) {
        const live = snapshot?.currentRun;
        const failed = live?.steps?.some(step => lastOutcome(step.lastlog?.[0]) === 'failed'
            || lastOutcome({runstate: step.state}) === 'failed');
        const runId = failed ? live.chainrunid : previous?.label === 'job_result_error' ? previous.id : null;
        if (!runId || entry.expandedFailure === runId) return;
        entry.expandedFailure = runId;
        view.getPlugin('TableHierarchy').swac_comp.expanded.add(entry.row);
    }
    function renderPipelineRow(entry) {
        const {row, record} = entry;
        const snapshot = pipelineStates.get(String(record.pipeline.id));
        const running = !!snapshot?.currentRun || snapshot?.state === 'running';
        const waiting = snapshot?.state === 'waiting' || !!snapshot?.waitingRuns?.length;
        const job = startJob(record.pipeline);
        badge(row.querySelector('[attrname="job_status"]'), running ? {label: 'job_status_running', tone: 'warning'}
            : {label: waiting ? 'job_status_waiting' : !snapshot ? 'job_status_unknown'
                : enabled(job?.active) ? 'job_status_ready' : 'job_status_disabled', tone: 'neutral'});
        update(row.querySelector('[data-job-running]'), 'hidden', !running);
        const failure = actionErrors.get(record.id);
        const previous = pipelineRuns.get(String(record.pipeline.id));
        expandFailedPipeline(entry, snapshot, previous);
        const label = failure ? 'job_result_error' : previous?.label;
        badge(row.querySelector('[attrname="job_last_result"]'), label === 'job_result_error' ? {label, tone: 'danger'}
            : label === 'job_result_success' ? {label, tone: 'success'}
                : {label: 'job_result_unknown', tone: 'neutral'}, failure);
        for (const [action, key] of [
            ['show', 'job_show_pipeline_history'],
            ['startPipeline', 'job_start_pipeline'],
            ['stopPipeline', 'job_stop_pipeline']
        ]) {
            const button = row.querySelector(`button[id^="${CSS.escape(container.id + '_' + action + '_')}"]`);
            const title = text(key);
            update(button, 'title', title);
            if (button.getAttribute('aria-label') !== title) button.setAttribute('aria-label', title);
        }
    }
    function renderHeaders() {
        for (const th of list.querySelectorAll('th[data-job-column]')) {
            // The heading can already be translated when TableFilter creates its input.
            const column = th.dataset.jobColumn;
            const input = th.querySelector('input[swac_table_filter_attrname]');
            if (input && input.getAttribute('swac_table_filter_attrname') !== column)
                input.setAttribute('swac_table_filter_attrname', column);
            const node = th.firstChild;
            const title = text('job_column_' + column.replace(/^job_/, ''));
            if (node?.nodeType === 3 && node.nodeValue !== title) node.nodeValue = title;
        }
        const actionHeader = list.querySelector('.swac_tableactions_header');
        if (actionHeader) update(actionHeader, 'textContent', text('job_column_actions'));
    }
    function render() {
        const {scrollX, scrollY} = window;
        renderHeaders();
        pipelineViews.forEach(renderPipelineRow);
        updateCardPipelines?.(pipelineStates);
        for (const row of rows()) {
            const info = current(jobOf(row));
            if (cards) cards.update(row, info);
            const waiting = !!waitingSingleJob(jobOf(row));
            for (const [action, key] of [
                ['play', waiting ? 'job_start_waiting_title' : 'job_start'],
                ['startPipeline', 'job_start_pipeline'],
                ['stopJob', 'job_stop'],
                ['stopPipeline', 'job_stop_pipeline']
            ]) {
                const button = row.querySelector(`button[id^="${CSS.escape(container.id + '_' + action + '_')}"]`);
                if (!button) continue;
                if (action === 'play') button.toggleAttribute('data-job-start-waiting', waiting);
                const title = text(key);
                update(button, 'title', title);
                if (button.getAttribute('aria-label') !== title) button.setAttribute('aria-label', title);
            }
            const outcome = lastOutcome(info?.log);
            const actionFailure = actionErrors.get(String(jobOf(row).id));
            const result = actionFailure
                ? {label: 'job_result_error', tone: 'danger'}
                : outcome === 'ok'
                ? {label: 'job_result_success', tone: 'success'}
                : outcome === 'failed'
                    ? {label: resultLabel(info.log), tone: 'danger'}
                    : {label: 'job_result_unknown', tone: 'neutral'};
            const status = !active(info?.state) && stoppedByAction.has(String(jobOf(row).id))
                ? {label: 'job_status_stopped', tone: 'neutral'}
                : info?.state === 'running'
                ? {label: 'job_status_running', tone: 'warning'}
                : info?.state === 'waiting'
                    ? {label: 'job_status_waiting', tone: 'neutral'}
                    : [false, 'false', 0].includes(jobOf(row).active)
                        ? {label: 'job_status_disabled', tone: 'neutral'}
                        : info?.state === 'stopped'
                            ? {label: [true, 'true', 1].includes(jobOf(row).active)
                                ? 'job_status_ready' : 'job_status_stopped', tone: 'neutral'}
                            : {label: 'job_status_unknown', tone: 'neutral'};
            badge(row.querySelector('[attrname="job_status"]'), status,
                active(info?.state) ? '' : resultMessage(info?.log, text));
            badge(row.querySelector('[attrname="job_last_result"]'), result, resultMessage(info?.log, text));
            const reuse = row.querySelector('[data-job-reuse]');
            update(reuse, 'hidden', result.label !== 'job_result_success');
            paintReuse(reuse, jobOf(row).reusable);
            if (actionFailure) {
                update(row.querySelector('[attrname="job_last_result"]'), 'textContent',
                    text('job_result_error') + ': ' + actionFailure);
                update(row.querySelector('[attrname="job_last_result"]'), 'title', actionFailure);
            }
            update(row.querySelector('[attrname="job_last_duration"]'), 'textContent', formatDuration(info?.log?.durationms));
            // The pipeline row reports failures and progress of its jobs.
            const isRoot = !parents(jobOf(row).id).length
                && !(pipelineRows && memberships(jobOf(row)).length);
            const rootTime = Date.parse(info?.log?.ts);
            const chainrunid = info?.chainrunid || info?.log?.chainrunid;
            const failedChild = isRoot && hasDescendant(jobOf(row), child =>
                child?.logCurrent && !active(child.state) && lastOutcome(child.log) === 'failed'
                && (chainrunid ? child.log?.chainrunid === chainrunid
                    : !Number.isFinite(rootTime) || Date.parse(child.log?.ts) >= rootTime));
            const warning = row.querySelector('[data-job-chain-warning]');
            update(warning, 'hidden', !failedChild);
            update(warning, 'title', text('job_chain_child_failed'));
            if (warning.getAttribute('aria-label') !== text('job_chain_child_failed'))
                warning.setAttribute('aria-label', text('job_chain_child_failed'));
            update(row.querySelector('[data-job-running]'), 'hidden',
                info?.state !== 'running' && !(isRoot && hasRunningDescendant(jobOf(row))));
        }
        if (!cards) {
            view.getPlugin('TableHierarchy').swac_comp.render();
            const children = [...list.querySelectorAll('.swac_tablehierarchy_cell > button')]
                .map(button => button.getAttribute('aria-controls').split(' '));
            const [inside, last] = [new Set(children.flat()), new Set(children.map(ids => ids.at(-1)))];
            for (const row of list.querySelectorAll('tr.swac_repeatedForSet')) {
                row.classList.toggle('job-child', inside.has(row.id));
                row.classList.toggle('job-child-last', last.has(row.id));
            }
            // Reserve the deepest indentation, so expanding a pipeline does not move the columns.
            const indents = [...list.querySelectorAll('.swac_tablehierarchy_cell')].map(cell => parseFloat(cell.style.paddingLeft) || 0);
            const header = list.querySelector('.swac_tablehierarchy_header');
            const width = `calc(${Math.max(0, ...indents)}rem + 4px)`;
            if (header && header.style.minWidth !== width) header.style.minWidth = width;
        }
        view.getPlugin('TableActions').swac_comp.refresh();
        update(message, 'textContent', [topologyError && text(topologyError),
            !pipelineRows && rows().some(row => memberships(jobOf(row)).length > 1) && text('job_pipeline_context_required'),
            rows().some(row => hasEdges(jobOf(row)) && !memberships(jobOf(row)).length)
                && text('job_pipeline_assignment_missing'),
            stateError, logError, actionError].filter(Boolean).join(' '));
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
    async function execute(action, record, allowed, targetId) {
        const id = String(record.id);
        if (busy.has(id) || !allowed(record)) return;
        busy.add(id);
        actionError = '';
        render();
        try {
            await request(action, targetId ?? id);
            actionErrors.delete(id);
            if (action === 'stop' || action === 'stopPipeline') {
                const pipeline = pipelineFor(record);
                const stoppedIds = action === 'stopPipeline' && pipeline
                    ? pipelineMembers(pipeline, allEdges) : new Set([id]);
                for (const stoppedId of stoppedIds) {
                    stoppedByAction.add(String(stoppedId));
                    actionErrors.delete(String(stoppedId));
                }
            } else if (['start', 'startOnce', 'startPipeline'].includes(action)) {
                const pipeline = pipelineFor(record);
                const startedIds = action === 'startPipeline' && pipeline
                    ? pipelineMembers(pipeline, allEdges) : new Set([id]);
                for (const startedId of startedIds) stoppedByAction.delete(String(startedId));
            }
            if (refreshPromise) await refreshPromise;
            await refresh();
        } catch (error) {
            const detail = typeof error === 'string' ? error : error?.message
                || (typeof error?.status === 'number' ? 'HTTP ' + error.status : '');
            actionError = [text('job_action_failed'), detail].filter(Boolean).join(' ');
            actionErrors.set(id, detail || text('job_action_failed'));
            console.error('Joblist: action failed.', error);
            if (refreshPromise) await refreshPromise;
            await refresh();
        } finally {
            busy.delete(id);
            render();
        }
    }
    function show(record, chainrunid) {
        const title = modal.querySelector('.uk-modal-title');
        const key = record.pipeline ? 'job_pipeline_history_title' : 'job_history_title';
        title.setAttribute('swac_lang', key);
        title.textContent = text(key);
        const [name, description] = modal.querySelector('[data-joblist="history-about"]').children;
        const {desc} = record.pipeline ?? record;
        name.textContent = record.name;
        description.textContent = typeof desc === 'string' ? desc.trim() : '';
        description.hidden = !description.textContent;
        showHistory(record, chainrunid);
        UIkit.modal(modal).show();
    }
}

function resultLabel(log) {
    const timeout = log?.wastimeout;
    if (timeout === true || timeout === 'true' || timeout === 1 || resultState(log) === 'timeout') return 'job_result_timeout';
    return ['stopped', 'aborted', 'cancelled'].includes(resultState(log))
        ? 'job_result_aborted' : 'job_result_error';
}

function resultMessage(log, text) {
    let result = log?.result;
    if (typeof result === 'string') {
        try { result = JSON.parse(result); } catch { result = null; }
    }
    const message = typeof result === 'object' && result !== null
        ? String(result.statemsg || result.stateMsg || result.paramError || '') : '';
    return [errorDescription(log, text), message].filter(Boolean).join(' - ');
}

function resultState(log) {
    if (typeof log?.runstate === 'string' && log.runstate) return log.runstate.toLowerCase();
    let result = log?.result;
    if (typeof result === 'string') {
        try { result = JSON.parse(result); } catch { return result.toLowerCase(); }
    }
    return typeof result?.state === 'string' ? result.state.toLowerCase() : null;
}

export function lastOutcome(log) {
    if (!log) return '-';
    const yes = value => value === true || value === 'true' || value === 1;
    const no = value => value === false || value === 'false' || value === 0;
    if (yes(log.iserror) || yes(log.wastimeout)
            || ['failed', 'error', 'timeout', 'stopped', 'aborted', 'cancelled'].includes(resultState(log))) return 'failed';
    if (['running', 'scheduled', 'waiting', 'skipped'].includes(resultState(log))) return '-';
    if (['finished', 'replayed', 'ok', 'success'].includes(resultState(log))
            || (no(log.iserror) && no(log.wastimeout))) return 'ok';
    return '-';
}

async function previousRun(history, chain, pending) {
    const logs = await history.loadLogs('chainid', chain, 100);
    const last = logs.find(log => log.chainrunid && !pending.includes(log.chainrunid));
    if (!last) return logs.length >= 100 ? null : {label: 'object_jobs_no_run'};
    const steps = await history.loadLogs('chainrunid', last.chainrunid, 1000);
    if (!steps.length || steps.length >= 1000) return null;
    const results = steps.filter(step => step.runstate !== 'skipped').map(lastOutcome);
    const label = results.includes('failed') ? 'job_result_error'
        : results.length && results.every(result => result === 'ok') ? 'job_result_success' : 'job_status_unknown';
    return {label, id: last.chainrunid, ts: last.ts};
}

// Share a history lookup across all visible members. A changed queue or active
// run invalidates the snapshot immediately, even before the next log refresh.
export function pipelineHistory(shared, storage, chain, snapshot) {
    const pending = [snapshot.currentRun, ...(snapshot.waitingRuns || [])]
        .filter(Boolean).map(run => run.chainrunid);
    const key = JSON.stringify([storage, chain]);
    const signature = JSON.stringify(pending);
    let entry = shared.histories.get(key);
    if (!entry || entry.signature !== signature || Date.now() >= entry.expires) {
        const history = createHistoryLoader({...shared.context, storage,
            text: key => window.swac.lang.getTranslationForId(key)});
        entry = {signature, expires: Date.now() + 30000,
            result: previousRun(history, chain, pending).catch(() => null)};
        shared.histories.set(key, entry);
    }
    return entry.result;
}

async function loadJobRelations(view, {collection, storage}) {
    const source = await window.swac.Model.load({
        fromName: collection + '_edges',
        fromWheres: {storage, filter: 'active,eq,true'},
        fromHeaders: view?.options.fromHeaders
    });
    return source.getSets()
        .filter(link => link && (link.active === true || link.active === 'true' || link.active === 1))
        .map(link => ({parentId: link.pre_job_id, childId: link.post_job_id, chainid: link.chainid,
            onError: link.runon === 'error' || link.checkkey === 'state' && ['failed', 'error', 'timeout'].includes(link.checkvalue)}));
}
