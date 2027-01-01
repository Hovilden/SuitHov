<p align="center">
  <img src="design/icon.svg" width="128" height="128" alt="SuitHov" />
</p>

<h1 align="center">SuitHov</h1>

<p align="center"><strong>Las aplicaciones de Hovilden, en un solo lugar.</strong></p>

<p align="center">
  <a href="https://github.com/Hovilden/SuitHov/releases/latest">Descargar para Windows</a> ·
  <a href="docs/ARQUITECTURA.md">Arquitectura</a> ·
  <a href="docs/TRADUCCIONES.md">Traducciones offline</a> ·
  <a href="docs/DESIGN.md">Diseño</a>
</p>

**SuitHov** es el lanzador oficial de las aplicaciones públicas de **Hovilden**. Reúne en una sola ventana todos los proyectos publicados en GitHub, muestra de qué trata cada uno, instala y actualiza sus apps en Windows sin conservar instaladores, descarga APK Android mediante un código QR generado localmente y traduce los README sin conexión a español, inglés y chino (con paquetes de idioma ampliables).

Está construido con **Rust + Tauri 2 + React + TypeScript**, sin cuentas, sin tokens, sin telemetría y sin servidores propios: solo consulta la API pública de GitHub para la cuenta `Hovilden`.

![Inicio de SuitHov](docs/screenshots/home-dark.png)

## Lo que hace

| Área | Qué incluye |
| --- | --- |
| **Catálogo público y automático** | Descubre los repositorios públicos de `Hovilden` y sus releases usando la API pública de GitHub **sin autenticación ni tokens**. Una semilla incluida y una caché persistente con ETag permiten abrir al instante y sin conexión; los refrescos normales no gastan cuota si nada cambió. Si publicas un repositorio público nuevo, aparece solo en la siguiente comprobación. |
| **Clasificación real por plataforma** | Cada activo de release se clasifica por plataforma y tipo: Windows (NSIS `.exe`, `.msi`, `.msix`, portable `.zip`), Android (`.apk`), Linux (`.AppImage`, `.deb`, `.rpm`, `.flatpak`, `.tar.gz`), macOS (`.dmg`, `.pkg`) y código fuente. Las tarjetas y la ficha muestran etiquetas de Windows, Android, Linux, macOS o «Próximamente». |
| **Repos `-Releases`** | Si un proyecto tiene un repositorio hermano terminado en `-Releases` (como `Crimson.Hov-Releases`), SuitHov lo fusiona con la app principal en lugar de duplicarla y usa sus instaladores y su README. |
| **Tarjetas que se expanden** | Al pasar el cursor (o enfocar con el teclado) cada tarjeta se eleva y despliega su descripción y el acceso a la ficha completa. En pantallas táctiles la descripción queda visible. |
| **Ficha completa** | Héroe con icono, etiquetas, versión, estado de instalación y acciones contextuales; README original de GitHub renderizado con tablas, código resaltado, imágenes y HTML saneado; descargas agrupadas por plataforma; ficha técnica; historial de versiones con notas desplegables. |
| **Traducción 100 % offline** | El README se muestra primero en su versión **original**. Con un clic se traduce en tu equipo a español, inglés o chino mediante un motor de glosario por frases y palabras que protege código, URLs, imágenes y etiquetas HTML. No se envía texto a Internet. Puedes añadir más idiomas soltando un JSON en la carpeta de paquetes (ver [`docs/TRADUCCIONES.md`](docs/TRADUCCIONES.md)). |
| **QR Android local** | Cualquier APK (o paquete de otra plataforma) puede compartirse con un código QR SVG generado por el propio programa, sin servicios externos. Al escanearlo, el navegador del teléfono descarga el archivo directamente desde GitHub Releases. |
| **Instalación limpia** | Descarga el activo a `%TEMP%\SuitHov\staging`, verifica su **SHA-256** (digest de GitHub o `SHA256SUMS.txt`), ejecuta el instalador en silencio (`/S` en NSIS; `msiexec /qn` para MSI) y **borra el instalador siempre**: al terminar, al fallar, al cancelar y al arrancar de nuevo. Progreso, velocidad y cancelación en vivo. |
| **Apps portables** | Los ZIP portables se extraen de forma segura (sin Zip Slip, con límites de tamaño) en `%LOCALAPPDATA%\com.hovilden.suithov\portable`, se detecta su ejecutable principal y se crea un acceso directo en el menú Inicio. Se pueden desinstalar desde la propia app. |
| **Instaladas y actualizaciones** | Detecta automáticamente las apps de Hovilden instaladas en Windows leyendo el Registro (AccessH, AudioH, Crimson.Hov, MoHov, DeskPH…) y suma las instaladas por SuitHov. Compara versiones con las releases públicas, avisa en «Novedades» y con notificaciones de Windows, y permite actualizar en un clic. |
| **Actualización de SuitHov** | El propio lanzador se actualiza desde su release público: descarga el instalador NSIS oficial, verifica su hash, lanza un ayudante desacoplado que espera a que SuitHov cierre, instala en silencio y borra el instalador y el script. |
| **Bandeja con consumo mínimo** | «Iniciar con Windows» (registro `HKCU\...\Run` con `--startup`), «Iniciar minimizado» y «Cerrar a la bandeja». Al cerrarse a la bandeja se **destruyen la ventana y WebView2**; solo queda el proceso Rust (≈2 MB de memoria de trabajo) con un hilo que despierta cada 45 s para comprobar si toca buscar actualizaciones. Al pulsar la bandeja se recrea la ventana. Instancia única y botones laterales del ratón para atrás/adelante. |
| **Interfaz** | Tema oscuro y claro (o automático), español / English / 中文, movimiento reducido, barra lateral compacta, búsqueda global (`Ctrl+K`), notificaciones internas, estados vacíos claros y accesibilidad por teclado. Estética heredera de MoHov y Crimson.Hov: negro cálido, carmesí, Manrope + Space Grotesk y iconos Keyline. |
| **Novedades** | Tarjeta de actualización de SuitHov, estado de la comprobación automática y cuota pública de GitHub, lista de apps instaladas con actualizaciones y línea de tiempo con los últimos lanzamientos públicos de Hovilden. |
| **Ajustes y datos** | Inicio con Windows, minimizado, bandeja, notificaciones (con prueba), frecuencia de comprobación (1/3/6/12/24 h), tema, animaciones, barra lateral, idioma, paquetes de idioma, tamaño de caché, limpieza de caché/traducciones/temporales y restablecimiento de ajustes. |
| **Acerca de** | Identidad, enlaces de Hovilden, cómo funciona, tecnologías, créditos y carpeta de datos local. |

