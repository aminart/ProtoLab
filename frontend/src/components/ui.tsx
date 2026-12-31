import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useToast } from "./Toasts";
import { FolderOpen, Loader2, Plus, Upload } from "lucide-react";

export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="nn-page-head">
      <div>
        <h1 className="nn-page-title">{title}</h1>
        {subtitle && <p className="nn-page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </div>
  );
}

export function SourceCard({ icon, title, tag, description, children }: { icon: ReactNode; title: string; tag?: ReactNode; description: string; children: ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-6">
      <div className="flex items-start gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-accent-soft text-accent-ink">{icon}</span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-bold text-ink">{title}</h2>
            {tag}
          </div>
          <p className="text-sm leading-normal text-ink-muted">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/** Files of a drop, folders included (walked recursively; each file keeps its path in the folder). */
export async function droppedFiles(transfer: DataTransfer): Promise<File[]> {
  const entries = Array.from(transfer.items)
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry));
  if (!entries.length) return Array.from(transfer.files);
  const files: File[] = [];
  const walk = async (entry: FileSystemEntry, folder: string): Promise<void> => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      Object.defineProperty(file, "relativePath", { value: folder + file.name });
      files.push(file);
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      let batch: FileSystemEntry[];
      do {
        batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        for (const child of batch) await walk(child, `${folder}${entry.name}/`);
      } while (batch.length);
    }
  };
  for (const entry of entries) await walk(entry, "");
  return files;
}

/** The files of the accepted types (`accept` as in an input), hidden files left out. */
export function acceptedFiles(files: File[], accept: string): File[] {
  const extensions = accept.split(",").map((item) => item.trim().toLowerCase()).filter((item) => item.startsWith("."));
  return files.filter((file) => !file.name.startsWith(".") && (!extensions.length || extensions.some((extension) => file.name.toLowerCase().endsWith(extension))));
}

