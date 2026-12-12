import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";

type LegalData = {
  name: string;
  rfc: string;
  address: string;
  privacyEmail: string;
  contactEmail: string;
  phone: string;
  jurisdiction: string;
  updatedAt: string;
  approved: boolean;
};

const EMPTY_LEGAL: LegalData = {
  name: "",
  rfc: "",
  address: "",
  privacyEmail: "",
  contactEmail: "",
  phone: "",
  jurisdiction: "",
  updatedAt: "",
  approved: false,
};

function useLegal() {
  const [legal, setLegal] = useState<LegalData>(EMPTY_LEGAL);
  useEffect(() => {
    let active = true;
    api<LegalData>("/api/legal")
      .then((data) => {
        if (active) setLegal({ ...EMPTY_LEGAL, ...data });
      })
      .catch(() => {
        /* se muestran los pendientes */
      });
    return () => {
      active = false;
    };
  }, []);
  return legal;
}

function LegalLayout({
  title,
  legal,
  children,
}: {
  title: string;
  legal: LegalData;
  children: ReactNode;
}) {
  return (
    <main className="min-h-screen bg-paper px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <Link to="/" className="text-sm font-semibold text-pine underline">
          ← Volver a la tienda
        </Link>
        {!legal.approved ? (
          <div className="mt-4 rounded-2xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Versión preliminar. Este documento es una base genérica y será reemplazado por la versión revisada y autorizada.
          </div>
        ) : null}
        <h1 className="mt-5 font-display text-4xl italic text-pine">{title}</h1>
        <p className="mt-1 text-sm text-ink/50">La Casa de la Papa · Comida by Peranto</p>
        <div className="mt-6 space-y-5 rounded-2xl border border-line bg-card px-4 py-5 text-sm leading-relaxed text-ink/75">
          {children}
        </div>
        <p className="mt-6 text-xs text-ink/45">
          Última actualización:{" "}
          {legal.updatedAt ? legal.updatedAt : <mark className="rounded bg-amber-100 px-1">[fecha]</mark>}
        </p>
      </div>
    </main>
  );
}

function H2({ children }: { children: ReactNode }) {
  return <h2 className="pt-2 text-base font-semibold text-pine">{children}</h2>;
}

function P({ children }: { children: ReactNode }) {
  return <p>{children}</p>;
}

function Pending({ children }: { children: ReactNode }) {
  return <mark className="rounded bg-amber-100 px-1">{children}</mark>;
}

function Value({ value, fallback }: { value: string; fallback: string }) {
  return value ? <>{value}</> : <Pending>{fallback}</Pending>;
}

function Mail({ value, fallback }: { value: string; fallback: string }) {
  return value ? (
    <a className="text-pine underline" href={`mailto:${value}`}>
      {value}
    </a>
  ) : (
    <Pending>{fallback}</Pending>
  );
}

function WhatsApp({ value }: { value: string }) {
  const phone = value || "+52 56 2120 8481";
  const digits = phone.replace(/\D/g, "");
  return (
    <a className="text-pine underline" href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer">
      {phone}
    </a>
  );
}