## Capturas

| Catálogo | Ficha y README original |
| --- | --- |
| ![Catálogo](docs/screenshots/catalog-dark.png) | ![Ficha de MoHov](docs/screenshots/detail-mohov.png) |

| README traducido offline | QR para APK Android |
| --- | --- |
| ![README traducido](docs/screenshots/detail-translated.png) | ![Modal QR](docs/screenshots/qr-modal.png) |

| Novedades | Ajustes |
| --- | --- |
| ![Novedades](docs/screenshots/updates.png) | ![Ajustes](docs/screenshots/settings.png) |

| Tema claro | Acerca de |
| --- | --- |
| ![Inicio en tema claro](docs/screenshots/home-light.png) | ![Acerca de](docs/screenshots/about.png) |

## Descargar e instalar

Los instaladores oficiales se publican en [GitHub Releases](https://github.com/Hovilden/SuitHov/releases/latest):

| Archivo | Descripción |
| --- | --- |
| `SuitHov_<versión>_x64-setup.exe` | Instalador NSIS para Windows 10/11 x64 (instalación por usuario, sin administrador). Recomendado. |
| `SHA256SUMS.txt` | Hash SHA-256 del instalador. |

Requisitos: Windows 10/11 x64 con WebView2 (incluido en Windows actualizado) y conexión a Internet para la primera sincronización del catálogo. Sin conexión funciona con la copia incluida y la última caché.

## Cómo funciona el catálogo

1. **Semilla incluida**: el binario lleva una instantánea del catálogo para abrir al instante, incluso sin red.
2. **Sincronización pública**: al arrancar (si la caché tiene más de 10 minutos), al volver a la ventana y según la frecuencia configurada, SuitHov consulta:
   - `GET https://api.github.com/users/Hovilden/repos?per_page=100&type=owner` (solo repositorios públicos, propios y que no sean forks),
   - `GET https://api.github.com/repos/Hovilden/<repo>/releases?per_page=5` para cada repo,
   - los `README.md` desde `raw.githubusercontent.com`.
3. **Caché con ETag**: cada respuesta se guarda con su ETag. Las peticiones condicionales que responden `304 Not Modified` no consumen la cuota pública (60 peticiones/hora por IP). El botón «Comprobar ahora» siempre consulta, pero reutiliza la caché si nada cambió.
4. **Límite o sin conexión**: si GitHub responde `403`/`429` por cuota o no hay red, SuitHov conserva el catálogo y avisa con un banner discreto; nunca se queda en blanco.
5. **Detección de repositorios nuevos**: cualquier repositorio público nuevo de `Hovilden` entra en la siguiente sincronización. Si es un repo de código sin releases, aparece como «Próximamente» con su README; cuando publiques un release con instaladores, se habilitan las descargas. Los repos `*-Releases` se fusionan con su app principal.
6. **Notificaciones**: al detectar un proyecto nuevo o una actualización de una app instalada se guarda el aviso para no repetirlo y se envía una notificación de Windows en el idioma de la interfaz.

No se lee ningún token de GitHub, no se envía cabecera `Authorization` y no se consultan repositorios privados ni de otras cuentas.

## Cómo se instalan las apps

| Tipo de activo | Qué hace SuitHov |
| --- | --- |
| `.exe` (NSIS) | Lo descarga, verifica su SHA-256 y lo ejecuta con `/S`. Windows puede mostrar el aviso de administrador si el instalador lo requiere. |
| `.msi` | Lo ejecuta con `msiexec /i … /qn /norestart` solicitando elevación mediante PowerShell (`-Verb RunAs`). |
| `.msix` / `.appx` | Lo registra con `Add-AppxPackage`. |
| `.zip` portable | Lo extrae a `%LOCALAPPDATA%\com.hovilden.suithov\portable\<app>`, busca el ejecutable principal, crea un acceso directo en `Inicio → Programas → SuitHov` y lo registra como app portátil. |
| `.apk` | Abre el modal de código QR generado sin conexión para descargarlo en el teléfono. |
| Linux / macOS | Muestra el botón de descarga externa y permite compartir el enlace por QR. |

- El instalador vive solo en `%TEMP%\SuitHov\staging` mientras dura la operación. Un guard de `Drop` borra la carpeta al terminar, falle o se cancele, y al arrancar se limpia cualquier resto.
- Si el release publica `SHA256SUMS.txt` o GitHub aporta el campo `digest`, el hash se comprueba antes de ejecutar nada; si no coincide, el archivo se descarta.
- Solo se aceptan URLs `https://github.com/Hovilden/...` y redirecciones de GitHub hacia `*.githubusercontent.com`.
- **Importante**: al actualizar una app cuyo instalador no admita modo silencioso o falle, se muestra el código de salida y no se deja el instalador en disco.

## Actualizaciones

- **Apps instaladas**: se comparan las versiones detectadas (Registro de Windows o instalación portable propia) con la última release pública. Las actualizaciones aparecen en «Novedades» y en la ficha de cada app. Las apps detectadas fuera de SuitHov también se actualizan con el instalador oficial.
- **SuitHov**: la tarjeta de «Novedades» ofrece «Actualizar SuitHov» cuando el release público de `Hovilden/SuitHov` tiene una versión mayor que la instalada. El instalador se guarda en `%TEMP%\SuitHov\updates`, se verifica, se lanza un script PowerShell oculto que espera el cierre de SuitHov, instala con `/S` y limpia ambos archivos.
- **Comprobación automática**: activada por defecto cada 6 horas; funciona también en la bandeja. Si una comprobación falla, se reintenta a los 30 minutos.

## Traducción offline de READMEs

- El README se muestra primero en su **versión original** de GitHub (`README.md`).
- Las píldoras de idioma permiten cambiar a **Español**, **English** o **中文** (o cualquier paquete que agregues). La traducción se hace en Rust, en tu equipo, sin peticiones de red.
- El motor (`offline-glossary-v1`) usa glosarios de frases y palabras con detección de idioma, conserva bloques de código, código en línea, URLs, enlaces, imágenes, tablas, HTML y frontmatter, y aplica reglas de espaciado para chino. Las claves con y sin tilde se distinguen («que» ≠ «qué», «el» ≠ «él», «esta» ≠ «está») y solo se usa un respaldo sin tildes cuando es inequívoco.
- Las traducciones se cachean por idioma, contenido del README y **firma del paquete**; si actualizas un glosario, la caché vieja se invalida sola.
- Los paquetes incluidos tienen 2.000+ entradas en total por pares principales. Es una traducción automática basada en glosario: comprensible y útil, no una traducción humana literaria. La interfaz lo indica siempre.
- Para agregar un idioma nuevo (por ejemplo japonés): crea `%APPDATA%\com.hovilden.suithov\langpacks\ja.json`, pulsa «Recargar paquetes» en Ajustes → Idioma y traducciones y aparecerá en todas las fichas. El formato y un ejemplo completo están en [`docs/TRADUCCIONES.md`](docs/TRADUCCIONES.md).

## Bandeja, inicio con Windows y consumo

- **Iniciar con Windows**: activa el interruptor en Ajustes → General o en el aviso de primer uso. Se registra `"<ruta>\suithov.exe" --startup` en `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`. Con `--startup` no se crea WebView2: solo proceso Rust + icono de bandeja.
- **Cerrar a la bandeja** (activado por defecto): el botón de cerrar oculta y **destruye** la ventana; WebView2 se apaga por completo. Medido en pruebas reales: ~2 MB de memoria de trabajo en bandeja frente a ~20 MB con ventana vacía y ~75 MB con la interfaz cargada.
- **Clic izquierdo en la bandeja**: muestra u oculta. **Clic derecho**: «Abrir SuitHov» / «Salir de SuitHov».
- **Instancia única**: abrir SuitHov de nuevo mientras ya está en la bandeja recrea y enfoca la ventana.
- **Sin primer plano robado**: si se inicia con Windows, permanece en la bandeja hasta que lo abras.

## Datos en tu equipo

| Ruta | Contenido |
| --- | --- |
| `%APPDATA%\com.hovilden.suithov\settings.json` | Ajustes de la interfaz y comportamiento. |
| `%APPDATA%\com.hovilden.suithov\state.json` | Apps instaladas/detectadas, avisos ya notificados. |
| `%APPDATA%\com.hovilden.suithov\catalog_cache.json` | Último catálogo válido (apps, releases y READMEs). |
| `%APPDATA%\com.hovilden.suithov\http_cache.json` | Respuestas de GitHub con ETag para peticiones condicionales. |
| `%APPDATA%\com.hovilden.suithov\cache\translations\` | Traducciones offline cacheadas. |
| `%APPDATA%\com.hovilden.suithov\langpacks\` | Paquetes de idioma personalizados del usuario. |
| `%LOCALAPPDATA%\com.hovilden.suithov\portable\` | Apps portables instaladas por SuitHov. |
| `%TEMP%\SuitHov\` | Descargas e instaladores efímeros; se vacía al terminar y al arrancar. |

## Compilar y probar

Requisitos: Windows 10/11 con WebView2, Rust 1.80+ (probado con 1.98), Node.js 20+ (probado con 24), Microsoft C++ Build Tools y conexión para descargar dependencias de `cargo`/`npm`.

```powershell
npm install
npm run build                 # tsc + Vite -> dist/
npm test                      # 28 pruebas de frontend (Vitest)
cd src-tauri
cargo test                    # 47+ pruebas de Rust
cargo clippy --all-targets -- -D warnings
cargo build --release         # ejecutable + recursos
cd ..
npm run bundle                # instalador NSIS en src-tauri/target/release/bundle/nsis/
```

- `npm run bundle` ejecuta `tauri build --no-binary-patching`. Ese indicador evita que el bundler parchee el `.exe` con información de tipo de paquete: además de invalidar firmas, en pruebas reales el binario parcheado disparó un falso positivo de Windows Defender (`Trojan:Win32/Bearfoos.B!ml`) mientras que el ejecutable sin parchear y el instalador resultante escanean limpios. El autoactualizador propio de SuitHov no depende de esa marca.
- `npm run check` ejecuta TypeScript + Vitest.
- `npm run tauri dev` abre la app en desarrollo con Vite.
- Generar la semilla del catálogo (modo mantenimiento, usa la misma lógica pública sin token):

```powershell
cd src-tauri
cargo build
.\target\debug\suithov.exe --build-seed ..\src-tauri\resources\seed_catalog.json
cargo build   # vuelve a incrustar la semilla en el binario
```

- Pruebas de la app real por CDP (WebView2): `scripts/qa-readonly.mjs` y `scripts/cdp-lib.mjs` documentan el patrón usado (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`) y permiten repetir una comprobación de solo lectura de la interfaz real (navegación, README, traducciones, QR y consola sin errores). Requieren una build que exponga CDP y no forman parte del binario publicado.

