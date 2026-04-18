const state = {
  topics: [],
  ideas: [],
  query: "",
  topic: "",
  results: [],
  showSearchResults: false,
  medicines: [],
  medicineFilters: {
    drug: "",
    laboratory: "",
    coverage: "",
    copay: "",
  },
  locations: [],
  locationFilters: {
    kind: "all",
    province: "",
    locality: "",
    ugl: "",
  },
  showLocationsList: false,
  providers: [],
  showProvidersList: false,
  providerFilters: {
    service: "",
    province: "",
    locality: "",
    zone: "",
  },
  indicatorFilters: {
    dataset: "",
    category: "",
    age: "",
    zone: "",
    graph: "ages",
  },
  campaignFilters: {
    province: "",
    zone: "",
  },
};

const formatNumber = new Intl.NumberFormat("es-AR");
const FULL_RESULT_LIMIT = "100000";
const topicSelect = document.querySelector("#topicSelect");
const searchInput = document.querySelector("#searchInput");
const clearSearchBtn = document.querySelector("#clearSearchBtn");
const statusText = document.querySelector("#statusText");
const metrics = document.querySelector("#metrics");
const results = document.querySelector("#results");
const resultCount = document.querySelector("#resultCount");
const toggleResultsBtn = document.querySelector("#toggleResultsBtn");
const ingestBtn = document.querySelector("#ingestBtn");
const exportBtn = document.querySelector("#exportBtn");
const exportLocationsBtn = document.querySelector("#exportLocationsBtn");
const exportMedicinesBtn = document.querySelector("#exportMedicinesBtn");
const medicineSummary = document.querySelector("#medicineSummary");
const medicineCompare = document.querySelector("#medicineCompare");
const medicineRanking = document.querySelector("#medicineRanking");
const medicineCoverageChart = document.querySelector("#medicineCoverageChart");
const drugFilter = document.querySelector("#drugFilter");
const laboratoryFilter = document.querySelector("#laboratoryFilter");
const coverageFilter = document.querySelector("#coverageFilter");
const copayFilter = document.querySelector("#copayFilter");
const clearMedicineBtn = document.querySelector("#clearMedicineBtn");
const locationSummary = document.querySelector("#locationSummary");
const locationsList = document.querySelector("#locationsList");
const locationsMap = document.querySelector("#locationsMap");
const mapLegend = document.querySelector("#mapLegend");
const toggleLocationsListBtn = document.querySelector("#toggleLocationsListBtn");
const locationKindFilter = document.querySelector("#locationKindFilter");
const locationProvinceFilter = document.querySelector("#locationProvinceFilter");
const locationLocalityFilter = document.querySelector("#locationLocalityFilter");
const locationUglFilter = document.querySelector("#locationUglFilter");
const clearLocationsBtn = document.querySelector("#clearLocationsBtn");
const providerSummary = document.querySelector("#providerSummary");
const providersList = document.querySelector("#providersList");
const providersMap = document.querySelector("#providersMap");
const providerMapLegend = document.querySelector("#providerMapLegend");
const toggleProvidersListBtn = document.querySelector("#toggleProvidersListBtn");
const providerServiceFilter = document.querySelector("#providerServiceFilter");
const providerProvinceFilter = document.querySelector("#providerProvinceFilter");
const providerLocalityFilter = document.querySelector("#providerLocalityFilter");
const providerZoneFilter = document.querySelector("#providerZoneFilter");
const clearProvidersBtn = document.querySelector("#clearProvidersBtn");
const indicatorCards = document.querySelector("#indicatorCards");
const indicatorBars = document.querySelector("#indicatorBars");
const indicatorCategoryBars = document.querySelector("#indicatorCategoryBars");
const indicatorChartTitle = document.querySelector("#indicatorChartTitle");
const indicatorDatasetFilter = document.querySelector("#indicatorDatasetFilter");
const indicatorCategoryFilter = document.querySelector("#indicatorCategoryFilter");
const indicatorAgeFilter = document.querySelector("#indicatorAgeFilter");
const indicatorZoneFilter = document.querySelector("#indicatorZoneFilter");
const indicatorGraphFilter = document.querySelector("#indicatorGraphFilter");
const clearIndicatorsBtn = document.querySelector("#clearIndicatorsBtn");
const campaignCards = document.querySelector("#campaignCards");
const campaignPointBars = document.querySelector("#campaignPointBars");
const campaignYearBars = document.querySelector("#campaignYearBars");
const campaignMap = document.querySelector("#campaignMap");
const campaignMapLegend = document.querySelector("#campaignMapLegend");
const campaignProvinceFilter = document.querySelector("#campaignProvinceFilter");
const campaignZoneFilter = document.querySelector("#campaignZoneFilter");
const clearCampaignsBtn = document.querySelector("#clearCampaignsBtn");
let argentinaGeojson = null;
const leafletMaps = new Map();

const provinceCenters = {
  "BUENOS AIRES": [-36.7, -60.6],
  "AZUL": [-36.78, -59.86],
  "BAHIA BLANCA": [-38.72, -62.27],
  "CAPITAL FEDERAL": [-34.61, -58.38],
  "CDAD. BUENOS AIRES": [-34.61, -58.38],
  "CABA": [-34.61, -58.38],
  "CATAMARCA": [-28.47, -65.78],
  "CHACO": [-26.39, -60.77],
  "CHUBUT": [-43.3, -68.95],
  "CORDOBA": [-31.42, -64.18],
  "CORRIENTES": [-28.83, -57.8],
  "ENTRE RIOS": [-32.06, -59.2],
  "CONCORDIA": [-31.39, -58.02],
  "FORMOSA": [-24.89, -59.93],
  "JUJUY": [-23.32, -65.76],
  "LA PAMPA": [-37.13, -65.45],
  "LA RIOJA": [-29.41, -66.86],
  "MENDOZA": [-34.63, -68.58],
  "MISIONES": [-26.88, -54.65],
  "MORON": [-34.65, -58.62],
  "NEUQUEN": [-38.95, -70.07],
  "PARANA": [-31.74, -60.52],
  "QUILMES": [-34.72, -58.26],
  "RIO NEGRO": [-40.81, -67.91],
  "RIO CUARTO": [-33.13, -64.35],
  "ROSARIO": [-32.95, -60.64],
  "SALTA": [-24.79, -65.41],
  "SAN JUAN": [-30.87, -68.89],
  "SAN JUSTO": [-34.68, -58.56],
  "SAN LUIS": [-33.3, -66.34],
  "SAN MARTIN": [-34.57, -58.54],
  "SANTA CRUZ": [-48.36, -69.96],
  "SANTA FE": [-31.62, -60.7],
  "SANTIAGO DEL ESTERO": [-27.78, -64.26],
  "TIERRA DEL FUEGO": [-54.8, -67.7],
  "TUCUMAN": [-26.82, -65.22],
};

async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    throw new Error(`Error ${response.status}`);
  }
  return response.json();
}

async function safeApi(path, fallback) {
  try {
    return await api(path);
  } catch (error) {
    console.error(`No se pudo cargar ${path}`, error);
    return fallback;
  }
}