export function PrivacyPage() {
  const legal = useLegal();
  return (
    <LegalLayout title="Aviso de Privacidad y Tratamiento de Datos" legal={legal}>
      <H2>1. Responsable del tratamiento</H2>
      <P>
        <Value value={legal.name} fallback="[nombre del responsable]" />
        {legal.rfc ? <>, con RFC <Value value={legal.rfc} fallback="[RFC]" /></> : null} y domicilio en{" "}
        <Value value={legal.address} fallback="[domicilio fiscal]" />, es responsable del tratamiento de los
        datos personales que se recaban a través de <strong>comida.peranto.app</strong>, el puesto{" "}
        <strong>La Casa de la Papa</strong> y sus canales de atención.
      </P>
      <P>
        Contacto para privacidad y derechos ARCO:{" "}
        <Mail value={legal.privacyEmail} fallback="[correo de privacidad]" /> · WhatsApp{" "}
        <WhatsApp value={legal.phone} />
        .
      </P>

      <H2>2. Datos que recabamos</H2>
      <P>
        Datos de identificación y contacto (nombre, correo, WhatsApp, domicilio de entrega), datos de la
        cuenta (credenciales, DID, identificadores de acceso), datos de pedidos y compras, datos de pago
        (referencias y confirmaciones de CoDi/SPEI; no almacenamos números de tarjeta ni contraseñas
        bancarias), datos de lealtad y reseñas, y datos técnicos de seguridad (dirección IP, navegador,
        dispositivo, fecha y hora de acceso).
      </P>

      <H2>3. Finalidades primarias</H2>
      <P>
        Operar la tienda y el servicio de pedidos; preparar, cobrar y entregar pedidos; gestionar cuentas,
        accesos y credenciales; atender dudas, aclaraciones y reseñas; administrar lealtad y promociones;
        cumplir obligaciones fiscales, contables y legales; prevenir fraude, accesos no autorizados y
        proteger la seguridad de la plataforma.
      </P>

      <H2>4. Finalidades secundarias</H2>
      <P>
        Enviar promociones, novedades y recordatorios por correo, WhatsApp o medios equivalentes. Puedes
        cancelar este consentimiento en cualquier momento desde <strong>Perfil → Accesos y seguridad →
        Avisos de marketing</strong>. Al cancelarlo, tu registro de la beta queda como opt-out y borramos
        de él nombre, correo y teléfono; conservamos los datos de tu cuenta y los mensajes necesarios para
        operar tus pedidos. También puedes solicitar la negativa por nuestros canales de contacto, sin que
        ello afecte el servicio principal.
      </P>

      <H2>5. Transferencias y encargados</H2>
      <P>
        Para operar el servicio podemos apoyarnos en proveedores de hosting, seguridad, mensajería,
        correo, pagos y entrega, entre ellos Pey/CoDi, Google, Telegram, Resend, Cloudflare y servicios
        de reparto. Estas transferencias se limitan a lo necesario para la finalidad correspondiente y,
        cuando aplique, se realizan con base en el consentimiento o en una excepción legal.
      </P>

      <H2>6. Retención</H2>
      <P>
        Los datos de pedidos, pagos y contabilidad se conservan por el plazo legal aplicable. Los
        registros de acceso (IP, navegador, dispositivo, entrada y salida) se conservan hasta{" "}
        <strong>90 días</strong>; los intentos fallidos de acceso, hasta <strong>24 horas</strong>; las
        sesiones activas se eliminan al expirar o al cerrarse. Después de esos plazos se eliminan o
        anonimizan, salvo que exista una obligación legal o una investigación de seguridad en curso.
      </P>
      <P>
        Si eliminas tu cuenta, anonimizamos tus datos personales y borramos direcciones, reseñas,
        lealtad, sesiones y datos personales contenidos en credenciales y pedidos. Conservamos los
        importes, asientos contables y fiscales, y los registros mínimos de seguridad que la ley exige.
      </P>

      <H2>7. Seguridad y monitoreo de accesos</H2>
      <P>
        Registramos eventos de inicio y cierre de sesión, dirección IP, navegador y dispositivo con fines
        de seguridad, prevención de fraude y auditoría. No registramos contraseñas, tokens de sesión ni
        contenido de comunicaciones. El acceso al panel de accesos está restringido al personal
        autorizado; la IP completa solo la consulta Administración y esa consulta queda auditada.
      </P>

      <H2>8. Derechos ARCO y controles de la cuenta</H2>
      <P>
        Puedes solicitar el acceso, rectificación, cancelación u oposición al tratamiento de tus datos,
        así como revocar tu consentimiento, escribiendo a{" "}
        <Mail value={legal.privacyEmail} fallback="[correo de privacidad]" /> o por WhatsApp. Indica tu
        nombre, el dato que deseas ejercer y un medio para contactarte. Responderemos en un plazo no mayor
        a <strong>20 días hábiles</strong>.
      </P>
      <P>
        Desde <strong>Perfil → Accesos y seguridad</strong> también puedes descargar una copia de tus
        datos en JSON, cancelar los avisos de marketing y desvincular Google o tu DID. Para desvincular
        una identidad debes conservar otro método de acceso, como contraseña o la otra identidad, para no
        dejar tu cuenta sin entrada.
      </P>
      <P>
        Para eliminar tu cuenta escribe <strong>ELIMINAR</strong> en la confirmación. La eliminación no
        procede mientras tengas un pedido en curso. Al completarse, anonimizamos tus datos personales,
        revocamos y limpiamos tus credenciales, y conservamos únicamente los registros contables,
        fiscales y de seguridad exigidos por ley.
      </P>

      <H2>9. Cookies y tecnologías</H2>
      <P>
        Usamos cookies de sesión y almacenamiento local necesarios para mantener tu acceso y tu carrito.
        No usamos cookies publicitarias de terceros en la tienda. Los mapas de entrega pueden cargar
        recursos de OpenStreetMap.
      </P>

      <H2>10. Cambios al aviso</H2>
      <P>
        Podemos actualizar este aviso por cambios legales, operativos o de seguridad. Publicaremos la
        versión vigente en esta página con su fecha de actualización.
      </P>
    </LegalLayout>
  );
}

