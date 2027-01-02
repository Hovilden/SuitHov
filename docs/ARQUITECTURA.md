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
| `models.rs` | Modelos serde en `camelCase` compartidos con TypeScript. `Settings` incluye apariencia (perfil de color, acento, brillo, marco, fondo y gatito) con `#[serde(default)]` para migrar ajustes antiguos y `sanitized()` que valida/clampa cada valor; `Snapshot.background_image` viaja como data URL. |
| `catalog.rs` | Lógica pura: fusión de nombres `-Releases`, clasificación de activos por plataforma/tipo, orden y «preferido», elección del instalador de Windows más compatible con la arquitectura del sistema (`host_arch`, `asset_arch`, `arch_score`, `installer_kind_score`, `pick_windows_asset`), comparación de versiones tolerante, parseo de `SHA256SUMS.txt`, saneado de nombres, categorías, descripciones curadas, URLs de iconos, extractos de notas. |
| `github.rs` | Cliente `reqwest` bloqueante con rustls. Caché HTTP persistente por URL con ETag; nunca añade `Authorization`. Descarga lista de repos (paginada), releases (5 por repo) y READMEs. `assemble_catalog` es una función pura que fusiona repos, releases y READMEs y se prueba con datos simulados. `--build-seed` reutiliza esta lógica. |
| `state.rs` | `AppState`: ajustes, catálogo, caché HTTP, apps instaladas, avisos notificados, `hero_seen`/`pending_heroes`, paquetes de idioma, trabajo activo y refresh lock. Implementa el refresco con ventana automática de 6 h (`AUTO_REFRESH_WINDOW_SECS`) y espera tras fallos/cuota, sincronización con el Registro, cálculo de actualizaciones, deduplicación de notificaciones, `acknowledge_new_repo`, traducción cacheada por firma de paquete, gestión de caché y guardado/limpieza de la imagen de fondo (`backgrounds/background.<ext>`, data URL con validación de MIME y firma binaria). |
| `updates.rs` | Contrato de actualizaciones del ecosistema: parseo y validación de `hovilden-update.json` (esquema 1), validación de SHA-256/argumentos/procesos y resolución del `ResolvedPlan` (activo, modo, argumentos, cierre, relanzado) con caída al plan por defecto si el manifiesto falta o no aplica. |
| `system.rs` | Inicio con Windows (`HKCU\...\Run`), flags `--startup/--minimized/--hidden`, detección de apps en las tres ramas de `Uninstall` del Registro, extracción de ejecutable desde `DisplayIcon`/`InstallLocation`, versión de recurso (`FileVersion`) como respaldo/comparación con `DisplayVersion`, cierre de instancias en ejecución antes de actualizar (`close_running_app` solo dentro de la carpeta/ejecutable/nombres del manifiesto), fusión segura del estado instalado, notificaciones y `EmptyWorkingSet`. |
| `installer.rs` | Cliente de descarga con progreso y cancelación; verificación SHA-256 (manifiesto, digest de GitHub o `SHA256SUMS.txt`); validación estricta de URLs; descarga del manifiesto `hovilden-update.json` con caída al plan por defecto; modos de instalación NSIS/MSI/MSIX/ZIP portable con argumentos del manifiesto; extracción ZIP segura; búsqueda de ejecutable portable; accesos directos; verificación de la versión instalada tras el instalador y relanzado; QR con payload (SVG + módulos reales) y URL de destino para APK (página de descarga) o directa; guards de borrado. |
| `updater.rs` | Descarga y verificación del instalador NSIS de SuitHov, generación del script PowerShell desacoplado, cierre programado, apertura de apps, desinstalación portable/registro. |
| `translations.rs` | Detección de idioma, carga y firma de paquetes, tokenizador Markdown, frases/palabras, respaldo sin tildes sin colisiones, segmentación Han, render con reglas de espaciado y puntuación. |
| `tray.rs` | Hilo único que serializa mostrar/ocultar/alternar; creación de la ventana desde la configuración; destrucción de ventana + WebView2 al ocultar; `EmptyWorkingSet` diferido; menú de bandeja; antirrebote de 350 ms. |
| `commands.rs` | 26 comandos IPC (incluye `set_background_image` y `clear_background_image`). Todos validan sus entradas; los bloqueantes corren en `spawn_blocking`. |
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
5. El frontend llama a `refresh_catalog(false)`: si el catálogo se obtuvo hace
   menos de 6 h no hay red; si no, se sincroniza con ETag y se actualizan
   avisos. Si el catálogo no tenía apps, sus repos forman la base de
   `hero_seen`; si aparecen repos nuevos se añaden a `pending_heroes` para que
   Inicio los anuncie una sola vez.
