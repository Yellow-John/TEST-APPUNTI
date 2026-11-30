"use client";
import { uuid } from "./db";
import { compressImage } from "./image";
import { supabase } from "./supabase/client";

/** Carica un file nello storage dell'utente e restituisce il percorso. */
export async function uploadFile(blob: Blob, folder: string, ext: string): Promise<string> {
  const {
    data: { user },
  } = await supabase().auth.getUser();
  if (!user) throw new Error("Devi effettuare l'accesso");
  const path = `${user.id}/${folder}/${uuid()}.${ext}`;
  const { error } = await supabase().storage.from("files").upload(path, blob, {
    contentType: blob.type || undefined,
    upsert: false,
  });
  if (error) throw new Error(`Caricamento non riuscito: ${error.message}`);
  return path;
}

/** URL stabile per visualizzare un file privato (servito da /api/file). */
export function fileUrl(path: string): string {
  return `/api/file/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/** Immagini di un "incolla" o "trascina". Alcuni browser mettono gli screenshot solo in `items`, non in `files`. */
export function imagesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const files = Array.from(dt.files).filter((f) => f.type.startsWith("image/"));
  if (files.length) return files;
  return Array.from(dt.items)
    .filter((i) => i.kind === "file" && i.type.startsWith("image/"))
    .map((i) => i.getAsFile())
    .filter((f): f is File => !!f);
}

/** Immagini negli appunti di sistema, lette con un pulsante: sul telefono "Incolla" in un campo di testo incolla solo testo. */
export async function readClipboardImages(): Promise<File[]> {
  const out: File[] = [];
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => t.startsWith("image/"));
    if (type) out.push(new File([await item.getType(type)], `image.${type.split("/")[1]}`, { type }));
  }
  return out;
}

/**
 * Inserisce subito un segnaposto per ogni immagine (`put`), poi la comprime, la carica e sostituisce
 * il segnaposto con il link definitivo (`swap`): si può continuare a scrivere durante il caricamento.
 */
export async function insertImages(
  files: File[],
  noteId: string,
  put: (markdown: string) => void,
  swap: (placeholder: string, markdown: string) => void,
): Promise<void> {
  const items = files.map((f) => {
    const alt = imageAlt(f);
    return { f, alt, placeholder: `![Caricamento ${alt}…](#upload-${uuid()})` };
  });
  if (!items.length) return;
  put(items.map((i) => i.placeholder).join("\n\n"));
  let failed: Error | null = null;
  for (const { f, alt, placeholder } of items) {
    try {
      // screenshot (PNG): più grandi e meno compressi, così il testo resta leggibile
      const shot = f.type === "image/png";
      const { blob, ext } = await compressImage(f, shot ? 2400 : 1600, shot ? 0.85 : undefined);
      const path = await uploadFile(blob, `notes/${noteId}`, ext);
      swap(placeholder, `![${alt}](${fileUrl(path)})`);
    } catch (e) {
      swap(placeholder, "");
      failed = e as Error;
    }
  }
  if (failed) throw navigator.onLine ? failed : new Error("Sei offline: le immagini si possono aggiungere solo con la connessione.");
}

/** Testo alternativo: il nome del file, oppure "Screenshot <data>" per le immagini incollate (che si chiamano tutte "image.png"). */
function imageAlt(f: File): string {
  const base = f.name.replace(/\.[^.]+$/, "").replace(/[[\]]/g, "").trim();
  if (base && base.toLowerCase() !== "image") return base;
  return `Screenshot ${new Date().toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}`;
}
