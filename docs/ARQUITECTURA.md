# Arquitectura de SuitHov

## Visión general

```
┌──────────────────────────── SuitHov (Tauri 2) ────────────────────────────┐
│  Frontend (React 18 + TS + Vite, WebView2)                                │
│   AppContext ── vistas ── componentes ── i18n es/en/zh ── MarkdownView     │
│        │  invoke() / eventos                                               │
│  ──────┼───────────────────────────────────────────────────────────────   │
│  Backend (Rust)                                                            │
│   commands.rs ── state.rs ── github.rs ── catalog.rs                       │
│        │            │            │                                         │
│        │            ├─ translations.rs + langpacks/*.json                  │
│        │            ├─ installer.rs (descarga, hash, NSIS/MSI/ZIP, QR)     │
│        │            ├─ updater.rs (autoactualización, abrir, desinstalar)  │
│        │            ├─ system.rs (Registro, detección, notificaciones)     │
│        │            └─ tray.rs (ventana bajo demanda, bandeja)             │
│        └─ hilo de fondo (cada 45 s decide si toca comprobar)               │
└────────────────────────────────────────────────────────────────────────────┘
```

- **Sin backend remoto**: todo el estado vive en el equipo del usuario.
- **Sin autenticación**: las peticiones a GitHub son anónimas.
- **Ventana bajo demanda**: `create: false` en `tauri.conf.json`; la ventana la
  crea el hilo trabajador de `tray.rs`.

## Módulos Rust

| Módulo | Responsabilidad |
| --- | --- |
| `models.rs` | Modelos serde en `camelCase` compartidos con TypeScript. |
| `catalog.rs` | Lógica pura: fusión de nombres `-Releases`, clasificación de activos por plataforma/tipo, orden y «preferido», comparación de versiones tolerante, parseo de `SHA256SUMS.txt`, saneado de nombres, categorías, descripciones curadas, URLs de iconos, extractos de notas. |
| `github.rs` | Cliente `reqwest` bloqueante con rustls. Caché HTTP persistente por URL con ETag; nunca añade `Authorization`. Descarga lista de repos (paginada), releases (5 por repo) y READMEs. `assemble_catalog` es una función pura que fusiona repos, releases y READMEs y se prueba con datos simulados. `--build-seed` reutiliza esta lógica. |
| `state.rs` | `AppState`: ajustes, catálogo, caché HTTP, apps instaladas, avisos notificados, paquetes de idioma, trabajo activo y refresh lock. Implementa el refresco con ventana de 10 min, sincronización con el Registro, cálculo de actualizaciones, deduplicación de notificaciones, traducción cacheada por firma de paquete y gestión de caché. |
| `system.rs` | Inicio con Windows (`HKCU\...\Run`), flags `--startup/--minimized/--hidden`, detección de apps en las tres ramas de `Uninstall` del Registro, extracción de ejecutable desde `DisplayIcon`/`InstallLocation`, fusión segura del estado instalado, notificaciones y `EmptyWorkingSet`. |
| `installer.rs` | Cliente de descarga con progreso y cancelación; verificación SHA-256 (digest de GitHub o `SHA256SUMS.txt`); validación estricta de URLs; modos de instalación NSIS/MSI/MSIX/ZIP portable; extracción ZIP segura; búsqueda de ejecutable portable; accesos directos; QR SVG local (crate `qrcode`); guards de borrado. |
| `updater.rs` | Descarga y verificación del instalador NSIS de SuitHov, generación del script PowerShell desacoplado, cierre programado, apertura de apps, desinstalación portable/registro. |
| `translations.rs` | Detección de idioma, carga y firma de paquetes, tokenizador Markdown, frases/palabras, respaldo sin tildes sin colisiones, segmentación Han, render con reglas de espaciado y puntuación. |
| `tray.rs` | Hilo único que serializa mostrar/ocultar/alternar; creación de la ventana desde la configuración; destrucción de ventana + WebView2 al ocultar; `EmptyWorkingSet` diferido; menú de bandeja; antirrebote de 350 ms. |
| `commands.rs` | 24 comandos IPC. Todos validan sus entradas; los bloqueantes corren en `spawn_blocking`. |
| `lib.rs` | Builder de Tauri, plugins (instancia única, notificaciones, estado de ventana), setup, `RunEvent`, hilo de fondo y `--build-seed`. |

## Flujo de arranque

