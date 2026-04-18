import csv
import hashlib
import io
import zipfile
from datetime import date, datetime, time
from typing import Any
from urllib.parse import urljoin, urlparse

import httpx
import openpyxl
import xlrd
from bs4 import BeautifulSoup
from charset_normalizer import from_bytes
from psycopg.types.json import Jsonb

from .db import get_conn
from .normalize import detect_topic, normalize_row, row_hash, search_text
from .settings import get_settings


SUPPORTED_FORMATS = {"CSV", "XLS", "XLSX"}


def parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    value = value.strip()
    formats = (
        "%Y-%m-%dT%H:%M:%S.%f",
        "%Y-%m-%dT%H:%M:%S",
        "%m/%d/%Y %H:%M:%S",
        "%d/%m/%Y %H:%M:%S",
    )
    for fmt in formats:
        try:
            return datetime.strptime(value, fmt)
        except ValueError:
            continue
    return None


class PamiIngestor:
    def __init__(self) -> None:
        self.settings = get_settings()

    async def run(self) -> dict[str, Any]:
        async with httpx.AsyncClient(follow_redirects=True, timeout=90) as client:
            allowed = await self._discover_dataset_ids(client)
            packages = await self._fetch_packages(client)

            stats = {
                "datasets_discovered": len(allowed),
                "datasets_loaded": 0,
                "resources_seen": 0,
                "resources_imported": 0,
                "resources_skipped": 0,
                "rows_imported": 0,
                "errors": [],
            }

            for package in packages:
                if package["id"] not in allowed and package["name"] not in allowed:
                    continue
                stats["datasets_loaded"] += 1
                self._upsert_dataset(package)
                for resource in package.get("resources", []):
                    stats["resources_seen"] += 1
                    result = await self._handle_resource(client, package, resource)
                    stats[result["status"]] += 1
                    stats["rows_imported"] += result.get("rows", 0)
                    if result.get("error"):
                        stats["errors"].append(result["error"])
            return stats

    async def _discover_dataset_ids(self, client: httpx.AsyncClient) -> set[str]:
        ids: set[str] = set()
        for page in self.settings.catalog_pages:
            response = await client.get(page)
            response.raise_for_status()
            soup = BeautifulSoup(response.text, "html.parser")
            for link in soup.find_all("a", href=True):
                href = link["href"]
                if "/dataset/" not in href or "/resource/" in href or "/archivo/" in href:
                    continue
                path = urlparse(urljoin(page, href)).path.rstrip("/")
                slug = path.rsplit("/", 1)[-1]
                if slug and slug != "dataset":
                    ids.add(slug)
        return ids

    async def _fetch_packages(self, client: httpx.AsyncClient) -> list[dict[str, Any]]:
        response = await client.get(f"{self.settings.ckan_api_url}/package_search", params={"rows": 100})
        response.raise_for_status()
        payload = response.json()
        if not payload.get("success"):
            raise RuntimeError("CKAN package_search no devolvio success=true")
        return payload["result"]["results"]

    def _upsert_dataset(self, package: dict[str, Any]) -> None:
        organization = (package.get("organization") or {}).get("title")
        topic = detect_topic(package.get("title", ""), package.get("notes"), organization)
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO datasets (
                    id, slug, title, notes, organization, topic, source_url, license_title,
                    metadata_modified, discovered_from, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now())
                ON CONFLICT (id) DO UPDATE SET
                    slug = EXCLUDED.slug,
                    title = EXCLUDED.title,
                    notes = EXCLUDED.notes,
                    organization = EXCLUDED.organization,
                    topic = EXCLUDED.topic,
                    source_url = EXCLUDED.source_url,
                    license_title = EXCLUDED.license_title,
                    metadata_modified = EXCLUDED.metadata_modified,
                    discovered_from = EXCLUDED.discovered_from,
                    updated_at = now()
                """,
                (
                    package["id"],
                    package["name"],
                    package.get("title") or package["name"],
                    package.get("notes"),
                    organization,
                    topic,
                    self._dataset_url(package),
                    package.get("license_title"),
                    parse_dt(package.get("metadata_modified")),
                    self.settings.catalog_pages,
                ),
            )
            conn.commit()

    async def _handle_resource(
        self, client: httpx.AsyncClient, package: dict[str, Any], resource: dict[str, Any]
    ) -> dict[str, Any]:
        resource_format = (resource.get("format") or "").upper()
        url = self._resource_url(resource)
        self._upsert_resource(package["id"], resource, "pending")

        if resource_format not in SUPPORTED_FORMATS or not url:
            self._mark_resource(resource["id"], "skipped", 0, None, "Formato no tabular o URL vacia")
            return {"status": "resources_skipped", "rows": 0}

        try:
            response = await client.get(url)
            response.raise_for_status()
            content = response.content
            digest = hashlib.sha256(content).hexdigest()
            if self._is_unchanged(resource["id"], digest, resource.get("last_modified")):
                self._mark_resource(resource["id"], "unchanged", None, digest, None)
                return {"status": "resources_skipped", "rows": 0}

            rows = list(self._parse_rows(content, resource_format))
            self._replace_records(package, resource, rows, digest)
            return {"status": "resources_imported", "rows": len(rows)}
        except Exception as exc:
            message = f"{package.get('title')} / {resource.get('name')}: {exc}"
            self._mark_resource(resource["id"], "error", 0, None, message)
            return {"status": "resources_skipped", "rows": 0, "error": message}

    def _parse_rows(self, content: bytes, resource_format: str) -> list[dict[str, Any]]:
        if resource_format == "CSV":
            return self._parse_delimited_rows(content)

        try:
            workbook = openpyxl.load_workbook(io.BytesIO(content), data_only=True, read_only=True)
            sheet = workbook.active
            rows_iter = sheet.iter_rows(values_only=True)
            headers = [
                str(value).strip() if value is not None else f"columna_{index + 1}"
                for index, value in enumerate(next(rows_iter))
            ]
            rows = []
            for values in rows_iter:
                if not any(value is not None and str(value).strip() for value in values):
                    continue
                rows.append({headers[index]: self._json_safe(value) for index, value in enumerate(values)})
            return rows
        except zipfile.BadZipFile:
            try:
                workbook = xlrd.open_workbook(file_contents=content)
            except Exception:
                return self._parse_delimited_rows(content)
            sheet = workbook.sheet_by_index(0)
            headers = [
                str(sheet.cell_value(0, index)).strip() or f"columna_{index + 1}"
                for index in range(sheet.ncols)
            ]
            rows = []
            for row_index in range(1, sheet.nrows):
                values = [self._xlrd_value(sheet, row_index, col_index, workbook) for col_index in range(sheet.ncols)]
                if not any(value is not None and str(value).strip() for value in values):
                    continue
                rows.append({headers[index]: values[index] for index in range(sheet.ncols)})
            return rows

    def _replace_records(
        self, package: dict[str, Any], resource: dict[str, Any], rows: list[dict[str, Any]], digest: str
    ) -> None:
        with get_conn() as conn:
            with conn.transaction():
                conn.execute("DELETE FROM records WHERE resource_id = %s", (resource["id"],))
                for index, raw in enumerate(rows, start=1):
                    normalized = normalize_row(raw)
                    text = search_text(
                        package.get("title"),
                        package.get("notes"),
                        (package.get("organization") or {}).get("title"),
                        resource.get("name"),
                        resource.get("description"),
                        normalized,
                    )
                    conn.execute(
                        """
                        INSERT INTO records (
                            dataset_id, resource_id, row_hash, row_number, raw, normalized, search_text
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (resource_id, row_hash) DO NOTHING
                        """,
                        (
                            package["id"],
                            resource["id"],
                            row_hash(normalized),
                            index,
                            Jsonb({key: self._json_safe(value) for key, value in raw.items()}),
                            Jsonb(normalized),
                            text,
                        ),
                    )
                conn.execute(
                    """
                    UPDATE resources
                    SET status = 'imported',
                        row_count = %s,
                        content_hash = %s,
                        downloaded_at = now(),
                        error = NULL,
                        updated_at = now()
                    WHERE id = %s
                    """,
                    (len(rows), digest, resource["id"]),
                )

    def _upsert_resource(self, dataset_id: str, resource: dict[str, Any], status: str) -> None:
        with get_conn() as conn:
            conn.execute(
                """
                INSERT INTO resources (
                    id, dataset_id, name, description, format, mimetype, url, size_bytes,
                    source_last_modified, status, updated_at
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now())
                ON CONFLICT (id) DO UPDATE SET
                    dataset_id = EXCLUDED.dataset_id,
                    name = EXCLUDED.name,
                    description = EXCLUDED.description,
                    format = EXCLUDED.format,
                    mimetype = EXCLUDED.mimetype,
                    url = EXCLUDED.url,
                    size_bytes = EXCLUDED.size_bytes,
                    source_last_modified = EXCLUDED.source_last_modified,
                    status = EXCLUDED.status,
                    updated_at = now()
                """,
                (
                    resource["id"],
                    dataset_id,
                    resource.get("name") or resource["id"],
                    resource.get("description"),
                    resource.get("format"),
                    resource.get("mimetype"),
                    self._resource_url(resource),
                    resource.get("size"),
                    parse_dt(resource.get("last_modified") or resource.get("modified")),
                    status,
                ),
            )
            conn.commit()

    def _mark_resource(
        self,
        resource_id: str,
        status: str,
        row_count: int | None,
        digest: str | None,
        error: str | None,
    ) -> None:
        with get_conn() as conn:
            conn.execute(
                """
                UPDATE resources
                SET status = %s,
                    row_count = COALESCE(%s, row_count),
                    content_hash = COALESCE(%s, content_hash),
                    downloaded_at = CASE WHEN %s::text IS NOT NULL THEN now() ELSE downloaded_at END,
                    error = %s,
                    updated_at = now()
                WHERE id = %s
                """,
                (status, row_count, digest, digest, error, resource_id),
            )
            conn.commit()

    def _is_unchanged(self, resource_id: str, digest: str, source_last_modified: str | None) -> bool:
        with get_conn() as conn:
            row = conn.execute(
                "SELECT content_hash, source_last_modified FROM resources WHERE id = %s",
                (resource_id,),
            ).fetchone()
        if not row or row["content_hash"] != digest:
            return False
        parsed = parse_dt(source_last_modified)
        return parsed is None or row["source_last_modified"] == parsed

    def _dataset_url(self, package: dict[str, Any]) -> str:
        url = package.get("url") or ""
        if "datos.pami" in url:
            return url.replace("http://", "https://")
        return f"https://datos.pami.org.ar/dataset/{package['name']}"

    def _resource_url(self, resource: dict[str, Any]) -> str:
        url = resource.get("accessURL") or resource.get("url") or ""
        return url.replace("http://", "https://") if "datos.pami" in url else url

    def _parse_delimited_rows(self, content: bytes) -> list[dict[str, Any]]:
        match = from_bytes(content).best()
        text = str(match) if match else content.decode("utf-8", errors="replace")
        delimiter = self._detect_delimiter(text)
        rows = list(csv.reader(io.StringIO(text), delimiter=delimiter))
        header_index = self._detect_header_index(rows)
        if header_index is None:
            return []

        headers = [
            str(value).strip() if value and str(value).strip() else f"columna_{index + 1}"
            for index, value in enumerate(rows[header_index])
        ]
        parsed = []
        for values in rows[header_index + 1 :]:
            if not any(str(value).strip() for value in values):
                continue
            parsed.append(
                {
                    headers[index] if index < len(headers) else f"columna_{index + 1}": value
                    for index, value in enumerate(values)
                }
            )
        return parsed

    def _detect_delimiter(self, text: str) -> str:
        lines = [line for line in text.splitlines()[:40] if line.strip()]
        candidates = [",", ";", "|", "\t"]
        scores = []
        for delimiter in candidates:
            widths = [len(next(csv.reader([line], delimiter=delimiter))) for line in lines]
            useful_widths = [width for width in widths if width > 1]
            scores.append((len(useful_widths), max(useful_widths, default=1), delimiter))
        return max(scores)[2]

    def _detect_header_index(self, rows: list[list[str]]) -> int | None:
        best_index = None
        best_score = 0
        for index, row in enumerate(rows[:25]):
            cells = [str(value).strip() for value in row]
            non_empty = [value for value in cells if value]
            if len(non_empty) < 2:
                continue
            text = " ".join(non_empty).lower()
            keyword_score = sum(
                1
                for keyword in (
                    "provincia",
                    "localidad",
                    "domicilio",
                    "direccion",
                    "farmacia",
                    "vacun",
                    "ugl",
                    "nombre",
                )
                if keyword in text
            )
            score = len(non_empty) + keyword_score * 3
            if score > best_score:
                best_score = score
                best_index = index
        return best_index

    def _json_safe(self, value: Any) -> Any:
        if isinstance(value, (datetime, date, time)):
            return value.isoformat()
        return value

    def _xlrd_value(self, sheet: Any, row_index: int, col_index: int, workbook: Any) -> Any:
        cell = sheet.cell(row_index, col_index)
        if cell.ctype == xlrd.XL_CELL_DATE:
            try:
                return xlrd.xldate_as_datetime(cell.value, workbook.datemode).isoformat()
            except Exception:
                return cell.value
        if cell.ctype == xlrd.XL_CELL_EMPTY:
            return None
        return cell.value
