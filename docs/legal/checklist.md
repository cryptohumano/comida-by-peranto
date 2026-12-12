# Borradores legales — Aviso de Privacidad y Términos

Los textos genéricos están publicados en:

- `/privacidad`
- `/terminos`

Código: `web/src/legal.tsx`.

## Antes de darlos por definitivos

1. Completar los datos del responsable en `.env` / `.env.production` (nunca en Git):
   - `LEGAL_NAME`: nombre completo de la persona física responsable.
   - `LEGAL_RFC`: RFC personal (opcional si no se usa para facturación).
   - `LEGAL_ADDRESS`: domicilio fiscal completo.
   - `LEGAL_PRIVACY_EMAIL`: correo para privacidad y derechos ARCO.
   - `LEGAL_CONTACT_EMAIL`: correo general de contacto.
   - `LEGAL_PHONE`: WhatsApp o teléfono de contacto.
   - `LEGAL_JURISDICTION`: ciudad/estado para jurisdicción.
   - `LEGAL_UPDATED`: fecha visible de última actualización.
   - `LEGAL_APPROVED=1` solo cuando la versión esté revisada y autorizada.

   La constancia del SAT es solo la fuente para copiar esos datos. **No se sube al
   repositorio, no se publica y no se adjunta en el chat.** El aviso y los
   términos muestran únicamente los campos públicos necesarios.
2. Revisión legal bajo LFPDPPP (México) y, si hay usuarios en la UE, GDPR.
3. Revisar el aviso interno si el monitoreo de accesos incluye al personal.
4. Confirmar la retención:
   - Accesos: 90 días.
   - Intentos fallidos: 24 horas.
   - Sesiones: hasta expirar o cerrarse.
5. Confirmar las transferencias reales: Pey/CoDi, Google, Telegram, Resend y Cloudflare. Uber Eats no se consulta por API: es un enlace externo y no se incluye como encargado del tratamiento. El reparto propio puede implicar compartir el domicilio con quien entrega.
6. Activar `LEGAL_APPROVED=1` cuando el documento esté aprobado.
7. Confirmar que las solicitudes ARCO se responden en un plazo no mayor a **20 días hábiles**.
8. Validar con asesoría legal que el borrado de cuenta conserve únicamente los registros contables, fiscales y de seguridad exigidos, y que el plazo de conservación sea el correcto.
9. Confirmar que el aviso describa con precisión los controles de autoservicio: desvincular Google/DID, cancelar marketing, descargar datos y eliminar cuenta.

## Controles de autoservicio

- **Desvincular Google o DID:** exige conservar contraseña o la otra identidad. Al desvincular el DID se revocan y limpian las credenciales activas.
- **Cancelar marketing:** deja el registro de la beta en `OPTED_OUT` y borra nombre, correo y teléfono de ese registro; los datos de la cuenta y los mensajes operativos se conservan.
- **Descargar datos:** entrega un JSON con cuenta, direcciones, marketing, pedidos, reseñas, lealtad y metadatos de credenciales; no incluye el token de sesión ni el JWT.
- **Eliminar cuenta:** requiere escribir `ELIMINAR`, se bloquea con pedido en curso y anonimiza los datos personales sin borrar importes ni registros contables/fiscales.

## Qué monitorea la plataforma

- Inicio y cierre de sesión.
- Intentos fallidos.
- Sesiones expiradas y revocadas.
- IP, navegador y dispositivo.
- No se registran contraseñas, tokens de sesión ni contenido de mensajes.
- La IP completa solo la consulta Administración y esa consulta queda auditada.
