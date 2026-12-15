const galleryParams = new URLSearchParams(location.search);
const cameraArchive = 'https://www.meteo.physik.uni-muenchen.de';
const localArchivePath = /^\/?files_helios\/images\/asi_unimunic(\/~quicklooks\/webcam\/archive_wolkencam\/\d{4}\/\d{2}\/\d{2}\/m\d+\.jpg)$/i;

window['oo_change_options'] = {
    selectedParam: 'collection_media',
    keepCurrentParams: ['start', 'end']
};

window['mediapreview_options'] = {
    docroot: '../../../',
    customBeforeAddSet(set) {
        const archive = typeof set.path === 'string' && set.path.match(localArchivePath);
        if (archive)
            set.path = cameraArchive + archive[1];
    },
    hrefToMediaeditor: '../../sites/media/editor.html?' + new URLSearchParams({
        collection_media: galleryParams.get('collection_media') ?? ''
    })
};
