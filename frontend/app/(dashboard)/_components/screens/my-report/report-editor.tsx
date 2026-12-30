"use client";

import { useEffect, useRef, type ReactNode } from "react";
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import Highlight from "@tiptap/extension-highlight";
import { Placeholder } from "@tiptap/extensions";
import {
  Bold,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Underline,
  Undo2,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { pastedLink } from "@/lib/work-reports";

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
    // Takip edilecek satırları öne çıkarmak için sarı vurgu (<mark>), Ctrl+Shift+H
    Highlight,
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
  /** Tek başına yapıştırılan link (resimse dosya olarak da eklenir) */
  onLink?: (url: string) => void;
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
  onLink,
}: ReportEditorProps) {
  // Editör bir kez kurulur; dosya fonksiyonunun güncel halini ref üzerinden okuruz.
  const onFilesRef = useRef(onFiles);
  const onLinkRef = useRef(onLink);

  useEffect(() => {
    onFilesRef.current = onFiles;
    onLinkRef.current = onLink;
  }, [onFiles, onLink]);

  /** Link metne normal yapıştırılır; ayrıca resimse dosya olarak eklenir */
  function takeLink(event: ClipboardEvent): void {
    const link = pastedLink(event.clipboardData?.getData("text/plain"));
    if (link) onLinkRef.current?.(link);
  }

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
        class:
          "min-h-[180px] px-4 py-3 outline-none lg:min-h-full lg:px-3 lg:py-2",
        // Tarayıcının Türkçe yazım denetimi: hatalı kelimenin altı çizilir
        spellcheck: "true",
        lang: "tr",
      },
      handleDrop: (_view, event) => takeFiles(event.dataTransfer?.files, event),
      handlePaste: (_view, event) => {
        if (takeFiles(event.clipboardData?.files, event)) return true;
        takeLink(event);
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      onChange(editor.isEmpty ? "" : editor.getHTML());
    },
  });

  // Dışarıdan gelen değişiklikleri (ör. taslak yüklenmesi) editöre yansıt.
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
        "overflow-hidden rounded-xl border border-input bg-background transition-colors lg:flex lg:flex-[1_0_auto] lg:flex-col lg:rounded-lg focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40",
        invalid && "border-warning",
      )}
    >
      {editor ? (
        <Toolbar editor={editor} end={toolbarEnd} />
      ) : (
        <div className="h-[57px] border-b border-input sm:h-[49px]" />
      )}

      {editor && (
        <>
          {/* Metin seçilince hemen üstünde çıkan biçim çubuğu */}
          <BubbleMenu
            editor={editor}
            pluginKey="reportFormatMenu"
            shouldShow={({ editor: current, state }) =>
              current.isEditable &&
              current.isFocused &&
              !state.selection.empty
            }
            options={{ placement: "top" }}
            className="z-50"
          >
            <SelectionMenu editor={editor} />
          </BubbleMenu>
        </>
      )}

      {/*
        Bilgisayarda yazı alanı ekranda kalan boşluk kadardır; uzun raporda
        yalnız burası kayar, "Gönder" düğmesi hep görünür.
      */}
      <EditorContent
        editor={editor}
        className="report-content text-base leading-relaxed sm:text-[15px] md:text-[13px] lg:relative lg:min-h-[160px] lg:flex-[1_1_160px] lg:overflow-y-auto"
      />
    </div>
  );
}

/* ---------- Metin seçilince çıkan menü ---------- */

const floatingClass =
  "flex items-center gap-0.5 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg";

