# Historial de cambios

## 0.1.4 - Aviso de primer uso corregido e instalador según arquitectura

- Corregido el aviso «Deja SuitHov listo» que reaparecía al iniciar el sistema
  aunque «Iniciar con Windows» ya estuviera activo: al activar el inicio
  automático el aviso queda resuelto (`firstRunDone`) y solo se muestra si no
  hay inicio automático y el sistema lo admite. Si activar el inicio
  automático falla, el aviso tampoco se repite. Si el ajuste está desactivado
  pero queda una entrada huérfana en el Registro, se limpia al arrancar.
- El botón de instalar (ficha, héroe, Novedades, Instaladas y «Actualizar
  todo») elige el instalador más compatible con el equipo: arquitectura del
  sistema (`x64`, `ARM64`, `x86` o activos neutrales; descarta los de otra
  arquitectura) y prioridad NSIS `.exe` > `.msi` > `.msix` > ZIP portable. El
  chip «Recomendado», las actualizaciones y el autoactualizador usan la misma
  selección.
- `Bootstrap` expone la arquitectura del proceso (`arch`) para que frontend y
  backend elijan el mismo activo; el catálogo marca el instalador preferido
  según la arquitectura del host.
- Correcciones menores: la página QR de descarga conserva el enlace de
  releases también en inglés, lectura alineada de `FileVersion` y estado de
  cuota durante la espera tras fallos de red.
- Pruebas ampliadas a 58 Rust + 53 Vitest.

## 0.1.3 - Héroe de repositorio nuevo, tarjetas flotantes y actualizaciones verificadas

- Icono de la app con esquinas redondeadas y transparencia real en todas las
  resoluciones (barra de tareas, bandeja, ventana, instalador y desinstalador)
  y hook NSIS que refresca el icono cacheado del shell.
- El héroe de Inicio ya no es permanente: «Nuevo en Hovilden» solo aparece una
  vez cuando el catálogo descubre un repositorio nuevo y desaparece al
  cerrarlo o abrirlo; los repositorios existentes no se anuncian.
- Las tarjetas de aplicación ya no se expanden ni desplazan la rejilla: la
  descripción se muestra en un panel flotante superpuesto al pasar el cursor o
  enfocar.
- Sondeo de GitHub mucho más espaciado: 12 h por defecto (antes 6 h), ventana
  mínima de 6 h para comprobaciones automáticas al arrancar o mostrar la
  ventana y espera tras fallos o límite de cuota. «Comprobar ahora» sigue
  consultando al instante.
- QR Android: el código apunta a una página de descarga de SuitHov (GitHub
  Pages) con botón grande «Descargar APK», enlace directo y ayuda si el
  navegador móvil se atasca con la redirección de GitHub. La animación de
  generación se dibuja ahora dentro del propio QR con sus módulos reales
  (ensamblaje, haz de escaneo y estallido que se funde con el SVG final), sin
  tapar el modal.
- Nuevo sistema de actualizaciones del ecosistema: manifiesto opcional
  `hovilden-update.json` (activo, SHA-256, instalador, argumentos, procesos a
  cerrar, relanzado y versión mínima de SuitHov), detección de versión también
  por `FileVersion` del ejecutable, cierre de la app en ejecución antes de
  actualizar, verificación de la versión instalada después, relanzado
  automático y botón «Actualizar todo» en Novedades. Contrato documentado en
  `docs/ACTUALIZACIONES.md`.
- Pruebas ampliadas a 56 Rust + 49 Vitest.

## 0.1.2 - Marco Crimson, personalización, gatito y QR animado

- Nuevo icono oficial de SuitHov adaptado a todas las resoluciones (32–512 px,
  ICO multi-tamaño, ICNS y marca interna), ahora también en el desinstalador
  (`uninstallerIcon`). Un hook NSIS (`nsis/hooks.nsh`) avisa al shell con
  `SHChangeNotify` tras instalar o desinstalar para que la barra de tareas y el
  Explorador refresquen el icono cacheado al actualizar sobre la misma ruta.
- Animación de generación del código QR al estilo de Prisma QR: al obtener un
  QR nuevo, los módulos entran volando, un haz de escaneo los recorre y
  estallan hacia fuera dejando ver el código real. Se salta con un clic y se
  omite con «Reducir movimiento».
- Empaquetado limpio con `--no-binary-patching`, iconos y metadatos verificados
  y nueva compilación para evitar el falso positivo heurístico de Windows
  Defender (`Trojan:Win32/Bearfoos.B!ml`) que había puesto en cuarentena al
  ejecutable anterior.
- Ventana transparente con marco fino y panel de contenido redondeado (estilo
  Crimson.Hov): barra de título, lateral y franja del marco comparten
  superficie; el marco se puede desactivar desde Apariencia.
- Interfaz rehecha sin brillos ni degradados decorativos, con radios contenidos,
  superficies planas y estructura más compacta; el héroe «Lo último de
  Hovilden» pasa a ser un banner compacto.
- Iconos de app siempre sobre fondo oscuro opaco: los PNG transparentes ya no
  dejan ver el monograma detrás; el monograma queda como respaldo real cuando
  no hay icono o la imagen falla.
- Personalización persistente: tema, 9 perfiles de color, color de acento
  (presets, selector, hexadecimal y tono), brillo de la interfaz (60–140 %),
  marco redondeado y fondo con imagen local (brillo, transparencia de tarjetas
  y difuminado).
- Gatito animado de donación (Ko-fi / PayPal) con saludos en español, inglés y
  chino; se pausa con modales, con la ventana oculta o con «Reducir
  movimiento», y se puede desactivar o probar desde Ajustes.
- Nuevos comandos IPC `set_background_image` y `clear_background_image` con
  validación de formato y firma binaria; la imagen se guarda en
  `%APPDATA%\com.hovilden.suithov\backgrounds`.
- Animaciones más cuidadas (transición de vistas, hover de iconos y tarjetas,
  barra lateral, modales) y microinteracciones, respetando «Reducir
  movimiento».
- Pruebas ampliadas a 52 Rust + 49 Vitest.

## 0.1.0 - Primera versión pública

- Catálogo híbrido de proyectos públicos de Hovilden: semilla incluida, caché
  persistente con ETag y sincronización anónima con la API pública de GitHub.
- Detección automática de repositorios públicos nuevos y fusión de repos
  `*-Releases` con su aplicación principal.
- Clasificación por plataforma (Windows, Android, Linux, macOS, código fuente) y
  por categoría; tarjetas expansibles al pasar el cursor o enfocar.
- Ficha completa con README original de GitHub, descargas agrupadas, ficha
  técnica y versiones con notas.
- Traducción automática **offline** de READMEs a español, inglés y chino, con
  paquetes de idioma ampliables en `%APPDATA%\com.hovilden.suithov\langpacks`.
- QR generado localmente para descargar APK Android (y compartir cualquier
  descarga).
- Instalación desde la app: NSIS silencioso, MSI, MSIX y ZIP portable, con
  verificación SHA-256, progreso, cancelación y borrado garantizado de
  instaladores temporales.
- Detección de apps Hovilden instaladas en Windows y actualización desde
  «Novedades», con notificaciones.
- Autoactualización de SuitHov desde su release público.
- Inicio con Windows, inicio minimizado, cierre a bandeja con destrucción de
  WebView2 (~2 MB en bandeja), instancia única y recreación de ventana.
- Interfaz en español, inglés y chino; temas oscuro, claro y automático;
  movimiento reducido y barra lateral compacta.
- Secciones Inicio, Catálogo, Novedades, Instaladas, Ajustes y Acerca de.
