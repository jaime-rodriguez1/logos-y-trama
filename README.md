# Logos & Trama — Estudio Colaborativo de Reflexión, Psicología y Narrativa

Aplicación web colaborativa diseñada para escribir y editar **reflexiones de filosofía y psicología** así como **historias y narrativa literaria**, conservando la estructura editorial completa de **Logos & Trama** con la interfaz oscura **Noche Azul** (`#090D16` / `#0E1422` / `#3B82F6` / `#38BDF8`) y modo alternativo **Claridad Azul**.

## Estructura y funcionalidades

- **Cabecera Global de Control**:
  - Indicador de sincronización en vivo (*Guardado local instantáneo* en IndexedDB + *Nube en vivo* opcional con Firebase).
  - Selector central **Editor** / **Mapa Conceptual**.
  - Barra de **Presencia y Colaboración por Correo** (con acceso rápido por nombre y correo o inicio de sesión con Google).
  - Configuración de **Nube**, instalación **PWA** (*Instalar App*), **Recorrido Guiado** de 3 pasos (`?`), selector de tema (*Noche Azul* / *Claridad Azul*) y **Modo Zen**.
- **Panel Izquierdo — Esquema Vivo**:
  - Creación de documentos con 4 plantillas (*Ensayo Filosófico*, *Reflexión Psicológica*, *Historia / Relato* y *Lienzo en Blanco*).
  - Capítulos reordenables mediante arrastrar y soltar (*drag & drop*), vista por *Capítulo activo* o *Manuscrito completo*, y filtro cruzado por `#etiquetas`.
- **Espacio Central — Editor Literario & Mapa Conceptual**:
  - Editor enriquecido en tipografía *Lora*, bloques de **Diálogo Socrático** (*Tesis / Hipótesis* vs *Antítesis / Interpretación Psicológica*), menú flotante contextual al subrayar pasajes y barra inferior de métricas (*Ritmo de frases*, *Riqueza léxica* y *Distribución de capítulos*).
  - **Mapa Conceptual** interactivo con nodos arrastrables, conexiones etiquetadas en SVG y conversión directa de cualquier nodo en capítulo.
- **Panel Derecho — Brújula Creativa (5 pestañas)**:
  - **Rumbo**: tesis o premisa central, tono del escrito e hitos con estado (*Pendiente*, *En curso*, *Completado*).
  - **Notas**: notas marginales categorizadas y vinculadas a citas seleccionadas del texto.
  - **Influencias**: biblioteca de referentes filosóficos, psicológicos y literarios con inserción directa de citas.
  - **Versiones y Guardado**: instantáneas de versión, **Comparador visual Diff** y exportación en `.md`, `.html`, `.txt`, `.json` (respaldo re-importable) e impresión / PDF.
  - **Mentor IA**: asistencia contextual (* Cuestionar Socrático*, *Psicología*, * Expandir Trama*, *Síntesis*).

## Uso y despliegue

- **Despliegue estático (Netlify / GitHub Pages)**: publica directamente [index.html](index.html) en la raíz o la carpeta `dist/` tras ejecutar `npm run build`.
- **Ejecución local con servidor Node**:

```bash
npm install
npm run build
npm start
```
