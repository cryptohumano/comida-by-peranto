import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { api } from "./api";
import { useShop } from "./shop";
import { useToast } from "./toast";
import { CopyId } from "./ui";

type Card = { stars: number; goal: number };
type Customer = { id: string; displayName: string };
type Challenge = { challengeId: string; link: string; qr: string; kind: "present" | "enroll" };
type Issued = {
  customer: Customer;
  card: Card;
  reused?: boolean;
  link?: string;
  qr?: string;
  deliveryUrl?: string;
  deliveryQr?: string;
  note?: string;
  attesterDid?: string;
  fullName?: string;
};

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue?: string }[]> };

export function OrderDesk({
  mode,
  onClose,
  onCustomer,
  onError,
}: {
  mode: "present" | "enroll";
  onClose: () => void;
  onCustomer: (customer: { id: string; displayName: string; stars: number; goal: number }) => void;
  onError: (message: string) => void;
}) {
  const [step, setStep] = useState<"form" | "present" | "enroll" | "save">(mode === "present" ? "present" : "form");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);
  const started = useRef(false);
  const { shop } = useShop();
  const toast = useToast();

  async function start(kind: "present" | "enroll") {
    setBusy(true);
    onError("");
    try {
      const row = await api<Challenge>("/api/pos/cigo/challenge", {
        method: "POST",
        body: JSON.stringify({ kind }),
      });
      setChallenge(row);
      setStep(kind === "present" ? "present" : "enroll");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo mostrar el código");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (mode !== "present" || started.current) return;
    started.current = true;
    void start("present");
  }, [mode]);

  async function present(value: string) {
    if (!challenge) return;
    setBusy(true);
    onError("");
    try {
      const found = await api<{ customer: Customer; card: Card }>("/api/pos/cigo/present", {
        method: "POST",
        body: JSON.stringify({ challengeId: challenge.challengeId, code: value.trim() }),
      });
      onCustomer({
        id: found.customer.id,
        displayName: found.customer.displayName,
        stars: found.card.stars,
        goal: found.card.goal,
      });
      toast.ok(`Orden de ${found.customer.displayName}`);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : "CiGo no presentó la credencial");
    } finally {
      setBusy(false);
    }
  }

  async function enroll(value: string) {
    if (!challenge) return;
    setBusy(true);
    onError("");
    try {
      const found = await api<Issued>("/api/pos/cigo/enroll", {
        method: "POST",
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          code: value.trim(),
          fullName: name,
          phone,
        }),
      });
      setIssued(found);
      setStep("save");
      toast.ok(found.reused ? "La credencial ya estaba vigente" : "Credencial emitida");
      onCustomer({
        id: found.customer.id,
        displayName: found.customer.displayName,
        stars: found.card.stars,
        goal: found.card.goal,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se emitió la credencial");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
        {step === "form" ? (
          <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); void start("enroll"); }}>
            <p className="text-sm text-ink/70">El nombre entra en la credencial. Al terminar, la orden queda a nombre de esta persona y el código sale de la caja.</p>
            <input className="rounded-xl border border-line px-3 py-2" placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} required />
            <input className="rounded-xl border border-line px-3 py-2" placeholder="Teléfono" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <button className="rounded-xl bg-pine px-3 py-2 text-white" disabled={busy || name.trim().length < 2}>
              Mostrar código de alta
            </button>
          </form>
        ) : null}
        {step === "present" && challenge ? (
          <div>
            <CodeStep
              title={`En CiGo elige la credencial de ${shop.name} y lee este código. Si la firma cuadra, la orden queda a su nombre.`}
              challenge={challenge}
              code={code}
              busy={busy}
              onCode={setCode}
              onSubmit={(value) => void present(value)}
            />
          </div>
        ) : null}
        {step === "present" && !challenge ? <p className="text-sm text-ink/70">{busy ? "Preparando el código…" : "No se pudo preparar el código."}</p> : null}
        {step === "enroll" && challenge ? (
          <div>
            <CodeStep
              title={`CiGo firma el alta de ${name}. Luego enseña el código de identidad.`}
              challenge={challenge}
              code={code}
              busy={busy}
              onCode={setCode}
              onSubmit={(value) => void enroll(value)}
            />
          </div>
        ) : null}
        {step === "save" && issued ? (
          <div>
            <SaveLink
              title={`Credencial de ${issued.customer?.displayName || issued.fullName || "miembro"}`}
              url={issued.deliveryUrl || issued.link || ""}
              qr={issued.deliveryQr || issued.qr || ""}
              note={issued.note}
              attesterDid={issued.attesterDid}
              doneLabel="Seguir con la orden"
              onDone={onClose}
            />
          </div>
        ) : null}
        {step === "save" ? null : (
          <button className="text-sm underline" type="button" onClick={onClose}>Volver a la orden</button>
        )}
    </div>
  );
}

