# InfoPAMI

InfoPAMI es una app local para consultar, cruzar y visualizar datasets oficiales publicados en:

- https://datos.pami.org.ar/dataset?page=1
- https://datos.pami.org.ar/dataset?page=2

La ingesta sigue este flujo:

1. Scheduler diario.
2. Descubrimiento de datasets desde las dos paginas del catalogo.
3. Descarga de recursos tabulares oficiales CSV/XLS/XLSX del portal PAMI.
4. Validacion por fecha de origen y hash SHA-256 del archivo.
5. Parseo, normalizacion de columnas y extraccion de campos canonicos.
6. Upsert de datasets/recursos en PostgreSQL y reemplazo de filas cuando cambia el hash.
7. Indexacion full text y trigram para busqueda.
8. API propia y frontend local.

## Que permite consultar

- Medicamentos: comparador por droga base, marca, laboratorio, precio, copago y cobertura.
- Farmacias y vacunacion: mapa local por provincia, localidad o UGL, con exportacion operativa.
- Prestadores: directorio por servicio, zona, localidad y provincia.
- Afiliados: indicadores territoriales por edades, categorias y zonas.
- Campanas de vacunacion: puntos, zonas y dosis agregadas por periodo.

## Requisitos

- Docker Desktop
- Conexion a internet para la primera ingesta

## Ejecutar

```powershell
docker compose up --build
```

Abrir:

```text
http://localhost:18080
```

La primera ingesta se dispara al iniciar el contenedor `api`. Tambien se puede ejecutar manualmente desde el boton **Actualizar datos** o con:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:18080/api/ingest
```

## API

- `GET /api/health`: estado de la app y ultima ingesta.
- `POST /api/ingest`: dispara una ingesta en segundo plano.
- `GET /api/topics`: topicos detectados y conteos.
- `GET /api/datasets?topic=medicamentos`: datasets por topico.
- `GET /api/resources?dataset_id=...`: recursos importados.
- `GET /api/search?q=rosario&topic=farmacias`: busqueda en registros normalizados.
- `GET /api/ideas`: ideas de uso basadas en los topicos del catalogo.

## Topicos utiles

- Medicamentos: cobertura, copagos, laboratorios y rankings de consumo.
- Farmacias: ubicacion y busqueda territorial de farmacias que dispensan PAMI.
- Prestadores: instituciones, profesionales, residencias y servicios.
- Vacunacion: dosis aplicadas y puntos de vacunacion.
- Afiliados: padron, altas y uso de prestaciones por UGL.

## Notas

- La app no usa fuentes externas para los datos de consulta: solo descubre datasets desde las dos paginas indicadas y resuelve sus recursos dentro del portal oficial de PAMI.
- Los CSV se procesan directamente. Tambien se aceptan XLS/XLSX oficiales del mismo catalogo porque algunos datasets publicados en esas paginas no tienen CSV equivalente visible.
- PostgreSQL se publica en `localhost:55433` para evitar conflictos con instalaciones locales.

## Licencia

MIT. Ver `LICENSE`.