## Estructura

```
SuitHov/
├─ src/                       Interfaz React + TypeScript
│  ├─ components/             TitleBar, Sidebar, TopBar, AppCard, QrModal, MarkdownView, InstallDock…
│  ├─ context/AppContext.tsx  Estado global, eventos, instalaciones, navegación
│  ├─ views/                  Home, Catalog, Detail, Updates, Installed, Settings, About
│  ├─ lib/                    api, lógica pura, i18n (es/en/zh), markdown, tipos
│  ├─ styles/                 base, layout, components, views, markdown
│  └─ test/                   setup de Vitest
├─ src-tauri/
│  ├─ src/
│  │  ├─ github.rs            Cliente público de GitHub + caché ETag + semilla
│  │  ├─ catalog.rs           Lógica pura: clasificación de activos, versiones, hashes
│  │  ├─ translations.rs      Motor offline + carga de paquetes de idioma
│  │  ├─ installer.rs         Descarga, SHA-256, NSIS/MSI/MSIX/ZIP, QR, limpieza
│  │  ├─ updater.rs           Autoactualización de SuitHov, abrir/desinstalar
│  │  ├─ state.rs             Estado persistente, refresco, notificaciones, traducción cacheada
│  │  ├─ system.rs            Registro de Windows, detección de apps, bandeja, notificaciones
│  │  ├─ tray.rs              Ventana bajo demanda y ciclo bandeja (destruir/recrear WebView2)
│  │  ├─ commands.rs          Comandos IPC validados
│  │  └─ lib.rs / main.rs     Arranque, plugin de instancia única, hilo de fondo
│  ├─ langpacks/              en.json, es.json, zh.json
│  ├─ resources/seed_catalog.json
│  └─ capabilities/           Permisos mínimos de Tauri
├─ catalog/icons/             Icono de Crimson.Hov usado por el catálogo
├─ docs/                      Diseño, arquitectura, traducciones y capturas
├─ scripts/                   Utilidades de mantenimiento y QA (CDP, glosarios, semilla)
├─ design/icon.svg            Icono temporal de SuitHov
└─ THIRD_PARTY_NOTICES.md
```

