/* F6: Worldmap2d base map, HELIOS Collage viewer and two placeholders; no shared time synchronization. */
(() => {
    window['f6_viewer_options'] = {
        mode: 'timeline',
        pageSize: 12,
        pathAttr: 'origin_url',
        tsAttr: 'ts'
    };
    const panels = [
        {id: 'f6_map', title: '1. Karte', component: 'Worldmap2d', description: 'Hier wird die Karte mit den Messstandorten angezeigt.'},
        {id: 'f6_viewer', title: '2. Wolkenbild-Viewer', component: 'Collage', description: 'Hier wird das Wolkenbild zum ausgewählten Zeitpunkt angezeigt.'},
        {id: 'f6_keogram', title: '3. Keogramm', component: 'Collage', description: 'Hier wird der zeitliche Verlauf der Wolkenbilder als Keogramm angezeigt.'},
        {id: 'f6_irradiance', title: '4. Einstrahlungsdiagramm', component: 'Charts', description: 'Hier wird der Verlauf der gemessenen Einstrahlung angezeigt.'}
    ];
    const container = document.getElementById('f6_evaluation_panels');
    for (const panel of panels) {
        const section = document.createElement('section');
        section.className = 'f6-panel uk-card uk-card-default uk-card-body';
        section.setAttribute('aria-labelledby', panel.id + '_heading');
        const heading = document.createElement('h2');
        heading.id = panel.id + '_heading';
        heading.className = 'uk-card-title';
        heading.textContent = panel.title;
        if (panel.id === 'f6_map') {
            const map = document.createElement('div');
            map.id = panel.id;
            map.setAttribute('swa', 'Worldmap2d');
            const note = document.createElement('p');
            note.className = 'uk-text-meta';
            note.textContent = 'Basiskarte ohne HELIOS-Messdaten. Die zeitabhängige Datenquelle wird noch festgelegt.';
            section.append(heading, map, note);
            container.appendChild(section);
            continue;
        }
        if (panel.id === 'f6_viewer') {
            const viewer = document.createElement('div');
            viewer.id = panel.id;
            viewer.setAttribute('swa', 'Collage FROM /SmartDataHELIOS/smartdata/records/unimunic_asi WHERE storage=smartmonitoring AND order=ts,ASC AND size=12 AND includes=id,ts,origin_url');
            const note = document.createElement('p');
            note.className = 'uk-text-meta';
            note.textContent = 'Wolkenbilder aus unimunic_asi (SmartDataHELIOS). Die Bilddateien werden vom externen Bildserver geladen.';
            const status = document.createElement('p');
            status.id = 'f6_viewer_status';
            status.className = 'uk-text-meta';
            status.setAttribute('role', 'status');
            status.setAttribute('aria-live', 'polite');
            status.textContent = 'Wolkenbilder werden geladen.';
            const loadingTimer = window.setTimeout(() => {
                status.textContent = 'Bisher kein Wolkenbild geladen. Bitte SmartDataHELIOS, die Bildquelle und die Meldungen in der Browserkonsole prüfen.';
            }, 15000);
            const reportStatus = (message) => {
                window.clearTimeout(loadingTimer);
                status.textContent = message;
            };
            viewer.addEventListener('load', (event) => {
                if (event.target.matches('.swac_collage_mainimg'))
                    reportStatus('');
            }, true);
            viewer.addEventListener('error', (event) => {
                if (event.target.matches('.swac_collage_mainimg'))
                    reportStatus('Das ausgewählte Wolkenbild konnte nicht geladen werden. Bitte die Erreichbarkeit der Bildadresse prüfen oder ein anderes Bild auswählen.');
            }, true);
            document.addEventListener('swac_f6_viewer_collage_select', (event) => {
                const set = event.detail.set;
                if (!set.origin_url) {
                    reportStatus('Für diesen Datensatz ist keine Bildadresse in origin_url vorhanden.');
                } else {
                    status.textContent = 'Wolkenbild wird geladen.';
                }
            });
            document.addEventListener('swac_f6_viewer_complete', () => {
                if (viewer.swac_comp.images.length === 0)
                    reportStatus('Die Datenquelle unimunic_asi enthält keine anzeigbaren Wolkenbilder.');
            }, {once: true});
            section.append(heading, viewer, status, note);
            container.appendChild(section);
            continue;
        }
        const placeholder = document.createElement('div');
        placeholder.id = panel.id;
        placeholder.className = 'f6-placeholder';
        const label = document.createElement('strong');
        label.textContent = 'Platzhalter: ' + panel.component;
        const description = document.createElement('p');
        description.textContent = panel.description;
        placeholder.append(label, description);
        section.append(heading, placeholder);
        container.appendChild(section);
    }
})();