1. `main` comprueba `--build-seed`; si no, llama a `run()`.
2. `AppState::initialize` crea carpetas, limpia `%TEMP%\SuitHov\{staging,updates}`,
   carga ajustes/estado/caché HTTP/paquetes y elige catálogo cacheado o semilla.
   Sincroniza las apps instaladas con el Registro.
3. Si los argumentos incluyen `--startup`, `--minimized`, `--minimised` o
   `--hidden`, o el ajuste `startMinimized` está activo (y no se definió
   `SUITHOV_FORCE_SHOW`), **no se crea la ventana**. Se recorta el working set y
   queda solo el proceso Rust + bandeja.
4. En arranque normal se crea la ventana oculta. El frontend llama a
   `bootstrap()`, pinta la interfaz y avisa con `frontend_ready()`: entonces
   `tray::show_main` la muestra y enfoca (evita el destello blanco).
5. El frontend llama a `refresh_catalog(false)`: si la caché tiene menos de 10
   minutos no hay red; si no, se sincroniza con ETag y se actualizan avisos.
6. El hilo de fondo despierta cada 45 s; si `checkedAt` superó el intervalo
   configurado (o falló y pasaron 30 min), ejecuta el refresco y emite
   `catalog://updated`.

## Ciclo de vida de la ventana y la bandeja

- `CloseRequested`: si `closeToTray` está activo y no se está saliendo, se
  previene el cierre y se encola `Hide`. El hilo trabajador oculta, destruye la
  ventana (WebView2 termina) y marca `tray_hidden`. `RunEvent::ExitRequested`
  impide que la app termine mientras `tray_hidden && !shutting_down`.
- Clic en bandeja o segunda instancia: se encola `Show`. Si no hay ventana, se
  crea con `WebviewWindowBuilder::from_config`; se muestra, se trae al frente y
  se enfoca. El frontend se recarga desde la caché local.
- `tray::quit_app`: marca `shutting_down`, oculta ventanas y llama a `exit(0)`.

## Catálogo y cuota de GitHub

- Repos: `GET /users/Hovilden/repos?per_page=100&type=owner&sort=updated` con
  paginación hasta 5 páginas; se filtran `private`, `fork` y dueños distintos de
  `Hovilden` (comparación sin distinguir mayúsculas).
- Releases: `GET /repos/Hovilden/<repo>/releases?per_page=5`. Se ignoran
  borradores y preestrenos. Si un repo falla, se conservan las releases
  anteriores de esa app y se añade un aviso.
- README: `raw.githubusercontent.com/.../README.md` (con variantes de
  mayúsculas). Se cachea con ETag; si falla la red se usa la copia previa.
- Caché HTTP: `http_cache.json` guarda `url -> { etag, body, fetched_at }`. Si
  GitHub responde 304 se reutiliza el cuerpo. Un 403/429 con cuota agotada se
  convierte en `FetchError { rate_limited: true, rate_reset }`; el catálogo
  anterior se mantiene y la UI muestra banner + cuota 0/60 + hora de renovación.
- Fusión `-Releases`: el identificador de app quita el sufijo; el repo principal
  aporta metadatos y el repo `-Releases` aporta releases/README si el principal
  no los tiene. Si solo existe `-Releases`, se sintetiza la app con ese nombre.
- Actualizaciones: `version_gt(latest.version, installed.version)` con parser
  tolerante (preestrenos menores, `1.2 == 1.2.0`). Se elige el mejor activo
  instalable de Windows como `assetId`.
- Avisos: `PersistedState.notified_updates[app_id] = latest_version` y
  `notified_projects[]` evitan repetir notificaciones. Los proyectos nuevos solo
  se anuncian si ya había un catálogo previo con apps.

## Instalación

1. Validar que el activo existe en el catálogo, es instalable, no pertenece al
   propio SuitHov y su URL es de `github.com/Hovilden/...`.
2. Tomar el trabajo activo (uno a la vez) con `Arc<AtomicBool>` de cancelación;
   `JobReset` lo libera en cualquier salida.
3. Descargar a `staging/install-<app>-<asset>-<ts>/<archivo seguro>` con
   callback de progreso (throttle 120 ms), comprobando cancelación en cada
   bloque de 64 KiB y validando el host final tras redirecciones.