## Publicar una app nueva de Hovilden

1. Crea un repositorio **público** bajo `Hovilden`. No necesita configuración adicional.
2. Añade un `README.md` (y opcionalmente un icono en `src-tauri/icons/128x128@2x.png`; si no, SuitHov genera un monograma).
3. Publica un release con etiqueta tipo `v1.2.3` y sube los instaladores con nombres claros (`App_1.2.3_x64-setup.exe`, `App-android.apk`, `App-linux-x64.tar.gz`, `SHA256SUMS.txt`…). Los archivos auxiliares (`LICENSE`, `LEEME.txt`, imágenes, `latest.json`) se ocultan de las descargas.
4. En la siguiente comprobación (o al pulsar «Comprobar ahora») aparecerá en el catálogo con sus etiquetas de plataforma. Si el código es privado y solo quieres distribuir instaladores, publica un repo público `<Nombre>-Releases`; SuitHov lo mostrará como `<Nombre>`.
5. Para que aparezca un icono propio sin publicar el código, añade una entrada en `icon_url_for()` de `src-tauri/src/catalog.rs` o usa el monograma automático.

## Seguridad y privacidad

- Sin inicio de sesión, sin tokens, sin telemetría, sin analytics y sin backend propio.
- CSP estricta (`default-src 'self'`, sin scripts externos; imágenes solo `https:`/`data:`); HTML crudo de READMEs procesado con `rehype-raw` + `rehype-sanitize`.
- Enlaces externos limitados a `https:` y `mailto:`; nunca se abren `javascript:`, `file:` ni esquemas personalizados.
- Descargas restringidas a activos de releases de `Hovilden` en GitHub y verificadas con SHA-256 cuando el release lo permite.
- Extracción ZIP sin Zip Slip, sin enlaces simbólicos y con límite de 5.000 entradas / 3 GB.
- La desinstalación portable solo borra dentro de `%LOCALAPPDATA%\com.hovilden.suithov\portable`.

## Créditos

Creado con cariño por **Hovilden**. SuitHov nace del mismo cuidado por el detalle que [MoHov](https://github.com/Hovilden/MoHov) y Crimson.Hov.

- Iconos: [Keyline Icons](https://keylineicons.com) (MIT).
- Tipografías: Manrope y Space Grotesk (SIL OFL 1.1), empaquetadas con `@fontsource-variable`.
- Stack: Rust, Tauri 2, React 18, TypeScript, Vite, reqwest, qrcode, zip, sha2, serde y más (ver [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)).
- Enlaces del autor: [GitHub](https://github.com/Hovilden) · [linktr.ee/hovil](https://linktr.ee/hovil).

## Licencia

SuitHov se distribuye bajo licencia **MIT** (`LICENSE`). Las marcas y proyectos de Hovilden pertenecen a su autor.
