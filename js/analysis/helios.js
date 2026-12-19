// Basis-URL für die SmartDataHELIOS-Schnittstelle
const baseUrl = "/SmartDataHELIOS/smartdata/records/";

// Titel und Beschreibungen für alle Navigationspunkte
const pages = {
  dashboard: {
    title: "HELIOS-Auswertung",
    description: "Satelliten-, Wolken- und Einstrahlungsdaten aus vorhandenen HELIOS-Quellen"
  },
  karte: {
    title: "Karte",
    description: "Vollständiges 67 × 67 Satellitenraster aus rosenheim_satelitedata mit Kanal IR_108."
  },
  wolkenbilder: {
    title: "Wolkenbild-Viewer",
    description: "AllSky-Aufnahmen aus unimunic_asi mit der vorhandenen Collage-Bildnavigation."
  },
  medienvorschau: {
    title: "Medienvorschau",
    description: "AllSky-Aufnahmen aus unimunic_asi als Bildergalerie mit Seiten- und Zeitnavigation."
  },
  keogramm: {
    title: "Keogramm",
    description: "Zeitlicher Verlauf der AllSky-Bilder als Nord-Süd-Keogramm."
  },
  einstrahlung: {
    title: "Einstrahlungsdaten",
    description: "Gemessene Einstrahlung mit Zeitachse und interaktiver Zeitmarkierung."
  },
  satelliten: {
    title: "Satellitendaten",
    description: "Dieser Bereich ist für die Auswahl und Auswertung von Satellitendatensätzen reserviert."
  },
  sensoren: {
    title: "Sensoren",
    description: "Hier können später verfügbare Sensoren und Messstellen dargestellt werden."
  },
  analysen: {
    title: "Datenanalyse",
    description: "In diesem Bereich sollen später die Auswertungen eures Teams eingebunden werden."
  },
  abfragen: {
    title: "Abfragen",
    description: "Hier können später Abfragen und Filter auf die Datensätze umgesetzt werden."
  },
  reports: {
    title: "Berichte",
    description: "Hier können später Berichte und Dokumentationen zur Auswertung bereitgestellt werden."
  }
};

// Konfiguration der SWAC-Ansichten (deaktivierte Ansichten zeigen den Platzhalter)
const viewConfigs = [
  {
    id: "helios_map",
    page: "karte",
    enabled: true,
    component: "Worldmap2d",
    collection: "rosenheim_satelitedata",
    includes: "id,ts,latitude,longitude,IR_108",
    order: "id,asc",
    description: "Vollständiges Satellitenraster · IR_108"
  },
  {
    id: "helios_clouds",
    page: "wolkenbilder",
    enabled: true,
    component: "Collage",
    collection: "unimunic_asi",
    includes: "id,ts,origin_url",
    size: 12,
    order: "ts,asc",
    description: "AllSky-Bilder · LMU München · seitenweise 12 Bilder"
  },
  {
    id: "helios_keogram",
    page: "keogramm",
    enabled: true,
    component: "Collage",
    collection: "unimunic_asi",
    includes: "id,ts,origin_url,keogram_column_png",
    size: 1200,
    order: "ts,asc",
    description: "Nord-Süd-Keogramm · gespeicherte Bildspalten · maximal 1200 Bilder"
  },
  {
    id: "helios_irradiance",
    page: "einstrahlung",
    enabled: true,
    component: "Charts",
    collection: "paris_wematics_irradiance",
    includes: "id,ts,irradiance",
    size: 600,
    order: "ts,asc",
    filter: "ts,ge,2025-09-11T10:00:00+02:00",
    description: "Einstrahlung · Paris · bis zu 600 Messwerte ab 11.09.2025, 10:00 Uhr (UTC+02:00)"
  },
  {
    id: "helios_media",
    page: "medienvorschau",
    enabled: true,
    component: "Mediapreview",
    collection: "unimunic_asi",
    includes: "id,ts,mimetype,origin_url",
    size: 12,
    order: "ts,asc",
    // Hat keine Dashboard-Kachel, lädt Daten und Bilder deshalb erst beim Öffnen
    loadOnOpen: true,
    description: "AllSky-Bilder · LMU München · 12 Bilder je Seite"
  }
];

