# SuitHov — documento de diseño

## 1. Intención

SuitHov es el lanzador oficial de las aplicaciones de **Hovilden**. Reúne en un
solo lugar los proyectos públicos del autor, muestra qué es cada uno, permite
instalarlos en Windows sin conservar los instaladores y avisa cuando hay
versiones nuevas. Debe sentirse parte de la familia MoHov / Crimson.Hov:
oscuridad cálida, carmesí como acento, tipografía Manrope, superficies suaves y
una interfaz densa pero tranquila.

Éxito significa: abrir SuitHov y en menos de un minuto entender qué apps
existen, cuáles tengo instaladas, cuáles tienen actualización y poder instalar o
descargar (incluido APK por QR) sin salir de la aplicación.

## 2. Objetivos

- Descubrir automáticamente repositorios **públicos** de `Hovilden` (solo esa
  cuenta), sin login, sin token y sin API privada.
- Refrescar el catálogo solo: al arrancar, al volver a la ventana y cada cierto
  intervalo mientras está en bandeja.
- Clasificar cada app por plataforma (Windows, Android, Linux, macOS, código
  fuente) y por categoría, usando los activos reales de GitHub Releases.
- Tarjetas que se expanden al pasar el cursor / enfocar y explican de qué trata
  la app.
- Ficha con el README original de GitHub renderizado y traducción automática
  **100 % offline** a inglés, español y chino, con paquetes de idioma
  ampliables.
- QR generado localmente para descargar APK Android directamente al teléfono.
- Instalación desde SuitHov (NSIS `.exe`, `.msi`, portátil `.zip`) con
  verificación SHA-256 y borrado garantizado de temporales.
- Actualización de aplicaciones instaladas y de SuitHov desde sus releases
  públicos, con notificaciones.
- Inicio con Windows, bandeja del sistema, instancia única y consumo mínimo en
  bandeja (se destruye la ventana WebView2 y queda solo el proceso Rust).
- Estética propia, coherente con MoHov y Crimson.Hov, con temas oscuro/claro,
  interfaz en español, inglés y chino.

## 3. No objetivos

- No mostrar repositorios privados ni de otras cuentas.
- No iniciar sesión ni almacenar credenciales/tokens de GitHub.
- No alojar instaladores propios ni construir un backend.
- No reemplazar a AccessH: SuitHov solo gestiona proyectos de Hovilden.

## 4. Enfoques considerados

1. **Catálogo estático incluido en el binario.** Rápido y predecible, pero no
   cumple «actualizarse solo cuando suba un repositorio público».
2. **Solo API pública en vivo.** Cumple el descubrimiento, pero el primer
   arranque depende de la red y del límite de 60 peticiones/hora por IP.
3. **Híbrido (elegido):** semilla incluida + caché persistente con ETag +
   descubrimiento en vivo sin autenticación. La app abre al instante y sin
   conexión; cuando hay red, sincroniza repositorios y releases con peticiones
   condicionales (los 304 no consumen cuota). Si la API falla o está limitada,
   sigue funcionando con la última copia y lo comunica.

## 5. Arquitectura

- **Frontend:** React 18 + TypeScript + Vite. Estado central en un contexto,
  vistas Inicio, Catálogo, Ficha, Novedades, Instaladas, Ajustes y Acerca de.
- **Backend:** Tauri 2 + Rust. Módulos: modelos, catálogo (lógica pura),
  GitHub (cliente + caché ETag + semilla), traducciones offline, instalador,
  actualizador, sistema (autostart, registro, notificaciones) y bandeja.
- **Datos:** `%APPDATA%\com.hovilden.suithov` para ajustes, estado, catálogo,
  caché HTTP y traducciones; `%LOCALAPPDATA%\com.hovilden.suithov\portable`
  para apps portables; `%TEMP%\SuitHov` para descargas efímeras.
- **Seguridad:** CSP estricta, sin HTML crudo sin sanitizar, URLs externas
  validadas (http/https/mailto), descargas solo de activos del catálogo,
  verificación SHA-256 (digest de GitHub o `SHA256SUMS.txt`), extracción ZIP
  sin traversal, comandos de instalación limitados a rutas temporales propias.

## 6. Decisiones clave

- **Bandeja:** al cerrar se destruye la ventana/WebView2; al pulsar la bandeja
  se recrea. `--startup` arranca sin crear WebView2. Un hilo trabajador
  serializa mostrar/ocultar.
- **Instaladores:** nunca se conservan. Descarga en staging temporal con
  `Drop` limpieza + barrido al arrancar. NSIS `/S`; MSI con `msiexec /qn` vía
  PowerShell elevado; ZIP portátil se extrae a `%LOCALAPPDATA%` y se crea acceso
  directo. APK y binarios Linux/macOS no se ejecutan en Windows: se ofrece QR o
  descarga externa.
- **Autoactualización de SuitHov:** descarga el setup NSIS de su release,
  lanza un script PowerShell desacoplado que espera la salida, instala en
  silencio y borra instalador y script.
- **Traducción offline:** motor de glosario por frases + palabras con
  tokenizador Markdown que protege código, URLs, etiquetas HTML y enlaces.
  Paquetes JSON incluidos (`en`, `es`, `zh`) y posibilidad de añadir más en
  `%APPDATA%\com.hovilden.suithov\langpacks\*.json` sin recompilar.
- **Marco y estética Crimson:** ventana transparente (`transparent: true`,
  `noRedirectionBitmap: true`, `backgroundColor` transparente) con las esquinas
  nativas de Windows 11; la barra de título, la lateral y la franja que rodea
  al contenido comparten la superficie del marco (`--chrome-bg`) y el contenido
  vive en un panel interior redondeado (`--panel-bg`,
  `--content-frame-gap`/`--content-frame-radius`). Superficies planas sin
  brillos ni degradados decorativos, radios contenidos (4–12 px), escala de
  grises de Crimson.Hov, Manrope + Space Grotesk e iconos Keyline. El marco se
  puede desactivar desde Apariencia.
