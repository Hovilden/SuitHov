# Traducciones offline de SuitHov

SuitHov traduce los READMEs **en tu equipo**, sin conexión y sin enviar texto a
Internet. El motor (`offline-glossary-v1`) vive en `src-tauri/src/translations.rs`
y se apoya en paquetes de idioma JSON.

## Cómo se usa

1. Abre la ficha de cualquier app: verás el README **original** de GitHub.
2. Pulsa una píldora de idioma (`Español`, `English`, `中文` o cualquier paquete
   que hayas agregado).
3. SuitHov detecta el idioma del README y traduce el Markdown conservando su
   estructura.
4. La barra superior de la ficha indica si la traducción es automática, cuántos
   términos se tradujeron y si vino de caché.

Las traducciones se guardan en
`%APPDATA%\com.hovilden.suithov\cache\translations\`. La clave de caché incluye
el idioma destino, el contenido exacto del README y una **firma del contenido
del paquete**: si editas o recargas un glosario, las traducciones viejas dejan
de usarse automáticamente.

## Qué protege el motor

- Bloques de código cercados (```` ``` ```` / `~~~`) y código indentado.
- Código en línea, etiquetas HTML, comentarios HTML, `<pre>`, `<code>`, `<kbd>`,
  `<samp>`, `<script>` y `<style>`.
- URLs, destinos de enlaces e imágenes, autolinks, entidades HTML y frontmatter.
- Estructura Markdown: encabezados, listas, tablas, citas, tareas, énfasis.
- Números, versiones (`v1.2.3`), horas (`12:30`) y cifras (`1,000`).

## Detección de idioma

- **Chino (`zh`)**: proporción significativa de caracteres Han.
- **Español (`es`)**: palabras vacías en español, tildes y signos `¿¡`.
- **Inglés (`en`)**: palabras vacías en inglés.
- Si no hay evidencia suficiente devuelve `und` y no traduce (mejor dejar el
  original que estropearlo).

## Detalles del algoritmo

- **Frases primero, palabras después**: en cada posición se prueban hasta 6
  palabras consecutivas separadas solo por espacios; se aplica la frase más
  larga que exista en el glosario.
- **Tildes**: las claves distinguen tildes (`que` ≠ `qué`, `el` ≠ `él`,
  `esta` ≠ `está`, `como` ≠ `cómo`, `si` ≠ `sí`). Para texto sin tildes existe
  un índice de respaldo que solo incluye claves cuyo equivalente sin tilde es
  inequívoco.
- **Chino como origen**: segmentación por prefijo más largo usando las claves
  Han del glosario.
- **Chino como destino**: contrae espacios entre caracteres Han, convierte
  signos de puntuación a ancho completo cuando no están pegados a cifras o
  versiones y respeta el espaciado alrededor de código y números.
- **Nombres propios**: listas `keep` por glosario (`Tauri`, `Rust`, `Windows`,
  `MoHov`, `Hovilden`…) que nunca se traducen.

### Limitaciones honestas

Es un traductor automático de glosario, no una red neuronal. Con los paquetes
incluidos (~2.000 entradas por par principal y más de 3.000 en total) el
resultado es comprensible y conserva toda la información técnica, pero la
gramática puede sonar telegráfica y algunas palabras poco frecuentes quedan en
el idioma original. La interfaz lo etiqueta siempre como «Traducción automática
sin conexión».

## Paquetes incluidos

| Código | Nombre | Desde | Entradas aproximadas |
| --- | --- | --- | --- |
| `es` | Español | `en`, `zh` | ~1.300 |
| `en` | English | `es`, `zh` | ~1.650 |
| `zh` | 中文 | `es`, `en` | ~1.650 |

Los paquetes viven en `src-tauri/langpacks/` y se incrustan en el binario con
`include_str!`.

## Agregar un idioma nuevo sin recompilar

1. Crea un archivo JSON en `%APPDATA%\com.hovilden.suithov\langpacks\`, por
   ejemplo `ja.json` (puedes llegar a la carpeta desde Ajustes → Idioma y
   traducciones → «Abrir carpeta de idiomas»).
2. Pulsa **Recargar paquetes**. El idioma aparece al instante en la lista de
   paquetes y en las píldoras de todas las fichas.
3. Para quitarlo, borra el archivo y vuelve a pulsar «Recargar paquetes».
4. Si un archivo tiene un código ya incluido (`en`, `es`, `zh`), sus entradas se
   **fusionan** con las del paquete integrado y lo sobrescriben; se marca como
   «Personalizado». Los archivos inválidos se ignoran sin romper la app.

### Formato del paquete

```json
{
  "code": "ja",
  "name": "Japanese",
  "native_name": "日本語",
  "version": 1,
  "source_languages": {
    "es": {
      "phrases": {
        "aplicación de escritorio": "デスクトップアプリ",
        "sin cuentas": "アカウント不要"
      },
      "words": {
        "biblioteca": "ライブラリ",
        "reproductor": "プレーヤー",
        "de": "の",
        "y": "と"
      },
      "keep": ["Tauri", "Rust", "Windows"]
    },
    "en": {
      "phrases": {},
      "words": {}
    }
  }
}
```

- `code`: 2–12 caracteres, empieza por letra, solo `a-z`, `0-9`, `-` o `_`.
- `name` / `native_name`: nombres para Ajustes y para las píldoras.
- `version`: entero; participa en la firma de caché.
- `source_languages`: un glosario por idioma de origen (`es`, `en`, `zh`, o el
  que detecte el motor).
- `phrases`: clave = frase en minúsculas con espacios simples; se prueban de
  más larga a más corta (máximo 6 palabras). Valor = traducción.
- `words`: clave = palabra en minúsculas; valor = traducción.
- `keep`: palabras que nunca deben traducirse (nombres propios).
- Las claves que contienen caracteres Han se usan también para segmentar texto
  chino de origen.

### Mejorar los paquetes incluidos

- `scripts/extend_glossaries.py` contiene el vocabulario técnico añadido a
  `en.json` y `zh.json` a partir de los READMEs reales de Hovilden. Ejecútalo y
  reconstruye; las pruebas comprueban que los paquetes siguen siendo válidos.
- `scripts/analyze-missing.py` analiza los READMEs de la semilla y escribe en
  `.qa/missing_words.txt` las palabras españolas que aún no cubre `en.json`,
  ordenadas por frecuencia. Es la forma más rápida de priorizar vocabulario.

## Pruebas

`cargo test` incluye pruebas de:

- detección de idioma (`es`, `en`, `zh`, `und`);
- traducción español→inglés, español→chino, inglés→español/chino y chino→inglés;
- protección de código, URLs, imágenes, tablas, HTML y frontmatter;
- colisiones de tildes (`que`/`qué`, `el`/`él`, `esta`/`está`, `como`/`cómo`,
  `si`/`sí`);
- paquetes de usuario (sobrescritura, fusión, archivos inválidos, firma);
- validez y tamaño mínimo de los paquetes integrados.

## Ideas para el futuro

- Modelos neuronales ligeros empaquetados como recurso opcional (por ejemplo
  OPUS-MT quantizado) manteniendo el glosario como respaldo instantáneo.
- Descarga opcional de paquetes oficiales de idioma desde un repositorio
  público de Hovilden (seguiría funcionando sin conexión una vez descargados).
- Editor visual de glosarios dentro de Ajustes.
