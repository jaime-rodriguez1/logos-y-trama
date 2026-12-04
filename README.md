# Logos & Trama — Estudio Colaborativo de Reflexión, Psicología y Narrativa

Aplicación web colaborativa en línea con interfaz oscura **Noche Azul** (`#090D16` / `#0E1422` / `#3B82F6` / `#38BDF8`), diseñada para escribir y editar **reflexiones de filosofía y psicología** e **historias narrativas**, con **autoguardado en línea en Firebase**, **colaboración en tiempo real por correo electrónico** y **Mentor IA real 100 % gratuito** desplegable en **Vercel**.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fjaime-rodriguez1%2Flogos-y-trama)

## Despliegue 100 % gratuito en Vercel (3 pasos)

1. **Importar en Vercel**:
   - Entra a [vercel.com/new](https://vercel.com/new) con tu cuenta de GitHub y selecciona `jaime-rodriguez1/logos-y-trama`.
   - Vercel detectará automáticamente [vercel.json](vercel.json) (`npm run build` → `dist/` + funciones serverless en `api/`).
2. **Activar la IA real 100 % gratuita** (sin tarjeta de crédito):
   - Crea una clave gratuita en [console.groq.com/keys](https://console.groq.com/keys) (**Groq Free Tier**, hasta 14,400 consultas/día) y/o en [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey) (**Google Gemini Free Tier**).
   - En Vercel → **Settings → Environment Variables**, agrega:
     - `GROQ_API_KEY` = tu clave de Groq (recomendada)
     - `GEMINI_API_KEY` = tu clave de Gemini (opcional, funciona como respaldo automático)
     - `AI_DAILY_LIMIT_PER_USER` = `120` (opcional; delimita el uso para permanecer siempre gratis)
3. **Activar autoguardado en línea y colaboración en vivo (Firebase Spark — Gratis)**:
   - En [console.firebase.google.com](https://console.firebase.google.com), crea un proyecto gratuito (Plan Spark).
   - Habilita **Authentication → Sign-in method → Anonymous** (y opcionalmente **Google**).
   - Habilita **Firestore Database** en modo producción o prueba y configura las reglas para la colección `artifacts/{appId}/public/data/writings_v2/{docId}` permitiendo lectura/escritura a usuarios autenticados (`request.auth != null`).
   - En Vercel → **Settings → Environment Variables**, agrega `FIREBASE_CONFIG_JSON` con el objeto JSON de tu app web de Firebase (o las variables individuales de [.env.example](.env.example)), y haz **Redeploy**.

## Cómo colaborar con el mismo contenido entre dos correos

1. Ambos usuarios abren la URL de Vercel y hacen clic en **Colaborar por Correo** (arriba a la derecha) para conectar su nombre y correo electrónico (o iniciar sesión con Google).
2. El propietario agrega el correo del coautor en **Invitar colaborador por correo** y comparte el enlace del documento.
3. Cada cambio en títulos, capítulos, diálogos socráticos, rumbo, notas, influencias, mapa conceptual o instantáneas se **autoguarda en Firebase** y se **sincroniza en vivo** para que ambos correos vean y editen exactamente el mismo contenido.

## Estructura del proyecto

- [index.html](index.html) — aplicación completa **Logos & Trama** (*Noche Azul* / *Claridad Azul*).
- [api/mentor.js](api/mentor.js) — función serverless de Vercel para el **Mentor IA** (consultas libres sobre cualquier tema + modos socrático/psicológico/narrativo + guardrails de cuota gratuita).
- [api/config.js](api/config.js) — función serverless de Vercel que entrega de forma segura la configuración pública de Firebase y los límites gratuitos de IA.
- [vercel.json](vercel.json) — configuración de despliegue para Vercel.