- **Tema y personalización:** oscuro por defecto y claro opcional con 9
  perfiles de color (Original, Midnight, Amethyst, Rosewood, Ember, Forest,
  Abyss, Amber, Creeper), acento configurable (presets, selector, hexadecimal y
  tono HSL con contraste automático), brillo de superficies (60–140 %), marco y
  fondo con imagen local (brillo, transparencia de tarjetas y difuminado). Todo
  se resuelve con variables CSS y atributos `data-*` en `<html>` desde
  `applyAppearance()`, se aplica al instante y se guarda en `settings.json`.
- **Icono:** icono oficial de SuitHov: fondo negro con esquinas redondeadas
  (transparencia real) y dos hojas rojas (carmesí y granate) enlazadas con un
  cuadrado blanco redondeado en el centro. Fuente vectorial en
  `design/icon.svg` y `public/suithov-mark.svg`; todas las resoluciones
  (32/64/128/256/512, ICO multi-tamaño e ICNS) en `src-tauri/icons/`. El
  redondeo se conserva en la barra de tareas, la bandeja, la ventana, el
  instalador y el desinstalador; un hook NSIS llama a `SHChangeNotify` al
  terminar para que Windows no conserve el icono anterior cacheado.
- **QR animado dentro del propio QR:** al recibir un QR recién generado,
  `QrModal` monta `QrIntro` dentro de la caja del QR. El canvas dibuja la
  matriz real de módulos (no una decorativa): se ensamblan, los recorre un haz
  verde y estallan mientras el lienzo se funde con el SVG real de debajo; el
  resto del modal permanece visible. Se salta con un clic y se omite con
  «Reducir movimiento».
- **Descarga QR para APK:** el QR de un APK abre una página estática de
  SuitHov (`docs/qr.html` en GitHub Pages) con nombre, versión y tamaño del
  archivo, botón grande «Descargar APK» que abre la descarga en pestaña nueva,
  enlace directo y ayuda si el navegador móvil se atasca con la redirección de
  GitHub. El resto de activos mantienen la URL directa.
- **Héroe solo para repositorios nuevos:** «Nuevo en Hovilden» ya no ocupa
  Inicio de forma permanente. Solo aparece cuando el catálogo descubre un
  repositorio nuevo (los existentes forman la base inicial) y se descarta para
  siempre al cerrarlo o abrir su ficha/instalación.
- **Tarjetas sin desplazar la rejilla:** la descripción de una app se muestra
  en un panel flotante superpuesto (portal) al pasar el cursor o enfocar; la
  tarjeta no cambia de tamaño ni se recolocan las demás.
- **Actualizaciones verificadas:** SuitHov detecta la versión por Registro o
  `FileVersion`, aplica el manifiesto opcional `hovilden-update.json` (activo,
  SHA-256, argumentos, cierre de procesos, relanzado), cierra la app abierta,
  verifica la versión realmente instalada y permite «Actualizar todo». El
  contrato para el ecosistema está en `docs/ACTUALIZACIONES.md`.
- **Iconos de app:** `AppIcon` pinta siempre un fondo oscuro opaco (`#141418`)
  para que los PNG transparentes (p. ej. AudioH) no dejen ver nada detrás; el
  monograma solo aparece cuando no hay icono o la imagen falla, y mientras carga
  se muestra un esqueleto discreto.
- **Gatito de donación:** mismo gato SVG animado de Crimson.Hov/AccessH dentro
  del panel de contenido; aparece cada 30–50 s la primera vez y luego cada
  4–8 min, saluda con globo localizado (es/en/zh), se vuelve translúcido al
  pasar el cursor y abre un popover con Ko-fi y PayPal. Se pausa con modales,
  dock de instalación, ventana oculta, ajuste desactivado o movimiento reducido.

## 7. Reparto de vistas

- **Inicio:** héroe «Nuevo en Hovilden» solo cuando hay un repositorio nuevo
  pendiente (icono, título, descripción corta, acciones y botón de cerrar),
  muelle de plataformas, aviso de actualizaciones si existe y catálogo completo
  en tarjetas con panel flotante.
- **Catálogo:** búsqueda, filtros por plataforma y categoría, orden y rejilla.
- **Ficha:** héroe, acciones contextuales, README original/traducido, descargas
  agrupadas por plataforma, ficha técnica y versiones.
- **Novedades:** actualización de SuitHov, actualizaciones de apps instaladas,
  línea de tiempo de releases de Hovilden.
- **Instaladas:** apps detectadas en Windows y instaladas por SuitHov; abrir,
  actualizar, desinstalar y volver a detectar.
- **Ajustes:** General, Actualizaciones, Apariencia (tema, perfil de color,
  acento, brillo, marco, fondo con imagen, gatito, movimiento y barra lateral),
  Idioma y traducciones, Datos.
- **Acerca de:** identidad, enlaces, tecnologías, licencias y créditos.

## 8. Criterios de aceptación

- `cargo test`, `cargo clippy`, `npm test` y `npm run build` pasan.
- La app real se prueba vía CDP: carga de catálogo, navegación, README,
  traducciones, QR, ajustes, tema, idioma, bandeja y consumo.
- Instalación portable real de punta a punta con verificación y limpieza.
- Repositorio público `Hovilden/SuitHov` actualizado; versión `0.1.4`
  empaquetada con instalador NSIS (`--no-binary-patching`), `SHA256SUMS.txt` y
  página de descarga QR publicada en GitHub Pages.
