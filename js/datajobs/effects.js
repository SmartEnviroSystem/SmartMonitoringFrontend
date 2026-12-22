// Only use trusted application configuration for requests. Effect URLs are identifiers.
export function settings(config = window.swac.config) {
    const {smartdataurlnenc, jobExecutionUrl} = config.globalparams;
    const source = config.datasources.find(item => item.interfaces?.defs);
    const storage = new URL(source.url, location.href).searchParams.get('storage') || 'public';
    return {smartdataurl: smartdataurlnenc, apiBase: jobExecutionUrl, storage, collection: 'datajobs'};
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

// A collection identifies an object only if exactly one object owns it.
export function indexObjectTargets(objects, context) {
    const owners = new Map();
    for (const object of objects) {
        if (!/^\d+$/.test(object?.id)) continue;
        for (const target of objectTargets(object, context)) {
            const key = targetKey(target);
            if (key) owners.set(key, owners.has(key) ? null : object);
        }
    }
    return owners;
}

export async function loadObjectTargets(context) {
    const url = new URL('records/tbl_observedobject', instance(context.smartdataurl) + '/smartdata/');
    url.search = new URLSearchParams({storage: context.storage, includes: 'id,name,data_collection,meta_collection'});
    const body = await readJSON(url, context.headers);
    if (!Array.isArray(body.records)) throw new Error('Invalid object list');
    return indexObjectTargets(body.records, context);
}

// These names only classify non-collection effects for display. They never supply targets.
const resources = new Map([
    ['syncedField', 'field'], ['sensor_table', 'sensor'],
    ['trigger_id', 'notification'], ['reciver', 'email'],
    ['recipient', 'recipient'], ['url', 'network'],
    ['command', 'command'], ['file_path', 'document']
]);

const categories = new Set(['read', 'reversible', 'irreversible']);

function normalize(raw) {
    const external = !['collection', 'smartdataurl', 'storage'].some(key => key in raw)
        && raw.param !== 'collection';
    const kind = name(raw.kind) || 'unknown';
    const category = categories.has(raw.category) ? raw.category : null;
    // Never retain param values, command lines, endpoints or backend diagnostics.
    if (external) {
        const unbound = raw.param === 'syncedField' || raw.param === 'sensor_table';
        return {kind, category, external: !unbound, resource: resources.get(raw.param)};
    }
    const target = {smartdataurl: instance(raw.smartdataurl),
        storage: name(raw.storage), collection: name(raw.collection)};
    return {kind, category, external, ...target, key: targetKey(target)};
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
            action: name(raw.action) || '-', effects: [], error: raw.error != null,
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

// The join table decides which jobs belong to an object. The effects only
// describe how a linked job uses the collections of that object.
export async function loadObjectJobs(context, objectId) {
    const {storage, collection, headers} = context;
    async function records(table, query) {
        const url = new URL('records/' + encodeURIComponent(table), instance(context.smartdataurl) + '/smartdata/');
        url.search = new URLSearchParams({storage, ...query});
        return (await readJSON(url, headers)).records || [];
    }
    const [objects, links, index] = await Promise.all([
        records('tbl_observedobject', {includes: 'id,name,data_collection,meta_collection'}),
        records(collection + '_join_oo', objectId == null ? {} : {filter: 'oo_id,eq,' + objectId}),
        loadEffects(context).catch(() => null)
    ]);
    const byId = new Map(objects.map(object => [String(object.id), object]));
    const linked = new Map();
    for (const link of links) {
        const object = byId.get(String(link.oo_id));
        if (!object) continue;
        const id = String(link.datajob_id);
        const job = index?.jobs.get(id) || {id, storage, name: '#' + id, action: '-', effects: []};
        const targets = new Set(objectTargets(object, context).map(targetKey));
        const direct = job.effects.filter(effect => targets.has(effect.key));
        if (!linked.has(object.id)) linked.set(object.id, {object, jobs: new Map([[storage, new Map()]])});
        linked.get(object.id).jobs.get(storage).set(id, {job, effects: direct.length ? direct : job.effects});
    }
    const groups = [...linked.values()].sort((a, b) => String(a.object.name).localeCompare(String(b.object.name)));
    return {groups, unavailable: !index};
}
