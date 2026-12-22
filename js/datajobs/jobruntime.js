/** Adapt the independent-job and pipeline snapshots to the existing job-row view. */
export const enabled = value => value === true || value === 'true' || value === 1;
/** The job of a row; further rows of a shared job refer to it. */
export const jobOf = row => row.swac_dataset.job ?? row.swac_dataset;

export function pipelineMembers(pipeline, edges) {
    const ids = new Set([String(pipeline.startjob_id)]);
    for (const edge of edges) {
        if (String(edge.chainid) !== String(pipeline.id)) continue;
        ids.add(String(edge.parentId));
        ids.add(String(edge.childId));
    }
    return ids;
}

export function pipelinesForJob(id, pipelines, edges) {
    return pipelines.filter(pipeline => pipelineMembers(pipeline, edges).has(String(id)));
}

export function normalizeJobStates(body, records, pipelines, edges) {
    if (!Array.isArray(body.jobs) || !Array.isArray(body.pipelines)
            || body.jobs.some(job => job?.id == null) || body.pipelines.some(pipeline => pipeline?.chainid == null))
        throw new Error('Invalid SmartDataJobs states response.');
    const result = new Map(records.map(record => [String(record.id), {
        state: 'unknown', known: false, log: null, logCurrent: false,
        stoppable: enabled(record.stoppable), contexts: [], priority: -1
    }]));
    const live = state => state === 'running' || state === 'waiting';
    const stateOf = state => live(state) || state === 'unknown' ? state : state ? 'stopped' : 'unknown';
    const add = (id, candidate) => {
        id = String(id);
        const previous = result.get(id) || {contexts: [], priority: -1};
        const contexts = [...previous.contexts, ...(candidate.contexts || [])];
        if (candidate.priority > previous.priority
                || (candidate.priority === previous.priority && Date.parse(candidate.log?.ts) > Date.parse(previous.log?.ts)))
            result.set(id, {...previous, ...candidate, contexts});
        else previous.contexts = contexts;
    };
    for (const job of body.jobs) {
        const log = job.lastlog?.[0] || null;
        add(job.id, {state: stateOf(job.state), known: !!job.state && job.state !== 'unknown',
            rawState: job.state, log, logCurrent: !!log, standalone: true,
            priority: job.state === 'running' ? 4 : job.state === 'waiting' ? 3 : 1});
    }
    for (const snapshot of body.pipelines) {
        const definition = pipelines.find(pipeline => String(pipeline.id) === String(snapshot.chainid));
        const steps = snapshot.currentRun?.steps || [];
        const ids = definition ? pipelineMembers(definition, edges) : new Set();
        steps.forEach(step => ids.add(String(step.id)));
        const pending = !!snapshot.currentRun || snapshot.state === 'waiting' || !!snapshot.waitingRuns?.length;
        const context = {chainid: snapshot.chainid, chainrunid: snapshot.currentRun?.chainrunid};
        for (const id of ids) {
            // Missing future steps of an active run are pending, not completed/stopped.
            add(id, {state: pending ? 'waiting' : 'stopped', known: true,
                log: null, logCurrent: false, pipelineLive: pending,
                contexts: [context], priority: pending ? 2 : 0});
        }
        for (const step of steps) {
            const log = step.lastlog?.[0] || null;
            add(step.id, {state: stateOf(step.state), known: !!step.state && step.state !== 'unknown',
                rawState: step.state, runid: step.runid, chainrunid: context.chainrunid,
                log, logCurrent: !!log && (!step.runid || log.runid === step.runid), pipelineLive: true,
                contexts: [context], priority: step.state === 'running' ? 4 : step.state === 'waiting' ? 3 : 2.5});
        }
    }
    return result;
}