// Zustand je Badge-Text, css/helios.css färbt das Badge darüber ein
const badgeStates = {
  "Wird geladen": "loading",
  "Aktiv": "ok",
  "Bild nicht erreichbar": "warn",
  "Nicht verfügbar": "error"
};

// Liest eine CSS-Variable aus css/helios.css. Diagramme werden auf ein Canvas gezeichnet,
// das CSS nicht erreicht. So kommen Farben und Höhen trotzdem aus einer Quelle.
function cssValue(name) {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

// Globale SWAC-Optionen für die einzelnen Komponenten
window.helios_map_options = {
  startPointLat: 47.186744689941406,
  startPointLon: 10.839249610900879,
  zoom: 8,
  showWhenNoData: true,
  areaShape: "rect",
  areaSize: 1,
  areaStyle: {
    stroke: false,
    fillOpacity: 0.85,
    interactive: true
  }
};

window.helios_clouds_options = {
  mode: "timeline",
  pageSize: 12,
  pathAttr: "origin_url",
  tsAttr: "ts"
};

window.helios_keogram_options = {
  mode: "keogram_columns",
  pageSize: 1200,
  pathAttr: "origin_url",
  tsAttr: "ts",
  keogramAttr: "keogram_column_png",
  keogramFromImage: false
};

window.helios_irradiance_options = {
  xAxisAttrName: "ts",
  yAxisAttrNames: ["irradiance"],
  sourceColors: {
    [baseUrl + "paris_wematics_irradiance_irradiance"]: "#3754fa"
  },
  plugins: new Map([
    ["Linechart", {
      id: "Linechart",
      active: true,
      legend: { display: false }
    }]
  ])
};

window.helios_media_options = {
  pageSize: 12,
  pathAttr: "origin_url",
  tsAttr: "ts",
  filteractive: false,
  // Die Bilder haben keinen Titel, deshalb steht die Aufnahmezeit unter jedem Bild
  customBeforeAddSet: set => { set.title = new Date(set.ts).toLocaleTimeString("de-DE"); }
};

// Optionen des Linechart-Plugins. SWAC liest sie nur unter <Plugin>_<Komponente>_options,
// in helios_irradiance_options bleiben sie wirkungslos.
window.Linechart_helios_irradiance_options = {
  scales: {
    x: {
      type: "time",
      title: { display: false },
      time: {
        tooltipFormat: "dd.MM.yyyy HH:mm:ss",
        displayFormats: { second: "HH:mm:ss", minute: "HH:mm", hour: "HH:mm" }
      },
      ticks: { color: () => cssValue("--muted"), maxRotation: 0, autoSkipPadding: 24, align: "inner", includeBounds: false },
      grid: { color: () => cssValue("--edge") },
      // Zeitachse genau so hoch wie die Skala-Zeile, damit das Diagramm mit den Bildern endet
      afterFit: scale => { scale.height = parseFloat(cssValue("--scale-height")); }
    },
    y_irradiance: {
      title: { display: false },
      ticks: { color: () => cssValue("--muted"), includeBounds: false },
      grid: { color: () => cssValue("--edge") },
      afterFit: scale => { scale.width += 8; }
    }
  }
};

// Wird wahr, sobald SWAC gestartet ist und Ansichten geladen werden können
let swacReady = false;

// DOM-Referenzen
const pageTitle = document.getElementById("pageTitle");
const pageDescription = document.getElementById("pageDescription");
const dashboardView = document.getElementById("dashboardView");
const singleView = document.getElementById("singleView");
const singlePanelTitle = document.getElementById("singlePanelTitle");
const singlePanelStatus = document.getElementById("singlePanelStatus");
const singlePanelDescription = document.getElementById("singlePanelDescription");
const singlePlaceholder = document.getElementById("singlePlaceholder");
const singlePlaceholderTitle = document.getElementById("singlePlaceholderTitle");
const detailSlot = document.getElementById("helios_detail_slot");
const navButtons = document.querySelectorAll(".nav-link");
const sidebar = document.getElementById("sidebar");
const backdrop = document.getElementById("mobileBackdrop");
const menuToggle = document.getElementById("menuToggle");
const searchInput = document.getElementById("navigationSearch");
const themeToggle = document.getElementById("themeToggle");

// --- Navigation & Layout ---

function closeMobileMenu() {
  sidebar.classList.remove("open");
  backdrop.hidden = true;
  menuToggle.setAttribute("aria-expanded", "false");
}

// Während des Ladens ist swac_comp noch ein leeres Objekt, erst der Navigator macht die Vorschau bedienbar
function getMediapreview() {
  const host = document.getElementById("helios_media");
  return host && host.swac_comp && host.swac_comp.navigator ? host.swac_comp : null;
}

function getIrradianceChart() {
  const host = document.getElementById("helios_irradiance");
  const linechart = host && host.swac_comp && host.swac_comp.plugins
    ? host.swac_comp.plugins.get("Linechart")
    : null;
  return linechart && linechart.swac_comp ? linechart.swac_comp.chart : null;
}

// Füllt die Bühne mit dem Diagramm und übernimmt die Farben des aktuellen Designs
function styleChart(chart) {
  chart.options.maintainAspectRatio = false;
  chart.options.plugins.tooltip = {
    displayColors: false,
    callbacks: { label: item => "Einstrahlung: " + item.formattedValue }
  };
  for (const dataset of chart.data.datasets) {
    dataset.borderColor = cssValue("--chart-line");
    dataset.backgroundColor = cssValue("--chart-fill");
    dataset.borderWidth = 2;
    dataset.pointRadius = 0;
    dataset.pointHitRadius = 10;
    dataset.fill = "start";
  }
  chart.resize();
  chart.update("none");
}

// Wechselt zwischen hellem und dunklem Design und merkt sich die Wahl
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("helios_theme", theme);
  themeToggle.setAttribute("aria-pressed", String(theme === "dark"));
  const chart = getIrradianceChart();
  if (chart) {
    styleChart(chart);
  }
}

