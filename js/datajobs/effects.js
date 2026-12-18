// Only use trusted application configuration for requests. Effect URLs are identifiers.
export function settings(config = window.swac.config) {
    const {smartdataurlnenc, jobExecutionUrl, jobStorages = []} = config.globalparams;
    const source = config.datasources.find(item => item.interfaces?.defs);
    const storage = new URL(source.url, location.href).searchParams.get('storage') || 'public';
    return {smartdataurl: smartdataurlnenc, apiBase: jobExecutionUrl, storage,
        collection: 'datajobs', storages: [...new Set([storage, ...jobStorages])]};
}

export function instance(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
        const url = new URL(value, location.origin);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
            url.search || url.hash) return null;
        return url.origin + url.pathname.replace(/\/+$/, '');
    } catch { return null; }
}

const name = value => typeof value === 'string' && value.trim() ? value : null;
export function targetKey(target) {
    const url = instance(target?.smartdataurl);
    return url && name(target.storage) && name(target.collection)
        ? JSON.stringify([url, target.storage, target.collection]) : null;
}

export function objectTargets(object, context) {
    return [...new Set([object?.data_collection, object?.meta_collection])]
        .filter(name).map(collection => ({...context, collection}));
}

export function uniqueObject(objects, target, context) {
    const key = targetKey(target);
    const matches = objects.filter(object => key && objectTargets(object, context)
        .some(item => targetKey(item) === key));
    return matches.length === 1 && /^\d+$/.test(matches[0].id) ? matches[0] : null;
}

// These names only classify non-collection effects for display. They never supply targets.
const resources = new Map([
    ['syncedField', 'field'], ['sensor_table', 'sensor'],
    ['trigger_id', 'notification'], ['reciver', 'email'],
    ['recipient', 'recipient'], ['url', 'network'],
    ['command', 'command'], ['file_path', 'document']
]);

function normalize(raw) {
    const external = !['collection', 'smartdataurl', 'storage'].some(key => key in raw)
        && raw.param !== 'collection';
    const kind = name(raw.kind) || 'unknown';
    // Never retain param values, command lines, endpoints or backend diagnostics.
    if (external) {
        const unbound = raw.param === 'syncedField' || raw.param === 'sensor_table';
        return {kind, external: !unbound, resource: resources.get(raw.param)};
    }
    const target = {smartdataurl: instance(raw.smartdataurl),
        storage: name(raw.storage), collection: name(raw.collection)};
    return {kind, external, ...target, key: targetKey(target)};
}

export function buildIndex(list, storage) {
    const jobs = new Map(), incoming = new Map();
    let partial = false;
    for (const raw of list) {
        if (!/^\d+$/.test(String(raw?.id)) || jobs.has(String(raw.id))) {
            partial = true;
            continue;
        }
        const job = {id: String(raw.id), storage, name: name(raw.name) || '#' + raw.id,
            action: name(raw.action) || '—', effects: [], error: raw.error != null,
            incomplete: !Array.isArray(raw.effects)};
        jobs.set(job.id, job);
        const seen = new Set();
        for (const value of Array.isArray(raw.effects) ? raw.effects : []) {
            if (!value || typeof value !== 'object' || Array.isArray(value)) {
                job.incomplete = true;
                continue;
            }
            const effect = normalize(value);
            if (!name(value.kind) || (effect.external ? value.value == null : !effect.key)) job.incomplete = true;
            const identity = JSON.stringify(effect.external ? [effect, value.param, value.value] : effect);
            if (seen.has(identity)) continue;
            seen.add(identity);
            job.effects.push(effect);
            if (effect.key) {
                if (!incoming.has(effect.key)) incoming.set(effect.key, []);
                incoming.get(effect.key).push({job, effect});
            }
        }
        partial ||= job.error || job.incomplete;
    }
    return {jobs, partial,
        outgoing: (id, kind) => (jobs.get(String(id))?.effects || []).filter(e => !kind || e.kind === kind),
        incoming: (target, kind) => (incoming.get(targetKey(target)) || []).filter(r => !kind || r.effect.kind === kind)};
}

export async function readJSON(url, headers) {
    const response = await fetch(url, {headers: headers ?? {}, credentials: 'include', cache: 'no-store',
        signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const body = await response.json();
    if (!body || body.errors?.length) throw new Error('Invalid response');
    return body;
}

// Share only outstanding requests. Each mounted view keeps its own completed index.
const pending = new Map();
export function invalidateEffects() {
    pending.clear();
}

export function sessionKey() {
    try {
        const user = JSON.parse(localStorage.getItem('swac_currentUser') || 'null');
        return [user?.id, user?.username];
    } catch {
        return null;
    }
}

export function loadEffects({apiBase, smartdataurl, storage, collection, headers}, id) {
    const url = new URL('effects', new URL(apiBase.replace(/\/?$/, '/'), location.href));
    url.search = new URLSearchParams({smartdataurl, storage, collection, ...(id == null ? {} : {id})});
    const key = JSON.stringify([url.href, sessionKey(), [...new Headers(headers ?? {})]]);
    if (!pending.has(key)) {
        const request = readJSON(url, headers).then(body => {
            if (!Array.isArray(body.list)) throw new Error('Invalid effects');
            return buildIndex(body.list, storage);
        }).finally(() => {
            if (pending.get(key) === request) pending.delete(key);
        });
        pending.set(key, request);
    }
    return pending.get(key);
}

export async function usages(context, targets) {
    const results = await Promise.allSettled(context.storages.map(storage =>
        loadEffects({...context, storage})));
    const jobs = new Map();
    let partial = targets.some(target => !targetKey(target));
    for (const result of results) {
        if (result.status === 'rejected') {
            partial = true;
            continue;
        }
        partial ||= result.value.partial;
        for (const target of targets) {
            for (const {job, effect} of result.value.incoming(target)) {
                if (!jobs.has(job)) jobs.set(job, new Set());
                jobs.get(job).add(effect);
            }
        }
    }
    return {jobs, partial, unavailable: results.every(r => r.status === 'rejected'),
        primary: results[0]?.value};
}