6. El hilo de fondo despierta cada 45 s; si `checkedAt` superó el intervalo
   configurado (12 h por defecto), ejecuta el refresco y emite
   `catalog://updated`. Tras un fallo reintenta a los 30 min salvo que el
   límite de cuota de GitHub siga vigente (`rate_reset`).

## Ciclo de vida de la ventana y la bandeja

- La ventana se declara en `tauri.conf.json` con `decorations: false`,
  `transparent: true`, `noRedirectionBitmap: true`, `shadow: true` y
  `backgroundColor: [0, 0, 0, 0]`: Windows 11 redondea las esquinas de forma
  nativa sobre la ventana transparente y la interfaz pinta el marco y el panel
  de contenido. El frontend avisa con `frontend_ready()` cuando ya hay interfaz
  para evitar destellos.
- `CloseRequested`: si `closeToTray` está activo y no se está saliendo, se
  previene el cierre y se encola `Hide`. El hilo trabajador oculta, destruye la
  ventana (WebView2 termina) y marca `tray_hidden`. `RunEvent::ExitRequested`
  impide que la app termine mientras `tray_hidden && !shutting_down`.
- Clic en bandeja o segunda instancia: se encola `Show`. Si no hay ventana, se
  crea con `WebviewWindowBuilder::from_config`; se muestra, se trae al frente y
  se enfoca. El frontend se recarga desde la caché local.
- `tray::quit_app`: marca `shutting_down`, oculta ventanas y llama a `exit(0)`.

## Apariencia, fondo y gatito de donación

- **Tokens CSS**: `src/styles/base.css` define la escala de grises de Crimson
  (`--g50`…`--g900`, `--bg`), las superficies derivadas (`--chrome-bg`,
  `--panel-bg`, `--surface*`, `--line*`) y los bloques
  `html[data-theme][data-profile]` de los 9 perfiles de color (Original,
  Midnight, Amethyst, Rosewood, Ember, Forest, Abyss, Amber y Creeper) para
  tema oscuro y claro. El acento y su contraste se calculan en JS.
- **`src/lib/appearance.ts` + `AppContext`**: `applyAppearance()` escribe en
  `<html>` los atributos `data-theme`, `data-profile`, `data-frame`,
  `data-bg-image`, `data-motion` y las variables `--accent*`, el brillo de
  superficies (mezcla de `--g900…--g700` y `--bg` hacia blanco/negro, máx.
  18 %) y los números del fondo (`--bg-image-brightness`, `--bg-card-opacity`,
  `--bg-card-blur`). El tema `system` escucha `prefers-color-scheme`.
- **Marco**: `.app-shell` pinta `--chrome-bg` (barra de título, lateral y
  `.content-frame`); `.app-main` es el panel interior con
  `--content-frame-radius` y sombra interior. `data-frame="off"` pone a cero el
  margen y el radio. Con `data-bg-image="on"`, la imagen vive en
  `.app-frame-bg` (recortada al panel, con brillo y desenfoque) y las
  superficies pasan a translúcidas con `color-mix` según la transparencia de
  tarjetas.
- **Imagen de fondo**: el frontend lee el archivo elegido como data URL
  (PNG/JPG/WebP/GIF/BMP, máx. 10 MB), lo envía a `set_background_image`, que
  valida MIME y bytes mágicos, lo guarda como `backgrounds/background.<ext>`
  dentro de `%APPDATA%\com.hovilden.suithov` y devuelve el snapshot con la
  imagen en `backgroundImage` para mostrarla. `clear_background_image` (y
  «Restablecer ajustes») borra el archivo.
- **Gatito**: `src/lib/donationCat.ts` es un controlador sin React que monta el
  SVG animado de Crimson.Hov/AccessH dentro de `.content-frame` (esquina
  aleatoria, saludo con globo, hover fantasma, caja de regalo y popover con
  Ko-fi/PayPal). Se pausa con `isHidden` (ajuste desactivado o movimiento
  reducido), `isWindowVisible`, modales (`.modal-backdrop`) y el dock de
  instalación; los enlaces se abren con `open_external` (https).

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
- Sondeo moderado: las comprobaciones no forzadas se saltan si el catálogo se
  obtuvo hace menos de 6 h, si hubo un intento en los últimos 60 s o si un
  fallo/cuota sigue en espera (hasta `rate_reset` o 30 min). El intervalo por
  defecto es 12 h y «Comprobar ahora» (`force = true`) siempre consulta.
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