function debounce(fn, wait = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function setStatus(message) {
  if (statusText) statusText.textContent = message;
}

function renderTopics() {
  metrics.innerHTML = "";
  const template = document.querySelector("#metricTemplate");

  state.topics.forEach((topic) => {
    const node = template.content.cloneNode(true);
    const button = node.querySelector(".metric");
    node.querySelector(".metric-topic").textContent = topic.title;
    node.querySelector(".metric-records").textContent = formatNumber.format(topic.records);
    node.querySelector(".metric-detail").textContent = topic.description;
    metrics.append(node);
  });
}

function renderIdeas() {
}

function canonicalFields(item) {
  const canonical = item.normalized?._canonical || {};
  const picked = [
    ["Nombre", canonical.name],
    ["Droga", canonical.drug],
    ["Laboratorio", canonical.laboratory],
    ["Presentacion", canonical.presentation],
    ["Precio", canonical.price],
    ["Cobertura", canonical.coverage],
    ["Provincia", canonical.province],
    ["Localidad", canonical.locality],
    ["Direccion", canonical.address],
    ["UGL", canonical.ugl],
  ].filter(([, value]) => value !== undefined && value !== null && String(value) !== "");

  if (picked.length >= 3) return picked.slice(0, 8);

  return Object.entries(item.normalized || {})
    .filter(([key, value]) => key !== "_canonical" && value !== undefined && value !== null && String(value) !== "")
    .slice(0, 8)
    .map(([key, value]) => [key.replaceAll("_", " "), value]);
}

function renderResults(items) {
  if (!results || !resultCount || !toggleResultsBtn) return;
  state.results = items;
  results.innerHTML = "";
  resultCount.textContent = `${formatNumber.format(items.length)} registros`;
  toggleResultsBtn.textContent = state.showSearchResults
    ? "Ocultar resultados"
    : `Mostrar resultados (${formatNumber.format(items.length)})`;
  results.hidden = !state.showSearchResults;
  if (!state.showSearchResults) return;
  if (!items.length) {
    results.innerHTML = '<div class="empty">No hay registros para esta busqueda. Actualiza datos o proba con otro termino.</div>';
    return;
  }

  const template = document.querySelector("#resultTemplate");
  items.forEach((item) => {
    const node = template.content.cloneNode(true);
    node.querySelector(".result-topic").textContent = displayTopic(item.topic);
    node.querySelector(".result-resource").textContent = item.resource_name;
    node.querySelector(".result-title").textContent = item.dataset_title;
    const fields = node.querySelector(".result-fields");
    canonicalFields(item).forEach(([label, value]) => {
      const wrap = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      wrap.append(dt, dd);
      fields.append(wrap);
    });
    results.append(node);
  });
}

async function runSearch() {
  const params = new URLSearchParams({ limit: "40" });
  if (state.query) params.set("q", state.query);
  if (state.topic) params.set("topic", state.topic);
  state.showSearchResults = false;
  setStatus("Buscando en PostgreSQL...");
  try {
    const payload = await api(`/api/search?${params}`);
    renderResults(payload.items);
    setStatus(payload.items.length ? "Resultados listos." : "Sin coincidencias por ahora.");
  } catch (error) {
    setStatus("No se pudo consultar la API local.");
  }
}

async function clearSearch() {
  state.query = "";
  state.topic = "";
  state.showSearchResults = false;
  if (searchInput) searchInput.value = "";
  if (topicSelect) topicSelect.value = "";
  renderResults([]);
  setStatus("Consulta limpia.");
  await Promise.all([refreshMedicines(), refreshModules()]);
}

async function clearMedicineQuery() {
  resetMedicineFilters();
  medicineCompare.innerHTML = "";
  await refreshMedicines();
}

function resetMedicineFilters() {
  state.medicineFilters = { drug: "", laboratory: "", coverage: "", copay: "" };
  drugFilter.value = "";
  laboratoryFilter.value = "";
  coverageFilter.value = "";
  copayFilter.value = "";
}

async function clearLocationQuery() {
  state.locationFilters = { kind: "all", province: "", locality: "", ugl: "" };
  state.showLocationsList = false;
  locationKindFilter.value = "all";
  locationProvinceFilter.value = "";
  locationLocalityFilter.value = "";
  locationUglFilter.value = "";
  await refreshModules();
}

async function clearProviderQuery() {
  state.providerFilters = { service: "", province: "", locality: "", zone: "" };
  state.showProvidersList = false;
  providerServiceFilter.value = "";
  providerProvinceFilter.value = "";
  providerLocalityFilter.value = "";
  providerZoneFilter.value = "";
  await refreshModules();
}

async function clearIndicatorQuery() {
  state.indicatorFilters = { dataset: "", category: "", age: "", zone: "", graph: "ages" };
  indicatorDatasetFilter.value = "";
  indicatorCategoryFilter.value = "";
  indicatorAgeFilter.value = "";
  indicatorZoneFilter.value = "";
  indicatorGraphFilter.value = "ages";
  await refreshModules();
}

async function clearCampaignQuery() {
  state.campaignFilters = { province: "", zone: "" };
  campaignProvinceFilter.value = "";
  campaignZoneFilter.value = "";
  await refreshModules();
}

async function refreshModules() {
  const locationParams = new URLSearchParams();
  if (state.query) locationParams.set("q", state.query);
  if (state.locationFilters.kind) locationParams.set("kind", state.locationFilters.kind);
  if (state.locationFilters.province) locationParams.set("province", state.locationFilters.province);
  if (state.locationFilters.locality) locationParams.set("locality", state.locationFilters.locality);
  if (state.locationFilters.ugl) locationParams.set("ugl", state.locationFilters.ugl);
  locationParams.set("limit", FULL_RESULT_LIMIT);
  const providerParams = new URLSearchParams();
  if (state.query) providerParams.set("q", state.query);
  if (state.providerFilters.service) providerParams.set("service", state.providerFilters.service);
  if (state.providerFilters.province) providerParams.set("province", state.providerFilters.province);
  if (state.providerFilters.locality) providerParams.set("locality", state.providerFilters.locality);
  if (state.providerFilters.zone) providerParams.set("zone", state.providerFilters.zone);
  providerParams.set("limit", FULL_RESULT_LIMIT);
  const indicatorParams = new URLSearchParams();
  if (state.query) indicatorParams.set("q", state.query);
  if (state.indicatorFilters.dataset) indicatorParams.set("dataset", state.indicatorFilters.dataset);
  if (state.indicatorFilters.category) indicatorParams.set("category", state.indicatorFilters.category);
  if (state.indicatorFilters.age) indicatorParams.set("age", state.indicatorFilters.age);
  if (state.indicatorFilters.zone) indicatorParams.set("zone", state.indicatorFilters.zone);
  if (state.indicatorFilters.graph) indicatorParams.set("graph", state.indicatorFilters.graph);
  const campaignParams = new URLSearchParams();
  if (state.campaignFilters.province) campaignParams.set("province", state.campaignFilters.province);
  if (state.campaignFilters.zone) campaignParams.set("zone", state.campaignFilters.zone);
  campaignParams.set("limit", FULL_RESULT_LIMIT);
  const emptyLocations = { items: [], summary: { total: 0, pharmacies: 0, vaccination_points: 0, provinces: 0, geocoded: 0 }, by_province: [], filters: { province: [], locality: [], ugl: [] } };
  const emptyProviders = { items: [], summary: { providers: 0, services: 0, zones: 0, with_address: 0 }, by_province: [], filters: { service: [], province: [], locality: [], zone: [] } };
  const emptyIndicators = { cards: [], zones: [], segments: [], datasets: [], ages: [], filters: { dataset: [], category: [], age: [], zone: [] } };
  const emptyCampaigns = { points: [], points_by_province: [], points_by_zone: [], vaccines_by_year: [], totals: { vaccination_points: 0, zones: 0, provinces: 0, doses: 0 }, filters: { province: [], locality: [], zone: [] } };
  const [locations, providers, indicators, campaigns] = await Promise.all([
    safeApi(`/api/apps/locations?${locationParams}`, emptyLocations),
    safeApi(`/api/apps/providers?${providerParams}`, emptyProviders),
    safeApi(`/api/apps/indicators?${indicatorParams}`, emptyIndicators),
    safeApi(`/api/apps/campaigns?${campaignParams}`, emptyCampaigns),
  ]);
  state.locations = locations.items;
  state.providers = providers.items;
  renderMiniMetrics(locationSummary, [
    ["Efectores", locations.summary.total],
    ["Farmacias", locations.summary.pharmacies],
    ["Vacunatorios", locations.summary.vaccination_points],
    ["Provincias", locations.summary.provinces],
    ["Con coordenadas", locations.summary.geocoded],
  ]);
  renderLocationFilterOptions(locations.filters);
  if (renderLeafletPointMap(locationsMap, mapLegend, locations.items, {
    title: state.locationFilters.province || "Efectores georreferenciados",
    empty: "No hay efectores para mapear con este filtro.",
    type: "locations",
    maxMarkers: 2500,
  })) {
    // Leaflet map rendered.
  } else if (state.locationFilters.province) {
    await renderLocationProvinceMap(locations.items, state.locationFilters.province);
  } else {
    await renderProvinceMap(locationsMap, mapLegend, locations.by_province, {
      title: "Efectores por provincia",
      empty: "No hay efectores para mapear con este filtro.",
      lowLabel: "Menos efectores",
      highLabel: "Mas efectores",
    });
  }
  renderLocationsList(locations.items);

  renderMiniMetrics(providerSummary, [
    ["Registros", providers.summary.providers],
    ["Servicios", providers.summary.services],
    ["Zonas", providers.summary.zones],
    ["Con direccion", providers.summary.with_address],
  ]);
  renderProviderFilterOptions(providers.filters);
  if (!renderLeafletPointMap(providersMap, providerMapLegend, providers.items, {
    title: "Prestadores georreferenciados",
    empty: "No hay prestadores para mapear con este filtro.",
    type: "providers",
    maxMarkers: 1200,
  })) renderProvinceMap(providersMap, providerMapLegend, providers.by_province, {
    title: "Prestadores por provincia",
    empty: "No hay prestadores para mapear con este filtro.",
    lowLabel: "Menos prestadores",
    highLabel: "Mas prestadores",
  });
  renderProvidersList(providers.items);

  renderMiniMetrics(indicatorCards, indicators.cards.slice(0, 4).map((card) => [card.title, card.value]));
  renderIndicatorFilterOptions(indicators.filters);
  renderIndicatorCharts(indicators);

  renderMiniMetrics(campaignCards, [
    ["Puntos", campaigns.totals.vaccination_points],
    ["Zonas", campaigns.totals.zones],
    ["Provincias", campaigns.totals.provinces],
    ["Dosis", campaigns.totals.doses],
  ]);
  renderCampaignFilterOptions(campaigns.filters);
  if (!renderLeafletPointMap(campaignMap, campaignMapLegend, campaigns.points, {
    title: "Puntos de vacunacion georreferenciados",
    empty: "No hay puntos de vacunacion para mapear con este filtro.",
    type: "campaigns",
    maxMarkers: 1500,
  })) renderProvinceMap(campaignMap, campaignMapLegend, campaigns.points_by_province, {
    title: "Puntos de vacunacion por provincia",
    empty: "No hay puntos de vacunacion para mapear con este filtro.",
    lowLabel: "Menos puntos",
    highLabel: "Mas puntos",
  });
  renderBars(campaignPointBars, campaigns.points_by_zone.length ? campaigns.points_by_zone : campaigns.points_by_province);
  renderBars(campaignYearBars, campaigns.vaccines_by_year);
}

async function refreshMedicines() {
  const params = new URLSearchParams();
  if (state.query) params.set("q", state.query);
  if (state.medicineFilters.drug) params.set("drug", state.medicineFilters.drug);
  if (state.medicineFilters.laboratory) params.set("laboratory", state.medicineFilters.laboratory);
  if (state.medicineFilters.coverage) params.set("coverage", state.medicineFilters.coverage);
  if (state.medicineFilters.copay) params.set("copay", state.medicineFilters.copay);
  params.set("limit", FULL_RESULT_LIMIT);
  const medicines = await api(`/api/apps/medicines?${params}`);
  state.medicines = medicines.items;
  renderMiniMetrics(medicineSummary, [
    ["Drogas", medicines.summary.drugs],
    ["Laboratorios", medicines.summary.laboratories],
    ["Copago minimo", medicines.summary.min_copay ?? 0],
  ]);
  renderMedicineFilterOptions(medicines.filters);
  renderMedicineCompare(medicines.comparison);
  renderRanking(medicineRanking, medicines.ranking);
  renderConsumedCoverageChart(medicineCoverageChart, medicines.ranking, medicines.items);
}

async function refresh() {
  try {
    const [topics, ideasPayload, health] = await Promise.all([
      api("/api/topics"),
      api("/api/ideas"),
      api("/api/health"),
    ]);
    const ideasByTopic = new Map(ideasPayload.map((idea) => [idea.topic, idea]));
    state.topics = topics.map((topic) => ({ ...topic, ...(ideasByTopic.get(topic.topic) || {}) }));
    state.ideas = ideasPayload;
    renderTopics();
    renderIdeas();
    setStatus(health.ingest_running ? "Ingesta en curso. Los resultados se actualizan al finalizar." : "Datos locales disponibles.");
    await Promise.all([refreshMedicines(), refreshModules()]);
  } catch (error) {
    setStatus("Levanta la app local para iniciar la consulta.");
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

if (searchInput) {
  searchInput.addEventListener(
    "input",
    debounce((event) => {
      state.query = event.target.value.trim();
      resetMedicineFilters();
      runSearch();
      refreshMedicines();
      refreshModules();
    })
  );
}

if (topicSelect) {
  topicSelect.addEventListener("change", (event) => {
    state.topic = event.target.value;
    runSearch();
  });
}

if (toggleResultsBtn) {
  toggleResultsBtn.addEventListener("click", () => {
    state.showSearchResults = !state.showSearchResults;
    renderResults(state.results);
  });
}

if (clearSearchBtn) {
  clearSearchBtn.addEventListener("click", () => {
    clearSearch();
  });
}

ingestBtn.addEventListener("click", async () => {
  ingestBtn.disabled = true;
  setStatus("Iniciando descarga oficial...");
  try {
    await api("/api/ingest", { method: "POST" });
    setStatus("Ingesta iniciada. Esto puede tardar unos minutos.");
    setTimeout(refresh, 4000);
  } catch (error) {
    setStatus("No se pudo iniciar la ingesta.");
  } finally {
    ingestBtn.disabled = false;
  }
});

if (exportBtn) exportBtn.addEventListener("click", () => {
  if (!state.results.length) return;
  const rows = state.results.map((item) => ({
    aplicacion: displayTopic(item.topic),
    dataset: item.dataset_title,
    recurso: item.resource_name,
    ...flattenResult(item.normalized || {}),
  }));
  const headers = Array.from(rows.reduce((set, row) => {
    Object.keys(row).forEach((key) => set.add(key));
    return set;
  }, new Set()));
  const csv = [
    headers.join(","),
    ...rows.map((row) => headers.map((key) => csvCell(row[key])).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "pami-consulta.csv";
  anchor.click();
  URL.revokeObjectURL(url);
});

exportLocationsBtn.addEventListener("click", () => {
  exportRows(
    "pami-efectores-operativo.csv",
    state.locations.map((item) => ({
      tipo: item.kind,
      nombre: item.name,
      provincia: item.province,
      localidad: item.locality,
      direccion: item.address,
      telefono: item.phone,
      ugl: item.ugl,
      latitud: item.latitude,
      longitud: item.longitude,
      coordenada_csv: item.has_coordinates ? "si" : "no",
      fuente: item.source,
    }))
  );
});

exportMedicinesBtn.addEventListener("click", () => {
  exportRows(
    "pami-medicamentos-cobertura-copago.csv",
    state.medicines.map((item) => ({
      droga: item.drug,
      marca: item.brand,
      laboratorio: item.laboratory,
      presentacion: item.presentation,
      cobertura: item.coverage,
      copago: item.copay,
      pvp: item.pvp,
      fuente: item.source,
    }))
  );
});

drugFilter.addEventListener("change", () => {
  state.medicineFilters.drug = drugFilter.value;
  refreshMedicines();
});

laboratoryFilter.addEventListener("change", () => {
  state.medicineFilters.laboratory = laboratoryFilter.value;
  refreshMedicines();
});

coverageFilter.addEventListener("change", () => {
  state.medicineFilters.coverage = coverageFilter.value;
  refreshMedicines();
});

copayFilter.addEventListener("change", () => {
  state.medicineFilters.copay = copayFilter.value;
  refreshMedicines();
});

clearMedicineBtn.addEventListener("click", () => {
  clearMedicineQuery();
});

locationKindFilter.addEventListener("change", () => {
  state.locationFilters.kind = locationKindFilter.value;
  state.showLocationsList = false;
  refreshModules();
});

locationProvinceFilter.addEventListener("change", () => {
  state.locationFilters.province = locationProvinceFilter.value;
  state.locationFilters.locality = "";
  state.locationFilters.ugl = "";
  state.showLocationsList = false;
  refreshModules();
});

locationLocalityFilter.addEventListener("change", () => {
  state.locationFilters.locality = locationLocalityFilter.value;
  state.showLocationsList = false;
  refreshModules();
});

locationUglFilter.addEventListener("change", () => {
  state.locationFilters.ugl = locationUglFilter.value;
  state.showLocationsList = false;
  refreshModules();
});

clearLocationsBtn.addEventListener("click", () => {
  clearLocationQuery();
});

toggleLocationsListBtn.addEventListener("click", () => {
  state.showLocationsList = !state.showLocationsList;
  renderLocationsList(state.locations);
});

providerServiceFilter.addEventListener("change", () => {
  state.providerFilters.service = providerServiceFilter.value;
  state.showProvidersList = false;
  refreshModules();
});

providerProvinceFilter.addEventListener("change", () => {
  state.providerFilters.province = providerProvinceFilter.value;
  state.providerFilters.locality = "";
  state.providerFilters.zone = "";
  state.showProvidersList = false;
  refreshModules();
});

providerLocalityFilter.addEventListener("change", () => {
  state.providerFilters.locality = providerLocalityFilter.value;
  state.showProvidersList = false;
  refreshModules();
});

providerZoneFilter.addEventListener("change", () => {
  state.providerFilters.zone = providerZoneFilter.value;
  state.showProvidersList = false;
  refreshModules();
});

clearProvidersBtn.addEventListener("click", () => {
  clearProviderQuery();
});

toggleProvidersListBtn.addEventListener("click", () => {
  state.showProvidersList = !state.showProvidersList;
  renderProvidersList(state.providers);
});

indicatorDatasetFilter.addEventListener("change", () => {
  state.indicatorFilters.dataset = indicatorDatasetFilter.value;
  state.indicatorFilters.category = "";
  state.indicatorFilters.age = "";
  state.indicatorFilters.zone = "";
  refreshModules();
});

indicatorCategoryFilter.addEventListener("change", () => {
  state.indicatorFilters.category = indicatorCategoryFilter.value;
  refreshModules();
});

indicatorAgeFilter.addEventListener("change", () => {
  state.indicatorFilters.age = indicatorAgeFilter.value;
  refreshModules();
});

indicatorZoneFilter.addEventListener("change", () => {
  state.indicatorFilters.zone = indicatorZoneFilter.value;
  refreshModules();
});

indicatorGraphFilter.addEventListener("change", () => {
  state.indicatorFilters.graph = indicatorGraphFilter.value;
  refreshModules();
});

clearIndicatorsBtn.addEventListener("click", () => {
  clearIndicatorQuery();
});

campaignProvinceFilter.addEventListener("change", () => {
  state.campaignFilters.province = campaignProvinceFilter.value;
  state.campaignFilters.zone = "";
  refreshModules();
});

campaignZoneFilter.addEventListener("change", () => {
  state.campaignFilters.zone = campaignZoneFilter.value;
  refreshModules();
});

clearCampaignsBtn.addEventListener("click", () => {
  clearCampaignQuery();
});

function renderMiniMetrics(target, metrics) {
  target.innerHTML = "";
  metrics.forEach(([label, value]) => {
    const item = document.createElement("div");
    item.className = "mini-metric";
    item.innerHTML = `<strong>${formatNumber.format(Number(value) || 0)}</strong><span>${escapeHtml(label)}</span>`;
    target.append(item);
  });
}

function renderMedicineFilterOptions(filters) {
  updateSelectOptions(drugFilter, filters.drug || [], "Todas las drogas", state.medicineFilters.drug);
  updateSelectOptions(laboratoryFilter, filters.laboratory || [], "Todos los laboratorios", state.medicineFilters.laboratory);
  updateSelectOptions(coverageFilter, filters.coverage || [], "Todas las coberturas", state.medicineFilters.coverage);
  updateSelectOptions(
    copayFilter,
    (filters.copay || []).map((item) => ({ value: item.value, label: item.label })),
    "Todos los copagos",
    state.medicineFilters.copay
  );
}

function renderLocationFilterOptions(filters) {
  updateSelectOptions(locationProvinceFilter, filters.province || [], "Todas las provincias", state.locationFilters.province);
  updateSelectOptions(locationLocalityFilter, filters.locality || [], "Todas las localidades", state.locationFilters.locality);
  updateSelectOptions(locationUglFilter, filters.ugl || [], "Todas las UGL", state.locationFilters.ugl);
}

function renderProviderFilterOptions(filters) {
  updateSelectOptions(providerServiceFilter, filters.service || [], "Filtrar por servicio", state.providerFilters.service);
  updateSelectOptions(providerProvinceFilter, filters.province || [], "Todas las provincias", state.providerFilters.province);
  updateSelectOptions(providerLocalityFilter, filters.locality || [], "Todas las localidades", state.providerFilters.locality);
  updateSelectOptions(providerZoneFilter, filters.zone || [], "Todas las zonas", state.providerFilters.zone);
}

function renderIndicatorFilterOptions(filters) {
  updateSelectOptions(indicatorDatasetFilter, filters.dataset || [], "Todos los conjuntos", state.indicatorFilters.dataset);
  updateSelectOptions(indicatorCategoryFilter, filters.category || [], "Comparar categorias", state.indicatorFilters.category);
  updateSelectOptions(indicatorAgeFilter, filters.age || [], "Todas las edades", state.indicatorFilters.age);
  updateSelectOptions(indicatorZoneFilter, filters.zone || [], "Todas las zonas", state.indicatorFilters.zone);
  indicatorGraphFilter.value = state.indicatorFilters.graph;
}

function renderCampaignFilterOptions(filters) {
  updateSelectOptions(campaignProvinceFilter, filters.province || [], "Todas las provincias", state.campaignFilters.province);
  updateSelectOptions(campaignZoneFilter, filters.zone || [], "Todas las zonas", state.campaignFilters.zone);
}

function updateSelectOptions(select, options, placeholder, selected) {
  const normalized = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option
  );
  select.innerHTML = "";
  const first = document.createElement("option");
  first.value = "";
  first.textContent = placeholder;
  select.append(first);
  normalized.forEach((option) => {
    if (!option.value) return;
    const node = document.createElement("option");
    node.value = option.value;
    node.textContent = option.label;
    select.append(node);
  });
  select.value = selected;
}

function renderMedicineCompare(comparison) {
  medicineCompare.innerHTML = "";
  if (!state.medicineFilters.drug) {
    medicineCompare.hidden = true;
    return;
  }
  medicineCompare.hidden = false;
  if (!comparison) {
    medicineCompare.innerHTML = '<div class="empty compact-empty">No hay opciones para esos filtros.</div>';
    return;
  }
  const cheapest = comparison.cheapest || {};
  const rows = (comparison.alternatives || []).slice(0, 8).map((item) => `
    <tr>
      <td>${escapeHtml(item.brand || "")}</td>
      <td>${escapeHtml(item.laboratory || "")}</td>
      <td>${escapeHtml(item.presentation || "")}</td>
      <td>${escapeHtml(item.coverage || "")}</td>
      <td>${escapeHtml(item.copay || "")}</td>
    </tr>
  `).join("");
  medicineCompare.innerHTML = `
    <div class="compare-head">
      <div>
        <p class="module-kicker">Comparador por droga base</p>
        <h3>${escapeHtml(comparison.drug)}</h3>
      </div>
      <div class="compare-best">
        <span>Mejor copago</span>
        <strong>${escapeHtml(cheapest.copay || "Sin dato")}</strong>
      </div>
    </div>
    <div class="compare-stats">
      <span>${formatNumber.format(comparison.alternatives.length)} opciones</span>
      <span>${formatNumber.format(comparison.laboratories.length)} laboratorios</span>
      <span>${formatNumber.format(comparison.presentations)} presentaciones</span>
      <span>Ahorro posible: ${comparison.possible_savings == null ? "Sin dato" : `$ ${formatNumber.format(comparison.possible_savings)}`}</span>
    </div>
    <div class="drug-chips">
      ${(comparison.top_drugs || []).slice(0, 8).map((drug) => `<button type="button" data-drug="${escapeHtml(drug.drug)}">${escapeHtml(drug.drug)} <small>${drug.alternatives}</small></button>`).join("")}
    </div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Marca</th><th>Laboratorio</th><th>Presentacion</th><th>Cobertura</th><th>Copago</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;
  medicineCompare.querySelectorAll(".drug-chips button").forEach((button) => {
    button.addEventListener("click", () => {
      state.medicineFilters.drug = button.dataset.drug;
      drugFilter.value = state.medicineFilters.drug;
      refreshMedicines();
    });
  });
}

async function loadArgentinaGeojson() {
  if (!argentinaGeojson) {
    argentinaGeojson = await api("/assets/argentina-provinces.geojson");
  }
  return argentinaGeojson;
}

function renderLeafletPointMap(target, legend, items, options = {}) {
  if (!window.L) return false;
  clearLeafletMap(target);
  target.innerHTML = "";
  if (!items.length) {
    target.innerHTML = `<div class="empty compact-empty">${escapeHtml(options.empty || "No hay puntos para mapear.")}</div>`;
    legend.innerHTML = "";
    return true;
  }

  const map = L.map(target, {
    zoomControl: true,
    scrollWheelZoom: true,
  });
  leafletMaps.set(target.id, map);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap",
  }).addTo(map);

  const points = items
    .map((item, index) => ({ item, coord: itemLatLon(item, index) }))
    .filter((entry) => entry.coord)
    .slice(0, options.maxMarkers || 1500);
  const bounds = [];
  points.forEach(({ item, coord }) => {
    const color = markerColor(item, options.type);
    const marker = L.circleMarker(coord, {
      radius: item.has_coordinates ? 6 : 4.5,
      color: "#ffffff",
      weight: 1,
      fillColor: color,
      fillOpacity: item.has_coordinates ? 0.9 : 0.58,
    }).addTo(map);
    marker.bindPopup(pointPopup(item));
    bounds.push(coord);
  });

  if (bounds.length) {
    map.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
  } else {
    map.setView([-38.4, -63.6], 4);
  }

  const exactCount = items.filter((item) => item.has_coordinates).length;
  const approxCount = items.length - exactCount;
  const groupLabel = options.type === "providers" ? "Servicios" : options.type === "campaigns" ? "Zonas" : "Localidades";
  const groupCounts = items.reduce((acc, item) => {
    const label = options.type === "providers"
      ? item.service || "Sin servicio"
      : item.locality || item.zone || item.province || "Sin zona";
    acc[label] = (acc[label] || 0) + 1;
    return acc;
  }, {});
  legend.innerHTML = `
    <strong>${escapeHtml(options.title || "Mapa operativo")}</strong>
    <div><i class="legend-dot pharmacy"></i><span>Puntos mostrados</span><strong>${formatNumber.format(points.length)}</strong></div>
    <div><i class="legend-dot provider-address"></i><span>Coordenada CSV</span><strong>${formatNumber.format(exactCount)}</strong></div>
    <div><i class="legend-dot estimated"></i><span>Referencia territorial</span><strong>${formatNumber.format(approxCount)}</strong></div>
    <div class="map-tooltip"><strong>Mapa interactivo</strong>Usa coordenadas del CSV cuando existen. Si faltan, ubica el punto por localidad o provincia como referencia operativa.</div>
    <div class="legend-ranking"><strong>${escapeHtml(groupLabel)}</strong>${Object.entries(groupCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => `<p><span>${escapeHtml(label)}</span><strong>${formatNumber.format(value)}</strong></p>`).join("")}</div>
  `;
  setTimeout(() => map.invalidateSize(), 0);
  return true;
}

function clearLeafletMap(target) {
  const existing = leafletMaps.get(target.id);
  if (existing) {
    existing.remove();
    leafletMaps.delete(target.id);
  }
}

function itemLatLon(item, index) {
  const exactLat = item.latitude !== null && item.latitude !== undefined && item.latitude !== "" ? Number(item.latitude) : NaN;
  const exactLon = item.longitude !== null && item.longitude !== undefined && item.longitude !== "" ? Number(item.longitude) : NaN;
  if (Number.isFinite(exactLat) && Number.isFinite(exactLon)) {
    return [exactLat, exactLon];
  }
  const center = provinceCenters[normalizeProvince(item.locality || "")]
    || provinceCenters[normalizeProvince(item.zone || "")]
    || provinceCenters[normalizeProvince(item.province || "")];
  if (!center) return null;
  const jitter = jitterPair(`${item.kind || ""}-${item.service || ""}-${item.name || ""}-${item.address || ""}-${item.locality || ""}-${index}`);
  return [
    center[0] + jitter[0] * 0.22,
    center[1] + jitter[1] * 0.26,
  ];
}

function markerColor(item, type) {
  if (type === "providers") return item.address ? "#3b7f98" : "#c8922f";
  if (type === "campaigns") return "#d35f50";
  return item.kind === "Farmacia" ? "#126348" : "#d35f50";
}

function pointPopup(item) {
  const lines = [
    ["Nombre", item.name],
    ["Tipo", item.kind || item.service],
    ["Servicio", item.service],
    ["Direccion", item.address],
    ["Telefono", item.phone],
    ["Localidad", item.locality],
    ["Provincia", item.province],
    ["UGL", item.ugl],
    ["Fuente", item.resource],
    ["Referencia", item.has_coordinates ? "Coordenada CSV" : "Ubicacion aproximada"],
  ].filter(([, value]) => value);
  return `<div class="map-popup">${lines.map(([label, value]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`).join("")}</div>`;
}

async function renderProvinceMap(target, legend, valuesList, options = {}) {
  clearLeafletMap(target);
  const values = new Map((valuesList || []).map((item) => [provinceMapKey(item.label), Number(item.value) || 0]));
  if (!values.size) {
    target.innerHTML = `<div class="empty compact-empty">${escapeHtml(options.empty || "Sin datos provinciales para mapear.")}</div>`;
    legend.innerHTML = "";
    return;
  }

  try {
    const geojson = await loadArgentinaGeojson();
    const allCoordinates = geojson.features.flatMap((feature) => collectCoordinates(feature.geometry));
    const bounds = allCoordinates.reduce((acc, [lon, lat]) => ({
      minLon: Math.min(acc.minLon, lon),
      maxLon: Math.max(acc.maxLon, lon),
      minLat: Math.min(acc.minLat, lat),
      maxLat: Math.max(acc.maxLat, lat),
    }), { ...mapFocusBounds });
    const size = { width: 420, height: 760 };
    const numericValues = [...values.values()].filter((value) => Number.isFinite(value));
    const positiveValues = numericValues.filter((value) => value > 0);
    const colorMin = positiveValues.length ? quantile(positiveValues, 0.05) : 0;
    const colorMax = positiveValues.length ? quantile(positiveValues, 0.95) : 1;

    const paths = geojson.features.map((feature) => {
      const name = feature.properties?.nombre || feature.properties?.iso_nombre || "";
      const value = values.get(provinceMapKey(name)) || 0;
      const path = geometryToPath(feature.geometry, bounds, size);
      if (!path) return "";
      return `<path class="province-shape" d="${path}" fill="${colorForValue(value, colorMin, colorMax)}" data-name="${escapeHtml(name)}" data-value="${value}" />`;
    }).join("");

    target.innerHTML = `<svg viewBox="0 0 420 760" aria-hidden="true">${paths}</svg>`;
    const ranking = [...valuesList].sort((a, b) => (Number(b.value) || 0) - (Number(a.value) || 0)).slice(0, 8);
    legend.innerHTML = `
      <strong>${escapeHtml(options.title || "Mapa por provincia")}</strong>
      <div class="map-scale"><span>${escapeHtml(options.lowLabel || "Menos")}</span><i></i><span>${escapeHtml(options.highLabel || "Mas")}</span></div>
      <div class="map-tooltip">Pasá por una provincia para ver el valor.</div>
      <div class="legend-ranking">${ranking.map((item) => `<p><span>${escapeHtml(item.label)}</span><strong>${formatNumber.format(Number(item.value) || 0)}</strong></p>`).join("")}</div>
    `;

    const tooltip = legend.querySelector(".map-tooltip");
    target.querySelectorAll(".province-shape").forEach((shape) => {
      shape.addEventListener("mouseenter", () => {
        const name = shape.getAttribute("data-name") || "Provincia";
        const value = Number(shape.getAttribute("data-value") || 0);
        tooltip.innerHTML = `<strong>${escapeHtml(name)}</strong><br>Valor: ${formatNumber.format(value)}`;
      });
    });
  } catch (error) {
    console.error("No se pudo renderizar el mapa provincial", error);
    target.innerHTML = `<div class="empty compact-empty">${escapeHtml(options.empty || "No se pudo cargar el mapa provincial.")}</div>`;
    legend.innerHTML = "";
  }
}

async function renderLocationProvinceMap(items, selectedProvince) {
  clearLeafletMap(locationsMap);
  if (!items.length) {
    locationsMap.innerHTML = '<div class="empty compact-empty">No hay efectores para mapear con este filtro.</div>';
    mapLegend.innerHTML = "";
    return;
  }

  try {
    const geojson = await loadArgentinaGeojson();
    const feature = findProvinceFeature(geojson, selectedProvince);
    if (!feature) {
      renderLocationsMap(items);
      return;
    }

    const coordinates = collectCoordinates(feature.geometry);
    if (!coordinates.length) {
      renderLocationsMap(items);
      return;
    }

    const rawBounds = coordinates.reduce((acc, [lon, lat]) => ({
      minLon: Math.min(acc.minLon, lon),
      maxLon: Math.max(acc.maxLon, lon),
      minLat: Math.min(acc.minLat, lat),
      maxLat: Math.max(acc.maxLat, lat),
    }), { minLon: Infinity, maxLon: -Infinity, minLat: Infinity, maxLat: -Infinity });
    const bounds = padBounds(rawBounds, 0.08);
    const size = { width: 640, height: 520 };
    const provincePath = geometryToPath(feature.geometry, bounds, size);
    const markers = items
      .map((item, index) => ({ item, point: projectLocationPoint(item, index, bounds, size) }))
      .filter((entry) => entry.point)
      .map(({ item, point }) => {
        const isPharmacy = item.kind === "Farmacia";
        const color = isPharmacy ? "#087957" : "#e95d4f";
        const precision = item.has_coordinates ? "coordenada CSV" : "ubicacion aproximada";
        const label = [item.name, item.address, item.locality].filter(Boolean).join(" - ");
        return `
          <circle cx="${point.x}" cy="${point.y}" r="${item.has_coordinates ? 3.8 : 2.9}" fill="${color}" opacity="${item.has_coordinates ? 0.82 : 0.5}">
            <title>${escapeHtml(item.kind)}: ${escapeHtml(label || selectedProvince)} (${escapeHtml(precision)})</title>
          </circle>
        `;
      }).join("");

    locationsMap.innerHTML = `
      <svg class="province-detail-map" viewBox="0 0 ${size.width} ${size.height}" aria-hidden="true">
        <rect x="1" y="1" width="${size.width - 2}" height="${size.height - 2}" rx="8"></rect>
        <path class="selected-province-shape" d="${provincePath}"></path>
        ${markers}
      </svg>
    `;

    const pharmacyCount = items.filter((item) => item.kind === "Farmacia").length;
    const vaccineCount = items.filter((item) => item.kind === "Punto de vacunacion").length;
    const exactCount = items.filter((item) => item.has_coordinates).length;
    const localityCounts = items.reduce((acc, item) => {
      const label = item.locality || item.ugl || item.province || "Sin localidad";
      acc[label] = (acc[label] || 0) + 1;
      return acc;
    }, {});
    mapLegend.innerHTML = `
      <strong>${escapeHtml(selectedProvince)}</strong>
      <div><i class="legend-dot pharmacy"></i><span>Farmacias</span><strong>${formatNumber.format(pharmacyCount)}</strong></div>
      <div><i class="legend-dot vaccine"></i><span>Puntos de vacunacion</span><strong>${formatNumber.format(vaccineCount)}</strong></div>
      <div><i class="legend-dot estimated"></i><span>Ubicacion aproximada</span><strong>${formatNumber.format(items.length - exactCount)}</strong></div>
      <div class="map-tooltip"><strong>Mapa provincial</strong>Los puntos usan coordenadas del CSV cuando existen; si faltan, se distribuyen como referencia operativa dentro de la provincia.</div>
      <div class="legend-ranking">${Object.entries(localityCounts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, value]) => `<p><span>${escapeHtml(label)}</span><strong>${formatNumber.format(value)}</strong></p>`).join("")}</div>
    `;
  } catch (error) {
    console.error("No se pudo renderizar el mapa de la provincia", error);
    locationsMap.innerHTML = '<div class="empty compact-empty">No se pudo cargar el mapa provincial.</div>';
    mapLegend.innerHTML = "";
  }
}

function findProvinceFeature(geojson, selectedProvince) {
  const selectedKey = provinceMapKey(selectedProvince);
  return geojson.features.find((feature) => {
    const properties = feature.properties || {};
    return [properties.nombre, properties.nombre_completo, properties.iso_nombre].some((name) => provinceMapKey(name) === selectedKey);
  });
}

function padBounds(bounds, ratio) {
  const lonSpan = Math.max(bounds.maxLon - bounds.minLon, 0.06);
  const latSpan = Math.max(bounds.maxLat - bounds.minLat, 0.06);
  return {
    minLon: bounds.minLon - lonSpan * ratio,
    maxLon: bounds.maxLon + lonSpan * ratio,
    minLat: bounds.minLat - latSpan * ratio,
    maxLat: bounds.maxLat + latSpan * ratio,
  };
}

function projectLocationPoint(item, index, bounds, size) {
  const exactLat = item.latitude !== null && item.latitude !== undefined && item.latitude !== "" ? Number(item.latitude) : NaN;
  const exactLon = item.longitude !== null && item.longitude !== undefined && item.longitude !== "" ? Number(item.longitude) : NaN;
  let lat = Number.isFinite(exactLat) ? exactLat : null;
  let lon = Number.isFinite(exactLon) ? exactLon : null;

  if (lat === null || lon === null || !isPointInBounds([lon, lat], bounds)) {
    const center = provinceCenters[normalizeProvince(item.locality || "")] || provinceCenters[normalizeProvince(item.province || "")];
    const jitter = jitterPair(`${item.kind || ""}-${item.name || ""}-${item.address || ""}-${item.locality || ""}-${index}`);
    lat = (center?.[0] ?? (bounds.minLat + bounds.maxLat) / 2) + jitter[0] * (bounds.maxLat - bounds.minLat) * 0.34;
    lon = (center?.[1] ?? (bounds.minLon + bounds.maxLon) / 2) + jitter[1] * (bounds.maxLon - bounds.minLon) * 0.34;
  }

  const [x, y] = projectCoordinates([
    Math.max(bounds.minLon, Math.min(bounds.maxLon, lon)),
    Math.max(bounds.minLat, Math.min(bounds.maxLat, lat)),
  ], bounds, size);
  return {
    x: Math.max(8, Math.min(size.width - 8, x)).toFixed(1),
    y: Math.max(8, Math.min(size.height - 8, y)).toFixed(1),
  };
}

function isPointInBounds([lon, lat], bounds) {
  return lon >= bounds.minLon && lon <= bounds.maxLon && lat >= bounds.minLat && lat <= bounds.maxLat;
}

function colorForValue(value, min, max) {
  if (!value) return "#eaf3ef";
  if (max <= min) return "#1f9f76";
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const stops = [
    { at: 0, color: [130, 198, 166] },
    { at: 0.42, color: [47, 159, 196] },
    { at: 0.72, color: [240, 184, 76] },
    { at: 1, color: [233, 93, 79] },
  ];
  const upper = stops.find((stop) => ratio <= stop.at) || stops[stops.length - 1];
  const lower = stops[Math.max(0, stops.indexOf(upper) - 1)];
  const localRatio = upper.at === lower.at ? 0 : (ratio - lower.at) / (upper.at - lower.at);
  const [r, g, b] = lower.color.map((channel, index) => Math.round(channel + (upper.color[index] - channel) * localRatio));
  return `rgb(${r}, ${g}, ${b})`;
}

function quantile(values, percentile) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = (sorted.length - 1) * percentile;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
}

const mapFocusBounds = {
  minLon: -74,
  maxLon: -52,
  minLat: -56,
  maxLat: -21,
};

function isPointInMapFocus([lon, lat]) {
  return lon >= mapFocusBounds.minLon && lon <= mapFocusBounds.maxLon && lat >= mapFocusBounds.minLat && lat <= mapFocusBounds.maxLat;
}

function isRingInMapFocus(ring) {
  const focusedPoints = ring.filter(isPointInMapFocus);
  if (!focusedPoints.length) return false;
  const [lonSum, latSum] = focusedPoints.reduce(([lonAcc, latAcc], [lon, lat]) => [lonAcc + lon, latAcc + lat], [0, 0]);
  return isPointInMapFocus([lonSum / focusedPoints.length, latSum / focusedPoints.length]);
}

function collectCoordinates(geometry, output = []) {
  if (!geometry) return output;
  if (geometry.type === "Polygon") {
    geometry.coordinates.forEach((ring) => {
      if (isRingInMapFocus(ring)) output.push(...ring.filter(isPointInMapFocus));
    });
  }
  if (geometry.type === "MultiPolygon") {
    geometry.coordinates.forEach((polygon) => polygon.forEach((ring) => {
      if (isRingInMapFocus(ring)) output.push(...ring.filter(isPointInMapFocus));
    }));
  }
  return output;
}

function projectCoordinates(coordinates, bounds, size) {
  const [lon, lat] = coordinates;
  const x = ((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon)) * size.width;
  const y = ((bounds.maxLat - lat) / (bounds.maxLat - bounds.minLat)) * size.height;
  return [x, y];
}

function geometryToPath(geometry, bounds, size) {
  const ringToPath = (ring) => {
    if (!isRingInMapFocus(ring)) return "";
    const focusedRing = ring.filter(isPointInMapFocus);
    if (focusedRing.length < 3) return "";
    return focusedRing.map((point, index) => {
      const [x, y] = projectCoordinates(point, bounds, size);
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    }).join(" ") + " Z";
  };
  if (geometry.type === "Polygon") return geometry.coordinates.map(ringToPath).filter(Boolean).join(" ");
  if (geometry.type === "MultiPolygon") return geometry.coordinates.flatMap((polygon) => polygon.map(ringToPath)).filter(Boolean).join(" ");
  return "";
}

function provinceMapKey(value) {
  const normalized = normalizeProvince(value);
  const aliases = {
    "CIUDAD AUTONOMA DE BUENOS AIRES": "CABA",
    "CIUDAD AUTONOMA DE BUENOS AIRES": "CABA",
    "CIUDAD DE BUENOS AIRES": "CABA",
    "CAPITAL FEDERAL": "CABA",
    "CAPITAL": "CABA",
    "BUENOS AIRES": "BUENOS AIRES",
    "CORDOBA": "CORDOBA",
    "ENTRE RIOS": "ENTRE RIOS",
    "SANTIAGO DEL ESTERO": "SANTIAGO DEL ESTERO",
    "TIERRA DEL FUEGO ANTARTIDA E ISLAS DEL ATLANTICO SUR": "TIERRA DEL FUEGO",
    "TIERRA DEL FUEGO": "TIERRA DEL FUEGO",
    "NEUQUEN": "NEUQUEN",
    "RIO NEGRO": "RIO NEGRO",
  };
  return aliases[normalized] || normalized;
}

function renderLocationsMap(items) {
  if (!items.length) {
    locationsMap.innerHTML = '<div class="empty compact-empty">No hay efectores para mapear con este filtro.</div>';
    mapLegend.innerHTML = "";
    return;
  }

  const points = items
    .map((item, index) => ({ item, point: mapPoint(item, index) }))
    .filter((entry) => entry.point);

  const provinceCounts = items.reduce((acc, item) => {
    const province = item.province || "Sin provincia";
    acc[province] = (acc[province] || 0) + 1;
    return acc;
  }, {});

  const markers = points.slice(0, 900).map(({ item, point }) => {
    const color = item.kind === "Farmacia" ? "#087957" : "#e95d4f";
    const exact = item.has_coordinates ? "coordenada CSV" : "ubicacion provincial";
    return `
      <circle cx="${point.x}" cy="${point.y}" r="${item.has_coordinates ? 4.3 : 3.4}" fill="${color}" opacity="${item.has_coordinates ? 0.82 : 0.46}">
        <title>${escapeHtml(item.kind)}: ${escapeHtml(item.name || item.province || "")} (${escapeHtml(exact)})</title>
      </circle>
    `;
  }).join("");

  locationsMap.innerHTML = `
    <svg viewBox="0 0 420 620" aria-hidden="true">
      <rect x="1" y="1" width="418" height="618" rx="8"></rect>
      <path d="M220 28 L282 76 L306 143 L356 202 L326 278 L342 354 L292 420 L272 518 L214 596 L166 528 L132 430 L82 352 L108 270 L72 198 L132 132 Z"></path>
      ${markers}
    </svg>
  `;
  mapLegend.innerHTML = `
    <div><i class="legend-dot pharmacy"></i><span>Farmacias</span><strong>${formatNumber.format(items.filter((item) => item.kind === "Farmacia").length)}</strong></div>
    <div><i class="legend-dot vaccine"></i><span>Puntos de vacunacion</span><strong>${formatNumber.format(items.filter((item) => item.kind === "Punto de vacunacion").length)}</strong></div>
    <div><i class="legend-dot estimated"></i><span>Ubicacion provincial</span><strong>${formatNumber.format(items.filter((item) => !item.has_coordinates).length)}</strong></div>
    <div class="legend-ranking">${Object.entries(provinceCounts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => `<p><span>${escapeHtml(label)}</span><strong>${formatNumber.format(value)}</strong></p>`).join("")}</div>
  `;
}

function renderProvidersMap(items) {
  if (!items.length) {
    providersMap.innerHTML = '<div class="empty compact-empty">No hay prestadores para mapear con este filtro.</div>';
    providerMapLegend.innerHTML = "";
    return;
  }

  const points = items
    .map((item, index) => ({ item, point: mapPoint(item, index) }))
    .filter((entry) => entry.point);
  const serviceCounts = items.reduce((acc, item) => {
    const service = item.service || "Sin servicio";
    acc[service] = (acc[service] || 0) + 1;
    return acc;
  }, {});
  const markers = points.slice(0, 900).map(({ item, point }) => {
    const color = item.address ? "#2f9fc4" : "#f0b84c";
    return `
      <circle cx="${point.x}" cy="${point.y}" r="${item.address ? 4.2 : 3.4}" fill="${color}" opacity="${item.address ? 0.82 : 0.52}">
        <title>${escapeHtml(item.service || "Prestador")}: ${escapeHtml(item.name || "")} ${item.address ? `- ${escapeHtml(item.address)}` : ""}</title>
      </circle>
    `;
  }).join("");

  providersMap.innerHTML = `
    <svg viewBox="0 0 420 620" aria-hidden="true">
      <rect x="1" y="1" width="418" height="618" rx="8"></rect>
      <path d="M220 28 L282 76 L306 143 L356 202 L326 278 L342 354 L292 420 L272 518 L214 596 L166 528 L132 430 L82 352 L108 270 L72 198 L132 132 Z"></path>
      ${markers}
    </svg>
  `;
  providerMapLegend.innerHTML = `
    <div><i class="legend-dot provider-address"></i><span>Con direccion</span><strong>${formatNumber.format(items.filter((item) => item.address).length)}</strong></div>
    <div><i class="legend-dot provider-zone"></i><span>Ubicacion aproximada</span><strong>${formatNumber.format(items.filter((item) => !item.address).length)}</strong></div>
    <div class="legend-ranking">${Object.entries(serviceCounts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => `<p><span>${escapeHtml(label)}</span><strong>${formatNumber.format(value)}</strong></p>`).join("")}</div>
  `;
}

function renderCampaignMap(items) {
  if (!items.length) {
    campaignMap.innerHTML = '<div class="empty compact-empty">No hay puntos de vacunacion para mapear con este filtro.</div>';
    campaignMapLegend.innerHTML = "";
    return;
  }

  const points = items
    .map((item, index) => ({ item, point: mapPoint(item, index) }))
    .filter((entry) => entry.point);
  const zoneCounts = items.reduce((acc, item) => {
    const zone = item.zone || item.locality || item.province || "Sin zona";
    acc[zone] = (acc[zone] || 0) + 1;
    return acc;
  }, {});
  const markers = points.slice(0, 1200).map(({ item, point }) => `
    <circle cx="${point.x}" cy="${point.y}" r="${item.has_coordinates ? 4.2 : 3.3}" fill="#e95d4f" opacity="${item.has_coordinates ? 0.84 : 0.5}">
      <title>${escapeHtml(item.name || "Punto de vacunacion")}: ${escapeHtml([item.address, item.locality, item.province].filter(Boolean).join(" - "))}</title>
    </circle>
  `).join("");

  campaignMap.innerHTML = `
    <svg viewBox="0 0 420 620" aria-hidden="true">
      <rect x="1" y="1" width="418" height="618" rx="8"></rect>
      <path d="M220 28 L282 76 L306 143 L356 202 L326 278 L342 354 L292 420 L272 518 L214 596 L166 528 L132 430 L82 352 L108 270 L72 198 L132 132 Z"></path>
      ${markers}
    </svg>
  `;
  campaignMapLegend.innerHTML = `
    <div><i class="legend-dot vaccine"></i><span>Puntos filtrados</span><strong>${formatNumber.format(items.length)}</strong></div>
    <div><i class="legend-dot estimated"></i><span>Ubicacion aproximada</span><strong>${formatNumber.format(items.filter((item) => !item.has_coordinates).length)}</strong></div>
    <div class="legend-ranking">${Object.entries(zoneCounts).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => `<p><span>${escapeHtml(label)}</span><strong>${formatNumber.format(value)}</strong></p>`).join("")}</div>
  `;
}

function renderIndicatorCharts(indicators) {
  const graphKey = state.indicatorFilters.graph || indicators.selected_graph || "ages";
  const titles = {
    zones: "Zonas",
    segments: "Comparativo por categoria",
    ages: "Edades",
    datasets: "Conjuntos",
  };
  indicatorChartTitle.textContent = titles[graphKey] || "Grafico";
  renderBars(indicatorBars, indicators[graphKey] || indicators.zones || []);
  const secondary = graphKey === "segments" ? indicators.zones : indicators.segments;
  renderBars(indicatorCategoryBars, secondary || []);
}

function mapPoint(item, index) {
  const hasLat = item.latitude !== null && item.latitude !== undefined && item.latitude !== "";
  const hasLon = item.longitude !== null && item.longitude !== undefined && item.longitude !== "";
  const exactLat = hasLat ? Number(item.latitude) : NaN;
  const exactLon = hasLon ? Number(item.longitude) : NaN;
  let lat = Number.isFinite(exactLat) ? exactLat : null;
  let lon = Number.isFinite(exactLon) ? exactLon : null;
  if (lat === null || lon === null) {
    const center = provinceCenters[normalizeProvince(item.province || "")];
    if (!center) return null;
    const jitter = jitterPair(`${item.name || ""}-${item.locality || ""}-${index}`);
    lat = center[0] + jitter[0] * 0.95;
    lon = center[1] + jitter[1] * 1.05;
  }
  const x = ((lon + 73.8) / 20.8) * 360 + 30;
  const y = ((-21.5 - lat) / 33.7) * 560 + 30;
  return {
    x: Math.max(16, Math.min(404, x)).toFixed(1),
    y: Math.max(16, Math.min(604, y)).toFixed(1),
  };
}

function normalizeProvince(value) {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[.,;:()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function jitterPair(seed) {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  const a = ((hash % 2000) / 1000) - 1;
  const b = ((((hash / 2000) | 0) % 2000) / 1000) - 1;
  return [a, b];
}

function renderCompactList(target, items, renderLine) {
  target.innerHTML = "";
  if (!items.length) {
    target.innerHTML = '<div class="empty compact-empty">No hay datos para este filtro.</div>';
    return;
  }
  items.slice(0, 12).forEach((item) => {
    const detail = document.createElement("details");
    detail.className = "compact-item";
    detail.innerHTML = `
      <summary class="compact-summary">
        <div>${renderLine(item)}</div>
        <b class="compact-open-hint">Ver detalle</b>
      </summary>
      ${renderCompactDetails(item)}
    `;
    target.append(detail);
  });
}

function renderLocationsList(items) {
  toggleLocationsListBtn.textContent = state.showLocationsList
    ? "Ocultar resultados"
    : `Mostrar resultados (${formatNumber.format(items.length)})`;
  locationsList.hidden = !state.showLocationsList;
  locationsList.innerHTML = "";
  if (!state.showLocationsList) return;
  renderCompactList(locationsList, items, locationLine);
}

function renderProvidersList(items) {
  toggleProvidersListBtn.textContent = state.showProvidersList
    ? "Ocultar resultados"
    : `Mostrar resultados (${formatNumber.format(items.length)})`;
  providersList.hidden = !state.showProvidersList;
  providersList.innerHTML = "";
  if (!state.showProvidersList) return;
  renderCompactList(providersList, items, providerLine);
}

function locationLine(item) {
  const place = [item.address, item.locality, item.province].filter(Boolean).join(" · ");
  const meta = [item.ugl ? `UGL ${item.ugl}` : "", item.has_coordinates ? "coordenada CSV" : "ubicacion provincial"].filter(Boolean).join(" · ");
  return `<span>${escapeHtml(item.kind)}</span><strong>${escapeHtml(item.name || item.source)}</strong><p>${escapeHtml(place || item.source)}</p><small>${escapeHtml(meta)}</small>`;
}

function medicineLine(item) {
  const price = [item.copay ? `Copago ${item.copay}` : "", item.pvp ? `PVP ${item.pvp}` : ""].filter(Boolean).join(" · ");
  const meta = [item.drug, item.laboratory, item.coverage ? `Cobertura ${item.coverage}` : ""].filter(Boolean).join(" · ");
  return `<span>${escapeHtml(meta)}</span><strong>${escapeHtml(item.brand || item.drug || "Medicamento")}</strong><p>${escapeHtml(item.presentation || "")}</p><small>${escapeHtml(price)}</small>`;
}

function providerLine(item) {
  const place = [item.address, item.locality || item.zone, item.province].filter(Boolean).join(" · ");
  const hiddenGenericService = ["todos", "los", "servicios"].join(" ");
  const service = item.service && item.service.toLowerCase() !== hiddenGenericService ? item.service : "Servicio sin clasificar";
  return `<span>${escapeHtml(service)}</span><strong>${escapeHtml(item.name)}</strong><p>${escapeHtml(place || item.source)}</p><small>${escapeHtml(item.phone || item.resource || "")}</small>`;
}

function renderCompactDetails(item) {
  const entries = Object.entries(item)
    .map(([key, value]) => [labelForDetail(key), formatDetailValue(value)])
    .filter(([, value]) => value);
  if (!entries.length) {
    return '<div class="compact-detail empty compact-empty">No hay mas informacion para este resultado.</div>';
  }
  return `
    <dl class="compact-detail">
      ${entries.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
    </dl>
  `;
}

function labelForDetail(key) {
  const labels = {
    name: "Nombre",
    kind: "Tipo",
    service: "Servicio",
    drug: "Droga",
    brand: "Marca",
    laboratory: "Laboratorio",
    presentation: "Presentacion",
    coverage: "Cobertura",
    copay: "Copago",
    copay_value: "Copago numerico",
    pvp: "PVP",
    pvp_value: "PVP numerico",
    province: "Provincia",
    locality: "Localidad",
    zone: "Zona",
    address: "Direccion",
    phone: "Telefono",
    ugl: "UGL",
    latitude: "Latitud",
    longitude: "Longitud",
    has_coordinates: "Tiene coordenadas",
    source: "Fuente",
    resource: "Recurso",
    downloaded_at: "Descargado",
    source_last_modified: "Fecha oficial",
  };
  return labels[key] || key.replaceAll("_", " ");
}

function formatDetailValue(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Si" : "No";
  if (Array.isArray(value)) return value.filter(Boolean).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  const text = String(value);
  const date = text.match(/^\d{4}-\d{2}-\d{2}T/);
  if (date) return new Date(text).toLocaleString("es-AR");
  return text;
}

function renderRanking(target, items) {
  target.innerHTML = "";
  if (!items.length) {
    target.innerHTML = '<div class="empty compact-empty">Sin ranking para este filtro.</div>';
    return;
  }
  items.slice(0, 10).forEach((item) => {
    const row = document.createElement("article");
    row.className = "rank-item";
    row.innerHTML = `<strong>${item.rank}</strong><div><span>${escapeHtml(item.brand)}</span><p>${escapeHtml([item.drug, item.presentation, item.coverage].filter(Boolean).join(" · "))}</p></div>`;
    target.append(row);
  });
}

function coverageDistribution(items) {
  const counts = items.reduce((acc, item) => {
    const label = item.coverage || "Sin cobertura";
    acc[label] = (acc[label] || 0) + 1;
    return acc;
  }, {});
  return Object.entries(counts)
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => {
      const numericA = Number(String(a.label).replace(/[^\d.,-]/g, "").replace(",", "."));
      const numericB = Number(String(b.label).replace(/[^\d.,-]/g, "").replace(",", "."));
      if (Number.isFinite(numericA) && Number.isFinite(numericB)) return numericA - numericB;
      return b.value - a.value;
    });
}

function renderConsumedCoverageChart(target, rankingItems, fallbackItems) {
  target.innerHTML = "";
  const items = (rankingItems || [])
    .filter((item) => item.brand)
    .slice(0, 10);

  if (!items.length) {
    renderBars(target, coverageDistribution(fallbackItems || []));
    return;
  }

  const coverageValues = items
    .map((item) => coveragePercent(item.coverage))
    .filter((value) => value !== null);
  const averageCoverage = coverageValues.length
    ? Math.round(coverageValues.reduce((sum, value) => sum + value, 0) / coverageValues.length)
    : null;
  const dominantCoverage = mostFrequent(items.map((item) => item.coverage).filter(Boolean));

  const insight = document.createElement("div");
  insight.className = "chart-insight";
  insight.innerHTML = `
    <span>Top ${formatNumber.format(items.length)} medicamentos</span>
    <strong>${averageCoverage === null ? "Sin cobertura promedio" : `${averageCoverage}% cobertura promedio`}</strong>
    <small>${dominantCoverage ? `Cobertura mas repetida: ${escapeHtml(dominantCoverage)}` : "Sin cobertura informada"}</small>
  `;
  target.append(insight);

  items.forEach((item) => {
    const percent = coveragePercent(item.coverage);
    const width = percent === null ? 6 : Math.max(6, Math.min(100, percent));
    const row = document.createElement("div");
    row.className = "consumed-coverage-row";
    row.innerHTML = `
      <div class="bar-label">
        <span>#${formatNumber.format(item.rank || 0)} ${escapeHtml(item.brand)}</span>
        <strong>${escapeHtml(item.coverage || "Sin cobertura")}</strong>
      </div>
      <p>${escapeHtml([item.drug, item.presentation].filter(Boolean).join(" · "))}</p>
      <div class="bar-track"><i style="width:${width}%"></i></div>
    `;
    target.append(row);
  });
}

function coveragePercent(value) {
  const match = String(value || "").match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const number = Number(match[1].replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function mostFrequent(values) {
  const counts = values.reduce((acc, value) => {
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {});
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
}

function renderBars(target, items) {
  target.innerHTML = "";
  if (!items.length) {
    target.innerHTML = '<div class="empty compact-empty">Sin datos agregados.</div>';
    return;
  }
  const max = Math.max(...items.map((item) => Number(item.value) || 0), 1);
  items.slice(0, 10).forEach((item) => {
    const row = document.createElement("div");
    row.className = "bar-row";
    const width = Math.max(4, ((Number(item.value) || 0) / max) * 100);
    row.innerHTML = `
      <div class="bar-label"><span>${escapeHtml(item.label)}</span><strong>${formatNumber.format(Number(item.value) || 0)}</strong></div>
      <div class="bar-track"><i style="width:${width}%"></i></div>
    `;
    target.append(row);
  });
}

function exportRows(filename, rows) {
  if (!rows.length) return;
  const headers = Array.from(rows.reduce((set, row) => {
    Object.keys(row).forEach((key) => set.add(key));
    return set;
  }, new Set()));
  const csv = [
    headers.join(","),
    ...rows.map((row) => headers.map((key) => csvCell(row[key])).join(",")),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function displayTopic(topic) {
  const match = state.ideas.find((idea) => idea.topic === topic);
  return match ? match.title : topic;
}

function flattenResult(value, prefix = "") {
  return Object.entries(value)
    .filter(([key]) => key !== "_canonical")
    .reduce((acc, [key, entry]) => {
      const nextKey = prefix ? `${prefix}.${key}` : key;
      if (entry && typeof entry === "object" && !Array.isArray(entry)) {
        Object.assign(acc, flattenResult(entry, nextKey));
      } else {
        acc[nextKey] = entry ?? "";
      }
      return acc;
    }, {});
}

function csvCell(value) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

refresh();
setInterval(refresh, 30000);
