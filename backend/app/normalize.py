import hashlib
import json
import re
import unicodedata
from decimal import Decimal, InvalidOperation
from typing import Any


TOPIC_RULES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("medicamentos", ("medicamento", "laboratorio", "droga", "farmacia")),
    ("prestadores", ("prestador", "prestacion medica", "nomenclador", "practica medica")),
    ("vacunacion", ("vacunacion", "vacuna", "antigripal")),
    ("afiliados", ("afiliado", "padron", "beneficio")),
    ("compras", ("compra", "contratacion", "licitacion", "adjudicacion", "presupuesto")),
    ("prestaciones-sociales", ("residencia", "centro de dia", "centro de jubilado", "prosar")),
    ("recetas", ("receta",)),
    ("institucional", ("ugl", "agencia", "consejo", "institucional")),
)


CANONICAL_FIELDS: dict[str, tuple[str, ...]] = {
    "name": ("nombre", "razon_social", "profesional", "institucion", "farmacia", "marca", "descripcion"),
    "drug": ("droga", "monodroga", "principio_activo"),
    "laboratory": ("laboratorio",),
    "presentation": ("presentacion",),
    "price": ("precio", "pvp", "importe", "valor", "monto", "copago"),
    "coverage": ("cobertura",),
    "province": ("provincia",),
    "locality": ("localidad", "ciudad", "municipio"),
    "address": ("domicilio", "direccion", "calle"),
    "phone": ("telefono", "tel", "contacto"),
    "ugl": ("ugl", "unidad_de_gestion_local"),
    "year": ("anio", "ano", "periodo"),
    "latitude": ("latitud", "latitude", "y_id", "coord_y"),
    "longitude": ("longitud", "longitude", "x_id", "coord_x"),
}


def strip_accents(value: str) -> str:
    return "".join(
        char for char in unicodedata.normalize("NFKD", value) if not unicodedata.combining(char)
    )


def slug_key(value: str) -> str:
    clean = strip_accents(str(value)).lower().strip()
    clean = re.sub(r"[^a-z0-9]+", "_", clean)
    return clean.strip("_") or "campo"


def normalize_value(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return value
    text = str(value).strip()
    if not text:
        return None
    text = re.sub(r"\s+", " ", text)
    number_text = text.replace("$", "").replace(" ", "")
    if re.fullmatch(r"-?\d{1,3}(\.\d{3})*(,\d+)?|-?\d+(,\d+)?", number_text):
        try:
            return float(Decimal(number_text.replace(".", "").replace(",", ".")))
        except InvalidOperation:
            return text
    return text


def normalize_row(row: dict[str, Any]) -> dict[str, Any]:
    normalized: dict[str, Any] = {}
    key_counts: dict[str, int] = {}
    for key, value in row.items():
        base_key = slug_key(key)
        count = key_counts.get(base_key, 0)
        key_counts[base_key] = count + 1
        final_key = base_key if count == 0 else f"{base_key}_{count + 1}"
        normalized[final_key] = normalize_value(value)

    canonical: dict[str, Any] = {}
    for target, aliases in CANONICAL_FIELDS.items():
        for alias in aliases:
            for key, value in normalized.items():
                if value is not None and (key == alias or alias in key):
                    canonical[target] = value
                    break
            if target in canonical:
                break
    if canonical:
        normalized["_canonical"] = canonical
    return normalized


def row_hash(normalized: dict[str, Any]) -> str:
    payload = json.dumps(normalized, sort_keys=True, ensure_ascii=False, default=str)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def search_text(*parts: Any) -> str:
    flattened: list[str] = []
    for part in parts:
        if part is None:
            continue
        if isinstance(part, dict):
            flattened.extend(str(value) for value in part.values() if value is not None)
        elif isinstance(part, (list, tuple)):
            flattened.extend(str(value) for value in part if value is not None)
        else:
            flattened.append(str(part))
    return " ".join(flattened)


def detect_topic(title: str, notes: str | None, organization: str | None) -> str:
    title_text = strip_accents((title or "").lower())
    if "farmacia" in title_text and "medicamento" not in title_text:
        return "farmacias"
    haystack = strip_accents(" ".join([title or "", notes or "", organization or ""]).lower())
    for topic, needles in TOPIC_RULES:
        if any(needle in haystack for needle in needles):
            return topic
    return "otros"