export function CigoDesk({
  onCustomer,
  onError,
}: {
  onCustomer: (customer: { id: string; displayName: string; stars: number; goal: number }) => void;
  onError: (message: string) => void;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"choose" | "present" | "form" | "enroll" | "save">("choose");
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);

  function reset(next: typeof step) {
    setStep(next);
    setChallenge(null);
    setCode("");
    setIssued(null);
  }

  async function start(kind: "present" | "enroll") {
    setBusy(true);
    onError("");
    try {
      const row = await api<Challenge>("/api/pos/cigo/challenge", {
        method: "POST",
        body: JSON.stringify({ kind }),
      });
      setChallenge(row);
      setStep(kind === "present" ? "present" : "enroll");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo mostrar el código");
    } finally {
      setBusy(false);
    }
  }

  async function present(value: string) {
    if (!challenge) return;
    setBusy(true);
    onError("");
    try {
      const found = await api<{ customer: Customer; card: Card }>("/api/pos/cigo/present", {
        method: "POST",
        body: JSON.stringify({ challengeId: challenge.challengeId, code: value.trim() }),
      });
      onCustomer({
        id: found.customer.id,
        displayName: found.customer.displayName,
        stars: found.card.stars,
        goal: found.card.goal,
      });
      toast.ok(`Orden de ${found.customer.displayName}`);
      setOpen(false);
      reset("choose");
    } catch (err) {
      onError(err instanceof Error ? err.message : "CiGo no presentó la credencial");
    } finally {
      setBusy(false);
    }
  }

  async function enroll(value: string) {
    if (!challenge) return;
    setBusy(true);
    onError("");
    try {
      const found = await api<Issued>("/api/pos/cigo/enroll", {
        method: "POST",
        body: JSON.stringify({
          challengeId: challenge.challengeId,
          code: value.trim(),
          fullName: name,
          phone,
        }),
      });
      setIssued(found);
      setStep("save");
      toast.ok(found.reused ? "La credencial ya estaba vigente" : "Credencial emitida");
      onCustomer({
        id: found.customer.id,
        displayName: found.customer.displayName,
        stars: found.card.stars,
        goal: found.card.goal,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se emitió la credencial");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="underline" onClick={() => { setOpen(true); reset("choose"); }}>
        Acumular puntos con CiGo
      </button>
    );
  }

  return (
    <div className="space-y-3">
      {step === "choose" ? (
        <div className="grid gap-2">
          <p className="text-sm text-ink/70">El cliente enseña su credencial, o se le crea una con los datos de la membresía.</p>
          <button className="rounded-xl bg-pine px-3 py-2 text-white" disabled={busy} onClick={() => void start("present")}>
            Ya tiene credencial
          </button>
          <button className="rounded-xl border border-pine px-3 py-2" onClick={() => reset("form")}>
            Crear credencial
          </button>
        </div>
      ) : null}
      {step === "form" ? (
        <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); void start("enroll"); }}>
          <p className="text-sm text-ink/70">El nombre entra en peranto:Member:v1. El teléfono, si lo anotas, también. La atestigua el administrador de la plataforma.</p>
          <input className="rounded-xl border border-line px-3 py-2" placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} required />
          <input className="rounded-xl border border-line px-3 py-2" placeholder="Teléfono" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <button className="rounded-xl bg-pine px-3 py-2 text-white" disabled={busy || name.trim().length < 2}>
            Mostrar código de alta
          </button>
        </form>
      ) : null}
      {step === "present" && challenge ? (
        <CodeStep
          title="El cliente abre su credencial en CiGo y lee este código."
          challenge={challenge}
          code={code}
          busy={busy}
          onCode={setCode}
          onSubmit={(value) => void present(value)}
        />
      ) : null}
      {step === "enroll" && challenge ? (
        <CodeStep
          title={`CiGo firma el alta de ${name}. Luego enseña el código de identidad.`}
          challenge={challenge}
          code={code}
          busy={busy}
          onCode={setCode}
          onSubmit={(value) => void enroll(value)}
        />
      ) : null}
      {step === "save" && issued ? (
        <SaveLink
          title={`Credencial de ${issued.customer?.displayName || issued.fullName || "miembro"}`}
          url={issued.deliveryUrl || issued.link || ""}
          qr={issued.deliveryQr || issued.qr || ""}
          note={issued.note}
          attesterDid={issued.attesterDid}
          onDone={() => { setOpen(false); reset("choose"); }}
        />
      ) : null}
      <button className="text-sm underline" onClick={() => setOpen(false)}>Cerrar</button>
    </div>
  );
}

