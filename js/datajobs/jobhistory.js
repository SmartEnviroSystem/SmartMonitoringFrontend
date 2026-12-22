/** History groups actual executions, independently of today's chain configuration. */
export function createJobHistory(host, {loadLogs, replay, text, names, resultState, resultLabel, resultMessage, lastOutcome,
    pipelineEdges = () => [], pipelineName = id => '#' + id, isRunning = () => false,
    canOpenPipeline = () => false, openPipeline}) {
    let generation = 0;
    const node = (tag, content, className) => {
        const element = document.createElement(tag);
        if (content != null) element.textContent = content;
        if (className) element.className = className;
        return element;
    };
    const info = key => node('p', text(key));
    const showError = (target, error, retry) => {
        const message = node('p', [text('job_history_failed'), errorDetails(error)].filter(Boolean).join(' '), 'uk-alert-danger');
        const button = node('button', text('job_history_retry'), 'uk-button uk-button-default uk-button-small');
        button.type = 'button';
        button.addEventListener('click', retry);
        target.replaceChildren(message, button);
    };
    const table = (headings, rows) => {
        const element = node('table', null, 'uk-table uk-table-small uk-table-divider');
        const heading = element.appendChild(node('thead')).appendChild(node('tr'));
        headings.forEach(key => heading.appendChild(node('th', key && text(key))));
        const body = element.appendChild(node('tbody'));
        rows.forEach(values => {
            const row = body.appendChild(node('tr'));
            values.forEach(value => {
                const cell = row.appendChild(node('td'));
                if (value instanceof Node) cell.appendChild(value);
                else cell.textContent = value ?? '-';
            });
        });
        const wrapper = node('div', null, 'uk-overflow-auto');
        wrapper.appendChild(element);
        return wrapper;
    };
    const chevron = () => {
        const icon = node('span', null, 'job-run-chevron');
        icon.setAttribute('uk-icon', 'icon: chevron-right; ratio: 0.9');
        icon.setAttribute('aria-hidden', 'true');
        return icon;
    };
    const snapshot = log => {
        const details = node('div', null, 'job-step-details');
        const reused = [true, 'true', 1].includes(log.resultreused) ? 'job_history_yes'
            : [false, 'false', 0].includes(log.resultreused) ? 'job_history_no' : null;
        const metadata = details.appendChild(node('dl', null, 'job-step-wide'));
        for (const [label, value] of [
            ['job_history_reused', reused && text(reused)],
            ['job_history_valid_until', log.resultvaliduntil],
            ['job_history_attempt', log.attempt],
            ['job_history_input_origin', log.inputfromrunid],
            ['job_history_replay_origin', log.replayofrunid],
            ['job_history_replay_reason', log.replayreason],
            ['job_history_step_id', log.runid],
            ['job_history_parent_id', log.parentrunid]
        ]) {
            if (value == null || value === '') continue;
            const entry = metadata.appendChild(node('div'));
            entry.append(node('dt', text(label)), node('dd', value));
        }
        const message = resultMessage(log);
        if (message) {
            const block = details.appendChild(node('section', null, 'job-step-wide'));
            block.append(node('h4', text('job_history_error')), node('div', message, 'uk-text-small'));
        }
        for (const [label, value] of [['job_history_input', log.input], ['job_history_result', log.result]]) {
            let decoded = value ?? text('job_history_not_recorded');
            if (typeof value === 'string') {
                try { decoded = JSON.parse(value); } catch { /* Plain text result. */ }
            }
            const block = details.appendChild(node('section'));
            block.append(node('h4', text(label)),
                node('pre', typeof decoded === 'string' ? decoded : JSON.stringify(decoded, null, 2)));
        }
        return details;
    };
    const status = log => {
        const outcome = lastOutcome(log);
        const state = resultState(log);
        const label = outcome === 'failed' ? resultLabel(log)
            : outcome === 'ok' ? 'job_result_success'
            : ['running', 'scheduled', 'waiting', 'skipped', 'replayed'].includes(state)
                ? 'job_run_' + state : 'job_status_unknown';
        const tone = outcome === 'failed' ? 'uk-label-danger' : outcome === 'ok'
            ? 'uk-label-success' : state === 'running' ? 'uk-label-warning' : 'uk-background-muted uk-text-emphasis';
        return node('span', text(label), 'uk-badge ' + tone);
    };
    const time = ({ts}) => {
        const element = node('span', ts?.slice(11, 19) || '-');
        if (ts) element.title = ts;
        return element;
    };
    const renderLogs = logs => {
        const toggles = logs.map(() => {
            const button = node('button', null, 'job-step-toggle');
            button.type = 'button';
            button.title = text('job_history_details');
            button.setAttribute('aria-label', button.title);
            button.setAttribute('aria-expanded', 'false');
            button.append(chevron());
            return button;
        });
        const wrapper = table([null, 'job_history_step', 'job_column_name', 'job_history_time',
            'job_column_status', 'job_column_last_duration', 'job_history_error'],
            logs.map((log, index) => [toggles[index], log.step, names(log.datajob_id), time(log), status(log),
                formatDuration(log.durationms), node('div', resultMessage(log) || '-', 'job-step-message')]));
        toggles.forEach((button, index) => {
            const row = button.closest('tr');
            row.className = 'job-step';
            let details;
            // The whole row opens the details, clicks on the button end up here as well.
            row.addEventListener('click', () => {
                if (String(window.getSelection())) return;
                if (!details) {
                    details = node('tr');
                    const cell = details.appendChild(node('td'));
                    cell.colSpan = row.cells.length;
                    cell.append(snapshot(logs[index]));
                    details.hidden = true;
                    row.after(details);
                }
                details.hidden = !details.hidden;
                button.setAttribute('aria-expanded', String(!details.hidden));
            });
        });
        return wrapper;
    };

    // Runs are listed by their latest log entry. Days and times stay as they are in the log.
    const runKey = log => log.chainrunid || 'legacy:' + log.id;
    const listed = (run, logs) => logs.find(log => runKey(log) === runKey(run));
    const day = (ts, options) => new Date(ts.slice(0, 10)).toLocaleDateString(undefined, {...options, timeZone: 'UTC'});
    const clock = (ts, logs) => {
        const sameSecond = new Set(logs.filter(log => log.ts?.slice(0, 19) === ts.slice(0, 19)
            && listed(log, logs) === log).map(runKey));
        return ts.slice(11, sameSecond.size > 1 ? undefined : 19);
    };
    const sourceLabel = (source, run, logs) => {
        const [from, to] = [source, run].map(log => listed(log, logs)?.ts || log.ts);
        return (from.slice(0, 10) === to.slice(0, 10) ? '' : day(from) + ', ') + clock(from, logs);
    };

    const analyse = (group, pipeline, logs) => {
        const runs = [...group].sort(byStep);
        const edges = pipelineEdges(pipeline);
        const {levels, latest, onlyOnError} = runLevels(runs, edges);
        const origin = runs.find(log => log.replayofrunid)?.replayofrunid;
        const active = isRunning(pipeline, runs[0].chainrunid);
        const done = latest.filter(log => resultState(log) !== 'skipped');
        const failed = done.filter(log => lastOutcome(log) === 'failed');
        // Only the values of the last result column, so an active run has no result yet.
        const last = active ? null : failed.at(-1)
            ?? (done.every(log => lastOutcome(log) === 'ok') ? done.at(-1) : null);
        const missing = levels.flatMap(level => [...level]).filter(([id, log]) =>
            (!log || resultState(log) === 'skipped') && !onlyOnError.has(id)).map(([id]) => id);
        const source = origin && logs.find(log => log.runid === origin);
        const branched = failed.filter(log => errorPathStarts(log, done, edges).length);
        const starts = branched.flatMap(log => errorPathStarts(log, done, edges));
        return {runs, missing, origin, branched,
            errorPath: done.filter(log => starts.some(start => log === start || follows(log, start, runs))),
            levels: levels.map(level => [...level].filter(([, log]) => log && resultState(log) !== 'skipped'))
                .filter(level => level.length),
            source, sourceLabel: source ? sourceLabel(source, runs[0], logs) : origin,
            partial: !origin && Number(runs[0].step ?? 0) > 0, active, done, failed, last};
    };
    // One line per run: start or replay, the jobs in their order, the outcome.
    const path = run => {
        const line = node('span');
        line.append(node('span', run.origin ? text('job_path_replay') + ' ' + run.sourceLabel
            : run.partial ? '…' : text('job_path_start'), 'uk-text-muted'));
        // Long chains start with one entry for all successful jobs except the last of them.
        const open = run.levels.findIndex(level => level.some(([, log]) => lastOutcome(log) !== 'ok'));
        const lead = run.levels.length > 4 ? (open < 0 ? run.levels.length : open) - 1 : 0;
        const collapsed = lead > 1 ? run.levels.slice(0, lead).flat().map(([id]) => id) : [];
        const summarize = (ids, key, state) => {
            const single = ids.length === 1;
            const jobs = node('span', single ? names(ids[0]) : '…', 'uk-badge job-path job-path-' + state);
            jobs.title = single ? text('job_path_not_run')
                : text(key).replace('{count}', ids.length) + ': ' + ids.map(names).join(', ');
            if (!single) jobs.setAttribute('aria-label', jobs.title);
            line.append(' → ', jobs);
        };
        if (collapsed.length) summarize(collapsed, 'job_path_successful', 'ok');
        for (const level of run.levels.slice(collapsed.length ? lead : 0)) {
            line.append(' → ');
            level.forEach(([id, log], index) => {
                const outcome = lastOutcome(log);
                const onErrorPath = run.errorPath.includes(log);
                const job = node('span', names(id), 'uk-badge job-path job-path-' + (outcome === 'ok' && onErrorPath ? 'recovery'
                    : outcome === 'ok' || outcome === 'failed' ? outcome : 'unused'));
                job.title = (onErrorPath ? text('job_path_error_path') + ': ' : '') + status(log).textContent;
                if (index) line.append(' / ');
                line.append(job);
            });
            const branch = run.branched.find(failed => level.some(([, log]) => log === failed));
            if (branch) line.append(' → ', status(branch));
        }
        // The result already stands where the error path begins.
        if (run.last && run.branched.length) return line;
        if (run.missing.length && !run.branched.length)
            summarize(run.missing, run.active ? 'job_path_pending' : 'job_path_skipped', 'unused');
        line.append(' → ', run.last ? status(run.last)
            : node('span', text('job_result_unknown'), 'uk-badge uk-background-muted uk-text-emphasis'));
        return line;
    };
    const idLine = ids => node('p', ids.map(([key, id]) => text(key) + ': ' + (id ?? text('job_history_not_recorded')))
        .join(' · '), 'uk-text-meta uk-margin-small');
    const describe = (run, pipeline) => {
        const quote = ids => [...new Set(ids.map(String))].map(id => '"' + names(id) + '"').join(', ');
        const jobs = logs => quote(logs.map(log => log.datajob_id));
        const say = (key, job = '') => text('job_run_text_' + key).replace('{job}', () => job)
            .replace('{run}', () => run.sourceLabel);
        const [first] = run.failed;
        const sentences = [];
        if (run.origin) sentences.push(say('replay', jobs(run.runs.slice(0, 1))));
        else if (!run.partial) sentences.push(say('start'));
        if (run.active) sentences.push(say('active'));
        else if (!run.done.length) sentences.push(say('none'));
        else if (!run.last) sentences.push(say('unknown'));
        else if (!first) sentences.push(run.missing.length ? say('incomplete', quote(run.missing)) : say('success'));
        else {
            const cause = resultLabel(first).replace('job_result_', '');
            const after = run.done.filter(log => follows(log, first, run.runs));
            const again = after.filter(log => run.failed.includes(log));
            const parallel = run.failed.filter(log => log !== first && !after.includes(log));
            sentences.push(say(cause + (after.length ? '_continued' : ''), jobs([first])));
            if (parallel.length) sentences.push(say('parallel', jobs(parallel)));
            if (after.length) {
                sentences.push(say(run.branched.includes(first) ? 'error_path' : 'continued', jobs(after)),
                    again.length ? say('after_failed', jobs(again)) : say('after_success'));
            }
            if (run.missing.length) sentences.push(say('missing', quote(run.missing)));
        }
        const ids = [['job_history_run_id', run.runs[0].chainrunid], ['job_history_pipeline_id', pipeline.id]];
        if (run.origin) ids.push(['job_history_replay_origin', run.source?.chainrunid || run.origin]);
        const result = document.createDocumentFragment();
        result.append(node('p', sentences.join(' '), 'uk-margin-small'), idLine(ids));
        return result;
    };

    // The log does not record whether a timer or a person started the run.
    const startOf = (log, runs) => {
        const parent = runs.find(run => run.runid === log.parentrunid && run !== log);
        const origin = log.replayofrunid || runs.find(run => run.replayofrunid)?.replayofrunid;
        const key = origin ? 'replay' : log.chainid != null ? (parent ? 'pipeline_after' : 'pipeline')
            : parent ? 'after' : Number(log.step ?? 0) > 0 ? 'chain' : 'direct';
        return {parent, origin, key};
    };
    // One line per run of a job: what started it, the job, the outcome.
    const jobPath = (log, group, logs) => {
        const line = node('span');
        if (log.chainrunid) {
            const {origin, key} = startOf(log, group);
            const source = origin && logs.find(run => run.runid === origin);
            const start = node('span', key === 'replay'
                ? text('job_path_replay') + ' ' + (source ? sourceLabel(source, log, logs) : origin)
                : text(key === 'direct' ? 'job_path_start' : 'job_path_' + key), 'uk-text-muted');
            if (log.chainid != null) start.title = pipelineName(log.chainid);
            line.append(start, ' → ');
        }
        const outcome = lastOutcome(log);
        line.append(node('span', names(log.datajob_id), 'uk-badge job-path job-path-'
            + (outcome === 'ok' || outcome === 'failed' ? outcome : 'unused')), ' → ', status(log));
        if (log.chainid != null && outcome !== 'failed') line.append(' → …');
        return line;
    };
    const describeStart = (log, runs) => {
        const {parent, origin, key} = startOf(log, runs);
        return node('p', text('job_start_text_' + key).replace('{run}', () => origin)
            .replace('{pipeline}', () => '"' + pipelineName(log.chainid) + '"')
            .replace('{job}', () => '"' + names(parent?.datajob_id) + '"'), 'uk-margin-small');
    };

    // The backend resumes a run at its first step in one of these states, however old the run is.
    const resumable = log => log.chainrunid && log.runid
        && ['failed', 'error', 'timeout', 'skipped'].includes(resultState(log));

    async function preview(chainrunid, button, target) {
        button.disabled = true;
        target.replaceChildren(info('job_history_loading'));
        try {
            const body = await replay(chainrunid);
            if (!Array.isArray(body.plan?.plan)) throw new Error(text('job_history_invalid_plan'));
            target.replaceChildren(info('job_history_preview_note'));
            if (!body.plan.plan.length) target.appendChild(info('job_history_nothing_to_resume'));
            target.appendChild(table(['job_history_step', 'job_column_name', 'job_history_plan_action'],
                body.plan.plan.map(step => {
                    const actions = {
                        'skip': 'job_history_plan_skip',
                        're-execute': 'job_history_plan_execute',
                        'reuse': 'job_history_plan_reuse',
                        're-execute (finished; force required to re-run)': 'job_history_plan_force',
                        're-execute (before resume point, unfinished)': 'job_history_plan_unfinished'
                    };
                    return [step.step, names(step.datajob_id), actions[step.action] ? text(actions[step.action]) : step.action];
                })));
        } catch (error) {
            showError(target, error, () => preview(chainrunid, button, target));
        } finally {
            button.disabled = false;
        }
    }

    const show = async (record, openRun) => {
        const current = ++generation;
        host.replaceChildren(info('job_history_loading'));
        try {
            const {pipeline} = record;
            const logs = pipeline ? await loadLogs('chainid', pipeline.id, 100)
                : await loadLogs('datajob_id', record.id, 100);
            // An older run is not among the latest entries.
            if (openRun && !logs.some(log => log.chainrunid === openRun))
                logs.push(...(await loadLogs('chainrunid', openRun, 1000)).reverse());
            if (current !== generation) return;
            host.replaceChildren(...logs.length ? []
                : [info(pipeline ? 'job_pipeline_history_empty' : 'job_history_empty')]);
            const groups = new Map();
            for (const log of logs) {
                const key = runKey(log);
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(log);
            }
            let lastDay, opened;
            for (const group of groups.values()) {
                const log = group[0];
                if (log.ts && log.ts.slice(0, 10) !== lastDay) {
                    lastDay = log.ts.slice(0, 10);
                    host.appendChild(node('div', null, 'uk-heading-line uk-text-center uk-text-small uk-margin'))
                        .appendChild(node('span', day(log.ts, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})));
                }
                const analysed = pipeline && analyse(group, pipeline, logs);
                const outcome = lastOutcome(pipeline ? analysed.last : log);
                const details = host.appendChild(node('details', null, 'job-run'
                    + (['ok', 'failed'].includes(outcome) ? ' job-run-' + outcome : '')));
                const run = log.chainrunid || text('job_history_legacy');
                const summary = details.appendChild(node('summary'));
                summary.title = run;
                summary.append(chevron(), node('span', log.ts ? clock(log.ts, logs) : '-', 'job-run-time'),
                    pipeline ? path(analysed) : jobPath(log, group, logs));
                const plan = node('div', null, 'job-run-plan');
                const addButton = (key, action) => {
                    const button = summary.appendChild(node('button', text(key),
                        'uk-button uk-button-default uk-button-small job-run-button'));
                    button.type = 'button';
                    button.addEventListener('click', event => {
                        event.preventDefault();
                        action(button);
                    });
                };
                if (!pipeline && log.chainrunid && canOpenPipeline(log.chainid))
                    addButton('job_history_open_pipeline', () => openPipeline(log.chainid, log.chainrunid));
                if (pipeline && !analysed.active && group.some(resumable)) {
                    addButton('job_history_preview', button => {
                        if (details.open && plan.hasChildNodes()) return plan.replaceChildren();
                        details.open = true;
                        preview(log.chainrunid, button, plan);
                    });
                }
                const content = details.appendChild(node('div', null, 'job-run-content'));
                let loaded = false;
                const loadRun = async () => {
                    if (loaded) return;
                    loaded = true;
                    content.replaceChildren(info('job_history_loading'));
                    try {
                        const runs = log.chainrunid ? await loadLogs('chainrunid', log.chainrunid, 1000) : group;
                        if (current !== generation) return;
                        runs.sort(byStep);
                        content.replaceChildren(runs.length ? renderLogs(runs) : info('job_history_empty'));
                        if (pipeline && runs.length) content.prepend(describe(analyse(runs, pipeline, logs), pipeline));
                        else if (!log.chainrunid) content.prepend(node('p', run, 'uk-text-meta uk-margin-small'));
                        else if (runs.length) content.prepend(describeStart(log, runs), idLine([['job_history_run_id', run]]));
                        if (runs.length >= 1000) content.appendChild(info('job_history_steps_limit'));
                    } catch (error) {
                        loaded = false;
                        showError(content, error, loadRun);
                    }
                    content.prepend(plan);
                };
                details.addEventListener('toggle', () => { if (details.open) loadRun(); });
                if (openRun && log.chainrunid === openRun) {
                    opened = details;
                    details.open = true;
                }
            }
            opened?.scrollIntoView({block: 'center'});
        } catch (error) {
            if (current === generation)
                showError(host, error, () => show(record, openRun));
        }
    };
    return show;
}

