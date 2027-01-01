# Actualizaciones del ecosistema Hovilden

SuitHov es el lanzador y actualizador común de las aplicaciones de Hovilden.
Este documento describe cómo detecta las apps instaladas, cómo decide que hay
una actualización y qué contrato puede publicar cada aplicación para que la
actualización sea fiable, verificada y extensible al resto del ecosistema.

## 1. Qué hace SuitHov hoy

1. **Catálogo**: lee las releases públicas de `github.com/Hovilden` (semilla +
   caché con ETag). Cada app con releases tiene su última versión y sus activos
   clasificados por plataforma y tipo (`exe` NSIS, `msi`, `msix`,
   `portable_zip`, `apk`…).
2. **Detección de apps instaladas**:
   - Apps instaladas por SuitHov (instaladores o portables).
   - Apps detectadas en el Registro de Windows (`Uninstall` de HKCU, HKLM y
     WOW6432Node) cuyo `DisplayName` coincide con el nombre de la app.
   - La versión instalada es la mayor entre `DisplayVersion` del Registro y la
     versión de recurso (`FileVersion`) del ejecutable detectado, de modo que
     una actualización que no refresque el Registro también se detecta bien.
3. **¿Hay actualización?** Se compara la versión instalada con la última
   release pública mediante un comparador semver tolerante (`1.2 == 1.2.0`).
4. **Plan de instalación**: si el release publica `hovilden-update.json`, se
   usa su plan (activo, SHA-256, argumentos, procesos a cerrar, relanzado);
   si no, se usa el plan por defecto: mejor activo de Windows del release,
   NSIS `/S`, MSI `msiexec /qn`, MSIX `Add-AppxPackage` o ZIP portable.
5. **Actualización**:
   - Descarga el activo a `%TEMP%\SuitHov\staging`, verifica SHA-256 (hash del
     manifiesto, `digest` de GitHub o `SHA256SUMS.txt`) y borra el instalador
     siempre.
   - Cierra las instancias abiertas de la app (las detectadas por ruta o las
     indicadas en `closeProcesses`) antes de instalar.
   - Ejecuta el instalador en silencio y espera a que termine.
   - **Verifica la versión realmente instalada** tras el instalador; si sigue
     siendo la anterior, informa del fallo en vez de dar la actualización por
     buena.
   - Relanza la app si estaba abierta o si el manifiesto tiene `relaunch: true`.
6. **Interfaz**: «Novedades» lista las apps instaladas con actualización
   disponible, permite actualizar una a una o todas en lote («Actualizar todo»)
   y avisa con notificaciones de Windows. El dock de instalación muestra
   progreso, velocidad y cancelación.

### Sondeo de GitHub

La API pública sin autenticar permite 60 peticiones/hora por IP. Para no
agotarla:

- Por defecto se comprueba cada **12 horas** (configurable en Ajustes:
  1, 3, 6, 12 o 24 h).
- Arrancar la app o volver a mostrar la ventana solo consulta si el catálogo
  tiene más de **6 horas**; las peticiones usan ETag (los 304 no consumen
  cuota) y «Comprobar ahora» siempre consulta.
- Tras un fallo o un límite de cuota se espera (30 min o hasta `rateReset`)
  antes de reintentar. Mientras dura el límite no se lanza ninguna petición
  automática.

## 2. Manifiesto `hovilden-update.json`

Cualquier app puede subir un activo llamado exactamente `hovilden-update.json`
a su release. Es opcional y compatible hacia atrás: si falta, no coincide con
la app/versión del release o SuitHov es demasiado antiguo para entenderlo, se
ignora y se aplica el plan por defecto.

```json
{
  "schema": 1,
  "appId": "mohov",
  "version": "2.0.0",
  "channel": "stable",
  "platforms": {
    "windows": {
      "asset": "MoHov_2.0.0_x64-setup.exe",
      "sha256": "sha256:5f0c...64 caracteres hex...",
      "installer": "nsis",
      "args": ["/S"],
      "closeProcesses": ["mohov.exe"],
      "relaunch": true,
      "minLauncherVersion": "0.1.3"
    }
  }
}
```

