export async function openMenu(devices, start, end, zoom) {
    document.querySelector('#availability-menu')?.close();
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.id = 'availability-menu';
    dialog.className = 'uk-card uk-card-default uk-card-body';
    dialog.setAttribute('aria-label', 'Data availability');
    const period = document.createElement('p');
    period.textContent = start + ' – ' + end;
    dialog.append(period);
    function button(label, action) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'uk-button uk-button-default';
        element.textContent = label;
        element.addEventListener('click', action);
        dialog.append(element);
    }
    button('Close', () => dialog.close());
    if (zoom)
        button('Zoom into period', () => { dialog.close(); zoom(); });
    dialog.addEventListener('click', event => {
        const bounds = dialog.getBoundingClientRect();
        if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right
                || event.clientY < bounds.top || event.clientY > bounds.bottom))
            dialog.close();
    });
    dialog.addEventListener('close', () => { dialog.remove(); previousFocus?.focus(); });
    document.body.append(dialog);
    dialog.showModal();
    try {
        const response = await fetch(new URL('../../data/dataavailability/navigation.json', import.meta.url));
        if (!response.ok)
            throw new Error('HTTP ' + response.status);
        const config = await response.json();
        for (const device of devices) {
            const heading = document.createElement('h3');
            heading.className = 'uk-h5';
            heading.textContent = device.name;
            const list = document.createElement('ul');
            for (const key of config.tables[device.data_collection] ?? config.default) {
                const entry = config.links[key];
                const source = entry && (entry.sourceByTable?.[device.data_collection] ?? device[entry.source]);
                if (!source)
                    continue;
                const target = new URL(entry.url, location.href);
                if (target.origin !== location.origin)
                    continue;
                for (const [name, value] of Object.entries({oo_id: device.id, [entry.source]: source, start, end}))
                    target.searchParams.set(name, value);
                if (device.originKey === 'helios')
                    target.searchParams.set('source', 'helios');
                const item = document.createElement('li');
                const link = document.createElement('a');
                link.href = target.href;
                link.textContent = entry.label;
                item.append(link);
                list.append(item);
            }
            dialog.append(heading, list);
        }
    } catch (error) {
        const message = document.createElement('p');
        message.textContent = 'Could not load navigation: ' + error.message;
        dialog.append(message);
    }
}
