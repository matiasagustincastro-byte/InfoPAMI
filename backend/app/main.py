import asyncio
import re
from pathlib import Path
from typing import Any

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import BackgroundTasks, FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .db import close_pool, get_conn, init_db, init_pool
from .ingest import PamiIngestor
from .settings import get_settings


app = FastAPI(
    title="PAMI Datos Local",
    description="Consulta local de datasets oficiales descubiertos desde datos.pami.org.ar/dataset?page=1 y page=2.",
    version="1.0.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

settings = get_settings()
scheduler = AsyncIOScheduler(timezone="America/Argentina/Buenos_Aires")
ingest_lock = asyncio.Lock()
last_ingest: dict[str, Any] | None = None
frontend_dir = Path(__file__).resolve().parents[1] / "frontend"
USE_CASES: dict[str, dict[str, str]] = {
    "medicamentos": {
        "title": "Buscador de cobertura y copago",
        "description": "Cruzar droga, marca, laboratorio, precio y cobertura para comparar alternativas disponibles en PAMI.",
    },
    "farmacias": {
        "title": "Mapa local de farmacias y puntos de vacunacion",
        "description": "Filtrar por provincia, localidad o UGL para ubicar efectores cercanos y exportar listados operativos.",
    },
    "prestadores": {
        "title": "Directorio de prestadores por servicio",
        "description": "Encontrar instituciones, profesionales, residencias o centros de dia segun servicio, UGL y zona.",
    },
    "afiliados": {
        "title": "Indicadores territoriales",
        "description": "Analizar padron, altas, rangos etarios y uso de prestaciones para ver demanda por UGL.",
    },
    "vacunacion": {
        "title": "Tablero de campañas",
        "description": "Comparar dosis aplicadas por UGL y periodo para planificar refuerzos o detectar zonas con baja cobertura.",
    },
}
DB_TOPICS_BY_USE_CASE = {topic: topic for topic in USE_CASES}
VISIBLE_DB_TOPICS = tuple(DB_TOPICS_BY_USE_CASE.values())
TOPIC_CASE_SQL = "d.topic"


async def run_ingest() -> dict[str, Any]:
    global last_ingest
    async with ingest_lock:
        try:
            last_ingest = await PamiIngestor().run()
        except Exception as exc:
            last_ingest = {"error": str(exc)}
            raise
        return last_ingest


@app.on_event("startup")
async def startup() -> None:
    init_pool()
    init_db()
    scheduler.add_job(
        run_ingest,
        "cron",
        hour=settings.scheduler_hour,
        minute=settings.scheduler_minute,
        id="pami_daily_ingest",
        replace_existing=True,
    )
    scheduler.start()
    if settings.ingest_on_startup:
        asyncio.create_task(run_ingest())


@app.on_event("shutdown")
async def shutdown() -> None:
    scheduler.shutdown(wait=False)
    close_pool()


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "ingest_running": ingest_lock.locked(), "last_ingest": last_ingest}


@app.post("/api/ingest")
async def ingest(background_tasks: BackgroundTasks) -> dict[str, Any]:
    if ingest_lock.locked():
        return {"accepted": False, "message": "Ya hay una ingesta en curso."}
    background_tasks.add_task(run_ingest)
    return {"accepted": True, "message": "Ingesta iniciada en segundo plano."}


@app.get("/api/topics")
def topics() -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT d.topic AS topic,
                   count(DISTINCT d.id) AS datasets,
                   count(DISTINCT r.id) AS resources,
                   COALESCE(sum(r.row_count), 0)::int AS records
            FROM datasets d
            LEFT JOIN resources r ON r.dataset_id = d.id
            WHERE d.topic = ANY(%s)
            GROUP BY 1
            ORDER BY 1
            """,
            (list(VISIBLE_DB_TOPICS),),
        ).fetchall()
    return [with_use_case(row) for row in rows]


@app.get("/api/datasets")
def datasets(topic: str | None = None) -> list[dict[str, Any]]:
    params: list[Any] = []
    where = "WHERE d.topic = ANY(%s)"
    params.append(list(VISIBLE_DB_TOPICS))
    if topic:
        db_topic = DB_TOPICS_BY_USE_CASE.get(topic)
        if not db_topic:
            return []
        where += " AND d.topic = %s"
        params.append(db_topic)
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT d.id,
                   d.slug,
                   d.title,
                   d.notes,
                   d.organization,
                   {TOPIC_CASE_SQL} AS topic,
                   d.source_url,
                   d.license_title,
                   d.metadata_modified,
                   d.discovered_from,
                   d.updated_at,
                   count(DISTINCT r.id)::int AS resources,
                   COALESCE(sum(r.row_count), 0)::int AS records
            FROM datasets d
            LEFT JOIN resources r ON r.dataset_id = d.id
            {where}
            GROUP BY d.id
            ORDER BY topic, d.title
            """,
            params,
        ).fetchall()
    return list(rows)


