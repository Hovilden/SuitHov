# Historial de cambios

## 0.1.0 — Primera versión pública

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