themeToggle.setAttribute("aria-pressed", String(document.documentElement.dataset.theme === "dark"));
themeToggle.addEventListener("click", () => {
  setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
});

// Setzt Text und Farbe eines Status-Badges
function setBadgeText(badge, text) {
  badge.textContent = text;
  badge.dataset.state = badgeStates[text] || "idle";
}

function resizeViews() {
  for (const cfg of viewConfigs) {
    const host = document.getElementById(cfg.id);
    if (!host || host.offsetParent === null) {
      continue;
    }
    if (cfg.component === "Worldmap2d" && host.swac_comp && host.swac_comp.viewer) {
      host.swac_comp.viewer.invalidateSize();
    }
    if (cfg.component === "Charts" && getIrradianceChart()) {
      getIrradianceChart().resize();
    }
    // Die Zeitachse braucht ihre Breite, die sie ausgeblendet noch nicht hat
    if (cfg.component === "Mediapreview" && getMediapreview()) {
      getMediapreview().updateTimeNavigation();
    }
  }
}

// Verschiebt eine Komponente zwischen Dashboard und Einzelansicht, ohne sie neu zu laden
function moveActiveView(page) {
  let activeConfig = null;

  for (const cfg of viewConfigs) {
    const viewEl = document.getElementById(cfg.id + "_view");
    const target = cfg.page === page ? detailSlot : document.getElementById(cfg.id + "_slot");
    if (viewEl && target && viewEl.parentElement !== target) {
      target.appendChild(viewEl);
    }
    if (cfg.page === page) {
      activeConfig = cfg;
    } else if (cfg.component === "Mediapreview" && getMediapreview()) {
      // Sonst blättert die ausgeblendete Vorschau weiter und lädt Bilder nach
      getMediapreview().pause();
    }
  }

  singlePlaceholder.hidden = activeConfig !== null;
  if (activeConfig) {
    const badge = document.getElementById(activeConfig.id + "_badge");
    setBadgeText(singlePanelStatus, badge ? badge.textContent : "In Vorbereitung");
    if (activeConfig.loadOnOpen && swacReady) {
      loadView(activeConfig);
    }
  } else {
    setBadgeText(singlePanelStatus, "In Vorbereitung");
  }

  requestAnimationFrame(resizeViews);
}