## Instalador NSIS, iconos y QR animado

- `tauri.conf.json` usa `installerIcon` y `uninstallerIcon` con
  `icons/icon.ico` y `installerHooks: nsis/hooks.nsh`. El icono oficial
  (`design/icon.svg` → `public/suithov-mark.svg` y todas las resoluciones de
  `src-tauri/icons/`) tiene las esquinas redondeadas con transparencia real,
  para que se vea redondeado en la barra de tareas, la bandeja, la ventana, el
  instalador y el desinstalador. El hook `NSIS_HOOK_POSTINSTALL` llama a
  `shell32::SHChangeNotify` (UPDATEITEM, UPDATEIMAGE y ASSOCCHANGED) para que
  el shell refresque el icono del ejecutable y los accesos directos al
  actualizar sobre la misma ruta; el desinstalador hace lo mismo al terminar.
- `npm run bundle` ejecuta `tauri build --no-binary-patching` para evitar el
  parcheo binario del bundler. Aun así, Defender puede marcar una compilación
  nueva y sin firmar con su heurística ML (`Trojan:Win32/Bearfoos.B!ml`); es un
  falso positivo: se comprueba el hash con `MpCmdRun` y, si reaparece, se
  reporta a Microsoft como falso positivo.
- **QR**: `generate_qr` construye la URL de destino (`qr_target_url`): para APK
  es la página estática `docs/qr.html` publicada en GitHub Pages
  (`https://hovilden.github.io/SuitHov/qr.html?u=…&n=…&v=…&s=…`) con botón de
  descarga, enlace directo y ayuda; para el resto de tipos es la URL directa
  del activo. `make_qr_payload` devuelve el SVG y la matriz real de módulos
  (`QrResult.modules`/`module_count`).
- **Animación dentro del QR**: `QrModal.tsx` renderiza el SVG real y, mientras
  `introActive`, monta `QrIntro.tsx` dentro de `.qr-modal__code`. El canvas
  dibuja los módulos reales del QR (ensamblaje, haz de escaneo y estallido) y
  se funde con el SVG de debajo; no cubre el modal. Se salta con un clic y se
  omite con «Reducir movimiento».

## Actualizaciones del ecosistema y héroe de repositorios nuevos

- **Selección del instalador**: `Bootstrap.arch` (de `std::env::consts::ARCH`)
  permite a `src/lib/logic.ts` (`setSystemArch`, `assetArch`, `pickWindowsAsset`)
  y a Rust (`catalog::pick_windows_asset`) puntuar los activos de Windows por
  arquitectura compatible (propia > neutral > emulada; 0 si es incompatible) y
  tipo (NSIS `.exe` > `.msi` > `.msix` > ZIP portable). Esa elección alimenta
  el botón de instalar, el chip «Recomendado», `compute_updates`,
  `findLauncherUpdate` y el plan por defecto de `updates.rs`; un `assetId`
  explícito del manifiesto o del usuario se respeta.
- **Aviso de primer uso**: `Settings::sanitized` marca `first_run_done` en
  cuanto `start_with_windows` está activo; `HomeView` solo muestra «Deja
  SuitHov listo» si no se ha completado, no hay inicio automático y el sistema
  lo admite. `firstRunDismiss` persiste `firstRunDone` aunque falle activar el
  inicio con Windows.
- **Detección de versión**: `system::best_version` usa la mayor entre
  `DisplayVersion` del Registro y `FileVersion` del ejecutable
  (`GetFileVersionInfoW`/`VerQueryValueW`), de modo que una actualización que no
  refresque el Registro también se detecta.
- **Plan de actualización**: en `installer::execute_install` se busca el activo
  `hovilden-update.json` del release, se descarga (máx. 64 KB) y se parsea con
  `updates::parse_update_manifest`. `updates::resolve_plan` elige el activo y
  opciones del manifiesto si coinciden app, versión y `minLauncherVersion`; si
  no, usa el plan por defecto (activo preferido de Windows + instalador
  silencioso). El SHA-256 del manifiesto tiene prioridad sobre GitHub y
  `SHA256SUMS.txt`.