export function CredentialHandoff({
  customerId,
  onError,
}: {
  customerId?: string;
  onError: (message: string) => void;
}) {
  const [issued, setIssued] = useState<Issued | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setBusy(true);
    onError("");
    try {
      const found = await api<Issued>("/api/pos/cigo/deliver", {
        method: "POST",
        body: JSON.stringify(customerId ? { customerId } : {}),
      });
      setIssued(found);
    } catch (err) {
      onError(err instanceof Error ? err.message : "No está el enlace de la credencial");
    } finally {
      setBusy(false);
    }
  }

  if (issued?.deliveryUrl) {
    return (
      <SaveLink
        title={issued.fullName ? `Credencial de ${issued.fullName}` : "Credencial de miembro"}
        url={issued.deliveryUrl}
        qr={issued.deliveryQr || ""}
        onDone={() => setIssued(null)}
      />
    );
  }

  return (
    <button className="underline" disabled={busy} onClick={() => void load()}>
      Enlace para CiGo
    </button>
  );
}

function SaveLink({
  title,
  url,
  qr,
  note,
  attesterDid,
  doneLabel,
  onDone,
}: {
  title: string;
  url: string;
  qr: string;
  note?: string;
  attesterDid?: string;
  doneLabel?: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-2 text-center">
      <p className="text-sm">{title}. CiGo lee este código y, en Recibir, guarda la credencial.</p>
      {qr ? <img src={qr} alt="Enlace de descarga para CiGo" className="mx-auto w-52 rounded-xl bg-white p-2" /> : null}
      <p className="break-all text-xs">{url}</p>
      <button className="w-full rounded-xl bg-pine px-3 py-2 text-white" type="button" onClick={() => void copy()}>
        {copied ? "Enlace copiado" : "Copiar enlace"}
      </button>
      {attesterDid ? <p className="text-xs text-ink/60">Atestador <CopyId value={attesterDid} /></p> : null}
      {note ? <p className="text-sm text-pine">{note}</p> : null}
      <button className="w-full rounded-xl bg-moss px-3 py-2 text-white" type="button" onClick={onDone}>{doneLabel ?? "Listo"}</button>
    </div>
  );
}