@app.get("/api/resources")
def resources(dataset_id: str | None = None) -> list[dict[str, Any]]:
    params: list[Any] = []
    where = "WHERE d.topic = ANY(%s)"
    params.append(list(VISIBLE_DB_TOPICS))
    if dataset_id:
        where += " AND r.dataset_id = %s"
        params.append(dataset_id)
    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT r.*, d.title AS dataset_title, {TOPIC_CASE_SQL} AS topic
            FROM resources r
            JOIN datasets d ON d.id = r.dataset_id
            {where}
            ORDER BY d.title, r.name
            """,
            params,
        ).fetchall()
    return list(rows)


@app.get("/api/search")
def search(
    q: str = Query("", description="Texto a buscar"),
    topic: str | None = None,
    dataset_id: str | None = None,
    limit: int = Query(30, ge=1, le=200),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    clauses = []
    params: list[Any] = [list(VISIBLE_DB_TOPICS)]
    clauses.append("d.topic = ANY(%s)")
    if q:
        clauses.append(
            "(to_tsvector('spanish', rec.search_text) @@ plainto_tsquery('spanish', %s) OR rec.search_text ILIKE %s)"
        )
        params.extend([q, f"%{q}%"])
    if topic:
        db_topic = DB_TOPICS_BY_USE_CASE.get(topic)
        if not db_topic:
            return {"items": [], "limit": limit, "offset": offset}
        clauses.append("d.topic = %s")
        params.append(db_topic)
    if dataset_id:
        clauses.append("d.id = %s")
        params.append(dataset_id)
    where = "WHERE " + " AND ".join(clauses) if clauses else ""
    params.extend([limit, offset])

    with get_conn() as conn:
        rows = conn.execute(
            f"""
            SELECT rec.id,
                   rec.row_number,
                   rec.raw,
                   rec.normalized,
                   d.id AS dataset_id,
                   d.title AS dataset_title,
                   {TOPIC_CASE_SQL} AS topic,
                   r.id AS resource_id,
                   r.name AS resource_name,
                   r.source_last_modified
            FROM records rec
            JOIN datasets d ON d.id = rec.dataset_id
            JOIN resources r ON r.id = rec.resource_id
            {where}
            ORDER BY
              CASE WHEN %s = '' THEN rec.id ELSE ts_rank(to_tsvector('spanish', rec.search_text), plainto_tsquery('spanish', %s)) END DESC,
              rec.id
            LIMIT %s OFFSET %s
            """,
            [*params[:-2], q, q, *params[-2:]],
        ).fetchall()
    return {"items": list(rows), "limit": limit, "offset": offset}


@app.get("/api/apps/locations")
def app_locations(
    q: str = "",
    kind: str = Query("all", pattern="^(all|farmacias|vacunacion)$"),
    province: str = "",
    locality: str = "",
    ugl: str = "",
    limit: int = Query(250, ge=1, le=100000),
) -> dict[str, Any]:
    topics = ["farmacias", "vacunacion"] if kind == "all" else [kind]
    rows = fetch_records(topics, q=q, limit=50000, order="ASC")
    all_items = []
    items = []
    scoped_filter_items = []
    for row in rows:
        item = make_location_item(row)
        if not item:
            continue
        all_items.append(item)
        province_matches = not province or normalize_label(province) == normalize_label(item.get("province"))
        if province_matches:
            scoped_filter_items.append(item)
        if not province_matches:
            continue
        if locality and normalize_label(locality) != normalize_label(item.get("locality")):
            continue
        if ugl and ugl.lower() not in (item.get("ugl") or "").lower():
            continue
        items.append(item)
    all_items = dedupe_locations(all_items)
    items = dedupe_locations(items)
    items = sorted(items, key=lambda item: sort_key(item, ("kind", "province", "locality", "name")))
    return {
        "items": items[:limit],
        "summary": summarize_locations(items),
        "by_province": province_pairs(items),
        "filters": {
            **distinct_filters(all_items, ("province",)),
            **distinct_filters(scoped_filter_items if province else all_items, ("locality", "ugl")),
        },
    }


@app.get("/api/apps/medicines")
def app_medicines(
    q: str = "",
    drug: str = "",
    coverage: str = "",
    laboratory: str = "",
    copay: str = "",
    limit: int = Query(250, ge=1, le=100000),
) -> dict[str, Any]:
    search_query = drug or q
    rows = fetch_records(["medicamentos"], q=search_query, limit=30000, order="ASC")
    option_rows = fetch_records(["medicamentos"], q="", limit=30000, order="ASC")
    option_items = dedupe_medicines(
        [item for item in (make_medicine_item(row) for row in option_rows) if item]
    )
    all_price_items = []
    price_items = []
    rankings = []
    for row in rows:
        item = make_medicine_item(row)
        if not item:
            ranking = make_medicine_ranking_item(row)
            if ranking:
                rankings.append(ranking)
            continue
        all_price_items.append(item)
        if coverage and coverage.lower() not in (item.get("coverage") or "").lower():
            continue
        if laboratory and laboratory.lower() not in (item.get("laboratory") or "").lower():
            continue
        if not matches_copay_filter(item.get("copay_value"), copay):
            continue
        price_items.append(item)

    all_price_items = dedupe_medicines(all_price_items)
    price_items = dedupe_medicines(price_items)
    price_items = sorted(
        price_items,
        key=lambda item: (item["copay_value"] is None, item["copay_value"] or 0, item.get("brand") or ""),
    )
    items = price_items[:limit]
    prices = [item["copay_value"] for item in price_items if item.get("copay_value") is not None]
    coverages = sorted({item["coverage"] for item in option_items if item.get("coverage")})
    laboratories = sorted({item["laboratory"] for item in option_items if item.get("laboratory")})[:100]
    drug_options = sorted({item["drug"] for item in option_items if item.get("drug")})[:300]
    return {
        "items": items,
        "ranking": sorted(rankings, key=lambda item: item.get("rank") or 999999)[:12],
        "comparison": compare_medicines(price_items, search_query),
        "summary": {
            "alternatives": len(price_items),
            "drugs": len({item["drug"] for item in price_items if item.get("drug")}),
            "laboratories": len({item["laboratory"] for item in price_items if item.get("laboratory")}),
            "min_copay": round(min(prices), 2) if prices else None,
            "max_copay": round(max(prices), 2) if prices else None,
        },
        "filters": {
            "coverage": coverages,
            "drug": drug_options,
            "laboratory": laboratories,
            "copay": [
                {"value": "", "label": "Todos los copagos"},
                {"value": "0-1000", "label": "Hasta $ 1.000"},
                {"value": "1000-5000", "label": "$ 1.000 a $ 5.000"},
                {"value": "5000-10000", "label": "$ 5.000 a $ 10.000"},
                {"value": "10000-25000", "label": "$ 10.000 a $ 25.000"},
                {"value": "25000-", "label": "Mas de $ 25.000"},
            ],
        },
    }


@app.get("/api/apps/providers")
def app_providers(
    q: str = "",
    service: str = "",
    province: str = "",
    locality: str = "",
    zone: str = "",
    limit: int = Query(250, ge=1, le=100000),
) -> dict[str, Any]:
    rows = fetch_records(["prestadores", "prestaciones-sociales"], q=q, limit=50000, order="ASC")
    all_items = []
    items = []
    scoped_filter_items = []
    for row in rows:
        item = make_provider_item(row)
        if not item:
            continue
        all_items.append(item)
        if service and service.lower() not in (item.get("service") or "").lower():
            continue
        province_matches = not province or normalize_label(province) == normalize_label(item.get("province"))
        if province_matches:
            scoped_filter_items.append(item)
        if not province_matches:
            continue
        if locality and normalize_label(locality) != normalize_label(item.get("locality")):
            continue
        if zone:
            haystack = " ".join([item.get("province") or "", item.get("locality") or "", item.get("zone") or ""]).lower()
            if zone.lower() not in haystack:
                continue
        items.append(item)
    items = sorted(items, key=lambda item: sort_key(item, ("service", "province", "locality", "name")))
    return {
        "items": items[:limit],
        "summary": {
            "providers": len(items),
            "services": len({item["service"] for item in items if item.get("service")}),
            "zones": len({item.get("zone") or item.get("locality") or item.get("province") for item in items if item.get("zone") or item.get("locality") or item.get("province")}),
            "with_address": sum(1 for item in items if item.get("address")),
        },
        "by_province": province_pairs(items),
        "filters": {
            **distinct_filters(all_items, ("service", "province")),
            **distinct_filters(scoped_filter_items if province else all_items, ("locality", "zone")),
        },
    }


@app.get("/api/apps/indicators")
def app_indicators(
    q: str = "",
    dataset: str = "",
    category: str = "",
    zone: str = "",
    age: str = "",
    graph: str = "ages",
    limit: int = Query(2000, ge=1, le=10000),
) -> dict[str, Any]:
    rows = fetch_records(["afiliados"], q=q, limit=limit)
    all_items = []
    items = []
    by_dataset: dict[str, float] = {}
    by_zone: dict[str, float] = {}
    by_segment: dict[str, float] = {}
    by_age: dict[str, float] = {}

    for row in rows:
        item = make_indicator_item(row)
        if not item:
            continue
        all_items.append(item)
        if dataset and dataset.lower() not in item["dataset"].lower():
            continue
        if category and category.lower() not in item["category"].lower():
            continue
        if zone and zone.lower() not in item["zone"].lower():
            continue
        if age and age.lower() not in item["age"].lower():
            continue
        items.append(item)

    for item in items:
        value = item["value"]
        by_dataset[item["dataset"]] = by_dataset.get(item["dataset"], 0.0) + value
        if item["zone"]:
            by_zone[item["zone"]] = by_zone.get(item["zone"], 0.0) + value
        if item["category"]:
            by_segment[item["category"]] = by_segment.get(item["category"], 0.0) + value
        if item["age"]:
            by_age[item["age"]] = by_age.get(item["age"], 0.0) + value

    total_value = round(sum(item["value"] for item in items))
    charts = {
        "zones": top_pairs(by_zone, 12),
        "segments": top_pairs(by_segment, 12),
        "datasets": top_pairs(by_dataset, 12),
        "ages": sorted(
            [{"label": label, "value": round(value)} for label, value in by_age.items()],
            key=lambda item: age_sort_key(item["label"]),
        ),
    }

    return {
        "cards": [
            {"title": "Total filtrado", "value": total_value},
            {"title": "Registros", "value": len(items)},
            {"title": "Edades", "value": len({item["age"] for item in items if item["age"]})},
            {"title": "Zonas", "value": len({item["zone"] for item in items if item["zone"]})},
        ],
        "zones": charts["zones"],
        "segments": charts["segments"],
        "datasets": charts["datasets"],
        "ages": charts["ages"],
        "selected_graph": graph if graph in charts else "zones",
        "filters": indicator_filters(all_items),
        "rows_analyzed": len(items),
    }


@app.get("/api/apps/campaigns")
def app_campaigns(
    province: str = "",
    locality: str = "",
    zone: str = "",
    limit: int = Query(750, ge=1, le=100000),
) -> dict[str, Any]:
    rows = fetch_records(["vacunacion"], limit=50000, order="ASC")
    all_points = []
    points = []
    scoped_filter_points = []
    points_by_province: dict[str, float] = {}
    points_by_zone: dict[str, float] = {}
    vaccines_by_year: dict[str, float] = {}

    for row in rows:
        normalized = row["normalized"] or {}
        dataset = row["dataset_title"].lower()
        if "puntos" in dataset:
            point = make_campaign_point(row)
            if not point:
                continue
            all_points.append(point)
            province_matches = not province or normalize_label(province) == normalize_label(point.get("province"))
            if province_matches:
                scoped_filter_points.append(point)
            if not province_matches:
                continue
            if locality and locality.lower() not in (point.get("locality") or "").lower():
                continue
            if zone and zone.lower() not in (point.get("zone") or "").lower():
                continue
            points.append(point)
            point_province = province_bucket(point.get("province")) or "Sin provincia"
            point_zone = point.get("zone") or "Sin zona"
            points_by_province[point_province] = points_by_province.get(point_province, 0) + 1
            points_by_zone[point_zone] = points_by_zone.get(point_zone, 0) + 1
            continue

        dose_value = first_number(normalized, ("total_aplicaciones", "columna_6", "campo", "cantidad"))
        year_value = first_text(normalized, ("anio", "aoo_vacuna_id", "aoo", "ano", "periodo"))
        if year_value and year_value.endswith(".0"):
            year_value = year_value[:-2]
        if year_value and dose_value is not None:
            vaccines_by_year[year_value] = vaccines_by_year.get(year_value, 0) + dose_value

    return {
        "points": sorted(points, key=lambda item: sort_key(item, ("province", "locality", "name")))[:limit],
        "points_by_province": top_pairs(points_by_province, 12),
        "points_by_zone": top_pairs(points_by_zone, 12),
        "vaccines_by_year": top_pairs(vaccines_by_year, 12),
        "totals": {
            "vaccination_points": len(points),
            "zones": len({item.get("zone") for item in points if item.get("zone")}),
            "provinces": len({item.get("province") for item in points if item.get("province")}),
            "doses": round(sum(vaccines_by_year.values())),
        },
        "filters": {
            **distinct_filters(all_points, ("province",)),
            **distinct_filters(scoped_filter_points if province else all_points, ("locality", "zone")),
        },
    }


@app.get("/api/ideas")
def ideas() -> list[dict[str, str]]:
    return [{"topic": topic, **content} for topic, content in USE_CASES.items()]


def with_use_case(row: dict[str, Any]) -> dict[str, Any]:
    content = USE_CASES.get(row["topic"], {"title": row["topic"], "description": ""})
    return {**row, "title": content["title"], "description": content["description"]}


def fetch_records(
    topics: list[str], q: str = "", limit: int = 250, order: str = "DESC"
) -> list[dict[str, Any]]:
    clauses = ["d.topic = ANY(%s)"]
    params: list[Any] = [topics]
    if q:
        clauses.append("rec.search_text ILIKE %s")
        params.append(f"%{q}%")
    params.append(limit)
    with get_conn() as conn:
        return list(
            conn.execute(
                f"""
                SELECT rec.id, rec.row_number, rec.raw, rec.normalized, rec.search_text,
                       d.title AS dataset_title, d.topic, r.name AS resource_name, r.format AS resource_format,
                       r.downloaded_at, r.source_last_modified
                FROM records rec
                JOIN datasets d ON d.id = rec.dataset_id
                JOIN resources r ON r.id = rec.resource_id
                WHERE {" AND ".join(clauses)}
                ORDER BY rec.id {order if order in ("ASC", "DESC") else "DESC"}
                LIMIT %s
                """,
                params,
            ).fetchall()
        )


def make_location_item(row: dict[str, Any]) -> dict[str, Any] | None:
    normalized = row["normalized"] or {}
    canonical = normalized.get("_canonical") or {}
    kind = "Farmacia" if row["topic"] == "farmacias" else "Punto de vacunacion"
    if kind == "Punto de vacunacion" and "puntos de vacun" not in row["dataset_title"].lower():
        return None
    name = canonical.get("name") or first_text(
        normalized,
        (
            "nombre",
            "denominacion",
            "farmacia_desc",
            "punto_vacunaci_n_nombre",
            "punto_vacunacion_nombre",
            "listado_de_farmacias_pami",
        ),
    )
    province = canonical.get("province") or first_text(
        normalized,
        ("provincia", "provincia_id", "punto_vacunaci_n_provincia", "punto_vacunacion_provincia", "campo"),
    )
    locality = canonical.get("locality") or first_text(
        normalized,
        ("localidad", "farmacia_localid", "punto_vacunaci_n_localidad", "punto_vacunacion_localidad", "columna_2"),
    )
    address = canonical.get("address") or first_text(
        normalized,
        ("direccion", "domicilio", "farmacia_direcc", "punto_vacunaci_n_domicilio", "punto_vacunacion_domicilio"),
    )
    ugl_value = canonical.get("ugl") or first_text(normalized, ("ugl", "ugl_desc", "ugl_id", "unidad_de_gestion_local"))
    if not any([name, province, locality, address, ugl_value]):
        return None
    if province and is_numeric_text(str(province)):
        return None
    if name and is_numeric_text(str(name)) and not address:
        return None
    province = normalize_province_value(province) or normalize_province_value(locality) or normalize_province_value(province_from_ugl(str(ugl_value or "")))
    locality = normalize_place_value(locality)
    latitude, longitude = location_coordinates(normalized, canonical)
    return {
        "kind": kind,
        "name": name or row["resource_name"],
        "province": province,
        "locality": locality,
        "address": address,
        "phone": canonical.get("phone") or first_text(normalized, ("telefono", "tel")),
        "ugl": str(ugl_value) if ugl_value is not None else None,
        "latitude": latitude,
        "longitude": longitude,
        "has_coordinates": latitude is not None and longitude is not None,
        "source": row["dataset_title"],
        "resource": row["resource_name"],
        "downloaded_at": row.get("downloaded_at"),
        "source_last_modified": row.get("source_last_modified"),
    }


def make_medicine_item(row: dict[str, Any]) -> dict[str, Any] | None:
    normalized = row["normalized"] or {}
    canonical = normalized.get("_canonical") or {}
    drug = canonical.get("drug") or first_text(normalized, ("droga", "principio_activo"))
    brand = canonical.get("name") or first_text(normalized, ("marca", "marca_comercial"))
    coverage = canonical.get("coverage") or first_text(normalized, ("cobertura",))
    laboratory = canonical.get("laboratory") or first_text(normalized, ("laboratorio",))
    presentation = canonical.get("presentation") or first_text(normalized, ("presentacion",))
    copay = first_text(normalized, ("copago", "importe_afiliado")) or canonical.get("price")
    pvp = first_text(normalized, ("pvp_pami_al_01_04_2026", "precio", "pvp"))
    if not any([drug, brand, coverage, laboratory, presentation, copay]):
        return None
    if row["dataset_title"].lower().find("precios") == -1:
        return None
    return {
        "drug": drug,
        "brand": brand,
        "laboratory": laboratory,
        "presentation": presentation,
        "coverage": coverage,
        "copay": copay,
        "copay_value": money_value(copay),
        "pvp": pvp,
        "pvp_value": money_value(pvp),
        "source": row["dataset_title"],
        "resource": row["resource_name"],
    }


def make_medicine_ranking_item(row: dict[str, Any]) -> dict[str, Any] | None:
    normalized = row["normalized"] or {}
    rank = first_number(normalized, ("columna_7",))
    brand = first_text(normalized, ("columna_3",))
    drug = first_text(normalized, ("columna_5",))
    presentation = first_text(normalized, ("columna_4",))
    coverage = first_text(normalized, ("columna_6",))
    if rank is None or not brand or "medicamento" in brand.lower():
        return None
    return {
        "rank": int(rank),
        "brand": brand,
        "drug": drug,
        "presentation": presentation,
        "coverage": coverage,
    }


def compare_medicines(items: list[dict[str, Any]], query: str) -> dict[str, Any] | None:
    groups: dict[str, list[dict[str, Any]]] = {}
    for item in items:
        drug = (item.get("drug") or "").strip()
        if drug:
            groups.setdefault(drug.lower(), []).append(item)
    if not groups:
        return None

    top_drugs = sorted(
        ({"drug": values[0]["drug"], "alternatives": len(values)} for values in groups.values()),
        key=lambda item: item["alternatives"],
        reverse=True,
    )[:12]

    query_text = query.strip().lower()
    selected_key = next((key for key in groups if query_text and query_text in key), None)
    selected_key = selected_key or top_drugs[0]["drug"].lower()
    alternatives = sorted(
        groups[selected_key],
        key=lambda item: (item["copay_value"] is None, item["copay_value"] or 0, item.get("brand") or ""),
    )
    priced = [item for item in alternatives if item.get("copay_value") is not None]
    cheapest = priced[0] if priced else alternatives[0]
    highest = priced[-1] if priced else alternatives[-1]
    possible_savings = None
    if cheapest.get("copay_value") is not None and highest.get("copay_value") is not None:
        possible_savings = round(highest["copay_value"] - cheapest["copay_value"], 2)

    return {
        "drug": alternatives[0]["drug"],
        "alternatives": alternatives[:20],
        "cheapest": cheapest,
        "highest": highest,
        "possible_savings": possible_savings,
        "coverage_options": sorted({item["coverage"] for item in alternatives if item.get("coverage")}),
        "laboratories": sorted({item["laboratory"] for item in alternatives if item.get("laboratory")}),
        "presentations": len({item["presentation"] for item in alternatives if item.get("presentation")}),
        "top_drugs": top_drugs,
    }


def dedupe_medicines(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: dict[tuple[Any, ...], dict[str, Any]] = {}
    for item in items:
        key = (
            (item.get("drug") or "").lower(),
            (item.get("brand") or "").lower(),
            (item.get("laboratory") or "").lower(),
            (item.get("presentation") or "").lower(),
            item.get("coverage"),
            item.get("copay_value"),
        )
        current = merged.get(key)
        if not current:
            merged[key] = dict(item)
            continue
        if not current.get("pvp") and item.get("pvp"):
            current["pvp"] = item["pvp"]
            current["pvp_value"] = item["pvp_value"]
        if item.get("source") and item["source"] not in current.get("source", ""):
            current["source"] = f"{current['source']} / {item['source']}"
    return list(merged.values())


def dedupe_locations(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    merged: dict[tuple[Any, ...], dict[str, Any]] = {}
    for item in items:
        key = (
            item.get("kind"),
            normalize_label(item.get("name")),
            normalize_label(item.get("province")),
            normalize_label(item.get("locality")),
            normalize_label(item.get("address")),
        )
        current = merged.get(key)
        if not current:
            merged[key] = dict(item)
            continue
        for field in ("address", "phone", "latitude", "longitude", "source_last_modified"):
            if not current.get(field) and item.get(field):
                current[field] = item[field]
        current["has_coordinates"] = current.get("latitude") is not None and current.get("longitude") is not None
        if item.get("source") and item["source"] not in current.get("source", ""):
            current["source"] = f"{current['source']} / {item['source']}"
        if item.get("resource") and item["resource"] not in current.get("resource", ""):
            current["resource"] = f"{current['resource']} / {item['resource']}"
    return list(merged.values())


def make_indicator_item(row: dict[str, Any]) -> dict[str, Any] | None:
    normalized = row["normalized"] or {}
    numbers = numeric_values(normalized)
    value = max(numbers) if numbers else 1
    dataset = row["resource_name"] or row["dataset_title"]
    category = first_text(normalized, ("periodo_marzo_2022", "tipo_de_subsidio", "prestacion", "columna_4")) or dataset
    zone = first_text(normalized, ("provincia", "localidad", "ugl", "columna_2", "columna_3")) or ""
    age = category if is_age_band(category) else ""
    if looks_like_header(category) or looks_like_header(zone):
        return None
    if category and is_numeric_text(category) and not age:
        return None
    if zone and is_numeric_text(zone):
        zone = ""
    zone = normalize_place_value(zone) or ""
    return {
        "dataset": dataset,
        "category": category,
        "zone": zone,
        "age": age,
        "value": value,
        "source": row["dataset_title"],
        "resource": row["resource_name"],
    }


def sort_key(item: dict[str, Any], fields: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(str(item.get(field) or "") for field in fields)


def is_age_band(value: Any) -> bool:
    text = str(value or "").strip().lower()
    return bool(re.search(r"\b\d{1,3}\s*a\s*\d{1,3}\b|\b\d{1,3}\s*o\s*(mas|m[aá]s|\+)|a[ñn]os", text))


def make_campaign_point(row: dict[str, Any]) -> dict[str, Any] | None:
    item = make_location_item(row)
    if not item or item.get("kind") != "Punto de vacunacion":
        return None
    if looks_like_header(item.get("name")) or looks_like_header(item.get("province")):
        return None
    zone = item.get("locality") or item.get("province") or "Sin zona"
    item["zone"] = zone
    return item


def make_provider_item(row: dict[str, Any]) -> dict[str, Any] | None:
    normalized = row["normalized"] or {}
    canonical = normalized.get("_canonical") or {}
    dataset_title = row["dataset_title"]
    resource_name = row["resource_name"]
    dataset_key = dataset_title.lower()
    if not (
        "listado de prestadores" in dataset_key
        or "residencia" in dataset_key
        or "centros de d" in dataset_key
    ):
        return None
    name = (
        canonical.get("name")
        or first_text(
            normalized,
            (
                "denominacion",
                "nombre",
                "razon_social",
                "prestador_desc",
                "profesional",
                "institucion",
                "columna_3",
                "columna_4",
            ),
        )
        or dataset_title
    )
    if looks_like_header(name):
        return None

    service = service_for_provider(row, normalized)
    province = canonical.get("province") or first_text(normalized, ("provincia", "d_ugl_id", "columna_2"))
    ugl_value = canonical.get("ugl") or first_text(
        normalized,
        ("ugl", "c_ugl_id", "ugl_id", "cantidad_de_prestadores_por_ugl_y_modulo", "listado_de_centros_de_dia", "listado_de_prestadores_de_geriatria"),
    )
    if province and is_numeric_text(str(province)):
        province = province_from_ugl(first_text(normalized, ("ugl",)) or "")
    if not province:
        province = province_from_ugl(str(ugl_value or ""))
    locality = normalize_place_value(canonical.get("locality") or first_text(normalized, ("localidad", "columna_2")))
    province = normalize_province_value(province) or normalize_province_value(locality)
    if looks_like_header(service) or looks_like_header(province):
        return None
    address = canonical.get("address") or first_text(normalized, ("direccion", "domicilio"))
    latitude, longitude = location_coordinates(normalized, canonical)
    return {
        "name": name,
        "service": service,
        "province": province,
        "locality": locality,
        "zone": locality or province or province_from_ugl(str(ugl_value or "")),
        "address": address,
        "phone": canonical.get("phone") or first_text(normalized, ("telefono", "tel")),
        "ugl": str(ugl_value or ""),
        "latitude": latitude,
        "longitude": longitude,
        "has_coordinates": latitude is not None and longitude is not None,
        "source": dataset_title,
        "resource": resource_name,
        "downloaded_at": row.get("downloaded_at"),
        "source_last_modified": row.get("source_last_modified"),
    }


def service_for_provider(row: dict[str, Any], normalized: dict[str, Any]) -> str:
    dataset = row["dataset_title"]
    if "residencia" in dataset.lower():
        return "Residencias de larga estadia"
    if "centros de dia" in dataset.lower() or "centros de día" in dataset.lower():
        return "Centros de dia"
    return first_text(normalized, ("servicio", "modulo", "practica", "modulo_pami_desc", "columna_4")) or row["resource_name"]


def province_from_ugl(value: str) -> str | None:
    text = value.strip()
    if " - " in text:
        return text.split(" - ", 1)[1].strip()
    if "-" in text:
        return text.split("-", 1)[1].strip()
    return None


def normalize_label(value: Any) -> str:
    replacements = str.maketrans("ÁÉÍÓÚÜÑáéíóúüñ", "AEIOUUNaeiouun")
    return " ".join(str(value or "").translate(replacements).replace(".", " ").replace("-", " ").upper().split())


def looks_like_header(value: Any) -> bool:
    text = str(value or "").lower()
    return any(
        token in text
        for token in (
            "prestador cuit",
            "prestador desc",
            "modulo pami desc",
            "ugl desc",
            "d_ugl id",
            "etiquetas de",
            "total general",
            "ugl beneficiario",
            "sexo sexo",
            "suma de",
            "indicadores",
        )
    )


def summarize_locations(items: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "total": len(items),
        "pharmacies": sum(1 for item in items if item["kind"] == "Farmacia"),
        "vaccination_points": sum(1 for item in items if item["kind"] == "Punto de vacunacion"),
        "provinces": len({item["province"] for item in items if item.get("province")}),
        "localities": len({item["locality"] for item in items if item.get("locality")}),
        "geocoded": sum(1 for item in items if item.get("has_coordinates")),
    }


def province_pairs(items: list[dict[str, Any]], limit: int = 24) -> list[dict[str, Any]]:
    counts: dict[str, float] = {}
    for item in items:
        province = province_bucket(item.get("province")) or province_bucket(item.get("zone")) or province_bucket(item.get("locality"))
        if not province:
            continue
        counts[province] = counts.get(province, 0) + 1
    return top_pairs(counts, limit)


def province_bucket(value: Any) -> str | None:
    text = normalize_label(value)
    if not text or looks_like_header(text) or text == "SIN PROVINCIA":
        return None
    aliases = {
        "BUENOS AIRES": "BUENOS AIRES",
        "BUENOS AIRES PROVINCIA": "BUENOS AIRES",
        "AZUL": "BUENOS AIRES",
        "BAHIA BLANCA": "BUENOS AIRES",
        "CHIVILCOY": "BUENOS AIRES",
        "JUNIN": "BUENOS AIRES",
        "LA PLATA": "BUENOS AIRES",
        "LANUS": "BUENOS AIRES",
        "LUJAN": "BUENOS AIRES",
        "MAR DEL PLATA": "BUENOS AIRES",
        "MORON": "BUENOS AIRES",
        "QUILMES": "BUENOS AIRES",
        "FLORENCIO VARELA": "BUENOS AIRES",
        "SAN JUSTO": "BUENOS AIRES",
        "SAN MARTIN": "BUENOS AIRES",
        "CAPITAL": "CABA",
        "CAPITAL FEDERAL": "CABA",
        "CDAD BUENOS AIRES": "CABA",
        "CIUDAD AUTONOMA DE BUENOS AIRES": "CABA",
        "CIUDAD DE BUENOS AIRES": "CABA",
        "CABA": "CABA",
        "CORDOBA": "CORDOBA",
        "CÆRDOBA": "CORDOBA",
        "C RDOBA": "CORDOBA",
        "RIO CUARTO": "CORDOBA",
        "RûO CUARTO": "CORDOBA",
        "PUNILLA": "CORDOBA",
        "ENTRE RIOS": "ENTRE RIOS",
        "PARANA": "ENTRE RIOS",
        "CONCORDIA": "ENTRE RIOS",
        "SANTA FE": "SANTA FE",
        "SANTAFE": "SANTA FE",
        "ROSARIO": "SANTA FE",
        "MENDOZA": "MENDOZA",
        "TUCUMAN": "TUCUMAN",
        "CHACO": "CHACO",
        "CORRIENTES": "CORRIENTES",
        "RIO NEGRO": "RIO NEGRO",
        "SALTA": "SALTA",
        "SAN JUAN": "SAN JUAN",
        "SAN LUIS": "SAN LUIS",
        "SANTA CRUZ": "SANTA CRUZ",
        "SANTIAGO DEL ESTERO": "SANTIAGO DEL ESTERO",
        "SGO DEL ESTERO": "SANTIAGO DEL ESTERO",
        "SGO DEL ESTERO": "SANTIAGO DEL ESTERO",
        "TIERRA DEL FUEGO": "TIERRA DEL FUEGO",
        "TIERRA DEL FUEGO NORTE": "TIERRA DEL FUEGO",
        "CATAMARCA": "CATAMARCA",
        "VALLE VIEJO": "CATAMARCA",
        "CHUBUT": "CHUBUT",
        "FORMOSA": "FORMOSA",
        "JUJUY": "JUJUY",
        "LA PAMPA": "LA PAMPA",
        "LA RIOJA": "LA RIOJA",
        "MISIONES": "MISIONES",
        "NEUQUEN": "NEUQUEN",
    }
    return aliases.get(text)


def normalize_province_value(value: Any) -> str | None:
    return province_bucket(value)


def normalize_place_value(value: Any) -> str | None:
    text = normalize_label(value)
    if not text or looks_like_header(text):
        return None
    aliases = {
        "CDAD BUENOS AIRES": "CABA",
        "CIUDAD AUTONOMA DE BUENOS AIRES": "CABA",
        "CIUDAD DE BUENOS AIRES": "CABA",
        "CAPITAL FEDERAL": "CABA",
        "CÆRDOBA": "CORDOBA",
        "RûO CUARTO": "RIO CUARTO",
        "SGO DEL ESTERO": "SANTIAGO DEL ESTERO",
        "SGO DEL ESTERO": "SANTIAGO DEL ESTERO",
    }
    return aliases.get(text, text)


def distinct_filters(items: list[dict[str, Any]], fields: tuple[str, ...]) -> dict[str, list[str]]:
    filters: dict[str, list[str]] = {}
    for field in fields:
        values = set()
        for item in items:
            raw_value = item.get(field)
            if not raw_value or looks_like_header(raw_value):
                continue
            if field == "province":
                value = normalize_province_value(raw_value)
            elif field in {"locality", "zone"}:
                value = normalize_place_value(raw_value)
            else:
                value = str(raw_value).strip()
            if value:
                values.add(value)
        limit = 500 if field not in {"locality", "zone"} else 5000
        filters[field] = sorted(values)[:limit]
    return filters


def indicator_filters(items: list[dict[str, Any]]) -> dict[str, list[str]]:
    datasets = sorted({item["dataset"] for item in items if item.get("dataset")})
    categories = sorted({
        item["category"]
        for item in items
        if item.get("category")
        and not is_age_band(item["category"])
        and not province_bucket(item["category"])
        and normalize_label(item["category"]) not in {"TOTAL", "TOTAL GENERAL"}
    })
    ages = sorted({item["age"] for item in items if item.get("age")}, key=age_sort_key)
    zones = set()
    for item in items:
        if not item.get("zone") or normalize_label(item["zone"]) in {"TOTAL", "ALTAS", "TOTAL GENERAL"}:
            continue
        zone = normalize_place_value(item["zone"])
        if zone:
            zones.add(zone)
    return {
        "dataset": datasets[:500],
        "category": categories[:500],
        "age": ages[:500],
        "zone": sorted(zones)[:500],
    }


def age_sort_key(value: str) -> tuple[int, str]:
    match = re.search(r"\d{1,3}", str(value))
    return (int(match.group(0)) if match else 999, str(value))


def first_text(data: dict[str, Any], keys: tuple[str, ...]) -> str | None:
    for key in keys:
        value = data.get(key)
        if value is not None and str(value).strip():
            return str(value).strip()
    return None


def first_number(data: dict[str, Any], keys: tuple[str, ...]) -> float | None:
    for key in keys:
        value = data.get(key)
        if isinstance(value, (int, float)):
            return float(value)
        if isinstance(value, str):
            try:
                return float(value.replace(".", "").replace(",", "."))
            except ValueError:
                continue
    return None


def location_coordinates(data: dict[str, Any], canonical: dict[str, Any]) -> tuple[float | None, float | None]:
    lat_candidates = coordinate_candidates(
        canonical.get("latitude"),
        data.get("latitud"),
        data.get("latitude"),
        data.get("y_id"),
        data.get("coord_y"),
    )
    lon_candidates = coordinate_candidates(
        canonical.get("longitude"),
        data.get("longitud"),
        data.get("longitude"),
        data.get("x_id"),
        data.get("coord_x"),
    )
    latitude = next((value for value in lat_candidates if -56 <= value <= -21), None)
    longitude = next((value for value in lon_candidates if -75 <= value <= -53), None)

    if latitude is None:
        latitude = next((value for value in lon_candidates if -56 <= value <= -21), None)
    if longitude is None:
        longitude = next((value for value in lat_candidates if -75 <= value <= -53), None)
    return latitude, longitude


def coordinate_candidates(*values: Any) -> list[float]:
    candidates = []
    for value in values:
        number = money_value(value)
        if number is not None and number != 0:
            candidates.append(number)
    return candidates


def money_value(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).replace("$", "").replace(" ", "").strip()
    try:
        if "," in text:
            return float(text.replace(".", "").replace(",", "."))
        return float(text)
    except ValueError:
        return None


def matches_copay_filter(value: float | None, selected: str) -> bool:
    if not selected:
        return True
    if value is None:
        return False
    start_text, _, end_text = selected.partition("-")
    start = float(start_text) if start_text else None
    end = float(end_text) if end_text else None
    if start is not None and value < start:
        return False
    if end is not None and value > end:
        return False
    return True


def numeric_values(data: dict[str, Any]) -> list[float]:
    values: list[float] = []
    for key, value in data.items():
        if key == "_canonical":
            continue
        if isinstance(value, (int, float)):
            values.append(float(value))
    return values


def top_pairs(values: dict[str, float], limit: int) -> list[dict[str, Any]]:
    return [
        {"label": label, "value": round(value)}
        for label, value in sorted(values.items(), key=lambda item: item[1], reverse=True)[:limit]
    ]


def is_numeric_text(value: str) -> bool:
    text = value.strip().replace(".", "").replace(",", "").replace("-", "")
    return bool(text) and text.isdigit()


app.mount("/assets", StaticFiles(directory=frontend_dir), name="assets")


@app.get("/{path:path}", include_in_schema=False)
def frontend(path: str = "") -> FileResponse:
    requested = frontend_dir / path
    if path and requested.exists() and requested.is_file():
        return FileResponse(requested)
    return FileResponse(frontend_dir / "index.html")
