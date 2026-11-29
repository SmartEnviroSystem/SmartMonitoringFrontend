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
        return element;
    };
    const snapshot = log => {
        const details = node('details');
        details.appendChild(node('summary', text('job_history_details')));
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
            target.appendChild(table(['job_history_step', 'job_column_name', 'job_history_plan_action'],
                body.plan.plan.map(step => {
                    const actions = {
                        'skip': 'job_history_plan_skip',
                        're-execute': 'job_history_plan_execute',
                        're-execute (finished; force required to re-run)': 'job_history_plan_force',
                        're-execute (before resume point, unfinished)': 'job_history_plan_unfinished'
                    };
                    return [step.step, names(step.datajob_id), actions[step.action] ? text(actions[step.action]) : step.action];
                })));
        } catch (error) {
            target.replaceChildren(node('p', text('job_action_failed') + ' ' + error.message, 'uk-alert-danger'));
        } finally {
            button.disabled = false;
        }
    }

    return async record => {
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
                details.addEventListener('toggle', async () => {
                    if (!details.open || loaded) return;
                    loaded = true;
                    content.replaceChildren(info('job_history_loading'));
                    try {
                        const runs = log.chainrunid ? await loadLogs('chainrunid', log.chainrunid, 1000) : group;
                        if (current !== generation) return;
                        runs.sort((a, b) => Number(a.step ?? 0) - Number(b.step ?? 0)
                            || Date.parse(a.ts) - Date.parse(b.ts) || Number(a.id) - Number(b.id));
                        content.replaceChildren(renderLogs(runs));
                        if (runs.length >= 1000) content.appendChild(info('job_history_steps_limit'));
                        if (log.chainrunid) {
                            const button = content.appendChild(node('button', text('job_history_preview'), 'uk-button uk-button-default uk-button-small'));
                            button.type = 'button';
                            const plan = content.appendChild(node('div'));
                            button.addEventListener('click', () => preview(log.chainrunid, button, plan));
                        }
                    } catch (error) {
                        loaded = false;
                        content.replaceChildren(node('p', text('job_action_failed') + ' ' + error.message, 'uk-alert-danger'));
                    }
                });
            }
        } catch (error) {
            if (current === generation)
                host.replaceChildren(node('p', text('job_action_failed') + ' ' + error.message, 'uk-alert-danger'));
        }
    };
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
