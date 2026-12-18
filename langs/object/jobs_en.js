import joblist from '../datajobs/index_en.js';

export default {
    ...joblist,
    object_jobs_details: 'Open object details',
    object_jobs_manual: 'Manual',
    object_jobs_manual_table: 'Object tables without confirmed job access',
    object_jobs_no_table: 'No table is configured for this object.',
    object_jobs_table_error: 'Could not load this table.',
    object_jobs_error: 'Could not load objects or jobs.',
    object_jobs_empty: 'No objects with linked jobs found.',
    object_jobs_shared: 'Some objects share a table. Only explicitly linked jobs are shown for shared tables.',
    object_jobs_partial: 'Some job links could not be determined. The list may be incomplete.'
};
