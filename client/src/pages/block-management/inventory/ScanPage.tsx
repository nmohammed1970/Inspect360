import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import jsQR from "jsqr";
import { Camera, CameraOff, CircleAlert, Loader2, Search } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { StockPage } from "./StockParts";
import { API, HOME, useFilters } from "./stockUi";

/** Our labels hold a link, so a phone's own camera can open them. Suppliers' barcodes are plain numbers. */
export function readCode(text: string) {
  try {
    const url = new URL(text);
    return url.pathname === `${HOME}/scan` ? url.searchParams.get("code") ?? "" : text;
  } catch {
    return text.trim();
  }
}

type Reader = (video: HTMLVideoElement) => Promise<string | null>;
async function makeReader(): Promise<Reader> {
  const Native = (window as any).BarcodeDetector;
  if (Native) {
    try {
      const wanted = ["qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "data_matrix"];
      const known: string[] = await Native.getSupportedFormats();
      const formats = wanted.filter((f) => known.includes(f));
      if (formats.length) {
        const detector = new Native({ formats });
        return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
      }
    } catch {
      // The browser has it but can't use it. Fall through.
    }
  }
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    canvas.width = 640;
    canvas.height = Math.round((640 * video.videoHeight) / video.videoWidth);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data ?? null;
  };
}

function Scanner() {
  const [, navigate] = useLocation();
  const linked = useFilters().get("code");
  const video = useRef<HTMLVideoElement>(null);
  const [on, setOn] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  const open = async (raw: string) => {
    const code = readCode(raw);
    if (!code) return setProblem("Type or scan a code.");
    setBusy(true);
    setProblem("");
    try {
      const found = await (await apiRequest("GET", `${API}/lookup?code=${encodeURIComponent(code)}`)).json();
      navigate(`${HOME}/${found.kind === "item" ? "items" : "locations"}/${found.id}`, { replace: !!linked });
    } catch (error) {
      setText(code);
      setProblem((error as Error).message);
      setBusy(false);
    }
  };
  useEffect(() => {
    if (linked) void open(linked);
  }, [linked]);

  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer = 0;
    const fail = (message: string) => { if (!stopped) { setProblem(message); setOn(false); } };
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (stopped) return stream.getTracks().forEach((t) => t.stop());
        video.current!.srcObject = stream;
        await video.current!.play();
        const read = await makeReader();
        const look = async () => {
          if (stopped) return;
          const code = video.current?.videoWidth ? await read(video.current).catch(() => null) : null;
          if (stopped) return;
          if (code) {
            setOn(false);
            return void open(code);
          }
          timer = window.setTimeout(() => void look(), 250);
        };
        void look();
      } catch (error) {
        fail((error as Error).name === "NotAllowedError" ? "The camera isn't allowed. Allow it in your browser, or type the code." : "No camera could be used. Type the code instead.");
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [on]);

  return (
    <div className="st-scan">
      {on ? <div className="st-camera"><video ref={video} muted playsInline aria-label="Camera" /></div> : null}
      <div className="st-buttons" style={{ justifyContent: "center" }}><button type="button" className="pp-btn is-teal" disabled={busy} onClick={() => { setProblem(""); setOn(!on); }} data-testid="button-camera">{on ? <CameraOff aria-hidden /> : <Camera aria-hidden />} {on ? "Stop the camera" : "Use the camera"}</button></div>
      <form className="st-code" onSubmit={(e) => { e.preventDefault(); void open(text); }}>
        <label htmlFor="stock-code" className="sr-only">SKU, store reference or barcode</label>
        <div className="rent-input"><input id="stock-code" placeholder="SKU, store reference or barcode" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} data-testid="input-stock-code" /></div>
        <button type="submit" className="pp-btn" disabled={busy} data-testid="button-find-code">{busy ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />} Find</button>
      </form>
      {problem ? <p className="rent-warning is-bad st-gap" role="alert"><CircleAlert aria-hidden /> {problem}</p> : null}
    </div>
  );
}

export default function ScanPage() {
  return <StockPage title="Scan" sub="Scan a label or barcode, or type its code.">{() => <Scanner />}</StockPage>;
}