export function TermsPage() {
  const legal = useLegal();
  return (
    <LegalLayout title="Términos y Condiciones" legal={legal}>
      <H2>1. Identificación</H2>
      <P>
        Estos términos regulan el uso de <strong>comida.peranto.app</strong> y los servicios de{" "}
        <strong>La Casa de la Papa</strong>, operados por{" "}
        <Value value={legal.name} fallback="[nombre del responsable]" />
        {legal.rfc ? <>, RFC <Value value={legal.rfc} fallback="[RFC]" /></> : null}, con domicilio en{" "}
        <Value value={legal.address} fallback="[domicilio fiscal]" />.
      </P>

      <H2>2. Cuenta y credenciales</H2>
      <P>
        Para pedir en línea puedes crear una cuenta o entrar con Google, Aura/CiGo o correo y contraseña.
        Eres responsable de mantener tus credenciales seguras y de la actividad de tu cuenta. No compartas
        tu contraseña. Si detectas un acceso no autorizado, avísanos de inmediato para suspender la cuenta
        y cerrar sus sesiones.
      </P>
      <P>
        Desde <strong>Perfil → Accesos y seguridad</strong> puedes vincular o desvincular Google y tu DID,
        descargar tus datos, cancelar los avisos de marketing y eliminar tu cuenta. Para desvincular una
        identidad debes conservar otro método de acceso. La eliminación requiere confirmación con la
        palabra <strong>ELIMINAR</strong>, no está disponible con un pedido en curso y conserva solo los
        registros contables, fiscales y de seguridad exigidos por ley.
      </P>

      <H2>3. Pedidos y disponibilidad</H2>
      <P>
        Los pedidos están sujetos a disponibilidad, horario, zona de entrega y capacidad de cocina. La
        confirmación del pedido puede requerir anticipo según el tipo de servicio. Los tiempos son
        estimados y pueden variar por demanda o causas externas.
      </P>

      <H2>4. Precios y pagos</H2>
      <P>
        Los precios se muestran en pesos mexicanos e incluyen los impuestos aplicables. Aceptamos efectivo,
        transferencia, CoDi/SPEI y los medios habilitados en el checkout. Pey/CoDi puede cobrar su propia
        comisión; el monto base del pedido se muestra antes de pagar. No almacenamos datos completos de
        tarjetas.
      </P>

      <H2>5. Entrega y recolección</H2>
      <P>
        La entrega se realiza dentro de la zona publicada. Si eliges recoger, debes acudir al puesto en el
        horario acordado. Si no es posible entregar por datos incorrectos o ausencia, el pedido puede
        quedar como no-show o reprogramarse según disponibilidad.
      </P>

      <H2>6. Cancelaciones y reembolsos</H2>
      <P>
        Las cancelaciones se rigen por las reglas mostradas al confirmar el pedido y por el estado de
        preparación. Los anticipos pueden ser no reembolsables cuando el pedido ya entró a cocina o cuando
        se trata de un evento con reserva. Los reembolsos, cuando procedan, se realizan por el mismo medio
        de pago o por el que acuerde el puesto.
      </P>

      <H2>7. Eventos y anticipos</H2>
      <P>
        Los pedidos de evento pueden requerir un anticipo y una fecha programada. La disponibilidad se
        confirma al recibir el anticipo. Las condiciones específicas de cada evento se informan antes de
        pagar.
      </P>

      <H2>8. Lealtad y promociones</H2>
      <P>
        Las estrellas, regalos, precios con credencial y promociones se sujetan a las reglas publicadas,
        vigencia y disponibilidad. No son acumulables salvo que se indique. El uso indebido puede cancelar
        beneficios.
      </P>

      <H2>9. Uso permitido y seguridad</H2>
      <P>
        No está permitido usar la plataforma para fraude, abuso, extracción masiva de datos, intentos de
        acceso no autorizado o interferir con el servicio. Registramos accesos y aplicamos límites de
        solicitudes. Podemos suspender cuentas ante un riesgo de seguridad, sin perjuicio de las acciones
        legales que correspondan.
      </P>

      <H2>10. Propiedad intelectual</H2>
      <P>
        La marca, el diseño, los textos, las fotos y el software de la plataforma pertenecen a sus
        titulares. No puedes reproducirlos o usarlos comercialmente sin autorización.
      </P>

      <H2>11. Responsabilidad</H2>
      <P>
        El servicio se presta con la diligencia razonable. No somos responsables por fallas de internet,
        dispositivos, servicios de pago o causas de fuerza mayor. Nuestra responsabilidad se limita, en la
        medida permitida por la ley, al monto del pedido afectado.
      </P>

      <H2>12. Modificaciones, ley y jurisdicción</H2>
      <P>
        Podemos actualizar estos términos. La versión vigente se publica en esta página. Se rigen por las
        leyes de los Estados Unidos Mexicanos y por los tribunales competentes de{" "}
        <Value value={legal.jurisdiction} fallback="[jurisdicción]" />, sin perjuicio de los derechos del
        consumidor.
      </P>

      <H2>13. Contacto</H2>
      <P>
        Dudas, aclaraciones o solicitudes:{" "}
        <Mail value={legal.contactEmail} fallback="[correo de contacto]" /> · WhatsApp{" "}
        <WhatsApp value={legal.phone} />
        .
      </P>
    </LegalLayout>
  );
}
