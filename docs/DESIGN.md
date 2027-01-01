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
- **Tema:** tokens CSS con oscuro por defecto (carmesí + negro cálido + Manrope
  y Space Grotesk para titulares) y claro opcional. El héroe conserva su
  dramatismo oscuro en ambos.
- **Icono:** marca provisional generada en SVG/PNG/ICO: squircle oscuro,
  trayectoria carmesí ascendente y una «L» blanca.

## 7. Reparto de vistas

- **Inicio:** héroe con la app más reciente, muelle de plataformas, aviso de
  actualizaciones si existe y catálogo completo en tarjetas expansibles.
- **Catálogo:** búsqueda, filtros por plataforma y categoría, orden y rejilla.
- **Ficha:** héroe, acciones contextuales, README original/traducido, descargas
  agrupadas por plataforma, ficha técnica y versiones.
- **Novedades:** actualización de SuitHov, actualizaciones de apps instaladas,
  línea de tiempo de releases de Hovilden.
- **Instaladas:** apps detectadas en Windows y instaladas por SuitHov; abrir,
  actualizar, desinstalar y volver a detectar.
- **Ajustes:** General, Actualizaciones, Apariencia, Idioma y traducciones,
  Datos.
- **Acerca de:** identidad, enlaces, tecnologías, licencias y créditos.

## 8. Criterios de aceptación

- `cargo test`, `cargo clippy`, `npm test` y `npm run build` pasan.
- La app real se prueba vía CDP: carga de catálogo, navegación, README,
  traducciones, QR, ajustes, tema, idioma, bandeja y consumo.
- Instalación portable real de punta a punta con verificación y limpieza.
- Repositorio público `Hovilden/SuitHov` con release `v0.1.0`, instalador NSIS
  y `SHA256SUMS.txt`.