| Campo | Obligatorio | Descripción |
| --- | --- | --- |
| `schema` | sí | Debe ser `1`. |
| `appId` | sí | Identificador de la app en el catálogo (p. ej. `mohov`, `crimson.hov`). |
| `version` | sí | Versión de la release; debe coincidir con el tag/versión del release. |
| `channel` | no | Informativo (`stable`, `beta`…). |
| `platforms.windows.asset` | sí | Nombre exacto del activo del release que se debe descargar. |
| `sha256` | recomendado | SHA-256 del activo (hex de 64, con o sin prefijo `sha256:`). Si está, tiene prioridad sobre otros hashes. |
| `installer` | no | `nsis`, `msi`, `msix` o `portable_zip`. Si falta se deduce del activo. |
| `args` | no | Argumentos silenciosos para NSIS (por defecto `["/S"]`). Se pasan como `argv`, nunca por shell; máx. 12 argumentos de 64 caracteres con `[A-Za-z0-9-_=/.:,+ ]`. |
| `closeProcesses` | no | Hasta 16 nombres de ejecutable (`*.exe`) que cerrar antes de actualizar. Nunca se aceptan procesos del sistema ni `suithov.exe`. |
| `relaunch` | no | `true` para relanzar la app al terminar (además se relanza siempre que estuviera abierta). |
| `minLauncherVersion` | no | Si la versión de SuitHov es menor, el manifiesto se ignora y se usa el plan por defecto. |

Validaciones: tamaño máximo 64 KB, JSON estricto, identificador y versión
válidos, nombre de activo sin rutas, y el activo debe existir en el release,
ser instalable de Windows y pertenecer a `github.com/Hovilden/...`.

## 3. Convenciones recomendadas para las apps

Para que SuitHov detecte y actualice una app sin configuración adicional:

1. **Instalador NSIS por usuario** (Tauri `installMode: "currentUser"`) que
   instale en `%LOCALAPPDATA%\<App>` y registre la entrada de desinstalación en
   `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\...` con:
   - `DisplayName` igual al nombre de la app en el catálogo (p. ej. `MoHov`).
   - `DisplayVersion` igual a la versión publicada (`1.2.3`).
   - `Publisher` = `Hovilden`.
   - `DisplayIcon` y `InstallLocation` apuntando al `.exe` y a su carpeta.
2. **Recurso de versión del ejecutable** (`FileVersion`/`ProductVersion`) con
   la misma versión; es el respaldo si el Registro no se actualiza.
3. **Modo silencioso real**: NSIS debe aceptar `/S` sin preguntas ni diálogos
   (Tauri lo hace por defecto). Los códigos de salida distintos de 0 se tratan
   como error.
4. **No exigir que la app esté cerrada**: SuitHov cierra las instancias
   conocidas antes de instalar, pero la app debe tolerar que el instalador la
   sobrescriba sin bloquear archivos.
5. **Publicar `SHA256SUMS.txt`** en cada release (formato `sha256sum`) o el
   campo `digest` de GitHub; si además publicas `hovilden-update.json`, mejor.
6. **Un solo activo Windows preferido** con nombre estable
   (`<App>_<version>_x64-setup.exe`).
7. **Portables**: ZIP con un único ejecutable principal reconocible por nombre;
   SuitHov lo extrae en `%LOCALAPPDATA%\com.hovilden.suithov\portable\<id>` y
   lo actualiza sustituyendo la carpeta.
8. **Firma de código**: opcional, pero recomendable para reducir falsos
   positivos de antivirus y mejorar la reputación de los ejecutables.

### Ejemplo para una app Tauri

En el workflow de release, tras compilar el instalador:

```powershell
$setup = Get-ChildItem src-tauri\target\release\bundle\nsis\*.exe | Select-Object -First 1
$hash = (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower()
@"
{
  "schema": 1,
  "appId": "miapp",
  "version": "$env:VERSION",
  "channel": "stable",
  "platforms": {
    "windows": {
      "asset": "$($setup.Name)",
      "sha256": "sha256:$hash",
      "installer": "nsis",
      "args": ["/S"],
      "closeProcesses": ["miapp.exe"],
      "relaunch": false,
      "minLauncherVersion": "0.1.3"
    }
  }
}
"@ | Set-Content -Encoding UTF8 hovilden-update.json
gh release upload "v$env:VERSION" $setup.FullName hovilden-update.json SHA256SUMS.txt
```

## 4. Seguridad

- Solo se descargan activos de releases de `github.com/Hovilden` (y
  redirecciones de GitHub).
- Hash SHA-256 obligatorio cuando el manifiesto, GitHub o `SHA256SUMS.txt` lo
  aportan.
- Los argumentos del manifiesto se validan y se pasan como `argv` sin shell.
- El cierre de procesos solo afecta a ejecutables dentro de la carpeta de la
  app, a su ejecutable conocido o a nombres `*.exe` validados del manifiesto;
  nunca a SuitHov ni a procesos del sistema.
- Límites de tamaño y número de entradas en descargas, manifiesto y ZIP.

## 5. Próximos pasos sugeridos para el ecosistema

- Publicar `hovilden-update.json` en todas las apps (empezando por las que ya
  usan NSIS por usuario).
- Canales `stable`/`beta` y preestrenos opt-in.
- Historial persistente de actualizaciones y rollback a la versión anterior.
- Actualizaciones diferenciales o firmas de código compartidas para todo
  Hovilden.