const byStep = (a, b) => Number(a.step ?? 0) - Number(b.step ?? 0)
    || Date.parse(a.ts) - Date.parse(b.ts) || Number(a.id) - Number(b.id);

/** Jobs per step: the latest attempt of each executed job, then the following jobs that never ran. */
function runLevels(runs, edges) {
    const levels = [];
    const pending = [];
    const put = (step, id, log) => {
        (levels[step] ??= new Map()).set(id, log);
        pending.push([id, step]);
    };
    for (const log of runs) put(Number(log.step ?? 0), String(log.datajob_id), log);
    const latest = levels.flatMap(level => [...level.values()]);
    const seen = new Set(pending.map(([id]) => id));
    const onlyOnError = new Set();
    edges = [...edges].sort((a, b) => !!a.onError - !!b.onError);
    for (let index = 0; index < pending.length; index++) {
        const [id, step] = pending[index];
        for (const edge of edges) {
            const child = String(edge.childId);
            if (String(edge.parentId) !== id || seen.has(child)) continue;
            seen.add(child);
            if (edge.onError || onlyOnError.has(id)) onlyOnError.add(child);
            put(step + 1, child, null);
        }
    }
    return {levels: levels.filter(Boolean), latest, onlyOnError};
}

/** Jobs that ran because this one failed. */
function errorPathStarts(failed, runs, edges) {
    return runs.filter(log => log.parentrunid && log.parentrunid === failed.runid && edges.some(edge => edge.onError
        && String(edge.parentId) === String(failed.datajob_id) && String(edge.childId) === String(log.datajob_id)));
}