4. Verificar SHA-256 si hay digest o `SHA256SUMS.txt`.
5. Instalar:
   - NSIS: `setup.exe /S` y esperar.
   - MSI: PowerShell `Start-Process msiexec -Verb RunAs -Wait -PassThru` con
     `/i "…" /qn /norestart`.
   - MSIX: `Add-AppxPackage`.
   - ZIP: extracción segura a una carpeta `.new` temporal dentro de `portable/`,
     búsqueda del `.exe` principal, sustitución atómica de la carpeta final y
     acceso directo `.lnk` en el menú Inicio.
6. Guardar `InstalledApp` (fuente `launcher`/`portable`), limpiar el aviso de
   actualización notificado y **borrar la carpeta de trabajo** (`TempDirGuard` con
   reintentos). Si Windows mantiene el archivo ocupado, se limpia al arrancar.
7. Devolver `InstallOutcome` (hash verificado, portable, ruta del ejecutable,
   duración) y emitir `install://progress` en cada etapa.

## Autoactualización de SuitHov

- Requiere que el catálogo tenga la entrada `isLauncher` con un release de
  versión mayor y un `.exe` NSIS instalable.
- Descarga a `%TEMP%\SuitHov\updates\launcher-<ver>-<ts>`, verifica SHA-256 y
  escribe `apply-suithov-<ver>-<ts>.ps1` con:
  `Wait-Process -Id <pid> -Timeout 45`, `Start-Sleep`, `Start-Process -FilePath
  '<setup>' -ArgumentList '/S' -Wait`, espera y `Remove-Item` de la carpeta y
  del script. Las rutas se escapan duplicando comillas simples.
- Lanza PowerShell oculto (`CREATE_NO_WINDOW`) y programa `app.exit(0)` a los
  900 ms. El script sobrevive a la salida de SuitHov y limpia todo al finalizar.

## Seguridad

- **CSP**: `default-src 'self'`; `script-src 'self'`; `connect-src` limitado a
  IPC; `img-src https: data: blob:`; sin `frame-ancestors`; `object-src 'none'`.
  En desarrollo se añade el servidor Vite local.
- **Capabilities**: solo la ventana `main`; permisos mínimos de ventana
  (arrastrar, minimizar, maximizar, cerrar, mostrar, ocultar, enfocar) y
  notificaciones.
- **Markdown**: `rehype-raw` → reescritura de URLs relativas → `rehype-sanitize`
  con esquema que permite `align`, `width`, `height`, `details/summary`, etc. y
  protocolos `http/https/mailto/data:image` → `rehype-slug` →
  `rehype-highlight`. Enlaces externos se abren con `open_external` previa
  validación.
- **Rutas**: los nombres de activos se sanean; las descargas viven en carpetas
  propias bajo `%TEMP%`; la desinstalación portable canonicaliza y comprueba que
  la carpeta esté dentro de `portable/`.
- **Tokens**: el código no lee variables de entorno ni archivos de credenciales
  de GitHub, y no envía cabecera `Authorization`.

## Pruebas y QA

- **Rust**: 48 pruebas de unidad (catálogo, GitHub con JSON simulado, registro y
  fusión, versiones, SHA-256, ZIP malicioso, guard de borrado, QR, script de
  actualización, traducciones, colisiones de tildes, firma de paquetes,
  notificaciones localizadas…).
- **Frontend**: 28 pruebas Vitest (lógica de filtros/orden/versiones, URLs de
  Markdown, paridad de claves i18n, AppCard, Toggle, Segmented, ConfirmDialog).
- **App real vía CDP**: se arranca la build de depuración con
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` y se
  automatiza WebView2 con `scripts/cdp-lib.mjs`: navegación, búsqueda, hover de
  tarjetas, README original/traducido, QR, instalación portable real con
  verificación y borrado, cancelación, desinstalación, ajustes, autostart en
  Registro, notificaciones, reset, modo claro, cambio de idioma, paquete de
  idioma personalizado, cierre a bandeja y consumo (~2 MB), recreación desde
  segunda instancia y manejo de cuota agotada.
- **Release**: se comprueba el instalador NSIS generado, su instalación
  silenciosa, el ejecutable instalado y los hashes publicados. El empaquetado
  usa `tauri build --no-binary-patching` (`npm run bundle`): evita el parcheo
  del `.exe` con información de tipo de paquete, que en pruebas con Windows
  Defender provocó un falso positivo de ML sobre el binario parcheado. El
  autoactualizador de SuitHov no usa esa marca, por lo que no hay pérdida
  funcional.