function SelectionMenu({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      highlight: editor.isActive("highlight"),
    }),
  });

  const buttons: ToolButton[] = [
    {
      key: "bold",
      label: "Kalın (Ctrl+B)",
      icon: Bold,
      run: () => editor.chain().focus().toggleBold().run(),
      pressed: active.bold,
    },
    {
      key: "italic",
      label: "İtalik (Ctrl+I)",
      icon: Italic,
      run: () => editor.chain().focus().toggleItalic().run(),
      pressed: active.italic,
    },
    {
      key: "underline",
      label: "Altı çizili (Ctrl+U)",
      icon: Underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
      pressed: active.underline,
    },
    {
      key: "highlight",
      label: "Vurgula (Ctrl+Shift+H)",
      icon: Highlighter,
      run: () => editor.chain().focus().toggleHighlight().run(),
      pressed: active.highlight,
    },
  ];

  return (
    <div role="toolbar" aria-label="Seçili metni biçimlendir" className={floatingClass}>
      {buttons.map((button) => (
        <ToolbarButton key={button.key} button={button} compact />
      ))}
    </div>
  );
}

/* ---------- Üstteki araç çubuğu ---------- */

type ToolKey =
  | "undo"
  | "redo"
  | "bold"
  | "italic"
  | "underline"
  | "highlight"
  | "bulletList"
  | "orderedList";

type ToolButton = {
  key: ToolKey;
  label: string;
  icon: LucideIcon;
  run: () => void;
  /** Basılı görünsün mü (biçim seçili metinde açık) */
  pressed?: boolean;
  disabled?: boolean;
  /** Bu düğmeden önce ince bir ayraç çizilir */
  separatorBefore?: boolean;
};

function ToolbarButton({
  button,
  compact = false,
}: {
  button: ToolButton;
  compact?: boolean;
}) {
  const { label, icon: Icon, run, pressed, disabled } = button;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={run}
      className={cn(
        "inline-flex items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40",
        compact ? "size-9 sm:size-8" : "size-11 sm:size-9",
        pressed && "bg-accent text-foreground",
      )}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

function Toolbar({ editor, end }: { editor: Editor; end?: ReactNode }) {
  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      highlight: editor.isActive("highlight"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    }),
  });

  const buttons: ToolButton[] = [
    {
      key: "undo",
      label: "Geri al (Ctrl+Z)",
      icon: Undo2,
      run: () => editor.chain().focus().undo().run(),
      disabled: !active.canUndo,
    },
    {
      key: "redo",
      label: "Yinele (Ctrl+Y)",
      icon: Redo2,
      run: () => editor.chain().focus().redo().run(),
      disabled: !active.canRedo,
    },
    {
      key: "bold",
      label: "Kalın (Ctrl+B)",
      icon: Bold,
      run: () => editor.chain().focus().toggleBold().run(),
      pressed: active.bold,
      separatorBefore: true,
    },
    {
      key: "italic",
      label: "İtalik (Ctrl+I)",
      icon: Italic,
      run: () => editor.chain().focus().toggleItalic().run(),
      pressed: active.italic,
    },
    {
      key: "underline",
      label: "Altı çizili (Ctrl+U)",
      icon: Underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
      pressed: active.underline,
    },
    {
      key: "highlight",
      label: "Vurgula (Ctrl+Shift+H)",
      icon: Highlighter,
      run: () => editor.chain().focus().toggleHighlight().run(),
      pressed: active.highlight,
    },
    {
      key: "bulletList",
      label: "Madde işaretli liste",
      icon: List,
      run: () => editor.chain().focus().toggleBulletList().run(),
      pressed: active.bulletList,
      separatorBefore: true,
    },
    {
      key: "orderedList",
      label: "Numaralı liste",
      icon: ListOrdered,
      run: () => editor.chain().focus().toggleOrderedList().run(),
      pressed: active.orderedList,
    },
  ];

  return (
    <div
      role="toolbar"
      aria-label="Biçimlendirme"
      className="flex flex-wrap items-center gap-1 border-b border-input bg-secondary/40 p-1.5"
    >
      {buttons.map((button) => (
        <span key={button.key} className="flex items-center gap-1">
          {button.separatorBefore && (
            // Telefonda araç çubuğu iki satıra iner; ayırıcı satır başında kalmasın
            <span className="mx-0.5 hidden h-5 w-px bg-input sm:block" aria-hidden />
          )}
          <ToolbarButton button={button} />
        </span>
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