/** Zone de dépôt + bouton Parcourir (et Dossier) : appelle `onFiles` avec les fichiers choisis. */
export function FileDrop({ accept, multiple, folder, label, onFiles, busy, compact }: {
  accept: string;
  multiple?: boolean;
  /** Propose aussi de choisir un dossier entier (ses fichiers du bon type, sous-dossiers compris). */
  folder?: boolean;
  label: string;
  onFiles: (files: File[]) => void;
  busy?: boolean;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [over, setOver] = useState(false);
  const deliver = (files: File[]) => {
    const kept = acceptedFiles(files, accept);
    if (kept.length) onFiles(multiple ? kept : kept.slice(0, 1));
    else if (files.length) toast("error", `Rien à importer ici : aucun fichier ${accept.split(",").filter((item) => item.startsWith(".")).join(", ")}.`);
  };

  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, []);

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (busy) return;
        droppedFiles(event.dataTransfer).then(deliver);
      }}
      className={`flex flex-wrap items-center justify-center gap-3 rounded-[10px] border border-dashed px-4 ${compact ? "py-3" : "py-5"} text-center transition ${
        over ? "border-accent bg-accent-soft" : "border-line-dashed"
      }`}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin text-ink-subtle" aria-hidden /> : <Upload className="h-4 w-4 text-ink-subtle" aria-hidden />}
      <span className="text-sm text-ink-muted">{busy ? "Import en cours…" : label}</span>
      <button type="button" className="btn-soft btn-sm" disabled={busy} onClick={() => input.current?.click()}>
        Parcourir
      </button>
      {folder && (
        <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => folderInput.current?.click()}>
          <FolderOpen className="h-4 w-4" aria-hidden />
          Dossier
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(event) => {
          deliver(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
      {folder && (
        <input
          ref={folderInput}
          type="file"
          multiple
          className="hidden"
          onChange={(event) => {
            deliver(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
      )}
    </div>
  );
}

export function FileRow({ name, meta, status, actions }: { name: string; meta?: ReactNode; status?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-[10px] border border-line bg-surface-2 px-3.5 py-2.5">
      <div className="min-w-[160px] flex-1">
        <div className="break-words text-sm font-medium text-ink">{name}</div>
        {meta && <div className="mt-0.5 text-xs text-ink-subtle">{meta}</div>}
      </div>
      {status}
      {actions}
    </div>
  );
}

export function BusyButton({ busy, children, className = "btn-primary", ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return (
    <button type="button" className={className} disabled={busy || props.disabled} {...props}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
      <h2 className="text-lg font-bold text-ink">{title}</h2>
      {children && <p className="max-w-[520px] text-sm leading-normal text-ink-muted">{children}</p>}
      {action}
    </div>
  );
}

export interface AddEntry {
  label: string;
  hint?: string;
  icon: ReactNode;
  /** Opens something… */
  onPick?: () => void;
  /** … or asks for files; `folder` also offers a whole folder. */
  files?: { accept: string; multiple?: boolean; folder?: boolean; onFiles: (files: File[]) => void };
}

/** Closes what is open on a click elsewhere, or on Escape (then the button that opened it has the focus again). */
function useDismiss(open: boolean, close: () => void, box: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>) {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => !box.current?.contains(event.target as Node) && latest.current();
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Only what is open: the element selected behind it stays.
      event.stopPropagation();
      latest.current();
      button.current?.focus();
    };
    window.addEventListener("mousedown", outside);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("mousedown", outside);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open, box, button]);
}

/** Un bouton et ce qu'il déplie : une liste d'actions (`MenuEntry`), ou un petit panneau. */
export function Menu({ trigger, label, className = "nn-icon-btn", align = "right", width = 260, onClosed, children }: {
  trigger: ReactNode;
  /** Said by a screen reader, and on hover, when the button is only an icon. */
  label?: string;
  className?: string;
  align?: "left" | "right";
  width?: number;
  onClosed?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    onClosed?.();
  };
  useDismiss(open, close, box, button);
  return (
    <div className="relative" ref={box}>
      <button ref={button} type="button" className={className} aria-expanded={open} aria-label={label} title={label} onClick={() => (open ? close() : setOpen(true))}>{trigger}</button>
      {open && (
        <div className={`absolute top-full z-50 mt-1 max-h-[calc(100vh-96px)] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-lg ${align === "left" ? "left-0" : "right-0"}`} style={{ width }}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

export function MenuEntry({ icon, hint, note, current, disabled, onClick, children }: {
  icon?: ReactNode;
  hint?: string;
  /** A count, at the end of the line. */
  note?: ReactNode;
  current?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" aria-current={current ? "page" : undefined} disabled={disabled} onClick={onClick}
      className={`flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm disabled:opacity-50 ${current ? "bg-accent-soft text-accent-ink" : "text-ink-body hover:bg-surface-3"}`}>
      {icon && <span className="shrink-0 text-ink-subtle" aria-hidden>{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="block truncate">{children}</span>
        {hint && <span className="block text-xs leading-snug text-ink-subtle">{hint}</span>}
      </span>
      {note}
    </button>
  );
}

export const MenuLine = () => <div className="my-1.5 border-t border-line" />;

/** Le bouton « Ajouter » d'une colonne : tout ce qu'on peut y créer ou importer, en groupes. */
export function AddMenu({ groups, busy, note, compact }: { groups: AddEntry[][]; busy?: boolean; note?: string; /** Only a « + ». */ compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const wanted = useRef<AddEntry["files"]>(undefined);

  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, []);
  useDismiss(open, () => setOpen(false), box, button);

  const ask = (files: NonNullable<AddEntry["files"]>, folder: boolean) => {
    wanted.current = files;
    setOpen(false);
    const target = folder ? folderInput.current : input.current;
    if (!target) return;
    if (!folder) {
      target.accept = files.accept;
      target.multiple = Boolean(files.multiple);
    }
    target.click();
  };
  const deliver = (target: HTMLInputElement) => {
    const files = wanted.current;
    const kept = files ? acceptedFiles(Array.from(target.files ?? []), files.accept) : [];
    target.value = "";
    if (files && kept.length) files.onFiles(files.multiple ? kept : kept.slice(0, 1));
  };

  return (
    <div className="relative" ref={box}>
      <button ref={button} type="button" className={compact ? "nn-icon-btn text-accent" : "btn-soft btn-sm"} aria-expanded={open} aria-label={compact ? "Ajouter" : undefined} title={compact ? "Ajouter" : undefined} disabled={busy} onClick={() => setOpen(!open)}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
        {!compact && "Ajouter"}
      </button>
      {open && (
        // As wide as the column on a large screen: the column scrolls, so it would cut a wider menu.
        <div className={`absolute right-0 top-11 z-30 flex w-[min(320px,calc(100vw-24px))] flex-col rounded-xl border border-line bg-surface p-1.5 shadow-lg ${compact ? "lg:w-[214px]" : "lg:w-[236px]"}`}>
          {groups.map((entries, index) => (
            <div key={index} className={index ? "mt-1.5 border-t border-line pt-1.5" : ""}>
              {entries.map((entry) => (
                <div key={entry.label} className="flex items-center gap-1">
                  <button type="button" className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm text-ink-body hover:bg-surface-3"
                    onClick={() => {
                      if (entry.files) return ask(entry.files, false);
                      setOpen(false);
                      entry.onPick?.();
                    }}>
                    <span className="shrink-0 text-ink-subtle" aria-hidden>{entry.icon}</span>
                    <span className="min-w-0">
                      {entry.label}
                      {entry.hint && <span className="block text-xs text-ink-subtle">{entry.hint}</span>}
                    </span>
                  </button>
                  {entry.files?.folder && (
                    <button type="button" className="nn-icon-btn shrink-0" aria-label={`${entry.label} : choisir un dossier`} title="Choisir un dossier" onClick={() => ask(entry.files!, true)}>
                      <FolderOpen className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
          {note && <p className="px-2.5 pb-1 pt-2 text-xs leading-snug text-ink-subtle">{note}</p>}
        </div>
      )}
      <input ref={input} type="file" className="hidden" aria-hidden tabIndex={-1} onChange={(event) => deliver(event.currentTarget)} />
      <input ref={folderInput} type="file" multiple className="hidden" aria-hidden tabIndex={-1} onChange={(event) => deliver(event.currentTarget)} />
    </div>
  );
}