function CodeStep({
  title,
  challenge,
  code,
  busy,
  onCode,
  onSubmit,
}: {
  title: string;
  challenge: Challenge;
  code: string;
  busy: boolean;
  onCode: (value: string) => void;
  onSubmit: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <p className="text-sm">{title}</p>
      {challenge.qr ? <img src={challenge.qr} alt="Reto para CiGo" className="mx-auto w-48 rounded-xl bg-white p-2" /> : <p className="break-all text-xs">{challenge.link}</p>}
      <QrCamera onCode={(value) => onSubmit(value)} />
      <textarea className="w-full rounded-xl border border-line px-3 py-2 text-xs" rows={3} placeholder="O pega aquí el código de CiGo" value={code} onChange={(e) => onCode(e.target.value)} />
      <button className="w-full rounded-xl bg-copper px-3 py-2 text-white" disabled={busy || code.trim().length < 10} onClick={() => onSubmit(code)}>
        Usar este código
      </button>
    </div>
  );
}

export function QrCamera({ onCode, autoStart = false }: { onCode: (value: string) => void; autoStart?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(autoStart);
  const [note, setNote] = useState("");
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => {
    if (!live) return;
    const video = videoRef.current;
    if (!video || !navigator.mediaDevices?.getUserMedia) {
      setNote("Este navegador no abre la cámara. Pega el código.");
      setLive(false);
      return;
    }
    let stop = false;
    let stream: MediaStream | null = null;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });

    function release(media: MediaStream | null) {
      media?.getTracks().forEach((track) => track.stop());
    }

    function readFrame(view: HTMLVideoElement) {
      if (!context || view.readyState < 2 || !view.videoWidth) return "";
      const width = Math.min(view.videoWidth, 640);
      const height = Math.max(1, Math.round((view.videoHeight * width) / view.videoWidth));
      canvas.width = width;
      canvas.height = height;
      context.drawImage(view, 0, 0, width, height);
      const image = context.getImageData(0, 0, width, height);
      const code = jsQR(image.data, width, height, { inversionAttempts: "attemptBoth" });
      const value = code?.data.trim() ?? "";
      return value.startsWith("aura://") ? "" : value;
    }

    async function openCamera() {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
      } catch (error) {
        if (stop || (error instanceof DOMException && error.name === "NotAllowedError")) throw error;
        return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
    }

    openCamera()
      .then(async (media) => {
        if (stop) {
          release(media);
          return;
        }
        stream = media;
        video.srcObject = media;
        video.muted = true;
        await video.play().catch(() => undefined);
        video.scrollIntoView({ block: "nearest" });
        while (!stop) {
          const value = readFrame(video);
          if (value) {
            onCodeRef.current(value);
            stop = true;
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 280));
        }
      })
      .catch((error: unknown) => {
        if (stop) return;
        const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError");
        setNote(
          denied
            ? "El navegador bloqueó la cámara. Permite el acceso en la barra de dirección y vuelve a abrirla."
            : "No pude abrir la cámara. Revisa que otro programa no la esté usando.",
        );
        setLive(false);
      });

    return () => {
      stop = true;
      release(stream);
      video.srcObject = null;
    };
  }, [live]);

  return (
    <div>
      <video
        ref={videoRef}
        className={live ? "aspect-square w-full rounded-xl bg-black object-cover" : "hidden"}
        autoPlay
        muted
        playsInline
      />
      {live ? <p className="text-xs text-ink/70">Cámara encendida. Acerca el código que muestra CiGo.</p> : null}
      <button
        type="button"
        className="mt-2 w-full rounded-xl border border-line px-3 py-2"
        onClick={() => {
          setNote("");
          setLive((value) => !value);
        }}
      >
        {live ? "Cerrar cámara" : "Leer el código de CiGo"}
      </button>
      {note ? <p className="mt-1 text-xs text-brick">{note}</p> : null}
    </div>
  );
}