function showPage(page, updateHash = true) {
  if (!pages[page]) {
    return;
  }

  const info = pages[page];
  const isDashboard = page === "dashboard";

  pageTitle.textContent = info.title;
  pageDescription.textContent = info.description;
  dashboardView.hidden = !isDashboard;
  singleView.hidden = isDashboard;

  moveActiveView(page);

  if (!isDashboard) {
    singlePanelTitle.textContent = info.title;
    singlePlaceholderTitle.textContent = info.title + " – Anzeige folgt";
    singlePanelDescription.textContent = info.description;
  }

  navButtons.forEach(button => {
    const selected = button.dataset.page === page;
    button.classList.toggle("active", selected);
    if (selected) {
      button.setAttribute("aria-current", "page");
    } else {
      button.removeAttribute("aria-current");
    }
  });

  closeMobileMenu();

  if (updateHash && window.location.hash !== "#" + page) {
    window.location.hash = page;
  }
  window.scrollTo(0, 0);
}

function getPageFromHash() {
  return decodeURIComponent(window.location.hash.slice(1));
}

// Navigation-Buttons und "Bereich öffnen"-Links verbinden
document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.page));
});

document.querySelectorAll("[data-open]").forEach(button => {
  button.addEventListener("click", () => showPage(button.dataset.open));
});

// Menü-Suche (filtert nur die Navigationspunkte links)
searchInput.addEventListener("input", () => {
  const term = searchInput.value.toLowerCase().trim();
  navButtons.forEach(button => {
    const matches = button.textContent.toLowerCase().includes(term);
    button.hidden = !matches;
  });
});

// Mobiles Menü öffnen/schließen
menuToggle.addEventListener("click", () => {
  const isOpen = sidebar.classList.toggle("open");
  backdrop.hidden = !isOpen;
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});

backdrop.addEventListener("click", closeMobileMenu);

document.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    closeMobileMenu();
  }
});

// SWAC-Hauptnavigation und Sprachauswahl an die Bildschirmbreite anpassen
function syncMainHeader() {
  const header = document.getElementById("main_navigation");
  if (!header) {
    return;
  }

  const height = header.getBoundingClientRect().height;
  if (height > 0) {
    document.body.style.setProperty("--main-navigation-height", height + "px");
  }

  const languageSelect = document.querySelector(".swac_translator_lngsel");
  const isMobile = window.innerWidth <= 1199;
  const target = header.querySelector(isMobile ? ".swac_nav_addons_mob" : ".swac_nav_addons");
  if (languageSelect && target && languageSelect.parentElement !== target) {
    target.appendChild(languageSelect);
  }
}

document.addEventListener("swac_main_navigation_complete", syncMainHeader);
document.addEventListener("swac_translate_complete", syncMainHeader);
document.addEventListener("swac_components_complete", syncMainHeader);
document.addEventListener("DOMContentLoaded", syncMainHeader);
window.addEventListener("resize", () => {
  syncMainHeader();
  resizeViews();
});

// --- Satellitenraster (Worldmap2d) ---

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error("Datenquelle nicht erreichbar (HTTP " + response.status + ").");
  }
  return response.json();
}

// Lädt alle Rasterpunkte eines Zeitpunkts seitenweise (max. 1000 pro Anfrage)
async function loadRasterRecords(cfg, timestamp, statusEl) {
  const countParams = new URLSearchParams({
    storage: "smartmonitoring",
    filter: "ts,eq," + timestamp,
    countonly: "true"
  });
  const countData = await fetchJson(baseUrl + cfg.collection + "?" + countParams);
  const totalCount = Number(countData.records && countData.records[0] ? countData.records[0].count : 0);

  if (!totalCount || totalCount <= 0) {
    throw new Error("Keine vollständige Satellitenaufnahme verfügbar.");
  }

  const records = [];
  const pageSize = 1000;
  let page = 1;

  while (records.length < totalCount) {
    const params = new URLSearchParams({
      storage: "smartmonitoring",
      filter: "ts,eq," + timestamp,
      includes: cfg.includes,
      order: "id,asc",
      size: String(pageSize),
      page: String(page)
    });
    const result = await fetchJson(baseUrl + cfg.collection + "?" + params);
    if (!result.records || result.records.length === 0) {
      break;
    }
    records.push(...result.records);
    statusEl.textContent = "Satellitendaten laden: " + records.length + " / " + totalCount;
    page++;
  }

  if (records.length < totalCount) {
    throw new Error("Die Satellitenaufnahme wurde unvollständig geladen.");
  }

  return records;
}

