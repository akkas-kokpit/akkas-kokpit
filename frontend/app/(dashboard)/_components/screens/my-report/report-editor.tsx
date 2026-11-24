"use client";

import { useEffect, useRef, type ReactNode } from "react";
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Underline,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

function buildExtensions(placeholder: string) {
  return [
    StarterKit.configure({
      heading: false,
      codeBlock: false,
      code: false,
      blockquote: false,
      horizontalRule: false,
      strike: false,
      link: false,
    }),
    Placeholder.configure({ placeholder }),
  ];
}

interface ReportEditorProps {
  id: string;
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  invalid?: boolean;
  labelledBy?: string;
  /** Araç çubuğunun sağ ucunda gösterilecek ek öğeler (ör. Dosya ekle) */
  toolbarEnd?: ReactNode;
  /** Editörün üzerine sürüklenen ya da yapıştırılan dosyalar */
  onFiles?: (files: File[]) => void;
}

export function ReportEditor({
  id,
  value,
  onChange,
  placeholder = "",
  invalid = false,
  labelledBy,
  toolbarEnd,
  onFiles,
}: ReportEditorProps) {
  // Editör bir kez kurulur; dosya fonksiyonunun güncel halini ref üzerinden okuruz.
  const onFilesRef = useRef(onFiles);

  useEffect(() => {
    onFilesRef.current = onFiles;
  }, [onFiles]);

  function takeFiles(list: FileList | null | undefined, event: Event): boolean {
    const files = Array.from(list ?? []);
    const handler = onFilesRef.current;

    if (files.length === 0 || !handler) return false;

    event.preventDefault();
    handler(files);
    return true;
  }

  const editor = useEditor({
    extensions: buildExtensions(placeholder),
    content: value,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        id,
        role: "textbox",
        "aria-multiline": "true",
        "aria-invalid": String(invalid),
        ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
        class: "min-h-[180px] px-4 py-3 outline-none",
        // Tarayıcının Türkçe yazım denetimi: hatalı kelimenin altı çizilir
        spellcheck: "true",
        lang: "tr",
      },
      handleDrop: (_view, event) => takeFiles(event.dataTransfer?.files, event),
      handlePaste: (_view, event) =>
        takeFiles(event.clipboardData?.files, event),
    },
    onUpdate: ({ editor }) => {
      onChange(editor.isEmpty ? "" : editor.getHTML());
    },
  });

  // Dışarıdan gelen değişiklikleri (ör. yeni müşteri ziyaretleri) editöre yansıt.
  // Kullanıcı yazarken değer zaten editörden geldiği için burası bir şey yapmaz.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const current = editor.isEmpty ? "" : editor.getHTML();
    if (current !== value) {
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [editor, value]);

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-input bg-background transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40",
        invalid && "border-warning",
      )}
    >
      {editor ? (
        <Toolbar editor={editor} end={toolbarEnd} />
      ) : (
        <div className="h-[57px] border-b border-input sm:h-[49px]" />
      )}
      <EditorContent
        editor={editor}
        className="report-content text-base leading-relaxed sm:text-[15px]"
      />
    </div>
  );
}

type FormatKey = "bold" | "italic" | "underline" | "bulletList" | "orderedList";

function Toolbar({ editor, end }: { editor: Editor; end?: ReactNode }) {
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
    }),
  });

  const buttons: {
    key: FormatKey;
    label: string;
    icon: LucideIcon;
    run: () => void;
  }[] = [
    {
      key: "bold",
      label: "Kalın",
      icon: Bold,
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      key: "italic",
      label: "İtalik",
      icon: Italic,
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      key: "underline",
      label: "Altı çizili",
      icon: Underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      key: "bulletList",
      label: "Madde işaretli liste",
      icon: List,
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      key: "orderedList",
      label: "Numaralı liste",
      icon: ListOrdered,
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
  ];

  return (
    <div
      role="toolbar"
      aria-label="Biçimlendirme"
      className="flex flex-wrap items-center gap-1 border-b border-input bg-secondary/40 p-1.5"
    >
      {buttons.map(({ key, label, icon: Icon, run }) => (
        <button
          key={key}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={active[key]}
          onMouseDown={(event) => event.preventDefault()}
          onClick={run}
          className={cn(
            "inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-9",
            active[key] && "bg-accent text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}

      {end && <div className="ml-auto flex items-center gap-2">{end}</div>}
    </div>
  );
}

/** Kaydedilmiş raporu biçimiyle, salt okunur gösterir. */
export function ReportContent({
  html,
  className,
}: {
  html: string;
  className?: string;
}) {
  const editor = useEditor(
    {
      extensions: buildExtensions(""),
      content: html,
      editable: false,
      immediatelyRender: false,
    },
    [html],
  );

  return (
    <EditorContent
      editor={editor}
      className={cn("report-content text-[15px] leading-relaxed", className)}
    />
  );
}