- **Ejecución**: antes de instalar/actualizar se cierran las instancias
  abiertas de la app (`system::close_running_app` limita el cierre a la carpeta
  de instalación, su ejecutable o los nombres validados de `close_processes`).
  Tras el instalador se vuelve a detectar la app y se compara la versión
  detectada con la esperada: si sigue siendo menor, la operación devuelve error
  en vez de registrar una actualización falsa. Si la app estaba abierta o el
  manifiesto tiene `relaunch: true`, se relanza.
- **Interfaz**: «Novedades» añade «Actualizar todo» para aplicar las
  actualizaciones pendientes en secuencia con el mismo motor. El contrato para
  el resto de apps está en `docs/ACTUALIZACIONES.md`.
- **Héroe «Nuevo en Hovilden»**: `PersistedState.hero_seen` guarda la base de
  repositorios conocidos (se rellena con el catálogo inicial si está vacío) y
  `pending_heroes` los repos nuevos detectados en un refresco. `Snapshot`
  expone `pending_heroes`; `acknowledge_new_repo(app_id)` los quita de la cola
  y los marca como vistos. `HomeView` solo pinta el héroe si hay algún
  repositorio pendiente y lo descarta al cerrarlo o abrir su ficha/instalación.
- **Tarjetas flotantes**: `AppCard.tsx` abre la descripción en un portal a
  `document.body` con posición fija calculada desde la tarjeta (debajo o encima
  según el espacio) y la cierra con un pequeño retardo al salir; la rejilla no
  cambia de tamaño ni se recolocan las demás tarjetas.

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
  la carpeta esté dentro de `portable/`. La imagen de fondo solo admite data
  URLs raster con MIME permitido, límite de 10 MB, comprobación de bytes
  mágicos y nombre fijo (`background.<ext>`) dentro de `backgrounds/`.
- **Enlaces**: `open_external` solo acepta `https:` y `mailto:`; el gatito usa
  URLs fijas de Ko-fi y PayPal.
- **Tokens**: el código no lee variables de entorno ni archivos de credenciales
  de GitHub, y no envía cabecera `Authorization`.

## Pruebas y QA

- **Rust**: 58 pruebas de unidad (catálogo, arquitectura de activos y elección
  del instalador más compatible, GitHub con JSON simulado, registro y fusión,
  versiones, SHA-256, ZIP malicioso, guard de borrado, QR con payload y URL de
  página de descarga, script de actualización, traducciones, colisiones de
  tildes, firma de paquetes, notificaciones localizadas, ajustes antiguos sin
  campos nuevos, saneado de apariencia, hexadecimales, nombres de fondo,
  roundtrip de la imagen de fondo en data URL, manifiesto de actualización y
  resolución de planes con caída al plan por defecto…).
- **Frontend**: 53 pruebas Vitest (lógica de filtros/orden/versiones,
  elección de instalador por arquitectura y tipo, URLs de Markdown, paridad de
  claves i18n, AppCard con panel flotante en portal, Toggle, Segmented,
  ConfirmDialog, AppIcon con/sin icono y fallo, utilidades de color y
  `applyAppearance`, el gatito de donación con textos es/en/zh, pausas y
  apertura de enlaces, y el parseo de módulos reales del QR).
- **App real vía CDP**: se arranca la build de depuración con
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` y se
  automatiza WebView2 con `scripts/cdp-lib.mjs`: navegación, búsqueda, hover de
  tarjetas, README original/traducido, QR, instalación portable real con
  verificación y borrado, cancelación, desinstalación, ajustes, autostart en
  Registro, notificaciones, reset, modo claro, cambio de idioma, paquete de
  idioma personalizado, cierre a bandeja y consumo (~2 MB), recreación desde
  segunda instancia, manejo de cuota agotada, subida de imagen de fondo,
  perfiles/acento/brillo, marco desactivado, gatito (ambos lados y popover
  Ko-fi/PayPal) y ventana mínima 1000×660.
- **Release**: se comprueba el instalador NSIS generado, su instalación
  silenciosa, el ejecutable instalado y los hashes publicados. El empaquetado
  usa `tauri build --no-binary-patching` (`npm run bundle`): evita el parcheo
  del `.exe` con información de tipo de paquete, que en pruebas con Windows
  Defender provocó un falso positivo de ML sobre el binario parcheado. El
  autoactualizador de SuitHov no usa esa marca, por lo que no hay pérdida
  funcional.