// Berechnet die Zellgrenzen zwischen benachbarten Koordinaten
function calculateAxisEdges(centers) {
  const edges = [];
  edges.push(centers[0] - (centers[1] - centers[0]) / 2);
  for (let i = 1; i < centers.length; i++) {
    edges.push((centers[i - 1] + centers[i]) / 2);
  }
  const last = centers.length - 1;
  edges.push(centers[last] + (centers[last] - centers[last - 1]) / 2);
  return edges;
}

// Bereitet das Raster auf und ermittelt Min-/Max-Werte für die Farbskala
function prepareRaster(records) {
  const uniqueMap = new Map();
  for (const item of records) {
    if (typeof item.latitude !== "number" || typeof item.longitude !== "number") {
      continue;
    }
    const key = item.latitude + "," + item.longitude;
    if (!uniqueMap.has(key)) {
      uniqueMap.set(key, item);
    }
  }

  const cells = Array.from(uniqueMap.values());
  const latitudes = [...new Set(cells.map(c => c.latitude))].sort((a, b) => a - b);
  const longitudes = [...new Set(cells.map(c => c.longitude))].sort((a, b) => a - b);

  if (latitudes.length < 2 || longitudes.length < 2) {
    throw new Error("Rasterdaten sind unvollständig.");
  }

  const validValues = cells
    .map(c => c.IR_108)
    .filter(v => typeof v === "number" && !Number.isNaN(v));

  if (validValues.length === 0) {
    throw new Error("Keine gültigen IR_108-Werte in der Satellitenaufnahme.");
  }

  return {
    cells: cells,
    latitudes: latitudes,
    longitudes: longitudes,
    latitudeEdges: calculateAxisEdges(latitudes),
    longitudeEdges: calculateAxisEdges(longitudes),
    min: Math.min(...validValues),
    max: Math.max(...validValues),
    missing: cells.length - validValues.length
  };
}

// Ordnet einem IR_108-Wert eine Farbe auf der 5-stufigen Skala zu
function getRasterColor(value, min, max) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return "#808080";
  }

  const colors = [
    [49, 54, 149],
    [69, 117, 180],
    [255, 255, 191],
    [244, 109, 67],
    [165, 0, 38]
  ];

  let ratio = 0.5;
  if (max !== min) {
    ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  }

  const scaled = ratio * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(scaled));
  const factor = scaled - index;

  const c1 = colors[index];
  const c2 = colors[index + 1];
  const r = Math.round(c1[0] + factor * (c2[0] - c1[0]));
  const g = Math.round(c1[1] + factor * (c2[1] - c1[1]));
  const b = Math.round(c1[2] + factor * (c2[2] - c1[2]));

  return "rgb(" + r + "," + g + "," + b + ")";
}

