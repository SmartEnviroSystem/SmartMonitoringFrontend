/** History groups actual executions, independently of today's chain configuration. */
export function createJobHistory(host, {loadLogs, replay, text, names, resultState, resultLabel, resultMessage, lastOutcome}) {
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
        headings.forEach(key => heading.appendChild(node('th', text(key))));
        const body = element.appendChild(node('tbody'));
        rows.forEach(values => {
            const row = body.appendChild(node('tr'));
            values.forEach(value => {
                const cell = row.appendChild(node('td'));
                if (value instanceof Node) cell.appendChild(value);
                else cell.textContent = value ?? '—';
            });
        });
        const wrapper = node('div', null, 'uk-overflow-auto');
        wrapper.appendChild(element);
        return wrapper;
    };
    const snapshot = log => {
        const details = node('details');
        details.appendChild(node('summary', text('job_history_details')));
        const metadata = details.appendChild(node('dl', null, 'uk-description-list'));
        const reused = log.resultreused === true || log.resultreused === 'true' || log.resultreused === 1;
        const notReused = log.resultreused === false || log.resultreused === 'false' || log.resultreused === 0;
        const values = [
            ['job_history_reused', text(reused ? 'job_history_yes' : notReused ? 'job_history_no' : 'job_history_not_recorded')],
            ['job_history_valid_until', log.resultvaliduntil ?? text('job_history_not_recorded')],
            ['job_history_input_origin', log.inputfromrunid ?? text('job_history_not_recorded')],
            ['job_history_replay_origin', log.replayofrunid ?? text('job_history_not_recorded')]
        ];
        if (log.replayreason) values.push(['job_history_replay_reason', log.replayreason]);
        for (const [label, value] of values) {
            metadata.appendChild(node('dt', text(label)));
            metadata.appendChild(node('dd', value));
        }
        const fields = {runid: log.runid, parentrunid: log.parentrunid, attempt: log.attempt,
            input: log.input, result: log.result};
        for (const [key, value] of Object.entries(fields)) {
            if (value == null) continue;
            details.appendChild(node('strong', key));
            let decoded = value;
            if (typeof value === 'string') {
                try { decoded = JSON.parse(value); } catch { /* Plain text result. */ }
            }
            details.appendChild(node('pre', typeof decoded === 'string' ? decoded : JSON.stringify(decoded, null, 2)));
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
    const renderLogs = logs => table(['job_history_step', 'job_column_name', 'job_history_time',
        'job_column_status', 'job_column_last_duration', 'job_history_error', 'job_history_details'],
        logs.map(log => [log.step, names(log.datajob_id), log.ts, status(log), formatDuration(log.durationms),
            resultMessage(log) || '—', snapshot(log)]));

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

    const show = async record => {
        const current = ++generation;
        host.replaceChildren(info('job_history_loading'));
        try {
            const logs = await loadLogs('datajob_id', record.id, 100);
            if (current !== generation) return;
            host.replaceChildren(info(logs.length ? 'job_history_limit' : 'job_history_empty'));
            const groups = new Map();
            for (const log of logs) {
                const key = log.chainrunid || 'legacy:' + log.id;
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(log);
            }
            for (const group of groups.values()) {
                const log = group[0];
                const details = host.appendChild(node('details', null, 'uk-margin-small'));
                details.appendChild(node('summary', (log.ts || '—') + ' · '
                    + (log.chainrunid || text('job_history_legacy'))));
                const content = details.appendChild(node('div'));
                let loaded = false;
                const loadRun = async () => {
                    if (loaded) return;
                    loaded = true;
                    content.replaceChildren(info('job_history_loading'));
                    try {
                        const runs = log.chainrunid ? await loadLogs('chainrunid', log.chainrunid, 1000) : group;
                        if (current !== generation) return;
                        runs.sort((a, b) => Number(a.step ?? 0) - Number(b.step ?? 0)
                            || Date.parse(a.ts) - Date.parse(b.ts) || Number(a.id) - Number(b.id));
                        content.replaceChildren(runs.length ? renderLogs(runs) : info('job_history_empty'));
                        if (runs.length >= 1000) content.appendChild(info('job_history_steps_limit'));
                        if (log.chainrunid) {
                            const button = content.appendChild(node('button', text('job_history_preview'), 'uk-button uk-button-default uk-button-small'));
                            button.type = 'button';
                            const plan = content.appendChild(node('div'));
                            button.addEventListener('click', () => preview(log.chainrunid, button, plan));
                        }
                    } catch (error) {
                        loaded = false;
                        showError(content, error, loadRun);
                    }
                };
                details.addEventListener('toggle', () => { if (details.open) loadRun(); });
                if (group === groups.values().next().value) {
                    details.open = true;
                    loadRun();
                }
            }
        } catch (error) {
            if (current === generation)
                showError(host, error, () => show(record));
        }
    };
    return show;
}

export function formatDuration(value) {
    if (value == null || value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) return '—';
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
                    .sort((a, b) => Number(a.step ?? 0) - Number(b.step ?? 0)
                        || Date.parse(a.ts) - Date.parse(b.ts) || Number(a.id) - Number(b.id)).slice(0, size);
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