function follows(log, ancestor, runs) {
    const visited = new Set();
    while (log?.parentrunid && !visited.has(log)) {
        if (log.parentrunid === ancestor.runid) return true;
        visited.add(log);
        log = runs.find(run => run.runid === log.parentrunid);
    }
    return false;
}

export function formatDuration(value) {
    if (value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) return '-';
    const ms = Number(value);
    return ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s';
}

export function errorDescription(log, text) {
    const classes = ['network', 'http_4xx', 'http_5xx', 'timeout', 'exec', 'misconfigured', 'dependency', 'internal'];
    return log?.errorclass ? (classes.includes(log.errorclass) ? text('job_error_' + log.errorclass) : String(log.errorclass)) : '';
}

/** Read raw records: history does not need SWAC observers or a sparse, cached source. */
export function createHistoryLoader({smartdataurl, apiBase, storage, collection, headers, text, timeout = 15000}) {
    const read = async url => {
        const controller = new AbortController();
        let timer;
        try {
            const pending = (async () => {
                const response = await fetch(url, {credentials: 'include', cache: 'no-store',
                    headers: headers?.() ?? {}, signal: controller.signal});
                let body;
                try { body = await response.json(); }
                catch {
                    throw new Error(response.ok ? text('job_history_invalid_response') : 'HTTP ' + response.status);
                }
                if (!response.ok || body?.errors?.length) {
                    const errors = Array.isArray(body?.errors) ? body.errors.join('; ') : body?.errors;
                    throw new Error(errors || 'HTTP ' + response.status);
                }
                return body;
            })();
            // Bound the entire request, including reading/parsing the response body.
            const deadline = new Promise((_, reject) => {
                timer = setTimeout(() => {
                    controller.abort();
                    reject(new Error(text('job_history_timeout')));
                }, timeout);
            });
            return await Promise.race([pending, deadline]);
        } finally {
            clearTimeout(timer);
        }
    };
    const replay = async chainrunid => {
        const url = new URL('replay', new URL(apiBase.endsWith('/') ? apiBase : apiBase + '/', window.location.href));
        for (const [key, val] of Object.entries({smartdataurl, storage, collection, chainrunid, dryrun: true}))
            url.searchParams.set(key, val);
        return read(url);
    };
    return {
        loadLogs: async (attribute, value, size) => {
            if (attribute === 'chainrunid') {
                // The read-only plan includes the full run history and binds UUIDs correctly.
                const body = await replay(value);
                if (!Array.isArray(body.plan?.runs)) throw new Error(text('job_history_invalid_response'));
                return body.plan.runs.filter(log => log && String(log.chainrunid) === String(value))
                    .sort(byStep).slice(0, size);
            }
            const base = smartdataurl.endsWith('/') ? smartdataurl : smartdataurl + '/';
            const url = new URL('smartdata/records/' + encodeURIComponent(collection + '_log'),
                new URL(base, window.location.href));
            for (const [key, val] of Object.entries({storage, filter: attribute + ',eq,' + value, order: 'ts,DESC', size}))
                url.searchParams.set(key, val);
            const body = await read(url);
            const records = Array.isArray(body) ? body : body?.records;
            if (!Array.isArray(records) && !(body && Object.hasOwn(body, 'records') && records === null))
                throw new Error(text('job_history_invalid_response'));
            return (records || []).filter(log => log && String(log[attribute]) === String(value))
                .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts) || Number(b.id) - Number(a.id)).slice(0, size);
        },
        replay
    };
}

/** SWAC may reject with a string or a Response rather than an Error. */
function errorDetails(error) {
    if (typeof error === 'string') return error.trim();
    if (Array.isArray(error)) return error.map(errorDetails).filter(Boolean).join('; ');
    if (typeof error?.message === 'string' && error.message.trim()) return error.message;
    if (Array.isArray(error?.errors)) return errorDetails(error.errors);
    if (typeof error?.error === 'string') return error.error;
    if (typeof error?.status === 'number')
        return ['HTTP', error.status, error.statusText].filter(value => value != null && value !== '').join(' ');
    return '';
}