// Zeichnet die Rasterzellen per Leaflet-Canvas auf die Worldmap2d-Karte
function drawRaster(comp, cfg, raster) {
  const source = baseUrl + cfg.collection;
  const latIndexMap = new Map(raster.latitudes.map((val, idx) => [val, idx]));
  const lonIndexMap = new Map(raster.longitudes.map((val, idx) => [val, idx]));

  // Canvas-Renderer nutzen, damit viele Rechtecke flüssig gezeichnet werden
  comp.options.areaStyle.renderer = L.canvas({ padding: 0.25 });
  comp.removeNoDataInformation(comp.requestor);

  const popup = L.popup();

  try {
    for (const cell of raster.cells) {
      const row = latIndexMap.get(cell.latitude);
      const col = lonIndexMap.get(cell.longitude);

      const feature = {
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: [cell.longitude, cell.latitude]
        },
        set: {
          ...cell,
          swac_fromName: source,
          heliosRasterColor: getRasterColor(cell.IR_108, raster.min, raster.max)
        }
      };

      const area = comp.addLocationArea(feature);
      if (!area) {
        throw new Error("Worldmap2d konnte die Rasterfläche nicht erstellen.");
      }
      // Worldmap2d färbt Flächen nur noch über die Datadescription (SWAC #77)
      area.setStyle({ fillColor: feature.set.heliosRasterColor });

      area.setBounds([
        [raster.latitudeEdges[row], raster.longitudeEdges[col]],
        [raster.latitudeEdges[row + 1], raster.longitudeEdges[col + 1]]
      ]);

      area.on("click", event => {
        const valueText = typeof cell.IR_108 === "number" && !Number.isNaN(cell.IR_108)
          ? cell.IR_108.toLocaleString("de-DE")
          : "kein gültiger Wert";
        const content = document.createElement("div");
        content.textContent = "IR_108: " + valueText + " · "
          + new Date(cell.ts).toLocaleString("de-DE") + " · "
          + cell.latitude + ", " + cell.longitude;
        popup.setLatLng(event.latlng).setContent(content).openOn(comp.viewer);
      });
    }

    const layer = comp.areaLayers[source];
    comp.layerControl.removeLayer(layer);
    comp.layerControl.addOverlay(
      layer,
      "IR_108 · " + raster.latitudes.length + " × " + raster.longitudes.length + " Rasterzellen"
    );

    const bounds = [
      [raster.latitudeEdges[0], raster.longitudeEdges[0]],
      [raster.latitudeEdges[raster.latitudeEdges.length - 1], raster.longitudeEdges[raster.longitudeEdges.length - 1]]
    ];
    // Größe neu messen, sonst wählt die Karte gelegentlich einen zu nahen Ausschnitt
    comp.viewer.invalidateSize();
    // Zwischenstufen erlauben, damit das Raster die Karte ausfüllt
    comp.viewer.options.zoomSnap = 0.25;
    comp.viewer.fitBounds(bounds, { padding: [12, 12], maxZoom: 10 });

    document.getElementById("helios_raster_min").textContent =
      "Min: " + raster.min.toLocaleString("de-DE", { maximumFractionDigits: 3 });
    document.getElementById("helios_raster_max").textContent =
      "Max: " + raster.max.toLocaleString("de-DE", { maximumFractionDigits: 3 });
    document.getElementById("helios_map_legend").hidden = false;
  } catch (error) {
    if (comp.areaLayers && comp.areaLayers[source]) {
      comp.viewer.removeLayer(comp.areaLayers[source]);
      comp.layerControl.removeLayer(comp.areaLayers[source]);
      comp.areaLayers[source].clearLayers();
    }
    throw error;
  }
}

// --- SWAC-Komponenten laden ---

