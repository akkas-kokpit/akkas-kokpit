"use client";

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
}

export function ReportEditor({
  id,
  value,
  onChange,
  placeholder = "",
  invalid = false,
  labelledBy,
}: ReportEditorProps) {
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
        class: "min-h-[240px] px-4 py-3 outline-none",
      },
    },
    onUpdate: ({ editor }) => {
      onChange(editor.isEmpty ? "" : editor.getHTML());
    },
  });

  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-input bg-background transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40",
        invalid && "border-warning",
      )}
    >
      {editor ? (
        <Toolbar editor={editor} />
      ) : (
        <div className="h-[49px] border-b border-input" />
      )}
      <EditorContent
        editor={editor}
        className="report-content text-base leading-relaxed sm:text-[15px]"
      />
    </div>
  );
}

type FormatKey = "bold" | "italic" | "underline" | "bulletList" | "orderedList";

function Toolbar({ editor }: { editor: Editor }) {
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
      className="flex flex-wrap gap-1 border-b border-input bg-secondary/40 p-1.5"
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
            "inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            active[key] && "bg-accent text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
        </button>
      ))}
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
