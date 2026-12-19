# FrutiNovelas Studio

Panel privado personal de Jonnathan para NYC Frutiss, Fruti-Novela y La Casa de las Frutas.

- Marcador de vistas por plataforma: YouTube, Facebook, Instagram y TikTok.
- Ficha por video y serie, con el primer video que pegó marcado como **modelo**.
- Curva de retención segundo a segundo (canvas), comparable contra el modelo.
- Cola de prompts editable: borrador → aprobado → generando → listo → publicado.
- Registro de publicación con enlaces.
- Sala de agentes Muse / OpenAI, con encargo copiable para ChatGPT.
- **Spider cada 10 minutos**: lee en vivo el RSS público de YouTube (@FrutiNovelasTVHD) y actualiza vistas/likes por ID de video; acumula el historial en `data/db.json` sin borrar lo anterior.
- **Ingest para Muse**: Facebook/Instagram/TikTok entran por `POST /api/ingest` con token, cuando Muse los lee con sus conectores.
- Login con clave. Sin dependencias externas: solo módulos nativos de Node.js.

## Ejecutar local

```bash
PANEL_PASSWORD=tu-clave INGEST_TOKEN=tu-token npm start
# http://localhost:3000
```

Sin `PANEL_PASSWORD`, la clave por defecto es `cambiar` (solo para pruebas).

## API REST

Todas las rutas (salvo `/health` y el login) exigen sesión.

| Método | Ruta | Qué hace |
|---|---|---|
| POST | `/api/login` | Inicia sesión con `{ "password": "..." }` |
| POST | `/api/logout` | Cierra sesión |
| GET | `/api/stats` | Plataformas, totales, meta e historial de la spider |
| GET | `/api/videos` | Videos por serie con métricas y retención |
| GET / POST | `/api/prompts` | Lista / crea prompts |
| PATCH / DELETE | `/api/prompts/:id` | Edita estado o borra un prompt |
| GET / POST | `/api/publications` | Registro de publicación |
| POST | `/api/spider/run` | Ejecuta la spider ahora (YouTube en vivo) |
| POST | `/api/ingest` | Empuja cifras (header `x-ingest-token`); sin `INGEST_TOKEN` responde 503 |
| GET | `/api/agents/brief` | Encargo copiable para OpenAI + respuestas guardadas |

## Despliegue en Hostinger (app Node.js)

1. Sube este proyecto a un repositorio de GitHub (sin claves reales; `.env` está en `.gitignore`).
2. En Hostinger: **Sitios web → Crear sitio → App web en Node.js**.
3. Elige el dominio (p. ej. `frutinovelasstudio.com`) y conecta el repositorio de GitHub.
4. Configura:
   - **Comando de inicio:** `npm start` (o `node server.js`)
   - **Puerto:** el que asigne Hostinger; la app lee `process.env.PORT` y por defecto usa `3000`.
   - **Variables de entorno:** `PANEL_PASSWORD` con una clave fuerte y privada, e `INGEST_TOKEN` con un token secreto para Muse.
5. Despliega y entra a tu dominio: te pedirá la clave del panel.
6. Cada vez que subas cambios a GitHub, Hostinger puede redesplegar la app.

### Notas

- Los datos viven en `data/db.json`. En algunos planes el sistema de archivos puede reiniciarse al redesplegar: haz copia de ese archivo antes de redesplegar, o muévelo a una base de datos cuando el panel crezca.
- La spider lee YouTube en vivo por RSS público (vistas y likes por video; no da suscriptores ni retención). Facebook/Instagram/TikTok no tienen lectura directa aquí: Muse los lee con sus conectores y empuja las cifras a `/api/ingest`. El dashboard muestra por plataforma: en vivo, vía Muse o pendiente, con hora de la última lectura.
- Nunca pongas claves de API en el frontend ni en GitHub: solo en variables de entorno del servidor.

## Ingest (ejemplo)

```bash
curl -X POST https://TU-DOMINIO/api/ingest \
  -H 'Content-Type: application/json' -H 'x-ingest-token: TU_TOKEN' \
  -d '{"platform":"facebook","account":"De Cero a Manhattan","followers":9,"views":970,"videos":[{"id":"nyc-cap2","platformId":"1184366360616483","views":970,"likes":8,"retention":[100,71,46]}],"note":"lectura Muse"}'
```
