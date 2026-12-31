import { useEffect, useRef, useState } from "react";
import { CircleAlert, ImagePlus, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { addFeedbackImages, MAX_FILES, type FeedbackImageFile } from "./FeedbackImageDropzone";

/** Step 3 of the feedback form: paste anywhere on the page, drop, or choose files. */
export function FeedbackScreenshots({ files, onChange, disabled }: {
  files: FeedbackImageFile[];
  onChange: (files: FeedbackImageFile[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const full = files.length >= MAX_FILES;

  const add = (incoming: File[]) => {
    if (disabled || !incoming.length) return;
    const result = addFeedbackImages(files, incoming);
    setError(result.error);
    onChange(result.files);
  };
  const latest = useRef(add);
  latest.current = add;

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const data = event.clipboardData;
      const images = Array.from(data?.items ?? []).flatMap((item) => (item.type.startsWith("image/") && item.getAsFile()) || []);
      if (!images.length) return;
      // Text copied from Word or Excel also carries a picture of itself; in a text box the text is what's wanted.
      const typing = (event.target as Element | null)?.closest?.("input, textarea, [contenteditable]");
      if (typing && data?.types.includes("text/plain")) return;
      event.preventDefault();
      latest.current(images);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const remove = (image: FeedbackImageFile) => {
    URL.revokeObjectURL(image.previewUrl);
    setError(null);
    onChange(files.filter((file) => file.id !== image.id));
  };

  return (
    <div className="fk-indent">
      <div
        className={cn("fk-drop", over && "is-over", full && "is-full")}
        onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(Array.from(e.dataTransfer.files)); }}
        data-testid="drop-screenshots"
      >
        <span className="fk-drop-icon"><ImagePlus aria-hidden /></span>
        {full ? (
          <>
            <p className="fk-drop-title">{MAX_FILES} of {MAX_FILES} screenshots added</p>
            <p className="fk-drop-text">Remove one to add another</p>
          </>
        ) : (
          <>
            <p className="fk-drop-title">Paste a screenshot <kbd>Ctrl+V</kbd> / <kbd>Cmd+V</kbd></p>
            <p className="fk-drop-text">
              Or drag and drop here, or <button type="button" onClick={() => input.current?.click()} disabled={disabled} data-testid="button-choose-file">choose a file</button> · PNG, JPEG, WebP · up to {MAX_FILES} × 10 MB
              {files.length ? ` · ${files.length} of ${MAX_FILES} added` : ""}
            </p>
          </>
        )}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          hidden
          disabled={disabled}
          onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ""; }}
          data-testid="input-screenshots"
        />
      </div>
      {error ? <p className="fk-error" role="alert"><CircleAlert aria-hidden />{error}</p> : null}
      {files.length ? (
        <div className="fk-thumbs">
          {files.map((image, i) => (
            <figure key={image.id}>
              <img src={image.previewUrl} alt={`Screenshot ${i + 1}`} />
              <figcaption>{image.file.name || "Pasted screenshot"} · {Math.max(1, Math.round(image.file.size / 1024)).toLocaleString("en-GB")} KB</figcaption>
              <button type="button" onClick={() => remove(image)} disabled={disabled} aria-label={`Remove screenshot ${i + 1}`} title="Remove"><span><X aria-hidden /></span></button>
            </figure>
          ))}
        </div>
      ) : null}
      <p className="fk-safe"><ShieldCheck aria-hidden />Please avoid including passwords or sensitive personal information in screenshots.</p>
    </div>
  );
}
