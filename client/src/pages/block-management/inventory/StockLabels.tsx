import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Minus, Plus, Printer } from "lucide-react";
import { Drawer } from "@/components/portal/Drawer";
import { HOME } from "./stockUi";

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Prints a label. The code only opens the app: it holds no stock details, and signing in is still needed. */
export function LabelDrawer({ title, code, scanCode, onClose }: { title: string; code: string; scanCode: string; onClose: () => void }) {
  const [image, setImage] = useState("");
  const [copies, setCopies] = useState(1);
  useEffect(() => {
    void QRCode.toDataURL(`${window.location.origin}${HOME}/scan?code=${encodeURIComponent(scanCode)}`, { margin: 1, width: 480, errorCorrectionLevel: "M" }).then(setImage);
  }, [scanCode]);
  const print = () => {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    frame.srcdoc = `<!doctype html><title>Labels</title><style>@page{margin:8mm}body{margin:0;font-family:Arial,sans-serif;display:flex;flex-wrap:wrap;gap:4mm}div{width:60mm;padding:3mm;border:1px dashed #999;text-align:center;break-inside:avoid;box-sizing:border-box}img{width:36mm;height:36mm}b{display:block;font-size:12pt;overflow-wrap:anywhere}span{font:10pt monospace}</style>${`<div><img src="${image}" alt=""><b>${escape(title)}</b><span>${escape(code)}</span></div>`.repeat(copies)}`;
    frame.onload = () => {
      frame.contentWindow!.focus();
      frame.contentWindow!.print();
      setTimeout(() => frame.remove(), 60_000);
    };
    document.body.appendChild(frame);
  };
  return (
    <Drawer onClose={onClose} kind="Label" title={title} text="Scan it to open this record. It works only for people who are signed in and allowed to see it." footer={<><button type="button" className="pp-btn is-teal" disabled={!image} onClick={print}><Printer aria-hidden /> Print</button><button type="button" className="pp-btn" onClick={onClose}>Close</button></>}>
      <div className="rent-card" style={{ textAlign: "center" }}>
        {image ? <img src={image} alt={`QR code for ${title}`} className="st-qr" data-testid="img-stock-qr" /> : <div className="pp-skeleton st-qr" />}
        <p className="rent-strong">{title}</p><p className="rent-mono">{code}</p>
      </div>
      <div className="st-buttons" style={{ justifyContent: "center", alignItems: "center" }}>
        <button type="button" className="pp-btn is-icon" aria-label="Fewer copies" disabled={copies <= 1} onClick={() => setCopies(copies - 1)}><Minus aria-hidden /></button>
        <span aria-live="polite">{copies} {copies === 1 ? "copy" : "copies"}</span>
        <button type="button" className="pp-btn is-icon" aria-label="More copies" disabled={copies >= 60} onClick={() => setCopies(copies + 1)}><Plus aria-hidden /></button>
      </div>
    </Drawer>
  );
}