async function loadView(cfg) {
  if (!cfg.enabled || cfg.started) {
    return;
  }
  cfg.started = true;

  const mount = document.getElementById(cfg.id + "_mount");
  const statusEl = document.getElementById(cfg.id + "_status");
  const sourceEl = document.getElementById(cfg.id + "_source");
  const badgeEl = document.getElementById(cfg.id + "_badge");

  function setBadge(text) {
    setBadgeText(badgeEl, text);
    const activeDetail = detailSlot.querySelector("[data-helios-page]");
    if (activeDetail && activeDetail.dataset.heliosPage === cfg.page) {
      setBadgeText(singlePanelStatus, text);
    }
  }

  const placeholder = mount.querySelector("[data-helios-placeholder]");
  if (placeholder) {
    placeholder.remove();
  }

  statusEl.hidden = false;
  sourceEl.hidden = false;
  setBadge("Wird geladen");
  sourceEl.textContent = "Quelle: " + cfg.collection + " · " + cfg.description;

  try {
    // Erst einen einzelnen Datensatz prüfen, ob die Quelle erreichbar ist
    const checkParams = new URLSearchParams({
      storage: "smartmonitoring",
      includes: cfg.includes,
      size: "1",
      order: cfg.order
    });
    if (cfg.filter) {
      checkParams.set("filter", cfg.filter);
    }

    const preview = await fetchJson(baseUrl + cfg.collection + "?" + checkParams);
    const first = preview.records && preview.records[0];
    if (!first) {
      throw new Error("Die Datenquelle enthält keine Messdaten.");
    }

    let raster = null;
    if (cfg.component === "Worldmap2d") {
      const records = await loadRasterRecords(cfg, first.ts, statusEl);
      raster = prepareRaster(records);
    }

    // SWAC-Element dynamisch anlegen
    const host = document.createElement("div");
    host.id = cfg.id;

    if (cfg.component === "Worldmap2d") {
      host.setAttribute("swa", "Worldmap2d");
    } else {
      const clauses = [
        "storage=smartmonitoring",
        "includes=" + cfg.includes,
        "size=" + cfg.size,
        "order=" + cfg.order
      ];
      if (cfg.filter) {
        clauses.push("filter=" + encodeURIComponent(cfg.filter));
      }
      host.setAttribute("swa", cfg.component + " FROM " + baseUrl + cfg.collection + " WHERE " + clauses.join(" AND "));
    }

    mount.appendChild(host);

    // Bildladefehler oder erfolgreiche Bildwechsel bei Collage abfangen
    let imageFailed = false;
    host.addEventListener("error", event => {
      if (!event.target.matches || !event.target.matches(".swac_collage_mainimg")) {
        return;
      }
      imageFailed = true;
      statusEl.textContent = "Bilddatei nicht erreichbar. Bitte Verbindung prüfen oder ein anderes Bild wählen.";
      setBadge("Bild nicht erreichbar");
    }, true);

    host.addEventListener("load", event => {
      if (!event.target.matches || !event.target.matches(".swac_collage_mainimg")) {
        return;
      }
      imageFailed = false;
      setBadge("Aktiv");
      const caption = host.querySelector(".swac_collage_caption");
      statusEl.textContent = "Wolkenbild geladen · " + (caption ? caption.textContent : cfg.collection);
    }, true);

    statusEl.textContent = "Daten werden geladen …";
    await window.swac.detectRequestors(mount);

    const comp = host.swac_comp;

    if (cfg.component === "Worldmap2d") {
      if (!comp || !comp.viewer) {
        throw new Error("Worldmap2d konnte nicht initialisiert werden.");
      }
      drawRaster(comp, cfg, raster);
      setBadge("Aktiv");
      statusEl.textContent = "Datenzeit: " + new Date(first.ts).toLocaleString("de-DE")
        + (raster.missing ? " · " + raster.missing + " ungültige IR_108-Werte grau dargestellt" : "");
    } else if (cfg.component === "Collage") {
      if (!comp || !comp.images || comp.images.length === 0) {
        throw new Error("Collage hat keine Bilder geladen.");
      }
      // Kurzer Delay, damit SWAC das erste Bild sauber neu zeichnet
      await new Promise(resolve => setTimeout(resolve, 0));
      await comp.redraw();
      if (!imageFailed) {
        setBadge("Aktiv");
        const firstDate = new Date(comp.images[0].ts).toLocaleString("de-DE");
        const lastDate = new Date(comp.images[comp.images.length - 1].ts).toLocaleString("de-DE");
        statusEl.textContent = "Geladen. Datenzeit: " + firstDate + " · " + lastDate;
      }
    } else if (cfg.component === "Charts") {
      const chart = getIrradianceChart();
      if (!chart) {
        throw new Error("Linechart konnte nicht initialisiert werden.");
      }
      styleChart(chart);
      document.getElementById("helios_irradiance_legend").hidden = false;
      setBadge("Aktiv");
      statusEl.textContent = "Timeline bewegen, um die rote Zeitmarkierung zu setzen. Datenzeit: "
        + new Date(first.ts).toLocaleString("de-DE");
    } else if (cfg.component === "Mediapreview") {
      if (!getMediapreview()) {
        throw new Error("Mediapreview konnte nicht initialisiert werden.");
      }
      const hint = "Bild anklicken, um es groß zu öffnen und abzuspielen.";
      host.addEventListener("error", event => {
        if (event.target.matches && event.target.matches(".swac_mediapreview_mediaarea img")) {
          statusEl.textContent = "Mindestens eine Bilddatei ist nicht erreichbar. Bitte Verbindung prüfen.";
          setBadge("Bild nicht erreichbar");
        }
      }, true);
      document.addEventListener("swac_" + cfg.id + "_mediapreview_page", () => {
        statusEl.textContent = hint;
        setBadge("Aktiv");
      });
      setBadge("Aktiv");
      statusEl.textContent = hint;
    }

    requestAnimationFrame(resizeViews);
  } catch (error) {
    setBadge("Nicht verfügbar");
    statusEl.textContent = error.message;
  }
}

// Initiale Ansicht anhand des URL-Hashs setzen
window.addEventListener("hashchange", () => showPage(getPageFromHash(), false));
const startPage = getPageFromHash();
showPage(pages[startPage] ? startPage : "dashboard", false);

// Nach dem Start von SWAC die aktivierten Ansichten laden
document.addEventListener("swac_components_complete", async () => {
  swacReady = true;
  for (const cfg of viewConfigs) {
    if (!cfg.loadOnOpen || cfg.page === getPageFromHash()) {
      await loadView(cfg);
    }
  }
}, { once: true });
